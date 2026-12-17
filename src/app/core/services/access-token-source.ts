/**
 * Where the access token presented to @makola services comes from — the
 * boundary with the session's secure storage and its renewal (issue #21).
 * Provided in `app.config.ts`: today `NoAccessToken`, which has none.
 *
 * Contract: resolves the token to present, or `null` when there is none
 * (signed out, session ended); it never rejects — a token that cannot be read
 * is no token, and the server's refusal then says what to do.
 */
export abstract class AccessTokenSource {
  abstract accessToken(): Promise<string | null>;
}
