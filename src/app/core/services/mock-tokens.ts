import { ROLE_CLAIMS } from '@core/models/access-token';
import { ROLES, Role } from '@core/models/auth.model';
import { TokenPair } from '@core/models/session-tokens';

/** Issuer of the mock server's tokens (`MockSessionGrants`), which no other `SessionGrants` accepts. */
export const MOCK_ISSUER = 'mock';

/** Lifetime of a mock access token, as Identity's (§7: 15 min). */
const ACCESS_TOKEN_S = 900;

/** Prefix of a mock refresh token. */
const REFRESH_PREFIX = 'mock-refresh';

/** What a mock session is: whose account, which session, which roles. */
export interface MockSession {
  readonly account: string;
  readonly session: string;
  readonly roles: readonly Role[];
}

/**
 * Tokens of the mock server, in Identity's form (§7): a JWT whose payload carries
 * `sub`, `sid` and `roles` in the contract's values, a refresh token, 15 min —
 * so the app reads the roles in the claims with the mock as with Identity.
 *
 * Never sendable: the JWT is **unsecured** (`alg` `none`, no signature, RFC
 * 7519 §6), which `SessionTokens` never presents to any address; and the pair
 * is kept under the issuer `mock` (`TokenVault`), erased by any other. The
 * refresh token is not opaque: it carries the session, so that the mock server
 * keeps nothing to renew it.
 */
export function issueMockTokens(session: MockSession, now = Date.now()): TokenPair {
  const iat = Math.floor(now / 1000);
  const header = { alg: 'none', typ: 'JWT' };
  const payload = {
    sub: session.account,
    sid: session.session,
    roles: session.roles.map((role) => ROLE_CLAIMS[role]),
    aud: ['makola-api'],
    iat,
    exp: iat + ACCESS_TOKEN_S,
  };
  return {
    issuer: MOCK_ISSUER,
    accessToken: `${encode(header)}.${encode(payload)}.`,
    refreshToken: `${REFRESH_PREFIX}.${encode(session)}.${randomPart()}`,
    expiresIn: ACCESS_TOKEN_S,
  };
}

/** A new session id, for a new opening. */
export function newMockSessionId(): string {
  return `mock-session-${randomPart()}`;
}

/** The session a mock refresh token carries; `null` when it is not one. */
export function readMockRefreshToken(refreshToken: string): MockSession | null {
  const [prefix, body] = refreshToken.split('.');
  if (prefix !== REFRESH_PREFIX || !body) return null;
  try {
    const value: unknown = JSON.parse(decode(body));
    if (typeof value !== 'object' || value === null) return null;
    const { account, session, roles } = value as Record<string, unknown>;
    if (typeof account !== 'string' || typeof session !== 'string' || !Array.isArray(roles))
      return null;
    return { account, session, roles: ROLES.filter((role) => roles.includes(role)) };
  } catch {
    return null;
  }
}

function encode(value: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function decode(value: string): string {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4));
  return new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)));
}

function randomPart(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}
