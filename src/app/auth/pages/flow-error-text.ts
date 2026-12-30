import { Signal, computed, inject } from '@angular/core';

import { injectTranslate } from '@core/i18n/translate';
import { formatIdentifier } from '@core/models/identifier';
import { refusalMessage } from '@core/models/refusal-message';
import { LanguageStore } from '@core/store/language/language.store';

import { AuthFlowStore } from '../state/auth.store';

/**
 * The flow's refusal, translated — it always says what to do (§7.6). The
 * server's `detail` first, already in the interface language (contract
 * `Problem`); the app's own text otherwise: `auth.errors.<code>`, or for a
 * refusal with nothing to decide on screen (`refused`), the texts every route
 * shares (`refusalMessage`: a wait, a lost delivery, an account suspended…).
 *
 * On the screens, not in the store: the texts are theirs, and stay out of the
 * initial bundle with them. Call in a field initializer of an `/auth` page.
 */
export function injectFlowErrorText(): Signal<string | null> {
  const store = inject(AuthFlowStore);
  const language = inject(LanguageStore);
  const t = injectTranslate();
  return computed(() => {
    const code = store.error();
    if (!code) return null;
    const given = store.refusal();
    if (given?.kind === 'problem' && given.detail) return given.detail;
    if (code === 'refused') {
      return given ? refusalMessage(given, t, language.language()).text : t('refusal.unknown');
    }
    const id = store.identifier();
    const account = store.joiningContact();
    return t(`auth.errors.${code}`, {
      identifier: id ? formatIdentifier(id) : '',
      channel: id?.channel ?? 'phone',
      account: account ? formatIdentifier(account) : '',
    });
  });
}
