// Integration settings: what is configured per provider, saving credentials (encrypted), and testing the connection.
// Secrets never leave this module: the API only says whether each one is set, and where it comes from.
// A credential supplied by the environment (env.providers) wins over a saved one and cannot be edited on the screen.
import { randomBytes } from 'node:crypto';
import { env } from '../../config/env.js';
import { AppError } from '../../utils/AppError.js';
import { normalizePhone } from '../../utils/phone.js';
import { decryptJson, encryptJson } from '../../utils/secrets.js';
import { writeAudit } from '../audit-logs/audit.service.js';
import { logDelivery } from '../communications/delivery-log.model.js';
import { dailyLimitOf } from '../communications/usage.service.js';
import { deliver, providerKey } from '../communications/providers/senders.js';
import { Integration, PROVIDERS } from './integration.model.js';
import { CATALOG, configProblems, requiredKeys } from './providers/catalog.js';
import { testConnection } from './providers/connection-test.js';
import { webhookStats } from './integration-logs.service.js';

const token = () => randomBytes(18).toString('hex');
const invalid = (path, message) =>
  new AppError('Validation failed', { status: 422, code: 'VALIDATION_ERROR', details: [{ in: 'body', path, message }] });

/** Rows are created on first use so every provider always has its webhook key and verify token ready to show. */
async function ensure(companyId, provider) {
  await Integration.updateOne(
    { companyId, provider },
    { $setOnInsert: { companyId, provider, status: 'disconnected', config: {}, webhookKey: token(), verifyToken: token() } },
    { upsert: true },
  );
  return Integration.findOne({ companyId, provider });
}

const modeOf = (i) => i.config?.mode ?? CATALOG[i.provider].modes[0];
const envValue = (provider, key) => {
  const name = CATALOG[provider].env[key];
  return name ? env.providers[name] || undefined : undefined;
};
const isManagedByEnv = (provider, key) => Boolean(envValue(provider, key));

/** Saved credentials with the environment's values laid over them. */
function secretsOf(i) {
  const secrets = { ...(decryptJson(i.credentialsEnc) ?? {}) };
  for (const key of Object.keys(CATALOG[i.provider].secrets)) {
    const fromEnv = envValue(i.provider, key);
    if (fromEnv) secrets[key] = fromEnv;
  }
  return secrets;
}

/** Which required settings are still empty for live use (simulated mode needs none). */
function missingFor(i) {
  if (modeOf(i) === 'simulated') return [];
  const secrets = secretsOf(i);
  const entry = CATALOG[i.provider];
  return requiredKeys(i.provider, i.config ?? {}, { hasServerSmtp: Boolean(env.mail.host) }).filter((key) => !(key in entry.secrets ? secrets[key] : i.config?.[key]));
}

function senderOf(i) {
  const c = i.config ?? {};
  const info = i.info ?? {};
  if (i.provider === 'whatsapp') {
    return { displayPhoneNumber: info.displayPhoneNumber ?? null, verifiedName: info.verifiedName ?? null, qualityRating: info.qualityRating ?? null };
  }
  if (i.provider === 'email') {
    return { method: c.provider === 'smtp' ? 'smtp' : 'resend', fromEmail: c.fromEmail ?? null, fromName: c.fromName ?? null, replyTo: c.replyTo ?? null, domains: info.domains ?? null };
  }
  return null;
}

export function serializeIntegration(i, webhook = null) {
  const entry = CATALOG[i.provider];
  const secrets = secretsOf(i);
  const stored = decryptJson(i.credentialsEnc) ?? {};
  // Email gets delivery reports (bounces, complaints) only through Resend; an SMTP server reports nothing back to us.
  const receivesWebhooks = i.provider !== 'email' || i.config?.provider !== 'smtp';
  const sends = i.provider === 'whatsapp' || i.provider === 'email';
  return {
    provider: i.provider,
    label: entry.label,
    modes: entry.modes,
    mode: modeOf(i),
    status: i.status,
    config: Object.fromEntries(Object.keys(entry.config).map((k) => [k, i.config?.[k] ?? entry.fields[k]?.defaults ?? ''])),
    configLabels: entry.config,
    credentials: Object.fromEntries(
      Object.entries(entry.secrets).map(([k, label]) => [
        k,
        { label, set: Boolean(secrets[k]), source: isManagedByEnv(i.provider, k) ? 'environment' : stored[k] ? 'stored' : null },
      ]),
    ),
    // Presentation rules for the form: fixed options, defaults and "only show when" conditions.
    fields: Object.fromEntries(Object.entries(entry.fields).map(([k, rule]) => [k, { options: rule.options, showWhen: rule.showWhen, help: rule.help }])),
    missing: missingFor(i),
    // What Live mode needs filled in, so the form can keep Save off until it is (email differs by sending method).
    liveRequired: {
      default: requiredKeys(i.provider, { ...(i.config ?? {}), provider: 'resend' }, { hasServerSmtp: Boolean(env.mail.host) }),
      smtp: requiredKeys(i.provider, { ...(i.config ?? {}), provider: 'smtp' }, { hasServerSmtp: Boolean(env.mail.host) }),
    },
    sender: senderOf(i),
    dailyLimit: sends ? dailyLimitOf(i.config) : null,
    webhook: receivesWebhooks ? (webhook ?? { lastEventAt: null, processed24h: 0, failed24h: 0, rejected24h: 0 }) : null,
    webhookPath: receivesWebhooks ? `/api/v1/webhooks/${i.provider}/${i.webhookKey}` : null,
    verifyToken: i.provider === 'whatsapp' || i.provider === 'meta_leads' ? i.verifyToken : null,
    connectedAt: i.connectedAt ?? null,
    lastTestedAt: i.lastTestedAt ?? null,
    lastError: i.lastError ?? null,
    updatedAt: i.updatedAt,
  };
}

export async function listIntegrations({ req }) {
  const rows = await Promise.all(PROVIDERS.map((p) => ensure(req.companyId, p)));
  const stats = await webhookStats(req.companyId);
  return rows.map((row) => serializeIntegration(row, stats[row.provider]));
}

export async function updateIntegration({ req, provider, body }) {
  const entry = CATALOG[provider];
  const row = await ensure(req.companyId, provider);

  const config = { ...(row.config ?? {}) };
  const changed = [];
  if (body.mode !== undefined) {
    if (!entry.modes.includes(body.mode)) throw invalid('mode', `Mode must be one of: ${entry.modes.join(', ')}`);
    if (config.mode !== body.mode) changed.push('mode');
    config.mode = body.mode;
  }
  for (const [key, value] of Object.entries(body.config ?? {})) {
    if (!(key in entry.config)) throw invalid(`config.${key}`, 'Unknown setting for this provider');
    if ((config[key] ?? '') !== value) changed.push(key);
    config[key] = value;
  }
  const problem = configProblems(provider, config)[0];
  if (problem) throw invalid(`config.${problem[0]}`, problem[1]);

  const secrets = decryptJson(row.credentialsEnc) ?? {};
  for (const [key, value] of Object.entries(body.credentials ?? {})) {
    if (!(key in entry.secrets)) throw invalid(`credentials.${key}`, 'Unknown credential for this provider');
    if (value === '') continue; // blank means "keep what is saved", so a form can be saved without re-typing secrets
    if (isManagedByEnv(provider, key)) throw invalid(`credentials.${key}`, 'This credential is managed by the server environment and cannot be changed here');
    if (value === null) delete secrets[key];
    else secrets[key] = value;
    changed.push(key);
  }

  // Live mode cannot be saved with required settings or credentials empty (simulated mode needs none).
  if (modeOf({ provider, config }) === 'live') {
    const filled = (key) => (key in entry.secrets ? Boolean(secrets[key]) || isManagedByEnv(provider, key) : Boolean(String(config[key] ?? '').trim()));
    const empty = requiredKeys(provider, config, { hasServerSmtp: Boolean(env.mail.host) }).filter((key) => !filled(key));
    if (empty.length) {
      const label = (key) => entry.secrets[key] ?? entry.config[key] ?? key;
      throw new AppError('Fill in the required fields before saving', {
        status: 422,
        code: 'VALIDATION_ERROR',
        details: empty.map((key) => ({ in: 'body', path: key in entry.secrets ? `credentials.${key}` : `config.${key}`, message: `${label(key)} is required` })),
      });
    }
  }

  row.config = config;
  row.markModified('config');
  row.credentialsEnc = Object.keys(secrets).length ? encryptJson(secrets) : undefined;
  // Any change must be proven again: a stale "connected" next to new credentials would be misleading.
  if (changed.length) {
    row.status = 'disconnected';
    row.connectedAt = undefined;
    row.lastError = undefined;
    row.info = undefined;
  }
  row.updatedBy = req.user._id;
  await row.save();
  await writeAudit({
    req,
    action: 'integration.update',
    entityType: 'Integration',
    entityId: row._id,
    summary: `Updated ${entry.label} settings`,
    meta: { provider, changed }, // names only, never values
  });
  return serializeIntegration(row, (await webhookStats(req.companyId))[provider]);
}

export async function testIntegration({ req, provider }) {
  const row = await ensure(req.companyId, provider);
  const missing = missingFor(row);
  let error = missing.length ? `Missing: ${missing.join(', ')}` : null;
  let info;
  if (!error) {
    try {
      info = await testConnection(provider, { config: row.config ?? {}, secrets: secretsOf(row), mode: modeOf(row) });
    } catch (e) {
      error = e.message;
    }
  }
  row.lastTestedAt = new Date();
  row.status = error ? 'error' : 'connected';
  row.lastError = error ? error.slice(0, 300) : undefined;
  row.connectedAt = error ? undefined : (row.connectedAt ?? new Date());
  row.info = error ? undefined : info;
  await row.save();
  await writeAudit({
    req,
    action: 'integration.test',
    entityType: 'Integration',
    entityId: row._id,
    summary: `Tested ${CATALOG[provider].label}: ${error ? 'failed' : 'connected'}`,
    meta: { provider, ok: !error },
  });
  return serializeIntegration(row, (await webhookStats(req.companyId))[provider]);
}

/** Forgets the credentials and stops the integration; non-secret settings stay so reconnecting is quick. */
export async function disconnectIntegration({ req, provider }) {
  const row = await ensure(req.companyId, provider);
  row.credentialsEnc = undefined;
  row.status = 'disconnected';
  row.connectedAt = undefined;
  row.lastError = undefined;
  row.info = undefined;
  await row.save();
  await writeAudit({
    req,
    action: 'integration.disconnect',
    entityType: 'Integration',
    entityId: row._id,
    summary: `Disconnected ${CATALOG[provider].label}`,
    meta: { provider },
  });
  return serializeIntegration(row, (await webhookStats(req.companyId))[provider]);
}

const TEST_TEMPLATE = { name: 'hello_world', language: 'en_US', params: [] }; // the sample template every WhatsApp business account has

/**
 * Sends one real message to an address the admin types, to prove the provider accepts messages. It is not tied to a lead.
 * "sent" only means the provider accepted it; delivery is confirmed later by the provider's own report (WhatsApp webhook).
 * In simulated mode nothing is sent and the answer says so.
 */
export async function sendTestMessage({ req, provider, body }) {
  if (provider !== 'whatsapp' && provider !== 'email') throw invalid('provider', 'Only WhatsApp and email can send a test message');
  const connection = await getConnected(req.companyId, provider);
  if (!connection) throw new AppError('Test the connection first: it has to show Connected before a message can be sent.', { status: 409, code: 'NOT_CONNECTED' });

  let to = String(body.to ?? '').trim();
  if (provider === 'whatsapp') {
    to = normalizePhone(to);
    if (!to) throw invalid('to', 'Enter a valid phone number with country code, e.g. +919876543210');
  } else if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(to)) {
    throw invalid('to', 'Enter a valid email address');
  }

  const used = providerKey(provider, connection);
  const common = { companyId: req.companyId, channel: provider, provider: used, source: 'test' };
  if (connection.mode === 'simulated') {
    await logDelivery({ ...common, event: 'simulated', attempt: 1 });
    return { status: 'simulated', delivered: false, message: 'Simulated mode is on, so nothing was sent. Switch to Live to send a real message.' };
  }
  let providerMessageId;
  try {
    providerMessageId = await deliver(provider, {
      mode: connection.mode,
      config: connection.config,
      secrets: connection.secrets,
      to,
      subject: 'Estate CRM test email',
      text: 'This is a test message from Estate CRM. Your email connection is working.',
      template: provider === 'whatsapp' ? TEST_TEMPLATE : null,
    });
  } catch (error) {
    await logDelivery({ ...common, event: 'failed', attempt: 1, error: error.message, errorCode: error.code });
    await writeAudit({ req, action: 'integration.send_test', entityType: 'Integration', entityId: connection.integration._id, summary: `Test ${provider} message failed`, meta: { provider, ok: false } });
    throw new AppError(`The test message was not sent: ${error.message}`, { status: 502, code: 'SEND_FAILED' });
  }
  await logDelivery({ ...common, event: 'sent', attempt: 1, providerMessageId });
  await writeAudit({ req, action: 'integration.send_test', entityType: 'Integration', entityId: connection.integration._id, summary: `Sent a test ${provider} message`, meta: { provider, ok: true } });
  return {
    status: 'sent',
    delivered: false,
    providerMessageId,
    message: 'The provider accepted the message. It is only delivered once the provider reports it.',
  };
}

/** For other modules: the connected integration with decrypted secrets, or null when it is not connected. */
export async function getConnected(companyId, provider) {
  const row = await Integration.findOne({ companyId, provider, status: 'connected' });
  if (!row) return null;
  return { integration: row, config: row.config ?? {}, secrets: secretsOf(row), mode: modeOf(row) };
}

/** For webhooks: finds the row by the key in the URL (any status, so the handshake works before the first test). */
export async function findByWebhookKey(provider, webhookKey) {
  const row = await Integration.findOne({ provider, webhookKey });
  if (!row) return null;
  return { integration: row, config: row.config ?? {}, secrets: secretsOf(row), mode: modeOf(row) };
}
