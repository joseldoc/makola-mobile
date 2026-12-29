import { computed, inject } from '@angular/core';
import { patchState, signalStore, withComputed, withMethods, withState } from '@ngrx/signals';

import { AuthApi, AuthError, AuthErrorCode } from '@core/services/auth-api';
import {
  AccountDetails,
  CodeRequest,
  Identifier,
  Intent,
  Invitation,
  NewAccount,
  ParentAlerts,
  ParentalConsent,
  Registration,
  Role,
  TeachingProfile,
} from '@core/models/auth.model';
import { IdempotencyKey, KeptKey, keyFor } from '@core/models/idempotency-key';
import { sameIdentifier } from '@core/models/identifier';
import type { ShownRefusal } from '@core/models/refusal-message';
import { LanguageStore } from '@core/store/language/language.store';
import { SessionStore } from '@core/store/session/session.store';

import { ContactNext, ProfileForm } from '../models/auth.model';

/**
 * Refusals of the flow: from the server, or decided on screen. `other-account`:
 * signed in, the contact entered for an invitation is not the account's (A-23).
 * `sign-in-instead`: a sign-up found a teacher account — the sign-in takes over.
 */
export type FlowError =
  | AuthErrorCode
  | 'invitation-declined'
  | 'consents-declined'
  | 'other-account'
  | 'sign-in-instead'
  | 'unexpected';

/** Why a parent turns an invitation down: not their child (US-PA01), or no consent (RI-20). */
export type DeclineReason = Extract<FlowError, 'invitation-declined' | 'consents-declined'>;

/** What a right code led to: a session, or an account to create (the teacher profile). */
export type CodeResult = 'session' | 'registration';

/** The writes whose idempotency key the flow keeps while they may be tried again. */
type KeySlot = 'codeKey' | 'grantKey' | 'accountKey';

interface AuthState {
  intent: Intent;
  identifier: Identifier | null;
  /** The challenge of the last code sent — presented with the code typed. */
  challenge: string | null;
  /** Timestamp (ms) from which a new code can be requested. */
  resendAllowedAt: number;
  /**
   * A right code without an account (sign-up): the account is created with it
   * at the end of the teacher profile. Kept once refused as expired: the screen
   * stays the same, and asks for a new code.
   */
  registration: Registration | null;
  /** The profile typed, kept while a new code is asked for (registration expired). */
  draft: ProfileForm | null;
  invitation: Invitation | null;
  /**
   * Parental consents the acceptance asks for, for this invitation and this
   * contact (RI-20) — `null` until the server has answered.
   */
  requiredConsents: ParentalConsent[] | null;
  /** Consents the parent gave on screen, passed to the acceptance. */
  givenConsents: ParentalConsent[];
  /**
   * A signed-in account accepts an invitation without signing out (A-23),
   * entered through `/auth/join` from its account sheet. The session stays its
   * own: the contact must be the account's.
   */
  joining: boolean;
  /** A sign-up handed over to the sign-in (a teacher account exists): its contact and message stay. */
  handover: boolean;
  /**
   * The key of each write under way (`KeptKey`): drawn at the gesture, kept
   * while the same request may be sent again unchanged — an answer lost, a
   * server failure, a wait — and dropped once it succeeds or asks for a change.
   */
  codeKey: KeptKey | null;
  grantKey: KeptKey | null;
  accountKey: KeptKey | null;
  busy: boolean;
  error: FlowError | null;
  /**
   * The server's refusal behind `error`, when there was one: its `detail` is
   * shown first (`injectFlowErrorText`, on the screens).
   */
  refusal: ShownRefusal | null;
}

/** The space a flow opens on: the step 2 it leads to. A sign-in lets the app choose (A-22). */
const FLOW_SPACES: Record<Exclude<Intent, 'sign-in'>, Role> = {
  'sign-up': 'teacher',
  invitation: 'parent',
};

/** Consents belong to one invitation and one contact: forgotten when either changes. */
const NO_CONSENTS = { requiredConsents: null, givenConsents: [] } satisfies Partial<AuthState>;

/** A new sign-up or sign-in: nothing of an earlier one holds. */
const NO_SIGN_UP = {
  challenge: null,
  registration: null,
  draft: null,
  handover: false,
} satisfies Partial<AuthState>;

const NO_KEYS = { codeKey: null, grantKey: null, accountKey: null } satisfies Partial<AuthState>;

const initialState: AuthState = {
  intent: 'sign-in',
  identifier: null,
  resendAllowedAt: 0,
  invitation: null,
  ...NO_CONSENTS,
  ...NO_SIGN_UP,
  ...NO_KEYS,
  joining: false,
  busy: false,
  error: null,
  refusal: null,
};

/**
 * State of the entry flow (sign-up, sign-in, parent invitation), shared by the
 * `/auth` screens — provided at route level. The router keeps a route's injector
 * once created (its automatic cleanup is opt-in, experimental): this state
 * outlives a visit to `/auth`, each screen starts it again (`start`, `join`).
 * The opened session lives in `SessionStore`.
 */
export const AuthFlowStore = signalStore(
  withState(initialState),
  withComputed(({ refusal, joining }, session = inject(SessionStore)) => {
    /** Joining while signed in: the account's own contact, which the invitation must use (A-23). */
    const joiningContact = computed<Identifier | null>(() =>
      joining() ? (session.session()?.identifier ?? null) : null,
    );
    return {
      joiningContact,
      /** The field the server found at fault, in the contract's name (`city`, `lastName`…), if any. */
      errorField: computed<string | null>(() => {
        const given = refusal();
        return given?.kind === 'problem' ? given.field : null;
      }),
    };
  }),
  withMethods(
    (
      store,
      api = inject(AuthApi),
      session = inject(SessionStore),
      language = inject(LanguageStore),
    ) => {
      /** Runs a server call: one at a time, refusal stored in `error`. */
      async function call<T>(action: () => Promise<T>): Promise<T | null> {
        if (store.busy()) return null;
        patchState(store, { busy: true, error: null, refusal: null });
        try {
          return await action();
        } catch (e) {
          patchState(
            store,
            e instanceof AuthError
              ? { error: e.code, refusal: e.refusal }
              : { error: 'unexpected', refusal: null },
          );
          return null;
        } finally {
          patchState(store, { busy: false });
        }
      }

      /**
       * A write under the key of its gesture: the one kept for the same
       * request, else a new one (`keyFor`). Kept after a refusal that allows
       * the same request again (`AuthError.retriable`), dropped otherwise.
       */
      async function underKey<T>(
        slot: KeySlot,
        request: string,
        write: (key: IdempotencyKey) => Promise<T>,
      ): Promise<T> {
        const kept = keyFor(store[slot](), request);
        patchState(store, { [slot]: kept } as Partial<AuthState>);
        try {
          const result = await write(kept.key);
          patchState(store, { [slot]: null } as Partial<AuthState>);
          return result;
        } catch (e) {
          if (!(e instanceof AuthError && e.retriable)) {
            patchState(store, { [slot]: null } as Partial<AuthState>);
          }
          throw e;
        }
      }

      function requestCode(identifier: Identifier): Promise<CodeRequest> {
        const intent = store.intent();
        return underKey('codeKey', `${intent}|${identifier.channel}:${identifier.value}`, (key) =>
          api.requestCode(identifier, intent, key),
        );
      }

      /** A code left: its challenge, and the anti-spam delay. */
      function codeSent(request: CodeRequest): void {
        patchState(store, {
          challenge: request.challenge,
          resendAllowedAt: Date.now() + request.resendIn * 1000,
        });
      }

      /** Sends the code to the contact entered; starts the anti-spam delay. */
      async function sendCode(identifier: Identifier): Promise<boolean> {
        const request = await call(() => requestCode(identifier));
        if (!request) return false;
        codeSent(request);
        return true;
      }

      return {
        /**
         * A screen that takes the contact opens: consents asked for an earlier
         * one no longer hold, nor a sign-up begun before. A sign-up handed over
         * to the sign-in keeps its contact and its message: returned, to fill
         * the field with.
         */
        start(intent: Intent): Identifier | null {
          if (store.handover() && store.intent() === intent) {
            patchState(store, { handover: false, ...NO_CONSENTS });
            return store.identifier();
          }
          patchState(store, {
            intent,
            error: null,
            refusal: null,
            ...NO_CONSENTS,
            ...NO_SIGN_UP,
            // Only the invitation flow can be joined while signed in.
            ...(intent === 'invitation' ? {} : { invitation: null, joining: false }),
          });
          return null;
        },

        /**
         * A signed-in account opens the invitation flow from its account sheet
         * (A-23): everything an earlier visit left is forgotten.
         */
        join(): void {
          patchState(store, { ...initialState, intent: 'invitation', joining: true });
        },

        /** The account leaves the invitation flow before accepting: back to its space. */
        leaveJoin(): void {
          patchState(store, { ...initialState });
        },

        clearError(): void {
          if (store.error()) patchState(store, { error: null, refusal: null });
        },

        /**
         * The contact is entered. For an invitation, the server first says which
         * parental consents the acceptance will ask for (RI-20): when there are
         * some, they come next and no code leaves before them — a parent who does
         * not consent costs no SMS. Otherwise, as for any sign-in, the code is sent.
         */
        async submitContact(identifier: Identifier): Promise<ContactNext | null> {
          // The identifier is kept even on refusal: the message names it.
          patchState(store, { identifier, ...NO_CONSENTS });
          // Signed in, another contact would accept for another account and replace
          // the session (Identity: the account is the contact's). Refused before any
          // call — no SMS — with what to do instead (A-23).
          const own = store.joiningContact();
          if (own && !sameIdentifier(identifier, own)) {
            patchState(store, { error: 'other-account', refusal: null });
            return null;
          }
          const invitation = store.invitation();
          // One busy span for both calls: the button does not flicker between them.
          const outcome = await call(async () => {
            const required = invitation ? await api.requiredConsents(identifier, invitation) : [];
            if (required.length) return { required, request: null };
            return { required, request: await requestCode(identifier) };
          });
          if (!outcome) return null;
          patchState(store, { requiredConsents: outcome.required });
          if (!outcome.request) return 'consents';
          codeSent(outcome.request);
          return 'code';
        },

        /** The parent gave the consents asked: they go with the acceptance, and the code is sent. */
        async giveConsents(consents: ParentalConsent[]): Promise<boolean> {
          const identifier = store.identifier();
          if (!identifier || !store.requiredConsents()?.length) return false;
          patchState(store, { givenConsents: [...consents] });
          return sendCode(identifier);
        },

        async resendCode(): Promise<boolean> {
          const identifier = store.identifier();
          if (!identifier || Date.now() < store.resendAllowedAt()) return false;
          return sendCode(identifier);
        },

        /**
         * The code typed. A session opens — a sign-in on the space the app
         * chooses (A-22), a sign-up or an acceptance on the space it leads to
         * (teacher profile, parent alerts) — or, for a contact without an
         * account, the account to create comes next (`registration`). A sign-up
         * that finds a teacher account hands over to the sign-in (A-21).
         */
        async verifyCode(code: string): Promise<CodeResult | null> {
          const identifier = store.identifier();
          const challenge = store.challenge();
          if (!identifier || !challenge) return null;
          const invitation = store.invitation();
          const acceptance = invitation
            ? { invitation, consents: store.givenConsents() }
            : undefined;
          const intent = store.intent();
          const outcome = await call(() =>
            underKey('grantKey', `${challenge}|${code}`, async (key) => {
              const result = await api.verifyCode(
                { identifier, challenge, code },
                intent,
                key,
                acceptance,
              );
              if (result.kind === 'session') {
                if (intent === 'sign-in') await session.signIn(result.opening, identifier);
                else await session.open(result.opening, identifier, FLOW_SPACES[intent]);
                // A session the app has no space for never stops the flow without a word.
                if (!session.session()) throw new AuthError('no-space');
              }
              return result;
            }),
          );
          if (!outcome) {
            if (intent === 'sign-up' && store.error() === 'existing-account') {
              patchState(store, {
                intent: 'sign-in',
                handover: true,
                challenge: null,
                error: 'sign-in-instead',
                refusal: null,
              });
            }
            return null;
          }
          patchState(store, { challenge: null });
          if (outcome.kind === 'registration') {
            patchState(store, { registration: outcome.registration });
            return 'registration';
          }
          // The invitation is accepted: the join ends, the parent alerts follow.
          if (store.joining()) patchState(store, { joining: false });
          return 'session';
        },

        async checkInvitation(code: string): Promise<boolean> {
          const invitation = await call(() => api.checkInvitation(code));
          if (!invitation) return false;
          patchState(store, { invitation, intent: 'invitation', ...NO_CONSENTS });
          return true;
        },

        /** No link is made; the invitation code screen says why and what to do. */
        declineInvitation(reason: DeclineReason = 'invitation-declined'): void {
          patchState(store, { invitation: null, ...NO_CONSENTS, error: reason, refusal: null });
        },

        /**
         * The teacher's step 2. For an account to create, the account first, with
         * its details (`POST /v1/accounts` at Identity) — the session opens on the
         * teacher space — then the teaching profile. A profile refused after the
         * account was created is sent again alone: the session is open by then.
         */
        async completeProfile(
          teaching: TeachingProfile,
          details: AccountDetails | null,
        ): Promise<boolean> {
          const registration = store.registration();
          const identifier = store.identifier();
          const saved = await call(async () => {
            if (registration && identifier && !session.session()) {
              if (!details) throw new Error('An account is created with its details');
              const account: NewAccount = { ...details, language: language.language() };
              const opening = await underKey(
                'accountKey',
                JSON.stringify([registration.token, account]),
                (key) => api.register(registration, account, key),
              );
              await session.open(opening, identifier, 'teacher');
              patchState(store, { registration: null, draft: null });
            }
            const current = session.session();
            if (!current) throw new Error('A teaching profile belongs to an open session');
            await api.saveTeacherProfile(current, teaching);
            return true;
          });
          if (!saved) return false;
          session.completeStep('teacher');
          return true;
        },

        /**
         * The registration expired before the account was created: a new code is
         * sent to the same contact, and the profile typed is kept for when it
         * comes back.
         */
        async restartSignUp(draft: ProfileForm): Promise<boolean> {
          const identifier = store.identifier();
          if (!identifier) return false;
          patchState(store, { draft });
          return sendCode(identifier);
        },

        async saveAlerts(alerts: ParentAlerts): Promise<boolean> {
          const current = session.session();
          if (!current) return false;
          const saved = await call(async () => {
            await api.saveAlerts(current, alerts);
            return true;
          });
          if (!saved) return false;
          session.completeStep('parent');
          return true;
        },
      };
    },
  ),
);
