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
  StatusBadge,
} from '@/components/ui';
import { ROUTES, leadDetailPath, teamDetailPath } from '@/constants/routePaths';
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
import { formatDate } from '@/lib/utils/format';
import { useAuthStore } from '@/store/auth.store';

function Stat({ label, value, tone }) {
  return (
    <div className="crm-col-6 crm-col-lg-3">
      <dt className="crm-small crm-muted crm-normal">{label}</dt>
      <dd className={`crm-flush crm-strong ${tone ?? ''}`}>{value}</dd>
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
        action={
          <Button as={Link} to={ROUTES.agents}>
            Back to agents
          </Button>
        }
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
            <Button as={Link} to={ROUTES.agents}>
              Back
            </Button>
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
        <div className="crm-col-lg-4 crm-stack crm-stack--lg">
          <Card body>
            <h2 className="crm-card-title crm-card-title--spaced">Profile</h2>
            <dl className="crm-grid crm-flush">
              <div className="crm-col-12">
                <dt className="crm-small crm-muted crm-normal">Mobile</dt>
                <dd className="crm-flush">{a.phone ?? '—'}</dd>
              </div>
              <div className="crm-col-12">
                <dt className="crm-small crm-muted crm-normal">Role</dt>
                <dd className="crm-flush">{a.roleName ?? '—'}</dd>
              </div>
              <div className="crm-col-12">
                <dt className="crm-small crm-muted crm-normal">Team</dt>
                <dd className="crm-flush">
                  {a.teamId && can(permissions, 'team:view') ? <Link to={teamDetailPath(a.teamId)}>{a.teamName}</Link> : (a.teamName ?? '—')}
                  {a.teamLeaderName ? <span className="crm-muted"> · Leader: {a.teamLeaderName}</span> : null}
                </dd>
              </div>
              <div className="crm-col-12">
                <dt className="crm-small crm-muted crm-normal">Branch</dt>
                <dd className="crm-flush">{a.branch ?? '—'}</dd>
              </div>
              <div className="crm-col-12">
                <dt className="crm-small crm-muted crm-normal">Territory</dt>
                <dd className="crm-flush">{a.territories.length ? a.territories.join(', ') : 'Everywhere'}</dd>
              </div>
              <div className="crm-col-12">
                <dt className="crm-small crm-muted crm-normal">Assigned projects</dt>
                <dd className="crm-flush">{projectNames.length ? projectNames.join(', ') : a.projectIds.length ? `${a.projectIds.length} project(s)` : 'All projects'}</dd>
              </div>
              <div className="crm-col-12">
                <dt className="crm-small crm-muted crm-normal">Skills</dt>
                <dd className="crm-flush">{list(a.skills)}</dd>
              </div>
              <div className="crm-col-12">
                <dt className="crm-small crm-muted crm-normal">Languages</dt>
                <dd className="crm-flush">{list(a.languages)}</dd>
              </div>
              <div className="crm-col-12">
                <dt className="crm-small crm-muted crm-normal">Last sign-in</dt>
                <dd className="crm-flush">{a.lastLoginAt ? formatDate(a.lastLoginAt) : 'Never'}</dd>
              </div>
            </dl>
          </Card>
        </div>

        <div className="crm-col-lg-8 crm-stack crm-stack--lg">
          <Card body>
            <h2 className="crm-card-title crm-card-title--spaced">Workload</h2>
            <dl className="crm-grid crm-flush" aria-label="Workload">
              <Stat label="Open leads" value={w.openLeads} />
              <Stat label="Capacity" value={w.capacity ?? 'No limit'} />
              <Stat label="Hot leads" value={w.hotLeads} />
              <Stat label="Overdue follow-ups" value={w.overdueFollowUps} tone={w.overdueFollowUps ? 'crm-danger' : ''} />
            </dl>
            <div className="crm-mt-3">
              <WorkloadBar workload={w} />
            </div>
          </Card>

          <Card body>
            <div className="crm-cluster crm-cluster--between crm-mb-2">
              <h2 className="crm-card-title crm-flush">Performance</h2>
              <Form.Select aria-label="Performance period" value={days} onChange={(e) => setDays(Number(e.target.value))} className="crm-fit">
                <option value={7}>Last 7 days</option>
                <option value={30}>Last 30 days</option>
                <option value={90}>Last 90 days</option>
              </Form.Select>
            </div>
            <dl className="crm-grid crm-flush" aria-label="Performance summary">
              <Stat label="Leads received" value={p.assigned} />
              <Stat label="Contacted" value={`${p.contacted} / ${p.leads}`} />
              <Stat label="Won" value={p.won} />
              <Stat label="Lost" value={p.lost} />
              <Stat label="Conversion" value={`${p.conversionRate}%`} />
              <Stat label="Avg first response" value={minutes(p.avgFirstResponseMinutes)} />
              <Stat label="Follow-ups completed" value={p.followUpsCompleted} />
            </dl>
          </Card>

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
                  <Table size="sm" className="crm-table" aria-label="Assignment history">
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
                          <td className="crm-muted">{formatDate(r.createdAt)}</td>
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
