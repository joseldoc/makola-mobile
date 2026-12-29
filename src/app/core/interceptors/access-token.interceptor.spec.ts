import {
  HttpClient,
  HttpErrorResponse,
  provideHttpClient,
  withInterceptors,
} from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { AccessTokenSource } from '@core/services/access-token-source';
import { provideApiEndpoints } from '@core/services/api-endpoints';

import { accessTokenInterceptor, withoutAccessToken } from './access-token.interceptor';

/** The token source resolves asynchronously: let the request reach the backend. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

function setup(source: AccessTokenSource) {
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(withInterceptors([accessTokenInterceptor])),
      provideHttpClientTesting(),
      provideApiEndpoints({ identity: 'https://identity.test' }),
      { provide: AccessTokenSource, useValue: source },
    ],
  });
}

class FixedToken extends AccessTokenSource {
  readonly calls = { count: 0 };
  /** What `replacing` gives, and with what it was asked. */
  renewed: string | null = 'renewed-jwt';
  readonly replaced: string[] = [];
  accessToken(): Promise<string | null> {
    this.calls.count++;
    return Promise.resolve('jwt-of-the-session');
  }
  replacing(rejected: string): Promise<string | null> {
    this.replaced.push(rejected);
    return Promise.resolve(this.renewed);
  }
}

/** Signed out: no token to present, nothing to replace. */
class NoToken extends AccessTokenSource {
  accessToken(): Promise<string | null> {
    return Promise.resolve(null);
  }
  replacing(): Promise<string | null> {
    return Promise.resolve(null);
  }
}

const unauthorized = { status: 401, statusText: 'Unauthorized' };

describe('accessTokenInterceptor — the token, to the listed services only', () => {
  afterEach(() => TestBed.inject(HttpTestingController).verify());

  const http = () => TestBed.inject(HttpClient);
  const backend = () => TestBed.inject(HttpTestingController);

  it('presents the token to Identity', async () => {
    setup(new FixedToken());

    http().get('https://identity.test/v1/me').subscribe();
    await settle();

    expect(
      backend().expectOne('https://identity.test/v1/me').request.headers.get('Authorization'),
    ).toBe('Bearer jwt-of-the-session');
  });

  it('never gives the token to another address, nor asks the source for it', async () => {
    const source = new FixedToken();
    setup(source);

    http().get('https://elsewhere.example/v1/me').subscribe();
    http().get('https://identity.test.example/v1/me').subscribe();
    await settle();

    expect(
      backend().expectOne('https://elsewhere.example/v1/me').request.headers.has('Authorization'),
    ).toBe(false);
    expect(
      backend()
        .expectOne('https://identity.test.example/v1/me')
        .request.headers.has('Authorization'),
    ).toBe(false);
    expect(source.calls.count).toBe(0);
  });

  it('no token: no header at all, never an empty one', async () => {
    setup(new NoToken());

    http().post('https://identity.test/v1/auth/codes', {}).subscribe();
    await settle();

    const request = backend().expectOne('https://identity.test/v1/auth/codes').request;
    expect(request.headers.has('Authorization')).toBe(false);
  });

  it('a request marked without token leaves without it', async () => {
    const source = new FixedToken();
    setup(source);

    http()
      .post('https://identity.test/oauth2/token', '', { context: withoutAccessToken() })
      .subscribe();
    await settle();

    expect(
      backend()
        .expectOne('https://identity.test/oauth2/token')
        .request.headers.has('Authorization'),
    ).toBe(false);
    expect(source.calls.count).toBe(0);
  });

  it("keeps the caller's own credentials", async () => {
    setup(new FixedToken());

    http()
      .post('https://identity.test/oauth2/token', '', { headers: { Authorization: 'Basic abc' } })
      .subscribe();
    await settle();

    expect(
      backend()
        .expectOne('https://identity.test/oauth2/token')
        .request.headers.get('Authorization'),
    ).toBe('Basic abc');
  });
  describe('401 — one renewal, the request sent again once (issue #21)', () => {
    it('sends the refused request again with the token that replaces the refused one', async () => {
      const source = new FixedToken();
      setup(source);
      let answer: unknown;

      http()
        .post('https://identity.test/v1/me/x', { a: 1 }, { headers: { 'Idempotency-Key': 'k-1' } })
        .subscribe((body) => (answer = body));
      await settle();
      backend().expectOne('https://identity.test/v1/me/x').flush(null, unauthorized);
      await settle();

      const again = backend().expectOne('https://identity.test/v1/me/x');
      expect(source.replaced).toEqual(['jwt-of-the-session']);
      expect(again.request.headers.get('Authorization')).toBe('Bearer renewed-jwt');
      // The same request: same body, same intention's key.
      expect(again.request.body).toEqual({ a: 1 });
      expect(again.request.headers.get('Idempotency-Key')).toBe('k-1');
      again.flush({ ok: true });
      expect(answer).toEqual({ ok: true });
    });

    it('a 401 to the request sent again goes to the caller: no second renewal, no loop', async () => {
      const source = new FixedToken();
      setup(source);
      let failure: unknown;

      http()
        .get('https://identity.test/v1/me')
        .subscribe({ error: (e: unknown) => (failure = e) });
      await settle();
      backend().expectOne('https://identity.test/v1/me').flush(null, unauthorized);
      await settle();
      backend().expectOne('https://identity.test/v1/me').flush(null, unauthorized);
      await settle();

      expect(source.replaced).toHaveLength(1);
      expect((failure as HttpErrorResponse).status).toBe(401);
    });

    it('no token to replace it (session over, or no renewal now): the 401 goes to the caller', async () => {
      const source = new FixedToken();
      source.renewed = null;
      setup(source);
      let failure: unknown;

      http()
        .get('https://identity.test/v1/me')
        .subscribe({ error: (e: unknown) => (failure = e) });
      await settle();
      backend().expectOne('https://identity.test/v1/me').flush(null, unauthorized);
      await settle();

      expect((failure as HttpErrorResponse).status).toBe(401);
    });

    it('other refusals are not renewed for', async () => {
      const source = new FixedToken();
      setup(source);

      http()
        .get('https://identity.test/v1/me')
        .subscribe({ error: () => undefined });
      await settle();
      backend()
        .expectOne('https://identity.test/v1/me')
        .flush(null, { status: 403, statusText: 'Forbidden' });
      await settle();

      expect(source.replaced).toEqual([]);
    });

    it('a request with its own credentials (the logout’s token) is never renewed for', async () => {
      const source = new FixedToken();
      setup(source);

      http()
        .post('https://identity.test/v1/auth/logout', null, {
          headers: { Authorization: 'Bearer old' },
        })
        .subscribe({ error: () => undefined });
      await settle();
      backend().expectOne('https://identity.test/v1/auth/logout').flush(null, unauthorized);
      await settle();

      expect(source.replaced).toEqual([]);
    });
  });
});
