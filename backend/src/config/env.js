import dotenv from 'dotenv';
import { parseEnv } from './env.schema.js';

dotenv.config();

// Validated once, here. Anything wrong stops the process before it opens a port or a database connection.
const raw = parseEnv(process.env);

export const env = {
  nodeEnv: raw.NODE_ENV,
  port: raw.PORT,
  mongodbUri: raw.MONGODB_URI,
  jwtAccessSecret: raw.JWT_ACCESS_SECRET,
  jwtRefreshSecret: raw.JWT_REFRESH_SECRET,
  // Key material for encrypting stored integration credentials. Changing it later makes already-saved
  // credentials unreadable (they must be entered again).
  integrationSecret: raw.INTEGRATION_SECRET,
  jwtAccessTtl: raw.JWT_ACCESS_TTL,
  jwtRefreshTtlDays: raw.JWT_REFRESH_TTL_DAYS,
  /** Browsers allowed to call the API (the CORS allowlist). */
  corsOrigins: raw.CORS_ORIGIN,
  uploadDir: raw.UPLOAD_DIR,
  storage: {
    provider: raw.STORAGE_PROVIDER,
    s3: { bucket: raw.S3_BUCKET, region: raw.S3_REGION, endpoint: raw.S3_ENDPOINT, accessKeyId: raw.S3_ACCESS_KEY_ID, secretAccessKey: raw.S3_SECRET_ACCESS_KEY, forcePathStyle: raw.S3_FORCE_PATH_STYLE },
  },
  jobIntervalMs: raw.FOLLOWUP_JOB_INTERVAL_MS,
  cookieSecure: raw.COOKIE_SECURE,
  cookieSameSite: raw.COOKIE_SAMESITE,
  trustProxy: raw.TRUST_PROXY,
  session: {
    idleMs: raw.SESSION_IDLE_MINUTES * 60 * 1000,
    absoluteMs: raw.SESSION_ABSOLUTE_HOURS * 60 * 60 * 1000,
    idleMinutes: raw.SESSION_IDLE_MINUTES,
    absoluteHours: raw.SESSION_ABSOLUTE_HOURS,
    refreshReuseGraceMs: raw.REFRESH_REUSE_GRACE_SECONDS * 1000,
  },
  rateLimit: {
    // Off under tests unless a test builds its own limiter.
    disabled: raw.RATE_LIMIT_DISABLED || raw.NODE_ENV === 'test',
    windowMs: raw.RATE_LIMIT_WINDOW_MS,
    apiMax: raw.RATE_LIMIT_API_MAX,
    authMax: raw.RATE_LIMIT_AUTH_MAX,
    loginMax: raw.RATE_LIMIT_LOGIN_MAX,
    refreshMax: raw.RATE_LIMIT_REFRESH_MAX,
    enquiryMax: raw.RATE_LIMIT_ENQUIRY_MAX,
  },
  /** Captcha for the public enquiry form. An empty secret means the check is skipped. */
  turnstileSecret: raw.TURNSTILE_SECRET_KEY,
  /** Outgoing email. An empty host means email is not configured. */
  mail: {
    host: raw.SMTP_HOST,
    port: raw.SMTP_PORT,
    user: raw.SMTP_USER,
    pass: raw.SMTP_PASS,
    secure: raw.SMTP_SECURE,
    from: raw.MAIL_FROM,
  },
  /** Provider credentials supplied by the environment. Empty means "not set here". */
  providers: {
    whatsappAccessToken: raw.WHATSAPP_ACCESS_TOKEN,
    whatsappAppSecret: raw.WHATSAPP_APP_SECRET,
    emailApiKey: raw.EMAIL_API_KEY,
    emailWebhookSecret: raw.EMAIL_WEBHOOK_SECRET,
  },
  comms: {
    dailyLimit: raw.COMM_DAILY_LIMIT,
    maxAttempts: raw.COMM_MAX_ATTEMPTS,
    campaignRatePerMinute: raw.COMM_CAMPAIGN_RATE_PER_MINUTE,
    campaignConcurrency: raw.COMM_CAMPAIGN_CONCURRENCY,
    campaignMaxRecipients: raw.COMM_CAMPAIGN_MAX_RECIPIENTS,
  },
  apiPublicUrl: raw.API_PUBLIC_URL ?? `http://localhost:${raw.PORT}`,
  /** Public address of the admin site; used to build links in emails. */
  appUrl: raw.APP_URL,
  seed: {
    adminEmail: raw.SEED_ADMIN_EMAIL,
    adminPassword: raw.SEED_ADMIN_PASSWORD,
    adminName: raw.SEED_ADMIN_NAME,
    companyName: raw.SEED_COMPANY_NAME,
    companySlug: raw.SEED_COMPANY_SLUG,
  },
};
