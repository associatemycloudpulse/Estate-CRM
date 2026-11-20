// What each provider needs. `config` fields are plain settings; `secrets` are credentials that are encrypted at rest
// (or supplied by the environment, see `env` below). WhatsApp and email also have a `simulated` mode so the screens can
// be tried without accounts: nothing leaves the system, and messages are recorded as "simulated", never as sent.
//
// `fields` adds presentation rules for the settings screen: a fixed list of `options`, a `defaults` value, and `showWhen`
// (only shown while another setting has a given value). `env` names the environment variable that can supply a credential
// (a key of env.providers); a credential supplied that way cannot be edited on the screen.

export const CATALOG = {
  whatsapp: {
    label: 'WhatsApp Business (Cloud API)',
    modes: ['simulated', 'live'],
    config: { phoneNumberId: 'Phone number ID', businessAccountId: 'Business account ID', dailyLimit: 'Daily message limit', campaignRate: 'Campaign speed (messages per minute)' },
    secrets: { accessToken: 'Access token', appSecret: 'App secret' },
    env: { accessToken: 'whatsappAccessToken', appSecret: 'whatsappAppSecret' },
    fields: { dailyLimit: { help: 'Leave blank to use the server default.' }, campaignRate: { help: 'How fast campaigns send. Keep it within what your WhatsApp tier allows. Leave blank for the server default.' } },
  },
  email: {
    label: 'Email',
    modes: ['simulated', 'live'],
    config: {
      provider: 'Sending method',
      fromEmail: 'From email',
      fromName: 'From name',
      replyTo: 'Reply-to email',
      smtpHost: 'SMTP host',
      smtpPort: 'SMTP port',
      smtpSecure: 'SMTP encryption',
      smtpUser: 'SMTP username',
      dailyLimit: 'Daily message limit',
      campaignRate: 'Campaign speed (emails per minute)',
    },
    secrets: { apiKey: 'Resend API key', webhookSecret: 'Webhook signing secret', smtpPass: 'SMTP password' },
    env: { apiKey: 'emailApiKey', webhookSecret: 'emailWebhookSecret' },
    fields: {
      provider: { options: [['resend', 'Resend (API)'], ['smtp', 'SMTP server']], defaults: 'resend' },
      smtpHost: { showWhen: { provider: 'smtp' }, help: 'Leave blank to use the SMTP server this system is configured with.' },
      smtpPort: { showWhen: { provider: 'smtp' }, defaults: '587' },
      smtpSecure: { showWhen: { provider: 'smtp' }, options: [['false', 'STARTTLS (port 587)'], ['true', 'TLS (port 465)']], defaults: 'false' },
      smtpUser: { showWhen: { provider: 'smtp' } },
      apiKey: { showWhen: { provider: 'resend' } },
      webhookSecret: { showWhen: { provider: 'resend' } },
      smtpPass: { showWhen: { provider: 'smtp' } },
      dailyLimit: { help: 'Leave blank to use the server default.' },
      campaignRate: { help: 'How fast campaigns send. Resend allows 2 requests a second by default, so 100 a minute is safe. Leave blank for the server default.' },
    },
  },
  meta_leads: {
    label: 'Meta Lead Ads (Facebook / Instagram)',
    modes: ['live'],
    config: { pageId: 'Page ID' },
    secrets: { pageAccessToken: 'Page access token', appSecret: 'App secret' },
    env: {},
    fields: {},
  },
  google_leads: {
    label: 'Google Ads lead forms',
    modes: ['live'],
    config: {},
    secrets: { webhookKey: 'Webhook key' },
    env: {},
    fields: {},
  },
};

/** The settings and credentials that must be filled in before a live connection can work. `hasServerSmtp`: the API has its own SMTP server. */
export function requiredKeys(provider, config, { hasServerSmtp = false } = {}) {
  if (provider === 'whatsapp') return ['phoneNumberId', 'accessToken', 'appSecret'];
  if (provider === 'email') {
    if (config.provider === 'smtp') return hasServerSmtp ? ['fromEmail'] : ['fromEmail', 'smtpHost'];
    return ['fromEmail', 'apiKey'];
  }
  if (provider === 'meta_leads') return ['pageAccessToken', 'appSecret'];
  return ['webhookKey'];
}

/** Checks the values of settings that have a format. Returns [path, message] pairs. */
export function configProblems(provider, config) {
  const problems = [];
  const entry = CATALOG[provider];
  for (const [key, rule] of Object.entries(entry.fields)) {
    if (rule.options && config[key] && !rule.options.some(([v]) => v === config[key])) problems.push([key, `Choose one of: ${rule.options.map(([v]) => v).join(', ')}`]);
  }
  if (config.dailyLimit && !/^[1-9]\d{0,6}$/.test(config.dailyLimit)) problems.push(['dailyLimit', 'Use a whole number of at least 1, or leave it blank']);
  if (config.campaignRate && !/^[1-9]\d{0,4}$/.test(config.campaignRate)) problems.push(['campaignRate', 'Use a whole number of at least 1, or leave it blank']);
  if (config.smtpPort && !(/^\d{1,5}$/.test(config.smtpPort) && Number(config.smtpPort) >= 1 && Number(config.smtpPort) <= 65535)) problems.push(['smtpPort', 'Use a port number from 1 to 65535']);
  for (const key of ['fromEmail', 'replyTo']) {
    if (config[key] && !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(config[key])) problems.push([key, 'Enter a plain email address, e.g. sales@example.com']);
  }
  return problems;
}
