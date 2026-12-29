import {
  HttpContext,
  HttpContextToken,
  HttpErrorResponse,
  HttpInterceptorFn,
  HttpRequest,
} from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, defer, switchMap, throwError } from 'rxjs';

import { HeaderNames } from '@core/models/header-names';
import { AccessTokenSource } from '@core/services/access-token-source';
import { API_ENDPOINTS, MakolaService, serviceOf } from '@core/services/api-endpoints';

/**
 * The services that receive the access token: those that verify Identity's
 * tokens. Extended consciously, one service at a time — never by matching any
 * address: a token sent elsewhere is a token given away.
 */
const TOKEN_BEARING_SERVICES: ReadonlySet<MakolaService> = new Set<MakolaService>(['identity']);

/**
 * Marks a request that must leave without the access token, even to a
 * token-bearing service — the public routes of sign-in (`POST /v1/auth/codes`,
 * `/oauth2/token`): an expired token sent there could be refused for itself
 * before the route is reached.
 */
export const WITHOUT_ACCESS_TOKEN = new HttpContextToken<boolean>(() => false);

/** `context` (or a new one) marked `WITHOUT_ACCESS_TOKEN`. */
export function withoutAccessToken(context = new HttpContext()): HttpContext {
  return context.set(WITHOUT_ACCESS_TOKEN, true);
}

/**
 * `Authorization: Bearer <token>` on calls to a token-bearing service, when
 * `AccessTokenSource` has a token. No token, no header — never an empty one.
 * A header set by the caller (a service client's credentials, the logout's own
 * token) is kept, and such a request is never renewed for.
 *
 * Refused with 401, the request is sent again once, with the token
 * `AccessTokenSource.replacing` gives — one renewal shared by every request
 * refused with the same token. A 401 to the request sent again goes to the
 * caller as it is: never a second renewal, never a loop. Sending it again is
 * safe: a 401 means the service refused the request before doing anything, and
 * the clone keeps its headers — `Idempotency-Key` included.
 */
export const accessTokenInterceptor: HttpInterceptorFn = (req, next) => {
  const service = serviceOf(req.url, inject(API_ENDPOINTS));
  if (
    service === null ||
    !TOKEN_BEARING_SERVICES.has(service) ||
    req.context.get(WITHOUT_ACCESS_TOKEN) ||
    req.headers.has(HeaderNames.authorization)
  ) {
    return next(req);
  }
  const source = inject(AccessTokenSource);
  return defer(() => source.accessToken()).pipe(
    switchMap((token) => {
      if (!token) return next(req);
      return next(bearing(req, token)).pipe(
        catchError((failure: unknown) => {
          if (!(failure instanceof HttpErrorResponse) || failure.status !== 401) {
            return throwError(() => failure);
          }
          return defer(() => source.replacing(token)).pipe(
            switchMap((renewed) =>
              renewed && renewed !== token
                ? next(bearing(req, renewed))
                : throwError(() => failure),
            ),
          );
        }),
      );
    }),
  );
};

function bearing<T>(req: HttpRequest<T>, token: string): HttpRequest<T> {
  return req.clone({ setHeaders: { [HeaderNames.authorization]: `Bearer ${token}` } });
}
