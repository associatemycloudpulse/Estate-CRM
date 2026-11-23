# Estate CRM — Architecture Review

Inspection date: 2026-11-16. No code was created or modified. Companion document: [MODULE_MATRIX.md](MODULE_MATRIX.md).

Sources inspected (all under `docs/reference/`):

| Source | What it is |
|---|---|
| `PROJECT_TREE.txt` | Mandatory directory structure (801 lines) |
| `Estate_CRM_Professional_Requirements_v1.2.docx` | Functional requirements; plain-text extract in `requirements-extracted.txt` |
| `acredesk-real-estate-crm.zip` | UI/workflow reference app; unpacked to `acredesk-extracted/` |

---

## 1. Current architecture report

### 1.1 The workspace today

`admin/`, `backend/` and `web/` exist as **empty folders**. There are no source files, no `package.json`, no `node_modules`, no git repository and no `.env` files. Consequently the project currently has:

- **Installed dependencies:** none.
- **Routing:** none.
- **API endpoints, models, services, middleware:** none.
- **Reusable UI components:** none.

Everything below describes (a) what the tree *plans* and (b) what the AcreDesk reference *contains*. Nothing in the tree has been built.

### 1.2 What PROJECT_TREE.txt plans

| App | Responsibility | Planned structure |
|---|---|---|
| `admin/` | Internal CRM dashboard for staff (React + Vite + TypeScript) | 18 feature modules (`api/`, `components/`, `hooks/`, `schemas/`, `types/` each), 31 pages, 9 shared `ui/` components, 3 navigation components, 2 chart, 2 form and 1 calendar component, 3 layouts, `lib/` for axios, React Query, session, permissions and Socket.IO, 2 stores, `theme/antdTheme.ts` |
| `backend/` | REST API, business rules, jobs, real-time (Express + JavaScript) | Layered: 24 route files → 23 controllers → 41 services → 24 repositories → 19 Mongoose models. Plus 24 validators, 12 middlewares, 4 policies, 5 helpers, 6 event files, 7 job files, 5 socket files, 8 config files, 6 constants files, 8 utils, 3 db files, test folders |
| `web/` | Public marketing site and customer portal (Next.js App Router) | 18 pages in three route groups — `(marketing)` 8, `(auth)` 4, `(customer)` 6 — plus health route, sitemap, robots, 23 components, 6 feature API modules |
| `docs/` | `ARCHITECTURE_REVIEW.md`, `MODULE_MATRIX.md`, `PHASE_PLAN.md` | This document and its companion fill the first two |

Libraries implied by file names in the tree (nothing is declared yet): axios, TanStack Query, Ant Design, a store library (file naming suggests Zustand), Socket.IO client, Tailwind + PostCSS in `web/`, ESLint flat config in `admin/` and `web/`, BullMQ + Redis, Multer, JWT in `backend/`.

Gaps in the tree's tooling: no ESLint or test-runner config for `backend/`, no test config for `admin/` or `web/`, no seed/fixture script location other than `backend/tests/fixtures/`, no root `package.json` (three independent apps, not a workspace), no Docker or CI files.

### 1.3 What the AcreDesk reference contains

A single Google AI Studio export: one Vite + React 19 single-page app served by one Express process.

| Area | Finding |
|---|---|
| Stack | React 19, Vite 8, Tailwind CSS 4, lucide-react icons, d3 charts, motion animations, xlsx, Express 4, TypeScript run through tsx |
| Backend | One file, `server.ts` (about 2,700 lines), holding all 61 route handlers, business logic and validation inline. `server/auth.ts` (auth helpers) and `server/store.ts` (seed data + JSON persistence) |
| Persistence | `data/crm-db.json`, loaded fully into memory and rewritten on each commit. No database |
| Auth | Custom HMAC-signed token (not JWT), 7-day expiry, no refresh or revocation. scrypt password hashing. Token returned to the browser and kept in `localStorage`, and also set as an HTTP-only cookie |
| Roles | Three: admin, manager, agent. Enforced in Express with `requireRole` plus per-record `canAccessLead` / `canAccessCustomer` |
| Routing (frontend) | None. `App.tsx` switches eight sections with `useState`; no URLs, no deep links, no breadcrumbs |
| Navigation | Collapsible sidebar in three groups: Workspace (Dashboard, Leads Pipeline), Sales & Inventory (Follow-ups & Templates, Calendar & Site Visits, Projects & Units, Customers), Analytics & Admin (Reports, Settings) |
| Real-time | None. Views poll every 15–30 seconds |
| Jobs | None. A follow-up's `autoSend` flag is stored but nothing on the server ever acts on it |
| AI | `@google/genai` is a dependency and a Gemini key is in `.env.example`, but no source file imports it |

Reference API surface (61 handlers): auth (login, logout, signup, me, profile), public settings, lead-capture webhook, dashboard, leads (list, export, import, create, get, update, reassign, archive, restore, bulk assign/status/archive, convert, notes, messages, documents), follow-ups (list, create, update), templates (CRUD), customers (list, get, update, bookings, cancel booking, payments, documents, messages, notes), projects (list, create), properties (create, update), reports, notifications (list, read, read-all), settings (get, assignment mode, design, integrations, statuses, sources), agents (list, create, update).

### 1.4 Reusable UI from the reference

These are design and interaction references to rebuild inside the tree's structure, not files to copy: each is a 200–1,400 line component with data fetching, state and markup mixed together.

| Reference component | Lines | Reuse as | Target in tree |
|---|---|---|---|
| `AppShell.tsx` | 475 | Sidebar groups, header, notification drawer, mobile menu | `components/navigation/*`, `layouts/DashboardLayout.tsx` |
| `lib/theme.ts`, `index.css`, `CustomThemeModal.tsx` | 493 + tokens | Executive Slate / Heritage Sandstone / Midnight Obsidian palettes, accent gradients, CSS variables | `theme/antdTheme.ts`, `styles/index.css` |
| `LoginScreen.tsx` | 307 | Login layout (without demo-account shortcuts) | `pages/auth/LoginPage.tsx`, `layouts/AuthLayout.tsx` |
| `DashboardView.tsx` | 499 | KPI cards, stage funnel, recent activity | `pages/dashboard/OverviewPage.tsx`, `ui/StatCard.tsx`, `charts/*` |
| `LeadsView.tsx` | 1,417 | Filter bar, bulk actions, import/export flow, table | `pages/leads/LeadListPage.tsx`, `LeadImportPage.tsx`, `ui/DataTable.tsx`, `ui/FilterPanel.tsx` |
| `LeadDetailModal.tsx` | 1,256 | Tabs for timeline, messages, private notes, documents, assignment history | `pages/leads/LeadDetailPage.tsx` |
| `FollowUpsView.tsx`, `FollowUpCalendarView.tsx` | 785 + 923 | Task list, template editor, month/week calendar | `pages/follow-ups/FollowUpCalendarPage.tsx`, `components/calendar/FollowUpCalendar.tsx` |
| `ProjectsView.tsx` | 556 | Project cards and unit grid | `pages/projects/*`, `pages/properties/*` |
| `CustomersView.tsx`, `PaymentMilestoneTimeline.tsx` | 1,421 + 288 | Booking detail, instalment timeline, cancellation/refund | `pages/bookings/*`, `pages/payments/*` |
| `ReportsView.tsx`, `AgentPerformanceHeatmap.tsx` | 229 + 335 | Report cards, agent heatmap | `pages/reports/*` |
| `SettingsView.tsx`, `ProfileSettingsModal.tsx` | 1,087 + 545 | Assignment-mode switch, status/source masters, agent admin, integrations panel, profile | `pages/settings/*`, `pages/users/*` |
| `ToastContainer.tsx` | 125 | Toast behaviour | Ant Design `message` / `notification` |

### 1.5 Mock data and demo-only functionality in the reference

None of this may be carried into the product.

| Item | Where | Why it cannot be reused |
|---|---|---|
| JSON file as the database | `server/store.ts`, `data/crm-db.json` | Rule 5. Also loads every record into memory; no pagination, indexes or transactions |
| Seed company data (5 users, 9 leads, 4 projects, 6 units, 2 bookings, 35 activity logs) | `createSeedDatabase()` | Demo data; may only become a clearly labelled dev fixture |
| Shared password `Demo@123` | Seed users, login screen quick-access buttons, default for newly created agents | Hardcoded credential |
| "Simulate Inbound Channel Lead" modal | `DashboardView.tsx` | Fakes a Meta/Google lead by posting to an open endpoint |
| `/api/webhooks/lead-capture` | `server.ts:535` | No signature check, no idempotency, no spam protection; fills in a default budget, project name and city when missing |
| WhatsApp and email "sending" | `server.ts:1398`, `:2145`, auto-welcome at `:301` | Messages are written to history as sent; no provider is ever called. Violates rule 15 |
| Integrations shown as connected | Seed `integrations` (`apiKeyConfigured: true`, `smtpConfigured: true`) | Flags only; no credentials or providers exist |
| Documents as base64 data URLs inside the JSON | `server.ts:1455`, `:2102` | No storage service, no type/size validation; falls back to a fake text file when no content is sent |
| Session token in `localStorage` | `src/lib/api.ts` | Conflicts with rule 16's intent and the requirement for revocable sessions |
| Unauthenticated `/api/settings/public` | `server.ts:513` | Returns every agent's name, email and phone without login |
| Booking marks unit `Sold` immediately | `server.ts:1956` | No availability check, no transaction, no confirmation step; two users can book the same unit |
| Notifications tagged `whatsapp` / `email` | `notifyUsers()` | Channel labels only; in-app rows are the only thing created |

### 1.6 Local environment

| Tool | State |
|---|---|
| Node.js | 20.20.2 (npm 10.8.2), installed via nvm on C: |
| Git | Installed; project is not yet a repository |
| MongoDB | **Not installed** (no `mongod`, no service) |
| Redis | Memurai service is running (Redis-compatible for Windows). Its version must be checked against BullMQ's minimum before relying on it |
| Docker | Not installed |

---

## 7. Integration dependency list

"Needed from you" is what must exist before the integration can be built and tested for real. Until then the feature shows a "not configured" state and never reports success.

| Capability | Provider options (requirements §6) | Phase | Needed from you | Blocks |
|---|---|---|---|---|
| Database | MongoDB Atlas or local MongoDB | 1 | Atlas connection string, or approval to install MongoDB on D: | Everything |
| Queue / scheduler | Redis + BullMQ | 1 | Confirm Memurai is acceptable locally; hosted Redis URL for production | Follow-up reminders, escalations, import jobs |
| Real-time | Socket.IO (self-hosted) | 1 | Nothing | Live notifications, dashboard refresh |
| Transactional email | Resend, Amazon SES or SMTP | 1 for password reset and email verification; 3 for lead email | Provider choice, API key or SMTP credentials, verified sender domain | Forgot/reset password, verification, email follow-ups |
| Spam protection | Cloudflare Turnstile | 1 | Site key and secret | Public enquiry forms |
| File storage | Amazon S3-compatible, optionally Cloudinary | 2 (attachments, property media) | Bucket, region, access keys | Uploads beyond local dev disk |
| WhatsApp | Meta WhatsApp Business Cloud API | 3 | Verified Meta business, phone number ID, access token, webhook verify token, approved templates | WhatsApp send/receive, delivery status |
| Meta Lead Ads | Meta Graph API webhooks | 3 | App with `leads_retrieval`, page access token, app secret | Facebook/Instagram lead capture |
| Google Ads lead forms | Google Ads webhook | 3, optional | Webhook key | Google lead capture |
| Maps | Google Maps Platform | 3 | Browser-restricted key and server key | Project map, geocoding |
| Email inbox sync | Gmail API or Microsoft Graph | Optional, unconfirmed | Decision first | Two-way email inbox |
| Payment gateway | Razorpay or Cashfree | Optional, later | Decision first | Online collection (tracking works without it) |
| Analytics, monitoring | GA4, Clarity, Sentry | Optional | IDs / DSN | Nothing functional |
| Hosting, domain, SSL | Render / Vercel / AWS, Cloudflare | Deployment | Accounts | Production launch |

Cross-cutting requirements for every provider: secrets only in backend environment variables, one adapter per capability so providers can be swapped, verified webhook signatures, idempotent handlers, stored provider message IDs, consent and opt-out checks before sending.

---

## 8. Risk and conflict report

### 8.1 Conflicts between the three sources

| # | Conflict | Detail | Recommended resolution |
|---|---|---|---|
| C1 | Frontend language and framework | Requirements §7.1 say React + Vite + **JavaScript** for dashboard *and* public website. Master instructions and the tree say **TypeScript** admin and **Next.js** web | Follow the master instructions and tree |
| C2 | Admin UI library | Tree has `theme/antdTheme.ts` (Ant Design). Reference is Tailwind 4 + lucide with CSS variables. Requirements say Bootstrap or Tailwind | Ant Design in `admin/`, themed with the reference's three palettes and teal accent; Tailwind in `web/` as the tree already implies |
| C3 | Phase 1 features with no home in the tree | Website templates/theme/content, lead assignment (mode, rules, unassigned queue), Kanban pipeline, lead source and stage masters, message templates, duplicate review/merge, branches | Approve the additions listed in MODULE_MATRIX §3 before Phase 1 starts (rule 1) |
| C4 | Tree contains later-phase modules | `companies` module, `SuperAdminLayout`, `company-status.middleware` are Phase 5 SaaS; bookings, payments, projects, properties, site-visits are Phase 2 | Keep the files in the tree; build each in its phase. Create the `Company` model in Phase 1 as the tenant anchor with one seeded company, no super-admin UI |
| C5 | Customer portal | Tree and master instructions include a customer login, registration and dashboard in `web/`. The requirements document never describes one and assigns it no phase | Needs your decision on phase and scope; recommended after Phase 2, since it only shows bookings, visits and enquiries |
| C6 | "Customer" concept | The reference converts a won lead into a separate Customer and hangs bookings and payments off it. The tree has no admin customers module; `customer.*` in the backend is the portal | Bookings link to the lead; `customer-profile` holds the portal identity. No separate admin Customers screen |
| C7 | Role model | Requirements define six roles; the reference has three | Six system roles from `constants/roles.js`, permission-based checks rather than role-name checks |
| C8 | Status vocabularies | Reference has 7 stages, no priority field, units `Available/Reserved/Sold`, payments without `Refunded`, bookings `Active/Cancelled` | Use requirements §5: 10 default stages, Hot/Warm/Cold priority, five property states, five payment states, five visit states, each a separate field |
| C9 | Site visits | Reference models a site visit as a follow-up with `taskType: 'site_visit'` | Separate `SiteVisit` model as in the tree |
| C10 | Real-time | Reference polls; instructions require Socket.IO | Socket.IO with authenticated, company-scoped rooms |

### 8.2 Overlapping files inside the tree

The tree lists several files with near-identical names. They are not duplicates yet (nothing exists), but each needs one fixed responsibility on day one or duplicate logic will follow. Proposed split:

| Files | Proposed single responsibility |
|---|---|
| `auth.service` / `authentication.service` / `authorization.service` | `auth` = use-case orchestration called by the controller (login, logout, forgot/reset); `authentication` = credential and token verification; `authorization` = permission resolution for a user |
| `session.service` / `refresh-token.service` / `login-history.service` | `refresh-token` = issue, rotate, revoke tokens; `session` = list and revoke a user's active sessions (uses refresh-token); `login-history` = append-only login records |
| `audit.service` / `audit-logs.service` | `audit` = write API used by all other services; `audit-logs` = read/query for the Audit Logs screen |
| `dashboard.service` / `dashboard-aggregation.service` | `dashboard` = permission scoping and response shape; `dashboard-aggregation` = Mongo pipelines |
| `notifications.service` / `notification-delivery.service` | `notifications` = in-app records and preferences; `notification-delivery` = dispatch to socket, email, WhatsApp adapters |
| `bookings.service` / `booking-reservation.service` | `bookings` = CRUD and lifecycle; `booking-reservation` = the transactional unit lock |
| `payments.service` / `installment.service` / `payment-reconciliation.service` / `receipt.service` | records / schedule generation / overdue and balance recalculation / receipt documents |
| `files.service` / `storage.service` | `files` = file-asset metadata and access checks; `storage` = provider adapter |
| `config/logger.js` / `utils/logger.js` | `config/logger` builds the logger; `utils/logger` re-exports it for application code |
| `config/queue.js` / `jobs/index.js` / `jobs/queue.worker.js` | connection and queue definitions / job registration / worker process entry |
| `admin/src/types/auth.types.ts` / `features/auth/types/auth.types.ts` | shared session and permission types / request and response types for auth endpoints |
| `admin/src/lib/auth/session.ts`, `accessToken.ts`, `store/auth.store.ts` | refresh flow / in-memory access token / reactive user state |
| `permission.middleware` / `ownership.middleware` / `policies/*` / `helpers/permissions.helper` / `permissions/can.ts` | "has permission X" gate / "may touch this record" gate / record-level rules / shared matching helper / frontend mirror for hiding UI only |

### 8.3 Risks

| # | Risk | Impact | Mitigation |
|---|---|---|---|
| R1 | MongoDB is not installed | Phase 1 cannot meet "database persistence works" | Install MongoDB on D: or supply an Atlas URI before Phase 1 |
| R2 | Booking safety needs transactions | Mongo transactions require a replica set; a plain standalone `mongod` does not support them | Atlas (replica set by default), or run local Mongo as a single-node replica set |
| R3 | No email provider | Forgot-password, reset and email verification are Phase 1 and cannot be completed honestly without one | Pick the provider before Phase 1, or accept those screens as "not configured" until credentials arrive |
| R4 | Phase 1 is large | Auth, roles, dashboard, website templates, enquiry forms, leads, assignment, follow-ups, teams, import/export, timeline | Split Phase 1 into sub-phases (proposed in MODULE_MATRIX §1) |
| R5 | Copying reference code | Its components fetch whole datasets, have no routing and depend on its API shapes | Rebuild against the tree's structure; reuse only layout, tokens and interaction patterns |
| R6 | Tenant leakage | Every query, export, file, job and socket event must be company-scoped even with one company | `tenant.middleware` + `tenant-scope.helper` applied in repositories; tenancy tests in `tests/integration/tenancy` from Phase 1 |
| R7 | Reminder duplication | "Due reminders do not execute twice" is an acceptance criterion | BullMQ job IDs derived from follow-up ID + due time; re-check state inside the worker |
| R8 | Website template scope is undefined | "Three templates" with shared content could mean anything from three colour themes to three full page layouts | Confirm before building; recommended: three layout variants of the same sections, driven by one content record |
| R9 | `xlsx` package | The reference uses `xlsx@0.18.5` from npm, which carries published security advisories | Choose a maintained library for import/export |
| R10 | Open decisions in requirements §10.2 | Nine business rules unconfirmed (Won milestone, lead sharing, assignment eligibility, etc.) | Proceed on the document's recommended baselines unless you say otherwise |
| R11 | Six roles vs agent-only visibility | Telecaller ("permitted lead fields") implies field-level restrictions | Phase 1: record-level scope plus masked contact fields for restricted roles; full field-level rules later |
| R12 | Memurai compatibility | BullMQ needs a recent Redis API level | Verify the installed version at the start of Phase 1 |

### 8.4 Decisions needed before Phase 1

1. Approve the tree additions in MODULE_MATRIX §3.
2. MongoDB: Atlas URI or local install on D:.
3. Email provider for password reset and verification.
4. Customer portal: which phase.
5. Website templates: meaning of "three templates" (R8).
6. Confirm Ant Design for `admin/` (C2).
