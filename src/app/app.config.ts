import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { provideIonicAngular } from '@ionic/angular/provide';

import { provideI18n } from '@core/i18n';
import { acceptLanguageInterceptor } from '@core/interceptors/accept-language.interceptor';
import { accessTokenInterceptor } from '@core/interceptors/access-token.interceptor';
import { idempotencyKeyInterceptor } from '@core/interceptors/idempotency-key.interceptor';
import { AccessTokenSource } from '@core/services/access-token-source';
import { provideApiEndpoints } from '@core/services/api-endpoints';
import { AuthApi } from '@core/services/auth-api';
import { MockAuthApi } from '@core/services/mock-auth-api';
import { NoAccessToken } from '@core/services/no-access-token';
import { provideTheme } from '@core/store/theme/theme.store';

import { MockStudentRecordApi } from './student/services/mock-student-record-api';
import { StudentRecordApi } from './student/services/student-record-api';

import { environment } from '../environments/environment';

import { routes } from './app.routes';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes, withComponentInputBinding()),
    provideI18n(),
    // Light or dark, from the first screen: the phone's setting or the user's choice.
    provideTheme(),
    // HTTP foundation of the adapters to come: each interceptor acts only on the
    // @makola addresses below, set per build configuration (src/environments/).
    provideHttpClient(
      withInterceptors([
        acceptLanguageInterceptor,
        idempotencyKeyInterceptor,
        accessTokenInterceptor,
      ]),
    ),
    provideApiEndpoints(environment.api),
    // No token until real authentication (issue #21): requests leave without one.
    { provide: AccessTokenSource, useClass: NoAccessToken },
    // Mock authentication server until the backend exists —
    // swap for the HTTP implementation, no screen changes.
    { provide: AuthApi, useClass: MockAuthApi },
    // Sample grades server, same: the HTTP implementation will replace it here.
    { provide: StudentRecordApi, useClass: MockStudentRecordApi },
    // 'md' mode: the @makola system follows Material (M2/M3), not Ionic's iOS style.
    provideIonicAngular({ mode: 'md' }),
  ],
};
