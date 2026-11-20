// Turns a campaign plus one lead into the exact message that lead receives: text, subject, HTML, headers and the
// unsubscribe link. Used by the runner, by retries and by the preview/test send, so all three always agree.
import { placeholdersIn } from '../communications/providers/senders.js';
import { leadVars, renderText } from '../communications/templates.service.js';
import { CONTEXT_PLACEHOLDERS, contextVars } from '../communications/template-context.service.js';
import { escapeHtml, htmlToText, renderHtml, sanitizeEmailHtml } from './email-html.js';
import { unsubscribeUrl } from './unsubscribe.js';

/** Every {{placeholder}} the campaign's message uses. For WhatsApp that is the approved template's body. */
export function placeholdersOfCampaign(campaign, template) {
  const parts = campaign.channel === 'whatsapp' ? [template?.body ?? ''] : [campaign.subject ?? '', campaign.bodyText ?? '', campaign.bodyHtml ?? ''];
  return [...new Set(parts.flatMap((p) => placeholdersIn(p)))];
}

/** Values for one lead. Visit/booking/payment values are looked up only when the message uses them. */
export async function varsForLead({ companyId, lead, agentName, companyName, needed }) {
  const base = leadVars({ lead, agentName, companyName });
  const context = await contextVars({ companyId, lead, needed: needed.filter((k) => CONTEXT_PLACEHOLDERS.includes(k)) });
  return { vars: { ...base, ...context.vars }, missing: context.missing };
}

const footerText = (url) => `\n\n--\nYou are receiving this because you are in our contact list. Unsubscribe: ${url}`;
const footerHtml = (url) =>
  `<p style="margin:24px 0 0;font-size:12px;line-height:1.5;color:#6b7280;text-align:center">You are receiving this because you are in our contact list. <a href="${escapeHtml(url)}" style="color:#6b7280">Unsubscribe</a></p>`;

/** Paragraphs from plain text, for a campaign written without the HTML editor. */
const textToHtml = (text) =>
  `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#111827">${escapeHtml(text)
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 14px">${p.replace(/\n/g, '<br>')}</p>`)
    .join('')}</div>`;

/** The email for one lead. `link` is that lead's unsubscribe address. */
export function renderEmail({ campaign, vars, link }) {
  const subject = renderText(campaign.subject, vars);
  const hasHtml = Boolean(campaign.bodyHtml?.trim());
  const bodyHtml = hasHtml ? renderHtml(sanitizeEmailHtml(campaign.bodyHtml), vars) : textToHtml(renderText(campaign.bodyText, vars));
  const text = (hasHtml && !campaign.bodyText?.trim() ? htmlToText(bodyHtml) : renderText(campaign.bodyText, vars)) + footerText(link);
  return {
    subject,
    text,
    html: `${bodyHtml}${footerHtml(link)}`,
    // One-click unsubscribe (RFC 8058): mail apps show their own Unsubscribe button and call this address.
    headers: { 'List-Unsubscribe': `<${link}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
  };
}

export function renderWhatsapp({ template, vars }) {
  return { text: renderText(template.body, vars), params: placeholdersIn(template.body).map((p) => vars[p] ?? '') };
}

/** Example values for the preview and the test send. */
export const SAMPLE_VARS = {
  name: 'Riya Sharma',
  firstName: 'Riya',
  leadCode: 'LD-000123',
  agent: 'Your agent',
  company: 'Your company',
  project: 'Green Valley Residency',
  property: 'Green Valley A-101',
  siteVisitDate: '22 Nov 2026, 11:00 am',
  bookingId: 'BK-000045',
  paymentDueDate: '5 Dec 2026',
};

export const linkFor = (companyId, leadId) => unsubscribeUrl({ companyId, leadId, channel: 'email' });
