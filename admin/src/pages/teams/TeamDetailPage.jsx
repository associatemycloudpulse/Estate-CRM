import { useState } from 'react';
import Card from 'react-bootstrap/Card';
import Form from 'react-bootstrap/Form';
import Table from 'react-bootstrap/Table';
import { Link, useParams } from 'react-router-dom';
import { Button, ErrorState, LoadingSkeleton, PageHeader, StatusBadge } from '@/components/ui';
import { ROUTES, agentDetailPath } from '@/constants/routePaths';
import { blockedLabel } from '@/features/agents/agentFormat';
import { WorkloadBar } from '@/features/agents/components/WorkloadBar';
import { useTeamInsights } from '@/features/agents/hooks/useAgents';
import { TeamFormModal } from '@/features/teams/components/TeamFormModal';
import { TeamMembersDrawer } from '@/features/teams/components/TeamMembersDrawer';
import { useUpdateTeam } from '@/features/teams/hooks/useTeams';
import { useUsers } from '@/features/users/hooks/useUsers';
import { useNotice } from '@/hooks/useNotice';
import { can } from '@/lib/permissions/can';
import { useAuthStore } from '@/store/auth.store';

function Stat({ label, value }) {
  return (
    <div className="crm-col-6 crm-col-lg-3">
      <dt className="crm-small crm-muted crm-normal">{label}</dt>
      <dd className="crm-flush crm-strong">{value}</dd>
    </div>
  );
}

/** One team: leader, members with workload, combined workload and performance. */
export function TeamDetailPage() {
  const { teamId } = useParams();
  const permissions = useAuthStore((s) => s.permissions);
  const canManage = can(permissions, 'team:manage');
  const [days, setDays] = useState(30);
  const [dialog, setDialog] = useState(null);
  const { show } = useNotice();

  const insights = useTeamInsights(teamId, { days });
  const managers = useUsers({ limit: 100, status: 'active', sort: 'name' }, { enabled: canManage && can(permissions, 'user:view') });
  const updateTeam = useUpdateTeam();

  if (insights.isLoading) return <LoadingSkeleton count={5} label="Loading team" />;
  if (insights.isError) {
    const notFound = insights.error?.status === 404;
    return (
      <ErrorState
        kind={insights.error?.status === 403 ? 'forbidden' : 'error'}
        title={notFound ? 'Team not found' : undefined}
        description={notFound ? 'This team does not exist or you do not have access to it.' : undefined}
        onRetry={notFound ? undefined : () => insights.refetch()}
        action={
          <Button as={Link} to={ROUTES.teams}>
            Back to teams
          </Button>
        }
      />
    );
  }

  const { team, workload: w, performance: p, members } = insights.data.data;
  const managerOptions = (managers.data?.data ?? []).map((u) => ({ id: u.id, name: u.name }));

  return (
    <div className="crm-stack crm-stack--lg">
      <PageHeader
        title={team.name}
        subtitle={team.description ?? 'Sales team'}
        titleExtra={<StatusBadge domain="user" value={team.status} />}
        actions={
          <>
            <Button as={Link} to={ROUTES.teams}>
              Back
            </Button>
            <Button onClick={() => setDialog('members')}>{canManage ? 'Manage members' : 'Members'}</Button>
            {canManage ? <Button onClick={() => setDialog('edit')}>Edit team</Button> : null}
          </>
        }
      />

      <Card body>
        <h2 className="crm-card-title crm-card-title--spaced">Team leader</h2>
        <div>
          {team.managerId && can(permissions, 'user:view') ? (
            <Link to={agentDetailPath(team.managerId)} className="crm-strong crm-link">
              {team.managerName}
            </Link>
          ) : (
            <span className="crm-strong">{team.managerName ?? 'No leader set'}</span>
          )}
        </div>
      </Card>

      <Card body>
        <h2 className="crm-card-title crm-card-title--spaced">Team workload</h2>
        <dl className="crm-grid crm-flush" aria-label="Team workload">
          <Stat label="Members" value={`${w.activeMembers} active of ${w.members}`} />
          <Stat label="Available now" value={w.availableMembers} />
          <Stat label="Open leads" value={w.capacity != null ? `${w.openLeads} / ${w.capacity}` : w.openLeads} />
          <Stat label="Hot leads" value={w.hotLeads} />
          <Stat label="All leads" value={w.totalLeads} />
          <Stat label="Overdue follow-ups" value={w.overdueFollowUps} />
        </dl>
      </Card>

      <Card body>
        <div className="crm-cluster crm-cluster--between crm-mb-2">
          <h2 className="crm-card-title crm-flush">Team performance</h2>
          <Form.Select aria-label="Performance period" value={days} onChange={(e) => setDays(Number(e.target.value))} className="crm-fit">
            <option value={7}>Last 7 days</option>
            <option value={30}>Last 30 days</option>
            <option value={90}>Last 90 days</option>
          </Form.Select>
        </div>
        <dl className="crm-grid crm-flush" aria-label="Team performance">
          <Stat label="Leads received" value={p.assigned} />
          <Stat label="Contacted" value={`${p.contacted} / ${p.leads}`} />
          <Stat label="Won" value={p.won} />
          <Stat label="Lost" value={p.lost} />
          <Stat label="Conversion" value={`${p.conversionRate}%`} />
          <Stat label="Follow-ups completed" value={p.followUpsCompleted} />
        </dl>
      </Card>

      <Card body>
        <h2 className="crm-card-title crm-card-title--spaced">Members</h2>
        {!members.length ? (
          <div className="crm-small crm-muted">This team has no members yet.</div>
        ) : (
          <div className="table-responsive">
            <Table hover className="crm-table" aria-label="Team members">
              <thead>
                <tr>
                  <th scope="col">Member</th>
                  <th scope="col">Role</th>
                  <th scope="col">Workload</th>
                  <th scope="col">Availability</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {members.map((m) => (
                  <tr key={m.id}>
                    <td>
                      <Link to={agentDetailPath(m.id)} className="crm-strong crm-link">
                        {m.name}
                      </Link>
                      <div className="crm-small crm-muted">{m.email}</div>
                    </td>
                    <td>{m.roleName ?? '—'}</td>
                    <td>
                      <WorkloadBar workload={m.workload} />
                    </td>
                    <td>
                      {m.status !== 'active' ? (
                        <span className="crm-muted">—</span>
                      ) : m.workload.canTakeLeads ? (
                        <StatusBadge tone="success" size="sm" dot={false}>
                          Available
                        </StatusBadge>
                      ) : (
                        <StatusBadge tone="warning" size="sm" dot={false}>
                          {blockedLabel(m.workload.blockedReason)}
                        </StatusBadge>
                      )}
                    </td>
                    <td>
                      <StatusBadge domain="user" value={m.status} size="sm" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </div>
        )}
      </Card>

      {dialog === 'members' ? <TeamMembersDrawer teamId={team.id} canManage={canManage} onClose={() => setDialog(null)} /> : null}
      {dialog === 'edit' ? (
        <TeamFormModal
          mode="edit"
          team={team}
          managers={managerOptions}
          onClose={() => setDialog(null)}
          onSubmit={async (payload) => {
            await updateTeam.mutateAsync({ id: team.id, body: payload });
            setDialog(null);
            show('Team updated.');
          }}
        />
      ) : null}
    </div>
  );
}
