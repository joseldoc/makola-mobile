import { formatTime, Language, TranslationParams } from '@core/i18n';

import { ApiRefusal, RefusalSeverity, RegistrationRequired } from './api-refusal';

/** A refusal a screen shows — every form but the next step of a sign-up. */
export type ShownRefusal = Exclude<ApiRefusal, RegistrationRequired>;

/**
 * Tone of the message (§7.6): `error` (red, blocks) or `warning` (amber, does
 * not block) — the `TextFieldState` of the field at fault. The third degree,
 * `valid`, is the field the server accepted: a screen's state, not a refusal.
 */
export type RefusalTone = RefusalSeverity;

/** What the screen shows: the tone, the field at fault if any, and the text. */
export interface RefusalMessage {
  readonly tone: RefusalTone;
  /** Contract name of the field at fault; `null`: the message belongs to the screen. */
  readonly field: string | null;
  readonly text: string;
}

/** `injectTranslate()`'s function: call `refusalMessage` inside a `computed()`. */
export type Translate = (key: string, params?: TranslationParams) => string;

/** The app's own texts for the refusals the HTTP foundation handles, when a wait is known or not. */
interface WaitTexts {
  readonly at: string;
  readonly later: string;
}

const TOO_MANY_REQUESTS: WaitTexts = {
  at: 'refusal.tooManyRequests.at',
  later: 'refusal.tooManyRequests.later',
};

/** 429 codes with a text of their own; any other 429 reads as too many requests. */
const WAIT_TEXTS: Readonly<Record<string, WaitTexts>> = {
  TOO_MANY_REQUESTS,
  TOO_MANY_ATTEMPTS: {
    at: 'refusal.tooManyAttempts.at',
    later: 'refusal.tooManyAttempts.later',
  },
};

/**
 * Codes with a text of their own, outside the waits — those every route may
 * give: a lost delivery, and the end of a session (a refused renewal, or a
 * `SESSION_EXPIRED` answer to a request).
 */
const CODE_TEXTS: Readonly<Record<string, string>> = {
  MESSAGE_DELIVERY_FAILED: 'refusal.deliveryFailed',
  SESSION_EXPIRED: 'refusal.sessionExpired',
  ACCOUNT_SUSPENDED: 'refusal.accountSuspended',
  ACCOUNT_CLOSED: 'refusal.accountClosed',
  ACCOUNT_CLOSURE_PENDING: 'refusal.accountClosurePending',
};

/**
 * The message of a refusal. The server's `detail` first, as is: it is already
 * in the interface language and says what to do (contract `Problem`). The
 * app's own text otherwise — no answer, an unreadable one, a refusal without
 * `detail` — which also always says what to do. A route's own codes get their
 * texts with its adapter; here, only the refusals every route shares.
 *
 * `fallback`: the key for a refusal with no text of its own — `refusal.unknown`
 * (« try again ») by default; a context where trying again is not the way out
 * gives its own (the end of a session: sign in again).
 */
export function refusalMessage(
  refusal: ShownRefusal,
  translate: Translate,
  language: Language,
  fallback = 'refusal.unknown',
): RefusalMessage {
  if (refusal.kind === 'problem' && refusal.detail) {
    return { tone: refusal.severity, field: refusal.field, text: refusal.detail };
  }
  const tone: RefusalTone = refusal.kind === 'problem' ? refusal.severity : 'error';
  const field = refusal.kind === 'problem' ? refusal.field : null;
  return { tone, field, text: ownText(refusal, translate, language, fallback) };
}

function ownText(
  refusal: ShownRefusal,
  translate: Translate,
  language: Language,
  fallback: string,
): string {
  if (refusal.kind === 'network') return translate('refusal.network');
  const code = refusal.kind === 'problem' ? refusal.code : null;
  if (refusal.status === 429) {
    const texts = (code && WAIT_TEXTS[code]) || TOO_MANY_REQUESTS;
    const retryAt = refusal.kind === 'oauth' ? null : refusal.retryAt;
    return retryAt
      ? translate(texts.at, { time: formatTime(retryAt, language) })
      : translate(texts.later);
  }
  const key = code ? CODE_TEXTS[code] : undefined;
  return translate(key ?? fallback);
}
