import { provideIdentityAuth } from '@core/services/provide-identity-auth';

import { AppEnvironment } from './app-environment';

/**
 * Development build against a local makola-identity (`npm run start:identity`,
 * configuration `identity`): sign-in and sign-up go to Identity.
 *
 * Identity run locally, profile `dev` (port 8080; `http://localhost:4200` is
 * among its CORS origins): in makola-identity,
 *   docker compose up -d postgres
 *   ./mvnw spring-boot:run -Dspring-boot.run.profiles=dev
 * The codes sent are read on `GET http://localhost:8080/dev/messages` (profile
 * `dev` only) — for an SMS, once `country_config.sms_provider` is `in-memory`
 * for the country (see Identity's `application-dev.yml`).
 */
export const environment: AppEnvironment = {
  api: {
    identity: 'http://localhost:8080',
  },
  auth: provideIdentityAuth,
};
