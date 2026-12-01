/**
 * UI-only team rules, mirroring backend modules/teams/team-access.js. The API enforces every one of them.
 * Leadership is not a role: `ledTeams` in the session lists the teams that name this person as their leader.
 */
import { useAssignmentOptions, useUserOptions } from '@/features/leads/hooks/useLeads';
import { can } from '@/lib/permissions/can';
import { useAuthStore } from '@/store/auth.store';

/** Admin and Super Admin: the only roles that manage every team, move people between teams and create accounts. */
export const isTeamAdmin = (roleKey) => roleKey === 'super_admin' || roleKey === 'company_admin';

export function useIsTeamAdmin() {
  return useAuthStore((s) => isTeamAdmin(s.user?.roleKey));
}

/**
 * Who may assign which lead, and whom the picker offers. A leader without `lead:assign` may still assign their own
 * team's leads, and is offered only the people the API will accept from them.
 */
export function useLeadAssigner() {
  const permissions = useAuthStore((s) => s.permissions);
  const admin = useIsTeamAdmin();
  const access = useAuthStore((s) => s.access);
  const ledTeams = useAuthStore((s) => s.ledTeams);

  const blocked = access?.readOnly || access?.deniedPermissions?.includes('lead:assign');
  const leaderIds = blocked ? [] : ledTeams.map((t) => t.id);
  const hasAssign = can(permissions, 'lead:assign');
  const limited = !admin && leaderIds.length > 0;

  const everyone = useUserOptions(hasAssign && !limited);
  const team = useAssignmentOptions(limited);
  const owners = limited
    ? (team.data?.data.agents ?? []).map((a) => ({ id: a.id, name: a.name, roleName: a.designation, teamId: a.teamId }))
    : (everyone.data?.data ?? []);

  const mayAssign = (lead) => {
    const inLedTeam = leaderIds.includes(lead.teamId);
    if (!hasAssign) return inLedTeam;
    return !lead.ownerId || inLedTeam || can(permissions, 'lead:reassign');
  };

  return { owners, mayAssign };
}
