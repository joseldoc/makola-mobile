import { TestBed } from '@angular/core/testing';

import { readAccessClaims } from '@core/models/access-token';
import { RoleStatus, Session } from '@core/models/auth.model';
import { MockSessionGrants } from '@core/services/mock-session-grants';
import { issueMockTokens } from '@core/services/mock-tokens';
import { SessionGrants } from '@core/services/session-grants';
import { SessionTokens } from '@core/services/session-tokens';
import { restoreSession, seedSession, storedRecord, storedTokens } from '@core/testing/session';

import { SESSION_KEY, SessionStore } from './session.store';

const identifier = { channel: 'phone', value: '+242066123456' } as const;

/** Writes what an app launch will find, then launches: the store restores it, as before the first navigation. */
async function launch(stored?: Session, onboardingSeen = true) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [{ provide: SessionGrants, useClass: MockSessionGrants }],
  });
  if (stored !== undefined) seedSession(stored);
  if (onboardingSeen) localStorage.setItem('mk.onboarding-seen', 'true');
  await restoreSession();
  return TestBed.inject(SessionStore);
}

/** A session opened by the mock server for `account`, holding `roles`. */
function opening(roles: ('teacher' | 'parent')[], ready: ('teacher' | 'parent')[] = [], id = 'a1') {
  return {
    tokens: issueMockTokens({ account: id, session: `s-${id}`, roles }),
    name: 'NKOUKA Joseph',
    ready,
  };
}

describe('SessionStore', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  describe('the roles are the token’s (issue #21)', () => {
    it('reads the account and its roles in the access token’s claims', async () => {
      const store = await launch(session('parent', { parent: 'setup', teacher: 'ready' }));

      expect(store.roles()).toEqual(['teacher', 'parent']);
      expect(store.session()?.id).toBe(
        readAccessClaims(JSON.parse(localStorage.getItem('mk.session-tokens')!).accessToken)
          ?.account,
      );
      expect(store.hasRole('teacher')).toBe(true);
      expect(store.isReady('teacher')).toBe(true);
      expect(store.isReady('parent')).toBe(false);
      expect(store.ready()).toBe(false);
      expect(store.hasReadySpace()).toBe(true);
    });

    it('a role written on the device but not in the token is not the account’s', async () => {
      TestBed.configureTestingModule({
        providers: [{ provide: SessionGrants, useClass: MockSessionGrants }],
      });
      seedSession(session('teacher', { teacher: 'ready' }));
      // The device's record says parent as well: the token does not.
      const record = storedRecord()!;
      localStorage.setItem(
        SESSION_KEY,
        JSON.stringify({ ...record, steps: { ...record.steps, parent: 'ready' } }),
      );
      await restoreSession();
      const store = TestBed.inject(SessionStore);

      expect(store.roles()).toEqual(['teacher']);
      expect(store.hasRole('parent')).toBe(false);
    });

    it('a role in the token without a step on the device has its step 2 to do', async () => {
      const store = await launch();

      await store.open(opening(['teacher', 'parent'], ['teacher']), identifier, 'parent');

      expect(store.session()?.roles).toEqual({ teacher: 'ready', parent: 'setup' });
      expect(store.initialRoute()).toBe('/auth/alerts');
    });

    it('the device keeps no role and no token in Web Storage, only its record', async () => {
      const store = await launch();

      await store.open(opening(['teacher']), identifier, 'teacher');

      expect(storedRecord()).toEqual({
        id: 'a1',
        identifier,
        name: 'NKOUKA Joseph',
        activeRole: 'teacher',
        steps: {},
      });
      expect(Object.keys(storedRecord()!)).not.toContain('roles');
      expect(localStorage.getItem(SESSION_KEY)).not.toContain('accessToken');
    });
  });

  describe('restore — what the launch finds', () => {
    it('tokens and the record of their account: the session reopens on its last space', async () => {
      const store = await launch(session('parent', { teacher: 'ready', parent: 'ready' }));

      expect(store.signedIn()).toBe(true);
      expect(store.activeRole()).toBe('parent');
      expect(store.initialRoute()).toBe('/parent-feed');
    });

    it('a record without tokens — saved before them — is dropped: sign in again', async () => {
      localStorage.setItem(
        SESSION_KEY,
        JSON.stringify({
          id: 'a1',
          identifier,
          activeRole: 'teacher',
          roles: { teacher: 'ready' },
        }),
      );
      const store = await launch();

      expect(store.signedIn()).toBe(false);
      expect(storedRecord()).toBeNull();
      expect(store.initialRoute()).toBe('/auth');
    });

    it('tokens without the record of their account sign out', async () => {
      TestBed.configureTestingModule({
        providers: [{ provide: SessionGrants, useClass: MockSessionGrants }],
      });
      seedSession(session('teacher', { teacher: 'ready' }));
      localStorage.setItem(SESSION_KEY, JSON.stringify({ ...storedRecord(), id: 'other' }));
      await restoreSession();

      expect(TestBed.inject(SessionStore).signedIn()).toBe(false);
      expect(storedTokens()).toBe(false);
      expect(storedRecord()).toBeNull();
    });

    it('a record of unknown form is dropped (no endless redirect at launch)', async () => {
      TestBed.configureTestingModule({
        providers: [{ provide: SessionGrants, useClass: MockSessionGrants }],
      });
      localStorage.setItem('mk.onboarding-seen', 'true');
      seedSession(session('teacher', { teacher: 'ready' }));
      localStorage.setItem(
        SESSION_KEY,
        JSON.stringify({ ...storedRecord(), steps: { teacher: 'done' } }),
      );
      await restoreSession();

      expect(TestBed.inject(SessionStore).signedIn()).toBe(false);
      expect(TestBed.inject(SessionStore).initialRoute()).toBe('/auth');
    });

    it('runs once, however many times it is asked', async () => {
      const store = await launch(session('teacher', { teacher: 'ready' }));
      const restore = vi.spyOn(TestBed.inject(SessionTokens), 'restore');

      await store.restore();

      expect(restore).not.toHaveBeenCalled();
      expect(store.signedIn()).toBe(true);
    });
  });

  describe('initialRoute', () => {
    it('without a session: onboarding, then sign-in once it was seen', async () => {
      expect((await launch(undefined, false)).initialRoute()).toBe('/onboarding');
      expect((await launch(undefined, true)).initialRoute()).toBe('/auth');
    });

    const cases: [string, Session, string][] = [
      ['teacher, profile to fill', session('teacher', { teacher: 'setup' }), '/auth/profile'],
      ['parent, alerts to set', session('parent', { parent: 'setup' }), '/auth/alerts'],
      ['teacher ready', session('teacher', { teacher: 'ready' }), '/classroom'],
      ['parent ready', session('parent', { parent: 'ready' }), '/parent-feed'],
      [
        'two roles, parent shown, alerts to set',
        session('parent', { teacher: 'ready', parent: 'setup' }),
        '/auth/alerts',
      ],
      [
        'two roles, teacher shown, profile to fill',
        session('teacher', { teacher: 'setup', parent: 'ready' }),
        '/auth/profile',
      ],
      [
        'two roles, teacher shown and ready',
        session('teacher', { teacher: 'ready', parent: 'setup' }),
        '/classroom',
      ],
      [
        'two roles, parent shown and ready',
        session('parent', { teacher: 'ready', parent: 'ready' }),
        '/parent-feed',
      ],
    ];

    for (const [what, value, route] of cases) {
      it(`${what} → ${route}`, async () => {
        expect((await launch(value)).initialRoute()).toBe(route);
      });
    }
  });

  describe('switchSpace', () => {
    it('shows a role the account holds, and the next launch reopens it', async () => {
      const store = await launch(session('teacher', { teacher: 'ready', parent: 'ready' }));

      store.switchSpace('parent');

      expect(store.activeRole()).toBe('parent');
      expect(store.initialRoute()).toBe('/parent-feed');
      expect(storedRecord()?.activeRole).toBe('parent');
    });

    it('opens the step 2 of a space that is not ready', async () => {
      const store = await launch(session('teacher', { teacher: 'ready', parent: 'setup' }));

      store.switchSpace('parent');

      expect(store.initialRoute()).toBe('/auth/alerts');
    });

    it('does nothing for a role the account does not hold', async () => {
      const store = await launch(session('teacher', { teacher: 'ready' }));
      const before = storedRecord();

      store.switchSpace('parent');

      expect(store.activeRole()).toBe('teacher');
      expect(storedRecord()).toEqual(before);
    });

    it('does nothing when signed out', async () => {
      const store = await launch();

      store.switchSpace('parent');

      expect(store.session()).toBeNull();
      expect(storedRecord()).toBeNull();
    });
  });

  describe('signIn — the space a sign-in opens (A-22, 8 November 2026)', () => {
    const both = (teacher: RoleStatus, parent: RoleStatus) =>
      opening(
        ['teacher', 'parent'],
        (['teacher', 'parent'] as const).filter((r) => ({ teacher, parent })[r] === 'ready'),
      );

    it('1. the last space this account used on this device, even with a step 2 left elsewhere', async () => {
      const store = await launch();
      await store.open(both('setup', 'ready'), identifier, 'parent');
      store.close();

      await store.signIn(both('setup', 'ready'), identifier);

      expect(store.activeRole()).toBe('parent');
      expect(store.initialRoute()).toBe('/parent-feed');
    });

    it('2. else a space whose step 2 is still to do', async () => {
      const store = await launch();

      await store.signIn(both('ready', 'setup'), identifier);

      expect(store.activeRole()).toBe('parent');
      expect(store.initialRoute()).toBe('/auth/alerts');
    });

    it('3. else the teacher space', async () => {
      const store = await launch();

      await store.signIn(both('ready', 'ready'), identifier);

      expect(store.activeRole()).toBe('teacher');
      expect(store.initialRoute()).toBe('/classroom');
    });

    it('a single role: that space, whatever the rule says', async () => {
      const store = await launch();

      await store.signIn(opening(['parent'], ['parent']), identifier);

      expect(store.activeRole()).toBe('parent');
    });

    it('a space remembered but no longer held is passed over', async () => {
      const store = await launch();
      await store.open(both('ready', 'ready'), identifier, 'parent');
      store.close();

      await store.signIn(opening(['teacher'], ['teacher']), identifier);

      expect(store.activeRole()).toBe('teacher');
    });

    it('one account’s memory never decides for another account on the same phone', async () => {
      const store = await launch();
      await store.open(both('ready', 'ready'), identifier, 'parent');
      store.close();

      await store.signIn(opening(['teacher', 'parent'], ['teacher', 'parent'], 'a2'), identifier);
      expect(store.activeRole()).toBe('teacher');

      // And a1 still finds its own.
      store.close();
      await store.signIn(both('ready', 'ready'), identifier);
      expect(store.activeRole()).toBe('parent');
    });

    it('stores a role per account id, nothing else', async () => {
      const store = await launch();
      await store.open(both('ready', 'ready'), identifier, 'parent');
      await store.open(opening(['teacher'], ['teacher'], 'a2'), identifier, 'teacher');

      expect(JSON.parse(localStorage.getItem('mk.last-space')!)).toEqual({
        a1: 'parent',
        a2: 'teacher',
      });
    });
  });

  it('completeStep: the step 2 of a role is done, and the name the server gave kept', async () => {
    const store = await launch();
    await store.open(opening(['teacher']), identifier, 'teacher');

    store.completeStep('teacher', 'MBEMBA Aline');

    expect(store.ready()).toBe(true);
    expect(store.session()?.name).toBe('MBEMBA Aline');
    expect(storedRecord()?.steps).toEqual({ teacher: 'ready' });
  });

  it('otherRoles: the spaces of the account other than the one shown', async () => {
    expect(
      (await launch(session('teacher', { teacher: 'ready', parent: 'setup' }))).otherRoles(),
    ).toEqual(['parent']);
    expect((await launch(session('parent', { parent: 'ready' }))).otherRoles()).toEqual([]);
    expect((await launch()).otherRoles()).toEqual([]);
  });

  it('close() signs out of every role: tokens and record gone, the space used remembered', async () => {
    const store = await launch(session('parent', { parent: 'ready', teacher: 'ready' }));
    store.switchSpace('teacher');

    store.close();

    expect(store.signedIn()).toBe(false);
    expect(store.roles()).toEqual([]);
    expect(storedRecord()).toBeNull();
    await vi.waitFor(() => expect(storedTokens()).toBe(false));
    expect(JSON.parse(localStorage.getItem('mk.last-space')!)).toEqual({ a1: 'teacher' });
  });
});

function session(
  activeRole: 'teacher',
  roles: Extract<Session, { activeRole: 'teacher' }>['roles'],
): Session;
function session(
  activeRole: 'parent',
  roles: Extract<Session, { activeRole: 'parent' }>['roles'],
): Session;
function session(activeRole: Session['activeRole'], roles: Session['roles']): Session {
  return { id: 'a1', identifier, activeRole, roles } as Session;
}
