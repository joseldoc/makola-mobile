import { ShownRefusal } from '@core/models/refusal-message';
import { retriesUnderSameKey } from '@core/models/api-refusal';
import {
  CodeEntry,
  CodeOutcome,
  CodeRequest,
  Identifier,
  Intent,
  Invitation,
  InvitationAcceptance,
  NewAccount,
  ParentAlerts,
  ParentalConsent,
  Registration,
  Session,
  SessionOpening,
  TeachingProfile,
} from '@core/models/auth.model';
import { IdempotencyKey } from '@core/models/idempotency-key';

/**
 * Why a call was refused, as the flow tells them apart: each has a text of its
 * own (`auth.errors.<code>`), unless the server gave one (`AuthError.refusal`).
 *
 * - `refused`: a refusal with nothing to decide on screen — the server's
 *   `detail` says what to do, or the texts every route shares (`refusalMessage`:
 *   too many requests, delivery failed, account suspended…).
 * - `no-space`, `confirmation-required`, `second-factor-required`: a right code
 *   for an account the app has no space for — a school owner or an admin alone,
 *   a session waiting for a confirmation (ID-06) or a second factor (§10).
 * - `invitation-unavailable`: the server does not take the invitation flow
 *   this way (Identity's adapter, until #24 rewrites it).
 */
export type AuthErrorCode =
  | 'unknown-account'
  | 'existing-account'
  | 'wrong-code'
  | 'code-expired'
  | 'registration-expired'
  | 'session-expired'
  | 'closure-requested'
  | 'recovery-pending'
  | 'no-space'
  | 'confirmation-required'
  | 'second-factor-required'
  | 'unknown-invitation'
  | 'invitation-unavailable'
  | 'parental-consent-required'
  | 'refused'
  | 'offline';

/**
 * Refusal returned by the server. The screen turns `code` into a translated
 * message that always says what the user can do (interface contract §7.6) —
 * the server's own `detail` first, when `refusal` carries one.
 */
export class AuthError extends Error {
  constructor(
    readonly code: AuthErrorCode,
    /** The refusal as the server gave it, when there was one (an HTTP server's). */
    readonly refusal: ShownRefusal | null = null,
  ) {
    super(code);
  }

  /**
   * Whether the same request may be sent again under the same idempotency key
   * (`retriesUnderSameKey`): no answer, a server failure, a wait. Any other
   * refusal asks for a change — a new intention, a new key.
   */
  get retriable(): boolean {
    return this.refusal ? retriesUnderSameKey(this.refusal) : this.code === 'offline';
  }
}

/**
 * Contract of the authentication server. Provided per build configuration
 * (`src/environments/`): `MockAuthApi` for `npm start` and the tests, Identity's
 * HTTP implementation otherwise (`IdentityAuthApi`) — no screen changes.
 * Every method rejects with an `AuthError`.
 *
 * The writes take the idempotency key of the gesture that made them (`key`),
 * drawn by the flow's store and kept for every new attempt of the same request.
 */
export abstract class AuthApi {
  /** Sends a 6-digit code by SMS or email, for a new challenge. */
  abstract requestCode(
    identifier: Identifier,
    intent: Intent,
    key: IdempotencyKey,
  ): Promise<CodeRequest>;

  /**
   * Checks the code. A session opens — its tokens (the account and its roles
   * are their claims'), its name, and the roles whose step 2 is done — or, for
   * a sign-up without an account, the account's registration comes back
   * instead (`register`).
   *
   * A sign-up with the contact of an existing account gives it the teacher role,
   * profile to fill (A-21); a teacher account is refused, `existing-account`.
   *
   * `acceptance` links the parent to the child, with the parental consents
   * given: one asked but missing is refused with `parental-consent-required`,
   * and nothing is written (RI-20).
   */
  abstract verifyCode(
    entry: CodeEntry,
    intent: Intent,
    key: IdempotencyKey,
    acceptance?: InvitationAcceptance,
  ): Promise<CodeOutcome>;

  /**
   * Creates the teacher account a right code found missing (ID-01): a session
   * opens, the teacher role with its step 2 to do. `registration-expired` once
   * the registration has served or expired: a new code is needed.
   */
  abstract register(
    registration: Registration,
    account: NewAccount,
    key: IdempotencyKey,
  ): Promise<SessionOpening>;

  /**
   * The teacher's step 2 (US-P01): replaces their teaching profile. Replayable
   * by nature — the same profile again changes nothing. `session` is the one
   * shown; a server that reads the account in the token needs nothing more.
   */
  abstract saveTeacherProfile(session: Session, profile: TeachingProfile): Promise<void>;

  /** Shows the linked child BEFORE confirmation (US-PA01). */
  abstract checkInvitation(code: string): Promise<Invitation>;

  /**
   * The parental consents the acceptance will ask for, once the parent's contact
   * is known (RI-20) — Identity's invitation preview (`POST /v1/invitations/preview`,
   * contact and code → `requiredConsents`). Possibly none: the server decides,
   * from the parent's and the teacher's countries; one already given for this
   * student is not asked again.
   */
  abstract requiredConsents(
    contact: Identifier,
    invitation: Invitation,
  ): Promise<ParentalConsent[]>;

  /** Alert settings offered before the first access to the feed (RM-16): the parent's step 2. */
  abstract saveAlerts(session: Session, alerts: ParentAlerts): Promise<void>;
}
