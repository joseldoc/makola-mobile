/**
 * HTTP headers the app reads or writes on @makola calls, written once — the
 * mirror of `HeaderNames` in makola-identity's contract.
 */
export const HeaderNames = {
  acceptLanguage: 'Accept-Language',
  authorization: 'Authorization',
  contentType: 'Content-Type',
  idempotencyKey: 'Idempotency-Key',
  retryAfter: 'Retry-After',
} as const;
