import { EnvironmentProviders, makeEnvironmentProviders } from '@angular/core';

import { AuthApi } from './auth-api';
import { MockAuthApi } from './mock-auth-api';
import { MockSessionGrants } from './mock-session-grants';
import { SessionGrants } from './session-grants';

/**
 * The mock authentication server, whole: the API that opens sessions and the
 * grants that renew and close them — together, so that its tokens are only ever
 * handled by it. For `npm start` and the tests; Identity's HTTP implementations
 * are provided the same way by `provideIdentityAuth()`, without a screen
 * changing. The build configuration chooses (`src/environments/`).
 */
export function provideMockAuth(): EnvironmentProviders {
  return makeEnvironmentProviders([
    { provide: AuthApi, useClass: MockAuthApi },
    { provide: SessionGrants, useClass: MockSessionGrants },
  ]);
}
