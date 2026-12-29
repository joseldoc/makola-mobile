import { ErrorHandler, Service, inject } from '@angular/core';

import { HeldTokens } from '@core/models/session-tokens';

import { SecureStorageService } from './secure-storage.service';

/** Key of the session's tokens in the secure storage. */
export const TOKENS_KEY = 'session-tokens';

/** The tokens as kept, with the server that issued them. */
interface KeptTokens extends HeldTokens {
  readonly issuer: string;
}

/**
 * The session's tokens in the secure storage (`SecureStorageService`) — never
 * in Web Storage on a phone. One record, written whole: the access token, the
 * refresh token, the expiry, the renewal key under way.
 *
 * Tokens belong to the server that issued them (`SessionGrants.issuer`): kept
 * for another — the mock server's on a build that talks to Identity, a
 * development server's on a production build — they are erased, never
 * presented.
 *
 * Writes are applied in the order they are asked: an older pair can never be
 * written over a newer one (a refresh token already used would then be presented
 * at the next launch, and the whole session revoked).
 *
 * A storage failure is reported to Angular's `ErrorHandler` and does not stop
 * the app: unreadable, the device holds no session (sign in again); unwritable,
 * the session lasts for this launch only.
 */
@Service()
export class TokenVault {
  private readonly storage = inject(SecureStorageService);
  private readonly errors = inject(ErrorHandler);
  private writes: Promise<void> = Promise.resolve();

  /** The tokens kept for `issuer`; `null` when none, unreadable, or another issuer's (then erased). */
  async load(issuer: string): Promise<HeldTokens | null> {
    await this.writes;
    let raw: string | null;
    try {
      raw = await this.storage.read(TOKENS_KEY);
    } catch (error) {
      this.errors.handleError(error);
      return null;
    }
    if (raw === null) return null;
    const kept = parseKept(raw);
    if (kept?.issuer === issuer) {
      const { issuer: _issuer, ...held } = kept;
      return held;
    }
    void this.clear();
    return null;
  }

  save(issuer: string, tokens: HeldTokens): Promise<void> {
    return this.queue(() => this.storage.write(TOKENS_KEY, keptTokens(issuer, tokens)));
  }

  clear(): Promise<void> {
    return this.queue(() => this.storage.remove(TOKENS_KEY));
  }

  private queue(write: () => Promise<void>): Promise<void> {
    this.writes = this.writes.then(write).catch((error: unknown) => {
      this.errors.handleError(error);
    });
    return this.writes;
  }
}

/** The record written for `tokens` of `issuer`. */
export function keptTokens(issuer: string, tokens: HeldTokens): string {
  const kept: KeptTokens = { issuer, ...tokens };
  return JSON.stringify(kept);
}

function parseKept(raw: string): KeptTokens | null {
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== 'object' || value === null) return null;
    const { issuer, accessToken, refreshToken, expiresAt, renewalKey } = value as Record<
      string,
      unknown
    >;
    if (typeof issuer !== 'string' || typeof accessToken !== 'string') return null;
    if (typeof refreshToken !== 'string' || typeof expiresAt !== 'number') return null;
    return {
      issuer,
      accessToken,
      refreshToken,
      expiresAt,
      ...(typeof renewalKey === 'string' ? { renewalKey } : {}),
    };
  } catch {
    return null;
  }
}
