import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Router } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';

import { Intent } from '@core/models/auth.model';
import { RefusalMessage, refusalMessage } from '@core/models/refusal-message';
import { Language } from '@core/i18n/language';
import { injectTranslate } from '@core/i18n/translate';
import { LanguageStore } from '@core/store/language/language.store';
import { SessionStore } from '@core/store/session/session.store';
import { ThemeStore } from '@core/store/theme/theme.store';
import { LogoComponent } from '@shared/brand/logo/logo';
import { FooterActionComponent } from '@shared/actions/footer-action/footer-action';
import { AppearanceSwitchComponent } from '@shared/actions/appearance-switch/appearance-switch';
import { LanguageSwitchComponent } from '@shared/actions/language-switch/language-switch';
import { OutlinedButtonComponent } from '@shared/actions/outlined-button/outlined-button';

import { AuthFlowStore } from '../../state/auth.store';

const INTENT_ROUTES: Record<Intent, string> = {
  'sign-up': '/auth/sign-up',
  'sign-in': '/auth/sign-in',
  invitation: '/auth/invitation',
};

/**
 * Welcome — the light entry surface of the mock-up (24a): the mark, the promise,
 * three doors. The teacher signs up or signs in; the parent has no account to
 * create alone: they enter with the code received from the teacher (RM-12).
 *
 * Also where a session the server ended leads (revoked, expired, account
 * suspended or closed): the refusal is said above the doors, until one opens.
 */
@Component({
  selector: 'app-welcome-page',
  imports: [
    LogoComponent,
    FooterActionComponent,
    OutlinedButtonComponent,
    LanguageSwitchComponent,
    AppearanceSwitchComponent,
    TranslocoPipe,
  ],
  templateUrl: './welcome-page.html',
  styleUrl: './welcome-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WelcomePageComponent {
  protected readonly language = inject(LanguageStore);
  protected readonly theme = inject(ThemeStore);
  private readonly store = inject(AuthFlowStore);
  private readonly session = inject(SessionStore);
  private readonly router = inject(Router);
  private readonly t = injectTranslate();

  /**
   * Why the session ended: the server's message as is — it says what to do —
   * else the app's own; « sign in again » when the refusal has none.
   */
  protected readonly ended = computed<RefusalMessage | null>(() => {
    const refusal = this.session.endNotice();
    if (!refusal) return null;
    return refusalMessage(refusal, this.t, this.language.language(), 'refusal.sessionExpired');
  });

  protected open(intent: Intent): void {
    this.session.dismissEnd();
    this.store.start(intent);
    void this.router.navigateByUrl(INTENT_ROUTES[intent]);
  }

  protected setLanguage(language: Language): void {
    void this.language.setLanguage(language);
  }
}
