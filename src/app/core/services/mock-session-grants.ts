import { HttpErrorResponse } from '@angular/common/http';
import { Injectable } from '@angular/core';

import { TokenPair } from '@core/models/session-tokens';

import { MOCK_ISSUER, issueMockTokens, readMockRefreshToken } from './mock-tokens';
import { SessionGrants } from './session-grants';

/**
 * Renewal and closing of a session by the mock server — no request leaves.
 * Provided with `MockAuthApi` (`provideMockAuth()`), which opens its sessions.
 *
 * Renewal gives a new pair for the same session and the same roles; closing
 * has nothing to close. Offline, both fail as a request would — no answer —
 * which keeps the session, as with Identity (§5.3). Neither reuse detection nor
 * suspension is simulated.
 */
@Injectable()
export class MockSessionGrants extends SessionGrants {
  readonly issuer = MOCK_ISSUER;

  async renew(refreshToken: string): Promise<TokenPair> {
    this.network();
    const session = readMockRefreshToken(refreshToken);
    if (!session) {
      // As Identity answers an unknown refresh token: the session is over.
      throw new HttpErrorResponse({
        status: 400,
        error: { error: 'invalid_grant', code: 'SESSION_EXPIRED', severity: 'error' },
      });
    }
    return issueMockTokens(session);
  }

  async revoke(): Promise<void> {
    this.network();
  }

  /** No network, no answer: what `HttpClient` throws then (status 0). */
  private network(): void {
    if (!navigator.onLine) throw new HttpErrorResponse({ status: 0 });
  }
}
