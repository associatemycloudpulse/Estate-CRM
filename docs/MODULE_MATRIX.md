# Estate CRM — Module Matrix

Inspection date: 2026-11-16. Companion to [ARCHITECTURE_REVIEW.md](ARCHITECTURE_REVIEW.md).

**How to read status.** No file in the tree has been created yet, so every row is "not built". The columns record where each module stands on paper:

- **In tree** — PROJECT_TREE.txt already has files for it.
- **Partial** — some layers are in the tree, others are missing.
- **Not in tree** — no files planned; adding them needs approval.
- **Reference** — what the AcreDesk app offers as a UI/workflow pattern: Good, Partial, or None.

Phases follow requirements §9.

> **Update (Part 13):** communications, message templates, integrations, webhooks, delivery logs and notification preferences are now built. Rows 12 and 26 to 29 and the related model, route and page tables below reflect that. How they work, and how to set them up, is in [COMMUNICATIONS.md](COMMUNICATIONS.md). Other rows keep their original wording.

---

## 1. Module-by-module implementation matrix

| # | Module (requirement) | Phase | Backend in tree | Admin in tree | Web in tree | Reference | Main gap |
|---|---|---|---|---|---|---|---|
| 1 | Authentication, sessions (§3, §8) | 1 | In tree | In tree (3 pages) | — | Partial | Email verification has no page or endpoint file; needs email provider |
| 2 | Users / agents (§3, B.5) | 1 | In tree | In tree (2 pages) | — | Partial | Availability, capacity, territory fields to be designed |
| 3 | Roles & permissions (§3) | 1 | In tree | In tree (1 page) | — | None (3 fixed roles) | — |
| 4 | Teams (B.5) | 1 | In tree | In tree (1 page) | — | None | Branches have no model or screen |
| 5 | Company / tenant anchor (§2) | 1 model, 5 UI | In tree | In tree (Phase 5 page) | — | None | — |
| 6 | Company settings (§4.12) | 1 | In tree | In tree (2 pages) | — | Good | Lead source/stage masters, custom fields, assignment config not separated |
| 7 | Leads (§4.3) | 1 | In tree | In tree (4 pages) | — | Good | Duplicate review/merge screen and endpoint files; tags; priority |
| 8 | Lead activity timeline (§4.3) | 1 | In tree | In tree (feature only, shown in lead detail) | — | Good | — |
| 9 | Lead assignment (§4.5) | 1 | Partial (`lead-assignment.service` only) | Not in tree | — | Partial (mode toggle, round-robin) | No controller, route, validator, model for assignment history or rules; no Unassigned Queue page |
| 10 | Pipeline / Kanban (§4.8) | 1 basic, 2 configurable | Partial (`constants/lead-status.js`) | Not in tree | — | Partial (status master, no Kanban) | No Kanban page; no stage master model |
| 11 | Follow-ups & tasks (§4.6) | 1 | In tree (incl. reminder job) | In tree (1 calendar page) | — | Good | No list page (today / upcoming / overdue / completed) |
| 12 | Notifications, in-app (§4.12) | 1 | In tree (incl. socket, delivery job, per-user preferences) | In tree (page + preferences card on Profile settings) | In tree (customer page) | Good | Built in Part 13; see [COMMUNICATIONS.md](COMMUNICATIONS.md) |
| 13 | Dashboard (§4.2, B.1) | 1 | In tree | In tree (1 page) | — | Good | — |
| 14 | Reports & export (§4.12) | 1 basic, 4 advanced | In tree (incl. export job) | In tree (2 pages) | — | Partial | — |
| 15 | Audit logs (§8, B.11) | 1 | In tree | In tree (1 page) | — | Partial (activity log only) | — |
| 16 | Lead import/export (§4.3) | 1 | In tree (service, validator, job) | In tree (1 page) | — | Good | — |
| 17 | Public enquiry forms (§4.1) | 1 | In tree (`public.*`) | — | In tree (3 forms, contact, schedule-visit) | None (open webhook only) | Spam protection adapter |
| 18 | Website templates, theme, shared content (§4.1) | 1 | Not in tree | Not in tree | Partial (pages exist, no template system) | Partial (CRM theme switcher only) | No content model, API, admin editor or template variants |
| 19 | Files / attachments (§4.7) | 1 local, 2 cloud | In tree | Shown inside lead/property pages | — | Partial (base64 in JSON) | — |
| 20 | Projects (§4.9, B.3) | 2 | In tree | In tree (2 pages) | In tree (2 pages) | Partial | — |
| 21 | Property inventory (§4.9) | 2 | In tree | In tree (2 pages) | In tree (2 pages) | Partial | Price history has no model |
| 22 | Site visits (§4.10) | 2 | In tree | In tree (1 page) | In tree (form + customer page) | Partial (as follow-up type) | — |
| 23 | Bookings & deals (§4.11, B.6) | 2 | In tree (incl. reservation service, expiry job) | In tree (2 pages) | In tree (customer page) | Good | — |
| 24 | Payments & instalments (§4.11) | 2 | In tree | In tree (2 pages) | — | Good | — |
| 25 | Customer portal (tree only) | Undecided | In tree (`customer.*`, `customer-auth.*`) | — | In tree (4 auth + 6 portal pages) | None | Not described in the requirements |
| 26 | Communications: WhatsApp, email, history (§4.7) | 3 | In tree (`communications.*`, `delivery.service`, retry job, WhatsApp/Resend/SMTP senders, webhooks) | In tree (inbox page, message panel on the lead) | — | Partial (simulated) | Inbound mailbox sync (separate capability, not built); see [COMMUNICATIONS.md](COMMUNICATIONS.md) |
| 27 | Message templates (§4.6, §4.7) | 1 for stored templates, 3 for sending | In tree (incl. WhatsApp approval status) | In tree (page, status badge, Check status) | — | Good | — |
| 28 | Integrations settings (§6) | 3 | In tree (`integrations.*`, `providers/`, encrypted credentials, environment override) | In tree (Providers, Delivery log, Webhook events, Usage tabs) | — | Partial (flags only) | — |
| 29 | Lead-capture webhooks: Meta, Google (§4.4) | 3 | In tree (`webhooks.*`: WhatsApp, Resend email, Meta, Google; signature, replay and duplicate checks) | — | — | None | — |
| 30 | Campaigns / UTM attribution (§4.4, B.7) | 1 capture fields on lead, 3–4 reports | In tree (`campaigns/`: models, runner, reports, unsubscribe, HTML sanitising) | In tree (list, editor, detail with delivery, failure and attribution report; email editor) | — | Good | Built in Part 14; see [COMMUNICATIONS.md](COMMUNICATIONS.md) section 10c. Campaign revenue is shown on the campaign page, not yet on the Reports page |
| 31 | Consent and opt-out (§8) | 1 fields, 3 enforcement | In tree (checked before every send, re-checked at send time for campaigns; WhatsApp STOP; email unsubscribe link) | — | — | Good | — |
| 32 | Automation rules & history (B.8) | 4 | In tree (`automation/`: AutomationRule, AutomationExecution, event hook, engine, actions, jobs) | In tree (rules, editor with preview and test mode, run history, failures) | — | Good | Built in Part 16. Queue is MongoDB-based like the reminder engine (no Redis). Super Admin can switch the Automation module off, which also stops rules running |
| 33 | Lead scoring (B.9) | 4 | In tree (`scoring/`; result stored only on `lead.score`, weights in `companySettings.scoring`) | In tree (score card on the lead, scoring settings) | — | Good | Built in Part 16. Advisory: never changes stage or Hot/Warm/Cold |
| 34 | Smart property matching (B.3) | 4 | In tree (`matching/`; computed live, nothing stored) | In tree (matching properties card on the lead) | — | Good | Built in Part 16. Never reserves a unit |
| 36 | Settings, attachments and audit (Part 17) | 1 | In tree: company profile (address, logo, date format), branches, CRM options (priority, property type and task type labels), custom fields, team coverage, private storage (local or S3-compatible), attachments for leads, customers, bookings, payments, site visits, projects, properties, sensitive-file permission, audit export, consent history, Super Admin platform controls | In tree: Settings tabs, Files & storage, document panels, audit export, consent history | — | Good | Built in Part 17. Backup and restore: [BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md) |
| 35 | Marketing attribution reports (B.7) | 4 | Not in tree | Not in tree | — | None | Deferred |
| 36 | SaaS: super-admin, subscriptions, billing | 5 | Partial (`companies.*`) | Partial (`CompaniesPage`, `SuperAdminLayout`) | — | None | Deferred |

### Suggested split of Phase 1

Phase 1 covers rows 1–19. Proposed order, each independently testable:

| Step | Scope |
|---|---|
| 1A Foundation | Scaffold the three apps per the tree, config, DB connection, error handling, logging, design system, layouts, routing shell |
| 1B Access | Auth, sessions, users, roles/permissions, teams, company + settings, audit writes |
| 1C Leads core | Lead CRUD, search/filter/pagination, timeline, notes, attachments, sources/stages/priority, duplicates |
| 1D Assignment | Mode switch, unassigned queue, manual assign/reassign, automatic rules, history |
| 1E Follow-ups | Tasks, calendar and list, reminder jobs, escalation, in-app notifications over Socket.IO |
| 1F Insight | Dashboard, basic reports, CSV/Excel import and export, audit log screen |
| 1G Website | Public pages, enquiry forms creating leads, templates/theme/shared content |

---

## 2. Requirement-to-file mapping

Paths are from PROJECT_TREE.txt. `*` means the module's set of `routes / controller / service / repository / validator` files with that name. **(new)** marks a file that is not in the tree and needs approval.

| Requirement | Backend | Admin | Web |
|---|---|---|---|
| §3 Login, logout, refresh, password reset | `auth.*`, `authentication.service`, `refresh-token.*`, `session.service`, `sessions.*`, `login-history.*`, `auth.middleware`, `rate-limit.middleware`, `config/jwt.js`, `utils/crypto.js`, models `user`, `refresh-token`, `login-history` | `features/auth`, `pages/auth/*`, `lib/auth/*`, `store/auth.store.ts`, `layouts/AuthLayout.tsx` | — |
| §3 Roles and permissions | `roles.*`, `authorization.service`, `permission.middleware`, `ownership.middleware`, `policies/*`, `helpers/permissions.helper`, `constants/roles.js`, `constants/permissions.js`, model `role` | `features/roles`, `pages/roles/RolesAndPermissionsPage.tsx`, `lib/permissions/*`, `hooks/usePermissions.ts`, `pages/errors/ForbiddenPage.tsx` | — |
| B.5 Agents, teams | `users.*`, `teams.*`, `events/team.events`, `sockets/team-activity.socket`, models `user`, `team` | `features/users`, `features/teams`, `pages/users/*`, `pages/teams/TeamsPage.tsx` | — |
| §2 Tenant readiness | `tenant.middleware`, `tenant.service`, `helpers/tenant-scope.helper`, `policies/tenant.policy`, `company-status.middleware`, `companies.*`, model `company` | `features/companies`, `pages/companies/CompaniesPage.tsx`, `layouts/SuperAdminLayout.tsx` | — |
| §4.12 Settings | `settings.*`, `company-settings.repository`, model `company-settings` | `features/settings`, `pages/settings/*` | — |
| §4.3 Leads | `leads.*`, `search.service`, `helpers/lead-dedup.helper`, `policies/lead.policy`, `events/lead.events`, `constants/lead-status.js`, model `lead` | `features/leads`, `pages/leads/*` | — |
| §4.3 Timeline, notes | `lead-activities.*`, model `lead-activity` | `features/lead-activities` | — |
| §4.3 Import / export | `lead-import.service`, `lead-import.validator`, `jobs/lead-import.job`, `report-export.service`, `jobs/report-export.job`, `upload.middleware` | `pages/leads/LeadImportPage.tsx`, `lib/utils/export.ts` | — |
| §4.3 Duplicate merge | `helpers/lead-dedup.helper` (endpoints inside `leads.*`) | **(new)** merge dialog component under `features/leads/components` (folder exists) | — |
| §4.5 Assignment | `lead-assignment.service`; **(new)** `lead-assignment.routes / controller / validator / repository`, model `lead-assignment`, model `assignment-rule` | **(new)** `features/lead-assignment`, `pages/leads/LeadAssignmentPage.tsx` | — |
| §4.8 Pipeline | endpoints inside `leads.*`; **(new)** stage master inside `company-settings` or model `pipeline-stage` | **(new)** `pages/leads/LeadPipelinePage.tsx` | — |
| §4.6 Follow-ups | `follow-ups.*`, `follow-up-reminder.service`, `jobs/follow-up-reminder.job`, `events/follow-up.events`, `idempotency.middleware`, model `follow-up` | `features/follow-ups`, `pages/follow-ups/FollowUpCalendarPage.tsx`, `components/calendar/FollowUpCalendar.tsx`; **(new)** `pages/follow-ups/FollowUpsPage.tsx` | — |
| §4.12 Notifications | `notifications.*`, `notification-delivery.service`, `jobs/notification-delivery.job`, `sockets/*`, `config/socket.js`, `constants/events.js`, `events/event-bus.js`, model `notification` | `features/notifications`, `pages/notifications/NotificationsPage.tsx`, `lib/realtime/socketClient.ts` | `(customer)/dashboard/notifications` |
| §4.2 Dashboard | `dashboard.*`, `dashboard-aggregation.service`, `sockets/dashboard.socket` | `features/dashboard`, `pages/dashboard/OverviewPage.tsx`, `components/charts/*`, `ui/StatCard.tsx` | — |
| §4.12 Reports | `reports.*`, `report-export.service`, `jobs/report-export.job` | `features/reports`, `pages/reports/*`, `components/forms/DateRangePicker.tsx` | — |
| §8 Audit | `audit.service`, `audit-logs.*`, `request-logger.middleware`, `utils/request-context.js`, model `audit-log` | `features/audit-logs`, `pages/audit-logs/AuditLogsPage.tsx` | — |
| §4.1 Enquiry forms | `public.*`, `rate-limit.middleware` | — | `components/forms/*`, `features/enquiries`, `(marketing)/contact`, `(marketing)/schedule-site-visit` |
| §4.1 Templates, theme, content | **(new)** `website.routes / controller / service / repository / validator`, model `website-content` | **(new)** `features/website`, `pages/website/WebsiteSettingsPage.tsx` | `(marketing)/*`, `components/layout/*`; **(new)** `components/templates/*` |
| §4.7 Files | `files.*`, `storage.service`, `config/storage.js`, `helpers/file-validation.helper`, `upload.middleware`, model `file-asset` | used within lead, project, property pages | — |
| §4.9 Projects, properties | `projects.*`, `properties.*`, `policies/property.policy`, `constants/property-status.js`, `helpers/money.helper`, models `project`, `property`; **(new)** price history (embedded array or model) | `features/projects`, `features/properties`, `pages/projects/*`, `pages/properties/*` | `(marketing)/projects/*`, `(marketing)/properties/*`, `components/project/*`, `components/property/*` |
| §4.10 Site visits | `site-visits.*`, model `site-visit` | `features/site-visits`, `pages/site-visits/SiteVisitsPage.tsx` | `features/site-visits`, `SiteVisitForm.tsx`, `(customer)/dashboard/site-visits` |
| §4.11 Bookings | `bookings.*`, `booking-reservation.*`, `policies/booking.policy`, `events/booking.events`, `jobs/booking-expiry.job`, `db/transactions.js`, `constants/booking-status.js`, model `booking` | `features/bookings`, `pages/bookings/*` | `(customer)/dashboard/bookings` |
| §4.11 Payments | `payments.*`, `installment.service`, `payment-reconciliation.service`, `receipt.service`, `events/payment.events`, model `payment` | `features/payments`, `pages/payments/*` | — |
| Customer portal | `customer.*`, `customer-auth.*`, model `customer-profile` | — | `(auth)/*`, `(customer)/*`, `features/auth`, `features/customer`, `providers/AuthProvider.tsx`, `lib/auth/session.ts` |
| §4.7 Communications | **(new)** `communications.*`, `message-templates.*`, `webhooks.routes / controller`, `providers/whatsapp`, `providers/email`, models `communication`, `message-template` | **(new)** `features/communications`, `pages/communications/InboxPage.tsx`, `TemplatesPage.tsx` | — |
| §6 Integrations | **(new)** `integrations.*`, model `integration` | **(new)** `pages/settings/IntegrationsPage.tsx` | — |

---

## 3. Missing feature list

Everything is unbuilt. This list is narrower: what the requirements call for that **the tree has no files for**, so it would be forgotten if the tree were followed literally.

### Needed in Phase 1 — approval required to add

| # | Missing | Proposed addition |
|---|---|---|
| M1 | Lead assignment API and screen | Backend `lead-assignment` route/controller/validator/repository, models `lead-assignment` and `assignment-rule`; admin `features/lead-assignment` and `LeadAssignmentPage` (mode switch, rules, unassigned queue, history) |
| M2 | Kanban pipeline | Admin `LeadPipelinePage`; stage-change endpoint lives in `leads.*` |
| M3 | Lead source and pipeline stage masters | Store inside `company-settings` (no new model) with endpoints in `settings.*` |
| M4 | Follow-up list view | Admin `FollowUpsPage` beside the calendar page |
| M5 | Website templates, theme and shared content | Backend `website.*` + model `website-content`; admin `features/website` + `WebsiteSettingsPage`; web `components/templates/*` |
| M6 | Message templates (stored, reusable) | Backend `message-templates.*` + model; admin `TemplatesPage` |
| M7 | Duplicate review and merge | Endpoints in `leads.*`; dialog in `features/leads/components` (no new folders) |
| M8 | Branches | Embedded list on `company` (no new model) with fields on `user` and `team` |
| M9 | Email verification | Endpoints in `auth.*`; admin `VerifyEmailPage` |
| M10 | Provider adapter layer | Backend `src/providers/` (email first; WhatsApp, storage, maps, spam later) |
| M11 | Dev seed script | `backend/tests/fixtures/` holds data; a `backend/scripts/seed.js` runner is not in the tree |
| M12 | Backend lint and test config, admin/web test config | `backend/eslint.config.mjs`, test runner configs |
| M13 | Notification preferences | Endpoints in `notifications.*`; section on `ProfileSettingsPage` (no new files) |
| M14 | Consent / opt-out and UTM fields | Fields on `lead` model (no new files) |

### Needed in later phases

| Phase | Missing from tree |
|---|---|
| 2 | Property price history; site-visit calendar view; booking document verification fields |
| 3 | Communications module and inbox, webhook routes with signature verification (WhatsApp, Meta, Google), integrations settings, campaign model |
| 4 | Automation rules and execution history, lead scoring configuration, property matching, marketing attribution reports |
| 5 | Subscription and billing, tenant onboarding |

### Explicitly out of scope unless separately approved

SMS, telephony and click-to-call, website chat, Messenger and Instagram messaging, live payment gateway, full email inbox sync, native mobile app, accounting.

---

## 4. Database collection plan

> This table is the first-pass summary. The full field-level design is in [DATA_ARCHITECTURE.md](DATA_ARCHITECTURE.md), which supersedes it where they differ (lead sources and branches became their own collections; communications split into conversations and messages).

All collections carry `companyId` (indexed, first key of compound indexes), `createdAt`, `updatedAt`. Soft delete via `archivedAt` where records must be preserved.

| Collection | Model file | Phase | Purpose and key fields | Key indexes |
|---|---|---|---|---|
| companies | `company.model` | 1 | Tenant anchor: name, status, branches[] | `slug` unique |
| companySettings | `company-settings.model` | 1 | One per company: profile, currency, timezone, theme, assignment mode, lead sources[], pipeline stages[], custom fields[], notification defaults | `companyId` unique |
| users | `user.model` | 1 | Identity, password hash, role, team, branch, active, verification state, availability, capacity, territories | `companyId+email` unique, `companyId+role+active` |
| roles | `role.model` | 1 | Name, system flag, permissions[] | `companyId+name` unique |
| teams | `team.model` | 1 | Name, manager, members, branch, projects | `companyId+name` unique |
| refreshTokens | `refresh-token.model` | 1 | Hashed token, family, device, expiry, revokedAt | `tokenHash` unique, TTL on `expiresAt` |
| loginHistory | `login-history.model` | 1 | User, IP, agent, outcome | `userId+createdAt` |
| leads | `lead.model` | 1 | Lead ID, name, normalized phone, email, location, requirement, budget range, source, UTM/campaign, stage, priority, owner, team, tags, lastContactedAt, nextFollowUpAt, lost reason, consent, mergedInto, archivedAt | `companyId+leadCode` unique, `companyId+phoneNormalized`, `companyId+email`, `companyId+stage`, `companyId+assignedTo+stage`, `companyId+source`, `companyId+createdAt`, text index on name |
| leadActivities | `lead-activity.model` | 1 | Lead, type (note, call, stage change, assignment, task, visit, message), visibility (private/customer), actor, before/after | `leadId+createdAt` |
| leadAssignments | **new** `lead-assignment.model` | 1 | Lead, from, to, assigned by, mode, reason | `leadId+createdAt`, `toUserId+createdAt` |
| assignmentRules | **new** `assignment-rule.model` | 1 | Strategy, conditions, eligible users/teams, order, active, round-robin cursor | `companyId+active+order` |
| followUps | `follow-up.model` | 1 | Lead/project/booking link, type, due, owner, priority, status, outcome, reschedule history, reminder job key, escalation count | `companyId+ownerId+status+dueAt`, `leadId` |
| notifications | `notification.model` | 1 | Recipient, type, entity link, readAt | `userId+readAt+createdAt` |
| auditLogs | `audit-log.model` | 1 | Actor, action, entity, before/after, IP; append-only | `companyId+createdAt`, `entityType+entityId` |
| fileAssets | `file-asset.model` | 1 | Owner entity, storage key, mime, size, category, uploader | `entityType+entityId` |
| messageTemplates | **new** `message-template.model` | 1 | Channel, name, subject, body, variables, provider template ID | `companyId+channel+name` unique |
| websiteContent | **new** `website-content.model` | 1 | Active template, theme colours, shared sections (hero, about, contact, SEO) | `companyId` unique |
| projects | `project.model` | 2 | Name, slug, address, geo, developer, RERA, amenities, lifecycle status, completion date, media | `companyId+slug` unique, `companyId+status` |
| properties | `property.model` | 2 | Project, unit no, type, area, floor, facing, price, price history[], status, media, public flag | `projectId+unitNumber` unique, `companyId+status+type+price` |
| siteVisits | `site-visit.model` | 2 | Lead, project/property, time, meeting point, agent, status, feedback, reschedule history | `companyId+agentId+scheduledAt`, `leadId` |
| bookings | `booking.model` | 2 | Lead, customer profile, property, booking date, agreed price, discount, booking amount, status, deal stage, closure date, verification, cancellation and refund approval | `companyId+status`; partial unique on `propertyId` for active statuses |
| payments | `payment.model` | 2 | Booking, instalment title, amount, paid amount, due date, paid date, mode, reference, status | `bookingId+dueDate`, `companyId+status+dueDate` |
| customerProfiles | `customer-profile.model` | With portal | Portal identity linked to lead(s) | `companyId+phoneNormalized` unique |
| communications | `communication.model` | 3 | Lead, channel, direction, body, template, provider message ID, delivery state (`queued, sent, delivered, read, failed, bounced, simulated, received`), error, attempts, next retry, unconfirmed flag, resends | `leadId+createdAt`, `providerMessageId` unique partial, `status+nextRetryAt` |
| deliveryLogs | `delivery-log.model` | 3 | Every attempt, retry, provider acceptance and provider report: event, source, attempt, provider message ID, error code; kept 180 days | `companyId+createdAt`, `companyId+event+createdAt` |
| notificationPreferences | `notification-preference.model` | 3 | Per user: notification groups switched off | `companyId+userId` unique |
| integrations (ProviderConfiguration) | `integration.model` | 3 | Provider, non-secret config, encrypted credentials, status, account info from the last test | `companyId+provider` unique |
| campaigns | **new** | 3 | Source, campaign/ad set/ad IDs, spend | `companyId+externalId` |
| webhookEvents | `webhook-event.model` | 3 | Provider event ID for idempotency, result (`received, processed, failed, rejected`), reason, tries, repeats ignored, body hash; kept 30 days | `provider+eventId` unique, `companyId+createdAt`, TTL |
| automationRules, automationRuns | **new** | 4 | Rule definition; execution history | — |
| subscriptions | **new** | 5 | SaaS billing | — |

Suggested collections in requirements §7.3 that are folded into others rather than created: `permissions` (constants + `roles.permissions[]`), `leadSources` and pipeline stages (`companySettings`), `branches` (`companies.branches[]`), `tasks` (`followUps` with a `type`).

---

## 5. API module plan

Base path `/api/v1`. Every authenticated route passes `auth` → `tenant` → `permission` → `validate`; record-level routes add `ownership`. List endpoints are paginated and filtered on the server. Mutations write audit entries.

| Module | Route file | Phase | Representative endpoints |
|---|---|---|---|
| Health | `health.routes` | 1 | `GET /health` |
| Auth | `auth.routes` | 1 | `POST /auth/login`, `/logout`, `/refresh`, `/forgot-password`, `/reset-password`, `/verify-email`; `GET /auth/me` |
| Sessions | `sessions.routes` | 1 | `GET /sessions`, `DELETE /sessions/:id`, `GET /sessions/login-history` |
| Users | `users.routes` | 1 | CRUD, `PATCH /users/:id/status`, `/availability`, `GET /users/:id/workload` |
| Roles | `roles.routes` | 1 | CRUD, `GET /roles/permissions` |
| Teams | `teams.routes` | 1 | CRUD, members add/remove |
| Settings | `settings.routes` | 1 | company profile, lead sources, pipeline stages, assignment mode, theme, notification defaults, own profile |
| Leads | `leads.routes` | 1 | list/search, create, get, update, `PATCH /leads/:id/stage`, archive/restore, bulk update, `GET /leads/duplicates`, `POST /leads/merge`, import, export |
| Lead activities | `lead-activities.routes` | 1 | `GET /leads/:id/activities`, `POST /leads/:id/notes` |
| Lead assignment | **new** `lead-assignment.routes` | 1 | `GET /assignment/unassigned`, `POST /assignment/assign`, `/reassign`, `/bulk`, rules CRUD, `GET /leads/:id/assignments` |
| Follow-ups | `follow-ups.routes` | 1 | list (today/upcoming/overdue/completed), calendar range, create, complete, reschedule, cancel |
| Notifications | `notifications.routes` | 1 | list, unread count, mark read, read all, preferences (`GET`/`PUT /notifications/preferences`) |
| Dashboard | `dashboard.routes` | 1 | `GET /dashboard/summary`, `/trends`, `/pipeline`, `/follow-ups` |
| Reports | `reports.routes` | 1 basic | lead growth, source, agent, team, conversion, lost reasons, overdue follow-ups; `GET /reports/summary`, `/agents` (CSV), `/insights` (revenue per day or month, follow-up activity by weekday and time, target achievement, leads by city; revenue is `null` without `payment:view`) |
| Audit logs | `audit-logs.routes` | 1 | list with filters, get |
| Files | `files.routes` | 1 | upload, signed download, delete |
| Message templates | **new** `message-templates.routes` | 1 | CRUD, preview with variables |
| Website | **new** `website.routes` | 1 | get/update content, select template, theme |
| Public (no auth) | `public.routes` | 1 | `POST /public/enquiries`, `GET /public/site-config`; Phase 2: public projects, properties, site-visit request |
| Projects | `projects.routes` | 2 | CRUD, media, status |
| Properties | `properties.routes` | 2 | CRUD, search, status change, price history, media |
| Site visits | `site-visits.routes` | 2 | schedule, confirm, reschedule, cancel, complete with feedback, no-show |
| Bookings | `bookings.routes` | 2 | reserve, confirm, cancel, refund approval, summary |
| Payments | `payments.routes` | 2 | instalment schedule, record payment, list overdue, receipt |
| Customer portal | `customer.routes` | With portal | register, login, profile, own enquiries, visits, bookings, notifications |
| Companies | `companies.routes` | 5 | super-admin tenant management |
| Communications | `communications.routes` | 3 | send WhatsApp/email, history per lead, inbox, resend a failed message, templates CRUD, check a template's WhatsApp status |
| Webhooks | `webhooks.routes` | 3 | WhatsApp statuses, messages and template status; Resend email reports (bounce, complaint); Meta Lead Ads; Google lead forms |
| Integrations | `integrations.routes` | 3 | provider config, connection test, test message, usage, delivery log, webhook events |
| Automation | **new** | 4 | rules CRUD, preview, runs |

Socket.IO namespaces (authenticated, company-scoped rooms): notifications (user room), dashboard (company and team rooms), team activity (manager rooms).

Reference endpoints deliberately **not** carried over: `/api/auth/signup` (staff are created by admins), the open `/api/webhooks/lead-capture`, unauthenticated `/api/settings/public` in its current form, and customer-nested booking and payment routes.

---

## 6. UI screen inventory

### Admin (`admin/`) — 31 pages in tree, 9 proposed

| Nav group | Screen | Page file | In tree | Phase | Reference pattern |
|---|---|---|---|---|---|
| Auth | Login | `auth/LoginPage` | Yes | 1 | LoginScreen |
| Auth | Forgot password | `auth/ForgotPasswordPage` | Yes | 1 | — |
| Auth | Reset password | `auth/ResetPasswordPage` | Yes | 1 | — |
| Auth | Verify email | `auth/VerifyEmailPage` | **No** | 1 | — |
| Main | Dashboard | `dashboard/OverviewPage` | Yes | 1 | DashboardView |
| Main | Leads list | `leads/LeadListPage` | Yes | 1 | LeadsView |
| Main | Create lead | `leads/LeadCreatePage` | Yes | 1 | LeadsView modal |
| Main | Lead detail | `leads/LeadDetailPage` | Yes | 1 | LeadDetailModal |
| Main | Import leads | `leads/LeadImportPage` | Yes | 1 | LeadsView import |
| Main | Lead pipeline (Kanban) | `leads/LeadPipelinePage` | **No** | 1 | — |
| Main | Lead assignment | `leads/LeadAssignmentPage` | **No** | 1 | SettingsView (mode) |
| Main | Follow-ups list | `follow-ups/FollowUpsPage` | **No** | 1 | FollowUpsView |
| Main | Follow-up calendar | `follow-ups/FollowUpCalendarPage` | Yes | 1 | FollowUpCalendarView |
| Real Estate | Projects | `projects/ProjectsPage` | Yes | 2 | ProjectsView |
| Real Estate | Project detail | `projects/ProjectDetailPage` | Yes | 2 | ProjectsView |
| Real Estate | Property inventory | `properties/PropertyInventoryPage` | Yes | 2 | ProjectsView |
| Real Estate | Property detail | `properties/PropertyDetailPage` | Yes | 2 | — |
| Real Estate | Site visits | `site-visits/SiteVisitsPage` | Yes | 2 | FollowUpCalendarView |
| Real Estate | Bookings | `bookings/BookingsPage` | Yes | 2 | CustomersView |
| Real Estate | Booking detail | `bookings/BookingDetailPage` | Yes | 2 | CustomersView |
| Real Estate | Payments | `payments/PaymentsPage` | Yes | 2 | CustomersView |
| Real Estate | Instalments | `payments/InstallmentsPage` | Yes | 2 | PaymentMilestoneTimeline |
| Communication | Templates | `communications/TemplatesPage` | Built | 1 | FollowUpsView templates |
| Communication | Inbox | `communications/InboxPage` | Built | 3 | LeadDetailModal messages |
| People | Users / agents | `users/UsersPage` | Yes | 1 | SettingsView agents |
| People | User detail | `users/UserDetailPage` | Yes | 1 | — |
| People | Teams | `teams/TeamsPage` | Yes | 1 | — |
| People | Roles & permissions | `roles/RolesAndPermissionsPage` | Yes | 1 | — |
| Insights | Reports | `reports/ReportsPage` (daily bars, donut, pipeline rings, revenue area, target gauges, follow-up heatmap, location tiles, agent table) | Yes | 1 | ReportsView |
| Insights | Agent performance | `reports/AgentPerformancePage` | Yes | 1 | AgentPerformanceHeatmap |
| Insights | Audit logs | `audit-logs/AuditLogsPage` | Yes | 1 | — |
| Automation | Notifications | `notifications/NotificationsPage` | Yes | 1 | AppShell drawer |
| Configuration | Company settings | `settings/CompanySettingsPage` | Yes | 1 | SettingsView |
| Configuration | Profile settings | `settings/ProfileSettingsPage` | Yes | 1 | ProfileSettingsModal |
| Configuration | Website & templates | `website/WebsiteSettingsPage` | **No** | 1 | CustomThemeModal |
| Configuration | Integrations | `settings/IntegrationsPage` | Built (4 tabs) | 3 | SettingsView integrations |
| Platform | Companies | `companies/CompaniesPage` | Yes | 5 | — |
| System | 403, 404 | `errors/ForbiddenPage`, `NotFoundPage` | Yes | 1 | — |

Phase 4 screens (workflow rules, automation history, lead scoring, marketing attribution) are intentionally not listed for creation.

Shared components already planned in the tree: `DataTable`, `FilterPanel`, `PageHeader`, `StatCard`, `StatusBadge`, `ConfirmDialog`, `EmptyState`, `ErrorState`, `LoadingSkeleton`, `AsyncSelect`, `DateRangePicker`, `Sidebar`, `Header`, `Breadcrumbs`, `FollowUpCalendar`, `ConversionChart`, `TrendChart`.

### Web (`web/`) — 18 pages in tree

| Group | Screen | Route | Phase |
|---|---|---|---|
| Marketing | Home | `/` | 1 |
| Marketing | About | `/about` | 1 |
| Marketing | Contact + enquiry | `/contact` | 1 |
| Marketing | Projects list, detail | `/projects`, `/projects/[slug]` | 2 (needs inventory) |
| Marketing | Properties list, detail + enquiry | `/properties`, `/properties/[slug]` | 2 |
| Marketing | Schedule site visit | `/schedule-site-visit` | 1 as enquiry, 2 as real visit |
| Auth | Login, register, forgot, reset | `/login`, `/register`, `/forgot-password`, `/reset-password` | With portal |
| Customer | Dashboard, bookings, enquiries, notifications, profile, site visits | `/dashboard/*` | With portal |
| System | Error, global error, loading, not found, sitemap, robots, health | — | 1 |

Not in tree: the three template variants (proposed `components/templates/*`).

## Dashboard and Insights charts

Core dashboard (`pages/dashboard/OverviewPage`): KPI cards, bars (leads by agent and team, creation trend), line (conversion trend), donuts (stage, priority, source), **funnel** (Sales pipeline: leads that reached each stage or went further, with the step between stages; lost and cancelled leads are left out), data tables (agent performance, recent bookings, follow-ups), and an **Insights** link for people who may view reports.

Insights (`pages/reports/ReportsPage`, `features/reports/insights/InsightsCharts.jsx`): **revenue area** (payments minus refunds, per day or per month), **target gauges** (collected against instalments due, follow-ups completed against due, site visits completed against scheduled: the target is what was actually due, there is no separate target setting), **follow-up heatmap** (weekday by 3-hour slot), **location tiles** (leads by city; a tile map, not a geographic map, because leads carry a city name and no coordinates). Hover or keyboard focus reads one value out, charts grow in on load, and motion stops for people who ask for reduced motion. Revenue and the payments gauge are hidden for roles without `payment:view`, and the visits gauge for roles without `sitevisit:view`.
