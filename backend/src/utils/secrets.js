// Encrypts integration credentials before they are stored, and compares values in constant time.
// Format: v1.<iv>.<ciphertext>.<authTag> (AES-256-GCM, base64url parts). Key = SHA-256(INTEGRATION_SECRET).
import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { env } from '../config/env.js';

const VERSION = 'v1';
const ALGO = 'aes-256-gcm';
const IV_BYTES = 12;

const key = () => createHash('sha256').update(env.integrationSecret).digest();

/** Encrypts a JSON-serialisable value. Returns opaque ciphertext; never call this for values that must stay readable. */
export function encryptJson(value) {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGO, key(), iv);
  const plaintext = Buffer.from(JSON.stringify(value), 'utf8');
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv.toString('base64url'), ciphertext.toString('base64url'), tag.toString('base64url')].join('.');
}

/**
 * Decrypts a value from encryptJson. Returns the object, or null when the input is empty, the wrong format,
 * or has been tampered with — callers treat "unreadable" the same as "not set".
 */
export function decryptJson(stored) {
  if (typeof stored !== 'string' || !stored) return null;
  const [version, ivPart, dataPart, tagPart, extra] = stored.split('.');
  if (extra !== undefined || version !== VERSION || !ivPart || !dataPart || !tagPart) return null;
  try {
    const iv = Buffer.from(ivPart, 'base64url');
    const ciphertext = Buffer.from(dataPart, 'base64url');
    const tag = Buffer.from(tagPart, 'base64url');
    if (iv.length !== IV_BYTES || !ciphertext.length || tag.length !== 16) return null;
    const decipher = createDecipheriv(ALGO, key(), iv);
    decipher.setAuthTag(tag);
    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    return JSON.parse(plaintext);
  } catch {
    return null;
  }
}

/** Constant-time string compare. Different lengths or non-strings are unequal (never throws). */
export function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}
