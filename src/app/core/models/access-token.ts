import { ROLES, Role } from './auth.model';

/**
 * What the app reads in an access token of Identity (§7): whose account, which
 * session, which roles.
 *
 * The token is a JWT signed ES256 by Identity. The app reads its payload
 * **without checking the signature**: it holds no key and needs none, because
 * these claims only decide what the app shows (which spaces, A-22, ID-02) —
 * never what the server allows. Every service verifies the token itself; a
 * token misread here is refused there, never trusted because of this reading.
 */
export interface AccessClaims {
  /** Account id — the `sub` claim. */
  readonly account: string;
  /** Session id — the `sid` claim, the session `POST /v1/auth/logout` closes. */
  readonly session: string;
  /**
   * The account's roles as the contract writes them (`TEACHER`, `PARENT`,
   * `SCHOOL_OWNER`, `ADMIN`); empty while a session awaits a second factor.
   */
  readonly roles: readonly string[];
}

/**
 * The contract's value of each role in the `roles` claim. A new space is an
 * entry here — the type requires one. `SCHOOL_OWNER` and `ADMIN` have no space
 * in the app: they are left out.
 */
export const ROLE_CLAIMS: Readonly<Record<Role, string>> = {
  teacher: 'TEACHER',
  parent: 'PARENT',
};

/** The claims of `token`, or `null` when it is not a JWT whose payload carries them. */
export function readAccessClaims(token: string): AccessClaims | null {
  const payload = segment(token, 1);
  if (!payload) return null;
  const { sub, sid, roles } = payload;
  if (typeof sub !== 'string' || sub === '' || typeof sid !== 'string' || sid === '') return null;
  if (!Array.isArray(roles) || !roles.every((role) => typeof role === 'string')) return null;
  return { account: sub, session: sid, roles: [...roles] };
}

/** The app's spaces among the claims' roles, in `ROLES` order. */
export function spacesOf(claims: AccessClaims): Role[] {
  return ROLES.filter((role) => claims.roles.includes(ROLE_CLAIMS[role]));
}

/**
 * Whether `token` carries a signature: its header names an algorithm other than
 * `none`, and its third part is not empty. Identity signs every token ES256; an
 * unsecured JWT (RFC 7519 §6) is the mock server's (`mock-tokens.ts`), and is
 * never presented to a service, whatever its address.
 *
 * Read from the header, never verified (see `AccessClaims`): this only keeps the
 * app from sending a token that no server could have issued.
 */
export function isSigned(token: string): boolean {
  const header = segment(token, 0);
  const alg = header?.['alg'];
  return typeof alg === 'string' && alg.toLowerCase() !== 'none' && token.split('.')[2] !== '';
}

/** The JSON object in part `index` of a compact JWT, or `null`. */
function segment(token: string, index: number): Record<string, unknown> | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const value: unknown = JSON.parse(base64UrlDecode(parts[index]));
    return typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/** base64url (RFC 4648 §5, no padding) to UTF-8 text. */
function base64UrlDecode(value: string): string {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  return new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)));
}
