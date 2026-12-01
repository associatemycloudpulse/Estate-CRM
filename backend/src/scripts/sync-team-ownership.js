// Puts members' open leads and pending follow-ups under their team, so team managers can see and manage them.
// It only reports unless --apply is given. Nothing else is changed (see modules/teams/team-migration.js).
//
//   npm run teams:sync-ownership                                   report only
//   npm run teams:sync-ownership -- --apply                        write, after saving a backup file
//   npm run teams:sync-ownership -- --rollback <backup.json>       put the previous teams back
//   npm run teams:sync-ownership -- --indexes                      also create the team indexes
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import mongoose from 'mongoose';
import { connectDb, disconnectDb } from '../db/index.js';

// Both must be set before the models are loaded: a report must not change the database.
mongoose.set('autoIndex', false);
mongoose.set('autoCreate', false);
const { applyChanges, findMisplacedWork, findNeedsReview } = await import('../modules/teams/team-migration.js');
const { Team } = await import('../modules/teams/team.model.js');
const { TeamRequest } = await import('../modules/teams/team-request.model.js');

const args = process.argv.slice(2);
const rollbackFile = args.includes('--rollback') ? args[args.indexOf('--rollback') + 1] : null;

try {
  await connectDb();
  if (rollbackFile) {
    const changes = JSON.parse(readFileSync(rollbackFile, 'utf8'));
    console.info(`Rolled back ${await applyChanges(changes, { reverse: true })} of ${changes.length} record(s).`);
  } else {
    const [changes, review] = await Promise.all([findMisplacedWork(), findNeedsReview()]);
    const count = (source) => changes.filter((c) => c.source === source).length;
    console.info(`Open leads to move: ${count('leads')}. Pending follow-ups to move: ${count('followUps')}.`);
    console.info(`Active teams without an active manager: ${review.teamsWithoutActiveManager.map((t) => t.name).join(', ') || 'none'}.`);
    console.info(`Users pointing at a team that no longer exists: ${review.membersOfMissingTeams}.`);

    if (args.includes('--apply') && changes.length) {
      mkdirSync('migration-backups', { recursive: true }); // ignored by git
      const backup = `migration-backups/team-sync-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
      writeFileSync(backup, JSON.stringify(changes, null, 2));
      console.info(`Backup written to ${backup}`);
      console.info(`Updated ${await applyChanges(changes)} of ${changes.length} record(s).`);
    } else if (changes.length) {
      console.info('Nothing was written. Run again with --apply to make these changes.');
    }
  }
  if (args.includes('--indexes')) {
    await TeamRequest.createCollection();
    await Promise.all([Team.createIndexes(), TeamRequest.createIndexes()]);
    console.info('Team indexes are in place.');
  }
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  await disconnectDb();
}
