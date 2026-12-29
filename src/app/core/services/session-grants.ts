import { IdempotencyKey } from '@core/models/idempotency-key';
import { TokenPair } from '@core/models/session-tokens';

/**
 * The server side of an open session: its renewal and its closing (Identity
 * §5.3 and §6 — `POST /oauth2/token` grant `refresh_token`, `POST
 * /v1/auth/logout`). Provided together with the `AuthApi` that opens sessions,
 * by one function (`provideMockAuth()` today): tokens are only renewed or closed
 * by the server that issued them.
 *
 * Both methods reject with what the transport threw — `readRefusal` reads it.
 */
export abstract class SessionGrants {
  /**
   * Who issues the tokens. Tokens kept for another issuer are erased, never
   * presented (`TokenVault`).
   */
  abstract readonly issuer: string;

  /**
   * A new pair for `refreshToken`, which no longer serves (rotation). `key` is
   * the renewal's idempotency key: the same token presented again under it —
   * an answer lost on the way — gives a new pair instead of revoking the session.
   */
  abstract renew(refreshToken: string, key: IdempotencyKey): Promise<TokenPair>;

  /** Closes the session of `accessToken` (its `sid`). Replayable: already closed, it resolves. */
  abstract revoke(accessToken: string): Promise<void>;
}
