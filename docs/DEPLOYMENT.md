# Deployment and rollback guide

For whoever puts Estate CRM on a server. Variables are explained in [ENVIRONMENT.md](ENVIRONMENT.md); backups in [BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md); the open QA and security items that must be considered before go-live are in [QA_AND_SECURITY_REPORT.md](QA_AND_SECURITY_REPORT.md).

## 1. Shape of the deployment

```
Browser ── HTTPS ──> reverse proxy (TLS) ──┬─ /            static files of admin/dist
                                            ├─ /api/v1/*    ──> Node API (backend, one process)
                                            └─ /socket.io/* ──> same Node API (WebSocket upgrade)
Node API ──> MongoDB (replica set, TLS)
Node API ──> private object storage (S3-compatible)
Node API <── webhooks from WhatsApp / Meta / Google / email provider
```

- The **admin** is a static bundle (`admin/dist`). It needs no Node runtime in production.
- The **backend** is one Node process that serves the API, Socket.IO and the **background schedulers** (follow-up reminders, reservation expiry, overdue payments, visit reminders, message retries, retention clean-up, automation). There is no separate worker process.
- **Run exactly one backend instance.** The schedulers and the rate-limit counters live inside the process and are not coordinated between instances, so a second instance would run every job twice and double the rate limits. Scale up the machine, not the instance count, until job leasing is added. Use the process manager to restart it on failure (`pm2`, `systemd`, or a container restart policy); the API shuts down cleanly on `SIGTERM`.

Requirements: Node `^20.19.0 || >=22.12.0`, MongoDB 6+ as a replica set.

## 2. HTTPS, proxy and CORS

1. Terminate TLS at the reverse proxy (nginx, Caddy, a cloud load balancer). The API itself redirects plain HTTP to HTTPS in production (health probes excepted) and trusts **one** proxy hop (`trust proxy = 1`). If there is more than one proxy in front, or none, tell the developer before go-live: it controls which client IP the rate limiter and audit log see.
2. Forward `X-Forwarded-For` and `X-Forwarded-Proto`, allow WebSocket upgrades on `/socket.io/`, and allow request bodies at least as large as the biggest file the Super Admin permits (Settings > platform limits, `maxFileMb`); the API enforces its own per-file limit.
3. Set `CORS_ORIGIN` to the exact admin origin(s), e.g. `https://crm.example.com` (no trailing slash). Anything else is blocked by the browser.
4. Set `COOKIE_SECURE=true` (required in production). Refresh cookies are `httpOnly`, `SameSite=Lax` and scoped to `/api/v1/auth`.
5. Serve the admin and the API from the same site (for example `crm.example.com` and `crm.example.com/api`) where possible; it avoids cross-site cookie problems.

## 3. First deployment

```bash
# 1. Backend
cd backend
npm ci --omit=dev
cp .env.sample .env        # then fill in production values; see ENVIRONMENT.md
NODE_ENV=production npm start   # fails fast with the list of every configuration problem

# 2. Create the first company and admin (once)
NODE_ENV=production SEED_ADMIN_EMAIL=you@company.com SEED_ADMIN_PASSWORD='<strong>' npm run seed

# 3. Admin
cd ../admin
VITE_API_BASE_URL=https://crm.example.com/api/v1 npm ci && npm run build
# publish admin/dist as the site root; make unknown paths fall back to index.html (single-page app)
```

### Database indexes

Indexes are declared in the models and Mongoose creates missing ones when the API connects. On an empty or small database that is instant. On a large existing database, building an index at start-up can slow the first minutes of traffic, so for upgrades that add indexes: deploy at a quiet time, or create them first from `mongosh` with `db.<collection>.createIndex(...)` (MongoDB 4.2+ builds indexes without blocking reads and writes for the whole build). Check afterwards:

```js
db.leads.getIndexes()   // expect companyId_1_sharedWith_1 among them
```

### Health checks

| Probe | URL | Meaning |
|---|---|---|
| Liveness | `GET /api/v1/health` | process is up (200) |
| Readiness | `GET /api/v1/health/db` | MongoDB answers a ping (200) or not (503) |

Point the load balancer and the uptime monitor at these. They are public, unauthenticated and not logged.

### Webhooks

Set these in the provider consoles (the Integrations screen shows the exact URL and key for each company):

- WhatsApp Cloud API / Meta Lead Ads / Google Lead Forms / email provider: `https://<api-host>/api/v1/webhooks/<provider>/<key>`.
- The URL contains a secret key; treat it like a password. Server logs redact it.
- Provider app secrets (`WHATSAPP_APP_SECRET`, `EMAIL_WEBHOOK_SECRET`) are used to verify signatures. A request with a bad signature is rejected and recorded.

### Logs and error tracking

- The API writes one structured JSON log line per request (method, path, status, duration, request id, user id) plus errors, to stdout. Ship stdout to your log service (CloudWatch, Loki, Datadog, `journald` plus `logrotate`).
- Every error response carries a `requestId`; support can find the matching log line from it.
- No third-party error tracker is built in. To add one, initialise it at the top of `backend/src/server.js` and report from `errorHandler` and the `unhandledRejection` / `uncaughtException` handlers; the admin can use its own browser SDK from `main.jsx`. Alert on: repeated 5xx, `/health/db` returning 503, and process restarts.

## 4. Upgrades

1. Take a backup first (database and files, together): see [BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md) §4. Note the current git commit.
2. Pull the new version, `npm ci --omit=dev` in `backend/`, build the admin.
3. Restart the backend (graceful: in-flight requests finish). Publish the new `admin/dist`.
4. Verify: `GET /api/v1/health/db` is 200; sign in; open a lead, the dashboard, the inbox; check the log for errors.

## 5. Rollback

Decide quickly; most releases only need steps 1–3.

1. **Code**: redeploy the previous commit's backend and the previous `admin/dist` (keep the last two builds on the server so this is a copy, not a rebuild). Restart the backend.
2. **Verify** with the same checks as an upgrade.
3. **Data**: the application's schema changes are additive (new optional fields, new indexes), so older code reads newer data. New indexes may stay in place. If a release wrote bad data, restore from the pre-upgrade backup using the restore process in [BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md) §5 (database and files from the same moment), accepting the loss of everything entered since the backup.
4. Record what happened and the request ids involved.

Secrets are never part of a rollback: do not change `INTEGRATION_SECRET` or the JWT secrets while rolling back (it would make saved provider credentials unreadable and sign everyone out).

## 6. Go-live checklist

- [ ] `NODE_ENV=production`; the API starts without configuration errors.
- [ ] Secrets are unique, stored in the secrets manager, and none was ever committed or shared. The development database credentials are rotated.
- [ ] HTTPS works end to end; `CORS_ORIGIN` lists only the real admin origin; cookies are `Secure`.
- [ ] MongoDB is a replica set with TLS, an application-only user, IP allow-listing, and **automated backups with a tested restore**.
- [ ] `STORAGE_PROVIDER=s3` with a private bucket, versioning on, and a copy to a second region.
- [ ] Health probes monitored; logs shipped; alerts configured.
- [ ] Webhook URLs registered and a test message round-trips.
- [ ] Exactly one backend instance is running.
- [ ] Demo data and the demo admin account are removed; the first admin changed its password.
- [ ] Every item marked **Critical** or **High** in the QA and security report is closed or consciously accepted by the owner.
