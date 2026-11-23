# Environment variables

Every variable is validated once at start-up (`backend/src/config/env.schema.js`). A bad value stops the process before it opens a port or a database connection, and **all** problems are reported together. A blank value (`FOO=`) counts as unset.

In **production** (`NODE_ENV=production`) the API additionally refuses to start when:

- `MONGODB_URI`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` or `INTEGRATION_SECRET` is missing, is a development default, or contains a placeholder such as `change-me`;
- those three secrets are not three different values;
- `COOKIE_SECURE` is not `true`, or `RATE_LIMIT_DISABLED` is `true`;
- `SEED_ADMIN_PASSWORD` is the published default `Demo@123`.

Generate secrets with `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"` (one per variable). Never reuse them across environments.

## Backend (`backend/.env`, template: `backend/.env.sample`)

| Variable | Default | Production guidance |
|---|---|---|
| `NODE_ENV` | `development` | **Set `production` explicitly.** If it is left unset the app runs in development mode, which accepts public development secrets and prints stack traces. |
| `PORT` | `5000` | Port behind the reverse proxy. |
| `MONGODB_URI` | local `mongodb://127.0.0.1:27017/estate_crm` | Required. Use a replica set (Atlas or self-hosted) with TLS and an application user limited to this database (`readWrite`). |
| `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET` | dev values | Required, 32+ characters, different from each other. Rotating them signs everyone out. |
| `INTEGRATION_SECRET` | dev value | Required, 32+ characters. Encrypts saved WhatsApp / email / Meta / Google credentials (AES-256-GCM). **Changing it makes saved credentials unreadable**; back it up in the secrets manager. |
| `JWT_ACCESS_TTL` | `15m` | Form `15m`, `1h`, `7d`. Short is safer: a revoked session is cut off immediately by the API anyway. |
| `JWT_REFRESH_TTL_DAYS` | `7` | Only the outer bound written inside the refresh token. A session is actually limited by `SESSION_IDLE_MINUTES` and `SESSION_ABSOLUTE_HOURS` below, which the server enforces. |
| `SESSION_IDLE_MINUTES` | `30` | A session ends after this long without genuine user activity (the admin reports clicks, keys, scrolls and touches; background polling and token refreshes do not count). Server clock decides. |
| `SESSION_ABSOLUTE_HOURS` | `8` | A session always ends this long after sign-in, whatever the activity. The timer starts at login and is never extended. |
| `TRUST_PROXY` | `1` | Number of reverse proxies in front of the API (`0` for none). Decides which client IP the rate limiter and session list use; a wrong value lets a client fake its address. |
| `CORS_ORIGIN` | `http://localhost:5173` | Comma-separated browser origins, no trailing slash, e.g. `https://crm.example.com`. Only these origins may call the API from a browser; Socket.IO uses the same list. |
| `COOKIE_SECURE` | `false` | Must be `true` in production (refresh cookie only over HTTPS). |
| `APP_URL` | `http://localhost:5173` | Public admin address; used in email links. |
| `API_PUBLIC_URL` | `http://localhost:<PORT>` | Public API address; unsubscribe links in campaign emails point here. Set it. |
| `STORAGE_PROVIDER` | `local` | `s3` in production (S3, R2, MinIO, Spaces). `local` stores files in `UPLOAD_DIR` on one server's disk. |
| `UPLOAD_DIR` | `backend/uploads` | Only for `local`. Must be on persistent, backed-up storage. |
| `S3_BUCKET`, `S3_REGION`, `S3_ENDPOINT`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_FORCE_PATH_STYLE` | – | Required with `STORAGE_PROVIDER=s3`. The bucket must be **private**; the API streams files after a permission check and never creates a public URL. |
| `FOLLOWUP_JOB_INTERVAL_MS` | `60000` | How often the background schedulers wake (1 s – 1 h). |
| `RATE_LIMIT_WINDOW_MS` | `900000` | Rate-limit window. |
| `RATE_LIMIT_API_MAX` | `600` | Requests per IP per window, all `/api/v1` routes (webhooks included). |
| `RATE_LIMIT_AUTH_MAX` | `20` | Login / password-reset / verification attempts per IP per window. |
| `RATE_LIMIT_LOGIN_MAX` | `10` | Sign-in attempts per email address **and** IP per window. Keyed on both so guessing one person's password is stopped without locking that person out. |
| `RATE_LIMIT_REFRESH_MAX` | `300` | Token refresh / logout calls per IP per window. |
| `RATE_LIMIT_ENQUIRY_MAX` | `10` | Public website enquiry submissions per IP per window. |
| `RATE_LIMIT_DISABLED` | `false` | Never `true` in production. |
| `TURNSTILE_SECRET_KEY` | empty | Cloudflare Turnstile secret for the public enquiry form; empty skips the captcha. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_SECURE`, `MAIL_FROM` | empty / `587` | Password-reset and verification mail. Without `SMTP_HOST` nothing is sent (development prints the link to the console). |
| `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_APP_SECRET`, `EMAIL_API_KEY`, `EMAIL_WEBHOOK_SECRET` | empty | Provider credentials kept in the environment. When set they win over values saved on the Integrations screen. |
| `COMM_DAILY_LIMIT` | `1000` | Messages per company and channel per day. |
| `COMM_MAX_ATTEMPTS` | `3` | Tries per message (first try included). |
| `COMM_CAMPAIGN_RATE_PER_MINUTE`, `COMM_CAMPAIGN_CONCURRENCY`, `COMM_CAMPAIGN_MAX_RECIPIENTS` | `100`, `5`, `10000` | Campaign pacing and audience cap. |
| `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`, `SEED_ADMIN_NAME`, `SEED_COMPANY_NAME`, `SEED_COMPANY_SLUG` | demo values | Used only by `npm run seed`. Choose a strong password and change it after first sign-in. |
| `LOG_LEVEL` | `info` (`silent` in tests) | `pino` level: `debug`, `info`, `warn`, `error`. |

## Admin (`admin/.env`, template: `admin/.env.sample`)

| Variable | Default | Notes |
|---|---|---|
| `VITE_API_BASE_URL` | `/api/v1` | Baked into the bundle at **build time**. Set to the public API URL (`https://api.example.com/api/v1`) when the API is on another host, or leave the default when the web server proxies `/api` to the API. No secrets belong here: everything in a `VITE_` variable is public. |

## Where secrets live

- Production secrets belong in the host's secrets manager (or the process manager's environment), not in a file in the repository. `backend/.env` is git-ignored; the template contains placeholders only.
- If a secret has ever been committed, pasted into a chat or shared, treat it as exposed and rotate it (database password, JWT secrets, provider tokens).
