import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { withoutAccessToken } from '@core/interceptors/access-token.interceptor';
import { idempotent } from '@core/interceptors/idempotency-key.interceptor';
import { HeaderNames } from '@core/models/header-names';
import { IdempotencyKey } from '@core/models/idempotency-key';
import { IDENTITY_CLIENT_ID, TokenPair, readTokenResponse } from '@core/models/session-tokens';

import { API_ENDPOINTS, apiUrl } from './api-endpoints';
import { SessionGrants } from './session-grants';

/**
 * Renewal and closing of a session by Identity (contract `openapi.yaml`). Not
 * provided yet: it goes with the HTTP `AuthApi` (#22), in place of
 * `provideMockAuth()`.
 *
 * - Renewal: `POST /oauth2/token`, grant `refresh_token`, a form
 *   (`application/x-www-form-urlencoded`) for the public client, without
 *   `Authorization` — an expired access token must not be refused there for
 *   itself — and under the renewal's `Idempotency-Key` (class `KEY`).
 * - Closing: `POST /v1/auth/logout`, no body, with the access token of the
 *   session to close set here: the interceptor keeps it, and never renews for a
 *   request whose token is the caller's. Replayable by nature: an already closed
 *   session answers 204, and `Idempotency-Key` is ignored, so none is sent.
 */
@Injectable()
export class IdentitySessionGrants extends SessionGrants {
  private readonly http = inject(HttpClient);
  private readonly endpoints = inject(API_ENDPOINTS);

  private readonly tokenUrl = apiUrl(this.endpoints, 'identity', '/oauth2/token');

  /** The token endpoint names the issuer: a development server's tokens never reach production's. */
  readonly issuer = this.tokenUrl;

  async renew(refreshToken: string, key: IdempotencyKey): Promise<TokenPair> {
    const form = new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: IDENTITY_CLIENT_ID,
      refresh_token: refreshToken,
    });
    const response = await firstValueFrom(
      this.http.post<unknown>(this.tokenUrl, form.toString(), {
        headers: { [HeaderNames.contentType]: 'application/x-www-form-urlencoded' },
        context: withoutAccessToken(idempotent(key)),
      }),
    );
    const pair = readTokenResponse(response, this.issuer);
    // Not the contract's answer: `readRefusal` reads this as unreadable — the
    // session is kept, and the next renewal goes again under the same key.
    if (!pair) throw new Error('Unreadable token response');
    return pair;
  }

  async revoke(accessToken: string): Promise<void> {
    await firstValueFrom(
      this.http.post(apiUrl(this.endpoints, 'identity', '/v1/auth/logout'), null, {
        headers: { [HeaderNames.authorization]: `Bearer ${accessToken}` },
      }),
    );
  }
}
