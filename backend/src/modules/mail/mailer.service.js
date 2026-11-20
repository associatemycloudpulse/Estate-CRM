// Outgoing email. SMTP via nodemailer when SMTP_HOST is set; otherwise nothing leaves the machine:
// in development the message is printed to the API console (so reset/verification links can be copied),
// in production only a warning is logged (the body holds a secret link and must not reach the logs).
// Under tests every message is kept in `outbox` instead.
import nodemailer from 'nodemailer';
import { env } from '../../config/env.js';

/** Messages "sent" while NODE_ENV is test. Tests read and clear it. */
export const outbox = [];

let transport = null;
let testTransport = null;

export const isMailConfigured = () => Boolean(env.mail.host);

/** Tests only: replace the SMTP transport (for example with one that fails). Pass null to restore. */
export function setTestTransport(next) {
  testTransport = next;
}

/** Drops the cached SMTP connection settings (tests change them). */
export function resetSmtpTransport() {
  transport = null;
}

function smtp() {
  if (!transport) {
    transport = nodemailer.createTransport({
      host: env.mail.host,
      port: env.mail.port,
      secure: env.mail.secure,
      auth: env.mail.user ? { user: env.mail.user, pass: env.mail.pass } : undefined,
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000,
    });
  }
  return transport;
}

/** Sends through the configured SMTP server, whatever NODE_ENV is. Used by sendMail; tests call it directly against a fake server. */
export async function sendViaSmtp(message) {
  await smtp().sendMail(message);
}

/**
 * Sends one email. Resolves with `{ delivery }`: 'sent', 'not_configured' (nothing was sent) or 'test'.
 * Rejects when SMTP refuses or is unreachable, so callers decide whether that matters.
 */
export async function sendMail({ to, subject, text, html }) {
  const message = { from: env.mail.from, to, subject, text, html };

  if (testTransport) {
    await testTransport.sendMail(message);
    return { delivery: 'sent' };
  }
  if (env.nodeEnv === 'test') {
    outbox.push(message);
    return { delivery: 'test' };
  }
  if (!isMailConfigured()) {
    if (env.nodeEnv === 'development') console.info(`[mail] SMTP is not configured. Email to ${to}: ${subject}\n${text}`);
    else console.warn(`[mail] SMTP is not configured: an email to ${to} ("${subject}") was not sent`);
    return { delivery: 'not_configured' };
  }
  await sendViaSmtp(message);
  return { delivery: 'sent' };
}
