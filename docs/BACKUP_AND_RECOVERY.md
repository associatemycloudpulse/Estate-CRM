# Estate CRM: backup and recovery

What to back up, how often, how long to keep it, how to restore it, and how to prove that the restore works. Written for whoever operates the deployment. Commands use MongoDB's own tools (`mongodump`, `mongorestore`) and the storage provider's own tools; nothing in the application has to be stopped or changed to take a backup.

Contents: 1 What holds data · 2 Backup schedule · 3 Retention · 4 Taking a backup · 5 Restore process · 6 Recovery testing · 7 Data export procedure · 8 Protecting the backups · 9 What the application deletes by itself · 10 Responsibilities

---

## 1. What holds data

| Data | Where | Back up? |
|---|---|---|
| Everything the CRM records (leads, bookings, payments, settings, audit trail, consent history, automation history) | MongoDB database (`MONGODB_URI`) | **Yes, always** |
| Uploaded files (lead documents, photos, brochures, ID proofs, agreements, payment proofs, company logo, avatars) | The upload folder (`STORAGE_PROVIDER=local`, `UPLOAD_DIR`) **or** the S3-compatible bucket (`STORAGE_PROVIDER=s3`) | **Yes, always**. The database only holds each file's name, size and storage key |
| Secrets (JWT secrets, `INTEGRATION_SECRET`, provider keys, S3 keys) | The environment / secrets manager | Yes, in the secrets manager's own backup. **Losing `INTEGRATION_SECRET` makes saved WhatsApp and email credentials unreadable** (they would have to be entered again) |
| Code | Source control | Already versioned |

The database and the files are two halves of one state. A database backup without its files restores records that point at missing documents; a file backup without the database restores documents nobody can reach. **Always restore both from the same time**, which is why the schedule below takes them together.

## 2. Backup schedule

| What | How often | Notes |
|---|---|---|
| MongoDB full backup | **Daily**, off-peak (for example 02:00 company time) | Use a replica-set snapshot or `mongodump --oplog` so the backup is consistent while the CRM is in use |
| MongoDB point-in-time (oplog / continuous backup) | **Continuous**, if the host offers it (Atlas, Ops Manager) | Lets a restore stop minutes before a mistake instead of at last night |
| Files, S3-compatible bucket | **Versioning on** + a daily copy to a second bucket in another region | Versioning also protects against an accidental overwrite or delete |
| Files, local disk | **Daily** snapshot of `UPLOAD_DIR` taken at the same moment as the database backup | Local disk is for development and single-server setups only; production should use a bucket |
| Secrets | After every change | Stored in the secrets manager with its own history |
| Restore test | **Monthly** (section 6) | A backup that has never been restored is a hope, not a backup |

## 3. Retention

Keep backups long enough to cover the slowest-noticed mistake, but no longer than the company's data policy allows.

| Copies | Keep |
|---|---|
| Daily | 14 days |
| Weekly (Sunday's) | 8 weeks |
| Monthly (first of the month) | 12 months |
| Yearly | As the company's legal and tax rules require (payments and agreements are often 7 years or more) |

Two things interact with these periods and must be considered together:

- **Erased data comes back from old backups.** The application erases audit entries past the retention period the Super Admin set, files removed longer ago than the file-retention period, and archived leads past their purge period. A backup taken before that still contains them. When a customer's data **must** be erased (a privacy request), also remove it from the backups or let the backups holding it expire, and record that in the audit trail.
- **The Super Admin's audit retention** (Super Admin > Company controls > Files and audit trail) is the retention of the *live* audit trail. Keep backups at least as long as the longest period the company has to prove its actions.

## 4. Taking a backup

### 4.1 MongoDB

```bash
# Consistent full backup of a replica set, compressed, to a dated folder
mongodump --uri="$MONGODB_URI" --oplog --gzip --out="/backups/mongo/$(date +%F)"
```

- Use a database user with the **backup** role only, not the application's user.
- Verify the dump finished: the folder must contain one `.bson.gz` and one `.metadata.json.gz` per collection, plus `oplog.bson`.
- Record the date, size and the application version (git commit) next to the backup.

### 4.2 Files

```bash
# S3-compatible bucket: copy to the backup bucket (use your provider's replication instead where it exists)
aws s3 sync "s3://$S3_BUCKET" "s3://$S3_BACKUP_BUCKET/$(date +%F)" --endpoint-url "$S3_ENDPOINT"

# Local disk
tar -czf "/backups/files/$(date +%F).tar.gz" -C "$UPLOAD_DIR" .
```

The storage key of every file is `<companyId>/<random id>`, so a bucket backup also keeps each company's files separate.

### 4.3 Configuration

Export the environment (without committing it) and store it in the secrets manager. The variables that matter for recovery are listed in `backend/.env.sample`.

## 5. Restore process

Use this for a lost database, a bad deployment, or a destructive mistake. Work on a **copy first** (section 5.4) unless the system is down anyway.

### 5.1 Decide what to restore

| Situation | Restore |
|---|---|
| The database server is lost | Whole database from the latest backup, plus the files from the same day |
| A person deleted or changed a lot of data by mistake | A **copy** of the backup into a temporary database, then copy only the affected records back (section 5.4) |
| A file is missing or overwritten | That file from the bucket's previous version or the file backup. Its key is on the record (`storageKey` in `media` or `attachments`) |
| A bad deployment | Roll the code back first. Restore data only if the deployment changed it |

### 5.2 Restore the database

1. Put the CRM in maintenance (stop the API process) so nobody writes while you restore.
2. Restore:
   ```bash
   mongorestore --uri="$RESTORE_URI" --gzip --oplogReplay --drop "/backups/mongo/2026-11-20"
   ```
   `--drop` replaces each collection with the backup's version. Use a fresh, empty database if you want to keep the broken one for inspection.
3. Start the API once on the restored database. It re-creates any missing indexes on start-up. Wait for the index build to finish (the `health/db` check answers).
4. The first start also runs the scheduled jobs. Because the restored data is older than "now", the follow-up, booking-expiry, payment-overdue and automation jobs will catch up on what became due since the backup. **Check the automation rules before the first start** (section 5.5).

### 5.3 Restore the files

- S3: copy the backup bucket's folder back into the live bucket (`aws s3 sync` in the other direction), or restore the object versions.
- Local: extract the archive into an empty `UPLOAD_DIR`.
- The files must come from the same day as the database.

### 5.4 Restoring only part of the data (recommended for mistakes)

1. Restore the backup into a **temporary** database (`mongorestore --nsFrom` / `--nsTo` or a separate URI).
2. Find the affected documents there (a lead, a booking, a property).
3. Copy only those documents into the live database with `mongosh`. Keep their `_id`.
4. Add a note in the audit trail (an Admin can add one in the record's timeline) saying what was restored and why.

Never copy the audit trail, consent history or booking/payment ledgers backwards in bulk: they are append-only evidence and the live copy already contains everything after the backup.

### 5.5 After any restore

- [ ] Sign in as the Super Admin and as an Admin.
- [ ] Open a lead with files, a booking with a payment, the audit trail and Settings > Files & storage: files open, totals match, the newest audit entry is as recent as expected.
- [ ] Check **Automation**: any rule that sends messages should be switched off until you confirm it will not message customers about events that already happened. Switch rules back on one at a time.
- [ ] Check **Integrations**: WhatsApp and email show *Connected*. If `INTEGRATION_SECRET` changed, re-enter the credentials.
- [ ] Tell the team what time the system went back to and which entries after that time must be entered again.
- [ ] Write down what happened, the time to recover and what to improve.

## 6. Recovery testing

Run this **monthly** and after any change to the backup setup. Use a throwaway environment, never production.

1. Pick the latest daily backup of the database and of the files.
2. Restore both into a clean environment (a second database name and a second bucket or folder) following section 5.2 and 5.3.
3. Start the API against it with `STORAGE_PROVIDER` and the bucket pointing at the restored files, and with `RATE_LIMIT_DISABLED=false`.
4. Run the checklist in 5.5, plus:
   - open five random documents (lead file, ID proof, agreement, payment proof, logo);
   - compare record counts with production (`db.leads.countDocuments()`, bookings, payments) and accept a difference only for work done since the backup;
   - confirm the audit trail's newest entry is from just before the backup.
5. Record in a log: date, backup used, time it took, anything that failed, who ran it.
6. A failed test is an incident: fix the backup first, then test again the same day.

Target figures to decide and write down: **how much data may be lost** (the gap between backups) and **how long the CRM may be down**. The schedule above gives at most one day of loss without point-in-time backup and minutes with it.

## 7. Data export procedure

A company can take its data out in a readable form at any time, without a database tool.

| Need | How |
|---|---|
| Leads | Leads > Export (needs `lead:export`). The export is recorded in the audit trail |
| Reports | Reports > any report > Export as CSV, XLSX or PDF (needs `report:view`) |
| The audit trail | Audit logs > Export CSV (needs `audit:export`, which is itself recorded) |
| Files | Each file from the record it belongs to. Settings > Files & storage lists every file with its owner |
| Everything (migration, leaving the product) | A full `mongodump` plus a copy of the files, as in section 4. Collections are documented in `DATA_ARCHITECTURE.md` |

Before handing data to anyone outside the company: confirm who asked and why, use the smallest export that answers the question, send it through a secure channel (never plain email for ID proofs or agreements), and note the request. Exports of contact details are masked for roles that are restricted from seeing them.

## 8. Protecting the backups

- Encrypt backups at rest and in transit. Restrict who can read them: they contain every customer's contact details and ID documents.
- Keep one copy **outside** the account and region that runs the CRM, and use credentials the production system cannot use to delete it (write-only or object-lock), so one compromise cannot destroy both the data and its backups.
- **Audit protection at database level.** The application refuses to edit or delete audit entries, and the same holds for consent history. That protection is in the application. For protection against someone with direct database access, run the application with a database user that **can insert and read but not update or delete** in the `auditlogs` and `consentrecords` collections (a custom role). The only code that removes audit entries is the retention job the Super Admin enables, and it needs delete rights on `auditlogs` only: grant that to a separate user used by the job, or accept the exception for this one collection.
- Never log or store backup credentials in the repository.

## 9. What the application deletes by itself

| What | When | Controlled by |
|---|---|---|
| Audit entries | Older than the audit retention period | Super Admin (empty = kept forever; minimum 90 days). Each purge leaves an `audit.retention_purge` entry |
| Removed files | After the file-retention period (default 30 days) | Super Admin. Each purge leaves a `file.retention_purge` entry. Until then the file is only hidden |
| Archived leads | Only on request, after the company's purge period, never with a booking | Settings > retention. Each purge is audited |
| Notifications, reminder and automation run history | Rolling 90 to 180 days | Fixed in the application |

Everything else stays until a person removes it.

## 10. Responsibilities

| Task | Who |
|---|---|
| Configure and monitor the backup jobs, run the monthly restore test, keep the log | Whoever operates the deployment |
| Decide retention periods, file limits and the storage quota | Super Admin (in the application) and the company's management (policy) |
| Approve a restore that rolls back business data | Company management, informed by the Super Admin |
| Handle privacy and erasure requests, including backups | Company management / data protection contact |
