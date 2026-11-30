# Estate CRM backend

Node API: Express 5, MongoDB (Mongoose), Socket.IO, background schedulers. Everything under `/api/v1`.

## Run

```bash
npm install
cp .env.sample .env
npm run seed        # creates the company and admin from the SEED_* variables; refuses a second company
npm run dev         # node --watch
npm start           # production entry point (src/server.js)
```

| Script | Purpose |
|---|---|
| `npm run dev:memory` | API on an in-memory MongoDB (nothing to install; data lost on exit) |
| `npm run seed` | The company (only one per database), roles and admin |
| `npm run seed:demo-users`, `seed:demo-conversations` | Demo data for development only |
| `npm run roles:reset-defaults` | Reset the system roles to their defaults |
| `npm run pipeline:align` | Re-align lead pipeline stages |
| `npm run verify:auth` | Prove login / refresh / logout against an in-memory database |
| `npm test` | Full test suite (Vitest + Supertest, in-memory MongoDB) |

Configuration: [../docs/ENVIRONMENT.md](../docs/ENVIRONMENT.md). Endpoints: [../docs/API.md](../docs/API.md). Collections: [../docs/DATA_ARCHITECTURE.md](../docs/DATA_ARCHITECTURE.md). Deployment: [../docs/DEPLOYMENT.md](../docs/DEPLOYMENT.md).

## Layout

```
src/
  app.js, server.js        Express app factory; start-up, schedulers, graceful shutdown
  config/                  validated environment, CORS, JWT, logger
  middlewares/             auth, permissions, validation, rate limits, request id/logger, errors
  modules/<name>/          one folder per feature: model, service, controller, routes, validator, jobs
  realtime/                Socket.IO (token-authenticated; rooms per user and company)
  jobs/                    scheduler registry
  helpers/, utils/         storage, permissions helper, small utilities
tests/                     API and unit tests (one file per area / part)
```

Conventions are in [../docs/CONVENTIONS.md](../docs/CONVENTIONS.md). In short: routes only wire middleware, controllers are thin, services hold the rules, every request body and query goes through a zod schema, and every query is scoped by `companyId`.

## How a request is checked

1. `requestId` → helmet → CORS allow-list → body parser → rate limiter.
2. `requireAuth`: verifies the Bearer token, the session is still alive, the user is active, the password was not changed after the token was issued, the company is active. Role permissions are read on every request, so a change applies at once (session and company lookups are cached for 5 seconds).
3. `requirePermission(...)`: the role must hold the permission.
4. The service applies the data scope (`leadScopeFilter` and its siblings for bookings, visits, follow-ups) and masks restricted fields.
5. Mutations write an audit entry.

People who manage users or roles cannot grant, reset, or act on accounts with more permissions, a wider data scope, or fewer masked fields than they hold themselves (`PRIVILEGE_ESCALATION`), and cannot edit the role they hold.

## Background schedulers

Started from `startJobs` in `server.js`, in the API process: follow-up reminders, reservation expiry, overdue instalments, site-visit reminders, message retries, retention clean-up, automation. Run **one** API instance (see the deployment guide).

## Tests

`npm test` needs no database: tests start an in-memory MongoDB. The first run downloads a MongoDB binary. Rate limiting is off under `NODE_ENV=test`, and the 5-second auth cache is bypassed so tests stay exact.
