import { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';

import { HeaderNames } from '@core/models/header-names';
import { API_ENDPOINTS, serviceOf } from '@core/services/api-endpoints';
import { LanguageStore } from '@core/store/language/language.store';

/**
 * `Accept-Language` in the interface language, on every call to a @makola
 * service — and only there: another address learns nothing of the user.
 * Identity writes its refusals (`detail`) in that language and answers French
 * to any other (RI-19): English is sent, never left to the browser's header.
 * A header set by the caller is kept.
 */
export const acceptLanguageInterceptor: HttpInterceptorFn = (req, next) => {
  const endpoints = inject(API_ENDPOINTS);
  if (serviceOf(req.url, endpoints) === null || req.headers.has(HeaderNames.acceptLanguage)) {
    return next(req);
  }
  const language = inject(LanguageStore).language();
  return next(req.clone({ setHeaders: { [HeaderNames.acceptLanguage]: language } }));
};
