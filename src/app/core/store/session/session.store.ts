import {
  EnvironmentProviders,
  computed,
  effect,
  inject,
  makeEnvironmentProviders,
  provideAppInitializer,
  untracked,
} from '@angular/core';
import { Router } from '@angular/router';
import {
  patchState,
  signalStore,
  withComputed,
  withHooks,
  withMethods,
  withState,
} from '@ngrx/signals';

import { spacesOf } from '@core/models/access-token';
import { DEFAULT_SPACE, Identifier, Role, Session, SessionOpening } from '@core/models/auth.model';
import {
  SessionRecord,
  heldRoles,
  parseRecord,
  sessionFrom,
  spaceAtSignIn,
} from '@core/models/session';
import { AccessTokenSource } from '@core/services/access-token-source';
import { SessionTokens } from '@core/services/session-tokens';
import { SpaceMemory } from '@core/services/space-memory';

/** Web Storage key of the device's record of the session — no token (`SessionRecord`). */
export const SESSION_KEY = 'mk.session';
const ONBOARDING_KEY = 'mk.onboarding-seen';

/** Each space: its step 2, then its home. A new space is an entry here. */
const SPACE_ROUTES: Record<Role, { setup: string; home: string }> = {
  teacher: { setup: '/auth/profile', home: '/classroom' },
  parent: { setup: '/auth/alerts', home: '/parent-feed' },
};

/** Where a session the server ended sends the app: the welcome screen says why. */
const ENDED_ROUTE = '/auth';

interface SessionState {
  /** The device's record of the session, beside its tokens. */
  record: SessionRecord | null;
  /** The onboarding (4 screens) is shown once per device. */
  onboardingSeen: boolean;
}

/**
 * User session and onboarding progress.
 *
 * The session is its tokens (`SessionTokens`, secure storage) and the device's
 * record of it (`SessionRecord`, Web Storage: the contact, the name, each role's
 * step 2, the space shown — no token). The account and its roles are read in the
 * access token's claims (`sub`, `roles`), never in a state the app writes: a role
 * the server adds or removes shows at the next renewal. Restored before the first
 * navigation (`provideSession()`), so route guards decide on the very first one.
 *
 * An account holds one or two roles (RM-19, ID-02); the session shows one space
 * at a time, the active role. It is kept in the record, so the app reopens the
 * last space shown. Every space shown is also remembered per account on the
 * device (`SpaceMemory`), beyond the session: a sign-in reopens it (A-22).
 *
 * When the server ends the session (revoked, expired, account suspended or
 * closed — a refused renewal), the app goes back to the welcome screen, which
 * shows the refusal (`endNotice`).
 */
export const SessionStore = signalStore(
  { providedIn: 'root' },
  withState<SessionState>(() => ({
    record: null,
    onboardingSeen: read<boolean>(ONBOARDING_KEY) ?? false,
  })),
  withComputed(({ record, onboardingSeen }, tokens = inject(SessionTokens)) => {
    /** The session shown: the token's account and roles, the record's steps and space. */
    const session = computed<Session | null>(() => {
      const claims = tokens.claims();
      const r = record();
      return claims && r?.id === claims.account ? sessionFrom(spacesOf(claims), r) : null;
    });
    /** The active space has its step 2 done. */
    const ready = computed(() => {
      const s = session();
      return s !== null && s.roles[s.activeRole] === 'ready';
    });
    return {
      session,
      signedIn: computed(() => session() !== null),
      /** The roles of the account, in `ROLES` order; none when signed out. */
      roles: computed<Role[]>(() => {
        const s = session();
        return s ? heldRoles(s) : [];
      }),
      /** The space shown. */
      activeRole: computed<Role | null>(() => session()?.activeRole ?? null),
      /** The account's spaces other than the one shown — offered by the account sheet. */
      otherRoles: computed<Role[]>(() => {
        const s = session();
        return s ? heldRoles(s).filter((role) => role !== s.activeRole) : [];
      }),
      ready,
      /** At least one space of the account is ready: its holder is no longer a guest. */
      hasReadySpace: computed(() => {
        const s = session();
        return s !== null && heldRoles(s).some((role) => s.roles[role] === 'ready');
      }),
      /** Where to send the user: onboarding or sign-in, else the active space — its step 2 or its home. */
      initialRoute: computed(() => {
        const s = session();
        if (!s) return onboardingSeen() ? '/auth' : '/onboarding';
        const routes = SPACE_ROUTES[s.activeRole];
        return ready() ? routes.home : routes.setup;
      }),
      /** Why the server ended the session — shown on the welcome screen until dismissed. */
      endNotice: tokens.ended,
    };
  }),
  withMethods((store, tokens = inject(SessionTokens), spaces = inject(SpaceMemory)) => {
    function keep(record: SessionRecord | null): void {
      patchState(store, { record });
      write(SESSION_KEY, record);
    }

    /** The session shown as given — its space remembered (A-22). */
    function show(record: SessionRecord): void {
      keep(record);
      const shown = store.session();
      if (shown) spaces.remember(shown.id, shown.activeRole);
    }

    /** The record of a session just opened: its account is the token's. */
    function recordOf(opening: SessionOpening, contact: Identifier, space: Role): SessionRecord {
      const claims = tokens.claims();
      if (!claims) throw new Error('A session opens with readable tokens');
      return {
        id: claims.account,
        identifier: contact,
        ...(opening.name !== undefined ? { name: opening.name } : {}),
        activeRole: space,
        steps: Object.fromEntries(opening.ready.map((role) => [role, 'ready'])),
      };
    }

    /** The launch's restore, run once. */
    let restoring: Promise<void> | null = null;

    async function load(): Promise<void> {
      await tokens.restore();
      const claims = tokens.claims();
      const stored = parseRecord(read<unknown>(SESSION_KEY));
      if (claims && stored?.id === claims.account) {
        patchState(store, { record: stored });
        return;
      }
      if (claims) tokens.signOut();
      keep(null);
    }

    return {
      /**
       * At launch, once, before the first navigation (`provideSession()`): the
       * tokens the secure storage kept, and the record of their account. Tokens
       * without a record of their account sign out; a record without tokens is
       * dropped — a session saved before the tokens existed among them: sign in
       * again.
       */
      restore(): Promise<void> {
        restoring ??= load();
        return restoring;
      },
      /** The account holds `role`. Reactive when read in a `computed`. */
      hasRole(role: Role): boolean {
        return store.session()?.roles[role] !== undefined;
      },
      /** The account holds `role` and its step 2 is done. Reactive when read in a `computed`. */
      isReady(role: Role): boolean {
        return store.session()?.roles[role] === 'ready';
      },
      completeOnboarding(): void {
        patchState(store, { onboardingSeen: true });
        write(ONBOARDING_KEY, true);
      },
      /**
       * A flow opens a session on the space it leads to: a sign-up on the
       * teacher profile, an accepted invitation on the parent alerts. Its tokens
       * replace any others — an accepted invitation opens a new session, even
       * signed in (Identity; A-23). `contact` is the one it was opened with.
       */
      async open(opening: SessionOpening, contact: Identifier, space: Role): Promise<void> {
        const kept = tokens.adopt(opening.tokens);
        show(recordOf(opening, contact, space));
        await kept;
      },
      /**
       * A sign-in: the server knows no active space, the app chooses it (A-22) —
       * the last one this account used on this device, else a step 2 left to do,
       * else the teacher space (`spaceAtSignIn`).
       */
      async signIn(opening: SessionOpening, contact: Identifier): Promise<void> {
        const kept = tokens.adopt(opening.tokens);
        const record = recordOf(opening, contact, DEFAULT_SPACE);
        patchState(store, { record });
        // The account's roles and steps, read before choosing among them.
        const opened = store.session();
        const space = opened ? spaceAtSignIn(opened, spaces.recall(record.id)) : DEFAULT_SPACE;
        show({ ...record, activeRole: space });
        await kept;
      },
      /** `role`'s step 2 is done (teacher profile, parent alerts); `name`, the account's when the server gives it. */
      completeStep(role: Role, name?: string): void {
        const record = store.record();
        if (!record) return;
        keep({
          ...record,
          ...(name !== undefined ? { name } : {}),
          steps: { ...record.steps, [role]: 'ready' },
        });
      },
      /**
       * Signs out of the account — every role at once, offline too: forgotten on
       * the device at once, closed on the server in the background
       * (`SessionTokens.signOut`). The space used stays remembered.
       */
      close(): void {
        tokens.signOut();
        keep(null);
      },
      /** The welcome screen has shown why the session ended. */
      dismissEnd(): void {
        tokens.dismissEnd();
      },
      /**
       * Shows `role`'s space and keeps that choice for the next launch and the
       * next sign-in. Without effect when the account does not hold `role`.
       */
      switchSpace(role: Role): void {
        const current = store.session();
        const record = store.record();
        if (!current || !record || current.activeRole === role) return;
        if (current.roles[role] === undefined) return;
        show({ ...record, activeRole: role });
      },
    };
  }),
  withHooks((store, router = inject(Router)) => ({
    onInit() {
      // The server ended the session (its tokens are already forgotten): its
      // record goes too, and the app goes back to the welcome screen, which says why.
      effect(() => {
        if (!store.endNotice()) return;
        untracked(() => {
          patchState(store, { record: null });
          write(SESSION_KEY, null);
          void router.navigateByUrl(ENDED_ROUTE, { replaceUrl: true });
        });
      });
    },
  })),
);

/**
 * The session from the first screen: its tokens are what the interceptor
 * presents (`AccessTokenSource`), and they are restored — with the device's
 * record — before the first navigation, which the guards decide on.
 */
export function provideSession(): EnvironmentProviders {
  return makeEnvironmentProviders([
    { provide: AccessTokenSource, useExisting: SessionTokens },
    provideAppInitializer(() => inject(SessionStore).restore()),
  ]);
}

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage unavailable: the state stays valid for this app launch.
  }
}
