// Lists open follow-ups that duplicate each other, for a person to review. READ-ONLY: it changes no task and, because
// automatic index building is switched off here, no index either.
//
//   npm run report:duplicate-follow-ups                        print the report
//   npm run report:duplicate-follow-ups -- --out report.json   also write it to a file
import { writeFileSync } from 'node:fs';
import mongoose from 'mongoose';
import { connectDb, disconnectDb } from '../db/index.js';

// Both must be set before the model is loaded.
mongoose.set('autoIndex', false);
mongoose.set('autoCreate', false);
const { findDuplicateGroups } = await import('../modules/follow-ups/follow-up.dedupe.js');

const outAt = process.argv.indexOf('--out');
const out = outAt > -1 ? process.argv[outAt + 1] : null;

try {
  await connectDb();
  const groups = await findDuplicateGroups();
  const report = groups.map((tasks) => ({
    companyId: String(tasks[0].companyId),
    leadId: tasks[0].leadId ? String(tasks[0].leadId) : null,
    tasks: tasks.map((t) => ({
      id: String(t._id),
      type: t.type,
      title: t.title,
      ownerId: String(t.ownerId),
      dueAt: t.dueAt,
      createdAt: t.createdAt,
      automation: Boolean(t.automationKey),
    })),
  }));
  console.log(JSON.stringify(report, null, 2));
  console.log(`${report.length} group(s) of duplicate open follow-ups. Nothing was changed.`);
  if (out) writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
} finally {
  await disconnectDb();
}
