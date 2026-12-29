import { readAccessClaims } from '@core/models/access-token';
import { readRefusal } from '@core/models/api-refusal';

import { MockSessionGrants } from './mock-session-grants';
import { MOCK_ISSUER, issueMockTokens } from './mock-tokens';

describe('MockSessionGrants — the mock server renews and closes its own sessions', () => {
  const grants = new MockSessionGrants();
  const opened = issueMockTokens({ account: 'a1', session: 's1', roles: ['teacher', 'parent'] });

  afterEach(() => vi.restoreAllMocks());

  it('a renewal: a new pair for the same session and the same roles', async () => {
    const renewed = await grants.renew(opened.refreshToken);

    expect(renewed.issuer).toBe(MOCK_ISSUER);
    expect(renewed.refreshToken).not.toBe(opened.refreshToken);
    expect(readAccessClaims(renewed.accessToken)).toEqual({
      account: 'a1',
      session: 's1',
      roles: ['TEACHER', 'PARENT'],
    });
  });

  it('a token it did not issue: the session is over, as Identity says it', async () => {
    const failure = await grants.renew('rt-from-elsewhere').catch((e: unknown) => e);

    expect(readRefusal(failure)).toMatchObject({ kind: 'problem', code: 'SESSION_EXPIRED' });
  });

  it('offline, both fail as a request would — no answer', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);

    expect(readRefusal(await grants.renew(opened.refreshToken).catch((e: unknown) => e))).toEqual({
      kind: 'network',
    });
    expect(readRefusal(await grants.revoke().catch((e: unknown) => e))).toEqual({
      kind: 'network',
    });
  });
});
