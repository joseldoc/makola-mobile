import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';

import { readRefusal, retriesUnderSameKey } from '@core/models/api-refusal';
import { IdempotencyKey, newIdempotencyKey } from '@core/models/idempotency-key';
import { provideApiEndpoints } from '@core/services/api-endpoints';

import { idempotencyKeyInterceptor, idempotent } from './idempotency-key.interceptor';

const CODES = 'https://identity.test/v1/auth/codes';

describe('idempotencyKeyInterceptor — one key per intention, the same at every attempt', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([idempotencyKeyInterceptor])),
        provideHttpClientTesting(),
        provideApiEndpoints({ identity: 'https://identity.test' }),
      ],
    });
  });
  afterEach(() => TestBed.inject(HttpTestingController).verify());

  const http = () => TestBed.inject(HttpClient);
  const backend = () => TestBed.inject(HttpTestingController);

  /** What a future adapter does: the key it is given, on the request. */
  const requestCode = (key: IdempotencyKey) =>
    firstValueFrom(
      http().post(CODES, { identifier: '+242060000000' }, { context: idempotent(key) }),
    );

  it('sends the key of the intention, unchanged', () => {
    const key = newIdempotencyKey();
    requestCode(key).catch(() => undefined);

    expect(backend().expectOne(CODES).request.headers.get('Idempotency-Key')).toBe(key);
  });

  it('MESSAGE_DELIVERY_FAILED, then a new attempt of the same gesture: the same key', async () => {
    const key = newIdempotencyKey(); // drawn once, at the gesture

    const first = requestCode(key);
    const firstRequest = backend().expectOne(CODES);
    firstRequest.flush(
      {
        status: 503,
        title: 'Service Unavailable',
        code: 'MESSAGE_DELIVERY_FAILED',
        severity: 'error',
      },
      { status: 503, statusText: 'Service Unavailable' },
    );
    const refusal = readRefusal(await first.catch((e: unknown) => e));
    expect(refusal).toMatchObject({ kind: 'problem', code: 'MESSAGE_DELIVERY_FAILED' });
    expect(retriesUnderSameKey(refusal)).toBe(true);

    const again = requestCode(key);
    const secondRequest = backend().expectOne(CODES);
    secondRequest.flush({ challengeId: 'c1' }, { status: 202, statusText: 'Accepted' });
    await again;

    expect(secondRequest.request.headers.get('Idempotency-Key')).toBe(
      firstRequest.request.headers.get('Idempotency-Key'),
    );
  });

  it('a network cut, then the same request again: the same key', async () => {
    const key = newIdempotencyKey();

    const first = requestCode(key);
    backend().expectOne(CODES).error(new ProgressEvent('error'));
    expect(readRefusal(await first.catch((e: unknown) => e))).toEqual({ kind: 'network' });

    requestCode(key).catch(() => undefined);
    expect(backend().expectOne(CODES).request.headers.get('Idempotency-Key')).toBe(key);
  });

  it('a new gesture draws a new key', () => {
    requestCode(newIdempotencyKey()).catch(() => undefined);
    requestCode(newIdempotencyKey()).catch(() => undefined);

    const [a, b] = backend().match(CODES);
    expect(a.request.headers.get('Idempotency-Key')).not.toBe(
      b.request.headers.get('Idempotency-Key'),
    );
  });

  it('no key on a request without intention, and none sent to another address', () => {
    http().get('https://identity.test/v1/me').subscribe();
    http()
      .post('https://elsewhere.example/x', {}, { context: idempotent(newIdempotencyKey()) })
      .subscribe();

    expect(
      backend().expectOne('https://identity.test/v1/me').request.headers.has('Idempotency-Key'),
    ).toBe(false);
    expect(
      backend().expectOne('https://elsewhere.example/x').request.headers.has('Idempotency-Key'),
    ).toBe(false);
  });
});
