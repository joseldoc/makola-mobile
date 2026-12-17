import { HttpErrorResponse, HttpHeaders } from '@angular/common/http';

import { parseRetryAfter, readRefusal, retriesUnderSameKey } from './api-refusal';

const NOW = new Date('2026-12-17T10:00:00Z');

function answer(status: number, error: unknown, headers: Record<string, string> = {}) {
  return new HttpErrorResponse({
    status,
    error,
    headers: new HttpHeaders(headers),
    url: 'https://identity.test/v1/auth/codes',
  });
}

describe('readRefusal — what a @makola service answered, in one form', () => {
  it('reads a RFC 9457 Problem: code, severity, field, detail', () => {
    const refusal = readRefusal(
      answer(422, {
        type: 'about:blank',
        title: 'Unprocessable Content',
        status: 422,
        code: 'IDENTIFIER_FORMAT',
        severity: 'warning',
        field: 'identifier',
        detail: 'Numéro incomplet. Exemple : 06 612 34 56.',
        instance: '/v1/auth/codes',
      }),
      NOW,
    );

    expect(refusal).toEqual({
      kind: 'problem',
      status: 422,
      code: 'IDENTIFIER_FORMAT',
      severity: 'warning',
      field: 'identifier',
      detail: 'Numéro incomplet. Exemple : 06 612 34 56.',
      retryAt: null,
    });
  });

  it('a Problem without severity, or with an unknown one, blocks', () => {
    const missing = readRefusal(answer(409, { title: 'Conflict', status: 409, code: 'X' }), NOW);
    const unknown = readRefusal(answer(409, { code: 'X', severity: 'fatal' }), NOW);

    expect(missing).toMatchObject({
      kind: 'problem',
      severity: 'error',
      field: null,
      detail: null,
    });
    expect(unknown).toMatchObject({ kind: 'problem', severity: 'error' });
  });

  it('a framework refusal is a Problem without code', () => {
    const refusal = readRefusal(
      answer(400, { title: 'Bad Request', status: 400, detail: 'Failed to read request' }),
      NOW,
    );
    expect(refusal).toMatchObject({ kind: 'problem', status: 400, code: null, severity: 'error' });
  });

  it('reads the business members of an OAuth invalid_grant (GrantRejection)', () => {
    const refusal = readRefusal(
      answer(422, {
        error: 'invalid_grant',
        error_description: 'Code incorrect. Il vous reste 4 essais.',
        type: 'about:blank',
        title: 'Unprocessable Content',
        status: 422,
        code: 'CODE_INVALID',
        severity: 'error',
        field: 'code',
        detail: 'Code incorrect. Il vous reste 4 essais.',
      }),
      NOW,
    );

    expect(refusal).toMatchObject({
      kind: 'problem',
      code: 'CODE_INVALID',
      field: 'code',
      detail: 'Code incorrect. Il vous reste 4 essais.',
    });
  });

  it('reads a plain OAuth error, without keeping its technical description', () => {
    const refusal = readRefusal(
      answer(400, {
        error: 'invalid_request',
        error_description: 'OAuth 2.0 Parameter: challenge_id',
        error_uri: 'https://datatracker.ietf.org/doc/html/rfc6749#section-5.2',
      }),
      NOW,
    );
    expect(refusal).toEqual({ kind: 'oauth', status: 400, error: 'invalid_request' });
  });

  it('reads registration_required as the next step of a sign-up, with its token', () => {
    const refusal = readRefusal(
      answer(400, {
        error: 'registration_required',
        error_description: 'Aucun compte pour cet identifiant.',
        registration_token: 'eyJ.registration.jwt',
        expires_in: 600,
      }),
      NOW,
    );

    expect(refusal).toEqual({
      kind: 'registration-required',
      status: 400,
      registrationToken: 'eyJ.registration.jwt',
      expiresIn: 600,
    });
    expect(retriesUnderSameKey(refusal)).toBe(false);
  });

  it('no answer at all is a network failure', () => {
    const refusal = readRefusal(
      new HttpErrorResponse({ status: 0, error: new ProgressEvent('error') }),
      NOW,
    );
    expect(refusal).toEqual({ kind: 'network' });
  });

  it('an answer outside the contract is unreadable — HTML, text, empty, a list', () => {
    for (const body of ['<html>Bad gateway</html>', null, '', [1, 2], { message: 'boom' }]) {
      expect(readRefusal(answer(502, body), NOW)).toEqual({
        kind: 'unreadable',
        status: 502,
        retryAt: null,
      });
    }
  });

  it('a failure that is not an HTTP answer is unreadable, without status', () => {
    expect(readRefusal(new TypeError('x'), NOW)).toEqual({
      kind: 'unreadable',
      status: null,
      retryAt: null,
    });
  });

  it('a 429 gives when to try again (Retry-After), and may be sent again under its key', () => {
    const refusal = readRefusal(
      answer(
        429,
        {
          code: 'TOO_MANY_REQUESTS',
          severity: 'error',
          detail: 'Trop de codes demandés. Réessayez dans 15 min.',
        },
        { 'Retry-After': '900' },
      ),
      NOW,
    );

    expect(refusal).toMatchObject({
      kind: 'problem',
      code: 'TOO_MANY_REQUESTS',
      retryAt: new Date('2026-12-17T10:15:00Z'),
    });
    expect(retriesUnderSameKey(refusal)).toBe(true);
  });

  it('TOO_MANY_ATTEMPTS of /oauth2/token keeps its Retry-After too', () => {
    const refusal = readRefusal(
      answer(
        429,
        { error: 'invalid_grant', code: 'TOO_MANY_ATTEMPTS', severity: 'error', detail: 'd' },
        { 'Retry-After': '60' },
      ),
      NOW,
    );
    expect(refusal).toMatchObject({
      code: 'TOO_MANY_ATTEMPTS',
      retryAt: new Date('2026-12-17T10:01:00Z'),
    });
  });

  it('a 503 without a body keeps its Retry-After', () => {
    const refusal = readRefusal(
      answer(503, null, { 'Retry-After': 'Thu, 17 Dec 2026 10:05:00 GMT' }),
      NOW,
    );
    expect(refusal).toEqual({
      kind: 'unreadable',
      status: 503,
      retryAt: new Date('2026-12-17T10:05:00Z'),
    });
  });
});

describe('parseRetryAfter — seconds or an HTTP date', () => {
  it('reads seconds from now', () => {
    expect(parseRetryAfter('120', NOW)).toEqual(new Date('2026-12-17T10:02:00Z'));
    expect(parseRetryAfter(' 0 ', NOW)).toEqual(NOW);
  });

  it('reads an HTTP date; one already past means now', () => {
    expect(parseRetryAfter('Thu, 17 Dec 2026 11:30:00 GMT', NOW)).toEqual(
      new Date('2026-12-17T11:30:00Z'),
    );
    expect(parseRetryAfter('Wed, 16 Dec 2026 09:00:00 GMT', NOW)).toEqual(NOW);
  });

  it('anything else is no date', () => {
    for (const value of [null, '', '-5', '1.5', '10s', 'soon', 'Thu, 99 Foo 2026']) {
      expect(parseRetryAfter(value, NOW)).toBeNull();
    }
  });
});

describe('retriesUnderSameKey — the same request again, or a new intention', () => {
  it('no answer, a server failure, MESSAGE_DELIVERY_FAILED: the same request, the same key', () => {
    const delivery = readRefusal(
      answer(503, { code: 'MESSAGE_DELIVERY_FAILED', severity: 'error', detail: 'd' }),
      NOW,
    );

    expect(retriesUnderSameKey(delivery)).toBe(true);
    expect(retriesUnderSameKey({ kind: 'network' })).toBe(true);
    expect(retriesUnderSameKey(readRefusal(answer(502, '<html>'), NOW))).toBe(true);
    expect(retriesUnderSameKey(readRefusal(new TypeError('x'), NOW))).toBe(true);
  });

  it('a refusal to correct, an OAuth error: the corrected request is a new intention', () => {
    const field = readRefusal(answer(422, { code: 'IDENTIFIER_FORMAT', severity: 'error' }), NOW);
    const reused = readRefusal(answer(422, { code: 'IDEMPOTENCY_KEY_REUSED' }), NOW);
    const oauth = readRefusal(answer(401, { error: 'invalid_client' }), NOW);

    expect(retriesUnderSameKey(field)).toBe(false);
    expect(retriesUnderSameKey(reused)).toBe(false);
    expect(retriesUnderSameKey(oauth)).toBe(false);
  });
});
