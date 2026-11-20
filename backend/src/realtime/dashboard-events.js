// Live dashboard refresh signals. When something that moves a dashboard number happens (a lead is created or assigned, a
// follow-up is completed or becomes overdue, a booking is confirmed ...) the server tells the screens that may show it to
// refetch. Signals carry only a reason and a lead id, never customer data, and go only to people whose role and data
// scope cover the record, so the signal itself reveals nothing. The numbers still come from the permission-scoped API.
import { hasPermission } from '../helpers/permissions.helper.js';
import { Lead } from '../modules/leads/lead.model.js';
import { User } from '../modules/users/user.model.js';
import { getIo } from './index.js';

export const DASHBOARD_EVENT = 'dashboard:changed';

/** Reasons the five required situations use; others (stage change, archive ...) are listed in LEAD_ACTIVITY_REASONS. */
export const DASHBOARD_REASONS = [
  'lead_created',
  'lead_assigned',
  'followup_completed',
  'followup_overdue',
  'booking_confirmed',
  'lead_stage_changed',
  'lead_updated',
  'followup_changed',
  'site_visit_changed',
  'booking_changed',
];

/** Timeline entry type -> reason, for changes that are announced from the lead timeline. */
export const LEAD_ACTIVITY_REASONS = {
  created: 'lead_created',
  assigned: 'lead_assigned',
  stage_changed: 'lead_stage_changed',
  priority_changed: 'lead_updated',
  archived: 'lead_updated',
  restored: 'lead_updated',
  merged: 'lead_updated',
  follow_up: 'followup_changed',
  site_visit: 'site_visit_changed',
  booking: 'booking_changed',
};

const idString = (value) => (value == null ? null : String(value._id ?? value));

/**
 * May a connected person be told about this change? Mirrors the data scope used for the numbers themselves:
 * company scope sees everything, team scope sees their own and their team's records, own scope sees their own. A change with
 * no owner is an unassigned lead, which only people who can assign leads (and see the whole company) ever count.
 *
 * @param socketData `{ userId, teamId, permissions, dataScope }` stored when the socket connected
 * @param change `{ ownerIds: string[], teamIds: string[] }`
 */
export function canSeeDashboardChange(socketData, change) {
  if (!socketData || !hasPermission(socketData.permissions ?? [], 'dashboard:view')) return false;
  const owners = (change.ownerIds ?? []).filter(Boolean).map(String);
  const teams = (change.teamIds ?? []).filter(Boolean).map(String);
  const scope = socketData.dataScope ?? 'own';

  if (owners.length === 0) return scope === 'company' && hasPermission(socketData.permissions, 'lead:assign');
  if (scope === 'company') return true;
  if (owners.includes(String(socketData.userId))) return true;
  if ((scope === 'team' || scope === 'branch') && socketData.teamId && teams.includes(String(socketData.teamId))) return true;
  return false;
}

/** Sends the refresh signal to every connected person of the company who may see the change. Never throws. */
export async function emitDashboardChange(companyId, reason, change = {}) {
  const io = getIo();
  if (!io) return;
  try {
    const sockets = await io.in(`company:${companyId}`).fetchSockets();
    const payload = { reason, leadId: change.leadId ? String(change.leadId) : null, at: new Date().toISOString() };
    for (const socket of sockets) {
      if (canSeeDashboardChange(socket.data, change)) socket.emit(DASHBOARD_EVENT, payload);
    }
  } catch {
    // A missed signal is harmless: the dashboard also refreshes itself every two minutes.
  }
}

/**
 * Announces a change to a lead: looks up who owns it (and who owned it before, for assignments) so only they, their team
 * leads and company-wide viewers are told.
 */
export async function announceLeadChange(companyId, leadId, reason, data = {}) {
  if (!getIo()) return; // nothing is connected (tests, scripts): skip the lookup too
  try {
    const lead = await Lead.findOne({ _id: leadId, companyId }).select('ownerId teamId').lean();
    // After a reassignment the previous owner's team (not the lead's new team) also needs to refresh.
    const previous = data.from ? await User.findOne({ _id: data.from, companyId }).select('teamId').lean() : null;
    await emitDashboardChange(companyId, reason, {
      leadId,
      ownerIds: [idString(lead?.ownerId), idString(data.from), idString(data.to)],
      teamIds: [idString(lead?.teamId), idString(previous?.teamId)],
    });
  } catch {
    // see emitDashboardChange
  }
}
