// Unsubscribe links. The link carries a signed token (company, lead, channel), so it cannot be guessed or changed, and it
// does not expire: a person must always be able to opt out, however old the email is.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { env } from '../../config/env.js';

const sign = (payload) => createHmac('sha256', `unsubscribe:${env.jwtRefreshSecret}`).update(payload).digest('base64url');

export function unsubscribeToken({ companyId, leadId, channel = 'email' }) {
  const payload = Buffer.from(JSON.stringify({ c: String(companyId), l: String(leadId), ch: channel })).toString('base64url');
  return `${payload}.${sign(payload)}`;
}

/** Returns { companyId, leadId, channel } for a genuine token, or null. */
export function readUnsubscribeToken(token) {
  const [payload, signature] = String(token ?? '').split('.');
  if (!payload || !signature) return null;
  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return data.c && data.l && data.ch ? { companyId: data.c, leadId: data.l, channel: data.ch } : null;
  } catch {
    return null;
  }
}

export const unsubscribeUrl = (target) => `${env.apiPublicUrl}/api/v1/public/unsubscribe/${unsubscribeToken(target)}`;
