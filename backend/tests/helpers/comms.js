// Shared test helpers for the WhatsApp / email / campaign tests: fake provider answers, a fetch stand-in, the two ways
// providers sign webhook calls, and a phone-number source. They used to be copied at the top of every test file.
import { createHmac, randomUUID } from 'node:crypto';
import request from 'supertest';
import { vi } from 'vitest';
import { bearer } from './factories.js';

/** `api('post', '/leads', token).send(...)`: a supertest call to the API with a bearer token. */
export const apiFor = (app) => (method, path, token) => request(app)[method](`/api/v1${path}`).set(bearer(token));

/* ------------------------------------------------------------------ fake provider answers */

/** What `fetch` resolves with: ok/status, a JSON body, and (for downloads) headers and bytes. */
export const jsonResponse = (status, body = {}, headers = {}) => ({
  ok: status < 400,
  status,
  json: async () => body,
  headers: { get: (key) => headers[key.toLowerCase()] ?? null },
  arrayBuffer: async () => Buffer.from(body.__bytes ?? ''),
});

/** A successful download of `text`. */
export const bytesResponse = (text) => ({
  ok: true,
  status: 200,
  headers: { get: () => String(text.length) },
  arrayBuffer: async () => Buffer.from(text),
  json: async () => ({}),
});

/**
 * Replaces global fetch. The given answers are served in order (an Error rejects, like a network failure); after them
 * every call answers 200 with an empty body. Returns the mock so a test can look at the calls.
 */
export function stubFetch(...responses) {
  const fn = vi.fn();
  for (const r of responses) {
    if (r instanceof Error) fn.mockRejectedValueOnce(r);
    else fn.mockResolvedValueOnce(r);
  }
  fn.mockResolvedValue(jsonResponse(200, {}));
  vi.stubGlobal('fetch', fn);
  return fn;
}

/* ------------------------------------------------------------------ signed webhook calls */

/** Meta signs the raw body with the app secret: `sha256=<hex hmac>`. */
export const whatsappSignature = (raw, secret) => `sha256=${createHmac('sha256', secret).update(raw).digest('hex')}`;

/** A WhatsApp webhook call, signed the way Meta signs it. */
export function postWhatsapp(app, path, secret, payload) {
  const raw = JSON.stringify(payload);
  return request(app).post(path).set('Content-Type', 'application/json').set('X-Hub-Signature-256', whatsappSignature(raw, secret)).send(raw);
}

/** A Resend (Svix) webhook call: HMAC-SHA256 of "<id>.<timestamp>.<body>", keyed with the part of the secret after "whsec_". */
export function postSvix(app, path, secret, payload, { id = `msg_${randomUUID()}`, timestamp = Math.floor(Date.now() / 1000), signature } = {}) {
  const raw = JSON.stringify(payload);
  const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
  const sig = signature ?? `v1,${createHmac('sha256', key).update(`${id}.${timestamp}.${raw}`).digest('base64')}`;
  return request(app).post(path).set('Content-Type', 'application/json').set('svix-id', id).set('svix-timestamp', String(timestamp)).set('svix-signature', sig).send(raw);
}

/** A Svix signing secret made from a readable phrase. */
export const svixSecret = (phrase) => `whsec_${Buffer.from(phrase).toString('base64')}`;

/* ------------------------------------------------------------------ data makers */

/**
 * Phone numbers that never repeat inside one test file. The start is random per file, so two files sharing a database
 * cannot collide either.
 */
export function phoneNumbers() {
  const prefix = 91 + Math.floor(Math.random() * 9);
  let n = Math.floor(Math.random() * 50_000_000) + 10_000_000;
  return () => `${prefix}${String((n += 1)).padStart(8, '0')}`;
}

let acceptedCount = 0;
/** A fetch stand-in for a provider that accepts every message and gives each its own id (`re_1`, `re_2`...). */
export function acceptingFetch() {
  const fn = vi.fn(async () => jsonResponse(200, { id: `re_${(acceptedCount += 1)}` }));
  vi.stubGlobal('fetch', fn);
  return fn;
}
