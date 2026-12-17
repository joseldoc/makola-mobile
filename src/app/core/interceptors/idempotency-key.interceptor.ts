import { HttpContext, HttpContextToken, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';

import { HeaderNames } from '@core/models/header-names';
import { IdempotencyKey } from '@core/models/idempotency-key';
import { API_ENDPOINTS, serviceOf } from '@core/services/api-endpoints';

/** The intention's key, carried by the request (see `IdempotencyKey`). */
export const IDEMPOTENCY_KEY = new HttpContextToken<IdempotencyKey | null>(() => null);

/**
 * `context` (or a new one) carrying the intention's key. An adapter passes the
 * key it is given — drawn by the store at the gesture, kept for every new
 * attempt — and never draws one itself:
 *
 *   http.post(url, body, { context: idempotent(key) })
 */
export function idempotent(key: IdempotencyKey, context = new HttpContext()): HttpContext {
  return context.set(IDEMPOTENCY_KEY, key);
}

/**
 * Writes the request's key into `Idempotency-Key`, unchanged, on calls to a
 * @makola service. A request without a key leaves without the header; a key
 * meant for a @makola service never goes to another address.
 */
export const idempotencyKeyInterceptor: HttpInterceptorFn = (req, next) => {
  const key = req.context.get(IDEMPOTENCY_KEY);
  if (key === null || serviceOf(req.url, inject(API_ENDPOINTS)) === null) return next(req);
  return next(req.clone({ setHeaders: { [HeaderNames.idempotencyKey]: key } }));
};
