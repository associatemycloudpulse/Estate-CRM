# QA and security report (Part 18)

Date: 2026-11-20. Scope: `admin/`, `backend/`, MongoDB, background schedulers, Socket.IO, provider webhooks. The public website is out of scope.

## Verdict

**Not ready for production.** The automated suites pass and the builds succeed, and the highest-severity authorization and payment-consistency findings were fixed and covered by tests in this phase. But medium-severity authorization findings are still open (section 4), no load test or restore drill was run, and the live `backend/.env` holds credentials that must be rotated. Close or consciously accept every item marked **High** below before go-live.

## 1. Results

| Check | Result |
|---|---|
| Backend `npm test` (Vitest + Supertest, in-memory MongoDB) | 57 files, 2159 tests, all pass (after fixing 3 failures described below) |
| Admin `npm run lint` | clean (1 error found and fixed) |
| Admin `npm run build` | succeeds; one chunk is 1.35 MB (351 kB gzip), a size warning only |
| Admin `npm test` | 74 files, 849 tests, all pass (5 failing tests found and fixed) |
| Website build | not run (out of scope) |
| Type checks | none configured (plain JavaScript) |

Failures found and what they were:

- 4 admin tests were stale (they described the old account menu / sidebar profile link / multi-select property type); updated to the current UI. Not product bugs.
- 2 admin "unhandled rejection" errors were a real defect: linking an unknown email or relinking a conversation **without choosing a lead** threw inside a click handler, so the person saw nothing. It now shows a visible error message.
- 1 admin lint error (`setState` inside an effect in report paging); the effect was redundant and was removed.
- 1 backend test (`site-visits`, schedule view) was flaky by time of day: it used a date that overlapped the numbered slots used by other tests. Moved to a clear date.
- Tests that read raw webhook event ids were updated to the new tenant-scoped ids (see S5 below).

## 2. Fixed in this phase

| # | Severity | Finding | Fix |
|---|---|---|---|
| S1 | High | A holder of `user:manage` could reset the password of, deactivate, or revoke the sessions of any non-Super-Admin account, including a Company Admin, and so sign in with permissions they did not have. | `assertCanManageTarget` now requires the actor to hold every permission, a data scope at least as wide, and every masked field of the target's role (fail-closed if the role is not loaded). Tests: `tests/privilege-escalation.api.test.js`. |
| S2 | High | A holder of `role:manage` or `user:manage` could widen a data scope or drop masked fields (their own or an accomplice's) by editing a role or assigning a wider role. | Roles and role assignment now refuse a wider scope / fewer masks than the actor has (`PRIVILEGE_ESCALATION`); non-wildcard actors cannot edit the role they hold. Same tests. |
| S3 | High | Production start-up accepted `.env.sample` placeholders, reused secrets and the public seed password; the production checks were also skipped when an S3 config error was present. | Production now rejects `change-me` / `dev-…-secret` placeholders, identical secrets, and `SEED_ADMIN_PASSWORD=Admin@12345`; the checks always run. Test in `tests/foundation.test.js`. **Note**: if `NODE_ENV` is left unset the app still runs in development mode; set it explicitly (see ENVIRONMENT.md). |
| S4 | Medium | Socket.IO checked the token only once at connect: a revoked session, a password change or a suspended company could still open a socket, and a socket never expired. | The handshake now applies the same checks as the API and the socket is closed when its access token expires (the client reconnects). |
| S5 | Medium | Webhook de-duplication keys for WhatsApp statuses/messages, Meta and Google leads were not tenant-scoped; one company could pre-claim another's event ids. | The company id is part of every key. |
| S6 | Medium | Error responses could expose Mongo internals (duplicate-key text with collection and index names) and raw 5xx messages; `/health/db` exposed driver error text. | Duplicate keys become `409 CONFLICT`; unexpected 5xx text is generic outside development; the health route answers only up/down (the reason goes to the log). |
| S7 | Medium | The request log recorded webhook secret keys and unsubscribe tokens from the URL path. | Those path segments are redacted. |
| P1 | Perf | Every API call made four sequential database round-trips for authentication (session, user, role, company); on a remote Atlas database a page of ~20 calls took 1.6 to 2.5 s per call. | Session and user lookups run in parallel; session and company lookups are cached for 5 seconds. Measured in the browser: ~250 to 380 ms per call afterwards. Trade-off: a revoked session or a suspended company takes effect within 5 seconds. |
| P2 | Perf | No index for data-scope queries on shared leads, or for team scope on bookings, site visits and payments. | Indexes added (`companyId + sharedWith`; `companyId + teamId + …`). |
| D1 | High | **A payment submitted twice was recorded twice** (double-click, retry after a timeout). | The admin sends one `idempotencyKey` per payment dialog; the API stores it on the transaction (unique per company) and answers a repeat with the transaction already recorded. Concurrent twins are settled by the existing compare-and-set plus the unique index. Without a key the behaviour is unchanged (API clients should send one). |
| D2 | High | Adding instalments at the same moment could collide on the sequence number (raw 500) and exceed the agreed price; waive and edit could overwrite a payment recorded a moment earlier. | Sequence collisions retry with a fresh number; the plan total is re-checked after the insert and the new line is taken back out if the price would be exceeded; waive and edit are now guarded updates (a concurrent payment makes them fail with 409 `CONCURRENT_UPDATE`), and a payment is refused on an instalment waived a moment earlier. Tests: `tests/payments-concurrency.api.test.js` (the first and the waive-race test were confirmed to fail with the fix removed). |
| U1 | Medium | After a wrong email or password the login page showed nothing: the route guard swapped the form for a loading skeleton while signing in, and the error was lost when the form came back. | Sign-in no longer flips the global status to loading; the form shows "Email or password is wrong. Please check both and try again." (one message for both, so it never reveals which was wrong). Test: `LoginPage.test.jsx`. |

## 3. What was tested, and how

- Backend automated suites cover authentication, sessions, roles and permissions, leads (CRUD, search, import/export, duplicates, merge), agents, teams, assignment, follow-ups, dashboard, projects, inventory, pipeline, site visits, bookings, payments, WhatsApp, email, inbox, campaigns, reports, automation, notifications, attachments, audit logs, webhooks (signature, duplicate and replay), file access, rate limiting, validation and environment validation.
- A read-only code audit of the backend covered route protection, tenant scoping, data-scope enforcement, private notes, file access, exports, webhooks, Socket.IO, secrets, CORS/cookies, injection, validation, indexes and races. Findings were then verified against the code before being fixed. Results of the audit that need no action: every module router applies `requireAuth`; all inputs go through zod; user-supplied regexes are escaped; there is no `$where`; storage keys are server-generated with no path traversal; private notes are filtered by visibility and author; lead export is permission-checked, scoped, masked, capped and audited; webhook signatures use HMAC over the raw body with a timing-safe compare.

**Not done** (do these before go-live): a load / throughput test; a measured performance run of search, dashboard aggregation, large exports and the inbox on realistic data volumes; a restore drill from a real backup; a dependency vulnerability scan (`npm audit`); end-to-end tests of the real WhatsApp / Meta / Google / email providers; manual browser testing of each screen; penetration testing of the deployed system.

## 4. Open findings

### High

| # | Finding | Why it matters | Suggested fix |
|---|---|---|---|
| O1 | **Receipt-number gaps.** A receipt number is taken before the payment is saved; if the save loses a race (409) the number is skipped. Money and history stay correct (fixed as D1/D2), but numbering is not gap-free. | Matters if your accounting requires gap-free receipt numbers. | Assign the number after the guarded update succeeds, or record skipped numbers as void. |
| O3 | **Credentials in `backend/.env`.** The file holds a live MongoDB Atlas URI with credentials and the development JWT secrets (it is git-ignored, and this folder is not a git repository, so its history could not be checked). | Anyone who has seen it can reach the database and forge tokens if the same secrets are used on a server. | Rotate the Atlas password and use new, unique secrets for every environment. |

### Medium

| # | Finding | Suggested fix |
|---|---|---|
| O4 | Socket events `lead:changed` and `communication:changed` go to the whole company room, so an own-scope agent learns the ids and activity types of leads they cannot see. | Emit to per-user / per-scope rooms. |
| O5 | Audit entries store lead before/after without field masking, so an `audit:view` holder sees phone and email that a role may restrict; payment receipts print the unmasked phone. | Mask restricted fields when writing or reading audit data. |
| O6 | Login reveals account state (inactive 403, locked 423, suspended 403) before the password check, an unknown email skips hashing (timing), eight failures lock an account for 15 minutes (lock-out abuse), and `/auth/refresh` and `/auth/logout` are not rate limited. Email uniqueness across companies is enforced only in application code, not by an index. | Uniform responses, dummy hash, per-account backoff, limiter on refresh, global unique email index. |
| O7 | `GET /files` needs only `settings:view` and lists every lead attachment's metadata in the company, ignoring lead data scope; lead attachments follow `lead:view` and ignore `file:view_sensitive`. | Apply scope and sensitivity rules. |
| O8 | Site-visit double-booking check is check-then-insert; bulk assignment capacity is read once; a booking can be confirmed after its hold expired until the expiry job runs; a person with `payment:approve` can approve a refund on a payment they recorded (no maker/checker). | Make the checks atomic; separate approver from recorder. |
| O9 | **Single-instance constraint.** Schedulers and rate-limit counters live in the API process; a second instance would run every job twice. | Run one instance now; add job leasing and a shared rate-limit store before scaling out. |
| O10 | Search uses unanchored case-insensitive regexes that no index can serve; the inbox loads every visible lead id before aggregating (`O(leads)` per poll); the dashboard sorts all company activity before a lookup. Not measured here. | Measure on realistic data; add text / prefix search, paginate the inbox query, and index the dashboard sort. |
| O11 | No error tracker is installed (see DEPLOYMENT.md for where to add one). | Add one and alert on 5xx and restarts. |

### Low

- `GET /reports/agents?format=csv` needs only `report:view` and is not audited (aggregate numbers only).
- Searching by phone/email works for roles that cannot see those fields, so a restricted user can probe for a number. `check-duplicate` returns a company-wide count.
- Webhooks share the global per-IP rate limit; shared provider IPs could be throttled.
- The unsubscribe link is signed with the refresh secret (key reuse) and never expires, by design.
- Provider media URLs are fetched without a host allow-list; the WhatsApp token is sent to the URL the provider names.
- Product note (admin): the lead form now keeps **one** property type. Editing and saving a legacy lead that has several types silently keeps only the first.
- `branch` data scope behaves as `team`.

## 5. Acceptance criteria

| Criterion | Status |
|---|---|
| Critical functional tests pass | Backend and admin automated suites pass (see results). Manual and live-provider testing not done. |
| No known critical authorization issues | The three High authorization / configuration issues found were fixed. Medium items O4, O5, O7 are open. |
| Booking and payment data remain consistent | Met for the cases tested: double-submit, concurrent instalments, waive-versus-payment and concurrent booking of one unit are covered by tests. Receipt numbers may skip (O1) and site-visit double-booking (O8) is still check-then-insert. |
| Production builds succeed | Admin build succeeds. Backend has no build step; it starts under `NODE_ENV=production` only with valid configuration. |
| Secrets are not exposed | **Not met** until O3 is done. Code has no hardcoded secrets other than the development defaults, which production refuses. |
| Backup and rollback procedures documented | Met: [BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md) and [DEPLOYMENT.md](DEPLOYMENT.md). The restore has not been drilled. |
