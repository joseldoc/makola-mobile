import { ApiEndpoints } from '@core/services/api-endpoints';

/**
 * Production build (`ng build`, the default configuration). The development
 * build replaces this file with `environment.development.ts` (`fileReplacements`
 * in `angular.json`): both export the same shape.
 *
 * The production address of Identity is not chosen yet: `.invalid` is a
 * reserved domain (RFC 2606) that never resolves, so a build made before that
 * choice calls no one by mistake. To be replaced once Identity is hosted.
 */
export const environment: { readonly api: ApiEndpoints } = {
  api: {
    identity: 'https://identity.makola.invalid',
  },
};
