import { keyFor, newIdempotencyKey, stepKey } from './idempotency-key';

describe('newIdempotencyKey — one key per intention', () => {
  it('draws a UUID v4, within the contract (1 to 255 visible ASCII characters)', () => {
    const key = newIdempotencyKey();

    expect(key).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(key).toMatch(/^[\x21-\x7E]{1,255}$/);
  });

  it('a new intention never gets the key of another', () => {
    const keys = new Set(Array.from({ length: 200 }, () => newIdempotencyKey()));
    expect(keys.size).toBe(200);
  });

  it('sets the version and variant bits over the random bytes', () => {
    const key = newIdempotencyKey((bytes) => {
      bytes.fill(0xff);
    });
    expect(key).toBe('ffffffff-ffff-4fff-bfff-ffffffffffff');
  });
});

describe('keyFor and stepKey — one key per gesture, kept while it is tried again', () => {
  it('the same request again gets the key kept for it; another request a new one', () => {
    const first = keyFor(null, 'sign-in|+242066123456');

    expect(keyFor(first, 'sign-in|+242066123456')).toBe(first);
    expect(keyFor(first, 'sign-in|+242055123456').key).not.toBe(first.key);
  });

  it('a gesture’s writes each get their own key, the same at every attempt', () => {
    const key = newIdempotencyKey();

    expect(stepKey(key, 'teacher-role')).toBe(stepKey(key, 'teacher-role'));
    expect(stepKey(key, 'teacher-role')).not.toBe(key);
    expect(stepKey(key, 'teacher-role')).toMatch(/^[\x21-\x7E]{1,255}$/);
  });
});
