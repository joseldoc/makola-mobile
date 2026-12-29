import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { provideIonicAngular } from '@ionic/angular/provide';

import { provideI18n } from '@core/i18n';
import { acceptLanguageInterceptor } from '@core/interceptors/accept-language.interceptor';
import { accessTokenInterceptor } from '@core/interceptors/access-token.interceptor';
import { idempotencyKeyInterceptor } from '@core/interceptors/idempotency-key.interceptor';
import { provideApiEndpoints } from '@core/services/api-endpoints';
import { provideMockAuth } from '@core/services/provide-mock-auth';
import { provideSession } from '@core/store/session/session.store';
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
    // The session's tokens (secure storage, renewal), restored before the first
    // navigation; the interceptor presents their access token.
    provideSession(),
    // Mock authentication server until the backend exists — its API and the
    // grants that renew its tokens, together. Swap both for Identity's HTTP
    // implementations (#22), no screen changes.
    provideMockAuth(),
    // Sample grades server, same: the HTTP implementation will replace it here.
    { provide: StudentRecordApi, useClass: MockStudentRecordApi },
    // 'md' mode: the @makola system follows Material (M2/M3), not Ionic's iOS style.
    provideIonicAngular({ mode: 'md' }),
  ],
};
