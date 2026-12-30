import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  HttpTestingController,
  TestRequest,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { AuthFlowStore } from '../../auth/state/auth.store';
import { Language } from '@core/i18n';
import { acceptLanguageInterceptor } from '@core/interceptors/accept-language.interceptor';
import { accessTokenInterceptor } from '@core/interceptors/access-token.interceptor';
import { idempotencyKeyInterceptor } from '@core/interceptors/idempotency-key.interceptor';
import { CodeEntry, CodeOutcome, NewAccount, Role, Session } from '@core/models/auth.model';
import { SessionOpening } from '@core/models/auth.model';
import { TokenPair } from '@core/models/session-tokens';
import { LanguageStore } from '@core/store/language/language.store';
import { SessionStore, provideSession } from '@core/store/session/session.store';
import { identityJwt } from '@core/testing/session';

import { provideApiEndpoints } from './api-endpoints';
import { AuthApi, AuthError } from './auth-api';
import { IdentityAuthApi } from './identity-auth-api';
import { provideIdentityAuth } from './provide-identity-auth';
import { SessionTokens } from './session-tokens';

const IDENTITY = 'https://identity.test';
const CODES = `${IDENTITY}/v1/auth/codes`;
const TOKEN = `${IDENTITY}/oauth2/token`;
const ME = `${IDENTITY}/v1/me`;
const TEACHER_ROLE = `${IDENTITY}/v1/me/teacher-role`;
const ACCOUNTS = `${IDENTITY}/v1/accounts`;
const PROFILE = `${IDENTITY}/v1/me/teacher-profile`;
const LOGOUT = `${IDENTITY}/v1/auth/logout`;

const number = { channel: 'phone' as const, value: '+242066123456' };
const typed: CodeEntry = { identifier: number, challenge: 'challenge-1', code: '123456' };
const KEY = 'gesture-key';

/** Identity's token response for account a1, session s1, with `roles`. */
function tokens(roles: string[], generation = 1, extra: Record<string, unknown> = {}) {
  return {
    access_token: identityJwt({ sub: 'a1', sid: 's1', roles: [...roles, `GEN_${generation}`] }),
    refresh_token: `rt-${generation}`,
    expires_in: 900,
    token_type: 'Bearer',
    ...extra,
  };
}

/** `GET /v1/me`: the account, with its teacher profile or `null`. */
function me(teacherProfile: unknown = null) {
  return {
    id: 'a1',
    firstName: 'Mireille',
    lastName: 'Mbemba',
    country: 'CG',
    language: 'fr',
    roles: ['TEACHER'],
    status: 'ACTIVE',
    identifiers: [],
    createdAt: '2026-10-14T08:30:00Z',
    teacherProfile,
  };
}

const PROFILE_DONE = {
  subjects: ['maths'],
  levels: ['UPPER_SECONDARY'],
  city: 'Brazzaville',
  updatedAt: '2026-12-17T09:15:00Z',
};

/** A business refusal of Identity (`Problem`, or `GrantRejection` on `/oauth2/token`). */
function problem(status: number, code: string, field?: string) {
  return {
    body: {
      type: 'about:blank',
      title: 'Refused',
      status,
      code,
      severity: 'error',
      detail: `Texte d'Identity pour ${code}.`,
      ...(field ? { field } : {}),
    },
    options: { status, statusText: 'Refused' },
  };
}

const backend = () => TestBed.inject(HttpTestingController);
const form = (req: TestRequest) => new URLSearchParams(req.request.body as string);
const header = (req: TestRequest, name: string) => req.request.headers.get(name);

/** Promises chain through the adapter, the interceptors and the storage: let them all run. */
async function settle(): Promise<void> {
  for (let i = 0; i < 10; i++) await new Promise((resolve) => setTimeout(resolve));
}

/** The next request to `url`, once the chain has reached it. */
async function next(url: string): Promise<TestRequest> {
  await settle();
  return backend().expectOne(url);
}

/** The outcome of `promise`, refusal included, once settled. */
async function outcome<T>(promise: Promise<T>): Promise<T | AuthError> {
  return promise.catch((e: unknown) => {
    if (e instanceof AuthError) return e;
    throw e;
  });
}

function launch(language: Language = 'fr') {
  return launchWith([], language);
}

function launchWith(extra: unknown[], language: Language = 'fr') {
  localStorage.clear();
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      provideHttpClient(
        withInterceptors([
          acceptLanguageInterceptor,
          idempotencyKeyInterceptor,
          accessTokenInterceptor,
        ]),
      ),
      provideHttpClientTesting(),
      provideApiEndpoints({ identity: IDENTITY }),
      { provide: LanguageStore, useValue: { language: signal(language) } },
      provideSession(),
      provideIdentityAuth(),
      ...(extra as []),
    ],
  });
  return TestBed.inject(IdentityAuthApi);
}

function session(outcome: CodeOutcome | AuthError): SessionOpening {
  if (outcome instanceof AuthError || outcome.kind !== 'session') throw new Error('No session');
  return outcome.opening;
}

describe('IdentityAuthApi — the code (POST /v1/auth/codes)', () => {
  afterEach(() => {
    backend().verify();
    localStorage.clear();
  });

  it('asks for a code under the gesture’s key, without a token, in the interface language', async () => {
    const api = launch();
    const sent = api.requestCode(number, 'sign-in', KEY);

    const req = await next(CODES);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ identifier: '+242066123456' });
    expect(header(req, 'Idempotency-Key')).toBe(KEY);
    expect(header(req, 'Authorization')).toBeNull();
    expect(header(req, 'Accept-Language')).toBe('fr');
    req.flush(
      {
        challengeId: 'challenge-1',
        expiresInSeconds: 300,
        resendAvailableInSeconds: 60,
        warnings: [],
      },
      { status: 202, statusText: 'Accepted' },
    );

    expect(await sent).toEqual({ challenge: 'challenge-1', resendIn: 60 });
  });

  it('a wait (429, Retry-After) or a lost delivery (503) may be tried again under the same key', async () => {
    const api = launch();
    const waited = outcome(api.requestCode(number, 'sign-in', KEY));
    const tooMany = problem(429, 'TOO_MANY_REQUESTS');
    (await next(CODES)).flush(tooMany.body, {
      ...tooMany.options,
      headers: { 'Retry-After': '120' },
    });
    const wait = (await waited) as AuthError;
    expect(wait.code).toBe('refused');
    expect(wait.refusal).toMatchObject({ code: 'TOO_MANY_REQUESTS', retryAt: expect.any(Date) });
    expect(wait.retriable).toBe(true);

    const lost = outcome(api.requestCode(number, 'sign-in', KEY));
    const failed = problem(503, 'MESSAGE_DELIVERY_FAILED');
    (await next(CODES)).flush(failed.body, failed.options);
    expect(((await lost) as AuthError).retriable).toBe(true);
  });

  it('a number refused for itself asks for a change: its detail is the message, no retry under the key', async () => {
    const api = launch();
    const refused = outcome(api.requestCode(number, 'sign-in', KEY));
    const format = problem(422, 'IDENTIFIER_FORMAT', 'identifier');
    (await next(CODES)).flush(format.body, format.options);

    const error = (await refused) as AuthError;
    expect(error.code).toBe('refused');
    expect(error.refusal).toMatchObject({ field: 'identifier', detail: expect.any(String) });
    expect(error.retriable).toBe(false);
  });

  it('no network: offline, the same request may go again', async () => {
    const api = launch();
    const cut = outcome(api.requestCode(number, 'sign-in', KEY));
    (await next(CODES)).error(new ProgressEvent('error'));

    const error = (await cut) as AuthError;
    expect(error.code).toBe('offline');
    expect(error.retriable).toBe(true);
  });

  it('the invitation flow is not served here (#24): a typed refusal, no request', async () => {
    const api = launch();

    await expect(api.requestCode(number, 'invitation', KEY)).rejects.toEqual(
      new AuthError('invitation-unavailable'),
    );
    await expect(api.checkInvitation('482913')).rejects.toEqual(
      new AuthError('invitation-unavailable'),
    );
    await settle();
  });
});

describe('IdentityAuthApi — the sign-in (urn:makola:otp, then GET /v1/me)', () => {
  afterEach(() => {
    backend().verify();
    localStorage.clear();
  });

  it('presents the code in a form, public client, under the key — then reads the account', async () => {
    const api = launch();
    const opened = api.verifyCode(typed, 'sign-in', KEY);

    const grant = await next(TOKEN);
    expect(header(grant, 'Content-Type')).toBe('application/x-www-form-urlencoded');
    expect(header(grant, 'Idempotency-Key')).toBe(KEY);
    expect(header(grant, 'Authorization')).toBeNull();
    const sent = form(grant);
    expect(Object.fromEntries(sent)).toEqual({
      grant_type: 'urn:makola:otp',
      client_id: 'makola-mobile',
      challenge_id: 'challenge-1',
      code: '123456',
      device_id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      device_platform: 'web',
    });
    const granted = tokens(['TEACHER']);
    grant.flush(granted);

    const read = await next(ME);
    expect(header(read, 'Authorization')).toBe(`Bearer ${granted.access_token}`);
    read.flush(me(PROFILE_DONE));

    const opening = session(await opened);
    expect(opening).toEqual({
      tokens: {
        issuer: TOKEN,
        accessToken: granted.access_token,
        refreshToken: 'rt-1',
        expiresIn: 900,
      } satisfies TokenPair,
      name: 'MBEMBA Mireille',
      ready: ['teacher'],
    });
  });

  it('the same device id every time: drawn once per installation', async () => {
    const api = launch();
    const ids: string[] = [];
    for (let i = 0; i < 2; i++) {
      const opened = outcome(api.verifyCode({ ...typed, code: `00000${i}` }, 'sign-in', `k${i}`));
      const grant = await next(TOKEN);
      ids.push(form(grant).get('device_id')!);
      const invalid = problem(422, 'CODE_INVALID', 'code');
      grant.flush(invalid.body, invalid.options);
      await opened;
    }
    expect(ids[0]).toBe(ids[1]);
  });

  it('no teacher profile yet: the teacher’s step 2 is still to do', async () => {
    const api = launch();
    const opened = api.verifyCode(typed, 'sign-in', KEY);
    (await next(TOKEN)).flush(tokens(['TEACHER']));
    (await next(ME)).flush(me(null));

    expect(session(await opened).ready).toEqual([]);
  });

  it('no account: the registration of one, nothing more asked', async () => {
    const api = launch();
    const opened = api.verifyCode(typed, 'sign-up', KEY);
    (await next(TOKEN)).flush(
      {
        error: 'registration_required',
        error_description: 'Aucun compte pour cet identifiant.',
        registration_token: 'registration-jwt',
        expires_in: 600,
      },
      { status: 400, statusText: 'Bad Request' },
    );

    expect(await opened).toEqual({
      kind: 'registration',
      registration: { token: 'registration-jwt', expiresIn: 600 },
    });
  });

  it.each([
    [422, 'CODE_INVALID', 'wrong-code'],
    [410, 'CODE_EXPIRED', 'code-expired'],
    [410, 'CODE_EXHAUSTED', 'code-expired'],
    [409, 'ACCOUNT_CLOSURE_REQUESTED', 'closure-requested'],
    [403, 'ACCOUNT_RECOVERY_PENDING', 'recovery-pending'],
    [403, 'ACCOUNT_SUSPENDED', 'refused'],
    [409, 'ACCOUNT_CLOSED', 'refused'],
  ])('%s %s: refused as %s, with Identity’s own text', async (status, code, expected) => {
    const api = launch();
    const opened = outcome(api.verifyCode(typed, 'sign-in', KEY));
    const refusal = problem(status, code);
    (await next(TOKEN)).flush(
      { ...refusal.body, error: 'invalid_grant', error_description: refusal.body.detail },
      refusal.options,
    );

    const error = (await opened) as AuthError;
    expect(error.code).toBe(expected);
    expect(error.refusal).toMatchObject({ code, detail: refusal.body.detail });
  });

  it.each([
    ['identifier_confirmation_required', 'confirmation-required'],
    ['verification_required', 'second-factor-required'],
    ['enrollment_required', 'second-factor-required'],
  ])('a session waiting for %s: refused with what to do, and closed', async (factor, expected) => {
    const api = launch();
    const opened = outcome(api.verifyCode(typed, 'sign-in', KEY));
    const waiting = tokens([], 1, { second_factor: factor });
    (await next(TOKEN)).flush(waiting);

    const logout = await next(LOGOUT);
    expect(header(logout, 'Authorization')).toBe(`Bearer ${waiting.access_token}`);
    logout.flush(null, { status: 204, statusText: 'No Content' });
    expect(((await opened) as AuthError).code).toBe(expected);
  });

  it('an account with no space here (a school owner alone): refused, its session closed, no account read', async () => {
    const api = launch();
    const opened = outcome(api.verifyCode(typed, 'sign-in', KEY));
    (await next(TOKEN)).flush(tokens(['SCHOOL_OWNER']));

    (await next(LOGOUT)).flush(null, { status: 204, statusText: 'No Content' });
    expect(((await opened) as AuthError).code).toBe('no-space');
    backend().expectNone(ME);
  });
});

describe('IdentityAuthApi — A-21: a parent signs up as a teacher (POST /v1/me/teacher-role)', () => {
  afterEach(() => {
    backend().verify();
    localStorage.clear();
  });

  it('the role is added under the gesture’s own key, its new tokens taken', async () => {
    const api = launch();
    const opened = api.verifyCode(typed, 'sign-up', KEY);
    const parent = tokens(['PARENT']);
    (await next(TOKEN)).flush(parent);

    const added = await next(TEACHER_ROLE);
    expect(header(added, 'Authorization')).toBe(`Bearer ${parent.access_token}`);
    expect(header(added, 'Idempotency-Key')).toBe(`${KEY}.teacher-role`);
    const both = tokens(['PARENT', 'TEACHER'], 2);
    added.flush(both);
    const read = await next(ME);
    expect(header(read, 'Authorization')).toBe(`Bearer ${both.access_token}`);
    read.flush(me(null));

    const opening = session(await opened);
    expect(opening.tokens.accessToken).toBe(both.access_token);
    expect(opening.ready).toEqual([]);
  });

  it('an answer lost on the way: the same gesture goes on under the same key — no second code, no second role', async () => {
    const api = launch();
    const first = outcome(api.verifyCode(typed, 'sign-up', KEY));
    (await next(TOKEN)).flush(tokens(['PARENT']));
    (await next(TEACHER_ROLE)).error(new ProgressEvent('error'));
    const cut = (await first) as AuthError;
    expect(cut.code).toBe('offline');
    expect(cut.retriable).toBe(true);

    const again = api.verifyCode(typed, 'sign-up', KEY);
    const replay = await next(TEACHER_ROLE);
    backend().expectNone(TOKEN);
    expect(header(replay, 'Idempotency-Key')).toBe(`${KEY}.teacher-role`);
    replay.flush(tokens(['PARENT', 'TEACHER'], 2));
    (await next(ME)).flush(me(null));

    expect((await again).kind).toBe('session');
  });

  it('a teacher already (ROLE_ALREADY_HELD): told to sign in, the session opened by the code closed', async () => {
    const api = launch();
    const opened = outcome(api.verifyCode(typed, 'sign-up', KEY));
    const teacher = tokens(['TEACHER']);
    (await next(TOKEN)).flush(teacher);
    const held = problem(409, 'ROLE_ALREADY_HELD');
    (await next(TEACHER_ROLE)).flush(held.body, held.options);

    const logout = await next(LOGOUT);
    expect(header(logout, 'Authorization')).toBe(`Bearer ${teacher.access_token}`);
    logout.flush(null, { status: 204, statusText: 'No Content' });
    expect(((await opened) as AuthError).code).toBe('existing-account');
  });
});

describe('IdentityAuthApi — the account and the profile (POST /v1/accounts, PUT /v1/me/teacher-profile)', () => {
  const account: NewAccount = {
    lastName: 'Nkouka',
    firstName: 'Joseph',
    country: 'CG',
    accepted: { terms: true, privacy: true },
    language: 'fr',
  };
  const registration = { token: 'registration-jwt', expiresIn: 600 };

  afterEach(() => {
    backend().verify();
    localStorage.clear();
  });

  it('creates the account with the registration, its name and the documents, under the key', async () => {
    const api = launch();
    const created = api.register(registration, account, KEY);

    const req = await next(ACCOUNTS);
    expect(req.request.body).toEqual({
      registrationToken: 'registration-jwt',
      firstName: 'Joseph',
      lastName: 'Nkouka',
      country: 'CG',
      language: 'fr',
      consents: { terms: true, privacy: true },
    });
    expect(header(req, 'Idempotency-Key')).toBe(KEY);
    expect(header(req, 'Authorization')).toBeNull();
    req.flush(tokens(['TEACHER']), { status: 201, statusText: 'Created' });

    expect(await created).toMatchObject({ name: 'NKOUKA Joseph', ready: [] });
  });

  it.each([
    [401, 'REGISTRATION_TOKEN_INVALID', 'registration-expired'],
    [409, 'ACCOUNT_ALREADY_EXISTS', 'existing-account'],
    [422, 'CONSENT_REQUIRED', 'refused'],
    [422, 'FIELD_INVALID', 'refused'],
  ])('%s %s: refused as %s', async (status, code, expected) => {
    const api = launch();
    const created = outcome(api.register(registration, account, KEY));
    const refusal = problem(status, code);
    (await next(ACCOUNTS)).flush(refusal.body, refusal.options);

    expect(((await created) as AuthError).code).toBe(expected);
  });

  /** A session of a1 open on the phone, with Identity's tokens. */
  async function signedIn(): Promise<{ api: IdentityAuthApi; shown: Session }> {
    const api = launch();
    // The launch's restore first: tokens without a record of their account would be signed out.
    await TestBed.inject(SessionStore).restore();
    const access = tokens(['TEACHER']);
    await TestBed.inject(SessionTokens).adopt({
      issuer: TOKEN,
      accessToken: access.access_token,
      refreshToken: 'rt-1',
      expiresIn: 900,
    });
    const shown: Session = {
      id: 'a1',
      identifier: number,
      activeRole: 'teacher',
      roles: { teacher: 'setup' },
    };
    return { api, shown };
  }

  it('saves the profile with the session’s token, the levels in the contract’s values, no key', async () => {
    const { api, shown } = await signedIn();
    const saved = api.saveTeacherProfile(shown, {
      subjects: ['maths', 'physics'],
      levels: ['primary', 'middle', 'high', 'university'],
      city: 'Pointe-Noire',
    });

    const req = await next(PROFILE);
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toEqual({
      subjects: ['maths', 'physics'],
      levels: ['PRIMARY', 'LOWER_SECONDARY', 'UPPER_SECONDARY', 'HIGHER_EDUCATION'],
      city: 'Pointe-Noire',
    });
    expect(header(req, 'Authorization')).toMatch(/^Bearer /);
    expect(header(req, 'Idempotency-Key')).toBeNull();
    req.flush({ ...PROFILE_DONE, updatedAt: '2026-12-29T10:00:00Z' });

    await expect(saved).resolves.toBeUndefined();
  });

  it.each([
    [403, 'TEACHER_ROLE_REQUIRED', undefined],
    [403, 'ACCOUNT_SUSPENDED', undefined],
    [409, 'ACCOUNT_CLOSURE_PENDING', undefined],
    [409, 'ACCOUNT_CLOSED', undefined],
    [422, 'FIELD_REQUIRED', 'subjects'],
    [422, 'FIELD_INVALID', 'city'],
  ])('%s %s: refused with Identity’s text and its field', async (status, code, field) => {
    const { api, shown } = await signedIn();
    const saved = outcome(
      api.saveTeacherProfile(shown, { subjects: ['maths'], levels: ['high'], city: 'Brazzaville' }),
    );
    const refusal = problem(status, code, field);
    (await next(PROFILE)).flush(refusal.body, refusal.options);

    const error = (await saved) as AuthError;
    expect(error.code).toBe('refused');
    expect(error.refusal).toMatchObject({
      code,
      field: field ?? null,
      detail: refusal.body.detail,
    });
  });

  it('a token refused even after a renewal: the session has ended', async () => {
    const { api, shown } = await signedIn();
    const saved = outcome(
      api.saveTeacherProfile(shown, { subjects: ['maths'], levels: ['high'], city: 'Brazzaville' }),
    );
    (await next(PROFILE)).flush(null, { status: 401, statusText: 'Unauthorized' });
    // The interceptor renews once; Identity refuses the renewal for good.
    const expired = problem(400, 'SESSION_EXPIRED');
    (await next(TOKEN)).flush(
      { ...expired.body, error: 'invalid_grant', error_description: expired.body.detail },
      expired.options,
    );

    expect(((await saved) as AuthError).code).toBe('session-expired');
  });
});

describe('provideIdentityAuth — the adapter loads at its first call, out of the initial bundle', () => {
  afterEach(() => {
    backend().verify();
    localStorage.clear();
  });

  it('the parent’s alerts are not sent (Notification, #42): this phone keeps that they were set', async () => {
    const api = launch();
    const parent: Session = {
      id: 'a1',
      identifier: number,
      activeRole: 'parent',
      roles: { parent: 'setup' },
    };
    await api.saveAlerts(parent, {
      newGrade: true,
      gradeBelowPass: false,
      testAnnounced: true,
      reportCardAvailable: true,
      weeklySummary: false,
    });
    await settle();

    const opened = api.verifyCode(typed, 'sign-in', KEY);
    (await next(TOKEN)).flush(tokens(['PARENT']));
    (await next(ME)).flush(me(null));
    expect(session(await opened).ready).toEqual(['parent']);
  });

  it('the AuthApi provided is Identity’s, unchanged', async () => {
    launch();
    const sent = TestBed.inject(AuthApi).requestCode(number, 'sign-up', KEY);

    const req = await next(CODES);
    expect(header(req, 'Idempotency-Key')).toBe(KEY);
    req.flush({
      challengeId: 'c',
      expiresInSeconds: 300,
      resendAvailableInSeconds: 60,
      warnings: [],
    });

    expect(await sent).toEqual({ challenge: 'c', resendIn: 60 });
  });
});

describe('Identity behind the flow — the space a sign-in opens (A-22), the profile present or not', () => {
  afterEach(() => {
    backend().verify();
    localStorage.clear();
  });

  /** Signs in an account with both roles through the flow; what the device remembers is given. */
  async function signIn(memory: { lastSpace?: Role; parentDone?: boolean }, profile: unknown) {
    launchWith([AuthFlowStore]);
    if (memory.lastSpace)
      localStorage.setItem('mk.last-space', JSON.stringify({ a1: memory.lastSpace }));
    if (memory.parentDone)
      localStorage.setItem('mk.device-steps', JSON.stringify({ a1: ['parent'] }));
    const flow = TestBed.inject(AuthFlowStore);
    flow.start('sign-in');
    const contact = flow.submitContact(number);
    (await next(CODES)).flush({
      challengeId: 'challenge-1',
      expiresInSeconds: 300,
      resendAvailableInSeconds: 60,
      warnings: [],
    });
    expect(await contact).toBe('code');

    const result = flow.verifyCode('123456');
    (await next(TOKEN)).flush(tokens(['TEACHER', 'PARENT']));
    (await next(ME)).flush(me(profile));
    expect(await result).toBe('session');
    return TestBed.inject(SessionStore);
  }

  it('the profile missing, nothing remembered: the teacher profile comes first', async () => {
    const session = await signIn({}, null);

    expect(session.session()?.roles).toEqual({ teacher: 'setup', parent: 'setup' });
    expect(session.initialRoute()).toBe('/auth/profile');
  });

  it('the profile present, the parent’s alerts not set on this phone: the parent’s step 2', async () => {
    const session = await signIn({}, PROFILE_DONE);

    expect(session.session()?.roles).toEqual({ teacher: 'ready', parent: 'setup' });
    expect(session.initialRoute()).toBe('/auth/alerts');
  });

  it('both steps done, nothing remembered: the teacher space', async () => {
    const session = await signIn({ parentDone: true }, PROFILE_DONE);

    expect(session.initialRoute()).toBe('/classroom');
  });

  it('both steps done, the parent space last used here: the parent space again', async () => {
    const session = await signIn({ lastSpace: 'parent', parentDone: true }, PROFILE_DONE);

    expect(session.activeRole()).toBe('parent');
    expect(session.initialRoute()).toBe('/parent-feed');
  });

  it('the last space used comes first even when its step 2 is to do (A-22, unchanged)', async () => {
    const session = await signIn({ lastSpace: 'teacher', parentDone: true }, null);

    expect(session.initialRoute()).toBe('/auth/profile');
  });
});
