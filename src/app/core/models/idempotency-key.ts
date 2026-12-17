/**
 * `Idempotency-Key` of a write the contract classes `KEY` (makola-identity §6):
 * 1 to 255 visible ASCII characters — here a UUID v4.
 *
 * One key per intention of the person — one gesture (« Send the code »,
 * « Accept ») — drawn once, when the gesture happens, and kept with the request:
 * every new attempt of that same request (network cut, `MESSAGE_DELIVERY_FAILED`,
 * a 429 waited out, a replay from the offline queue) sends it again unchanged,
 * so the server does the write once. Never one key per attempt. A new gesture,
 * or a request the person has corrected after a refusal, draws a new key.
 */
export type IdempotencyKey = string;

/** Fills `bytes` with cryptographic randomness — `crypto.getRandomValues`, or a test's. */
export type RandomBytes = (bytes: Uint8Array<ArrayBuffer>) => void;

const cryptoRandom: RandomBytes = (bytes) => {
  crypto.getRandomValues(bytes);
};

/**
 * A new key, for a new intention. `crypto.getRandomValues` rather than
 * `crypto.randomUUID`: the latter only exists in a secure context, which a
 * WebView does not always declare.
 */
export function newIdempotencyKey(random: RandomBytes = cryptoRandom): IdempotencyKey {
  const b = new Uint8Array(16);
  random(b);
  b[6] = (b[6] & 0x0f) | 0x40; // version 4
  b[8] = (b[8] & 0x3f) | 0x80; // RFC 4122 variant
  const hex = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
