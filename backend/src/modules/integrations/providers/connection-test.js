// Connection tests: a harmless read-only call to each provider that proves the saved credentials work.
// Network calls use the global fetch with a timeout; tests replace fetch, so nothing here needs real accounts.
// A successful test also returns what the provider says about the account (`info`), shown as the sender details.
import { smtpSettings, smtpTransport } from '../../communications/providers/senders.js';

const GRAPH = 'https://graph.facebook.com/v21.0';
const TIMEOUT_MS = 8000;

async function call(url, options = {}) {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (response.ok) {
    try {
      return (await response.json()) ?? {};
    } catch {
      return {}; // a reply without a body still proves the credentials work
    }
  }
  let detail = '';
  try {
    const body = await response.json();
    detail = body?.error?.message ?? body?.message ?? '';
  } catch {
    // the provider sent a non-JSON error body; the status code is enough
  }
  throw new Error(`${response.status}${detail ? `: ${detail}` : ''}`);
}

const TESTS = {
  whatsapp: async ({ config, secrets }) => {
    const data = await call(`${GRAPH}/${encodeURIComponent(config.phoneNumberId)}?fields=display_phone_number,verified_name,quality_rating`, {
      headers: { Authorization: `Bearer ${secrets.accessToken}` },
    });
    return { displayPhoneNumber: data.display_phone_number, verifiedName: data.verified_name, qualityRating: data.quality_rating };
  },
  email: async ({ config, secrets }) => {
    if (config.provider === 'smtp') {
      const settings = smtpSettings(config, secrets);
      if (!settings) throw new Error('No SMTP server is configured');
      await smtpTransport(settings).verify();
      return { smtpHost: settings.host };
    }
    const data = await call('https://api.resend.com/domains', { headers: { Authorization: `Bearer ${secrets.apiKey}` } });
    return { domains: (data.data ?? []).slice(0, 10).map((d) => ({ name: d.name, status: d.status })) };
  },
  meta_leads: async ({ secrets }) => {
    await call(`${GRAPH}/me?access_token=${encodeURIComponent(secrets.pageAccessToken)}`);
    return {};
  },
  // Google calls us; there is nothing to call back, so a stored key is the whole check.
  google_leads: async () => ({}),
};

/** Resolves with the account details when the connection works; throws an Error with a short reason when it does not. */
export async function testConnection(provider, { config, secrets, mode }) {
  if (mode === 'simulated') return {};
  try {
    return await TESTS[provider]({ config, secrets });
  } catch (error) {
    const reason = error.name === 'TimeoutError' ? 'The provider did not answer in time' : error.message;
    throw new Error(`Connection failed (${reason})`);
  }
}
