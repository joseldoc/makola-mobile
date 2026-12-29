import { readAccessClaims } from './access-token';
import { ApiRefusal, OAuthRefusal, ProblemRefusal } from './api-refusal';
import { IdempotencyKey } from './idempotency-key';

/**
 * The tokens a token response gives (Identity §7, `TokenResponse`): the access
 * token (JWT, 15 min, never beyond the session's end) and the refresh token
 * (opaque, single use, rotated at every renewal, 90 days sliding, ID-04).
 */
export interface TokenPair {
  /**
   * Who issued them (`SessionGrants.issuer`): only that server renews or closes
   * them — a pair from another is refused before anything is sent.
   */
  readonly issuer: string;
  readonly accessToken: string;
  readonly refreshToken: string;
  /** Lifetime of the access token, in seconds (`expires_in`). */
  readonly expiresIn: number;
}

/**
 * The session's tokens as the device holds them (`SessionTokens`, `TokenVault`).
 * In the secure storage only — never in Web Storage on a phone.
 */
export interface HeldTokens {
  readonly accessToken: string;
  readonly refreshToken: string;
  /**
   * When the access token expires, on this device's clock: `expires_in` counted
   * from its receipt. Never compared with the token's `exp`: a phone's clock is
   * often minutes off, `expires_in` is not.
   */
  readonly expiresAt: number;
  /**
   * The key of the renewal under way for `refreshToken`, kept until it
   * succeeds. A renewal whose answer was lost is sent again under the same key:
   * Identity then gives a new pair instead of seeing a reuse, for 10 min
   * (`/oauth2/token`, `refresh_token`). Without it, only 30 s are tolerated, and
   * beyond them the whole session is revoked.
   */
  readonly renewalKey?: IdempotencyKey;
}

/** `client_id` of the app: the contract's only public client. */
export const IDENTITY_CLIENT_ID = 'makola-mobile';

/** The tokens to hold for `pair`, received at `now` (ms): a new pair has no renewal under way. */
export function holding(pair: TokenPair, now: number): HeldTokens {
  return {
    accessToken: pair.accessToken,
    refreshToken: pair.refreshToken,
    expiresAt: now + pair.expiresIn * 1000,
  };
}

/**
 * A token response of `issuer`, read: the pair, or `null` when a member is
 * missing or the access token's claims cannot be read — never half a pair.
 * `second_factor` is not read: the app has no space for a session that awaits
 * one (its token carries no role).
 */
export function readTokenResponse(body: unknown, issuer: string): TokenPair | null {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return null;
  const response = body as Record<string, unknown>;
  const { access_token, refresh_token, expires_in, token_type } = response;
  if (typeof access_token !== 'string' || typeof refresh_token !== 'string') return null;
  if (refresh_token === '' || typeof expires_in !== 'number' || expires_in <= 0) return null;
  if (typeof token_type !== 'string' || token_type.toLowerCase() !== 'bearer') return null;
  if (!readAccessClaims(access_token)) return null;
  return { issuer, accessToken: access_token, refreshToken: refresh_token, expiresIn: expires_in };
}

/**
 * Whether a refused renewal ends the session: a refusal in the contract's form
 * (`GrantRejection`, `Problem`, OAuth error) with a 4xx status other than 408
 * and 429 — `SESSION_EXPIRED` (token unknown or reused, session revoked or
 * expired), `ACCOUNT_SUSPENDED` (RI-14), `ACCOUNT_CLOSED`,
 * `ACCOUNT_CLOSURE_PENDING` (RI-15)…
 *
 * No answer, a server failure, a wait, or an answer that is not the contract's
 * (a captive portal's page) keep the session: offline, an expired access token
 * blocks nothing (Identity §5.3, D8). The next request tries again, under the
 * same renewal key. `registration_required` is no answer to a renewal: kept.
 */
export function endsSession(refusal: ApiRefusal): refusal is ProblemRefusal | OAuthRefusal {
  switch (refusal.kind) {
    case 'problem':
    case 'oauth':
      return refusal.status >= 400 && refusal.status < 500 && ![408, 429].includes(refusal.status);
    case 'registration-required':
    case 'network':
    case 'unreadable':
      return false;
  }
}
