import { Injectable } from '@angular/core';

import { AccessTokenSource } from './access-token-source';

/**
 * No token yet: the session holds none until real authentication arrives
 * (issue #21, secure storage). Requests leave without `Authorization`.
 */
@Injectable()
export class NoAccessToken extends AccessTokenSource {
  accessToken(): Promise<string | null> {
    return Promise.resolve(null);
  }
}
