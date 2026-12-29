import { identityJwt } from '@core/testing/session';
import { issueMockTokens } from '@core/services/mock-tokens';

import { isSigned, readAccessClaims, spacesOf } from './access-token';

const jwt = (header: unknown, payload: unknown, signature = 'c2ln') =>
  [header, payload]
    .map((part) => btoa(JSON.stringify(part)).replace(/=+$/, ''))
    .concat(signature)
    .join('.');

describe('access token — the claims the app reads, never verified (Identity §7)', () => {
  it('reads the account, the session and the roles', () => {
    const token = identityJwt({ sub: 'a1', sid: 's1', roles: ['TEACHER', 'PARENT'] });

    expect(readAccessClaims(token)).toEqual({
      account: 'a1',
      session: 's1',
      roles: ['TEACHER', 'PARENT'],
    });
  });

  it('a payload in UTF-8 and in base64url is read', () => {
    const payload = { sub: 'é?>', sid: 's1', roles: [] };
    const part = btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(payload))))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');

    expect(readAccessClaims(`eyJhbGciOiJFUzI1NiJ9.${part}.c2ln`)?.account).toBe('é?>');
  });

  const unreadable: [string, string][] = [
    ['not a JWT', 'opaque-token'],
    ['a payload that is not JSON', 'eyJhbGciOiJFUzI1NiJ9.bm90IGpzb24.c2ln'],
    ['no sid', jwt({ alg: 'ES256' }, { sub: 'a1', roles: [] })],
    ['no sub', jwt({ alg: 'ES256' }, { sid: 's1', roles: [] })],
    [
      'roles that are not a list of names',
      jwt({ alg: 'ES256' }, { sub: 'a1', sid: 's1', roles: 'TEACHER' }),
    ],
  ];
  for (const [what, token] of unreadable) {
    it(`${what}: no claims`, () => {
      expect(readAccessClaims(token)).toBeNull();
    });
  }

  it('the app’s spaces among the roles, in the app’s order; the others left out', () => {
    const claims = readAccessClaims(
      identityJwt({ sub: 'a1', sid: 's1', roles: ['SCHOOL_OWNER', 'PARENT', 'ADMIN', 'TEACHER'] }),
    )!;

    expect(spacesOf(claims)).toEqual(['teacher', 'parent']);
    expect(spacesOf({ ...claims, roles: [] })).toEqual([]);
  });

  it('isSigned: Identity’s tokens are, the mock’s are not — nor anything unreadable', () => {
    expect(isSigned(identityJwt({ sub: 'a1', sid: 's1', roles: [] }))).toBe(true);
    const mock = issueMockTokens({ account: 'a1', session: 's1', roles: ['teacher'] });
    expect(isSigned(mock.accessToken)).toBe(false);
    expect(isSigned(jwt({ alg: 'none' }, {}))).toBe(false);
    expect(isSigned(jwt({ alg: 'NONE' }, {}))).toBe(false);
    expect(isSigned(jwt({ alg: 'ES256' }, {}, ''))).toBe(false);
    expect(isSigned(jwt({}, {}))).toBe(false);
    expect(isSigned('opaque-token')).toBe(false);
  });
});
