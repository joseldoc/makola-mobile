import { TranslationParams } from '@core/i18n';

import { ProblemRefusal } from './api-refusal';
import { refusalMessage } from './refusal-message';

/** Stands for `injectTranslate()`: the key and its parameters, readable in an assertion. */
const translate = (key: string, params?: TranslationParams) =>
  params ? `${key} ${JSON.stringify(params)}` : key;

function problem(overrides: Partial<ProblemRefusal>): ProblemRefusal {
  return {
    kind: 'problem',
    status: 422,
    code: 'X',
    severity: 'error',
    field: null,
    detail: null,
    retryAt: null,
    ...overrides,
  };
}

describe('refusalMessage — what the screen shows (§7.6)', () => {
  it("shows the server's detail as is, with its degree and its field", () => {
    expect(
      refusalMessage(
        problem({
          severity: 'warning',
          field: 'identifier',
          detail: 'Numéro hors plages mobiles.',
        }),
        translate,
        'fr',
      ),
    ).toEqual({ tone: 'warning', field: 'identifier', text: 'Numéro hors plages mobiles.' });

    expect(
      refusalMessage(
        problem({ status: 429, code: 'TOO_MANY_REQUESTS', detail: 'Réessayez dans 15 min.' }),
        translate,
        'fr',
      ).text,
    ).toBe('Réessayez dans 15 min.');
  });

  it('without detail, a 429 says when to try again, at the time Retry-After gives', () => {
    const retryAt = new Date(2026, 11, 17, 14, 5);

    expect(
      refusalMessage(problem({ status: 429, code: 'TOO_MANY_REQUESTS', retryAt }), translate, 'en'),
    ).toEqual({
      tone: 'error',
      field: null,
      text: 'refusal.tooManyRequests.at {"time":"14:05"}',
    });
    expect(
      refusalMessage(problem({ status: 429, code: 'TOO_MANY_ATTEMPTS', retryAt }), translate, 'fr')
        .text,
    ).toBe('refusal.tooManyAttempts.at {"time":"14:05"}');
  });

  it('without detail nor Retry-After, a 429 says to try again later; an unknown 429 reads as too many requests', () => {
    expect(
      refusalMessage(problem({ status: 429, code: 'TOO_MANY_ATTEMPTS' }), translate, 'en').text,
    ).toBe('refusal.tooManyAttempts.later');
    expect(
      refusalMessage({ kind: 'unreadable', status: 429, retryAt: null }, translate, 'en').text,
    ).toBe('refusal.tooManyRequests.later');
    expect(
      refusalMessage(problem({ status: 429, code: 'RESEND_TOO_SOON' }), translate, 'en').text,
    ).toBe('refusal.tooManyRequests.later');
  });

  it('MESSAGE_DELIVERY_FAILED without detail has its own text', () => {
    expect(
      refusalMessage(problem({ status: 503, code: 'MESSAGE_DELIVERY_FAILED' }), translate, 'en')
        .text,
    ).toBe('refusal.deliveryFailed');
  });

  it('no answer, an unreadable one, an OAuth error: the app says what to do, and it blocks', () => {
    expect(refusalMessage({ kind: 'network' }, translate, 'en')).toEqual({
      tone: 'error',
      field: null,
      text: 'refusal.network',
    });
    expect(
      refusalMessage({ kind: 'unreadable', status: 502, retryAt: null }, translate, 'en').text,
    ).toBe('refusal.unknown');
    expect(
      refusalMessage({ kind: 'oauth', status: 400, error: 'invalid_request' }, translate, 'en')
        .text,
    ).toBe('refusal.unknown');
    expect(refusalMessage(problem({ code: null }), translate, 'en').text).toBe('refusal.unknown');
  });
});
