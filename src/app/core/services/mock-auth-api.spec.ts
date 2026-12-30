import { isSigned, readAccessClaims, spacesOf } from '@core/models/access-token';
import {
  CodeEntry,
  CodeOutcome,
  Identifier,
  Intent,
  Invitation,
  InvitationAcceptance,
  NewAccount,
  Session,
  SessionOpening,
} from '@core/models/auth.model';
import { sessionFrom } from '@core/models/session';

import { AuthError } from './auth-api';
import { DEMO_CODE, MockAuthApi } from './mock-auth-api';
import { MOCK_ISSUER } from './mock-tokens';

const ACCOUNTS_KEY = 'mk.mock.accounts';
const number: Identifier = { channel: 'phone', value: '+242066123456' };
const invitation: Invitation = {
  code: '482913',
  student: 'ILUNGA Marie',
  classroom: '4ème B',
  school: 'Lycée Chaminade',
  teacher: 'M. NKOUKA',
  subject: 'Mathématiques',
};

const accounts = () =>
  JSON.parse(localStorage.getItem(ACCOUNTS_KEY) ?? '{}') as Record<string, Session>;

/** Everything the mock has stored. */
const stored = () =>
  Object.fromEntries(
    Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)!).map((k) => [
      k,
      localStorage.getItem(k),
    ]),
  );

/**
 * What the app shows of an opening: the account and its roles read in the
 * token's claims, each role's step 2 as given — the first role shown.
 */
function shown(opening: SessionOpening, identifier: Identifier = number): Session {
  const claims = readAccessClaims(opening.tokens.accessToken)!;
  const roles = spacesOf(claims);
  return sessionFrom(roles, {
    id: claims.account,
    identifier,
    ...(opening.name !== undefined ? { name: opening.name } : {}),
    activeRole: roles[0],
    steps: Object.fromEntries(opening.ready.map((role) => [role, 'ready'])),
  })!;
}

/** The code typed for `identifier` (the mock checks only the code). */
const typed = (identifier: Identifier = number, code = DEMO_CODE): CodeEntry => ({
  identifier,
  challenge: 'mock-challenge',
  code,
});

/** Keys are not simulated by the mock. */
const KEY = 'key';

const teacherDetails: NewAccount = {
  lastName: 'Nkouka',
  firstName: 'Joseph',
  country: 'CG',
  accepted: { terms: true, privacy: true },
  language: 'fr',
};

/** The session a code opened — a registration is a failure here. */
async function opened(promise: Promise<CodeOutcome>): Promise<SessionOpening> {
  const outcome = await call(promise);
  if (outcome.kind !== 'session') throw new Error('A registration, not a session');
  return outcome.opening;
}

/** Runs a call through the mock network delay (fake timers). */
async function call<T>(promise: Promise<T>): Promise<T> {
  const settled = promise.then(
    (value) => ({ value }),
    (error: unknown) => ({ error }),
  );
  await vi.runAllTimersAsync();
  const result = await settled;
  if ('error' in result) throw result.error;
  return result.value;
}

describe('MockAuthApi — several roles on one account (ID-02)', () => {
  let api: MockAuthApi;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    localStorage.clear();
    api = new MockAuthApi();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  const alerts = {
    newGrade: true,
    gradeBelowPass: false,
    testAnnounced: true,
    reportCardAvailable: true,
    weeklySummary: false,
  };

  /** Opens a session: the account as the app reads it — the token's account and roles, the steps given. */
  async function open(intent: Intent, acceptance?: InvitationAcceptance): Promise<Session> {
    return shown(await opened(api.verifyCode(typed(), intent, KEY, acceptance)));
  }

  /** The account as the mock server keeps it, read back by a sign-in. */
  const signIn = () => open('sign-in');

  /** A new teacher: the code, the account created with its details, then the profile. */
  async function teacherAccount(): Promise<Session> {
    const outcome = await call(api.verifyCode(typed(), 'sign-up', KEY));
    if (outcome.kind !== 'registration') throw new Error('A new contact is registered first');
    const created = shown(await call(api.register(outcome.registration, teacherDetails, KEY)));
    expect(created.name).toBe('NKOUKA Joseph');
    expect(created.roles).toEqual({ teacher: 'setup' });
    await call(
      api.saveTeacherProfile(created, {
        subjects: ['maths'],
        levels: ['high'],
        city: 'Brazzaville',
      }),
    );
    return signIn();
  }

  it('a new contact signing up: a registration first, no account until it is used', async () => {
    const outcome = await call(api.verifyCode(typed(), 'sign-up', KEY));

    expect(outcome).toEqual({
      kind: 'registration',
      registration: { token: expect.any(String), expiresIn: 600 },
    });
    expect(accounts()).toEqual({});
  });

  it('a registration serves once; the account needs both documents accepted (RI-16)', async () => {
    const outcome = await call(api.verifyCode(typed(), 'sign-up', KEY));
    if (outcome.kind !== 'registration') throw new Error('registration expected');
    const refused = { ...teacherDetails, accepted: { terms: true, privacy: false } };

    await expect(call(api.register(outcome.registration, refused, KEY))).rejects.toEqual(
      new AuthError('refused'),
    );
    expect(accounts()).toEqual({});
    await call(api.register(outcome.registration, teacherDetails, KEY));
    await expect(call(api.register(outcome.registration, teacherDetails, KEY))).rejects.toEqual(
      new AuthError('registration-expired'),
    );
  });

  it('opens a session with tokens in Identity’s form, which can never be sent', async () => {
    await teacherAccount();
    const opening = await opened(api.verifyCode(typed(), 'sign-in', KEY));

    expect(opening.tokens.issuer).toBe(MOCK_ISSUER);
    expect(isSigned(opening.tokens.accessToken)).toBe(false);
    expect(readAccessClaims(opening.tokens.accessToken)).toEqual({
      account: accounts()[`phone:${number.value}`].id,
      session: expect.any(String),
      roles: ['TEACHER'],
    });
    expect(opening.tokens.expiresIn).toBe(900);
  });

  it('each opening is a new session', async () => {
    await teacherAccount();

    const first = await opened(api.verifyCode(typed(), 'sign-in', KEY));
    const second = await opened(api.verifyCode(typed(), 'sign-in', KEY));

    expect(readAccessClaims(first.tokens.accessToken)?.session).not.toBe(
      readAccessClaims(second.tokens.accessToken)?.session,
    );
  });

  it('an existing teacher who accepts an invitation keeps the teacher role and profile, receives the parent role, its alerts to set', async () => {
    const teacher = await teacherAccount();
    expect(teacher.roles).toEqual({ teacher: 'ready' });

    const opened = await open('invitation', { invitation, consents: [] });

    expect(opened.id).toBe(teacher.id);
    expect(opened.name).toBe('NKOUKA Joseph');
    expect(opened.roles).toEqual({ teacher: 'ready', parent: 'setup' });
    expect(accounts()[`phone:${number.value}`].roles).toEqual(opened.roles);
  });

  it('the parent alerts then make both spaces ready', async () => {
    await teacherAccount();
    const opened = await open('invitation', { invitation, consents: [] });

    await call(api.saveAlerts(opened, alerts));

    // Signing in again finds both roles.
    expect((await signIn()).roles).toEqual({ teacher: 'ready', parent: 'ready' });
  });

  it('a contact without an account gets a parent account, alerts to set', async () => {
    const opened = await open('invitation', { invitation, consents: [] });

    expect(opened.roles).toEqual({ parent: 'setup' });
  });

  it('a parent joining a new invitation sets their alerts for this child again', async () => {
    const first = await open('invitation', { invitation, consents: [] });
    await call(api.saveAlerts(first, alerts));

    const again = await open('invitation', { invitation, consents: [] });

    expect(again.id).toBe(first.id);
    expect(again.roles).toEqual({ parent: 'setup' });
  });

  it('A-21: a parent who signs up as a teacher keeps the account and receives the teacher role, profile to fill', async () => {
    const parent = await open('invitation', { invitation, consents: [] });
    await call(api.saveAlerts(parent, alerts));

    await expect(call(api.requestCode(number, 'sign-up', KEY))).resolves.toEqual({
      challenge: expect.any(String),
      resendIn: 45,
    });
    const signedUp = await open('sign-up');

    expect(signedUp.id).toBe(parent.id);
    expect(signedUp.roles).toEqual({ teacher: 'setup', parent: 'ready' });
    expect(accounts()[`phone:${number.value}`].roles).toEqual(signedUp.roles);

    // The profile then makes both spaces ready; the account keeps its name.
    await call(
      api.saveTeacherProfile(signedUp, {
        subjects: ['maths'],
        levels: ['primary'],
        city: 'Brazzaville',
      }),
    );
    const active = await signIn();
    expect(active.roles).toEqual({ teacher: 'ready', parent: 'ready' });
    expect(active.name).toBe(parent.name);
  });

  it('A-21: a teacher who signs up again is refused — sign in instead; nothing is written', async () => {
    await teacherAccount();
    const before = accounts();

    await expect(call(api.requestCode(number, 'sign-up', KEY))).rejects.toEqual(
      new AuthError('existing-account'),
    );
    await expect(call(api.verifyCode(typed(), 'sign-up', KEY))).rejects.toEqual(
      new AuthError('existing-account'),
    );
    expect(accounts()).toEqual(before);
  });

  it('A-23: accepting while signed in is the same call — the account is the contact’s, its id kept', async () => {
    const teacher = await teacherAccount();
    const kenya = await call(api.checkInvitation('730615'));

    const opened = await open('invitation', {
      invitation: kenya,
      consents: ['CHILD_DATA', 'CROSS_BORDER_TRANSFER'],
    });

    expect(opened.id).toBe(teacher.id);
    expect(opened.roles).toEqual({ teacher: 'ready', parent: 'setup' });
  });

  it('converts the accounts saved before ID-02 (one role)', async () => {
    localStorage.setItem(
      ACCOUNTS_KEY,
      JSON.stringify({
        [`phone:${number.value}`]: {
          id: 'a1',
          role: 'teacher',
          identifier: number,
          name: 'NKOUKA Joseph',
          profileComplete: true,
        },
      }),
    );

    const signedIn = await signIn();
    expect(signedIn).toEqual({
      id: 'a1',
      identifier: number,
      name: 'NKOUKA Joseph',
      activeRole: 'teacher',
      roles: { teacher: 'ready' },
    });

    const opened = await open('invitation', { invitation, consents: [] });
    expect(opened.roles).toEqual({ teacher: 'ready', parent: 'setup' });
    expect(accounts()[`phone:${number.value}`].roles).toEqual(opened.roles);
  });
});

describe('MockAuthApi — Kenyan parental consents (RI-20)', () => {
  const BOTH = ['CHILD_DATA', 'CROSS_BORDER_TRANSFER'];
  const congolese: Identifier = { channel: 'phone', value: '+242066123456' };
  const kenyan: Identifier = { channel: 'phone', value: '+254712345678' };
  let api: MockAuthApi;
  let congo: Invitation;
  let kenya: Invitation;

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    localStorage.clear();
    api = new MockAuthApi();
    congo = await call(api.checkInvitation('482913'));
    kenya = await call(api.checkInvitation('730615'));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('keeps its own data: the teacher’s country and the student id never leave the mock', () => {
    expect(kenya).toEqual({
      code: '730615',
      student: 'KAMAU Wanjiru',
      classroom: 'Form 2 East',
      school: 'Baobab Hill Secondary School',
      teacher: 'Ms ODHIAMBO',
      subject: 'Mathematics',
    });
    expect(Object.keys(congo)).not.toContain('teacherCountry');
  });

  it('Congolese teacher, Congolese parent: no consent asked', async () => {
    expect(await call(api.requiredConsents(congolese, congo))).toEqual([]);
  });

  it('Kenyan teacher, Congolese parent: both asked — the teacher’s country counts (union)', async () => {
    expect(await call(api.requiredConsents(congolese, kenya))).toEqual(BOTH);
  });

  it('Congolese teacher, Kenyan parent: both asked — the parent’s country counts (union)', async () => {
    expect(await call(api.requiredConsents(kenyan, congo))).toEqual(BOTH);
  });

  it('invited by email, the parent takes the teacher’s country (RI-18)', async () => {
    const email: Identifier = { channel: 'email', value: 'parent@example.com' };
    expect(await call(api.requiredConsents(email, kenya))).toEqual(BOTH);
    expect(await call(api.requiredConsents(email, congo))).toEqual([]);
  });

  it('already given by this account for this student: not asked again', async () => {
    await call(
      api.verifyCode(typed(congolese), 'invitation', KEY, {
        invitation: kenya,
        consents: ['CHILD_DATA', 'CROSS_BORDER_TRANSFER'],
      }),
    );

    expect(await call(api.requiredConsents(congolese, kenya))).toEqual([]);
    // Another contact, or another student, is asked again.
    expect(await call(api.requiredConsents(kenyan, kenya))).toEqual(BOTH);
    expect(await call(api.requiredConsents(congolese, congo))).toEqual([]);
  });

  it('refuses the acceptance without the documents asked, and writes nothing', async () => {
    // A teacher account exists already: the refusal must not touch it either.
    const outcome = await call(api.verifyCode(typed(congolese), 'sign-up', KEY));
    if (outcome.kind !== 'registration') throw new Error('registration expected');
    await call(api.register(outcome.registration, teacherDetails, KEY));
    const before = stored();
    expect(Object.keys(before)).toEqual(['mk.mock.accounts']);

    await expect(
      call(
        api.verifyCode(typed(congolese), 'invitation', KEY, { invitation: kenya, consents: [] }),
      ),
    ).rejects.toEqual(new AuthError('parental-consent-required'));
    await expect(
      call(
        api.verifyCode(typed(congolese), 'invitation', KEY, {
          invitation: kenya,
          consents: ['CHILD_DATA'],
        }),
      ),
    ).rejects.toEqual(new AuthError('parental-consent-required'));

    expect(stored()).toEqual(before);
    expect(accounts()[`phone:${congolese.value}`].roles).toEqual({ teacher: 'setup' });
  });

  it('accepts once both are given; a Congolese invitation needs none', async () => {
    const accepted = await opened(
      api.verifyCode(typed(kenyan), 'invitation', KEY, {
        invitation: kenya,
        consents: ['CROSS_BORDER_TRANSFER', 'CHILD_DATA'],
      }),
    );
    expect(shown(accepted, kenyan).roles).toEqual({ parent: 'setup' });

    const other = await opened(
      api.verifyCode(typed(congolese), 'invitation', KEY, { invitation: congo, consents: [] }),
    );
    expect(shown(other, congolese).roles).toEqual({ parent: 'setup' });
  });
});
