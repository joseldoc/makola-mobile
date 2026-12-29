import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';

import { provideI18n } from '@core/i18n';
import { CodeOutcome, Identifier } from '@core/models/auth.model';
import { AuthApi, AuthError } from '@core/services/auth-api';
import { MockSessionGrants } from '@core/services/mock-session-grants';
import { SessionGrants } from '@core/services/session-grants';

import { AuthFlowStore } from '../../state/auth.store';
import { CodePageComponent } from './code-page';

const number: Identifier = { channel: 'phone', value: '+242066123456' };

describe('CodePageComponent — where a right code leads (issues #22, #23)', () => {
  let fixture: ComponentFixture<CodePageComponent>;
  let navigateByUrl: ReturnType<typeof vi.fn>;

  /** The code screen of a sign-up, the server simulated by `verify`. */
  async function open(verify: () => Promise<CodeOutcome>): Promise<void> {
    localStorage.clear();
    const api = {
      requestCode: vi.fn().mockResolvedValue({ challenge: 'challenge-1', resendIn: 60 }),
      verifyCode: vi.fn(verify),
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideI18n(),
        AuthFlowStore,
        { provide: AuthApi, useValue: api },
        { provide: SessionGrants, useClass: MockSessionGrants },
      ],
    });
    navigateByUrl = vi.fn().mockResolvedValue(true);
    TestBed.inject(Router).navigateByUrl = navigateByUrl as unknown as Router['navigateByUrl'];
    const store = TestBed.inject(AuthFlowStore);
    store.start('sign-up');
    await store.submitContact(number);
    fixture = TestBed.createComponent(CodePageComponent);
    await fixture.whenStable();
  }

  async function typeCode(): Promise<void> {
    for (const key of '123456') document.dispatchEvent(new KeyboardEvent('keydown', { key }));
    for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  }

  afterEach(() => localStorage.clear());

  it('no account for the contact: the teacher profile, which creates it', async () => {
    await open(async () => ({
      kind: 'registration',
      registration: { token: 'registration-1', expiresIn: 600 },
    }));

    await typeCode();

    expect(navigateByUrl).toHaveBeenCalledWith('/auth/profile', { replaceUrl: true });
  });

  it('a teacher account already (A-21): the sign-in, the contact carried over', async () => {
    await open(() => Promise.reject(new AuthError('existing-account')));

    await typeCode();

    expect(navigateByUrl).toHaveBeenCalledWith('/auth/sign-in', { replaceUrl: true });
    expect(TestBed.inject(AuthFlowStore).start('sign-in')).toEqual(number);
  });

  it('a code that no longer serves: the message, and a new code offered beside it', async () => {
    await open(() => Promise.reject(new AuthError('code-expired')));
    // The anti-spam delay is over.
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 61_000);

    await typeCode();
    fixture.componentInstance['now'].set(Date.now());
    await fixture.whenStable();

    const hint = (fixture.nativeElement as HTMLElement).querySelector('.hint')!;
    expect(hint.textContent).toContain('This code can no longer be used');
    expect(hint.querySelector('button.resend')).not.toBeNull();
    expect(navigateByUrl).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });
});
