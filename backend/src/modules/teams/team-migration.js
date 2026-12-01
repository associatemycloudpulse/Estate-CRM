// One-time alignment for data written before team boundaries existed: a member's open leads and pending follow-ups
// should carry their team. Safe to run again. It never changes owners, roles, permissions, team managers or finished
// work, and it assigns nothing for people who are in no team.
import { FollowUp } from '../follow-ups/follow-up.model.js';
import { Lead } from '../leads/lead.model.js';
import { User } from '../users/user.model.js';
import { Team } from './team.model.js';

const SOURCES = [
  { name: 'leads', model: Lead, open: { stageCategory: 'open', archivedAt: null, mergedAt: null } },
  { name: 'followUps', model: FollowUp, open: { status: 'pending' } },
];

/** What is out of step, per team member: `[{ source, id, from, to }]`. Reads only. */
export async function findMisplacedWork() {
  const teams = new Set((await Team.distinct('_id')).map(String));
  const changes = [];
  const members = User.find({ teamId: { $ne: null } }).select('companyId teamId').lean().cursor();
  for await (const member of members) {
    if (!teams.has(String(member.teamId))) continue; // a team that no longer exists is reported, never guessed at
    for (const { name, model, open } of SOURCES) {
      const rows = await model
        .find({ companyId: member.companyId, ownerId: member._id, teamId: { $ne: member.teamId }, ...open })
        .select('teamId')
        .lean();
      for (const row of rows) changes.push({ source: name, id: String(row._id), from: row.teamId ? String(row.teamId) : null, to: String(member.teamId) });
    }
  }
  return changes;
}

/** Things a person has to decide: teams without an active manager, and members of teams that no longer exist. */
export async function findNeedsReview() {
  const teams = await Team.find().select('name managerId status').lean();
  const active = new Set((await User.distinct('_id', { _id: { $in: teams.map((t) => t.managerId).filter(Boolean) }, status: 'active' })).map(String));
  return {
    teamsWithoutActiveManager: teams.filter((t) => t.status === 'active' && !active.has(String(t.managerId))).map((t) => ({ id: String(t._id), name: t.name })),
    membersOfMissingTeams: await User.countDocuments({ teamId: { $ne: null, $nin: teams.map((t) => t._id) } }),
  };
}

/** Writes `changes`. A record that changed since it was read is left alone. Returns how many were written. */
export async function applyChanges(changes, { reverse = false } = {}) {
  let written = 0;
  for (const { source, id, from, to } of changes) {
    const { model } = SOURCES.find((s) => s.name === source);
    const [expected, next] = reverse ? [to, from] : [from, to];
    const update = next ? { $set: { teamId: next } } : { $unset: { teamId: 1 } };
    const result = await model.updateOne({ _id: id, teamId: expected }, update);
    written += result.modifiedCount;
  }
  return written;
}
