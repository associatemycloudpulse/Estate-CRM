# Communications: WhatsApp, email and notifications

How messages leave and enter the CRM, what each state means, and how to set the providers up. This is the Part 13 reference.
Companion to [MODULE_MATRIX.md](MODULE_MATRIX.md) (what exists) and [DATA_ARCHITECTURE.md](DATA_ARCHITECTURE.md) (original design).

## 1. What is built

| Area | Where (backend `src/modules/`) | Where (admin `src/`) |
|---|---|---|
| Sending, history, inbox, resend | `communications/communications.service.js`, `delivery.service.js` | `pages/communications/InboxPage`, `features/communications/components/MessagePanel` |
| Message templates and WhatsApp approval | `communications/templates.service.js`, `providers/template-status.js` | `pages/communications/TemplatesPage` |
| Provider senders (WhatsApp, Resend, SMTP) | `communications/providers/senders.js` | |
| Retry job | `communications/jobs/communications.jobs.js` | |
| Limits and usage | `communications/usage.service.js` | Integrations, Usage tab |
| Provider settings, test connection, test message | `integrations/integrations.service.js`, `providers/catalog.js`, `providers/connection-test.js` | `pages/settings/IntegrationsPage` (Providers tab) |
| Webhooks | `integrations/webhooks.*` | |
| Delivery log, webhook log | `communications/delivery-log.model.js`, `integrations/webhook-event.model.js`, `integration-logs.service.js` | Integrations, Delivery log and Webhook events tabs |
| In-app notifications and preferences | `notifications/*` | `pages/notifications/NotificationsPage`, `features/notifications/components/NotificationPreferences` (on Profile settings) |

The public website and customer portal are not part of this.

## 2. Message states

A state is only ever set from something that really happened. Nothing in the system marks a message `delivered` or `read` except the provider's own report.

| State | Meaning |
|---|---|
| `queued` | Not handed to the provider yet, or waiting to be tried again. A reason and the next try time are shown. |
| `sent` | The provider **accepted** the message and gave us its id. It is not yet known to be delivered. |
| `delivered`, `read` | The provider reported it (WhatsApp webhook, Resend webhook). States only move forward: a late `sent` never undoes `read`. |
| `failed` | Ended without being sent, with the reason. A person can send it again. |
| `bounced` | Email only: the receiving server refused it (Resend report). |
| `simulated` | Simulated mode: **nothing was sent** and nothing ever will be. No provider id. Shown as "Simulated, not sent". The lead is not marked as contacted. |
| `received` | An incoming message. |

## 3. Retries, duplicates and limits

Rule: a message must not reach the customer twice because the network hid an answer.

| What happened | What the system does |
|---|---|
| Provider refused it (4xx) | `failed`, final. |
| "Slow down" (429), or the connection could not even be opened | Tried again after 1, 5, then 15 minutes (the same record). |
| WhatsApp: timeout, dropped connection, 500/502/503/504 (it may have been sent) | Stays `queued`, marked unconfirmed, and **waits 10 minutes for WhatsApp's own report** about this message. Every message carries its id in `biz_opaque_callback_data`, which WhatsApp returns in status reports. A report that names it settles the question (linked and marked sent, never sent again). If none arrives, it is tried once more with the same reference. |
| Email through Resend: same situations | Retried soon with the **same `Idempotency-Key`** (the message id). Resend never sends the same key twice. |
| Email through SMTP: dropped connection or timeout | No idempotency exists, so it is **not** retried. It fails with "It may have been sent. Check before sending again." and a person decides. A temporary 4xx, or a connection that never opened, is retried. |
| After the last allowed try | `failed`. A late provider report that names an unconfirmed message still corrects it to `sent`. |

- Tries per message: `COMM_MAX_ATTEMPTS` (default 3, first try included). A retry is leased for 2 minutes so two server processes never send the same message.
- Before every retry consent and the provider connection are checked again.
- **Send again** (`POST /communications/:id/resend`) re-sends a `failed` message on the same record with all the checks of a new send (consent, connection, daily limit, WhatsApp 24-hour window, template approval). Pressing it twice sends once. A resent email uses a new idempotency key.
- **Daily limit** per company and channel: `COMM_DAILY_LIMIT` (default 1000), overridable per channel on the Integrations screen. Counts `queued, sent, delivered, read` for the company's calendar day. Failed and simulated messages cost nothing. Over the limit: `429 LIMIT_REACHED`.
- **Remaining risk:** WhatsApp has no idempotency key. If WhatsApp accepted a message but never reported on it within 10 minutes, the one retry can duplicate it.

## 4. Consent and opt-out

- A lead with `consent.<channel>.status = withdrawn` cannot be messaged on that channel (`409 CONSENT_WITHDRAWN`), including by retries and resends.
- An incoming WhatsApp "STOP" or "UNSUBSCRIBE" withdraws WhatsApp consent.
- A spam complaint reported by Resend withdraws email consent.

## 5. WhatsApp specifics

- Only the official WhatsApp Business Cloud API is used. WhatsApp Web is never automated.
- Free text is allowed only within 24 hours of the customer's last message (`409 WINDOW_CLOSED`). Otherwise an **approved template** is needed.
- **Template approval.** A template that names a Meta template (name and language) has an approval state: `unverified` (not checked), `pending`, `approved`, `rejected` (with Meta's reason), `paused`. A live send is refused unless it is `approved` (`409 TEMPLATE_NOT_APPROVED`, with the reason). Simulated mode is not held back. The state comes from **Check status** on the Templates page (needs the Business account ID in the WhatsApp settings and live mode) and from Meta's `message_template_status_update` webhook. Changing the Meta name or language resets it to `unverified`.
- **Test message** (Integrations, WhatsApp card): sends Meta's sample `hello_world` template to a number. The answer is `sent` (accepted), never `delivered`.

## 6. Setting up the providers

Open **Settings, Integrations**. Each card shows the status, sender details (WhatsApp number and business name as Meta reports them), webhook health and the daily limit. Nothing saved there is ever shown again; the screen only says whether a secret is set and where it comes from.

Live mode cannot be saved with a required setting or credential empty. A credential supplied by the environment (section 8) counts as set and is shown locked.

### WhatsApp
1. Fill **Phone number ID**, **Business account ID** (for template checks), **Access token** and **App secret**. Choose **Live**, **Save**, **Test connection**.
2. In the Meta app, set the callback URL to the **Webhook URL** shown on the card and the verify token to the **Verify token** shown. Subscribe to `messages` and `message_template_status_update`.
3. **Send test message** to confirm, then watch the **Webhook events** tab for the first call.

### Email
- **Resend:** fill **From email** (a verified domain), **Resend API key**, and the **Webhook signing secret** (`whsec_...`). In Resend, add the **Webhook URL** shown on the card and subscribe to `email.delivered`, `email.bounced`, `email.complained`, `email.failed` (and `email.received` if you want customer replies in the Inbox). Without the signing secret no report is accepted.
- **SMTP:** choose the method, fill host, port, encryption, username and password, or leave the host blank to use the server's own `SMTP_*` settings. SMTP servers report nothing back, so there is no webhook and no delivered or bounced state.
- Optional **Reply-to**. Replies reach the CRM only when Resend's inbound is switched on for your domain (section 10d); an SMTP-only setup receives nothing.

### Simulated mode
Lets people try the screens without accounts. Messages are recorded as `simulated`, test messages say nothing was sent.

## 7. Webhooks

All webhook URLs are public on purpose: `/api/v1/webhooks/<provider>/<key>`. The long random key picks the company; the signature proves the caller.

| Provider | Authentication | Events handled |
|---|---|---|
| `whatsapp` | `X-Hub-Signature-256` HMAC-SHA256 of the raw body with the app secret; GET handshake with the verify token | customer messages, delivery statuses (`sent, delivered, read, failed`), template status updates |
| `email` (Resend) | Svix: `svix-id`, `svix-timestamp`, `svix-signature` (`v1,<base64 HMAC-SHA256 of "id.timestamp.body">`, keyed with the `whsec_` secret); timestamp within 5 minutes | `email.delivered`, `email.bounced`, `email.complained`, `email.failed` |
| `meta_leads` | `X-Hub-Signature-256` | Facebook/Instagram lead events |
| `google_leads` | shared key in the body | Google lead forms |

Protection, in order: the integration must be connected; the signature must verify (otherwise `401`, recorded as rejected); an event older than 7 days or more than 10 minutes in the future is refused and recorded; the exact same signed body again is ignored (`{ ok: true, duplicate: true }`); each message, status and Resend delivery id is claimed once. A call that fails while being processed is marked `failed` (visible) and accepted again when the provider retries. Every outcome is on the **Webhook events** tab. Only a hash of the body is stored.

What an email report does: `delivered` moves the message forward; `bounced` and `failed` end it visibly and notify the person who sent it; `complained` withdraws email consent and notifies them.

## 8. Environment and secrets

Secrets belong in the backend environment (or a secrets manager that fills it). When set, these win over anything saved on the screen and show as "managed by the server environment".

| Variable | Purpose |
|---|---|
| `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_APP_SECRET` | WhatsApp credentials |
| `EMAIL_API_KEY`, `EMAIL_WEBHOOK_SECRET` | Resend API key and webhook signing secret |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_SECURE`, `MAIL_FROM` | the server's own SMTP (also used for password-reset email) |
| `COMM_DAILY_LIMIT`, `COMM_MAX_ATTEMPTS` | default daily limit per channel, tries per message |
| `INTEGRATION_SECRET` | encrypts credentials saved on the screen (AES-256-GCM). Changing it makes saved credentials unreadable. Production refuses the development default. |

Environment credentials apply to every company on the server. Credentials saved on the screen are per company, encrypted in the database, and never returned by the API.

## 9. In-app notifications

Real-time over Socket.IO to the person's own room. Unread, mark one, mark all read.

| Group (what a person can switch off) | Types |
|---|---|
| Lead assigned or reassigned | `lead_assigned` |
| Follow-up due | `followup_assigned`, `followup_reminder` |
| Follow-up overdue | `followup_overdue`, `followup_escalated` |
| Site visit updates | `visit_assigned`, `visit_reminder`, `visit_changed` |
| Booking updates | `booking_event` |
| Payment overdue | `payment_overdue` |
| Incoming WhatsApp messages | `message_received` |
| Messages that bounced or failed | `message_failed` |
| Access and system notices | `access_changed`, `system` (always on) |

Preferences are per person (`GET`/`PUT /notifications/preferences`, a card on Profile settings). A switched-off group creates no notification for that person. Notifications expire after 90 days.

## 10. Admin screens (Settings, Integrations)

Tabs: **Providers** (cards), **Delivery log** (failures and retries first, with the provider's reason and error code), **Webhook events** (processed, failed, rejected), **Usage** (today against the limit, retries waiting, last 7 days by outcome). Long tables scroll inside their own box with the header row staying in view (`DataTable` `maxHeight`).

## 10b. Inbox (Part 14, phase A)

Three panels at `/communications/inbox`: **conversations** (search by name, code or phone; channel, status, assigned-agent and unread filters, all applied on the server so they cover every conversation), the **thread** with the composer, and the **lead profile** (owner, stage, priority, next follow-up, source and campaign, consent, recent activity). New replies and delivery changes arrive over Socket.IO (`communication:changed`, which carries only the lead id; the screen re-reads through the permission-checked API).

- **Conversation status**: open / pending / resolved, stored per lead (`Conversation` model; no row means open). A customer's new WhatsApp message always sets it back to open. `PATCH /communications/leads/:leadId/status` needs `communication:send`.
- **Assign / reassign**: uses the lead's owner (the conversation owner is the lead owner), with the same availability and workload checks as Leads. Needs `lead:assign`.
- **Internal notes**: shown in the thread in a separate dashed style, marked "not sent to the customer". A note is a lead note (`POST /leads/:id/notes`, `lead:update`), so it can never reach the messaging code. "Only me" notes are visible to their author alone.
- **Template placeholders** now include `project`, `property`, `siteVisitDate`, `bookingId` and `paymentDueDate`. They are read from the lead's next scheduled site visit, active booking and next unpaid instalment. If the lead has none, the send is refused with `MISSING_CONTEXT` and the reason, and nothing is recorded or sent. The template editor shows a preview with example values.
- Inbound messages from a number with no lead still create a lead through the WhatsApp source (as before). Linking a conversation to a different lead, attachments and inbound email are **not built yet**.

## 10c. Campaigns, email editor and attachments (Part 14, phases B and C)

**Campaigns** (`/communications/campaigns`, permissions `campaign:view` / `campaign:manage`; roles that already managed templates received both). A campaign is one bulk WhatsApp or email message to a group of leads. Steps: basics, audience, message, review and send.

- **Audience**: filters over leads (stage, priority, source, agent, city, created dates), limited to leads the user may see. There is no tag field. A live count shows how many match, how many are left out (no address on the channel, opted out) and how many will really be messaged. The cap is `COMM_CAMPAIGN_MAX_RECIPIENTS` (default 10,000).
- **Message**: WhatsApp sends an approved template (WhatsApp lets a business start a chat only with one; a live campaign is refused until Meta has approved it). Email has a subject and a plain or designed body, can start from a template, and can be saved as a template.
- **Test send** sends one real copy to an address you type, with example values, recorded against no lead. In simulated mode nothing is sent and the answer says so.
- **Start or schedule**: the audience is frozen at that moment (one `CampaignRecipient` per lead, skipped ones with their reason). A campaign is paused, resumed or cancelled from its page; only a draft can be edited. Cancelling skips everything not yet sent; messages already with the provider cannot be recalled.

**Sending in batches** (`campaign-runner.service.js`, run by the same scheduler as retries). Each pass sends at most `COMM_CAMPAIGN_RATE_PER_MINUTE` messages (default 100) per company and channel, shared by every running campaign, never past the channel's daily limit, `COMM_CAMPAIGN_CONCURRENCY` (default 5) at a time. A campaign pauses itself, with the reason shown, when the channel is disconnected, the template is no longer usable, or the provider refuses 5 messages in a row. Failed sends use the normal retry rules (section 3); duplicate protection is described there too.

**Duplicate sends are prevented four ways**: a recipient is claimed (`pending` to `processing`) before anything is sent; the unique (campaign, lead) index on recipients; a unique (campaign, lead) index on messages, so the database itself refuses a second message; and recipients stuck in `processing` after a crash are recovered without resending (a lead that already has a message is only linked to it).

**Opt-out**: every campaign email carries an unsubscribe link (signed token, never expires), a `List-Unsubscribe` header and the one-click `List-Unsubscribe-Post` header. `GET /api/v1/public/unsubscribe/:token` only shows a confirmation page (mail scanners open links); `POST` does the opt-out and sets the lead's email consent to withdrawn. Consent is checked again at send time, so someone who opts out after the audience was frozen is skipped. Set `API_PUBLIC_URL` to the address the API is reached on.

**Reports** (`GET /campaigns/:id/report`, `/outcomes`): delivery counts come from the messages themselves, which the provider's webhooks update, so they match what the provider said. Failures list the provider's reasons, and the failure report names every failed, bounced or skipped lead. "What the messaged leads did next" counts, from the moment the campaign started, replies, current pipeline stage, site visits, bookings and the money received on those bookings (payments minus refunds). Visit and booking figures need `sitevisit:view` / `booking:view`, revenue also `payment:view`. Attribution is followed from the campaign's recipients; each lead's own `campaignId` / UTM source (how the lead first arrived) is unchanged and still feeds the existing campaign report.

**Email editor**: three tabs, Design (blocks: heading, text, image, button, divider, spacer; drag by the handle or use the arrow buttons; settings per block; page background), HTML (write it by hand) and Preview (desktop and phone width, example values, in a sandboxed frame without scripts). Variables can be inserted at the caret. The server removes scripts, iframes, forms, event handlers, `javascript:` links and unsafe styles (`sanitize-html`), and fills placeholders with escaped values. Used in campaigns and in email templates (`bodyHtml`, plain-text twin kept in `body`). No third-party drag-and-drop library is used, so the admin bundle did not grow.

**Attachments**: an email can carry up to 5 files, 10 MB in total, chosen from the lead's own files (or uploaded there first), so the permission and type checks are the ones Leads already has. WhatsApp attachments are **not built** (they need Meta media uploads).

**Moving a conversation**: `POST /communications/leads/:leadId/relink` moves every message to another lead (needs `communication:send` and `lead:update`), for the case where an unknown WhatsApp number became a new lead but is really an existing one. A campaign message is not moved onto a lead that already has one for the same campaign. The emptied lead is kept for the agent to merge or archive.

## 10d. Customer replies, files, provider limits, notifications and campaign revenue

**Inbound email (Resend).** Turn on Resend's inbound for your domain and point it at the same webhook URL shown on the Email card (the signing secret is the one already used for bounces). A customer's email arrives as the event `email.received`; the full body and attachment list are read from Resend with the saved API key. The sender is matched to a lead by email address (case does not matter). The reply is recorded as a received message with its subject, the quoted earlier message is cut off, the conversation reopens and the owner is notified. Out-of-office and other machine replies (`Auto-Submitted`, `X-Autoreply`, "Automatic reply" subjects) are kept but marked read, never reopen a conversation and notify nobody. A reply of "unsubscribe", "stop" or "remove me" withdraws email consent. An email from someone who is not a lead cannot become a lead (an email has no phone number), so it waits in the **unmatched list** at the top of the Inbox (people who can assign leads): link it to a lead (the sender's address is then saved on the lead if it had none) or dismiss it. Written against Resend's documented inbound format and tested with stand-ins; try it once with a real test email after enabling inbound.

**Files on messages.** Received WhatsApp photos, documents and audio, and received email attachments (up to 5, 10 MB each), are downloaded and kept; a file that cannot be fetched is listed by name as "not kept" and the message itself is always kept. Every file downloads through `GET /communications/:id/attachments/:index` with the lead's visibility rules; received files are always served as downloads with `nosniff`, and types that are not plainly safe (HTML, SVG...) are served as plain data. Sending: an email carries up to 5 files; a WhatsApp message carries one file (JPG or PNG up to 5 MB, or PDF, Word, Excel, text, CSV) with the message as its caption, in free text only (a template message cannot carry a file, and the 24-hour window applies as for any free text). The file is uploaded to WhatsApp first; if that upload fails nothing has been sent, so it is retried like any other retryable failure.

**Provider limits.** Each channel has its own *Campaign speed* (messages per minute, blank = server default) under Integrations, next to the daily limit. The campaign review step shows the speed, the estimated time, the daily room left, and how many days a large audience will take. When a provider keeps answering "slow down" (HTTP 429) or cannot be reached, the campaign holds for 5 minutes and then continues by itself; the refused messages wait for the normal retry, never marked sent. For live Resend email the sending domain is looked up in your Resend account: a domain that is not added or not verified blocks starting the campaign with the reason (a key that may only send cannot read domains, so then it is only noted). `GET /campaigns/capacity?channel=` returns all of this. These checks cannot raise Resend's or WhatsApp's own limits.

**Notifications.** The person who started a campaign (and who created it) gets a bell notification when it pauses by itself (provider refusing messages, channel disconnected, template no longer usable) and when it finishes. It is its own preference, "Campaign paused or finished". A new email from a customer, and one from an unknown sender, notify like a WhatsApp message does.

**Reports page.** "Campaign results" lists the campaigns that started in the chosen period with messaged, delivered, failed, replied, bookings and revenue (money received on those bookings minus refunds), with a total row (`GET /reports/campaigns`, needs `report:view` and `campaign:view`; figures the viewer may not see show a dash).

## 11. API additions (all need a login)

| Route | Permission |
|---|---|
| `GET /integrations`, `PUT /integrations/:provider`, `POST /integrations/:provider/test`, `/send-test`, `/disconnect` | `integration:manage` |
| `GET /integrations/usage`, `/logs/delivery`, `/logs/webhooks` | `integration:manage` |
| `POST /communications/leads/:leadId/send`, `POST /communications/:id/resend` | `communication:send` |
| `GET /communications`, `/inbox` (filters: q, channel, unread, assignee, status); `POST /communications/leads/:leadId/read` | `communication:view` |
| `PATCH /communications/leads/:leadId/status` | `communication:send` |
| `POST /communications/leads/:leadId/relink` | `communication:send` and `lead:update` |
| `GET /campaigns`, `/campaigns/:id`, `/campaigns/:id/report`, `/campaigns/:id/outcomes` | `campaign:view` |
| `POST /campaigns`, `/campaigns/audience-preview`, `/:id/test-send`, `/:id/start`, `/:id/schedule`, `/:id/unschedule`, `/:id/pause`, `/:id/resume`, `/:id/cancel`; `PATCH`/`DELETE /campaigns/:id` | `campaign:manage` |
| `GET`/`POST /public/unsubscribe/:token` | none (signed token) |
| `GET /communications/:id/attachments/:index` | `communication:view` (and the lead must be visible) |
| `GET /communications/unmatched` | `communication:view` and `lead:assign` |
| `POST /communications/unmatched/:id/link`, `/dismiss` | `communication:send` and `lead:assign` |
| `GET /campaigns/capacity?channel=` | `campaign:manage` |
| `GET /reports/campaigns` | `report:view` and `campaign:view` |
| `POST /communications/templates/:id/check-status` (and template CRUD) | `template:manage` |
| `GET`/`PUT /notifications/preferences` | `notification:view` |
| `POST /webhooks/:provider/:key` | none (signature) |

The Postman collection covers every route (`postman/`, `npm run coverage`, `npm run verify`).

## 12. Not built, and known limits

- Inbound email works only through **Resend inbound** (section 10d). There is no IMAP or general mailbox sync, and SMTP-only setups receive nothing.
- Email delivery state through SMTP (SMTP does not report).
- WhatsApp duplicate risk described in section 3.
- WhatsApp sends text, approved templates and one file per message (section 10d); voice notes, locations, stickers and interactive messages are not sent. Received audio, video and stickers are kept as files only when WhatsApp lets them be downloaded.
- Received email attachments over 10 MB, or that Resend cannot hand over, are listed by name and not kept.
- Campaign "retry all failed" in one click: failed messages are retried automatically by the rules in section 3; a person can still use "Send again" on a single message.
- A 10,000-email campaign also depends on the email provider: Resend's own rate limit and a verified sending domain. The runner only spreads the load; it cannot raise the provider's limits.
- The campaign runner lives in the API process (like the retry job). With several API servers each pass claims recipients atomically so nothing is sent twice, but a dedicated queue worker would be the next step for much larger volumes.
