import { provideMockAuth } from '@core/services/provide-mock-auth';

import { AppEnvironment } from './app-environment';

/**
 * Development build (`npm start`, `ng build --configuration development`) and
 * the unit tests: the mock authentication server — no request leaves for
 * sign-in. Identity's address is the local one (`environment.identity.ts`
 * says how to run it), unused by the mock.
 */
export const environment: AppEnvironment = {
  api: {
    identity: 'http://localhost:8080',
  },
  auth: provideMockAuth,
};
