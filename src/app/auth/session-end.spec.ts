import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { provideI18n } from '@core/i18n';
import { acceptLanguageInterceptor } from '@core/interceptors/accept-language.interceptor';
import { accessTokenInterceptor } from '@core/interceptors/access-token.interceptor';
import { idempotencyKeyInterceptor } from '@core/interceptors/idempotency-key.interceptor';
import { Session } from '@core/models/auth.model';
import { provideApiEndpoints } from '@core/services/api-endpoints';
import { AuthApi } from '@core/services/auth-api';
import { IdentitySessionGrants } from '@core/services/identity-session-grants';
import { MockAuthApi } from '@core/services/mock-auth-api';
import { SessionGrants } from '@core/services/session-grants';
import { LanguageStore } from '@core/store/language/language.store';
import { SessionStore, provideSession } from '@core/store/session/session.store';
import {
  identityJwt,
  restoreSession,
  seedSession,
  storedRecord,
  storedTokens,
} from '@core/testing/session';

import { routes } from '../app.routes';

/**
 * The end of a session decided by Identity (issue #21), through the real
 * router and screens: a request refused (401), a renewal refused for good, and
 * the app back on the welcome screen, which says why.
 */
const IDENTITY = 'https://identity.test';
const TOKEN_URL = `${IDENTITY}/oauth2/token`;
const ME = `${IDENTITY}/v1/me`;

const teacher: Session = {
  id: 'a1',
  identifier: { channel: 'phone', value: '+242066123456' },
  name: 'NKOUKA Joseph',
  activeRole: 'teacher',
  roles: { teacher: 'ready' },
};

let harness: RouterTestingHarness;

async function settle(): Promise<void> {
  for (let i = 0; i < 6; i++) {
    await new Promise((resolve) => setTimeout(resolve));
    await harness.fixture.whenStable();
  }
}

/** A teacher signed in with Identity's tokens, on their class. */
async function signedIn(): Promise<void> {
  localStorage.clear();
  localStorage.setItem('mk.onboarding-seen', 'true');
  seedSession(teacher, {
    issuer: TOKEN_URL,
    accessToken: identityJwt({ sub: 'a1', sid: 's1', roles: ['TEACHER'] }),
    refreshToken: 'rt-0',
    expiresIn: 900,
  });
  TestBed.configureTestingModule({
    providers: [
      provideRouter(routes, withComponentInputBinding()),
      provideI18n(),
      provideHttpClient(
        withInterceptors([
          acceptLanguageInterceptor,
          idempotencyKeyInterceptor,
          accessTokenInterceptor,
        ]),
      ),
      provideHttpClientTesting(),
      provideApiEndpoints({ identity: IDENTITY }),
      provideSession(),
      { provide: AuthApi, useClass: MockAuthApi },
      { provide: SessionGrants, useClass: IdentitySessionGrants },
    ],
  });
  await restoreSession();
  harness = await RouterTestingHarness.create();
  await harness.navigateByUrl('/classroom');
  await settle();
  expect(url()).toBe('/classroom');
}

/** A request to Identity refused (401), then the renewal refused with `body`. */
async function refusedFor(status: number, body: Record<string, string>): Promise<void> {
  TestBed.inject(HttpClient)
    .get(ME)
    .subscribe({ error: () => undefined });
  await settle();
  backend().expectOne(ME).flush(null, { status: 401, statusText: 'Unauthorized' });
  await settle();
  backend().expectOne(TOKEN_URL).flush(body, { status, statusText: 'Refused' });
  await settle();
}

const url = () => TestBed.inject(Router).url;
const backend = () => TestBed.inject(HttpTestingController);
const notice = () => harness.routeNativeElement?.querySelector('.ended');

describe('A session ended by the server — back to the welcome screen, which says why (issue #21)', () => {
  afterEach(() => {
    backend().verify();
    localStorage.clear();
  });

  it('suspended (RI-14): the server’s message, as is', async () => {
    await signedIn();

    await refusedFor(403, {
      error: 'invalid_grant',
      code: 'ACCOUNT_SUSPENDED',
      severity: 'error',
      detail: 'This account is suspended. Contact @makola support.',
    });

    expect(url()).toBe('/auth');
    expect(notice()?.textContent?.trim()).toBe(
      'This account is suspended. Contact @makola support.',
    );
    expect(notice()?.getAttribute('role')).toBe('alert');
    const session = TestBed.inject(SessionStore);
    expect(session.signedIn()).toBe(false);
    expect(storedTokens()).toBe(false);
    expect(storedRecord()).toBeNull();
  });

  it('revoked, without a message: the app’s own, which says to sign in again', async () => {
    await signedIn();

    await refusedFor(400, { error: 'invalid_grant', code: 'SESSION_EXPIRED' });

    expect(url()).toBe('/auth');
    expect(notice()?.textContent?.trim()).toBe(
      'Your session has ended. Sign in again with a new code.',
    );
  });

  it('closed (RI-15), in French: the app’s own text in the interface language', async () => {
    await signedIn();
    await TestBed.inject(LanguageStore).setLanguage('fr');

    await refusedFor(409, { error: 'invalid_grant', code: 'ACCOUNT_CLOSED' });

    expect(
      notice()
        ?.textContent?.replace(/\u00a0/g, ' ')
        .trim(),
    ).toBe('Ce compte est clos : il ne sert plus.');
  });

  it('the notice goes once a door is opened; the next session starts clean', async () => {
    await signedIn();
    await refusedFor(400, { error: 'invalid_grant', code: 'SESSION_EXPIRED' });

    harness
      .routeNativeElement!.querySelector<HTMLButtonElement>('app-outlined-button button')!
      .click();
    await settle();

    expect(url()).toBe('/auth/sign-in');
    expect(TestBed.inject(SessionStore).endNotice()).toBeNull();
  });

  it('offline, the renewal fails: nothing ends — the teacher stays on the class', async () => {
    await signedIn();

    TestBed.inject(HttpClient)
      .get(ME)
      .subscribe({ error: () => undefined });
    await settle();
    backend().expectOne(ME).flush(null, { status: 401, statusText: 'Unauthorized' });
    await settle();
    backend().expectOne(TOKEN_URL).error(new ProgressEvent('error'));
    await settle();

    expect(url()).toBe('/classroom');
    expect(TestBed.inject(SessionStore).signedIn()).toBe(true);
  });
});
