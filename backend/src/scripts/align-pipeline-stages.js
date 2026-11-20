// Brings the pipeline stages of existing companies up to the Part 10 baseline. Safe to run repeatedly; it only fills in
// what is missing and never touches a name an administrator chose:
//   - open stages that have no "stalled after" setting get the default (7 days)
//   - the two stages still carrying their old default names ("Scheduled", "Visited") get the full baseline names
// Run: npm run pipeline:align
import { DEFAULT_STALLED_DAYS } from '../constants/lead.js';
import { connectDb } from '../db/index.js';
import { CompanySettings } from '../modules/settings/company-settings.model.js';

const RENAMES = [
  { key: 'site_visit_scheduled', from: 'Scheduled', to: 'Site Visit Scheduled' },
  { key: 'site_visit_completed', from: 'Visited', to: 'Site Visit Completed' },
];

async function run() {
  await connectDb();
  // Raw collection access: through the model a missing value already reads as the schema default (null).
  const collection = CompanySettings.collection;

  const stalled = await collection.updateMany(
    { pipelineStages: { $elemMatch: { category: 'open', stalledAfterDays: { $exists: false } } } },
    { $set: { 'pipelineStages.$[s].stalledAfterDays': DEFAULT_STALLED_DAYS } },
    { arrayFilters: [{ 's.category': 'open', 's.stalledAfterDays': { $exists: false } }] },
  );
  console.info(`Stalled limit (${DEFAULT_STALLED_DAYS} days) added in ${stalled.modifiedCount} company settings.`);

  const next = await collection.updateMany(
    { pipelineStages: { $elemMatch: { allowedNext: { $exists: false } } } },
    { $set: { 'pipelineStages.$[s].allowedNext': [] } },
    { arrayFilters: [{ 's.allowedNext': { $exists: false } }] },
  );
  console.info(`Empty transition rules added in ${next.modifiedCount} company settings.`);

  for (const { key, from, to } of RENAMES) {
    const result = await collection.updateMany(
      { pipelineStages: { $elemMatch: { key, name: from } } },
      { $set: { 'pipelineStages.$[s].name': to } },
      { arrayFilters: [{ 's.key': key, 's.name': from }] },
    );
    console.info(`Renamed "${from}" to "${to}" in ${result.modifiedCount} company settings.`);
  }
  process.exit(0);
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
