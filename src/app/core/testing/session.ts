import { TestBed } from '@angular/core/testing';

import { Session, SessionOpening } from '@core/models/auth.model';
import { SessionRecord, heldRoles } from '@core/models/session';
import { TokenPair, holding } from '@core/models/session-tokens';
import { issueMockTokens, newMockSessionId } from '@core/services/mock-tokens';
import { SECURE_KEY_PREFIX } from '@core/services/secure-storage.service';
import { TOKENS_KEY, keptTokens } from '@core/services/token-vault';
import { SESSION_KEY, SessionStore } from '@core/store/session/session.store';

/**
 * Test support — imported by specs only.
 *
 * What a phone holds after `session` was opened — by the mock server, unless
 * another `pair` is given (Identity's, say, issued for the same account): its tokens,
 * where the secure storage keeps them on the web (`localStorage`, the tests'
 * platform), and the device's record of the session (`mk.session`). The roles are
 * in the tokens' claims; each role's step 2 and the space shown, in the record.
 * The app reads it all at launch: `await restoreSession()`.
 */
export function seedSession(
  session: Session,
  pair: TokenPair = issueMockTokens({
    account: session.id,
    session: newMockSessionId(),
    roles: heldRoles(session),
  }),
  now = Date.now(),
): void {
  localStorage.setItem(SECURE_KEY_PREFIX + TOKENS_KEY, keptTokens(pair.issuer, holding(pair, now)));
  localStorage.setItem(SESSION_KEY, JSON.stringify(recordOf(session)));
}

/** The launch: the session the phone holds, restored as `provideSession()` does before the first navigation. */
export function restoreSession(): Promise<void> {
  return TestBed.inject(SessionStore).restore();
}

/** The device's record of the session, as written (`mk.session`); `null` without one. */
export function storedRecord(): SessionRecord | null {
  return JSON.parse(localStorage.getItem(SESSION_KEY) ?? 'null') as SessionRecord | null;
}

/** Whether the phone holds tokens (the secure storage's web fallback). */
export function storedTokens(): boolean {
  return localStorage.getItem(SECURE_KEY_PREFIX + TOKENS_KEY) !== null;
}

function recordOf(session: Session): SessionRecord {
  return {
    id: session.id,
    identifier: session.identifier,
    ...(session.name !== undefined ? { name: session.name } : {}),
    activeRole: session.activeRole,
    steps: { ...session.roles },
  };
}

/** What a server gives when it opens a session of `account`: the mock's tokens, its name, its steps done. */
export function openingOf(account: Session): SessionOpening {
  const roles = heldRoles(account);
  return {
    tokens: issueMockTokens({ account: account.id, session: newMockSessionId(), roles }),
    ...(account.name !== undefined ? { name: account.name } : {}),
    ready: roles.filter((role) => account.roles[role] === 'ready'),
  };
}

/**
 * A JWT in Identity's form (header ES256, a signature in appearance only), with
 * `claims` in its payload: what the app receives from Identity — and reads
 * without verifying, as it does.
 */
export function identityJwt(claims: {
  sub: string;
  sid: string;
  roles: readonly string[];
}): string {
  const part = (value: unknown) =>
    btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${part({ alg: 'ES256', kid: 'test-key', typ: 'JWT' })}.${part({ ...claims, aud: ['makola-api'] })}.c2lnbmF0dXJl`;
}
