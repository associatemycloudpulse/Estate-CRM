// Outgoing delivery per channel. Each sender resolves to the provider's message id, or throws a SendError whose
// message is safe to show to the user. `retryable` says whether trying again later could work: only failures that
// prove the provider did not take the message (could not connect, "slow down", temporarily unavailable) are retryable.
// `ambiguous` is the other kind of failure: the provider may well have accepted the message (a timeout, a connection that
// dropped, a server error) and we just never heard. Sending again blindly could reach the customer twice, so these are
// never retried straight away: WhatsApp gets a wait for its own confirmation first (see delivery.service.js), Resend is made
// safe with an idempotency key (the same key never sends twice), and SMTP has no such protection so it is left for a person.
import nodemailer from 'nodemailer';
import { env } from '../../../config/env.js';

export const GRAPH = 'https://graph.facebook.com/v21.0';
const TIMEOUT_MS = 10_000;
const AMBIGUOUS_STATUS = new Set([500, 502, 503, 504]); // a gateway or server error may come after the provider took the message
const NOT_CONNECTED = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN']); // the request never reached the provider

export class SendError extends Error {
  constructor(message, { retryable = false, ambiguous = false, code, status } = {}) {
    super(message);
    this.name = 'SendError';
    this.retryable = retryable;
    this.ambiguous = ambiguous;
    this.status = status;
    this.code = code ? String(code).slice(0, 60) : undefined;
  }
}

async function postJson(url, headers, body) {
  let response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    if (error.name === 'TimeoutError') throw new SendError('The provider did not answer in time, so it is not known whether the message was sent.', { code: 'TIMEOUT', ambiguous: true });
    const code = error.cause?.code ?? error.code;
    // Never connected: provably not sent. Any other network error may have happened after the provider took it.
    const neverReached = NOT_CONNECTED.has(code);
    throw new SendError(`Could not reach the provider (${error.message})`, { retryable: neverReached, ambiguous: !neverReached, code: code ?? 'NETWORK' });
  }
  let data = {};
  try {
    data = await response.json();
  } catch {
    // an empty or non-JSON body is treated as "no details"
  }
  if (!response.ok) {
    throw new SendError(data?.error?.message ?? data?.message ?? `The provider refused the message (${response.status})`, {
      retryable: response.status === 429, // "slow down": the provider refused it, so it is safe to try again
      ambiguous: AMBIGUOUS_STATUS.has(response.status),
      status: response.status,
      code: data?.error?.code ?? data?.name ?? response.status,
    });
  }
  return data;
}

/** Names of {{placeholders}} in order of first use: they become the numbered parameters of an approved WhatsApp template. */
export const placeholdersIn = (text) => [...new Set([...String(text).matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]))];

/** Which provider carries a channel for this connection: whatsapp, resend, smtp, or simulated. */
export function providerKey(channel, { mode, config }) {
  if (mode === 'simulated') return 'simulated';
  if (channel === 'whatsapp') return 'whatsapp';
  return config?.provider === 'smtp' ? 'smtp' : 'resend';
}

/** SMTP settings for a company: its own server when it entered one, otherwise the server the API is configured with. */
export function smtpSettings(config, secrets) {
  if (config.smtpHost) {
    return {
      host: config.smtpHost,
      port: Number(config.smtpPort) || 587,
      secure: config.smtpSecure === 'true',
      user: config.smtpUser || '',
      pass: secrets.smtpPass || '',
    };
  }
  return env.mail.host ? { host: env.mail.host, port: env.mail.port, secure: env.mail.secure, user: env.mail.user, pass: env.mail.pass } : null;
}

export function smtpTransport(settings) {
  return nodemailer.createTransport({
    host: settings.host,
    port: settings.port,
    secure: settings.secure,
    auth: settings.user ? { user: settings.user, pass: settings.pass } : undefined,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  });
}

const fromOf = (config) => (config.fromName ? `${config.fromName} <${config.fromEmail}>` : config.fromEmail);

async function sendSmtp({ config, secrets, to, subject, text, html, headers, attachments }) {
  const settings = smtpSettings(config, secrets);
  if (!settings) throw new SendError('No SMTP server is configured', { code: 'NO_SMTP' });
  try {
    const info = await smtpTransport(settings).sendMail({ from: fromOf(config), to, subject, text, html: html || undefined, headers: headers || undefined, attachments: attachments?.map((a) => ({ filename: a.name, content: a.content, contentType: a.mime })), replyTo: config.replyTo || undefined });
    if (!info?.messageId) throw new SendError('The server accepted the message but returned no message id', { code: 'NO_ID' });
    return info.messageId;
  } catch (error) {
    if (error instanceof SendError) throw error;
    const temporary = error.responseCode >= 400 && error.responseCode < 500; // the server refused it for now
    // A connection that dropped or timed out after we started sending may have got the message through. SMTP has no
    // idempotency key, so it is not retried automatically: a person decides.
    const dropped = ['ETIMEDOUT', 'ESOCKET', 'ECONNRESET', 'EPIPE'].includes(error.code);
    throw new SendError(String(error.response ?? error.message).slice(0, 200), { retryable: temporary || error.code === 'ECONNECTION', ambiguous: dropped, code: error.responseCode ?? error.code });
  }
}

/**
 * Uploads a file to WhatsApp and returns its media id. Nothing has been sent to the customer yet at this point, so every
 * failure here is safe to try again later.
 */
async function uploadWhatsappMedia({ config, secrets, attachment }) {
  const form = new FormData();
  form.append('messaging_product', 'whatsapp');
  form.append('type', attachment.mime);
  form.append('file', new Blob([attachment.content], { type: attachment.mime }), attachment.name);
  let response;
  try {
    response = await fetch(`${GRAPH}/${encodeURIComponent(config.phoneNumberId)}/media`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${secrets.accessToken}` },
      body: form,
      signal: AbortSignal.timeout(30_000),
    });
  } catch (error) {
    throw new SendError(`Could not upload the file to WhatsApp (${error.message})`, { retryable: true, code: error.name === 'TimeoutError' ? 'TIMEOUT' : 'NETWORK' });
  }
  let data = {};
  try {
    data = await response.json();
  } catch {
    // no details
  }
  if (!response.ok) {
    throw new SendError(data?.error?.message ?? `WhatsApp refused the file (${response.status})`, { retryable: response.status === 429 || response.status >= 500, status: response.status, code: data?.error?.code ?? response.status });
  }
  if (!data?.id) throw new SendError('WhatsApp accepted the file but returned no media id', { code: 'NO_ID', retryable: true });
  return data.id;
}

const SENDERS = {
  async whatsapp({ config, secrets, to, text, template, reference, attachments }) {
    // One file per WhatsApp message, with the text as its caption. Files go out as free text inside the 24-hour window.
    let media = null;
    if (attachments?.length && !template) {
      const file = attachments[0];
      const id = await uploadWhatsappMedia({ config, secrets, attachment: file });
      const type = /^image\//.test(file.mime) ? 'image' : 'document';
      media = { type, [type]: { id, caption: String(text ?? '').slice(0, 1024), ...(type === 'document' ? { filename: file.name } : {}) } };
    }
    const message = media
      ? media
      : template
      ? {
          type: 'template',
          template: {
            name: template.name,
            language: { code: template.language || 'en' },
            components: template.params?.length ? [{ type: 'body', parameters: template.params.map((value) => ({ type: 'text', text: value })) }] : [],
          },
        }
      : { type: 'text', text: { body: text } };
    const data = await postJson(
      `${GRAPH}/${encodeURIComponent(config.phoneNumberId)}/messages`,
      { Authorization: `Bearer ${secrets.accessToken}` },
      // biz_opaque_callback_data comes back in this message's status webhooks: it is how a message whose answer we never
      // received is recognised later, instead of being sent a second time.
      { messaging_product: 'whatsapp', to: to.replace(/^\+/, ''), ...(reference ? { biz_opaque_callback_data: String(reference) } : {}), ...message },
    );
    const id = data?.messages?.[0]?.id;
    if (!id) throw new SendError('The provider accepted the request but returned no message id', { code: 'NO_ID' });
    return id;
  },

  async email(args) {
    if (args.config.provider === 'smtp') return sendSmtp(args);
    const { config, secrets, to, subject, text, html, headers: mailHeaders, attachments, reference } = args;
    const body = { from: fromOf(config), to: [to], subject, text };
    if (html) body.html = html;
    if (mailHeaders) body.headers = mailHeaders;
    if (attachments?.length) body.attachments = attachments.map((a) => ({ filename: a.name, content: a.content.toString('base64') }));
    if (config.replyTo) body.reply_to = config.replyTo;
    // The same Idempotency-Key never sends twice: Resend answers a repeat with the first result. That makes it safe to
    // retry even when we do not know whether the first try got through.
    const headers = { Authorization: `Bearer ${secrets.apiKey}`, ...(reference ? { 'Idempotency-Key': String(reference) } : {}) };
    let data;
    try {
      data = await postJson('https://api.resend.com/emails', headers, body);
    } catch (error) {
      if (reference && error instanceof SendError && (error.ambiguous || error.status === 409)) {
        throw new SendError(error.message, { retryable: true, code: error.code, status: error.status });
      }
      throw error;
    }
    if (!data?.id) throw new SendError('The provider accepted the request but returned no message id', { code: 'NO_ID' });
    return data.id;
  },
};

/**
 * Sends one message through the connected provider. Returns the provider message id.
 * In simulated mode nothing is sent and it returns null: there is no provider id because there is no provider message.
 */
export async function deliver(channel, { mode, ...args }) {
  if (mode === 'simulated') return null;
  return SENDERS[channel](args);
}
