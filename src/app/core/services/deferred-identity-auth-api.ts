import { Injectable, injectAsync } from '@angular/core';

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

import { AuthApi } from './auth-api';

/**
 * `IdentityAuthApi`, loaded at its first call (`injectAsync`): only the `/auth`
 * screens use it, and the initial bundle has no room to spare (budget 500 kB).
 * Every call is the adapter's, unchanged — same answers, same `AuthError`s; a
 * failed load rejects like any call that could not reach the server.
 */
@Injectable()
export class DeferredIdentityAuthApi extends AuthApi {
  private readonly api = injectAsync(() =>
    import('./identity-auth-api').then((m) => m.IdentityAuthApi),
  );

  async requestCode(
    identifier: Identifier,
    intent: Intent,
    key: IdempotencyKey,
  ): Promise<CodeRequest> {
    return (await this.api()).requestCode(identifier, intent, key);
  }

  async verifyCode(
    entry: CodeEntry,
    intent: Intent,
    key: IdempotencyKey,
    acceptance?: InvitationAcceptance,
  ): Promise<CodeOutcome> {
    return (await this.api()).verifyCode(entry, intent, key, acceptance);
  }

  async register(
    registration: Registration,
    account: NewAccount,
    key: IdempotencyKey,
  ): Promise<SessionOpening> {
    return (await this.api()).register(registration, account, key);
  }

  async saveTeacherProfile(session: Session, profile: TeachingProfile): Promise<void> {
    return (await this.api()).saveTeacherProfile(session, profile);
  }

  async checkInvitation(code: string): Promise<Invitation> {
    return (await this.api()).checkInvitation(code);
  }

  async requiredConsents(contact: Identifier, invitation: Invitation): Promise<ParentalConsent[]> {
    return (await this.api()).requiredConsents(contact, invitation);
  }

  async saveAlerts(session: Session, alerts: ParentAlerts): Promise<void> {
    return (await this.api()).saveAlerts(session, alerts);
  }
}
