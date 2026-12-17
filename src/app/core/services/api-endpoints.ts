import { InjectionToken, Provider } from '@angular/core';

/**
 * Base address of each @makola service the app calls, one entry per service.
 * Set per build configuration (`src/environments/`, `fileReplacements` in
 * `angular.json`) and provided once in `app.config.ts`: never written in a
 * service. Calling a new service is a new entry here and in both environment
 * files — and a conscious choice in each interceptor's scope.
 */
export interface ApiEndpoints {
  /** makola-identity: sign-in codes, tokens, accounts, invitations. */
  readonly identity: string;
}

/** A @makola service the app knows the address of. */
export type MakolaService = keyof ApiEndpoints;

export const API_ENDPOINTS = new InjectionToken<ApiEndpoints>('API_ENDPOINTS');

export function provideApiEndpoints(endpoints: ApiEndpoints): Provider {
  return { provide: API_ENDPOINTS, useValue: endpoints };
}

/**
 * Full address of `path` on `service` — the way adapters build an address:
 * `apiUrl(endpoints, 'identity', '/v1/auth/codes')`.
 */
export function apiUrl(endpoints: ApiEndpoints, service: MakolaService, path: string): string {
  return `${trimBase(endpoints[service])}/${path.replace(/^\/+/, '')}`;
}

/**
 * The @makola service `url` belongs to, or `null` for any other address. The
 * base must be followed by `/`, `?` or nothing: `https://identity.example`
 * does not match `https://identity.example.org`. An empty base matches nothing.
 */
export function serviceOf(url: string, endpoints: ApiEndpoints): MakolaService | null {
  for (const service of Object.keys(endpoints) as MakolaService[]) {
    const base = trimBase(endpoints[service]);
    if (!base) continue;
    if (url === base || url.startsWith(`${base}/`) || url.startsWith(`${base}?`)) return service;
  }
  return null;
}

function trimBase(base: string): string {
  return base.trim().replace(/\/+$/, '');
}
