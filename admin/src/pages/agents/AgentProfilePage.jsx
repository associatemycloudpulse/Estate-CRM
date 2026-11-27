import { useState } from 'react';
import Card from 'react-bootstrap/Card';
import Form from 'react-bootstrap/Form';
import Table from 'react-bootstrap/Table';
import { Link, useParams } from 'react-router-dom';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  PageHeader,
  Pagination,
  StackedWhen,
  StatTiles,
  StatusBadge,
} from '@/components/ui';
import { leadDetailPath, teamDetailPath } from '@/constants/routePaths';
import { KIND_LABELS, blockedLabel } from '@/features/agents/agentFormat';
import { AvailabilityModal } from '@/features/agents/components/AvailabilityModal';
import { DeactivateAgentModal } from '@/features/agents/components/DeactivateAgentModal';
import { WorkloadBar } from '@/features/agents/components/WorkloadBar';
import { useAgent, useAgentAssignments, useSetAvailability } from '@/features/agents/hooks/useAgents';
import { useProjects } from '@/features/projects/hooks/useProjects';
import { useRoles } from '@/features/roles/hooks/useRoles';
import { useTeams } from '@/features/teams/hooks/useTeams';
import { UserFormModal, toUserPayload } from '@/features/users/components/UserFormModal';
import { useSetUserStatus, useUpdateUser } from '@/features/users/hooks/useUsers';
import { useNotice } from '@/hooks/useNotice';
import { can, canAny } from '@/lib/permissions/can';
import { useAuthStore } from '@/store/auth.store';
import './AgentProfilePage.css';

/** One line of the profile details. */
function Detail({ label, children }) {
  return (
    <div className="crm-ap__detail">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

const list = (items) => (items?.length ? items.join(', ') : '—');
const minutes = (m) => (m == null ? '—' : m >= 60 ? `${Math.round(m / 6) / 10} h` : `${m} min`);

/** One agent: profile, availability, workload, performance summary and assignment history. */
export function AgentProfilePage() {
  const { agentId } = useParams();
  const permissions = useAuthStore((s) => s.permissions);
  const canManage = can(permissions, 'user:manage');
  const canAvailability = canAny(permissions, ['user:manage', 'lead:assign']);
  const [days, setDays] = useState(30);
  const [historyPage, setHistoryPage] = useState(1);
  const [dialog, setDialog] = useState(null);
  const { show } = useNotice();

  const agent = useAgent(agentId, { days });
  const history = useAgentAssignments(agentId, { page: historyPage, limit: 10 });
  const roles = useRoles({ enabled: canManage });
  const teams = useTeams({ limit: 100 }, { enabled: canAny(permissions, ['user:manage', 'team:view']) });
  const projects = useProjects({ limit: 100 });
  const updateUser = useUpdateUser();
  const setStatus = useSetUserStatus();
  const setAvailability = useSetAvailability();

  if (agent.isLoading) return <LoadingSkeleton count={6} label="Loading agent" />;
  if (agent.isError) {
    const notFound = agent.error?.status === 404;
    return (
      <ErrorState
        kind={agent.error?.status === 403 ? 'forbidden' : 'error'}
        title={notFound ? 'Agent not found' : undefined}
        description={notFound ? 'This agent does not exist or you do not have access to them.' : undefined}
        onRetry={notFound ? undefined : () => agent.refetch()}
      />
    );
  }

  const a = agent.data.data;
  const w = a.workload;
  const p = a.performance;
  const projectNames = (projects.data?.data ?? []).filter((x) => a.projectIds.includes(x.id)).map((x) => x.name);
  const active = a.status === 'active';

  return (
    <div className="crm-stack crm-stack--lg">
      <PageHeader
        title={a.name}
        subtitle={a.email}
        titleExtra={
          <>
            <StatusBadge domain="user" value={a.status} />
            {active ? (
              w.canTakeLeads ? (
                <StatusBadge tone="success" dot={false}>
                  Available
                </StatusBadge>
              ) : (
                <StatusBadge tone="warning" dot={false}>
                  {blockedLabel(w.blockedReason)}
                </StatusBadge>
              )
            ) : null}
          </>
        }
        actions={
          <>
            {canAvailability && active ? <Button onClick={() => setDialog('availability')}>Availability</Button> : null}
            {canManage ? <Button onClick={() => setDialog('edit')}>Edit</Button> : null}
            {canManage ? (
              <Button variant={active ? 'danger-outline' : 'primary'} onClick={() => setDialog(active ? 'deactivate' : 'activate')}>
                {active ? 'Deactivate' : 'Activate'}
              </Button>
            ) : null}
          </>
        }
      />

      <div className="crm-grid crm-grid--lg">
        <div className="crm-col-lg-4 crm-stack crm-stack--lg crm-ap__col">
          <Card body>
            <h2 className="crm-card-title crm-card-title--spaced">Profile</h2>
            <dl className="crm-ap__details">
              <Detail label="Mobile">{a.phone ?? '—'}</Detail>
              <Detail label="Role">{a.roleName ?? '—'}</Detail>
              <Detail label="Team">
                {a.teamId && can(permissions, 'team:view') ? <Link to={teamDetailPath(a.teamId)}>{a.teamName}</Link> : (a.teamName ?? '—')}
                {a.teamLeaderName ? <div className="crm-small crm-muted">Leader: {a.teamLeaderName}</div> : null}
              </Detail>
              <Detail label="Branch">{a.branch ?? '—'}</Detail>
              <Detail label="Territory">{a.territories.length ? a.territories.join(', ') : 'Everywhere'}</Detail>
              <Detail label="Assigned projects">{projectNames.length ? projectNames.join(', ') : a.projectIds.length ? `${a.projectIds.length} project(s)` : 'All projects'}</Detail>
              <Detail label="Skills">{list(a.skills)}</Detail>
              <Detail label="Languages">{list(a.languages)}</Detail>
              <Detail label="Last sign-in">{a.lastLoginAt ? <StackedWhen value={a.lastLoginAt} /> : 'Never'}</Detail>
            </dl>
          </Card>
        </div>

        <div className="crm-col-lg-8 crm-stack crm-stack--lg crm-ap__col">
          <Card body>
            <h2 className="crm-card-title crm-card-title--spaced">Workload</h2>
            <StatTiles
              label="Workload"
              items={[
                { label: 'Open leads', value: w.openLeads },
                { label: 'Capacity', value: w.capacity ?? 'No limit' },
                { label: 'Hot leads', value: w.hotLeads },
                { label: 'Overdue follow-ups', value: w.overdueFollowUps, tone: w.overdueFollowUps ? 'bad' : 'accent' },
              ]}
            />
            <div className="crm-mt-3">
              <WorkloadBar workload={w} />
            </div>
          </Card>

          <Card body>
            <div className="crm-cluster crm-cluster--between crm-mb-3">
              <h2 className="crm-card-title crm-flush">Performance</h2>
              <Form.Select aria-label="Performance period" value={days} onChange={(e) => setDays(Number(e.target.value))} className="crm-fit">
                <option value={7}>Last 7 days</option>
                <option value={30}>Last 30 days</option>
                <option value={90}>Last 90 days</option>
              </Form.Select>
            </div>
            <StatTiles
              label="Performance summary"
              items={[
                { label: 'Leads received', value: p.assigned },
                { label: 'Contacted', value: `${p.contacted} / ${p.leads}` },
                { label: 'Won', value: p.won, tone: 'good' },
                { label: 'Lost', value: p.lost, tone: p.lost ? 'bad' : 'accent' },
                { label: 'Conversion', value: `${p.conversionRate}%` },
                { label: 'Avg first response', value: minutes(p.avgFirstResponseMinutes) },
                { label: 'Follow-ups completed', value: p.followUpsCompleted },
              ]}
            />
          </Card>
        </div>

        <div className="crm-col-12">
          <Card body>
            <h2 className="crm-card-title crm-card-title--spaced">Assignment history</h2>
            {history.isLoading ? (
              <LoadingSkeleton count={3} label="Loading assignment history" />
            ) : history.isError ? (
              <ErrorState compact onRetry={() => history.refetch()} />
            ) : !history.data.data.length ? (
              <EmptyState compact title="No assignments yet" description="Leads given to or taken from this agent will appear here." />
            ) : (
              <>
                <div className="table-responsive">
                  <Table size="sm" className="crm-table crm-ap__history" aria-label="Assignment history">
                    <thead>
                      <tr>
                        <th scope="col">When</th>
                        <th scope="col">Lead</th>
                        <th scope="col">Change</th>
                        <th scope="col">Type</th>
                        <th scope="col">By</th>
                        <th scope="col">Reason</th>
                      </tr>
                    </thead>
                    <tbody>
                      {history.data.data.map((r) => (
                        <tr key={r.id}>
                          <td className="crm-muted"><StackedWhen value={r.createdAt} /></td>
                          <td>
                            {r.leadId ? (
                              <Link to={leadDetailPath(r.leadId)} className="crm-link">
                                {r.leadCode ?? r.leadName}
                              </Link>
                            ) : (
                              '—'
                            )}
                            {r.leadName ? <div className="crm-small crm-muted">{r.leadName}</div> : null}
                          </td>
                          <td>
                            {r.from ?? 'Unassigned'} → {r.to ?? 'Unassigned queue'}
                          </td>
                          <td>{KIND_LABELS[r.kind] ?? r.kind}</td>
                          <td>{r.by ?? 'System'}</td>
                          <td>{r.reason ?? '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </Table>
                </div>
                <Pagination meta={history.data.meta} onPageChange={setHistoryPage} className="crm-mt-3" />
              </>
            )}
          </Card>
        </div>
      </div>

      {dialog === 'availability' ? (
        <AvailabilityModal
          agent={a}
          onClose={() => setDialog(null)}
          onSubmit={async (body) => {
            await setAvailability.mutateAsync({ id: a.id, body });
            setDialog(null);
            show('Availability updated.');
          }}
        />
      ) : null}
      {dialog === 'edit' ? (
        <UserFormModal
          mode="edit"
          title={`Edit ${a.name}`}
          user={a}
          roles={roles.data?.data ?? []}
          teams={teams.data?.data ?? []}
          projects={can(permissions, 'project:view') ? (projects.data?.data ?? []).map((x) => ({ id: x.id, name: x.name })) : []}
          onClose={() => setDialog(null)}
          onSubmit={async (values) => {
            await updateUser.mutateAsync({ id: a.id, body: toUserPayload(values, 'edit') });
            setDialog(null);
            show('Agent updated.');
          }}
        />
      ) : null}
      {dialog === 'deactivate' ? (
        <DeactivateAgentModal
          user={a}
          onClose={() => setDialog(null)}
          onSubmit={async (options) => {
            await setStatus.mutateAsync({ id: a.id, status: 'inactive', ...options });
            setDialog(null);
            show('Agent deactivated.');
          }}
        />
      ) : null}
      {dialog === 'activate' ? (
        <ConfirmDialog
          title={`Activate ${a.name}?`}
          description="They can sign in again and take part in assignment."
          confirmText="Activate"
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            await setStatus.mutateAsync({ id: a.id, status: 'active' });
            show('Agent activated.');
          }}
        />
      ) : null}
    </div>
  );
}
