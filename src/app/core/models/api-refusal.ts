import { HttpErrorResponse, HttpHeaders } from '@angular/common/http';

import { HeaderNames } from './header-names';

/** Degree of a business refusal (§7.6): `error` blocks, `warning` informs without blocking. */
export type RefusalSeverity = 'error' | 'warning';

/**
 * A business refusal: RFC 9457 `Problem` of the @makola services, or the OAuth
 * `invalid_grant` of `/oauth2/token` that carries the same members
 * (`GrantRejection`). Also a framework refusal (unreadable body, missing
 * parameter): same format, without `code` nor `severity`.
 */
export interface ProblemRefusal {
  readonly kind: 'problem';
  readonly status: number;
  /** Stable code, the one adapters test (`TOO_MANY_REQUESTS`…); `null` for a framework refusal. */
  readonly code: string | null;
  /** `error` when the server gives none. */
  readonly severity: RefusalSeverity;
  /** Field at fault, in the contract's name (`identifier`, `code`…), if any. */
  readonly field: string | null;
  /** Translated in the request's `Accept-Language`, says what to do: shown as is. */
  readonly detail: string | null;
  /** When to try again (`Retry-After`), if the server said. */
  readonly retryAt: Date | null;
}

/**
 * An OAuth error of `/oauth2/token` without business members (RFC 6749 §5.2:
 * `invalid_request`, `invalid_client`…). Its `error_description` is technical
 * English, never shown: it is not kept.
 */
export interface OAuthRefusal {
  readonly kind: 'oauth';
  readonly status: number;
  readonly error: string;
}

/**
 * `/oauth2/token`, `urn:makola:otp`: right code, no account for the identifier.
 * Not a failure — the next step of a sign-up: `registrationToken` goes to
 * `POST /v1/accounts` within `expiresIn` seconds.
 */
export interface RegistrationRequired {
  readonly kind: 'registration-required';
  readonly status: number;
  readonly registrationToken: string;
  readonly expiresIn: number;
}

/** No answer at all: no network, cut connection, address unreachable (status 0). */
export interface NetworkFailure {
  readonly kind: 'network';
}

/**
 * An answer, but not one of the contract's forms: an HTML page from a proxy, an
 * empty body, a damaged one — or a failure that is not an HTTP answer at all
 * (`status` `null`).
 */
export interface UnreadableAnswer {
  readonly kind: 'unreadable';
  readonly status: number | null;
  readonly retryAt: Date | null;
}

/** Every way a call to a @makola service can fail to give what was asked. */
export type ApiRefusal =
  ProblemRefusal | OAuthRefusal | RegistrationRequired | NetworkFailure | UnreadableAnswer;

/**
 * Reads what `HttpClient` threw into one of the forms above. `now` dates the
 * `Retry-After` given in seconds.
 */
export function readRefusal(failure: unknown, now: Date = new Date()): ApiRefusal {
  if (!(failure instanceof HttpErrorResponse)) {
    return { kind: 'unreadable', status: null, retryAt: null };
  }
  if (failure.status === 0) return { kind: 'network' };

  const status = failure.status;
  const retryAt = readRetryAfter(failure.headers, now);
  const body: unknown = failure.error;
  if (!isRecord(body)) return { kind: 'unreadable', status, retryAt };

  // `GrantRejection` carries both `code` and `error`: the business members win.
  if (typeof body['code'] === 'string' || isFrameworkProblem(body)) {
    return {
      kind: 'problem',
      status,
      code: text(body['code']),
      severity: body['severity'] === 'warning' ? 'warning' : 'error',
      field: text(body['field']),
      detail: text(body['detail']),
      retryAt,
    };
  }
  if (typeof body['error'] === 'string') {
    if (
      body['error'] === 'registration_required' &&
      typeof body['registration_token'] === 'string' &&
      typeof body['expires_in'] === 'number'
    ) {
      return {
        kind: 'registration-required',
        status,
        registrationToken: body['registration_token'],
        expiresIn: body['expires_in'],
      };
    }
    return { kind: 'oauth', status, error: body['error'] };
  }
  return { kind: 'unreadable', status, retryAt };
}

/** The `Retry-After` of an answer as a date, or `null` (absent or unreadable). */
export function readRetryAfter(headers: HttpHeaders, now: Date): Date | null {
  return parseRetryAfter(headers.get(HeaderNames.retryAfter), now);
}

/**
 * `Retry-After` (RFC 9110 §10.2.3): a number of seconds — what Identity sends —
 * or an HTTP date. A date already past means now. Anything else: `null`.
 */
export function parseRetryAfter(value: string | null, now: Date): Date | null {
  if (value === null) return null;
  const v = value.trim();
  if (/^\d+$/.test(v)) return new Date(now.getTime() + Number(v) * 1000);
  // An HTTP date always names its day and month: "-5" or "1.5" are not dates.
  if (!/[a-z]/i.test(v)) return null;
  const at = Date.parse(v);
  return Number.isNaN(at) ? null : new Date(Math.max(at, now.getTime()));
}

/**
 * Whether the same request may be sent again **under the same key**: no
 * answer, a server failure (`MESSAGE_DELIVERY_FAILED` is a 503: Identity draws
 * a new code on the replay), or a 429 once `retryAt` is past. Never by itself:
 * the screen offers it. Any other refusal asks the person to change something:
 * that corrected request is a new intention, with a new key.
 */
export function retriesUnderSameKey(refusal: ApiRefusal): boolean {
  switch (refusal.kind) {
    case 'network':
      return true;
    case 'problem':
    case 'unreadable':
      return refusal.status === null || refusal.status === 429 || refusal.status >= 500;
    case 'oauth':
    case 'registration-required':
      return false;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** RFC 9457 without business members: `status` and `title` are the only required ones. */
function isFrameworkProblem(body: Record<string, unknown>): boolean {
  return typeof body['status'] === 'number' && typeof body['title'] === 'string';
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}
