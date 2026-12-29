import { Service, computed, inject, signal } from '@angular/core';

import { AccessClaims, isSigned, readAccessClaims } from '@core/models/access-token';
import { OAuthRefusal, ProblemRefusal, readRefusal } from '@core/models/api-refusal';
import { newIdempotencyKey } from '@core/models/idempotency-key';
import { HeldTokens, TokenPair, endsSession, holding } from '@core/models/session-tokens';

import { AccessTokenSource } from './access-token-source';
import { SessionGrants } from './session-grants';
import { TokenVault } from './token-vault';

/** Renewed this long before its end: a request never leaves with a token about to expire. */
const RENEW_BEFORE_MS = 30_000;

/** A refusal with which the server ended the session (`endsSession`). */
export type SessionEndRefusal = ProblemRefusal | OAuthRefusal;

/**
 * The open session's tokens (issue #21): held in memory, kept in the secure
 * storage (`TokenVault`), renewed and closed by the server that issued them
 * (`SessionGrants`). The access token given to the interceptor
 * (`AccessTokenSource`), and its claims to `SessionStore` — the account and its
 * roles are read there, never in a state the app writes.
 *
 * - **One renewal at a time.** Identity takes a refresh token once; presented
 *   again beyond 30 s, it revokes the whole session. Every caller — a request
 *   about to leave with a token about to expire, every request refused with the
 *   same token — shares the renewal under way. A request refused with a token
 *   already replaced gets the new one, without a renewal.
 * - **Rotation.** The new pair replaces the old one in memory and in the secure
 *   storage before it is used. The renewal's idempotency key is drawn once per
 *   refresh token, and kept with it until the renewal succeeds: an answer lost
 *   on the network, or an app closed while waiting, sends the same token again
 *   under the same key — a new pair, not a reuse.
 * - **The end of a session.** A renewal refused for good (`endsSession`:
 *   revoked, expired, account suspended or closed) forgets the tokens and keeps
 *   the refusal (`ended`): `SessionStore` goes back to the welcome screen, which
 *   says why. Any other failure — offline above all — keeps the session (D8).
 * - **Signing out** forgets the tokens at once, offline too; the server closes
 *   the session in the background — or never: see `signOut`.
 * - **Never sent where they do not belong.** A pair from another issuer than
 *   the grants' is refused before anything is sent (`adopt`), or erased
 *   (`TokenVault`); an unsigned token — the mock server's — is never presented.
 */
@Service()
export class SessionTokens extends AccessTokenSource {
  private readonly grants = inject(SessionGrants);
  private readonly vault = inject(TokenVault);

  private readonly held = signal<HeldTokens | null>(null);
  private readonly endedBy = signal<SessionEndRefusal | null>(null);
  /** The renewal under way, shared by every caller. */
  private renewal: Promise<string | null> | null = null;
  /**
   * Bumped whenever the tokens are replaced or forgotten: a renewal begun
   * before never writes over what came after it.
   */
  private generation = 0;
  private restoring: Promise<void> | null = null;

  /** Claims of the access token held; `null` without a session. */
  readonly claims = computed<AccessClaims | null>(() => {
    const held = this.held();
    return held ? readAccessClaims(held.accessToken) : null;
  });

  /** The refusal with which the server ended the session, until a new one opens or it is dismissed. */
  readonly ended = this.endedBy.asReadonly();

  /** At launch, once: the tokens kept by the last launch, if any. */
  restore(): Promise<void> {
    this.restoring ??= this.load();
    return this.restoring;
  }

  /**
   * A new session (sign-in, sign-up, accepted invitation): its tokens replace
   * any others at once — `claims` are theirs on return — and the promise
   * resolves once they are kept. Throws, before anything changes, for a pair
   * another server issued or whose claims cannot be read.
   */
  adopt(pair: TokenPair): Promise<void> {
    if (pair.issuer !== this.grants.issuer || !readAccessClaims(pair.accessToken)) {
      throw new Error('Tokens issued by another server than the session grants, or unreadable');
    }
    this.restart();
    const held = holding(pair, Date.now());
    this.held.set(held);
    this.endedBy.set(null);
    return this.vault.save(this.grants.issuer, held);
  }

  /**
   * Signs out: the tokens are forgotten at once, here and in the secure
   * storage. The server is then asked to close the session
   * (`POST /v1/auth/logout`), after a renewal if the access token has expired —
   * in the background, from memory only.
   *
   * Offline, or refused, that call is **abandoned**, never replayed (decision
   * of issue #21). Replaying it would mean keeping the refresh token after
   * signing out, since the logout needs a valid access token (15 min) — the very
   * thing signing out erases. Left open, the session can no longer be renewed
   * by anyone (its refresh token exists nowhere else) and ends at its 90 days
   * (ID-04); the app's access token, forgotten too, would have lasted 15 min.
   */
  signOut(): void {
    const held = this.held();
    this.forget();
    if (held) void this.closeOnServer(held);
  }

  /** The welcome screen has shown why the session ended. */
  dismissEnd(): void {
    this.endedBy.set(null);
  }

  async accessToken(): Promise<string | null> {
    const held = this.held();
    if (!held || !isSigned(held.accessToken)) return null;
    if (!expiresSoon(held, Date.now())) return held.accessToken;
    // Not renewed (no network…): the token as it is — the server decides.
    return (await this.renew()) ?? this.presentable();
  }

  async replacing(rejected: string): Promise<string | null> {
    const held = this.held();
    if (!held || !isSigned(held.accessToken)) return null;
    // Renewed since this request left: the new token, without a renewal.
    if (held.accessToken !== rejected) return held.accessToken;
    return this.renew();
  }

  private async load(): Promise<void> {
    const generation = this.generation;
    const kept = await this.vault.load(this.grants.issuer);
    // A session opened meanwhile wins over the one kept.
    if (!kept || generation !== this.generation) return;
    if (readAccessClaims(kept.accessToken)) this.held.set(kept);
    else void this.vault.clear();
  }

  private renew(): Promise<string | null> {
    if (!this.renewal) {
      const renewal: Promise<string | null> = this.rotate().finally(() => {
        if (this.renewal === renewal) this.renewal = null;
      });
      this.renewal = renewal;
    }
    return this.renewal;
  }

  private async rotate(): Promise<string | null> {
    const generation = this.generation;
    const held = this.held();
    if (!held) return null;
    const key = held.renewalKey ?? newIdempotencyKey();
    if (!held.renewalKey) {
      // Kept before the request leaves: an app closed while waiting sends the
      // same token again under the same key at its next launch.
      const withKey = { ...held, renewalKey: key };
      this.held.set(withKey);
      await this.vault.save(this.grants.issuer, withKey);
      if (generation !== this.generation) return null;
    }
    let pair: TokenPair;
    try {
      pair = await this.grants.renew(held.refreshToken, key);
    } catch (failure) {
      const refusal = readRefusal(failure);
      if (generation === this.generation && endsSession(refusal)) this.end(refusal);
      return null;
    }
    if (generation !== this.generation) return null;
    const next = holding(pair, Date.now());
    this.held.set(next);
    await this.vault.save(this.grants.issuer, next);
    return this.presentable();
  }

  /** The server ended the session: nothing to close there. */
  private end(refusal: SessionEndRefusal): void {
    this.forget();
    this.endedBy.set(refusal);
  }

  private forget(): void {
    this.restart();
    this.held.set(null);
    this.endedBy.set(null);
    void this.vault.clear();
  }

  private restart(): void {
    this.generation++;
    this.renewal = null;
  }

  private presentable(): string | null {
    const held = this.held();
    return held && isSigned(held.accessToken) ? held.accessToken : null;
  }

  private async closeOnServer(held: HeldTokens): Promise<void> {
    try {
      const access = expiresSoon(held, Date.now())
        ? (await this.grants.renew(held.refreshToken, held.renewalKey ?? newIdempotencyKey()))
            .accessToken
        : held.accessToken;
      await this.grants.revoke(access);
    } catch {
      // Abandoned by decision (see `signOut`): the device has already forgotten
      // the session, which nothing on it can renew any more.
    }
  }
}

function expiresSoon(held: HeldTokens, now: number): boolean {
  return now >= held.expiresAt - RENEW_BEFORE_MS;
}
