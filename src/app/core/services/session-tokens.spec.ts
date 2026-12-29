import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  HttpTestingController,
  TestRequest,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Capacitor } from '@capacitor/core';

import { accessTokenInterceptor } from '@core/interceptors/access-token.interceptor';
import { idempotencyKeyInterceptor } from '@core/interceptors/idempotency-key.interceptor';
import { TokenPair } from '@core/models/session-tokens';
import { identityJwt } from '@core/testing/session';

import { AccessTokenSource } from './access-token-source';
import { provideApiEndpoints } from './api-endpoints';
import { IdentitySessionGrants } from './identity-session-grants';
import { MockSessionGrants } from './mock-session-grants';
import { NATIVE_SECURE_STORAGE } from './secure-storage.service';
import { issueMockTokens } from './mock-tokens';
import { SessionGrants } from './session-grants';
import { SessionTokens } from './session-tokens';

const IDENTITY = 'https://identity.test';
const TOKEN_URL = `${IDENTITY}/oauth2/token`;
const LOGOUT_URL = `${IDENTITY}/v1/auth/logout`;
const ME = `${IDENTITY}/v1/me`;
const STORED = 'mk.session-tokens';

const unauthorized = { status: 401, statusText: 'Unauthorized' };

/** The access token of generation `n` of session s1. */
const jwt = (n: number) => identityJwt({ sub: 'a1', sid: 's1', roles: ['TEACHER', `GEN_${n}`] });

/** Identity's token response of generation `n`. */
const response = (n: number) => ({
  access_token: jwt(n),
  refresh_token: `rt-${n}`,
  expires_in: 900,
  token_type: 'Bearer',
});

const pair = (n: number): TokenPair => ({
  issuer: TOKEN_URL,
  accessToken: jwt(n),
  refreshToken: `rt-${n}`,
  expiresIn: 900,
});

/** Promises chain through the storage and the interceptors: let them all run. */
async function settle(): Promise<void> {
  for (let i = 0; i < 8; i++) await new Promise((resolve) => setTimeout(resolve));
}

function launch(grants: typeof IdentitySessionGrants | typeof MockSessionGrants) {
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(withInterceptors([idempotencyKeyInterceptor, accessTokenInterceptor])),
      provideHttpClientTesting(),
      provideApiEndpoints({ identity: IDENTITY }),
      { provide: SessionGrants, useClass: grants },
      { provide: AccessTokenSource, useExisting: SessionTokens },
    ],
  });
  return TestBed.inject(SessionTokens);
}

const http = () => TestBed.inject(HttpClient);
const backend = () => TestBed.inject(HttpTestingController);
const stored = () => JSON.parse(localStorage.getItem(STORED) ?? 'null');
const form = (req: TestRequest) => new URLSearchParams(req.request.body as string);
const bearer = (req: TestRequest) => req.request.headers.get('Authorization');

/** A request to Identity that records how it ended. */
function call(url = ME) {
  const outcome: { body?: unknown; status?: number } = {};
  http()
    .get(url)
    .subscribe({
      next: (body) => (outcome.body = body),
      error: (e: { status: number }) => (outcome.status = e.status),
    });
  return outcome;
}

describe('SessionTokens — the session’s tokens and their renewal (issue #21)', () => {
  let now: number;

  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers({ toFake: ['Date'] });
    now = Date.parse('2026-12-29T08:00:00Z');
    vi.setSystemTime(now);
  });

  afterEach(() => {
    backend().verify();
    vi.useRealTimers();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  /** Moves the device's clock past the access token's end. */
  const expire = () => vi.setSystemTime((now += 900_000));

  it('rotation: each renewal replaces both tokens, here and in the secure storage — a refresh token is never presented twice', async () => {
    const tokens = launch(IdentitySessionGrants);
    await tokens.adopt(pair(0));

    expire();
    const first = call();
    await settle();
    const renewal = backend().expectOne(TOKEN_URL);
    expect(form(renewal).get('refresh_token')).toBe('rt-0');
    renewal.flush(response(1));
    await settle();
    const sent = backend().expectOne(ME);
    expect(bearer(sent)).toBe(`Bearer ${jwt(1)}`);
    sent.flush({ ok: true });
    expect(first.body).toEqual({ ok: true });
    expect(stored()).toEqual({
      issuer: TOKEN_URL,
      accessToken: jwt(1),
      refreshToken: 'rt-1',
      expiresAt: now + 900_000,
    });

    expire();
    call();
    await settle();
    const next = backend().expectOne(TOKEN_URL);
    expect(form(next).get('refresh_token')).toBe('rt-1');
    next.flush(response(2));
    await settle();
    backend().expectOne(ME).flush({});
    expect(stored().refreshToken).toBe('rt-2');
  });

  it('two requests refused at once (401): a single renewal, both sent again with the new token', async () => {
    const tokens = launch(IdentitySessionGrants);
    await tokens.adopt(pair(0));

    const a = call(`${ME}/a`);
    const b = call(`${ME}/b`);
    await settle();
    backend().expectOne(`${ME}/a`).flush(null, unauthorized);
    backend().expectOne(`${ME}/b`).flush(null, unauthorized);
    await settle();

    const renewals = backend().match(TOKEN_URL);
    expect(renewals).toHaveLength(1);
    renewals[0].flush(response(1));
    await settle();

    const again = [backend().expectOne(`${ME}/a`), backend().expectOne(`${ME}/b`)];
    expect(again.map(bearer)).toEqual([`Bearer ${jwt(1)}`, `Bearer ${jwt(1)}`]);
    again.forEach((req) => req.flush({ ok: true }));
    expect([a.body, b.body]).toEqual([{ ok: true }, { ok: true }]);
  });

  it('a renewal ahead of expiry and a 401 at the same time: still a single renewal', async () => {
    const tokens = launch(IdentitySessionGrants);
    await tokens.adopt(pair(0));

    // A request leaves with a valid token; the clock then nears its end.
    call(`${ME}/a`);
    await settle();
    vi.setSystemTime(now + 880_000);
    // Another one renews ahead of expiry — and meanwhile the first is refused.
    call(`${ME}/b`);
    await settle();
    backend().expectOne(`${ME}/a`).flush(null, unauthorized);
    await settle();

    const renewals = backend().match(TOKEN_URL);
    expect(renewals).toHaveLength(1);
    renewals[0].flush(response(1));
    await settle();
    expect(backend().match(`${ME}/a`).map(bearer)).toEqual([`Bearer ${jwt(1)}`]);
    expect(backend().match(`${ME}/b`).map(bearer)).toEqual([`Bearer ${jwt(1)}`]);
  });

  it('a request refused with a token already replaced gets the new one, without a renewal', async () => {
    const tokens = launch(IdentitySessionGrants);
    await tokens.adopt(pair(0));

    call(`${ME}/a`);
    const late = call(`${ME}/b`);
    await settle();
    backend().expectOne(`${ME}/a`).flush(null, unauthorized);
    await settle();
    backend().expectOne(TOKEN_URL).flush(response(1));
    await settle();
    backend().expectOne(`${ME}/a`).flush({});

    // The second one's answer comes after the renewal.
    backend().expectOne(`${ME}/b`).flush(null, unauthorized);
    await settle();

    backend().expectNone(TOKEN_URL);
    const again = backend().expectOne(`${ME}/b`);
    expect(bearer(again)).toBe(`Bearer ${jwt(1)}`);
    again.flush({ ok: true });
    expect(late.body).toEqual({ ok: true });
  });

  it('the renewal’s key: drawn once for a refresh token, sent again after a lost answer, done with after it succeeds', async () => {
    const tokens = launch(IdentitySessionGrants);
    await tokens.adopt(pair(0));

    const first = call();
    await settle();
    backend().expectOne(ME).flush(null, unauthorized);
    await settle();
    const lost = backend().expectOne(TOKEN_URL);
    const key = lost.request.headers.get('Idempotency-Key');
    expect(key).toMatch(/^[0-9a-f-]{36}$/);
    // Kept with the refresh token before the request left.
    expect(stored().renewalKey).toBe(key);
    lost.error(new ProgressEvent('error'));
    await settle();
    expect(first.status).toBe(401);
    // Offline, the session holds.
    expect(tokens.claims()?.account).toBe('a1');

    call();
    await settle();
    backend().expectOne(ME).flush(null, unauthorized);
    await settle();
    const retry = backend().expectOne(TOKEN_URL);
    expect(form(retry).get('refresh_token')).toBe('rt-0');
    expect(retry.request.headers.get('Idempotency-Key')).toBe(key);
    retry.flush(response(1));
    await settle();
    backend().expectOne(ME).flush({});
    expect(stored().renewalKey).toBeUndefined();

    expire();
    call();
    await settle();
    const next = backend().expectOne(TOKEN_URL);
    expect(next.request.headers.get('Idempotency-Key')).not.toBe(key);
    next.flush(response(2));
    await settle();
    backend().expectOne(ME).flush({});
  });

  it('the renewal: a form for the public client, without the expired token', async () => {
    const tokens = launch(IdentitySessionGrants);
    await tokens.adopt(pair(0));

    expire();
    call();
    await settle();
    const renewal = backend().expectOne(TOKEN_URL);
    expect(renewal.request.method).toBe('POST');
    expect(renewal.request.headers.get('Content-Type')).toBe('application/x-www-form-urlencoded');
    expect(renewal.request.headers.has('Authorization')).toBe(false);
    expect(Object.fromEntries(form(renewal))).toEqual({
      grant_type: 'refresh_token',
      client_id: 'makola-mobile',
      refresh_token: 'rt-0',
    });
    renewal.flush(response(1));
    await settle();
    backend().expectOne(ME).flush({});
  });

  describe('the server ends the session', () => {
    const ends: [string, number, string][] = [
      ['revoked or expired', 400, 'SESSION_EXPIRED'],
      ['account suspended (RI-14)', 403, 'ACCOUNT_SUSPENDED'],
      ['account closed (RI-15)', 409, 'ACCOUNT_CLOSED'],
    ];
    for (const [what, status, code] of ends) {
      it(`${what}: the tokens are forgotten, the refusal kept to be shown`, async () => {
        const tokens = launch(IdentitySessionGrants);
        await tokens.adopt(pair(0));

        const refused = call();
        await settle();
        backend().expectOne(ME).flush(null, unauthorized);
        await settle();
        backend()
          .expectOne(TOKEN_URL)
          .flush(
            { error: 'invalid_grant', code, severity: 'error', detail: `Detail of ${code}` },
            { status, statusText: 'Refused' },
          );
        await settle();

        expect(refused.status).toBe(401);
        expect(tokens.claims()).toBeNull();
        expect(stored()).toBeNull();
        expect(tokens.ended()).toMatchObject({
          kind: 'problem',
          code,
          detail: `Detail of ${code}`,
        });
        // Nothing to close: no logout is sent. Nor any token afterwards.
        backend().expectNone(LOGOUT_URL);
        call();
        await settle();
        const after = backend().expectOne(ME);
        expect(after.request.headers.has('Authorization')).toBe(false);
        after.flush({});
      });
    }

    it('a new session clears the refusal', async () => {
      const tokens = launch(IdentitySessionGrants);
      await tokens.adopt(pair(0));
      call();
      await settle();
      backend().expectOne(ME).flush(null, unauthorized);
      await settle();
      backend()
        .expectOne(TOKEN_URL)
        .flush(
          { error: 'invalid_grant', code: 'SESSION_EXPIRED' },
          { status: 400, statusText: '' },
        );
      await settle();

      await tokens.adopt(pair(5));

      expect(tokens.ended()).toBeNull();
      expect(tokens.claims()?.account).toBe('a1');
    });
  });

  describe('a renewal that fails otherwise keeps the session (D8, Identity §5.3)', () => {
    const failures: [string, (req: TestRequest) => void][] = [
      ['offline', (req) => req.error(new ProgressEvent('error'))],
      [
        'a server failure',
        (req) => req.flush({ status: 503, title: 'Unavailable' }, { status: 503, statusText: '' }),
      ],
      [
        'a captive portal’s page',
        (req) => req.flush('<html>Wi-Fi</html>', { status: 403, statusText: '' }),
      ],
      ['an answer that is not a token response', (req) => req.flush({ access_token: 'x' })],
    ];
    for (const [what, fail] of failures) {
      it(what, async () => {
        const tokens = launch(IdentitySessionGrants);
        await tokens.adopt(pair(0));

        call();
        await settle();
        backend().expectOne(ME).flush(null, unauthorized);
        await settle();
        fail(backend().expectOne(TOKEN_URL));
        await settle();

        expect(tokens.claims()?.account).toBe('a1');
        expect(tokens.ended()).toBeNull();
        expect(stored().refreshToken).toBe('rt-0');
      });
    }

    it('offline with an expired token: the request leaves with it, the server decides', async () => {
      const tokens = launch(IdentitySessionGrants);
      await tokens.adopt(pair(0));

      expire();
      call();
      await settle();
      backend().expectOne(TOKEN_URL).error(new ProgressEvent('error'));
      await settle();

      const sent = backend().expectOne(ME);
      expect(bearer(sent)).toBe(`Bearer ${jwt(0)}`);
      sent.error(new ProgressEvent('error'));
      await settle();
    });
  });

  describe('signing out', () => {
    it('forgets the tokens at once; the logout leaves with the session’s token, no body, no key', async () => {
      const tokens = launch(IdentitySessionGrants);
      await tokens.adopt(pair(0));

      tokens.signOut();

      expect(tokens.claims()).toBeNull();
      await settle();
      expect(stored()).toBeNull();
      const logout = backend().expectOne(LOGOUT_URL);
      expect(logout.request.method).toBe('POST');
      expect(logout.request.body).toBeNull();
      expect(bearer(logout)).toBe(`Bearer ${jwt(0)}`);
      expect(logout.request.headers.has('Idempotency-Key')).toBe(false);
      logout.flush(null, { status: 204, statusText: 'No Content' });
    });

    it('offline: signed out all the same, the logout abandoned — never sent again', async () => {
      const tokens = launch(IdentitySessionGrants);
      await tokens.adopt(pair(0));

      tokens.signOut();
      await settle();
      backend().expectOne(LOGOUT_URL).error(new ProgressEvent('error'));
      await settle();

      expect(tokens.claims()).toBeNull();
      expect(stored()).toBeNull();
      // Later requests carry no token, and nothing replays the logout.
      vi.setSystemTime((now += 3_600_000));
      call();
      await settle();
      const after = backend().expectOne(ME);
      expect(after.request.headers.has('Authorization')).toBe(false);
      after.flush({});
      backend().expectNone(LOGOUT_URL);
      backend().expectNone(TOKEN_URL);
    });

    it('an expired access token is renewed first, from memory — the new pair is never kept', async () => {
      const tokens = launch(IdentitySessionGrants);
      await tokens.adopt(pair(0));
      expire();

      tokens.signOut();
      await settle();
      const renewal = backend().expectOne(TOKEN_URL);
      expect(form(renewal).get('refresh_token')).toBe('rt-0');
      renewal.flush(response(1));
      await settle();

      const logout = backend().expectOne(LOGOUT_URL);
      expect(bearer(logout)).toBe(`Bearer ${jwt(1)}`);
      logout.flush(null, { status: 204, statusText: '' });
      expect(tokens.claims()).toBeNull();
      expect(stored()).toBeNull();
    });

    it('a renewal under way when signing out never brings the session back', async () => {
      const tokens = launch(IdentitySessionGrants);
      await tokens.adopt(pair(0));
      const refused = call();
      await settle();
      backend().expectOne(ME).flush(null, unauthorized);
      await settle();
      const renewal = backend().expectOne(TOKEN_URL);

      tokens.signOut();
      await settle();
      backend().expectOne(LOGOUT_URL).flush(null, { status: 204, statusText: '' });
      renewal.flush(response(1));
      await settle();

      expect(tokens.claims()).toBeNull();
      expect(stored()).toBeNull();
      // The request refused before goes to its caller, never sent again.
      expect(refused.status).toBe(401);
      backend().expectNone(ME);
    });

    it('an expired token with a renewal key kept: the logout’s renewal goes under the same key', async () => {
      const tokens = launch(IdentitySessionGrants);
      await tokens.adopt(pair(0));
      call();
      await settle();
      backend().expectOne(ME).flush(null, unauthorized);
      await settle();
      const lost = backend().expectOne(TOKEN_URL);
      const key = lost.request.headers.get('Idempotency-Key');
      lost.error(new ProgressEvent('error'));
      await settle();
      expire();

      tokens.signOut();
      await settle();

      // Identity: the same token under the same key gives a new pair, not a reuse.
      const closing = backend().expectOne(TOKEN_URL);
      expect(form(closing).get('refresh_token')).toBe('rt-0');
      expect(closing.request.headers.get('Idempotency-Key')).toBe(key);
      closing.flush(response(1));
      await settle();
      backend().expectOne(LOGOUT_URL).flush(null, { status: 204, statusText: '' });
      expect(stored()).toBeNull();
    });
  });

  describe('never where they do not belong', () => {
    it('a pair another server issued is refused before anything is sent', () => {
      const tokens = launch(IdentitySessionGrants);
      const mock = issueMockTokens({ account: 'a1', session: 's1', roles: ['teacher'] });

      expect(() => tokens.adopt(mock)).toThrow();
      expect(tokens.claims()).toBeNull();
      expect(stored()).toBeNull();
    });

    it('tokens kept for another issuer are erased at launch, never presented', async () => {
      localStorage.setItem(
        STORED,
        JSON.stringify({ issuer: 'mock', accessToken: jwt(0), refreshToken: 'rt-0', expiresAt: 0 }),
      );
      const tokens = launch(IdentitySessionGrants);

      await tokens.restore();
      await settle();

      expect(tokens.claims()).toBeNull();
      expect(stored()).toBeNull();
      call();
      await settle();
      const sent = backend().expectOne(ME);
      expect(sent.request.headers.has('Authorization')).toBe(false);
      sent.flush({});
      backend().expectNone(TOKEN_URL);
    });

    it('the mock server’s tokens are never presented, to any address', async () => {
      const tokens = launch(MockSessionGrants);
      await tokens.adopt(issueMockTokens({ account: 'a1', session: 's1', roles: ['teacher'] }));

      expect(tokens.claims()?.account).toBe('a1');
      expect(await tokens.accessToken()).toBeNull();
      expect(await tokens.replacing('anything')).toBeNull();
      call();
      await settle();
      const sent = backend().expectOne(ME);
      expect(sent.request.headers.has('Authorization')).toBe(false);
      sent.flush({});
    });
  });

  it('on a phone: the tokens in the Keychain or the Keystore, none in Web Storage', async () => {
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
    const keychain = new Map<string, string>();
    TestBed.overrideProvider(NATIVE_SECURE_STORAGE, {
      useValue: {
        setKeyPrefix: async () => undefined,
        setDefaultKeychainAccess: async () => undefined,
        setSynchronize: async () => undefined,
        getItem: async (key: string) => keychain.get(key) ?? null,
        setItem: async (key: string, value: string) => void keychain.set(key, value),
        removeItem: async (key: string) => void keychain.delete(key),
        clear: async () => keychain.clear(),
      },
    });
    const tokens = launch(IdentitySessionGrants);

    await tokens.adopt(pair(0));
    expire();
    call();
    await settle();
    backend().expectOne(TOKEN_URL).flush(response(1));
    await settle();
    backend().expectOne(ME).flush({});

    expect(JSON.parse(keychain.get('session-tokens')!).refreshToken).toBe('rt-1');
    const web = Object.keys(localStorage).map((key) => localStorage.getItem(key) ?? '');
    for (const token of [jwt(0), jwt(1), 'rt-0', 'rt-1']) {
      expect(web.some((value) => value.includes(token))).toBe(false);
    }
  });

  it('the next launch finds the tokens kept by this one', async () => {
    await launch(IdentitySessionGrants).adopt(pair(3));

    TestBed.resetTestingModule();
    const next = launch(IdentitySessionGrants);
    await next.restore();

    expect(next.claims()?.roles).toEqual(['TEACHER', 'GEN_3']);
    call();
    await settle();
    const sent = backend().expectOne(ME);
    expect(bearer(sent)).toBe(`Bearer ${jwt(3)}`);
    sent.flush({});
  });
});
