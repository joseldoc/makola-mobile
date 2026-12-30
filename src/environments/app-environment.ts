import { EnvironmentProviders } from '@angular/core';

import { ApiEndpoints } from '@core/services/api-endpoints';

/**
 * What a build configuration chooses (`fileReplacements` in `angular.json`):
 * the address of each service, and the authentication server — its API and
 * its grants, provided together (`provideMockAuth()`, `provideIdentityAuth()`).
 * Only the chosen server's code is bundled: a production build carries no mock.
 */
export interface AppEnvironment {
  readonly api: ApiEndpoints;
  readonly auth: () => EnvironmentProviders;
}
