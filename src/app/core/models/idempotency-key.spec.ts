import { newIdempotencyKey } from './idempotency-key';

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
