import { useState } from 'react';
import Card from 'react-bootstrap/Card';
import Form from 'react-bootstrap/Form';
import Table from 'react-bootstrap/Table';
import { PlusLg } from 'react-bootstrap-icons';
import { Button, ConfirmDialog, EmptyState, ErrorState, LoadingSkeleton, NoticeBanner, PageHeader, StatTiles, StatusBadge, Tabs } from '@/components/ui';
import { blockedLabel } from '@/features/agents/agentFormat';
import { WorkloadBar } from '@/features/agents/components/WorkloadBar';
import { useTeamInsights } from '@/features/agents/hooks/useAgents';
import { AddAgentDrawer } from '@/features/teams/components/AddAgentDrawer';
import { RequestTeamModal } from '@/features/teams/components/RequestTeamModal';
import { TeamLeads } from '@/features/teams/components/TeamLeads';
import { TeamRequests } from '@/features/teams/components/TeamRequests';
import { useRemoveTeamMember } from '@/features/teams/hooks/useTeams';
import { useNotice } from '@/hooks/useNotice';
import { can } from '@/lib/permissions/can';
import { useAuthStore } from '@/store/auth.store';

function Availability({ member }) {
  if (member.status !== 'active') return <span className="crm-muted">—</span>;
  return member.workload.canTakeLeads ? (
    <StatusBadge tone="success" size="sm" dot={false}>
      Available
    </StatusBadge>
  ) : (
    <StatusBadge tone="warning" size="sm" dot={false}>
      {blockedLabel(member.workload.blockedReason)}
    </StatusBadge>
  );
}

function Agents({ members, leaderId, canChange, onRemove }) {
  if (!members.length) return <EmptyState compact title="No agents yet" description="Add agents to your team to share its leads." />;
  return (
    <div className="table-responsive">
      <Table hover className="crm-table" aria-label="My agents">
        <thead>
          <tr>
            <th scope="col">Agent</th>
            <th scope="col">Role</th>
            <th scope="col">Open leads</th>
            <th scope="col">All leads</th>
            <th scope="col">Overdue follow-ups</th>
            <th scope="col">Availability</th>
            <th scope="col">Status</th>
            {canChange ? (
              <th scope="col" className="crm-end">
                Actions
              </th>
            ) : null}
          </tr>
        </thead>
        <tbody>
          {members.map((m) => (
            <tr key={m.id}>
              <td>
                <div className="crm-strong">{m.name}</div>
                <div className="crm-small crm-muted">{m.email}</div>
              </td>
              <td>{m.roleName ?? '—'}</td>
              <td>
                <WorkloadBar workload={m.workload} />
              </td>
              <td>{m.workload.totalLeads}</td>
              <td>{m.workload.overdueFollowUps}</td>
              <td>
                <Availability member={m} />
              </td>
              <td>
                <StatusBadge domain="user" value={m.status} size="sm" />
              </td>
              {canChange ? (
                <td className="crm-end">
                  {m.id === leaderId ? (
                    <span className="crm-small crm-muted">Team manager</span>
                  ) : (
                    <Button size="sm" variant="danger-outline" aria-label={`Remove ${m.name}`} onClick={() => onRemove(m)}>
                      Remove
                    </Button>
                  )}
                </td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </Table>
    </div>
  );
}

/** The team (or teams) the signed-in person leads: agents, workload, leads and new-team requests. */
export function MyTeamPage() {
  const ledTeams = useAuthStore((s) => s.ledTeams);
  const permissions = useAuthStore((s) => s.permissions);
  const access = useAuthStore((s) => s.access);
  const [chosen, setChosen] = useState('');
  const [dialog, setDialog] = useState(null); // { type: 'add' | 'request' } | { type: 'remove', member }
  const { notice, show, clear } = useNotice();

  const teamId = ledTeams.some((t) => t.id === chosen) ? chosen : ledTeams[0]?.id;
  const insights = useTeamInsights(teamId);
  const remove = useRemoveTeamMember();
  // UI only: the Super Admin's limits (read-only, or team management taken away) are enforced by the API.
  const canChange = !access?.readOnly && !access?.deniedPermissions?.includes('team:manage');

  let body;
  if (insights.isLoading) {
    body = <LoadingSkeleton count={5} label="Loading your team" />;
  } else if (insights.isError) {
    body = <ErrorState kind={insights.error?.status === 403 ? 'forbidden' : 'error'} onRetry={() => insights.refetch()} />;
  } else {
    const { team, workload: w, members } = insights.data.data;
    body = (
      <>
        <div className="crm-small crm-muted">
          Team manager: <span className="crm-strong">{team.managerName ?? '—'}</span>
        </div>
        <StatTiles
          label="Team overview"
          items={[
            { label: 'Total agents', value: w.members },
            { label: 'Active agents', value: w.activeMembers },
            { label: 'Assigned leads', value: w.totalLeads },
            { label: 'Pending leads', value: w.openLeads },
            { label: 'Unassigned leads', value: w.unassignedLeads ?? 0, tone: w.unassignedLeads ? 'warn' : 'accent' },
          ]}
        />
        <Tabs
          ariaLabel="My team sections"
          items={[
            {
              key: 'agents',
              label: 'Agents',
              content: (
                <Card body>
                  <Agents members={members} leaderId={team.managerId} canChange={canChange} onRemove={(member) => setDialog({ type: 'remove', member })} />
                </Card>
              ),
            },
            {
              key: 'leads',
              label: 'Leads',
              content: can(permissions, 'lead:view') ? (
                <TeamLeads key={team.id} teamId={team.id} onMessage={show} />
              ) : (
                <EmptyState title="Your role cannot view leads" description="Ask an Admin for lead access to assign your team's leads." />
              ),
            },
            { key: 'requests', label: 'Team requests', content: <TeamRequests onMessage={show} /> },
          ]}
        />
      </>
    );
  }

  return (
    <div className="crm-stack crm-stack--lg">
      <PageHeader
        title="My Team"
        subtitle={ledTeams.find((t) => t.id === teamId)?.name}
        actions={
          <>
            {ledTeams.length > 1 ? (
              <Form.Select aria-label="Choose team" className="crm-fit" value={teamId} onChange={(e) => setChosen(e.target.value)}>
                {ledTeams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </Form.Select>
            ) : null}
            {canChange ? (
              <>
                <Button onClick={() => setDialog({ type: 'request' })}>Request new team</Button>
                <Button variant="primary" icon={<PlusLg />} onClick={() => setDialog({ type: 'add' })}>
                  Add agent
                </Button>
              </>
            ) : null}
          </>
        }
      />
      <NoticeBanner notice={notice} onClose={clear} />
      {body}

      {dialog?.type === 'add' ? <AddAgentDrawer teamId={teamId} onClose={() => setDialog(null)} onAdded={show} /> : null}
      {dialog?.type === 'request' ? (
        <RequestTeamModal
          onClose={() => setDialog(null)}
          onSent={() => {
            setDialog(null);
            show('Request sent. An Admin will review it.');
          }}
        />
      ) : null}
      {dialog?.type === 'remove' ? (
        <ConfirmDialog
          title={`Remove ${dialog.member.name} from the team?`}
          description="Their open leads stay with this team, so you can reassign them."
          confirmText="Remove"
          danger
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            await remove.mutateAsync({ id: teamId, userId: dialog.member.id });
            show(`${dialog.member.name} removed from the team.`);
          }}
        />
      ) : null}
    </div>
  );
}
