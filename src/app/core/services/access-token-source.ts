/**
 * Where the access token presented to @makola services comes from — the
 * boundary with the session's tokens and their renewal (`SessionTokens`,
 * provided by `provideSession()`).
 *
 * Contract: both methods resolve the token to present, or `null` when there is
 * none (signed out, session ended, a token no server could have issued); they
 * never reject — a token that cannot be had is no token, and the server's
 * refusal then says what to do. Renewals are serialised behind both: however
 * many requests ask at once, one renewal at most is under way (Identity revokes
 * the whole session when a refresh token is presented twice, beyond 30 s).
 */
export abstract class AccessTokenSource {
  /** The token for a request about to leave — renewed first when it is about to expire. */
  abstract accessToken(): Promise<string | null>;

  /**
   * A token to replace `rejected`, which a service refused (401): renewed once
   * for every request refused with it, or the one a renewal already gave since.
   * `null` when the session cannot be renewed now — or is over.
   */
  abstract replacing(rejected: string): Promise<string | null>;
}
