import { apiUrl, ApiEndpoints, serviceOf } from './api-endpoints';

describe('ApiEndpoints — the @makola addresses, and nothing else', () => {
  const endpoints: ApiEndpoints = { identity: 'https://identity.test/' };

  it('builds an address on a service, whatever the slashes', () => {
    expect(apiUrl(endpoints, 'identity', '/v1/auth/codes')).toBe(
      'https://identity.test/v1/auth/codes',
    );
    expect(apiUrl(endpoints, 'identity', 'oauth2/token')).toBe(
      'https://identity.test/oauth2/token',
    );
  });

  it('recognises the addresses of a service, on a path boundary only', () => {
    expect(serviceOf('https://identity.test/v1/me', endpoints)).toBe('identity');
    expect(serviceOf('https://identity.test', endpoints)).toBe('identity');
    expect(serviceOf('https://identity.test?x=1', endpoints)).toBe('identity');

    expect(serviceOf('https://identity.test.example/v1/me', endpoints)).toBeNull();
    expect(serviceOf('https://identity.testing/v1/me', endpoints)).toBeNull();
    expect(serviceOf('https://elsewhere.example/v1/me', endpoints)).toBeNull();
    expect(serviceOf('/v1/me', endpoints)).toBeNull();
  });

  it('an empty address matches nothing — not even a relative one', () => {
    expect(serviceOf('/v1/me', { identity: '' })).toBeNull();
    expect(serviceOf('https://identity.test/v1/me', { identity: ' ' })).toBeNull();
  });
});
