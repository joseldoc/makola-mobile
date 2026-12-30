import {
  DEFAULT_SPACE,
  Identifier,
  ROLES,
  ROLE_STATUSES,
  Role,
  RoleStatus,
  Session,
} from './auth.model';

/** The roles of the account, in `ROLES` order. */
export function heldRoles(session: Session): Role[] {
  return ROLES.filter((role) => session.roles[role] !== undefined);
}

/**
 * The space a sign-in opens (A-22, decided on 8 November 2026). The server knows
 * no active space: the app decides, in this order —
 * 1. the last space this account used on this device, if the account still holds it;
 * 2. else a space whose step 2 is still to do (`ROLES` order);
 * 3. else the teacher space (`DEFAULT_SPACE`), or the only role held.
 */
export function spaceAtSignIn(session: Session, lastUsed: Role | null): Role {
  const held = heldRoles(session);
  if (lastUsed && held.includes(lastUsed)) return lastUsed;
  const pending = held.find((role) => session.roles[role] === 'setup');
  if (pending) return pending;
  return held.includes(DEFAULT_SPACE) ? DEFAULT_SPACE : held[0];
}

/**
 * « NKOUKA Joseph » → « NJ »: the first letter of the first two words, for the
 * account button. Empty without a name — the button then shows an icon.
 */
export function initialsOf(name: string | undefined): string {
  return (name ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word.charAt(0).toLocaleUpperCase())
    .join('');
}

/**
 * The account's name as the app shows it — « NKOUKA Joseph »: the family name
 * in upper case, as on class lists (a school convention), then the first name.
 * Written once: the mock and Identity's adapter both name an account this way.
 */
export function accountName(firstName: string, lastName: string): string {
  return [lastName.trim().toLocaleUpperCase(), firstName.trim()].filter(Boolean).join(' ');
}

/**
 * `role` takes `status` — added if the account did not hold it. The space shown
 * does not change.
 */
export function withRole(session: Session, role: Role, status: RoleStatus): Session {
  // Adding or updating a role never removes the active one: the result is a
  // Session. TypeScript cannot follow a computed key across the union, hence the cast.
  return { ...session, roles: { ...session.roles, [role]: status } } as Session;
}

/** The same session showing `role`'s space; `null` when the account does not hold it. */
export function showing(session: Session, role: Role): Session | null {
  if (session.roles[role] === undefined) return null;
  // `role` is held: the active role stays one of the account's.
  return { ...session, activeRole: role } as Session;
}

/**
 * What the device keeps of the open session beside its tokens (`SessionStore`,
 * Web Storage `mk.session`): nothing a server would have to vouch for, no token.
 * The account's roles are not here — they are the access token's (`roles`
 * claim); `id` ties the record to the token's account (`sub`).
 */
export interface SessionRecord {
  /** Account id — the tokens' `sub`. */
  readonly id: string;
  /** The contact the session was opened with — not in the token (Identity §7). */
  readonly identifier: Identifier;
  readonly name?: string;
  /** The space shown, reopened at the next launch (when the account still holds it). */
  readonly activeRole: Role;
  /**
   * Step 2 of each role, as last known on this device; a role held without an
   * entry has its step 2 to do. Kept apart from the tokens on purpose: its real
   * source is each step's service (decision of 17 December 2026) — #22 replaces
   * where it comes from, not where the tokens are kept.
   */
  readonly steps: Partial<Record<Role, RoleStatus>>;
}

/**
 * The session the app shows: the roles the token holds (`held`, its claims),
 * each with its step 2 from the record. The space shown is the record's if the
 * account still holds it, otherwise the one a sign-in would open (A-22). `null`
 * when the token holds none of the app's spaces.
 */
export function sessionFrom(held: readonly Role[], record: SessionRecord): Session | null {
  const roles = ROLES.filter((role) => held.includes(role));
  if (!roles.length) return null;
  const statuses = Object.fromEntries(roles.map((role) => [role, record.steps[role] ?? 'setup']));
  const base = {
    id: record.id,
    identifier: record.identifier,
    ...(record.name !== undefined ? { name: record.name } : {}),
  };
  // Every role in `statuses` is held, the first one shown: a Session (cast: computed keys).
  const provisional = { ...base, activeRole: roles[0], roles: statuses } as Session;
  return showing(provisional, spaceAtSignIn(provisional, record.activeRole)) ?? provisional;
}

/** The record of a session, read from storage; anything but the current form is `null`. */
export function parseRecord(value: unknown): SessionRecord | null {
  if (!isRecord(value)) return null;
  const { id, identifier, name, activeRole, steps } = value;
  if (typeof id !== 'string' || !isIdentifier(identifier) || !isRole(activeRole)) return null;
  if (!isRecord(steps)) return null;
  const known = Object.entries(steps).every(([role, status]) => isRole(role) && isStatus(status));
  if (!known) return null;
  return {
    id,
    identifier: { channel: identifier.channel, value: identifier.value },
    ...(typeof name === 'string' ? { name } : {}),
    activeRole,
    steps: { ...steps } as SessionRecord['steps'],
  };
}

/**
 * An account as the mock server keeps it, read from storage, which TypeScript
 * cannot vouch for (`MockAuthApi`). The current form is checked — every role
 * known, every status known, the active role held; the single-role form of
 * earlier versions (`{ role, profileComplete }`) is converted: one role, its
 * step 2 done or not, shown. Anything else: `null`.
 */
export function parseSession(value: unknown): Session | null {
  if (!isRecord(value)) return null;
  const { id, identifier, name } = value;
  if (typeof id !== 'string' || !isIdentifier(identifier)) return null;
  const base = {
    id,
    identifier: { channel: identifier.channel, value: identifier.value },
    ...(typeof name === 'string' ? { name } : {}),
  };

  const { roles, activeRole, role, profileComplete } = value;
  if (isRecord(roles)) {
    const known = Object.entries(roles).every(([held, status]) => isRole(held) && isStatus(status));
    if (!known || !isRole(activeRole) || roles[activeRole] === undefined) return null;
    return { ...base, activeRole, roles: { ...roles } } as Session;
  }

  // Before ID-02: a single role, and whether its step 2 was done.
  if (isRole(role) && typeof profileComplete === 'boolean') {
    // The only role is the active one (cast: a computed key, as in `withRole`).
    return {
      ...base,
      activeRole: role,
      roles: { [role]: profileComplete ? 'ready' : 'setup' },
    } as Session;
  }
  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isIdentifier(value: unknown): value is Identifier {
  return (
    isRecord(value) &&
    (value['channel'] === 'phone' || value['channel'] === 'email') &&
    typeof value['value'] === 'string'
  );
}

function isRole(value: unknown): value is Role {
  return ROLES.includes(value as Role);
}

function isStatus(value: unknown): value is RoleStatus {
  return ROLE_STATUSES.includes(value as RoleStatus);
}
