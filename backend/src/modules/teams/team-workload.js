// A person's unfinished work belongs to the team they are in, so that team's leader can manage it. Finished work (won,
// lost, archived leads; completed tasks; bookings) stays with the team that did it.
import { FollowUp } from '../follow-ups/follow-up.model.js';
import { Lead } from '../leads/lead.model.js';

/** Moves open leads and pending follow-ups of these people to `teamId`. Safe to run again. */
export async function moveOpenWork(companyId, userIds, teamId) {
  const owned = { companyId, ownerId: { $in: userIds }, teamId: { $ne: teamId } };
  const move = { $set: { teamId } };
  const [leads, followUps] = await Promise.all([
    Lead.updateMany({ ...owned, stageCategory: 'open', archivedAt: null, mergedAt: null }, move),
    FollowUp.updateMany({ ...owned, status: 'pending' }, move),
  ]);
  return { leadsMoved: leads.modifiedCount, followUpsMoved: followUps.modifiedCount };
}
