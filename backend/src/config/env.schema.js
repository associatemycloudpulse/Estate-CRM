// Environment validation. Every variable is checked once at start-up and ALL problems are reported together,
// so a bad .env is fixed in one go instead of one error per restart. The app never runs on a half-valid config.
import { z } from 'zod';

/** Development fall-backs. They exist so `npm run dev` works with no .env, and are refused in production. */
export const DEV_DEFAULTS = {
  MONGODB_URI: 'mongodb://127.0.0.1:27017/estate_crm',
  JWT_ACCESS_SECRET: 'dev-access-secret-change-me-32chars',
  JWT_REFRESH_SECRET: 'dev-refresh-secret-change-me-32chars',
  INTEGRATION_SECRET: 'dev-integration-secret-change-me-32chars',
};

/** Placeholder values copied from .env.sample or docs ("change-me-...", "dev-...-secret"). */
const PLACEHOLDER_SECRET = /change-?me|^dev-.*secret|^secret$|^password$/i;

const text = (name, fallback) => z.string().trim().min(1, `${name} cannot be empty`).default(fallback);
const secret = (name) => z.string().trim().min(32, `${name} must be at least 32 characters`).default(DEV_DEFAULTS[name]);
const bool = z.enum(['true', 'false']).default('false').transform((v) => v === 'true');
const int = (min, max, fallback) => z.coerce.number().int().min(min).max(max).default(fallback);

const mongoUri = z
  .string()
  .trim()
  .regex(/^mongodb(\+srv)?:\/\//, 'MONGODB_URI must start with mongodb:// or mongodb+srv://')
  .default(DEV_DEFAULTS.MONGODB_URI);

/** Comma-separated list of allowed browser origins, e.g. "https://crm.example.com,http://localhost:5173". */
const origins = z
  .string()
  .default('http://localhost:5173')
  .transform((value) => value.split(',').map((o) => o.trim()).filter(Boolean))
  .superRefine((list, ctx) => {
    if (!list.length) ctx.addIssue({ code: 'custom', message: 'CORS_ORIGIN needs at least one origin' });
    for (const origin of list) {
      let ok = false;
      try {
        const url = new URL(origin);
        // An origin is scheme + host (+ port) only: a trailing path or slash would never match a browser's Origin header.
        ok = ['http:', 'https:'].includes(url.protocol) && url.origin === origin;
      } catch {
        ok = false;
      }
      if (!ok) ctx.addIssue({ code: 'custom', message: `CORS_ORIGIN has an invalid origin "${origin}" (use e.g. https://crm.example.com, no trailing slash)` });
    }
  });

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: int(1, 65535, 5000),
  MONGODB_URI: mongoUri,
  JWT_ACCESS_SECRET: secret('JWT_ACCESS_SECRET'),
  JWT_REFRESH_SECRET: secret('JWT_REFRESH_SECRET'),
  INTEGRATION_SECRET: secret('INTEGRATION_SECRET'),
  JWT_ACCESS_TTL: z.string().trim().regex(/^\d+[smhd]$/, 'JWT_ACCESS_TTL must look like 15m, 1h or 7d').default('15m'),
  JWT_REFRESH_TTL_DAYS: int(1, 365, 7),
  CORS_ORIGIN: origins,
  UPLOAD_DIR: z.string().trim().default(''),
  // Where private files live. 'local' = the UPLOAD_DIR folder (development, single server). 's3' = any S3-compatible
  // object store (AWS S3, Cloudflare R2, MinIO, DigitalOcean Spaces...). Files are always private; the app streams them to
  // people who are allowed to see them, so no public or pre-signed URL ever leaves the server.
  STORAGE_PROVIDER: z.enum(['local', 's3']).default('local'),
  S3_BUCKET: z.string().trim().default(''),
  S3_REGION: z.string().trim().default('us-east-1'),
  S3_ENDPOINT: z.string().trim().default(''), // empty for AWS S3; the provider's URL for R2 / MinIO / Spaces
  S3_ACCESS_KEY_ID: z.string().trim().default(''),
  S3_SECRET_ACCESS_KEY: z.string().trim().default(''),
  S3_FORCE_PATH_STYLE: bool,
  FOLLOWUP_JOB_INTERVAL_MS: int(1000, 3_600_000, 60_000),
  COOKIE_SECURE: bool,
  // 'lax' when the admin and the API share a site (same domain, or the API is reached through the admin's own address).
  // 'none' when they are on DIFFERENT sites (for example two *.onrender.com addresses): a Lax cookie is never sent on a
  // cross-site request, so the session could not be restored after a reload. 'none' needs COOKIE_SECURE=true (HTTPS).
  COOKIE_SAMESITE: z.enum(['lax', 'none']).default('lax'),
  // Server-enforced session limits. A session ends after SESSION_IDLE_MINUTES without real user activity (the admin sends a
  // heartbeat only for genuine input, never for background polling) and always after SESSION_ABSOLUTE_HOURS from sign-in,
  // whatever the activity. Both are checked against server timestamps.
  SESSION_IDLE_MINUTES: int(1, 1440, 60),
  SESSION_ABSOLUTE_HOURS: int(1, 168, 8),
  // A refresh token is single-use. If the page is reloaded (or a second tab starts) while the first refresh is still on its way
  // back, the browser may never receive the new cookie and presents the old one again. Within this many seconds that is treated
  // as the same person retrying, and gets a fresh token. After it, a reused token still ends the whole session. 0 = no leeway.
  REFRESH_REUSE_GRACE_SECONDS: int(0, 120, 15),
  // How many reverse proxies sit in front of the API ("1" for one proxy, "0" for none). It decides which client IP the rate
  // limiter and the session list see; a wrong value lets a client fake its address with X-Forwarded-For.
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(1),
  RATE_LIMIT_DISABLED: bool,
  RATE_LIMIT_WINDOW_MS: int(1000, 86_400_000, 15 * 60 * 1000),
  RATE_LIMIT_API_MAX: int(1, 1_000_000, 600),
  RATE_LIMIT_AUTH_MAX: int(1, 100_000, 20),
  // Sign-in attempts per email address and client address in one window; refresh/logout calls per address in one window.
  RATE_LIMIT_LOGIN_MAX: int(1, 100_000, 10),
  RATE_LIMIT_REFRESH_MAX: int(1, 1_000_000, 300),
  // Public website enquiry form: submissions allowed per IP in one window.
  RATE_LIMIT_ENQUIRY_MAX: int(1, 100_000, 10),
  // Cloudflare Turnstile secret for the public enquiry form. Empty = no captcha check (spam still limited by rate limit + honeypot).
  TURNSTILE_SECRET_KEY: z.string().trim().default(''),
  // Outgoing email (password reset, verification). Without SMTP_HOST nothing is sent: in development the message is
  // printed to the API console instead. APP_URL is the admin site that the links in those emails point to.
  SMTP_HOST: z.string().trim().default(''),
  SMTP_PORT: int(1, 65535, 587),
  SMTP_USER: z.string().default(''),
  SMTP_PASS: z.string().default(''),
  SMTP_SECURE: bool,
  MAIL_FROM: z.string().trim().default('Estate CRM <no-reply@estate.local>'),
  // Provider credentials kept in the environment (or a secrets manager that fills it) instead of the database.
  // When set they win over anything saved on the Integrations screen, which shows them as "managed by environment".
  WHATSAPP_ACCESS_TOKEN: z.string().trim().default(''),
  WHATSAPP_APP_SECRET: z.string().trim().default(''),
  EMAIL_API_KEY: z.string().trim().default(''),
  EMAIL_WEBHOOK_SECRET: z.string().trim().default(''),
  // Sending limits. COMM_DAILY_LIMIT is the default per company and channel (an admin can override it per channel on the
  // Integrations screen). COMM_MAX_ATTEMPTS counts the first try.
  COMM_DAILY_LIMIT: int(1, 1_000_000, 1000),
  COMM_MAX_ATTEMPTS: int(1, 10, 3),
  // Campaigns: messages sent per minute on each channel (spread over the run, so a 10,000-email campaign does not hit the
  // provider all at once), how many are sent at the same moment, and the largest audience one campaign may have.
  COMM_CAMPAIGN_RATE_PER_MINUTE: int(1, 100_000, 100),
  COMM_CAMPAIGN_CONCURRENCY: int(1, 50, 5),
  COMM_CAMPAIGN_MAX_RECIPIENTS: int(1, 100_000, 10_000),
  // The address customers reach this API on. Unsubscribe links in campaign emails point here.
  API_PUBLIC_URL: z.string().trim().url('API_PUBLIC_URL must be a full URL').transform((v) => v.replace(/\/+$/, '')).optional(),
  APP_URL: z
    .string()
    .trim()
    .url('APP_URL must be a full URL, e.g. https://crm.example.com')
    .transform((v) => v.replace(/\/+$/, ''))
    .default('http://localhost:5173'),
  SEED_ADMIN_EMAIL: z.string().trim().email('SEED_ADMIN_EMAIL must be an email').default('admin@estate.local'),
  SEED_ADMIN_PASSWORD: text('SEED_ADMIN_PASSWORD', 'Admin@12345'),
  SEED_ADMIN_NAME: text('SEED_ADMIN_NAME', 'Estate Admin'),
  SEED_COMPANY_NAME: text('SEED_COMPANY_NAME', 'Estate CRM Demo'),
  SEED_COMPANY_SLUG: z.string().trim().regex(/^[a-z0-9-]+$/, 'SEED_COMPANY_SLUG may use lowercase letters, digits and dashes').default('estate-demo'),
});

/**
 * Validates `source` (normally process.env) and returns the typed values, or throws one Error listing every problem.
 * Blank values (`FOO=`) count as unset, so a half-filled .env falls back to the default instead of failing on "".
 */
export function parseEnv(source) {
  const cleaned = Object.fromEntries(Object.entries(source).filter(([, v]) => v !== undefined && String(v).trim() !== ''));
  const result = envSchema.safeParse(cleaned);
  const problems = [];
  if (!result.success) {
    for (const issue of result.error.issues) problems.push(`${issue.path.join('.') || 'env'}: ${issue.message}`);
  } else if (result.data.COOKIE_SAMESITE === 'none' && !result.data.COOKIE_SECURE) {
    problems.push('COOKIE_SAMESITE=none needs COOKIE_SECURE=true (browsers refuse a cross-site cookie that is not Secure)');
  } else if (result.data.STORAGE_PROVIDER === 's3' && (!cleaned.S3_BUCKET || !cleaned.S3_ACCESS_KEY_ID || !cleaned.S3_SECRET_ACCESS_KEY)) {
    problems.push('STORAGE_PROVIDER=s3 needs S3_BUCKET, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY');
  }
  if (!problems.length && result.success && result.data.NODE_ENV === 'production') {
    // Production must never run on the public development secrets or defaults.
    for (const key of Object.keys(DEV_DEFAULTS)) {
      if (!cleaned[key]) problems.push(`${key}: must be set in production (the development default is not allowed)`);
      else if (cleaned[key] === DEV_DEFAULTS[key] || PLACEHOLDER_SECRET.test(cleaned[key])) problems.push(`${key}: must not be the development default (or a "change-me" placeholder) in production`);
    }
    const keyed = ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET', 'INTEGRATION_SECRET'];
    if (new Set(keyed.map((k) => cleaned[k])).size < keyed.length) problems.push('JWT_ACCESS_SECRET, JWT_REFRESH_SECRET and INTEGRATION_SECRET must all be different values');
    // The seed script uses this for the first admin; the published default must never be used in production.
    if (['Admin@12345', 'Demo@123'].includes(cleaned.SEED_ADMIN_PASSWORD)) problems.push('SEED_ADMIN_PASSWORD: the demo password is public; set a strong value');
    if (!result.data.COOKIE_SECURE) problems.push('COOKIE_SECURE: must be true in production (cookies would travel over plain HTTP)');
    if (result.data.RATE_LIMIT_DISABLED) problems.push('RATE_LIMIT_DISABLED: must not be true in production');
  }
  if (problems.length) {
    throw new Error(`Invalid environment configuration:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
  }
  return result.data;
}
