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
  return newUuid(random);
}

/** A random UUID v4 (RFC 4122) — an idempotency key, an installation's id. */
export function newUuid(random: RandomBytes = cryptoRandom): string {
  const b = new Uint8Array(16);
  random(b);
  b[6] = (b[6] & 0x0f) | 0x40; // version 4
  b[8] = (b[8] & 0x3f) | 0x80; // RFC 4122 variant
  const hex = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * The key of one write among those a single gesture makes — « Enter the code »
 * opens a session and, for a sign-up, adds the teacher role (A-21): `key` is the
 * gesture's, `write` names the step. The same gesture tried again gives the same
 * key for each step, a new gesture new ones: still one key per intention, never
 * two writes under one key (Identity refuses another request under a key it
 * knows, `IDEMPOTENCY_KEY_REUSED`). Stays within the contract's form: visible
 * ASCII, 255 characters at most.
 */
export function stepKey(key: IdempotencyKey, write: string): IdempotencyKey {
  return `${key}.${write}`;
}

/**
 * A gesture's key, kept with what it was drawn for (`request`: whatever tells
 * one request from another — the contact, the code typed…) while that request
 * may be sent again unchanged (`retriesUnderSameKey`).
 */
export interface KeptKey {
  readonly request: string;
  readonly key: IdempotencyKey;
}

/**
 * The key for `request`: the one kept if it was drawn for the same request — an
 * attempt of it again — else a new one, for a new intention.
 */
export function keyFor(
  kept: KeptKey | null,
  request: string,
  draw: () => IdempotencyKey = newIdempotencyKey,
): KeptKey {
  return kept?.request === request ? kept : { request, key: draw() };
}
