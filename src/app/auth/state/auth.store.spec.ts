import { TestBed } from '@angular/core/testing';
import {
  ActivatedRouteSnapshot,
  CanActivateFn,
  Router,
  RouterStateSnapshot,
  UrlTree,
  provideRouter,
} from '@angular/router';

import { Identifier, Invitation, ParentalConsent, Session } from '@core/models/auth.model';
import { formatIdentifier } from '@core/models/identifier';
import { provideI18n } from '@core/i18n';
import { AuthApi, AuthError } from '@core/services/auth-api';
import { LanguageStore } from '@core/store/language/language.store';
import { MockSessionGrants } from '@core/services/mock-session-grants';
import { SessionGrants } from '@core/services/session-grants';
import { SessionStore } from '@core/store/session/session.store';
import { openingOf, restoreSession, seedSession } from '@core/testing/session';

import { consentsRequired, guestOrJoining, joinEntry } from '../auth.routes';
import { injectFlowErrorText } from '../pages/flow-error-text';
import { AuthFlowStore } from './auth.store';

const BOTH: ParentalConsent[] = ['CHILD_DATA', 'CROSS_BORDER_TRANSFER'];
const kenyan: Identifier = { channel: 'phone', value: '+254712345678' };
const congolese: Identifier = { channel: 'phone', value: '+242066123456' };
const invitation: Invitation = {
  code: '730615',
  student: 'KAMAU Wanjiru',
  classroom: 'Form 2 East',
  school: 'Baobab Hill Secondary School',
  teacher: 'Ms ODHIAMBO',
  subject: 'Mathematics',
};

const CHALLENGE = 'challenge-1';

/** A right code for `account`: its session opens. */
const sessionOf = (account: Session) => ({ kind: 'session' as const, opening: openingOf(account) });

/** What the flow sends with the code typed. */
const typedFor = (identifier: Identifier, code = '123456') => ({
  identifier,
  challenge: CHALLENGE,
  code,
});

/** The server, simulated: it alone says which consents the acceptance asks for. */
function stubApi(required: ParentalConsent[]) {
  return {
    checkInvitation: vi.fn().mockResolvedValue(invitation),
    requiredConsents: vi.fn().mockResolvedValue(required),
    requestCode: vi.fn().mockResolvedValue({ challenge: CHALLENGE, resendIn: 45 }),
    verifyCode: vi.fn().mockResolvedValue(
      sessionOf({
        id: 'a1',
        identifier: kenyan,
        activeRole: 'parent',
        roles: { parent: 'setup' },
      }),
    ),
    register: vi.fn(),
    saveTeacherProfile: vi.fn().mockResolvedValue(undefined),
    saveAlerts: vi.fn(),
  };
}

/** The flow's providers: the server simulated, the mock's grants behind the session. */
function providers(api: ReturnType<typeof stubApi>) {
  return [
    provideRouter([]),
    provideI18n(),
    AuthFlowStore,
    { provide: AuthApi, useValue: api },
    { provide: SessionGrants, useClass: MockSessionGrants },
  ];
}

function setup(required: ParentalConsent[]) {
  localStorage.clear();
  const api = stubApi(required);
  TestBed.configureTestingModule({ providers: providers(api) });
  return { api, store: TestBed.inject(AuthFlowStore) };
}

describe('AuthFlowStore — parental consents in the invitation flow (RI-20)', () => {
  afterEach(() => localStorage.clear());

  it('the server asks for consents: they come next, and no code leaves before them', async () => {
    const { api, store } = setup(BOTH);
    await store.checkInvitation('730615');

    expect(await store.submitContact(kenyan)).toBe('consents');

    expect(api.requiredConsents).toHaveBeenCalledWith(kenyan, invitation);
    expect(api.requestCode).not.toHaveBeenCalled();
    expect(store.requiredConsents()).toEqual(BOTH);
  });

  it('the server asks for none: straight to the code', async () => {
    const { api, store } = setup([]);
    await store.checkInvitation('482913');

    expect(await store.submitContact(congolese)).toBe('code');

    expect(api.requestCode).toHaveBeenCalledOnce();
    expect(store.requiredConsents()).toEqual([]);
  });

  it('a sign-in never asks the server about consents', async () => {
    const { api, store } = setup(BOTH);
    store.start('sign-in');

    expect(await store.submitContact(congolese)).toBe('code');
    expect(api.requiredConsents).not.toHaveBeenCalled();
  });

  it('the consents given go with the acceptance', async () => {
    const { api, store } = setup(BOTH);
    await store.checkInvitation('730615');
    await store.submitContact(kenyan);

    expect(await store.giveConsents(BOTH)).toBe(true);
    expect(api.requestCode).toHaveBeenCalledWith(kenyan, 'invitation', expect.any(String));

    await store.verifyCode('123456');
    expect(api.verifyCode).toHaveBeenCalledWith(
      typedFor(kenyan),
      'invitation',
      expect.any(String),
      { invitation, consents: BOTH },
    );
  });

  it('forgets them on a new number, a new invitation, or a decline', async () => {
    const { api, store } = setup(BOTH);
    await store.checkInvitation('730615');
    await store.submitContact(kenyan);
    await store.giveConsents(BOTH);

    // Another number: asked again, nothing given.
    api.requiredConsents.mockResolvedValue(['CROSS_BORDER_TRANSFER']);
    await store.submitContact(congolese);
    expect(store.requiredConsents()).toEqual(['CROSS_BORDER_TRANSFER']);
    expect(store.givenConsents()).toEqual([]);

    await store.checkInvitation('730615');
    expect(store.requiredConsents()).toBeNull();

    await store.submitContact(kenyan);
    store.declineInvitation('consents-declined');
    expect(store.invitation()).toBeNull();
    expect(store.requiredConsents()).toBeNull();
    expect(store.error()).toBe('consents-declined');
  });
});

describe('consentsRequired — the consent screen’s guard', () => {
  const route = {} as ActivatedRouteSnapshot;
  const state = {} as RouterStateSnapshot;

  const guard = () => {
    const result = TestBed.runInInjectionContext(() => consentsRequired(route, state));
    return result instanceof UrlTree ? TestBed.inject(Router).serializeUrl(result) : result;
  };

  afterEach(() => localStorage.clear());

  it('opens once the server has asked for consents for this number', async () => {
    const { store } = setup(BOTH);
    await store.checkInvitation('730615');
    await store.submitContact(kenyan);

    expect(guard()).toBe(true);
  });

  it('sends back to the number when the server asked for none — the screen never shows', async () => {
    const { store } = setup([]);
    await store.checkInvitation('482913');
    await store.submitContact(congolese);

    expect(guard()).toBe('/auth/invitation/phone');
  });

  it('sends back to the number before the server has answered', async () => {
    const { store } = setup(BOTH);
    await store.checkInvitation('730615');

    expect(guard()).toBe('/auth/invitation/phone');
  });
});

describe('AuthFlowStore — joining an invitation while signed in (A-23, 8 November 2026)', () => {
  const account: Session = {
    id: 'a1',
    identifier: congolese,
    name: 'NKOUKA Joseph',
    activeRole: 'teacher',
    roles: { teacher: 'ready' },
  };

  /** A teacher signed in on this phone; the server simulated. */
  async function signedIn(required: ParentalConsent[] = []) {
    localStorage.clear();
    const api = stubApi(required);
    api.verifyCode.mockResolvedValue(
      sessionOf({ ...account, activeRole: 'parent', roles: { teacher: 'ready', parent: 'setup' } }),
    );
    TestBed.configureTestingModule({ providers: providers(api) });
    seedSession(account);
    await restoreSession();
    return { api, store: TestBed.inject(AuthFlowStore), session: TestBed.inject(SessionStore) };
  }

  afterEach(() => localStorage.clear());

  it('join() starts the flow again for the account: what an earlier visit left is forgotten', async () => {
    const { store } = await signedIn();
    await store.checkInvitation('482913');
    store.declineInvitation('consents-declined');

    store.join();

    expect(store.joining()).toBe(true);
    expect(store.intent()).toBe('invitation');
    expect(store.invitation()).toBeNull();
    expect(store.error()).toBeNull();
    expect(store.joiningContact()).toEqual(congolese);
  });

  it('another contact is refused before any call — no SMS — and the message says what to do', async () => {
    const { api, store } = await signedIn();
    store.join();
    await store.checkInvitation('482913');

    expect(await store.submitContact(kenyan)).toBeNull();

    expect(api.requiredConsents).not.toHaveBeenCalled();
    expect(api.requestCode).not.toHaveBeenCalled();
    expect(store.error()).toBe('other-account');
    await TestBed.inject(LanguageStore).init();
    const text = TestBed.runInInjectionContext(() => injectFlowErrorText())();
    expect(text).toContain(formatIdentifier(kenyan));
    expect(text).toContain(`signed in with ${formatIdentifier(congolese)}`);
  });

  it('the account’s own contact goes on — through the consents when the server asks for some', async () => {
    const { api, store } = await signedIn(BOTH);
    store.join();
    await store.checkInvitation('730615');

    expect(await store.submitContact(congolese)).toBe('consents');
    expect(api.requiredConsents).toHaveBeenCalledWith(congolese, invitation);
    expect(await store.giveConsents(BOTH)).toBe(true);
    expect(api.requestCode).toHaveBeenCalledWith(congolese, 'invitation', expect.any(String));
  });

  it('the acceptance opens the parent space of the same account, and ends the join', async () => {
    const { api, store, session } = await signedIn();
    store.join();
    await store.checkInvitation('482913');
    await store.submitContact(congolese);

    await store.verifyCode('123456');

    expect(api.verifyCode).toHaveBeenCalledWith(
      typedFor(congolese),
      'invitation',
      expect.any(String),
      { invitation, consents: [] },
    );
    expect(session.session()?.id).toBe('a1');
    expect(session.activeRole()).toBe('parent');
    expect(session.initialRoute()).toBe('/auth/alerts');
    expect(store.joining()).toBe(false);
  });

  it('leaveJoin() forgets the join: the account goes back to the space it came from', async () => {
    const { store, session } = await signedIn();
    store.join();
    await store.checkInvitation('482913');

    store.leaveJoin();

    expect(store.joining()).toBe(false);
    expect(store.invitation()).toBeNull();
    expect(session.initialRoute()).toBe('/classroom');
  });

  it('signed out, a join left behind checks nothing: the guest flow is the usual one', async () => {
    const { api, store, session } = await signedIn();
    store.join();
    session.close();
    await store.checkInvitation('482913');

    expect(store.joiningContact()).toBeNull();
    expect(await store.submitContact(kenyan)).toBe('code');
    expect(api.requestCode).toHaveBeenCalledWith(kenyan, 'invitation', expect.any(String));
  });

  it('a sign-in or a sign-up from the welcome screen never joins', async () => {
    const { store } = await signedIn();
    store.join();

    store.start('sign-in');

    expect(store.joining()).toBe(false);
  });
});

describe('AuthFlowStore — the space a sign-in opens (A-22)', () => {
  const both: Session = {
    id: 'a1',
    identifier: congolese,
    activeRole: 'teacher',
    roles: { teacher: 'ready', parent: 'ready' },
  };

  function setupWith(lastUsed: 'teacher' | 'parent') {
    localStorage.clear();
    localStorage.setItem('mk.last-space', JSON.stringify({ a1: lastUsed }));
    const api = stubApi([]);
    api.verifyCode.mockResolvedValue(sessionOf(both));
    TestBed.configureTestingModule({ providers: providers(api) });
    return { store: TestBed.inject(AuthFlowStore), session: TestBed.inject(SessionStore) };
  }

  afterEach(() => localStorage.clear());

  it('a sign-in reopens the last space used here, not the one the server sent', async () => {
    const { store, session } = setupWith('parent');
    store.start('sign-in');
    await store.submitContact(congolese);

    await store.verifyCode('123456');

    expect(session.activeRole()).toBe('parent');
  });

  it('a sign-up opens the space it leads to (A-21: the teacher profile), whatever was used', async () => {
    const { store, session } = setupWith('parent');
    store.start('sign-up');
    await store.submitContact(congolese);

    await store.verifyCode('123456');

    expect(session.activeRole()).toBe('teacher');
  });
});

describe('joinEntry and guestOrJoining — the invitation screens’ guards (A-23)', () => {
  const route = {} as ActivatedRouteSnapshot;
  const state = {} as RouterStateSnapshot;

  async function launch(stored?: Session) {
    localStorage.clear();
    TestBed.configureTestingModule({ providers: providers(stubApi([])) });
    if (stored) seedSession(stored);
    await restoreSession();
    return TestBed.inject(AuthFlowStore);
  }
  const run = (guard: CanActivateFn) => {
    const result = TestBed.runInInjectionContext(() => guard(route, state));
    return result instanceof UrlTree ? TestBed.inject(Router).serializeUrl(result) : result;
  };
  const ready: Session = {
    id: 'a1',
    identifier: congolese,
    activeRole: 'parent',
    roles: { parent: 'ready' },
  };

  afterEach(() => localStorage.clear());

  it('a guest: the invitation screens as before; the join entry only leads to them', async () => {
    const flow = await launch();

    expect(run(guestOrJoining)).toBe(true);
    expect(run(joinEntry)).toBe('/auth/invitation');
    expect(flow.joining()).toBe(false);
  });

  it('a signed-in account typing the address goes back to its space', async () => {
    await launch(ready);

    expect(run(guestOrJoining)).toBe('/parent-feed');
  });

  it('a signed-in account entering through the join entry is let in, session kept', async () => {
    const flow = await launch(ready);

    expect(run(joinEntry)).toBe('/auth/invitation');

    expect(flow.joining()).toBe(true);
    expect(run(guestOrJoining)).toBe(true);
    expect(TestBed.inject(SessionStore).signedIn()).toBe(true);
  });

  it('once the join is left, the screens close again to the account', async () => {
    const flow = await launch(ready);
    run(joinEntry);

    flow.leaveJoin();

    expect(run(guestOrJoining)).toBe('/parent-feed');
  });

  it('a session with no ready space yet (step 2 to do) is still treated as a guest', async () => {
    await launch({ ...ready, roles: { parent: 'setup' } } as Session);

    expect(run(guestOrJoining)).toBe(true);
  });
});

describe('AuthFlowStore — one idempotency key per gesture (Identity §6)', () => {
  afterEach(() => localStorage.clear());

  const network = () => new AuthError('offline', { kind: 'network' });
  const keyOf = (mock: ReturnType<typeof vi.fn>, call: number, arg: number) =>
    mock.mock.calls[call][arg] as string;

  it('the same request tried again after no answer goes under the same key', async () => {
    const { api, store } = setup([]);
    store.start('sign-in');
    api.requestCode.mockRejectedValueOnce(network());

    expect(await store.submitContact(congolese)).toBeNull();
    expect(store.error()).toBe('offline');
    expect(await store.submitContact(congolese)).toBe('code');

    expect(keyOf(api.requestCode, 1, 2)).toBe(keyOf(api.requestCode, 0, 2));
  });

  it('a new gesture after a success, or a request changed after a refusal, draws a new key', async () => {
    const { api, store } = setup([]);
    store.start('sign-in');
    await store.submitContact(congolese);
    // The code went: a resend is a new intention.
    await store.submitContact(congolese);
    // Refused for itself (another number to enter): the next request is a new one.
    api.requestCode.mockRejectedValueOnce(
      new AuthError('refused', {
        kind: 'problem',
        status: 422,
        code: 'IDENTIFIER_FORMAT',
        severity: 'error',
        field: 'identifier',
        detail: 'Numéro incomplet.',
        retryAt: null,
      }),
    );
    await store.submitContact(kenyan);
    await store.submitContact(kenyan);

    const keys = api.requestCode.mock.calls.map((call) => call[2] as string);
    expect(new Set(keys).size).toBe(4);
  });

  it('the code typed again after no answer goes under the key of the first try', async () => {
    const { api, store } = setup([]);
    store.start('sign-in');
    await store.submitContact(congolese);
    api.verifyCode.mockRejectedValueOnce(network());

    expect(await store.verifyCode('123456')).toBeNull();
    await store.verifyCode('123456');

    expect(keyOf(api.verifyCode, 1, 2)).toBe(keyOf(api.verifyCode, 0, 2));
  });
});

describe('AuthFlowStore — a teacher account created at the end of the sign-up (§5.1)', () => {
  const registration = { token: 'registration-1', expiresIn: 600 };
  const teaching = { subjects: ['maths'], levels: ['high' as const], city: 'Brazzaville' };
  const details = {
    lastName: 'Nkouka',
    firstName: 'Joseph',
    country: 'CG' as const,
    accepted: { terms: true, privacy: true },
  };
  const created: Session = {
    id: 't1',
    identifier: congolese,
    name: 'NKOUKA Joseph',
    activeRole: 'teacher',
    roles: { teacher: 'setup' },
  };

  async function registered() {
    const { api, store } = setup([]);
    api.verifyCode.mockResolvedValue({ kind: 'registration', registration });
    api.register.mockResolvedValue(openingOf(created));
    store.start('sign-up');
    await store.submitContact(congolese);
    return { api, store, session: TestBed.inject(SessionStore) };
  }

  afterEach(() => localStorage.clear());

  it('a right code without an account: no session yet, the registration kept for the profile', async () => {
    const { store, session } = await registered();

    expect(await store.verifyCode('123456')).toBe('registration');

    expect(store.registration()).toEqual(registration);
    expect(session.signedIn()).toBe(false);
  });

  it('the profile creates the account in the interface language, opens its session, then saves the profile', async () => {
    const { api, store, session } = await registered();
    await store.verifyCode('123456');

    expect(await store.completeProfile(teaching, details)).toBe(true);

    expect(api.register).toHaveBeenCalledWith(
      registration,
      { ...details, language: 'en' },
      expect.any(String),
    );
    expect(api.saveTeacherProfile).toHaveBeenCalledWith(
      expect.objectContaining({ id: 't1' }),
      teaching,
    );
    expect(session.session()).toMatchObject({ id: 't1', roles: { teacher: 'ready' } });
    expect(store.registration()).toBeNull();
  });

  it('a profile refused once the account exists is sent again alone', async () => {
    const { api, store } = await registered();
    await store.verifyCode('123456');
    api.saveTeacherProfile.mockRejectedValueOnce(new AuthError('offline', { kind: 'network' }));

    expect(await store.completeProfile(teaching, details)).toBe(false);
    expect(await store.completeProfile(teaching, details)).toBe(true);

    expect(api.register).toHaveBeenCalledOnce();
    expect(api.saveTeacherProfile).toHaveBeenCalledTimes(2);
  });

  it('an expired registration: a new code to the same contact, the profile typed kept', async () => {
    const { api, store } = await registered();
    await store.verifyCode('123456');
    api.register.mockRejectedValueOnce(new AuthError('registration-expired'));
    expect(await store.completeProfile(teaching, details)).toBe(false);
    expect(store.error()).toBe('registration-expired');

    const draft = {
      lastName: details.lastName,
      firstName: details.firstName,
      terms: true,
      privacy: true,
      ...teaching,
      country: details.country,
    };
    expect(await store.restartSignUp(draft)).toBe(true);

    expect(api.requestCode).toHaveBeenLastCalledWith(congolese, 'sign-up', expect.any(String));
    expect(store.draft()).toEqual(draft);
  });
});

describe('AuthFlowStore — a sign-up that finds a teacher account (A-21)', () => {
  afterEach(() => localStorage.clear());

  it('hands over to the sign-in: its contact and its message carried, no session kept', async () => {
    const { api, store } = setup([]);
    api.verifyCode.mockRejectedValue(new AuthError('existing-account'));
    store.start('sign-up');
    await store.submitContact(congolese);

    expect(await store.verifyCode('123456')).toBeNull();

    expect(store.handover()).toBe(true);
    expect(store.intent()).toBe('sign-in');
    expect(store.start('sign-in')).toEqual(congolese);
    expect(store.error()).toBe('sign-in-instead');
    expect(store.handover()).toBe(false);
    expect(TestBed.inject(SessionStore).signedIn()).toBe(false);
  });

  it('a later visit of the sign-in starts afresh', async () => {
    const { api, store } = setup([]);
    api.verifyCode.mockRejectedValue(new AuthError('existing-account'));
    store.start('sign-up');
    await store.submitContact(congolese);
    await store.verifyCode('123456');
    store.start('sign-in');

    expect(store.start('sign-in')).toBeNull();
    expect(store.error()).toBeNull();
  });
});
