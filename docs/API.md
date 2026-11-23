# Estate CRM API reference

Base URL: `/api/v1`. Generated from the route files (`backend/src/modules/*/*.routes.js`) so it matches the code; the runnable, example-rich version is the Postman collection in `postman/`.

**Conventions**
- JSON in, JSON out. Success: `{ "data": ..., "meta": { page, limit, total, totalPages } }` for lists. Errors: `{ "message", "code", "details", "requestId" }` (the `requestId` is also in the `X-Request-Id` header; quote it when reporting a problem).
- Authentication: `Authorization: Bearer <access token>` from `POST /auth/login`. The refresh token is an httpOnly cookie scoped to `/api/v1/auth`; call `POST /auth/refresh` for a new access token.
- Every route needs a signed-in user unless marked **public**. The permission column is what the caller's role must hold (any one of a comma-separated list); empty means "any signed-in user", with the rule enforced inside the service. Results are also narrowed by the role's data scope (own / team / company) and masked fields.
- Public (no login): `GET /health`, `GET /health/db`, `/auth/login|refresh|logout|forgot-password|reset-password|verify-email`, `/webhooks/*` (signature or key verified), `/public/unsubscribe/:token`.
- Rate limits: a global limit per IP, a stricter one on credential endpoints, and one on the public enquiry form (see ENVIRONMENT.md). Exceeding returns `429 RATE_LIMITED`.
- Common status codes: 400/422 validation, 401 not signed in, 403 permission / data scope / privilege escalation, 404 not found (also for another company's record), 409 conflict (duplicate, slot taken, stale state), 429 rate limited.

## `/health` — liveness (/health) and database (/health/db) probes

| Method | Path | Permission |
|---|---|---|
| GET | `/health` |  |
| GET | `/health/db` |  |

## `/auth` — login, refresh, profile, password flows

| Method | Path | Permission |
|---|---|---|
| POST | `/auth/login` |  |
| POST | `/auth/refresh` |  |
| POST | `/auth/logout` |  |
| GET | `/auth/me` |  |
| PATCH | `/auth/profile` |  |
| GET | `/auth/avatar` |  |
| POST | `/auth/avatar` |  |
| DELETE | `/auth/avatar` |  |
| POST | `/auth/change-password` |  |
| POST | `/auth/forgot-password` |  |
| POST | `/auth/reset-password` |  |
| POST | `/auth/verify-email` |  |
| POST | `/auth/resend-verification` |  |
| POST | `/auth/activity` |  |
| POST | `/auth/sessions/logout-all` |  |
| GET | `/auth/sessions` |  |
| POST | `/auth/sessions/revoke-others` |  |
| DELETE | `/auth/sessions/:sessionId` |  |
| GET | `/auth/login-history` |  |

## `/users` — staff accounts

| Method | Path | Permission |
|---|---|---|
| GET | `/users` | `user:view` |
| POST | `/users` | `user:manage` |
| GET | `/users/options` | `user:view`, `user:manage`, `lead:assign`, `project:manage` |
| GET | `/users/:id` | `user:view` |
| PATCH | `/users/:id` | `user:manage` |
| POST | `/users/:id/status` | `user:manage` |
| POST | `/users/:id/reset-password` | `user:manage` |
| GET | `/users/:id/sessions` | `user:manage` |
| POST | `/users/:id/sessions/revoke-all` | `user:manage` |
| DELETE | `/users/:id/sessions/:sessionId` | `user:manage` |
| GET | `/users/:id/login-history` | `user:manage` |
| POST | `/users/:id/send-verification` | `user:manage` |

## `/super-admin` — Super Admin controls: restrict Admin, module switches, user limit

| Method | Path | Permission |
|---|---|---|
| GET | `/super-admin/overview` |  |
| GET | `/super-admin/modules` |  |
| GET | `/super-admin/admins` |  |
| PUT | `/super-admin/users/:id/restrictions` |  |
| DELETE | `/super-admin/users/:id/restrictions` |  |
| GET | `/super-admin/company` |  |
| PATCH | `/super-admin/company` |  |

## `/roles` — roles + permission catalogue

| Method | Path | Permission |
|---|---|---|
| GET | `/roles/permissions` |  |
| GET | `/roles` |  |
| POST | `/roles` | `role:manage` |
| GET | `/roles/:id` |  |
| PATCH | `/roles/:id` | `role:manage` |
| DELETE | `/roles/:id` | `role:manage` |

## `/teams` — teams and members

| Method | Path | Permission |
|---|---|---|
| GET | `/teams` |  |
| POST | `/teams` | `team:manage` |
| GET | `/teams/:id` |  |
| PATCH | `/teams/:id` | `team:manage` |
| POST | `/teams/:id/members` | `team:manage` |
| DELETE | `/teams/:id/members/:userId` | `team:manage` |
| DELETE | `/teams/:id` | `team:manage` |

## `/agents` — agent workload, performance, availability and assignment history

| Method | Path | Permission |
|---|---|---|
| GET | `/agents` | `user:view` |
| GET | `/agents/workload` | `user:view`, `lead:assign` |
| GET | `/agents/teams/:id` | `team:view`, `team:manage` |
| GET | `/agents/:id` | `user:view` |
| GET | `/agents/:id/assignments` | `user:view` |
| PATCH | `/agents/:id/availability` | `user:manage`, `lead:assign` |

## `/settings` — company settings, pipeline, lead sources

| Method | Path | Permission |
|---|---|---|
| GET | `/settings/lookups` | `lead:view`, `lead:create`, `lead:update`, `lead:assign`, `settings:view` |
| GET | `/settings` | `settings:view` |
| PATCH | `/settings` | `settings:manage` |
| PUT | `/settings/pipeline-stages` | `settings:manage` |
| DELETE | `/settings/pipeline-stages/:key` | `settings:manage` |
| PUT | `/settings/lost-reasons` | `settings:manage` |
| GET | `/settings/crm-options` | `settings:view` |
| PUT | `/settings/crm-options/:kind` | `settings:manage` |
| GET | `/settings/custom-fields` | `settings:view` |
| PUT | `/settings/custom-fields` | `settings:manage` |
| GET | `/settings/branches` | `settings:view` |
| POST | `/settings/branches` | `settings:manage` |
| PATCH | `/settings/branches/:id` | `settings:manage` |
| DELETE | `/settings/branches/:id` | `settings:manage` |
| GET | `/settings/lead-sources` | `settings:view` |
| POST | `/settings/lead-sources` | `settings:manage` |
| PATCH | `/settings/lead-sources/:id` | `settings:manage` |
| DELETE | `/settings/lead-sources/:id` | `settings:manage` |

## `/leads` — leads, assignment, pipeline, import, files

| Method | Path | Permission |
|---|---|---|
| GET | `/leads` | `lead:view` |
| POST | `/leads` | `lead:create` |
| GET | `/leads/pipeline` | `lead:view` |
| GET | `/leads/tags` | `lead:view` |
| GET | `/leads/check-duplicate` | `lead:create` |
| POST | `/leads/assign` | `lead:assign` |
| POST | `/leads/bulk` | `lead:view` |
| GET | `/leads/export` | `lead:export` |
| GET | `/leads/import/template` | `lead:import` |
| POST | `/leads/import` | `lead:import` |
| GET | `/leads/:id` | `lead:view` |
| GET | `/leads/:id/stage-history` | `lead:view` |
| PATCH | `/leads/:id` | `lead:update` |
| POST | `/leads/:id/stage` | `lead:update` |
| PATCH | `/leads/:id/archive` | `lead:archive` |
| POST | `/leads/:id/archive` | `lead:archive` |
| PATCH | `/leads/:id/restore` | `lead:archive` |
| POST | `/leads/:id/restore` | `lead:archive` |
| DELETE | `/leads/:id` | `lead:delete` |
| GET | `/leads/:id/activities` | `lead:view` |
| PATCH | `/leads/:id/consent` | `lead:update` |
| POST | `/leads/:id/notes` | `lead:update` |
| DELETE | `/leads/:id/notes/:noteId` | `lead:delete` |
| GET | `/leads/:id/attachments` | `lead:view` |
| POST | `/leads/:id/attachments` | `lead:update` |
| GET | `/leads/:id/attachments/:attachmentId/download` | `lead:view` |
| DELETE | `/leads/:id/attachments/:attachmentId` | `lead:delete` |
| GET | `/leads/:id/duplicates` | `lead:view` |
| POST | `/leads/:id/duplicates/dismiss` | `lead:update` |
| POST | `/leads/:id/merge` | `lead:merge` |
| GET | `/leads/:id/merges` | `lead:view` |
| GET | `/leads/:id/consent-history` | `lead:view` |
| POST | `/leads/:id/assign` | `lead:assign` |
| GET | `/leads/:id/assignments` | `lead:view` |

## `/follow-ups` — follow-up tasks and reminders

| Method | Path | Permission |
|---|---|---|
| GET | `/follow-ups` |  |
| GET | `/follow-ups/counts` |  |
| GET | `/follow-ups/calendar` |  |
| POST | `/follow-ups` |  |
| GET | `/follow-ups/:id` |  |
| GET | `/follow-ups/:id/history` |  |
| GET | `/follow-ups/:id/reminders` |  |
| PATCH | `/follow-ups/:id` |  |
| POST | `/follow-ups/:id/reschedule` |  |
| POST | `/follow-ups/:id/start` |  |
| POST | `/follow-ups/:id/complete` |  |
| PATCH | `/follow-ups/:id/outcome` |  |
| POST | `/follow-ups/:id/cancel` |  |
| POST | `/follow-ups/:id/notes` |  |

## `/dashboard` — dashboard metrics

| Method | Path | Permission |
|---|---|---|
| GET | `/dashboard` | `dashboard:view` |
| GET | `/dashboard/overview` | `dashboard:view` |
| GET | `/dashboard/sections` | `dashboard:view` |

## `/ad-spend` — advertising spend per source / campaign, for cost per lead

| Method | Path | Permission |
|---|---|---|
| GET | `/ad-spend` | `report:view` |
| GET | `/ad-spend/campaigns` | `adspend:manage` |
| POST | `/ad-spend` | `adspend:manage` |
| PATCH | `/ad-spend/:id` | `adspend:manage` |
| DELETE | `/ad-spend/:id` | `adspend:manage` |

## `/reports` — reports and agent performance

| Method | Path | Permission |
|---|---|---|
| GET | `/reports/summary` |  |
| GET | `/reports/campaigns` | `campaign:view` |
| GET | `/reports/insights` |  |
| GET | `/reports/agents` |  |
| GET | `/reports/leads` |  |
| GET | `/reports/leads/list` |  |
| GET | `/reports/team` |  |
| GET | `/reports/estate` |  |
| GET | `/reports/marketing` |  |
| GET | `/reports/conversion` |  |
| GET | `/reports/export` | `lead:export` |

## `/audit-logs` — audit trail

| Method | Path | Permission |
|---|---|---|
| GET | `/audit-logs` |  |
| GET | `/audit-logs/actions` |  |
| GET | `/audit-logs/export` | `audit:export` |

## `/notifications` — in-app notifications

| Method | Path | Permission |
|---|---|---|
| GET | `/notifications` |  |
| GET | `/notifications/unread-count` |  |
| GET | `/notifications/preferences` |  |
| PUT | `/notifications/preferences` |  |
| POST | `/notifications/read-all` |  |
| POST | `/notifications/:id/read` |  |

## `/files` — company logo, file overview and storage usage

| Method | Path | Permission |
|---|---|---|
| GET | `/files/logo` |  |
| PUT | `/files/logo` | `settings:manage` |
| DELETE | `/files/logo` | `settings:manage` |
| GET | `/files/summary` | `settings:view` |
| GET | `/files` | `settings:view` |

## `/projects` — projects and their unit stats

| Method | Path | Permission |
|---|---|---|
| GET | `/projects` | `project:view` |
| POST | `/projects` | `project:manage` |
| GET | `/projects/options` | `project:view` |
| GET | `/projects/:id` | `project:view` |
| PATCH | `/projects/:id` | `project:manage` |
| POST | `/projects/:id/archive` | `project:archive` |
| POST | `/projects/:id/restore` | `project:archive` |

## `/properties` — inventory, price history, availability

| Method | Path | Permission |
|---|---|---|
| GET | `/properties` | `property:view` |
| POST | `/properties` | `property:manage` |
| GET | `/properties/summary` | `property:view` |
| GET | `/properties/available` | `property:view`, `booking:create`, `sitevisit:manage` |
| GET | `/properties/:id` | `property:view` |
| PATCH | `/properties/:id` | `property:manage` |
| GET | `/properties/:id/price-history` | `property:view` |
| GET | `/properties/:id/status-history` | `property:view` |
| POST | `/properties/:id/price` | `property:price` |
| POST | `/properties/:id/status` | `property:manage` |
| POST | `/properties/:id/archive` | `property:archive` |
| POST | `/properties/:id/restore` | `property:archive` |

## `/site-visits` — site visit scheduling and outcomes

| Method | Path | Permission |
|---|---|---|
| GET | `/site-visits` | `sitevisit:view` |
| POST | `/site-visits` | `sitevisit:manage` |
| GET | `/site-visits/calendar` | `sitevisit:view` |
| GET | `/site-visits/schedule` | `sitevisit:view` |
| GET | `/site-visits/:id` | `sitevisit:view` |
| GET | `/site-visits/:id/history` | `sitevisit:view` |
| PATCH | `/site-visits/:id` | `sitevisit:manage` |
| PUT | `/site-visits/:id/feedback` | `sitevisit:manage` |
| POST | `/site-visits/:id/confirm` |  |
| POST | `/site-visits/:id/reschedule` |  |
| POST | `/site-visits/:id/cancel` |  |
| POST | `/site-visits/:id/no-show` |  |
| POST | `/site-visits/:id/complete` |  |

## `/bookings` — reservations, confirmation, cancellation, deal stages

| Method | Path | Permission |
|---|---|---|
| GET | `/bookings` | `booking:view` |
| POST | `/bookings` | `booking:create` |
| GET | `/bookings/summary` | `booking:view` |
| GET | `/bookings/:id` | `booking:view` |
| PATCH | `/bookings/:id` | `booking:create` |
| GET | `/bookings/:id/history` | `booking:view` |
| POST | `/bookings/:id/approve-discount` | `booking:approve` |
| POST | `/bookings/:id/extend` | `booking:confirm` |
| POST | `/bookings/:id/confirm` | `booking:confirm` |
| POST | `/bookings/:id/cancel` | `booking:cancel` |
| POST | `/bookings/:id/cancel-request` | `booking:cancel` |
| POST | `/bookings/:id/cancel-approve` | `booking:approve` |
| POST | `/bookings/:id/cancel-reject` | `booking:approve` |
| PATCH | `/bookings/:id/verification` | `booking:approve` |
| POST | `/bookings/:id/deal-stage` | `booking:confirm` |
| GET | `/bookings/:id/payments` | `payment:view`, `booking:view` |
| POST | `/bookings/:id/payments` | `payment:record` |

## `/payments` — instalments, receipts, refunds

| Method | Path | Permission |
|---|---|---|
| GET | `/payments/transactions` | `payment:view` |
| GET | `/payments` | `payment:view` |
| GET | `/payments/summary` | `payment:view` |
| PATCH | `/payments/:id` | `payment:record` |
| POST | `/payments/:id/transactions` |  |
| POST | `/payments/:id/transactions/:transactionId/void` | `payment:approve` |
| GET | `/payments/:id/transactions/:transactionId/receipt` | `payment:view` |
| POST | `/payments/:id/waive` | `payment:approve` |

## `/communications` — WhatsApp/email messages, inbox, templates

| Method | Path | Permission |
|---|---|---|
| GET | `/communications/inbox` | `communication:view` |
| PATCH | `/communications/leads/:leadId/status` | `communication:send` |
| GET | `/communications` | `communication:view` |
| POST | `/communications/leads/:leadId/send` | `communication:send` |
| GET | `/communications/unmatched` | `communication:view` |
| POST | `/communications/unmatched/:id/link` | `communication:send` |
| POST | `/communications/unmatched/:id/dismiss` | `communication:send` |
| GET | `/communications/:id/attachments/:index` | `communication:view` |
| POST | `/communications/leads/:leadId/relink` | `communication:send` |
| POST | `/communications/:id/resend` | `communication:send` |
| POST | `/communications/leads/:leadId/read` | `communication:view` |
| GET | `/communications/templates` | `communication:view` |
| POST | `/communications/templates` | `template:manage` |
| PATCH | `/communications/templates/:id` | `template:manage` |
| POST | `/communications/templates/:id/check-status` | `template:manage` |
| DELETE | `/communications/templates/:id` | `template:manage` |

## `/campaigns` — bulk WhatsApp/email campaigns, reports

| Method | Path | Permission |
|---|---|---|
| GET | `/campaigns` |  |
| POST | `/campaigns` |  |
| POST | `/campaigns/audience-preview` |  |
| GET | `/campaigns/capacity` |  |
| GET | `/campaigns/:id` |  |
| PATCH | `/campaigns/:id` |  |
| DELETE | `/campaigns/:id` |  |
| POST | `/campaigns/:id/test-send` |  |
| POST | `/campaigns/:id/start` |  |
| POST | `/campaigns/:id/schedule` |  |
| POST | `/campaigns/:id/unschedule` |  |
| POST | `/campaigns/:id/pause` |  |
| POST | `/campaigns/:id/resume` |  |
| POST | `/campaigns/:id/cancel` |  |
| GET | `/campaigns/:id/report` |  |
| GET | `/campaigns/:id/outcomes` |  |

## `/public/unsubscribe` — opt-out link in campaign emails (signed token, no login)

| Method | Path | Permission |
|---|---|---|
| GET | `/public/unsubscribe/:token` |  |
| POST | `/public/unsubscribe/:token` |  |

## `/webhooks` — provider callbacks (signature / key verified, no login)

| Method | Path | Permission |
|---|---|---|
| POST | `/webhooks/website/:slug` |  |
| GET | `/webhooks/:provider/:key` |  |
| POST | `/webhooks/:provider/:key` |  |

## `/integrations` — provider settings, credentials, connection tests

| Method | Path | Permission |
|---|---|---|
| GET | `/integrations` |  |
| GET | `/integrations/usage` |  |
| GET | `/integrations/logs/delivery` |  |
| GET | `/integrations/logs/webhooks` |  |
| PUT | `/integrations/:provider` |  |
| POST | `/integrations/:provider/test` |  |
| POST | `/integrations/:provider/send-test` |  |
| POST | `/integrations/:provider/disconnect` |  |

## `/automation` — workflow rules, preview / test mode, run history

| Method | Path | Permission |
|---|---|---|
| GET | `/automation/catalog` |  |
| GET | `/automation/rules` |  |
| POST | `/automation/rules` |  |
| POST | `/automation/rules/preview` |  |
| GET | `/automation/rules/:id` |  |
| PUT | `/automation/rules/:id` |  |
| POST | `/automation/rules/:id/enable` |  |
| POST | `/automation/rules/:id/disable` |  |
| POST | `/automation/rules/:id/test` |  |
| DELETE | `/automation/rules/:id` |  |
| GET | `/automation/executions/counts` |  |
| GET | `/automation/executions` |  |
| GET | `/automation/executions/:id` |  |
| POST | `/automation/executions/:id/retry` |  |

## `/platform` — limits the Super Admin set (file size, quota, retention): read-only

| Method | Path | Permission |
|---|---|---|
| GET | `/platform/limits` |  |

## `/scoring` — advisory lead score and its settings

| Method | Path | Permission |
|---|---|---|
| GET | `/scoring/config` | `automation:view` |
| PUT | `/scoring/config` | `automation:manage` |
| GET | `/scoring/leads/:id` | `lead:view` |
| POST | `/scoring/leads/:id/refresh` | `lead:view` |

## `/matching` — property matches for a lead (read-only)

| Method | Path | Permission |
|---|---|---|
| GET | `/matching/leads/:id` | `lead:view`, `property:view` |

## Documents and photos (`media.routes.js`)

Upload, list, download and delete files under `/projects/:id/photos`, `/projects/:id/documents`, `/properties/:id/photos`, `/bookings/:id/documents`, `/customers/:id/documents`, `/site-visits/:id/documents` and `/payments/:id/documents`. Files are private: they are streamed by the API after an ownership and permission check; there is no public URL.
