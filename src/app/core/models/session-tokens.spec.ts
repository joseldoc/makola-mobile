import { HttpErrorResponse } from '@angular/common/http';

import { identityJwt } from '@core/testing/session';

import { readRefusal } from './api-refusal';
import { endsSession, holding, readTokenResponse } from './session-tokens';

const ISSUER = 'https://identity.test/oauth2/token';
const access = identityJwt({ sub: 'a1', sid: 's1', roles: ['TEACHER'] });

describe('readTokenResponse — Identity’s token response, whole or not at all', () => {
  const response = {
    access_token: access,
    refresh_token: 'rt-1',
    expires_in: 900,
    token_type: 'Bearer',
  };

  it('reads the pair, with its issuer', () => {
    expect(readTokenResponse(response, ISSUER)).toEqual({
      issuer: ISSUER,
      accessToken: access,
      refreshToken: 'rt-1',
      expiresIn: 900,
    });
  });

  const halves: [string, unknown][] = [
    ['no refresh token (a service token)', { ...response, refresh_token: undefined }],
    ['an empty refresh token', { ...response, refresh_token: '' }],
    ['no lifetime', { ...response, expires_in: undefined }],
    ['another token type', { ...response, token_type: 'MAC' }],
    ['an access token whose claims cannot be read', { ...response, access_token: 'opaque' }],
    ['not an object', 'access_token=x'],
  ];
  for (const [what, body] of halves) {
    it(`${what}: nothing`, () => {
      expect(readTokenResponse(body, ISSUER)).toBeNull();
    });
  }

  it('holding: the expiry on this device’s clock, no renewal under way', () => {
    const pair = readTokenResponse(response, ISSUER)!;

    expect(holding(pair, 1_000)).toEqual({
      accessToken: access,
      refreshToken: 'rt-1',
      expiresAt: 901_000,
    });
  });
});

describe('endsSession — which refused renewal ends the session', () => {
  const answer = (status: number, error: unknown) =>
    readRefusal(new HttpErrorResponse({ status, error }));
  const grant = (code: string) => ({ error: 'invalid_grant', code, severity: 'error' });

  const ends: [string, ReturnType<typeof answer>][] = [
    ['SESSION_EXPIRED (400)', answer(400, grant('SESSION_EXPIRED'))],
    ['ACCOUNT_SUSPENDED (403, RI-14)', answer(403, grant('ACCOUNT_SUSPENDED'))],
    ['ACCOUNT_CLOSED (409, RI-15)', answer(409, grant('ACCOUNT_CLOSED'))],
    ['ACCOUNT_CLOSURE_PENDING (409)', answer(409, grant('ACCOUNT_CLOSURE_PENDING'))],
    ['an OAuth refusal of the client', answer(401, { error: 'invalid_client' })],
  ];
  for (const [what, refusal] of ends) {
    it(`${what}: ended`, () => {
      expect(endsSession(refusal)).toBe(true);
    });
  }

  const kept: [string, ReturnType<typeof answer>][] = [
    ['no network', answer(0, null)],
    ['a server failure', answer(503, { code: 'X', status: 503, title: 'Unavailable' })],
    ['a wait (429)', answer(429, { error: 'invalid_grant', code: 'TOO_MANY_REQUESTS' })],
    ['a timeout (408)', answer(408, { status: 408, title: 'Request Timeout' })],
    ['a captive portal’s page', answer(403, '<html>Wi-Fi login</html>')],
    ['an unreadable answer', readRefusal(new Error('Unreadable token response'))],
  ];
  for (const [what, refusal] of kept) {
    it(`${what}: kept`, () => {
      expect(endsSession(refusal)).toBe(false);
    });
  }
});
