import { EnvironmentProviders, makeEnvironmentProviders } from '@angular/core';

import { AuthApi } from './auth-api';
import { DeferredIdentityAuthApi } from './deferred-identity-auth-api';
import { IdentitySessionGrants } from './identity-session-grants';
import { SessionGrants } from './session-grants';

/**
 * makola-identity as the authentication server, whole: the API that opens
 * sessions and the grants that renew and close them — together, as
 * `provideMockAuth()` provides the mock's, so that Identity's tokens are only
 * ever handled by Identity. Chosen per build configuration (`src/environments/`).
 */
export function provideIdentityAuth(): EnvironmentProviders {
  return makeEnvironmentProviders([
    // The adapter itself loads at the first call, out of the initial bundle.
    { provide: AuthApi, useClass: DeferredIdentityAuthApi },
    { provide: SessionGrants, useClass: IdentitySessionGrants },
  ]);
}
