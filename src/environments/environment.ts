import { provideIdentityAuth } from '@core/services/provide-identity-auth';

import { AppEnvironment } from './app-environment';

/**
 * Production build (`ng build`, the default configuration): makola-identity.
 * The development builds replace this file (`fileReplacements` in
 * `angular.json`): `environment.development.ts` (the mock, `npm start` and the
 * tests), `environment.identity.ts` (a local Identity, `npm run start:identity`).
 *
 * **Not to be published before #24**: the invitation flow is not served by
 * Identity's adapter yet — a parent cannot join (`invitation-unavailable`).
 *
 * The production address of Identity is not chosen yet: `.invalid` is a
 * reserved domain (RFC 2606) that never resolves, so a build made before that
 * choice calls no one by mistake. To be replaced once Identity is hosted.
 */
export const environment: AppEnvironment = {
  api: {
    identity: 'https://identity.makola.invalid',
  },
  auth: provideIdentityAuth,
};
