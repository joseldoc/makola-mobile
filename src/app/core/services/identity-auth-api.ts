import { HttpClient } from '@angular/common/http';
import { Service, inject } from '@angular/core';
import { Observable, firstValueFrom } from 'rxjs';

import { withoutAccessToken } from '@core/interceptors/access-token.interceptor';
import { idempotent } from '@core/interceptors/idempotency-key.interceptor';
import { readAccessClaims, spacesOf } from '@core/models/access-token';
import { ApiRefusal, readRefusal } from '@core/models/api-refusal';
import {
  CodeEntry,
  CodeOutcome,
  CodeRequest,
  Identifier,
  Intent,
  Invitation,
  InvitationAcceptance,
  Level,
  NewAccount,
  ParentAlerts,
  ParentalConsent,
  ROLES,
  Registration,
  Role,
  Session,
  SessionOpening,
  TeachingProfile,
} from '@core/models/auth.model';
import { HeaderNames } from '@core/models/header-names';
import { IdempotencyKey, stepKey } from '@core/models/idempotency-key';
import { accountName } from '@core/models/session';
import { IDENTITY_CLIENT_ID, TokenPair, readTokenResponse } from '@core/models/session-tokens';

import { API_ENDPOINTS, apiUrl } from './api-endpoints';
import { AuthApi, AuthError, AuthErrorCode } from './auth-api';
import { DeviceIdentity } from './device-identity';
import { DeviceSteps } from './device-steps';
import { SessionGrants } from './session-grants';

/** The contract's value of each level (`TeacherProfileBody.levels`). A new level is an entry here. */
export const LEVEL_CODES: Readonly<Record<Level, string>> = {
  primary: 'PRIMARY',
  middle: 'LOWER_SECONDARY',
  high: 'UPPER_SECONDARY',
  university: 'HIGHER_EDUCATION',
};

/** Identity's codes a call tells apart; any other refusal is `refused`, shown by its `detail`. */
type Codes = Readonly<Record<string, AuthErrorCode>>;

const NO_CODES: Codes = {};

/** `/oauth2/token`, `urn:makola:otp` (§5.1). */
const GRANT_CODES: Codes = {
  CODE_INVALID: 'wrong-code',
  CODE_EXPIRED: 'code-expired',
  CODE_EXHAUSTED: 'code-expired',
  ACCOUNT_CLOSURE_REQUESTED: 'closure-requested',
  ACCOUNT_RECOVERY_PENDING: 'recovery-pending',
};

/** `POST /v1/accounts`. */
const ACCOUNT_CODES: Codes = {
  REGISTRATION_TOKEN_INVALID: 'registration-expired',
  ACCOUNT_ALREADY_EXISTS: 'existing-account',
};

/** `POST /v1/me/teacher-role` (ID-14): a teacher already is told to sign in, as before (A-21). */
const TEACHER_ROLE_CODES: Codes = { ROLE_ALREADY_HELD: 'existing-account' };

/** `second_factor` of a token response: the session waits, and the app has no screen for it yet (#27). */
const SECOND_FACTOR_CODES: Codes = { identifier_confirmation_required: 'confirmation-required' };

/** The session a gesture opened, kept while what follows it may be tried again under its key. */
interface Opened {
  readonly key: IdempotencyKey;
  /** The challenge and the code it was opened with. */
  readonly entry: string;
  readonly pair: TokenPair;
}

/**
 * The authentication server on makola-identity (contract `docs/openapi.yaml`,
 * PR #36; issues #22 and #23). Provided with `IdentitySessionGrants` by
 * `provideIdentityAuth()`, never alone: the tokens it gives are only renewed
 * and closed by Identity.
 *
 * - **Sign-in** (§5.1): `POST /v1/auth/codes` (KEY), then the grant
 *   `urn:makola:otp` on `/oauth2/token` (public client: `client_id` alone, in a
 *   form, KEY), then `GET /v1/me` — the account's name, and its teacher profile,
 *   whose presence is the teacher's step 2 (decision of 17 December 2026). Both
 *   public routes leave without an access token.
 * - **Sign-up**: a right code without an account gives `registration_required`
 *   (`Registration`); the account is created at the end of the teacher's sign-up
 *   (`POST /v1/accounts`, KEY), then the profile is saved
 *   (`PUT /v1/me/teacher-profile`, NATURAL). With an existing account (A-21),
 *   the teacher role is added (`POST /v1/me/teacher-role`, KEY) and its new tokens
 *   taken; a teacher already is refused (`ROLE_ALREADY_HELD` → `existing-account`).
 * - **What the app cannot serve** — a session that waits for a second factor
 *   (an admin, §10) or a confirmation (ID-06), an account with neither the
 *   teacher nor the parent role — is refused with what to do, and the session
 *   just opened is closed on the server (`POST /v1/auth/logout`).
 * - **The invitation flow is not served here**: Identity accepts an invitation
 *   by its own grant, without a second SMS (ID-03), which #24 brings. Until
 *   then every invitation call is refused, `invitation-unavailable`.
 * - **The parent's step 2** (RM-16) belongs to Notification, whose contract is
 *   not published (#42): this device keeps that it was done (`DeviceSteps`).
 *
 * Every refusal is an `AuthError` carrying Identity's refusal (`readRefusal`):
 * its `detail`, already in the interface language, is what the screen shows.
 *
 * Root-provided so that it loads lazily, out of the initial bundle
 * (`DeferredIdentityAuthApi`, `injectAsync`): it serves the `/auth` screens only.
 */
@Service()
export class IdentityAuthApi extends AuthApi {
  private readonly http = inject(HttpClient);
  private readonly endpoints = inject(API_ENDPOINTS);
  private readonly grants = inject(SessionGrants);
  private readonly device = inject(DeviceIdentity);
  private readonly steps = inject(DeviceSteps);

  /**
   * A session opened by a gesture whose next calls failed in a way that may be
   * tried again (no network…). The same gesture again — same key, same code —
   * goes on from here instead of presenting the code once more: the role is
   * then added under the key it was first asked with, never twice.
   */
  private opened: Opened | null = null;

  async requestCode(
    identifier: Identifier,
    intent: Intent,
    key: IdempotencyKey,
  ): Promise<CodeRequest> {
    if (intent === 'invitation') throw invitationUnavailable();
    // E.164 for a number (the calling code sets the country): `country` is not sent.
    const body = await this.call(
      this.http.post<unknown>(
        this.url('/v1/auth/codes'),
        { identifier: identifier.value },
        { context: withoutAccessToken(idempotent(key)) },
      ),
      NO_CODES,
    );
    const response = asRecord(body);
    const challenge = response?.['challengeId'];
    const resendIn = response?.['resendAvailableInSeconds'];
    if (typeof challenge !== 'string' || challenge === '' || typeof resendIn !== 'number') {
      throw unreadable(202);
    }
    return { challenge, resendIn };
  }

  async verifyCode(
    entry: CodeEntry,
    intent: Intent,
    key: IdempotencyKey,
    acceptance?: InvitationAcceptance,
  ): Promise<CodeOutcome> {
    if (intent === 'invitation' || acceptance) throw invitationUnavailable();
    const granted = await this.grant(entry, key);
    if (granted.kind === 'registration') return granted;

    let pair = granted.pair;
    try {
      // A-21: an existing account signing up receives the teacher role. Asked
      // whatever the token says: under this gesture's key, a role already added
      // by it answers again with new tokens; a teacher already is refused.
      if (intent === 'sign-up')
        pair = await this.addTeacherRole(pair, stepKey(key, 'teacher-role'));
      const opening = await this.opening(pair);
      this.opened = null;
      return { kind: 'session', opening };
    } catch (failure) {
      if (!(failure instanceof AuthError && failure.retriable)) {
        this.opened = null;
        void this.close(pair);
      }
      throw failure;
    }
  }

  async register(
    registration: Registration,
    account: NewAccount,
    key: IdempotencyKey,
  ): Promise<SessionOpening> {
    const body = await this.call(
      this.http.post<unknown>(
        this.url('/v1/accounts'),
        {
          registrationToken: registration.token,
          firstName: account.firstName,
          lastName: account.lastName,
          // Required for an email, ignored for a number (its calling code sets it, RI-18).
          country: account.country,
          language: account.language,
          consents: { terms: account.accepted.terms, privacy: account.accepted.privacy },
        },
        { context: withoutAccessToken(idempotent(key)) },
      ),
      ACCOUNT_CODES,
    );
    const name = accountName(account.firstName, account.lastName);
    // A new teacher account: its profile is still to fill.
    return { tokens: this.tokens(body), ...(name ? { name } : {}), ready: [] };
  }

  async saveTeacherProfile(_session: Session, profile: TeachingProfile): Promise<void> {
    // The account is the access token's: the interceptor presents it.
    await this.call(
      this.http.put<unknown>(this.url('/v1/me/teacher-profile'), {
        subjects: profile.subjects,
        levels: profile.levels.map((level) => LEVEL_CODES[level]),
        city: profile.city,
      }),
      NO_CODES,
    );
  }

  async checkInvitation(_code: string): Promise<Invitation> {
    throw invitationUnavailable();
  }

  async requiredConsents(
    _contact: Identifier,
    _invitation: Invitation,
  ): Promise<ParentalConsent[]> {
    throw invitationUnavailable();
  }

  /**
   * The settings are not sent: Notification will keep them (#42). The device
   * keeps that the parent set them, so that their feed opens at the next
   * sign-in on this phone.
   */
  async saveAlerts(session: Session, _alerts: ParentAlerts): Promise<void> {
    this.steps.remember(session.id, 'parent');
  }

  /** `urn:makola:otp`: the session's tokens, or the registration of an account to create. */
  private async grant(
    entry: CodeEntry,
    key: IdempotencyKey,
  ): Promise<
    { kind: 'session'; pair: TokenPair } | Extract<CodeOutcome, { kind: 'registration' }>
  > {
    const typed = `${entry.challenge}|${entry.code}`;
    const kept = this.opened;
    if (kept?.key === key && kept.entry === typed) return { kind: 'session', pair: kept.pair };
    // Another gesture: the session the earlier one left is closed.
    this.opened = null;
    if (kept) void this.close(kept.pair);

    const form = new URLSearchParams({
      grant_type: 'urn:makola:otp',
      client_id: IDENTITY_CLIENT_ID,
      challenge_id: entry.challenge,
      code: entry.code,
      device_id: this.device.id(),
      device_platform: this.device.platform(),
    });
    let body: unknown;
    try {
      body = await firstValueFrom(
        this.http.post<unknown>(this.url('/oauth2/token'), form.toString(), {
          headers: { [HeaderNames.contentType]: 'application/x-www-form-urlencoded' },
          context: withoutAccessToken(idempotent(key)),
        }),
      );
    } catch (failure) {
      const refusal = readRefusal(failure);
      if (refusal.kind === 'registration-required') {
        const registration = { token: refusal.registrationToken, expiresIn: refusal.expiresIn };
        return { kind: 'registration', registration };
      }
      throw authError(refusal, GRANT_CODES);
    }
    const pair = this.tokens(body);
    this.opened = { key, entry: typed, pair };
    return { kind: 'session', pair };
  }

  /** `POST /v1/me/teacher-role` (ID-14): new tokens for the same session, the teacher role in them. */
  private async addTeacherRole(pair: TokenPair, key: IdempotencyKey): Promise<TokenPair> {
    const body = await this.call(
      this.http.post<unknown>(this.url('/v1/me/teacher-role'), null, {
        headers: bearer(pair),
        context: idempotent(key),
      }),
      TEACHER_ROLE_CODES,
    );
    return this.tokens(body);
  }

  /** What the app opens: the account's name and the roles whose step 2 is done (`GET /v1/me`). */
  private async opening(pair: TokenPair): Promise<SessionOpening> {
    // Read by `readTokenResponse` already: never null here.
    const claims = readAccessClaims(pair.accessToken)!;
    if (!spacesOf(claims).length) throw new AuthError('no-space');
    // The tokens are not the session's yet: this one is presented here, never renewed.
    const me = asRecord(
      await this.call(
        this.http.get<unknown>(this.url('/v1/me'), { headers: bearer(pair) }),
        NO_CODES,
      ),
    );
    const firstName = me?.['firstName'];
    const lastName = me?.['lastName'];
    if (typeof firstName !== 'string' || typeof lastName !== 'string') throw unreadable(200);
    const profile = me?.['teacherProfile'];
    const remembered = this.steps.recall(claims.account);
    // Each role's step 2, from where it is kept: one entry per role, the type requires it.
    const done: Record<Role, boolean> = {
      teacher: typeof profile === 'object' && profile !== null,
      parent: remembered.includes('parent'),
    };
    const name = accountName(firstName, lastName);
    return {
      tokens: pair,
      ...(name ? { name } : {}),
      ready: ROLES.filter((role) => done[role]),
    };
  }

  /**
   * A token response read for this server — refused when its session waits for
   * a second factor or a confirmation the app cannot ask yet (#27), which is
   * then closed.
   */
  private tokens(body: unknown): TokenPair {
    const pair = readTokenResponse(body, this.grants.issuer);
    const factor = asRecord(body)?.['second_factor'];
    if (typeof factor === 'string') {
      if (pair) void this.close(pair);
      throw new AuthError(SECOND_FACTOR_CODES[factor] ?? 'second-factor-required');
    }
    if (!pair) throw unreadable(200);
    return pair;
  }

  /**
   * Closes on the server a session the app will not use. Abandoned when it
   * fails, as a sign-out is: nothing on the device keeps its tokens.
   */
  private async close(pair: TokenPair): Promise<void> {
    try {
      await this.grants.revoke(pair.accessToken);
    } catch {
      // Left open, it can no longer be renewed by anyone, and ends at its 90 days (ID-04).
    }
  }

  private async call(request: Observable<unknown>, codes: Codes): Promise<unknown> {
    try {
      return await firstValueFrom(request);
    } catch (failure) {
      throw authError(readRefusal(failure), codes);
    }
  }

  private url(path: string): string {
    return apiUrl(this.endpoints, 'identity', path);
  }
}

/** The refusal of a call, as the flow tells them apart. */
function authError(refusal: ApiRefusal, codes: Codes): AuthError {
  switch (refusal.kind) {
    case 'network':
      return new AuthError('offline', refusal);
    case 'problem': {
      const own = refusal.code ? codes[refusal.code] : undefined;
      // A 401 without a business code: the access token was refused, even renewed.
      const code = own ?? (refusal.status === 401 && !refusal.code ? 'session-expired' : 'refused');
      return new AuthError(code, refusal);
    }
    case 'oauth':
      return new AuthError('refused', refusal);
    case 'unreadable':
      return new AuthError(refusal.status === 401 ? 'session-expired' : 'refused', refusal);
    case 'registration-required':
      // Only the grant gives it, and reads it before this.
      return unreadable(refusal.status);
  }
}

function invitationUnavailable(): AuthError {
  return new AuthError('invitation-unavailable');
}

/** An answer that is not the contract's: nothing to show but « try again ». */
function unreadable(status: number): AuthError {
  return new AuthError('refused', { kind: 'unreadable', status, retryAt: null });
}

function bearer(pair: TokenPair): Record<string, string> {
  return { [HeaderNames.authorization]: `Bearer ${pair.accessToken}` };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}
