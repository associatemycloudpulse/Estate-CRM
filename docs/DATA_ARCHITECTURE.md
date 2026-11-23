# Estate CRM — MongoDB Data Architecture

Design date: 2026-11-16. Design only; no code has been written. Based on `Estate_CRM_Professional_Requirements_v1.2` (sections cited as §). Where this document differs from the short collection table in [MODULE_MATRIX.md](MODULE_MATRIX.md) §4, this document is the current design.

Contents: 1 Conventions · 2 Collection map · 3 Collection definitions · 4 Lifecycles · 5 Cross-collection rules · 6 Unresolved business decisions

---

## 1. Conventions

These apply to every collection unless a definition says otherwise, and are not repeated in each table.

| Topic | Rule |
|---|---|
| IDs | `_id: ObjectId`. Human-readable codes (`LD-000123`, `BK-000045`) are separate, unique per company, generated from the `counters` collection |
| Tenant scope | Every business document has `companyId: ObjectId → companies`, required, immutable, and the first key of every compound index. Repositories add it to every query; it is never taken from the request body |
| Timestamps | `createdAt`, `updatedAt` (Mongoose timestamps), stored in UTC. Display uses the company timezone |
| Actor stamps | `createdBy`, `updatedBy: ObjectId → users`, optional only for system or public-form writes (then `createdVia` records the channel) |
| Soft delete | `archivedAt: Date \| null`, `archivedBy`. Lists exclude archived by default. Hard delete only where stated |
| Money | Integer in the smallest currency unit (paise), field names end in `Minor`. Currency comes from company settings. No floats |
| Phone | Stored twice: `phone` as entered and `phoneNormalized` in E.164 (`+919876543210`). Validation and dedup use the normalized value |
| Email | Lower-cased and trimmed |
| Enums | Stored as lower snake case keys (`site_visit_scheduled`); labels live in the UI or company settings |
| Strings | Trimmed; max lengths enforced (names 120, titles 200, free text 5,000 unless stated) |
| Denormalization | Only display snapshots that must not change historically (e.g. unit number on a booking). Names of users, agents and projects are resolved by reference, not copied |
| Concurrency | Documents with state machines (`properties`, `bookings`, `payments`, `followUps`, `siteVisits`) use optimistic concurrency (`__v` check) |
| Audit levels | **Full** = audit log entry with before/after on create, update, archive. **Action** = audit entry for named actions only. **Self** = the collection is itself the history and is append-only |

Req column: **Y** required, **N** optional, **C** conditionally required (condition in notes).

---

## 2. Collection map

| # | Collection | Model file | In tree | Phase | Requested area |
|---|---|---|---|---|---|
| 1 | companies | `company.model` | Yes | 1 | Companies |
| 2 | branches | `branch.model` | New | 1 | Branches |
| 3 | companySettings | `company-settings.model` | Yes | 1 | Lead stages, assignment mode, preferences |
| 4 | users | `user.model` | Yes | 1 | Users |
| 5 | roles | `role.model` | Yes | 1 | Roles and permissions |
| 6 | teams | `team.model` | Yes | 1 | Teams |
| 7 | refreshTokens | `refresh-token.model` | Yes | 1 | Sessions |
| 8 | loginHistory | `login-history.model` | Yes | 1 | Sessions |
| 9 | leadSources | `lead-source.model` | New | 1 | Lead sources |
| 10 | leads | `lead.model` | Yes | 1 | Leads |
| 11 | leadAssignments | `lead-assignment.model` | New | 1 | Lead assignments |
| 12 | assignmentRules | `assignment-rule.model` | New | 1 | Lead assignments |
| 13 | leadActivities | `lead-activity.model` | Yes | 1 | Lead activities |
| 14 | customerProfiles | `customer-profile.model` | Yes | 2 | Customers |
| 15 | consentRecords | `consent-record.model` | New | 1 | Communication consent |
| 16 | followUps | `follow-up.model` | Yes | 1 | Follow-ups and tasks |
| 17 | projects | `project.model` | Yes | 2 | Projects |
| 18 | properties | `property.model` | Yes | 2 | Properties |
| 19 | siteVisits | `site-visit.model` | Yes | 2 | Site visits |
| 20 | bookings | `booking.model` | Yes | 2 | Bookings and deals |
| 21 | payments | `payment.model` | Yes | 2 | Payments |
| 22 | conversations | `conversation.model` | New | 3 | Conversations |
| 23 | messages | `message.model` | New | 3 | Messages |
| 24 | messageTemplates | `message-template.model` | New | 1 | Templates |
| 25 | campaigns | `campaign.model` | New | 3 | Campaigns |
| 26 | campaignSpend | `campaign-spend.model` | New | 4 | Attribution |
| 27 | notifications | `notification.model` | Yes | 1 | Notifications |
| 28 | automationRules | `automation-rule.model` | New | 4 | Automation rules |
| 29 | automationRuns | `automation-run.model` | New | 4 | Execution history |
| 30 | fileAssets | `file-asset.model` | Yes | 1 | Files and attachments |
| 31 | auditLogs | `audit-log.model` | Yes | 1 | Audit logs |
| 32 | integrations | `integration.model` | New | 3 | Integration configurations |
| 33 | webhookEvents | `webhook-event.model` | New | 3 | Idempotency (supporting) |
| 34 | counters | `counter.model` | New | 1 | Code generation (supporting) |
| 35 | websiteContent | `website-content.model` | New | 1 | Website templates (supporting) |

Sixteen model files are not in PROJECT_TREE.txt and need approval before they are created. Permissions are a code-level catalogue (`constants/permissions.js`), not a collection; roles store which catalogue keys they grant.

Relationship overview:

```mermaid
erDiagram
  companies ||--o{ branches : has
  companies ||--|| companySettings : has
  companies ||--o{ users : employs
  roles ||--o{ users : grants
  teams ||--o{ users : groups
  branches ||--o{ teams : hosts
  leadSources ||--o{ leads : classifies
  campaigns ||--o{ leads : attributes
  users ||--o{ leads : owns
  leads ||--o{ leadAssignments : history
  leads ||--o{ leadActivities : timeline
  leads ||--o{ followUps : tasks
  leads ||--o{ siteVisits : visits
  leads ||--o{ conversations : threads
  conversations ||--o{ messages : contains
  leads ||--o{ consentRecords : consent
  leads }o--o| customerProfiles : becomes
  projects ||--o{ properties : contains
  properties ||--o{ siteVisits : shown
  properties ||--o{ bookings : reserved
  leads ||--o{ bookings : books
  customerProfiles ||--o{ bookings : holds
  bookings ||--o{ payments : schedule
  automationRules ||--o{ automationRuns : executes
```

---

## 3. Collection definitions

### 3.1 companies

Tenant anchor. One document in the single-company MVP.

| Field | Type | Req | Notes / validation |
|---|---|---|---|
| name | String | Y | 2–120 chars |
| slug | String | Y | lowercase, `a-z0-9-`, unique globally |
| legalName | String | N | |
| logoFileId | ObjectId → fileAssets | N | |
| contact | `{ email, phone, phoneNormalized, website }` | N | |
| address | `{ line1, line2, city, state, postalCode, country }` | N | |
| status | Enum `active, suspended` | Y | default `active`; suspended blocks login (Phase 5 use) |

- **Indexes:** `slug` unique.
- **Scope:** platform level; it has no `companyId`. Readable by its own users, editable by Company Admin.
- **Audit:** Full.

### 3.2 branches

| Field | Type | Req | Notes |
|---|---|---|---|
| name | String | Y | unique per company |
| code | String | N | short code, uppercase |
| address | Address object | N | |
| city | String | Y | used by assignment rules |
| managerId | ObjectId → users | N | |
| active | Boolean | Y | default true |

- **Indexes:** `{companyId, name}` unique; `{companyId, active}`.
- **Scope:** company. Manage: Company Admin.
- **Audit:** Full.

### 3.3 companySettings

Exactly one per company.

| Field | Type | Req | Notes |
|---|---|---|---|
| currency | String | Y | ISO 4217, default `INR` |
| timezone | String | Y | IANA, default `Asia/Kolkata` |
| language | String | Y | default `en` |
| theme | `{ presetId, accentColor, accentSecondary, customColors }` | Y | presets: `executive-slate, heritage-sandstone, midnight-obsidian`; colours validated as hex |
| pipelineStages[] | `{ key, name, order, color, category, requiredFields[], active }` | Y | `key` immutable once used; `category` enum `open, won, lost, cancelled`; exactly one active `won`, one `lost`, one `cancelled` stage; seeded with the ten stages of §5 |
| lostReasons[] | `{ key, label, active }` | Y | |
| assignment | `{ mode, fallbackUserId, responseTargetMinutes, acceptanceRequired }` | Y | `mode` enum `manual, automatic`; `responseTargetMinutes` 5–10080 |
| followUp | `{ defaultReminderMinutesBefore, escalationAfterOverdueCount }` | Y | |
| customFields[] | `{ key, label, entity, type, options[], required, active }` | N | `entity` enum `lead, property, booking`; `type` enum `text, number, date, select, multiselect, boolean` |
| notificationDefaults | Map of event key → `{ inApp, email, whatsapp }` Booleans | Y | |
| booking | `{ wonTrigger, reservationHoldHours, discountApprovalThresholdPercent }` | Y | `wonTrigger` enum `booking_confirmed` (only value until decision D3 is settled) |
| retention | `{ archivedLeadPurgeDays }` | N | null = never purge |

- **Indexes:** `companyId` unique.
- **Scope:** company. Read: all staff (non-sensitive parts). Write: Company Admin.
- **Audit:** Full, with before/after per changed path. Assignment mode changes are a named audit action.

### 3.4 users

Staff accounts only. Portal customers are in `customerProfiles`.

| Field | Type | Req | Notes |
|---|---|---|---|
| name | String | Y | |
| email | String | Y | unique per company |
| phone, phoneNormalized | String | N | |
| passwordHash | String | Y | Argon2id or bcrypt; never returned by any API (`select: false`) |
| roleId | ObjectId → roles | Y | |
| teamId | ObjectId → teams | N | one primary team |
| branchId | ObjectId → branches | N | |
| reportsTo | ObjectId → users | N | manager, used for escalation |
| status | Enum `invited, active, inactive` | Y | inactive users cannot log in and are excluded from assignment |
| emailVerifiedAt, phoneVerifiedAt | Date | N | |
| avatarFileId | ObjectId → fileAssets | N | |
| assignment | `{ available, maxOpenLeads, cities[], localities[], projectIds[], propertyTypes[], languages[], budgetMinMinor, budgetMaxMinor }` | N | eligibility inputs for automatic assignment; `maxOpenLeads` 0–10000, null = unlimited |
| openLeadCount | Number | Y | maintained counter, default 0, reconciled by a job |
| notificationPrefs | Map of event key → `{ inApp, email, whatsapp }` | N | overrides company defaults |
| passwordChangedAt, lastLoginAt | Date | N | tokens issued before `passwordChangedAt` are rejected |
| failedLoginCount, lockedUntil | Number, Date | N | brute-force lockout |
| passwordReset | `{ tokenHash, expiresAt }` | N | `select: false` |
| emailVerification | `{ tokenHash, expiresAt }` | N | `select: false` |

- **Indexes:** `{companyId, email}` unique; `{companyId, phoneNormalized}` sparse; `{companyId, roleId, status}`; `{companyId, teamId}`; `{companyId, status, 'assignment.available'}`.
- **Scope:** company. Self can edit own profile and preferences. Admin manages all; Sales Manager manages own team if granted.
- **Audit:** Full, excluding secrets. Status and role changes are named actions.

### 3.5 roles

| Field | Type | Req | Notes |
|---|---|---|---|
| name | String | Y | unique per company |
| key | String | Y | system roles: `super_admin, company_admin, sales_manager, sales_agent, telecaller, property_manager`; custom roles get a generated key |
| isSystem | Boolean | Y | system roles cannot be deleted; `company_admin` cannot lose settings/role permissions |
| permissions[] | String | Y | each must exist in the permission catalogue, format `resource:action` (e.g. `lead:export`) |
| dataScope | Enum `own, team, branch, company` | Y | record visibility for leads, follow-ups, visits, bookings |
| restrictedFields[] | String | N | e.g. `lead.phone`, `lead.email` — masked in API responses for this role |

- **Indexes:** `{companyId, key}` unique; `{companyId, name}` unique.
- **Scope:** company. Manage: Company Admin.
- **Audit:** Full with before/after of the permission list. A role in use cannot be deleted.

### 3.6 teams

| Field | Type | Req | Notes |
|---|---|---|---|
| name | String | Y | unique per company |
| branchId | ObjectId → branches | N | |
| managerId | ObjectId → users | N | must hold a role with team scope or wider |
| projectIds[] | ObjectId → projects | N | projects the team sells |
| territories[] | `{ city, localities[] }` | N | |
| active | Boolean | Y | |

Membership is stored on `users.teamId`; there is no member array to keep in sync.

- **Indexes:** `{companyId, name}` unique; `{companyId, managerId}`.
- **Scope:** company. Manage: Admin; managers edit their own team if granted.
- **Audit:** Full; member moves are audited on the user.

### 3.7 refreshTokens

| Field | Type | Req | Notes |
|---|---|---|---|
| subjectType | Enum `user, customer` | Y | |
| subjectId | ObjectId | Y | → users or customerProfiles |
| tokenHash | String | Y | SHA-256 of the token; raw token never stored |
| familyId | String | Y | rotation family; reuse of a rotated token revokes the family |
| userAgent, ip | String | N | |
| expiresAt | Date | Y | |
| revokedAt, revokedReason | Date, String | N | |
| replacedByHash | String | N | |

- **Indexes:** `tokenHash` unique; `{subjectId, revokedAt}`; TTL on `expiresAt`.
- **Scope:** company; a user sees and revokes only their own sessions, Admin any.
- **Audit:** Action (session revoked by admin). Hard-deleted by TTL.

### 3.8 loginHistory

Append-only: `subjectType`, `subjectId` (N for unknown email), `emailAttempted`, `outcome` enum `success, bad_password, locked, inactive, unknown_user`, `ip`, `userAgent`, `createdAt`.

- **Indexes:** `{companyId, subjectId, createdAt: -1}`; TTL 400 days.
- **Scope:** self and Admin. **Audit:** Self.

### 3.9 leadSources

| Field | Type | Req | Notes |
|---|---|---|---|
| name | String | Y | unique per company |
| key | String | Y | system keys: `website, facebook, instagram, google, portal, referral, walk_in, whatsapp, manual, qr_form` |
| channel | Enum `web_form, paid_social, paid_search, messaging, portal, offline, manual` | Y | grouping for reports |
| isSystem | Boolean | Y | system sources can be deactivated, not deleted |
| active | Boolean | Y | |

- **Indexes:** `{companyId, key}` unique.
- **Scope:** company. Manage: Admin. A source referenced by any lead can only be deactivated.
- **Audit:** Full.

### 3.10 leads

| Field | Type | Req | Notes / validation |
|---|---|---|---|
| leadCode | String | Y | `LD-` + zero-padded counter; unique per company; immutable |
| name | String | Y | 2–120 |
| phone, phoneNormalized | String | Y | E.164 valid |
| altPhone, altPhoneNormalized | String | N | |
| email | String | N | valid email |
| location | `{ city, locality, preferredLocations[] }` | N | |
| requirement | `{ purpose, propertyTypes[], budgetMinMinor, budgetMaxMinor, bedrooms, minAreaSqFt, features[], timeline, notes }` | N | `purpose` enum `buy, sell, rent, invest`; `budgetMin ≤ budgetMax`; `timeline` enum `immediate, 1_3_months, 3_6_months, 6_plus_months, unknown` |
| interestedProjectIds[], interestedPropertyIds[] | ObjectId[] | N | |
| sourceId | ObjectId → leadSources | Y | |
| sourceDetail | String | N | portal name, referrer name |
| campaignId | ObjectId → campaigns | N | |
| attribution | `{ utmSource, utmMedium, utmCampaign, utmTerm, utmContent, landingPage, referrer, externalLeadId, adSetId, adId, formId }` | N | first-touch, immutable after create |
| stageKey | String | Y | must match an active `companySettings.pipelineStages.key`; default first stage |
| stageCategory | Enum `open, won, lost, cancelled` | Y | copied from the stage for fast filtering |
| stageEnteredAt | Date | Y | |
| priority | Enum `hot, warm, cold` | Y | default `warm` |
| lostReasonKey, lostNote | String | C | `lostReasonKey` required when `stageCategory = lost` |
| ownerId | ObjectId → users | N | null = unassigned queue |
| teamId, branchId | ObjectId | N | copied from owner at assignment for scoped queries |
| sharedWith[] | ObjectId → users | N | explicit extra visibility |
| assignedAt, firstContactedAt, lastContactedAt | Date | N | `firstContactedAt` drives response-time reports and escalation |
| nextFollowUpAt | Date | N | maintained from the earliest pending follow-up |
| tags[] | String | N | max 20, each ≤ 40 |
| customFields | Map | N | validated against `companySettings.customFields` |
| consent | `{ whatsapp, email }` each `{ status, updatedAt }` | Y | snapshot; `status` enum `unknown, granted, withdrawn`; source of truth is `consentRecords` |
| customerProfileId | ObjectId → customerProfiles | N | set when a booking is created |
| score | `{ value, factors[], calculatedAt }` | N | Phase 4 |
| duplicateOf | ObjectId → leads | N | flagged likely duplicate, pending review |
| mergedInto, mergedAt | ObjectId → leads, Date | N | a merged lead is read-only and hidden from lists |
| createdVia | Enum `manual, import, website, webhook, whatsapp, api` | Y | |

- **Relationships:** owner, team, branch, source, campaign, projects, properties, customer profile. Children: assignments, activities, follow-ups, site visits, bookings, conversations, consent records, files.
- **Validation:** at least phone is required; normalized phone unique check is a *warning* producing `duplicateOf`, not a hard unique index (legitimate duplicates across family members exist). Stage changes go through the stage transition rules in §4.1.
- **Indexes:** `{companyId, leadCode}` unique; `{companyId, phoneNormalized}`; `{companyId, email}` sparse; `{companyId, stageCategory, stageKey, updatedAt: -1}`; `{companyId, ownerId, stageCategory, nextFollowUpAt}`; `{companyId, teamId, stageCategory}`; `{companyId, sourceId, createdAt: -1}`; `{companyId, campaignId}` sparse; `{companyId, priority, createdAt: -1}`; `{companyId, createdAt: -1}`; `{companyId, archivedAt}`; `{companyId, 'attribution.externalLeadId'}` unique sparse (webhook idempotency); text index on `name, leadCode, email`.
- **Scope:** company, then role `dataScope`: `own` = `ownerId` or in `sharedWith`; `team` = `teamId`; `branch`; `company`. Unassigned leads are visible only to roles with `lead:assign`.
- **Audit:** Full with before/after. Named actions: stage change, assign/reassign, archive/restore, merge, export, and *view of contact details* by roles flagged for sensitive-view logging (§B.11). Each also writes a `leadActivities` entry.

### 3.11 leadAssignments

Append-only ownership history.

| Field | Type | Req | Notes |
|---|---|---|---|
| leadId | ObjectId → leads | Y | |
| fromUserId, toUserId | ObjectId → users | N | both null is invalid; `toUserId` null = returned to queue |
| toTeamId | ObjectId → teams | N | |
| mode | Enum `manual, automatic, bulk, import, escalation` | Y | |
| ruleId | ObjectId → assignmentRules | N | set for automatic |
| assignedBy | ObjectId → users | C | required unless mode is `automatic` or `escalation` |
| reason | String | C | required on reassign (when `fromUserId` is set) |
| response | `{ status, respondedAt, note }` | N | `status` enum `pending, accepted, rejected`; used only if acceptance workflow is enabled |

- **Indexes:** `{companyId, leadId, createdAt: -1}`; `{companyId, toUserId, createdAt: -1}`.
- **Scope:** follows the lead. **Audit:** Self, plus an audit log entry per assignment.

### 3.12 assignmentRules

| Field | Type | Req | Notes |
|---|---|---|---|
| name | String | Y | |
| order | Number | Y | evaluated ascending; first match wins |
| active | Boolean | Y | |
| conditions | `{ sourceIds[], cities[], localities[], projectIds[], propertyTypes[], budgetMinMinor, budgetMaxMinor, languages[] }` | N | empty = matches everything |
| strategy | Enum `round_robin, least_loaded` | Y | |
| eligibleUserIds[], eligibleTeamIds[] | ObjectId[] | C | at least one of the two |
| respectCapacity, respectAvailability | Boolean | Y | default true |
| cursor | `{ lastUserId, updatedAt }` | N | round-robin pointer, updated atomically |

- **Indexes:** `{companyId, active, order}`.
- **Scope:** company. Manage: Admin; Manager if granted. **Audit:** Full.

### 3.13 leadActivities

Append-only timeline.

| Field | Type | Req | Notes |
|---|---|---|---|
| leadId | ObjectId → leads | Y | |
| type | Enum `created, note, call_log, stage_changed, priority_changed, assigned, field_updated, follow_up_created, follow_up_completed, follow_up_rescheduled, follow_up_cancelled, site_visit, booking, payment, message, file_added, merged, archived, restored, consent_changed` | Y | |
| visibility | Enum `internal, private` | Y | `private` notes are visible only to author, managers above them and Admin; **no activity is ever exposed to customers or public APIs** |
| actorType | Enum `user, system, customer, automation` | Y | |
| actorId | ObjectId → users | C | required when `actorType = user` |
| body | String | N | note text, ≤ 5,000 |
| call | `{ direction, outcome, durationSeconds }` | N | manual call log; `outcome` enum `connected, no_answer, busy, wrong_number, callback_requested` |
| change | `{ field, from, to }` | N | for stage/priority/field updates |
| ref | `{ kind, id }` | N | link to followUp, siteVisit, booking, payment, message, fileAsset |
| occurredAt | Date | Y | when it happened (may precede `createdAt` for backfilled calls) |

Notes may be edited by their author for 15 minutes (`editedAt` recorded); nothing else is editable.

- **Indexes:** `{companyId, leadId, occurredAt: -1}`; `{companyId, actorId, occurredAt: -1}`; `{companyId, type, occurredAt: -1}`.
- **Scope:** follows the lead, then `visibility`. **Audit:** Self. Deleting a note is a soft delete with an audit entry.

### 3.14 customerProfiles

A person who has a booking or a portal account. Created automatically at first booking, or by portal registration.

| Field | Type | Req | Notes |
|---|---|---|---|
| customerCode | String | Y | `CU-` counter, unique per company |
| name | String | Y | |
| phone, phoneNormalized | String | Y | unique per company |
| email | String | N | |
| address | Address object | N | |
| leadIds[] | ObjectId → leads | Y | at least one unless portal-registered |
| kyc | `{ idType, idNumberLast4, verified, verifiedBy, verifiedAt }` | N | full ID numbers are not stored; documents go to `fileAssets` |
| portal | `{ enabled, passwordHash, emailVerifiedAt, phoneVerifiedAt, lastLoginAt }` | N | `passwordHash` `select: false` |
| consent | same shape as `leads.consent` | Y | |
| ownerId | ObjectId → users | N | relationship manager; defaults from the lead |

- **Indexes:** `{companyId, customerCode}` unique; `{companyId, phoneNormalized}` unique; `{companyId, email}` sparse; `{companyId, ownerId}`.
- **Scope:** company with role `dataScope` via `ownerId`. A portal customer reads only their own profile, bookings, visits and enquiries, through `customer.*` endpoints that never return internal fields.
- **Audit:** Full. KYC verification is a named action.

### 3.15 consentRecords

Append-only evidence of consent and opt-out (§8).

| Field | Type | Req | Notes |
|---|---|---|---|
| subjectType | Enum `lead, customer` | Y | |
| subjectId | ObjectId | Y | |
| phoneNormalized, email | String | C | the address the consent applies to; one required |
| channel | Enum `whatsapp, email` | Y | |
| purpose | Enum `transactional, marketing` | Y | |
| status | Enum `granted, withdrawn` | Y | |
| capturedVia | Enum `web_form, whatsapp_reply, email_unsubscribe, agent_recorded, import, portal` | Y | |
| evidence | `{ formUrl, wordingVersion, ip, messageId }` | N | |
| recordedBy | ObjectId → users | C | required for `agent_recorded` |

On insert, the snapshot on the lead/customer is updated in the same operation.

- **Indexes:** `{companyId, subjectType, subjectId, channel, createdAt: -1}`; `{companyId, phoneNormalized, channel}`; `{companyId, email, channel}`.
- **Scope:** follows the subject. **Audit:** Self; never edited or deleted.

### 3.16 followUps

Follow-ups and general tasks share one collection; "task" is `type: general`.

| Field | Type | Req | Notes |
|---|---|---|---|
| type | Enum `call, whatsapp, email, meeting, general` | Y | |
| title | String | Y | |
| description | String | N | |
| related | `{ kind, id }` | Y | `kind` enum `lead, project, booking` |
| leadId | ObjectId → leads | N | duplicated from `related` when kind is lead, for indexing |
| ownerId | ObjectId → users | Y | |
| teamId | ObjectId → teams | N | copied from owner |
| dueAt | Date | Y | must be in the future on create |
| priority | Enum `low, normal, high` | Y | |
| status | Enum `pending, completed, cancelled` | Y | "overdue" is derived (`pending` and `dueAt < now`), not stored |
| outcome | `{ result, note }` | C | required on completion; `result` enum `connected, no_response, interested, not_interested, rescheduled_by_customer, other` |
| completedAt, completedBy | Date, ObjectId | N | |
| cancelReason | String | N | |
| rescheduleHistory[] | `{ from, to, reason, by, at }` | N | |
| templateId | ObjectId → messageTemplates | N | suggested message for whatsapp/email types |
| reminder | `{ minutesBefore, jobKey, sentAt }` | N | `jobKey` = id + dueAt, makes the BullMQ job idempotent |
| escalation | `{ count, lastEscalatedAt, escalatedTo }` | N | |

- **Indexes:** `{companyId, ownerId, status, dueAt}`; `{companyId, leadId, dueAt: -1}`; `{companyId, status, dueAt}` (worker scan); `{companyId, teamId, status, dueAt}`.
- **Scope:** owner; managers by team; Admin all. **Audit:** Action (complete, reschedule, cancel, reassign) plus a lead activity each time.

### 3.17 projects

| Field | Type | Req | Notes |
|---|---|---|---|
| name | String | Y | |
| slug | String | Y | unique per company; used by the public site |
| description | String | N | ≤ 20,000 |
| developerName | String | N | |
| rera | `{ number, validUntil }` | N | |
| address | Address object | Y | city required |
| geo | GeoJSON Point | N | `[lng, lat]`, range validated |
| lifecycleStatus | Enum `upcoming, under_construction, ready_to_move, completed` | Y | |
| expectedCompletionDate | Date | N | |
| amenities[] | String | N | |
| media[] | `{ fileId, kind, caption, order }` | N | `kind` enum `photo, video, brochure, floor_plan, master_plan` |
| isPublished | Boolean | Y | controls public website visibility |
| stats | `{ total, available, reserved, booked, sold, unavailable }` | Y | maintained counters |

- **Indexes:** `{companyId, slug}` unique; `{companyId, lifecycleStatus}`; `{companyId, 'address.city'}`; `{companyId, isPublished}`; `geo` 2dsphere.
- **Scope:** company; read by all staff, write by Property Manager and Admin. Public API returns published projects with public fields only.
- **Audit:** Full.

### 3.18 properties

| Field | Type | Req | Notes |
|---|---|---|---|
| projectId | ObjectId → projects | N | null for standalone resale/rental listings |
| unitNumber | String | C | required when `projectId` is set; unique within the project |
| title, slug | String | Y | slug unique per company |
| type | Enum `apartment, villa, plot, commercial, office, shop, other` | Y | |
| listingPurpose | Enum `sale, rent` | Y | |
| configuration | String | N | e.g. `3 BHK` |
| bedrooms, bathrooms, floor, totalFloors | Number | N | non-negative integers |
| facing | Enum `north, south, east, west, north_east, north_west, south_east, south_west` | N | |
| area | `{ carpetSqFt, builtUpSqFt, superBuiltUpSqFt, plotSqFt }` | N | positive numbers |
| priceMinor | Number | Y | > 0 |
| priceHistory[] | `{ priceMinor, changedBy, changedAt, reason }` | Y | appended on every price change; never edited |
| amenities[] | String | N | |
| address, geo | as projects | N | inherit from project when absent |
| status | Enum `available, reserved, booked, sold, unavailable` | Y | changed only through booking services or an authorized manual action |
| activeBookingId | ObjectId → bookings | N | set while `reserved`, `booked` or `sold` |
| statusChangedAt | Date | Y | |
| media[] | as projects | N | |
| isPublished | Boolean | Y | |

- **Validation:** `status` in `reserved, booked, sold` requires `activeBookingId`; `available` requires it to be null.
- **Indexes:** `{companyId, projectId, unitNumber}` unique partial (where `projectId` exists); `{companyId, slug}` unique; `{companyId, status, type, priceMinor}`; `{companyId, projectId, status}`; `{companyId, isPublished, status}`; `geo` 2dsphere.
- **Scope:** as projects. **Audit:** Full; price and status changes are named actions.

### 3.19 siteVisits

| Field | Type | Req | Notes |
|---|---|---|---|
| visitCode | String | Y | `SV-` counter |
| leadId | ObjectId → leads | Y | |
| projectId, propertyId | ObjectId | C | at least one |
| agentId | ObjectId → users | Y | |
| teamId | ObjectId | N | |
| scheduledAt | Date | Y | future on create |
| durationMinutes | Number | N | default 60 |
| meetingPoint | String | N | |
| status | Enum `scheduled, confirmed, completed, cancelled, no_show` | Y | |
| confirmedAt, completedAt | Date | N | |
| cancelReason | String | C | required when cancelled |
| rescheduleHistory[] | `{ from, to, reason, by, at }` | N | |
| outcome | `{ attendees, feedback, objections, interestLevel, nextStep }` | C | required when completed; `interestLevel` enum `high, medium, low, none` |
| requestedVia | Enum `agent, website, portal` | Y | |
| reminders[] | `{ channel, jobKey, sentAt, status }` | N | |

- **Indexes:** `{companyId, visitCode}` unique; `{companyId, agentId, scheduledAt}`; `{companyId, leadId, scheduledAt: -1}`; `{companyId, status, scheduledAt}`; `{companyId, projectId, scheduledAt}`.
- **Scope:** agent; managers by team; Property Manager read; Admin all. **Audit:** Action for every status change, plus a lead activity.

### 3.20 bookings

One document is both the booking and the deal record (§B.6).

| Field | Type | Req | Notes |
|---|---|---|---|
| bookingCode | String | Y | `BK-` counter |
| leadId | ObjectId → leads | Y | |
| customerProfileId | ObjectId → customerProfiles | Y | |
| projectId | ObjectId → projects | N | |
| propertyId | ObjectId → properties | Y | |
| propertySnapshot | `{ title, unitNumber, projectName, listPriceMinor }` | Y | frozen at creation |
| agentId, teamId | ObjectId | Y / N | |
| status | Enum `reserved, confirmed, cancelled, expired` | Y | |
| dealStage | Enum `token_received, agreement_pending, agreement_signed, registration_pending, registered, closed` | N | independent of `status` |
| bookingDate | Date | Y | |
| dealClosedAt | Date | N | not a substitute for booking or due dates |
| reservedUntil | Date | C | required while `reserved`; drives the expiry job |
| agreedPriceMinor | Number | Y | > 0 |
| discount | `{ amountMinor, reason, approvedBy, approvedAt }` | N | approval required above the company threshold |
| bookingAmountMinor | Number | Y | ≥ 0 and ≤ agreed price |
| totals | `{ scheduledMinor, paidMinor, refundedMinor, outstandingMinor }` | Y | recalculated from `payments`; `outstanding = agreed − paid + refunded` |
| paymentStatus | Enum `pending, partial, paid, overdue, refunded` | Y | derived roll-up of the instalments |
| verification | `{ agreementStatus, documentsStatus, verifiedBy, verifiedAt, notes }` | N | statuses enum `pending, submitted, verified, rejected` |
| confirmation | `{ confirmedBy, confirmedAt }` | C | required when confirmed |
| cancellation | `{ requestedBy, requestedAt, reason, approvedBy, approvedAt, refundDueMinor, refundStatus }` | C | required when cancelled; `refundStatus` enum `not_applicable, pending, processed` |

- **Validation / safeguards:** the double-booking guard is a **unique partial index on `{companyId, propertyId}` where `status` is `reserved` or `confirmed`**, so a second active booking for the same unit fails at the database. Creation, confirmation, cancellation and expiry each update the booking and the property in one MongoDB transaction (requires a replica set).
- **Indexes:** `{companyId, bookingCode}` unique; the partial unique above; `{companyId, status, bookingDate: -1}`; `{companyId, leadId}`; `{companyId, customerProfileId}`; `{companyId, agentId, status}`; `{companyId, status, reservedUntil}`; `{companyId, paymentStatus}`.
- **Scope:** agent; managers by team; Admin all; customer sees own via portal (no discount approval or internal notes).
- **Audit:** Full with before/after. Named actions: reserve, confirm, discount approval, cancel request, cancel approval, refund processed, expiry.

### 3.21 payments

One document per instalment line of a booking. Money received against it is an embedded, append-only list.

| Field | Type | Req | Notes |
|---|---|---|---|
| bookingId | ObjectId → bookings | Y | |
| customerProfileId | ObjectId | Y | |
| sequence | Number | Y | order within the booking |
| title | String | Y | e.g. `Booking amount`, `On agreement` |
| amountMinor | Number | Y | > 0 |
| dueDate | Date | Y | |
| paidMinor, refundedMinor | Number | Y | sums of `transactions`; maintained |
| status | Enum `pending, partial, paid, overdue, refunded` | Y | see §4.4 |
| transactions[] | `{ _id, kind, amountMinor, paidAt, mode, referenceNo, receiptNo, receiptFileId, note, recordedBy, recordedAt, voided, voidedBy, voidReason }` | N | `kind` enum `payment, refund`; `mode` enum `upi, bank_transfer, cheque, card, cash, gateway`; `referenceNo` required except for cash; never deleted — corrected by voiding |
| waived | `{ by, at, reason }` | N | |

- **Validation:** sum of non-voided payments ≤ `amountMinor`; refunds ≤ paid; sum of a booking's instalments ≤ agreed price.
- **Indexes:** `{companyId, bookingId, sequence}` unique; `{companyId, status, dueDate}`; `{companyId, customerProfileId, dueDate}`; `{companyId, 'transactions.receiptNo'}` unique sparse.
- **Scope:** follows the booking; recording payments needs `payment:record`; voiding and refunds need `payment:approve`.
- **Audit:** Full; every transaction, void and refund is a named action with amounts.

### 3.22 conversations

One thread per lead per channel address.

| Field | Type | Req | Notes |
|---|---|---|---|
| leadId | ObjectId → leads | Y | |
| customerProfileId | ObjectId | N | |
| channel | Enum `whatsapp, email` | Y | |
| contactAddress | String | Y | normalized phone or email |
| integrationId | ObjectId → integrations | Y | |
| ownerId | ObjectId → users | N | follows the lead owner |
| status | Enum `open, closed` | Y | |
| lastMessageAt, lastInboundAt | Date | N | `lastInboundAt` determines the WhatsApp 24-hour free-form window |
| lastMessagePreview | String | N | ≤ 200 |
| unreadCount | Number | Y | |

- **Indexes:** `{companyId, channel, contactAddress}` unique; `{companyId, leadId}`; `{companyId, ownerId, lastMessageAt: -1}`; `{companyId, status, lastMessageAt: -1}`.
- **Scope:** follows the lead. **Audit:** Action (reassign, close).

### 3.23 messages

| Field | Type | Req | Notes |
|---|---|---|---|
| conversationId | ObjectId → conversations | Y | |
| leadId | ObjectId → leads | Y | |
| channel | Enum `whatsapp, email` | Y | |
| direction | Enum `outbound, inbound` | Y | |
| from, to | String | Y | |
| subject | String | C | required for email |
| body | String | N | |
| templateId | ObjectId → messageTemplates | N | |
| templateVariables | Map | N | |
| attachments[] | ObjectId → fileAssets | N | |
| status | Enum `queued, sending, sent, delivered, read, failed, received` | Y | see §4.5 |
| statusHistory[] | `{ status, at, providerPayloadRef }` | Y | |
| providerMessageId | String | N | set once the provider accepts |
| error | `{ code, message, retryable }` | N | |
| attempts | Number | Y | |
| idempotencyKey | String | Y | prevents duplicate sends on retry |
| sentBy | `{ type, userId, automationRunId }` | Y | `type` enum `user, automation, system, customer` |
| scheduledFor | Date | N | |

- **Validation:** a message cannot be queued unless the channel integration is `connected`, the recipient's consent for that channel is not `withdrawn`, and (WhatsApp) either a template is used or the 24-hour window is open. Private notes are a different collection and cannot be sent.
- **Indexes:** `{companyId, conversationId, createdAt}`; `{companyId, leadId, createdAt: -1}`; `{companyId, providerMessageId}` unique sparse; `{companyId, idempotencyKey}` unique; `{companyId, status, scheduledFor}`.
- **Scope:** follows the lead. **Audit:** Self via `statusHistory`; sends are also a lead activity. Messages are never edited or deleted.

### 3.24 messageTemplates

| Field | Type | Req | Notes |
|---|---|---|---|
| name | String | Y | unique per company and channel |
| channel | Enum `whatsapp, email` | Y | |
| category | Enum `follow_up, site_visit, booking, payment, welcome, general` | Y | |
| subject | String | C | required for email |
| body | String | Y | placeholders `{{lead.name}}` etc.; every placeholder must be in the allowed variable list |
| variables[] | String | Y | derived from body on save |
| language | String | Y | |
| provider | `{ templateName, approvalStatus, lastSyncedAt }` | N | WhatsApp only; `approvalStatus` enum `not_submitted, pending, approved, rejected` |
| active | Boolean | Y | |

A WhatsApp template can be used for sending only when `provider.approvalStatus = approved`. Until an integration exists, templates are stored text that agents can copy.

- **Indexes:** `{companyId, channel, name}` unique; `{companyId, channel, active}`.
- **Scope:** company; read all staff; write Admin and Manager. **Audit:** Full.

### 3.25 campaigns

| Field | Type | Req | Notes |
|---|---|---|---|
| name | String | Y | |
| sourceId | ObjectId → leadSources | Y | |
| platform | Enum `meta, google, portal, offline, other` | Y | |
| externalIds | `{ campaignId, adSetIds[], adIds[], formIds[] }` | N | used to match incoming webhook leads |
| utm | `{ source, medium, campaign }` | N | used to match website leads |
| projectId | ObjectId → projects | N | |
| startDate, endDate | Date | N | end ≥ start |
| budgetMinor | Number | N | |
| status | Enum `planned, active, paused, ended` | Y | |

- **Indexes:** `{companyId, platform, 'externalIds.campaignId'}` unique sparse; `{companyId, 'utm.campaign'}`; `{companyId, status}`.
- **Scope:** company; Admin and Manager. **Audit:** Full.

Attribution is not a collection of its own: the lead keeps its first-touch `campaignId` and `attribution` for life, and reports join leads → site visits → bookings → payments on `leadId`.

### 3.26 campaignSpend

`campaignId` (Y), `date` (Y, day precision), `amountMinor` (Y, ≥ 0), `impressions`, `clicks` (N), `origin` enum `manual, provider_sync` (Y), `enteredBy`.

- **Indexes:** `{companyId, campaignId, date}` unique.
- **Scope:** Admin and Manager. **Audit:** Full for manual entries. Cost-per-lead and CPA are reported only for periods that have spend rows; missing spend is shown as missing, never estimated (§B.7).

### 3.27 notifications

In-app notifications. Email/WhatsApp copies of an alert go through `messages`-style delivery, not this collection.

| Field | Type | Req | Notes |
|---|---|---|---|
| recipientType | Enum `user, customer` | Y | |
| recipientId | ObjectId | Y | |
| eventKey | String | Y | from `constants/events.js`, e.g. `lead.assigned`, `follow_up.due`, `booking.confirmed` |
| title, body | String | Y | |
| entity | `{ kind, id }` | N | deep-link target |
| severity | Enum `info, warning, critical` | Y | |
| readAt | Date | N | |
| dedupeKey | String | N | stops repeated reminders for the same event |

- **Indexes:** `{companyId, recipientId, readAt, createdAt: -1}`; `{companyId, recipientId, dedupeKey}` unique sparse; TTL 180 days on `createdAt`.
- **Scope:** recipient only. **Audit:** none (operational data).

### 3.28 automationRules (Phase 4; built as `AutomationRule`, Part 16)

> Built differently from the draft below: actions are `assign_agent, create_follow_up, notify_agent, notify_manager, send_whatsapp_template, send_email_template, create_escalation_task, update_workflow_fields` (no stage change: a stage only changes through a person or a booking), limits are `maxRunsPerLeadPerDay` and `cooldownMinutes`, and every run is stored in `automationexecutions` with a unique `dedupeKey`. The lead score lives only on `leads.score`; property matches are never stored.

| Field | Type | Req | Notes |
|---|---|---|---|
| name, description | String | Y / N | |
| enabled | Boolean | Y | default false; a rule must pass a test run before first enable |
| trigger | `{ event, params }` | Y | `event` from the event catalogue (`lead.created`, `lead.not_contacted`, `follow_up.due`, `site_visit.completed`, …) |
| conditions[] | `{ field, operator, value }` | N | operators enum `eq, ne, in, nin, gt, gte, lt, lte, exists`; fields restricted to a whitelist |
| actions[] | `{ type, params, order }` | Y | `type` enum `assign_lead, create_follow_up, notify_user, send_message, change_stage, escalate`; at least one |
| limits | `{ maxRunsPerEntityPerDay, cooldownMinutes }` | Y | loop protection |
| version | Number | Y | incremented on every edit |
| lastTestedAt, lastTestedVersion | Date, Number | N | |

- **Indexes:** `{companyId, enabled, 'trigger.event'}`.
- **Scope:** Admin only. **Audit:** Full; enable/disable are named actions.

### 3.29 automationRuns (Phase 4; built as `AutomationExecution`, Part 16)

Append-only: `ruleId`, `ruleVersion`, `triggerEvent`, `eventId`, `entity {kind, id}`, `mode` enum `live, test`, `status` enum `queued, running, succeeded, partially_failed, failed, skipped`, `skipReason` (e.g. `no_consent`, `cooldown`, `condition_false`), `actionResults[] { type, status, resultRef, error }`, `attempts`, `startedAt`, `finishedAt`, `causedByRunId` (chain depth guard).

- **Indexes:** `{companyId, ruleId, eventId}` unique (idempotency); `{companyId, ruleId, createdAt: -1}`; `{companyId, 'entity.kind', 'entity.id', createdAt: -1}`; `{companyId, status}`.
- **Scope:** Admin. **Audit:** Self.

### 3.30 fileAssets

| Field | Type | Req | Notes |
|---|---|---|---|
| owner | `{ kind, id }` | Y | `kind` enum `lead, customer, project, property, booking, payment, user, company, message` |
| category | Enum `photo, video, brochure, floor_plan, id_proof, agreement, receipt, avatar, logo, import, export, other` | Y | |
| originalName | String | Y | sanitized |
| mimeType | String | Y | allow-list per category; checked against file signature, not just extension |
| sizeBytes | Number | Y | per-category limit |
| storage | `{ provider, bucket, key }` | Y | `provider` enum `local, s3`; key is server-generated, never user-supplied |
| checksumSha256 | String | Y | |
| visibility | Enum `private, public` | Y | public only for published project/property media and logos |
| uploadedBy | ObjectId → users | C | required unless uploaded by a portal customer |
| scanStatus | Enum `not_scanned, clean, infected` | Y | |

Downloads of private files go through an authorized endpoint that issues a short-lived URL.

- **Indexes:** `{companyId, 'owner.kind', 'owner.id', createdAt: -1}`; `{companyId, 'storage.key'}` unique; `{companyId, category}`.
- **Scope:** inherits from the owner record; `id_proof` and `agreement` additionally require `file:view_sensitive`.
- **Audit:** Action — upload, delete, and download of sensitive categories.

### 3.31 auditLogs

Append-only security and business trail. No update or delete path exists in the application.

| Field | Type | Req | Notes |
|---|---|---|---|
| actorType | Enum `user, customer, system, automation, webhook` | Y | |
| actorId | ObjectId | C | required for user and customer |
| actorRoleKey | String | N | role at the time |
| action | String | Y | `resource.verb`, e.g. `lead.update`, `lead.export`, `lead.view_contact`, `booking.confirm`, `role.update`, `auth.login_failed` |
| entity | `{ kind, id, code }` | N | |
| before, after | Mixed | N | changed paths only; secrets and password hashes are stripped; contact fields masked for export actions |
| meta | `{ reason, count, filters, requestId }` | N | export size and filters, bulk counts |
| ip, userAgent | String | N | |
| occurredAt | Date | Y | |

- **Indexes:** `{companyId, occurredAt: -1}`; `{companyId, 'entity.kind', 'entity.id', occurredAt: -1}`; `{companyId, actorId, occurredAt: -1}`; `{companyId, action, occurredAt: -1}`.
- **Scope:** Admin (and roles granted `audit:view`); viewing the audit log is itself not logged to avoid recursion, exporting it is.
- **Retention:** no TTL until decision D11 is settled.

### 3.32 integrations

| Field | Type | Req | Notes |
|---|---|---|---|
| capability | Enum `whatsapp, email, storage, maps, spam_protection, meta_leads, google_leads, payment_gateway` | Y | one active per capability per company |
| provider | String | Y | e.g. `meta_cloud_api`, `ses`, `smtp`, `resend`, `s3`, `google_maps`, `turnstile` |
| status | Enum `not_configured, connected, error, disabled` | Y | set only by a real connection test or provider response — never by a form save alone |
| publicConfig | Mixed | N | non-secret values: sender address, phone number ID, bucket name, region |
| secretRef | `{ ciphertext, keyVersion }` | N | AES-256-GCM encrypted with a key from the server environment; `select: false`; never returned by any API — responses expose only `hasSecret: true` and the last four characters |
| webhook | `{ verifyTokenHash, lastEventAt }` | N | |
| lastCheckedAt, lastError | Date, String | N | |
| enabledBy, enabledAt | ObjectId, Date | N | |

- **Indexes:** `{companyId, capability}` unique.
- **Scope:** Admin only. **Audit:** Full with secrets redacted; credential change, connect, disable and failed test are named actions.

### 3.33 Supporting collections

| Collection | Purpose | Key fields | Indexes |
|---|---|---|---|
| webhookEvents | Reject duplicate/replayed provider events | `provider`, `eventId`, `receivedAt`, `processedAt`, `status`, `payloadHash` | `{provider, eventId}` unique; TTL 30 days |
| counters | Atomic sequence per company and code type | `key` (`lead`, `booking`, `customer`, `siteVisit`, `receipt`), `seq` | `{companyId, key}` unique |
| websiteContent | Selected template, theme and shared sections for the public site | `templateId`, `theme`, `sections { hero, about, contact, footer, seo }`, `publishedAt` | `companyId` unique |

---

## 4. Lifecycles

### 4.1 Lead lifecycle

Stage names and order are configurable; the four **categories** are fixed and drive the rules.

```mermaid
stateDiagram-v2
  [*] --> New: enquiry captured
  New --> Contacted: valid contact logged
  Contacted --> Interested
  Interested --> Qualified: budget, location, type, timeline checked
  Qualified --> SiteVisitScheduled: visit created
  SiteVisitScheduled --> SiteVisitCompleted: visit completed with feedback
  SiteVisitCompleted --> Negotiation
  Negotiation --> Won: booking confirmed
  Qualified --> Negotiation: no visit needed
  New --> Lost
  Contacted --> Lost
  Interested --> Lost
  Qualified --> Lost
  SiteVisitScheduled --> Lost
  SiteVisitCompleted --> Lost
  Negotiation --> Lost
  Lost --> Contacted: reopened by manager
  Won --> Cancelled: confirmed booking cancelled
  Cancelled --> Negotiation: customer re-engages
  Won --> [*]
```

Rules:

- Open stages may move forward or backward by users with `lead:change_stage`; every move records actor, from, to and time.
- **Won** is set only by the booking confirmation service, never by hand.
- **Lost** requires `lostReasonKey` and is allowed only from open stages.
- **Cancelled** is set only when the lead's confirmed booking is cancelled; the booking and its history are kept.
- Reopening from Lost needs `lead:reopen` and a reason.
- Priority, assignment, archive and merge are independent of stage.

Side tracks on the same lead: `unassigned → assigned → reassigned` (ownership), `active → archived → restored` (visibility), `flagged duplicate → merged` (terminal, read-only).

### 4.2 Booking lifecycle

```mermaid
stateDiagram-v2
  [*] --> Reserved: unit available, booking created
  Reserved --> Confirmed: confirmation event approved
  Reserved --> Expired: hold period ends (job)
  Reserved --> Cancelled: withdrawn
  Confirmed --> Cancelled: cancellation approved
  Expired --> [*]
  Cancelled --> [*]
  Confirmed --> [*]: deal closed
```

| Transition | Property status | Lead effect | Guard |
|---|---|---|---|
| Create → Reserved | available → reserved | none | unit must be `available`; partial unique index; transaction |
| Reserved → Confirmed | reserved → booked | stage → Won | `booking:confirm`; discount approved if above threshold |
| Reserved → Expired | reserved → available | none | job re-checks status and `reservedUntil` |
| Reserved → Cancelled | reserved → available | none | reason required |
| Confirmed → Cancelled | booked/sold → available | stage → Cancelled | request + separate approver; refund amount decided |
| Deal stage → closed | booked → sold | none | all instalments paid or waived, verification complete |

`dealStage` moves independently inside a confirmed booking: `token_received → agreement_pending → agreement_signed → registration_pending → registered → closed`.

### 4.3 Site visit lifecycle

```mermaid
stateDiagram-v2
  [*] --> Scheduled
  Scheduled --> Confirmed: customer confirms
  Scheduled --> Scheduled: rescheduled (reason logged)
  Confirmed --> Scheduled: rescheduled
  Scheduled --> Cancelled
  Confirmed --> Cancelled
  Scheduled --> Completed
  Confirmed --> Completed: outcome recorded
  Scheduled --> NoShow
  Confirmed --> NoShow
  Completed --> [*]
  Cancelled --> [*]
  NoShow --> [*]
```

- Creating a visit can move the lead to Site Visit Scheduled; completing it can move the lead to Site Visit Completed. Both are suggestions applied by the service only if the lead is in an earlier open stage; visit status never overwrites a later lead stage.
- Completion requires feedback and next step, and offers to create a follow-up.
- Completed, Cancelled and No-show are terminal; a new attempt is a new visit linked to the same lead.
- A visit requested from the website or portal starts as `scheduled` with `requestedVia` set and no confirmation until an agent accepts the slot.

### 4.4 Payment (instalment) lifecycle

```mermaid
stateDiagram-v2
  [*] --> Pending: instalment scheduled
  Pending --> Partial: part received
  Pending --> Paid: full amount received
  Pending --> Overdue: due date passed (job)
  Partial --> Paid
  Partial --> Overdue: due date passed with balance
  Overdue --> Partial: part received
  Overdue --> Paid
  Paid --> Refunded: refund recorded
  Partial --> Refunded: refund recorded
  Refunded --> [*]
  Paid --> [*]
```

- Status is recalculated from non-voided transactions and the due date after every change; it is never set directly.
- A wrong entry is voided with a reason, not deleted; the instalment is then recalculated.
- Refunds are recorded only against a cancelled booking with an approved cancellation.
- Booking `paymentStatus` roll-up: any instalment overdue → `overdue`; all paid → `paid`; any money received → `partial`; all refunded → `refunded`; otherwise `pending`.

### 4.5 Communication event lifecycle

```mermaid
stateDiagram-v2
  [*] --> Queued: send requested, checks passed
  [*] --> Blocked: no integration, no consent, or window closed
  Queued --> Sending: worker picks up
  Sending --> Sent: provider accepted, ID stored
  Sending --> Queued: retryable error (backoff)
  Sending --> Failed: permanent error or retries exhausted
  Sent --> Delivered: provider webhook
  Delivered --> Read: provider webhook
  Sent --> Failed: provider reports failure
  [*] --> Received: inbound webhook verified
  Failed --> [*]
  Read --> [*]
  Received --> [*]
  Blocked --> [*]
```

- **Blocked** requests are rejected with the reason shown to the user; no message document is stored as sent. This is how "never simulate a successful integration" is enforced in the data.
- Outbound: one idempotency key per send request; the worker re-checks consent and integration status immediately before calling the provider.
- Status webhooks are verified, de-duplicated through `webhookEvents`, and may arrive out of order — a status only moves forward (`sent → delivered → read`), except `failed`.
- Inbound: verified webhook → find or create conversation by channel and address → match lead by normalized phone/email, or create a new lead with source `whatsapp` → store message as `received` → notify owner. Opt-out keywords or unsubscribe links write a `consentRecords` row.
- Every outbound and inbound message adds a lead activity; failures are visible on the lead and in the inbox.

---

## 5. Cross-collection rules

| Rule | How the data enforces it |
|---|---|
| Tenant isolation | `companyId` on every document and leading every index; injected by the repository layer; sockets, jobs, exports and file URLs all resolve it from the authenticated session |
| Separate status dimensions (§5) | Five distinct fields in five places: `leads.stageKey`, `leads.priority`, `siteVisits.status`, `properties.status`, `payments.status` (+ `bookings.status`). None is derived from another |
| No double booking | Partial unique index on active bookings per property + transaction + optimistic concurrency on the property |
| Reminders fire once | Deterministic job key on `followUps.reminder.jobKey`; worker re-reads status before acting; `notifications.dedupeKey` |
| Webhooks processed once | `webhookEvents` unique key; `leads.attribution.externalLeadId` unique sparse; `messages.providerMessageId` unique sparse |
| History is never lost | Append-only: `leadAssignments`, `leadActivities`, `consentRecords`, `auditLogs`, `automationRuns`, `loginHistory`, `priceHistory[]`, `transactions[]`, `statusHistory[]`. Merge re-parents child records to the surviving lead and keeps the merged lead as a read-only tombstone |
| Private notes stay private | Notes live in `leadActivities` with `visibility`; `messages` has no path that reads from it; portal and public serializers are allow-lists |
| Secrets stay on the server | `passwordHash`, token hashes and `integrations.secretRef` are excluded from default selection and from audit payloads |
| Deactivated agents | `users.status = inactive` blocks login, revokes refresh tokens, and removes the user from assignment eligibility; their leads stay with them until reassigned by a manager |

---

## 6. Unresolved business decisions

These are not answered by the requirements document. Each has a default the design above assumes; changing the answer changes the fields noted.

| # | Decision | Default assumed | What changes if different |
|---|---|---|---|
| D1 | What counts as "Contacted" (§5: "define the exact rule") | A logged call with outcome `connected`, or any inbound message from the lead. An attempt alone does not count | `firstContactedAt` rule, response-time reports, escalation trigger |
| D2 | Lead visibility for agents (§10.2) | Own leads plus those explicitly shared; managers see their team | `roles.dataScope`, `leads.sharedWith` |
| D3 | Exact Won milestone (§10.2) | Booking status becomes `confirmed` | `companySettings.booking.wonTrigger`; could instead be token payment received or agreement signed |
| D4 | Does Reserved exist as a hold before confirmation, and for how long | Yes, 48-hour hold, then auto-expiry | `reservedUntil`, expiry job, property `reserved` state |
| D5 | When a unit becomes Sold rather than Booked | When the deal stage reaches `closed` | Property status transitions |
| D6 | Who approves discounts and cancellations/refunds, and thresholds | Sales Manager approves; Company Admin above a percentage threshold; requester cannot approve their own | `discount.approvedBy`, `cancellation.approvedBy`, permissions |
| D7 | Refund policy on cancellation | Refund amount entered manually by the approver; no automatic deduction rules | `cancellation.refundDueMinor` calculation |
| D8 | Lead acceptance/rejection workflow (§4.5: "only if the business chooses") | Off | `leadAssignments.response`, extra notifications |
| D9 | One lead per person, or one per enquiry | One lead per person; repeat enquiries are flagged as duplicates and merged or linked | Dedup rule; whether `phoneNormalized` could be unique |
| D10 | Permanent deletion and retention of leads | No hard delete in the MVP; archive only | `retention` settings, purge job, privacy erasure flow |
| D11 | Audit log and login history retention | Audit kept indefinitely; login history 400 days | TTL indexes |
| D12 | Resale and rental listings without a project | Supported (`projectId` optional) | Could simplify to project units only |
| D13 | Multiple co-buyers on one booking | Single customer per booking | `customerProfileId` would become an array with a primary |
| D14 | Taxes and charges (GST, stamp duty, registration, maintenance) on bookings | Not modelled; agreed price is a single figure | Charge lines on booking and instalments |
| D15 | Receipt numbering format and whether receipts are generated documents | Sequential per company; PDF generated on demand | `counters`, `receiptFileId` |
| D16 | Single currency per company | Yes | Money fields would need a currency code each |
| D17 | Customer portal: phase, login method (password or WhatsApp OTP), self-registration | Later phase; email + password; registration only for existing leads/customers | `customerProfiles.portal` |
| D18 | Consent wording, and whether marketing consent is separate from transactional | Separate purposes, captured on forms with a versioned wording | `consentRecords.purpose`, form design; needs legal review for India (§8) |
| D19 | Telecaller field restrictions (§3: "permitted lead fields") | Sees name, phone, requirement and notes; no budget history, documents or bookings | `roles.restrictedFields` |
| D20 | Branch as a visibility boundary | Branch is organisational and usable as a data scope, off by default | `dataScope: branch` usage |
| D21 | Escalation targets and timings | First-response target 30 minutes in working hours; escalate to `reportsTo`; follow-up escalates after 2 overdue reminders | `companySettings.assignment`, `followUp` |
| D22 | Working hours and holidays for response targets | Not modelled; targets run on clock time | A business-hours calendar in settings |
| D23 | Email inbox sync (§6 optional) | Outbound transactional only; inbound email not captured | `conversations` for email would become two-way |
| D24 | Custom fields on leads in the MVP | Supported for leads only, not filterable | Indexing strategy for custom fields |
| D25 | Which marketing platforms are actually used (§10.2) | Meta only | `campaigns.platform` values and webhook work |
