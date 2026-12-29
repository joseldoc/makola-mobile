import { EnvironmentProviders, makeEnvironmentProviders } from '@angular/core';

import { AuthApi } from './auth-api';
import { MockAuthApi } from './mock-auth-api';
import { MockSessionGrants } from './mock-session-grants';
import { SessionGrants } from './session-grants';

/**
 * The mock authentication server, whole: the API that opens sessions and the
 * grants that renew and close them — together, so that its tokens are only ever
 * handled by it. Identity's HTTP implementations (#22) will be provided the same
 * way, in place of this one, without a screen changing.
 */
export function provideMockAuth(): EnvironmentProviders {
  return makeEnvironmentProviders([
    { provide: AuthApi, useClass: MockAuthApi },
    { provide: SessionGrants, useClass: MockSessionGrants },
  ]);
}
