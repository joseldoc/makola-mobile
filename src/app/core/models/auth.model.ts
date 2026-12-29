import type { Language } from '@core/i18n/language';

import { CountryCode } from './country';
import type { TokenPair } from './session-tokens';

/**
 * The two spaces the app serves (functional spec §8); an account holds one or
 * both (ID-02). Identity also knows `SCHOOL_OWNER` and `ADMIN`: the HTTP adapter
 * will keep `TEACHER` and `PARENT` only — the app has no space for the others.
 */
export type Role = 'teacher' | 'parent';

export const ROLES: Role[] = ['teacher', 'parent'];

/**
 * The space a sign-in opens when nothing else decides (A-22, 8 November 2026):
 * no space remembered on this device, no step 2 left to do.
 */
export const DEFAULT_SPACE: Role = 'teacher';

/**
 * Where a role of the account stands. `setup`: its step 2 is still to do — the
 * teacher profile (US-P01), the parent's alert settings (RM-16, US-PA01).
 * `ready`: its space opens. Each role has its own, done independently.
 */
export type RoleStatus = 'setup' | 'ready';

export const ROLE_STATUSES: RoleStatus[] = ['setup', 'ready'];

/** Email **or** phone — never a password: access goes through a one-time code (US-P01). */
export type Channel = 'phone' | 'email';

export interface Identifier {
  channel: Channel;
  /** International phone number without spaces (« +242066123456 ») or lower-case email. */
  value: string;
}

/** Why a code is requested — changes the refusals the server can return. */
export type Intent = 'sign-up' | 'sign-in' | 'invitation';

export interface CodeRequest {
  /**
   * The challenge the code was sent for — presented back with the code typed
   * (Identity: `challengeId`). Opaque to the app; a new code request replaces it.
   */
  challenge: string;
  /** Anti-spam delay before a new code can be requested, in seconds. */
  resendIn: number;
}

/** A code typed, for the challenge it was sent for. */
export interface CodeEntry {
  identifier: Identifier;
  challenge: string;
  code: string;
}

/**
 * Right code, no account for the identifier: the next step of a sign-up
 * (Identity: `registration_required`). The account is created with it at the
 * end of the teacher's sign-up (`AuthApi.register`) — single use, short-lived.
 */
export interface Registration {
  /** Opaque to the app: presented once, with the new account's details. */
  readonly token: string;
  /** Validity from its receipt, in seconds (10 min at Identity). */
  readonly expiresIn: number;
}

/** What a right code gives: a session, or the registration of an account to create. */
export type CodeOutcome =
  | { readonly kind: 'session'; readonly opening: SessionOpening }
  | { readonly kind: 'registration'; readonly registration: Registration };

export type Level = 'primary' | 'middle' | 'high' | 'university';

/** The documents a new account accepts, explicitly, in their current version (RI-16). */
export interface AcceptedTerms {
  /** Terms of use. */
  terms: boolean;
  privacy: boolean;
}

/**
 * What a new teacher account is created with (US-P01, ID-01): the name, the
 * country and the documents accepted. Asked only when an account is created —
 * an account that exists already has them (A-21: a parent becoming a teacher).
 */
export interface AccountDetails {
  /** Family name — upper-case on class lists, a school convention. */
  lastName: string;
  firstName: string;
  /** Deduced from the phone number's calling code; asked only for an email sign-up. */
  country: CountryCode;
  accepted: AcceptedTerms;
}

/** An account to create: its details, and the language of its messages (RI-19) — the interface's. */
export interface NewAccount extends AccountDetails {
  language: Language;
}

/**
 * The teacher's step 2 (US-P01; decision of 17 December 2026, issue #22): what
 * they teach, at which levels, and where. Kept by Identity
 * (`PUT /v1/me/teacher-profile`): the step is done when it exists.
 */
export interface TeachingProfile {
  /** Codes of `SUBJECTS` (`maths`, `physics`…): 1 to 10. */
  subjects: string[];
  levels: Level[];
  /** The city only — never the exact address (RM-07). */
  city: string;
}

/** Parent invitation: 6-digit code, single use, 7 days (RM-12). */
export interface Invitation {
  code: string;
  student: string;
  classroom: string;
  school: string;
  teacher: string;
  subject: string;
}

/**
 * Parental consents a parent gives when accepting an invitation (RI-20): the
 * processing of the child's data, and their storage outside the country of the
 * parent–child link (hosting in Europe, ID-10).
 *
 * The values are Identity's document identifiers (glossary: `CHILD_DATA`,
 * `CROSS_BORDER_TRANSFER`), read in the invitation preview (`requiredConsents`)
 * and sent back in the acceptance (`consents`), and listed again by
 * `GET /v1/me/consents` for their withdrawal: kept verbatim, the HTTP adapter
 * passes them through instead of keeping a translation table in step.
 *
 * Which ones are asked is server data (`country_config.parental_consents`, union
 * of the parent's and the inviting teacher's countries): the app never works it
 * out, it shows what the server asks for. `TERMS` and `PRIVACY` (RI-16), also in
 * `requiredConsents` for an account to create, are not collected by any screen yet.
 */
export type ParentalConsent = 'CHILD_DATA' | 'CROSS_BORDER_TRANSFER';

/** Every parental consent, in the order the consent screen shows them. */
export const PARENTAL_CONSENTS: ParentalConsent[] = ['CHILD_DATA', 'CROSS_BORDER_TRANSFER'];

/** Accepting an invitation: the invitation, and the consents given for it (RI-20). */
export interface InvitationAcceptance {
  invitation: Invitation;
  consents: ParentalConsent[];
}

/** The parent's five alert settings (RM-16). */
export interface ParentAlerts {
  newGrade: boolean;
  gradeBelowPass: boolean;
  testAnnounced: boolean;
  reportCardAvailable: boolean;
  weeklySummary: boolean;
}

/**
 * What opening a session gives — a sign-in, a sign-up, an accepted invitation.
 * The account (`sub`) and its roles (`roles`) are in the access token's claims,
 * read by `SessionStore` (`readAccessClaims`), never repeated here.
 */
export interface SessionOpening {
  /** Tokens of the new session, kept in the secure storage (`SessionTokens`). */
  readonly tokens: TokenPair;
  /** The account's name, when it has one — not in the token (Identity §7: no name, number nor email). */
  readonly name?: string;
  /**
   * The roles whose step 2 is done, from the service that keeps each step's
   * data (decision of 17 December 2026, issue #22): the teacher profile in
   * Identity (`GET /v1/me`, `teacherProfile`); the parent's alerts in
   * Notification, whose contract is not published — until then the device
   * keeps that step (`DeviceSteps`).
   */
  readonly ready: readonly Role[];
}

/**
 * The signed-in account and the space it shows. One member per active role, so
 * that the active role is always one the account holds — hence at least one:
 *
 *     { activeRole: 'teacher'; roles: { teacher: RoleStatus; parent?: RoleStatus } }
 *   | { activeRole: 'parent';  roles: { parent: RoleStatus; teacher?: RoleStatus } }
 *
 * A record keyed by role holds each role once, with its own step 2. A new space
 * is a new member of `Role`: this type follows. Helpers: `core/models/session.ts`.
 *
 * Built by `SessionStore` (`sessionFrom`): the roles from the access token's
 * claims, each role's step 2 and the space shown from the device's record.
 */
export type Session = { [A in Role]: SessionShowing<A> }[Role];

interface SessionShowing<A extends Role> {
  /** Account id. */
  id: string;
  identifier: Identifier;
  name?: string;
  /** The space shown — reopened at the next launch. */
  activeRole: A;
  /** The roles of the account (ID-02), each with its step 2. */
  roles: { [R in A]: RoleStatus } & { [R in Exclude<Role, A>]?: RoleStatus };
}
