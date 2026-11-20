// The emails the API sends. Each returns { subject, text, html }; the plain-text part is the one that is logged in development.
import { env } from '../../config/env.js';

const esc = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const link = (path, token) => `${env.appUrl}${path}?token=${encodeURIComponent(token)}`;

function layout({ heading, paragraphs, button, footer }) {
  const body = paragraphs.map((p) => `<p style="margin:0 0 14px;line-height:1.5">${esc(p)}</p>`).join('');
  const cta = button
    ? `<p style="margin:22px 0"><a href="${esc(button.url)}" style="background:#0f766e;color:#fff;text-decoration:none;padding:11px 20px;border-radius:6px;display:inline-block;font-weight:600">${esc(button.label)}</a></p>
       <p style="margin:0 0 14px;font-size:13px;color:#555">Button not working? Paste this link into your browser:<br>${esc(button.url)}</p>`
    : '';
  return `<div style="font-family:Arial,Helvetica,sans-serif;max-width:520px;margin:auto;color:#1a1a1a">
    <h2 style="margin:0 0 16px">${esc(heading)}</h2>${body}${cta}
    <p style="margin:24px 0 0;font-size:12px;color:#777">${esc(footer)}</p></div>`;
}

export function resetPasswordMail({ name, token, minutes }) {
  const url = link('/reset-password', token);
  const intro = `Hi ${name}, we received a request to reset your Estate CRM password.`;
  const expiry = `This link works once and expires in ${minutes} minutes.`;
  const ignore = 'If you did not ask for this, you can ignore this email: your password stays the same.';
  return {
    subject: 'Reset your Estate CRM password',
    text: `${intro}\n\nChoose a new password: ${url}\n\n${expiry}\n${ignore}\n`,
    html: layout({ heading: 'Reset your password', paragraphs: [intro, expiry], button: { label: 'Choose a new password', url }, footer: ignore }),
  };
}

export function passwordChangedMail({ name }) {
  const line = `Hi ${name}, the password for your Estate CRM account was just changed and you were signed out on every device.`;
  const warn = 'If this was not you, ask an administrator to reset your password and review your sign-in history.';
  return {
    subject: 'Your Estate CRM password was changed',
    text: `${line}\n\n${warn}\n`,
    html: layout({ heading: 'Password changed', paragraphs: [line, warn], footer: 'This is an automatic security message.' }),
  };
}

export function verifyEmailMail({ name, token, hours }) {
  const url = link('/verify-email', token);
  const intro = `Hi ${name}, please confirm that this is your email address for Estate CRM.`;
  const expiry = `The link expires in ${hours} hours.`;
  const ignore = 'If you were not expecting this, you can ignore it.';
  return {
    subject: 'Confirm your email for Estate CRM',
    text: `${intro}\n\nConfirm your email: ${url}\n\n${expiry}\n${ignore}\n`,
    html: layout({ heading: 'Confirm your email', paragraphs: [intro, expiry], button: { label: 'Confirm email', url }, footer: ignore }),
  };
}

/** Email copy of a task reminder. `kind` is 'reminder' (due soon), 'overdue' or 'escalation' (sent to a manager). */
export function followUpReminderMail({ name, title, subject: about, dueAt, kind, followUpId, ownerName }) {
  const when = new Date(dueAt).toISOString().slice(0, 16).replace('T', ' ');
  const url = `${env.appUrl}/follow-ups/${followUpId}`;
  const heading = kind === 'overdue' ? 'Follow-up overdue' : kind === 'escalation' ? 'Overdue follow-ups need attention' : 'Follow-up reminder';
  const intro =
    kind === 'escalation'
      ? `Hi ${name}, ${ownerName} has follow-ups that are overdue. This one: "${title}"${about ? ` (${about})` : ''}, due ${when} UTC.`
      : kind === 'overdue'
        ? `Hi ${name}, "${title}"${about ? ` (${about})` : ''} was due ${when} UTC and is still open.`
        : `Hi ${name}, "${title}"${about ? ` (${about})` : ''} is due ${when} UTC.`;
  return {
    subject: `${heading}: ${title}`,
    text: `${intro}\n\nOpen the task: ${url}\n`,
    html: layout({ heading, paragraphs: [intro], button: { label: 'Open the task', url }, footer: 'You get this because the task is assigned to you or your team.' }),
  };
}
