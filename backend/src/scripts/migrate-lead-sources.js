// Optional, manual migration of HISTORICAL leads from the legacy sources to the standard ones:
//   Facebook  -> Meta Ads  (platform: facebook)
//   Instagram -> Meta Ads  (platform: instagram)
//   Google    -> Google Ads
//   Manual entry -> Other  (only with --include-manual; how a lead entered the CRM is `createdVia`, which is untouched)
//
// NOTHING RUNS BY ACCIDENT. The default is a DRY RUN that only reads and prints counts.
//
//   node src/scripts/migrate-lead-sources.js                          dry run, every company
//   node src/scripts/migrate-lead-sources.js --company <slug>         dry run, one company
//   node src/scripts/migrate-lead-sources.js --apply [--company <slug>] [--include-manual]
//                                                                      really change leads (writes a backup file first)
//   node src/scripts/migrate-lead-sources.js --rollback <backup.json> put every changed lead back as it was
//
// Only `sourceId` and `sourcePlatform` of matching leads change. Lead history, stage, owner, createdVia, campaign and
// reports' raw data are not touched, but reports grouped by source will show the merged names afterwards, which is why
// this must be approved before it is applied.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Company } from '../modules/companies/company.model.js';
import { Lead } from '../modules/leads/lead.model.js';
import { LeadSource } from '../modules/settings/lead-source.model.js';
import { ensureStandardSources } from '../modules/settings/company-settings.service.js';

const BATCH = 500;

/** Legacy source key -> the standard source key and the platform to record. */
export const MAPPING = {
  facebook: { to: 'meta_ads', platform: 'facebook' },
  instagram: { to: 'meta_ads', platform: 'instagram' },
  google: { to: 'google_ads' },
  manual: { to: 'other', optional: true },
};

const activeMapping = ({ includeManual }) => Object.entries(MAPPING).filter(([, rule]) => !rule.optional || includeManual);

/** Counts what would change for one company. Read-only. */
export async function planCompany(company, options = {}) {
  const sources = await LeadSource.find({ companyId: company._id }).lean();
  const byKey = new Map(sources.map((s) => [s.key, s]));
  const rows = [];
  for (const [from, rule] of activeMapping(options)) {
    const legacy = byKey.get(from);
    if (!legacy) continue;
    const leads = await Lead.countDocuments({ companyId: company._id, sourceId: legacy._id });
    const target = byKey.get(rule.to);
    rows.push({ from, to: rule.to, platform: rule.platform ?? null, leads, targetExists: Boolean(target), legacyId: String(legacy._id) });
  }
  return { company: company.slug, rows, total: rows.reduce((n, r) => n + r.leads, 0) };
}

/**
 * Moves the matching leads. Every chunk is added to `backup` and handed to `persist` BEFORE it is written, so the rollback
 * file always covers whatever has been changed, even if the run is interrupted.
 */
export async function applyCompany(company, options = {}, backup = [], persist = () => {}) {
  await ensureStandardSources(company._id); // adds missing standard sources only; changes nothing else
  const sources = await LeadSource.find({ companyId: company._id }).lean();
  const byKey = new Map(sources.map((s) => [s.key, s]));
  for (const [from, rule] of activeMapping(options)) {
    const legacy = byKey.get(from);
    const target = byKey.get(rule.to);
    if (!legacy || !target) continue;
    const leads = await Lead.find({ companyId: company._id, sourceId: legacy._id }).select('_id sourceId sourcePlatform').lean();
    for (let i = 0; i < leads.length; i += BATCH) {
      const chunk = leads.slice(i, i + BATCH);
      backup.push(...chunk.map((l) => ({ leadId: String(l._id), companyId: String(company._id), sourceId: String(l.sourceId), sourcePlatform: l.sourcePlatform ?? null })));
      persist();
      await Lead.bulkWrite(
        chunk.map((l) => ({
          updateOne: {
            filter: { _id: l._id, sourceId: legacy._id }, // skips anything that changed since it was read
            update: { $set: { sourceId: target._id, ...(rule.platform ? { sourcePlatform: rule.platform } : {}) } },
          },
        })),
        { timestamps: false }, // do not bump updatedAt: the lead itself did not change
      );
    }
  }
  return backup;
}

/** Puts every lead in a backup file back to its original source and platform. */
export async function rollback(entries) {
  let restored = 0;
  for (let i = 0; i < entries.length; i += BATCH) {
    const chunk = entries.slice(i, i + BATCH);
    const result = await Lead.bulkWrite(
      chunk.map((e) => ({
        updateOne: {
          filter: { _id: e.leadId, companyId: e.companyId },
          update: e.sourcePlatform ? { $set: { sourceId: e.sourceId, sourcePlatform: e.sourcePlatform } } : { $set: { sourceId: e.sourceId }, $unset: { sourcePlatform: 1 } },
        },
      })),
      { timestamps: false },
    );
    restored += result.modifiedCount;
  }
  return restored;
}

function printPlan(plans, applying) {
  for (const plan of plans) {
    console.info(`\nCompany ${plan.company}: ${plan.total} lead(s) ${applying ? 'will be' : 'would be'} changed`);
    for (const r of plan.rows) {
      const note = r.targetExists ? '' : ` (the "${r.to}" source does not exist yet and ${applying ? 'is being added' : 'would be added'})`;
      console.info(`  ${r.from.padEnd(10)} -> ${r.to}${r.platform ? ` [${r.platform}]` : ''}: ${r.leads}${note}`);
    }
  }
  console.info(`\nTotal: ${plans.reduce((n, p) => n + p.total, 0)} lead(s) across ${plans.length} company(ies).`);
}

async function main() {
  const args = process.argv.slice(2);
  const flag = (name) => args.includes(name);
  const value = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
  const { connectDb } = await import('../db/index.js');
  await connectDb();

  const rollbackFile = value('--rollback');
  if (rollbackFile) {
    const entries = JSON.parse(readFileSync(rollbackFile, 'utf8')).entries;
    console.info(`Rolling back ${entries.length} lead(s) from ${rollbackFile}`);
    console.info(`Restored ${await rollback(entries)} lead(s).`);
    return;
  }

  const options = { includeManual: flag('--include-manual') };
  const slug = value('--company');
  const companies = await Company.find(slug ? { slug } : {}).select('slug').lean();
  if (!companies.length) {
    console.info(slug ? `No company with slug "${slug}".` : 'No companies found.');
    return;
  }
  const plans = [];
  for (const company of companies) plans.push(await planCompany(company, options));

  if (!flag('--apply')) {
    printPlan(plans, false);
    console.info('\nDRY RUN: nothing was changed. Add --apply to migrate; a rollback file is written first.');
    return;
  }

  printPlan(plans, true);
  const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../migration-backups');
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `lead-sources-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  const entries = [];
  const persist = () => writeFileSync(file, JSON.stringify({ createdAt: new Date().toISOString(), options, entries }, null, 2));
  persist();
  for (const company of companies) await applyCompany(company, options, entries, persist);
  console.info(`\nMigrated ${entries.length} lead(s). To undo: node src/scripts/migrate-lead-sources.js --rollback ${file}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main()
    .then(() => process.exit(0))
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}
