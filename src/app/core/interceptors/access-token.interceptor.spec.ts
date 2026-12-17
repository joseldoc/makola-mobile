import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { AccessTokenSource } from '@core/services/access-token-source';
import { provideApiEndpoints } from '@core/services/api-endpoints';
import { NoAccessToken } from '@core/services/no-access-token';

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
  accessToken(): Promise<string | null> {
    this.calls.count++;
    return Promise.resolve('jwt-of-the-session');
  }
}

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

  it('no token today: no header at all, never an empty one', async () => {
    setup(new NoAccessToken());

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
});
