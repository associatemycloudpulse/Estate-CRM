import { useMemo, useState } from 'react';
import Dropdown from 'react-bootstrap/Dropdown';
import Form from 'react-bootstrap/Form';
import Table from 'react-bootstrap/Table';
import { Link } from 'react-router-dom';
import { PlusLg, ThreeDots } from 'react-bootstrap-icons';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  PageHeader,
  Pagination,
  SearchBar,
  StatusBadge,
  FloatingMenu,
} from '@/components/ui';
import { ROUTES, agentDetailPath } from '@/constants/routePaths';
import { blockedLabel } from '@/features/agents/agentFormat';
import { AvailabilityModal } from '@/features/agents/components/AvailabilityModal';
import { DeactivateAgentModal } from '@/features/agents/components/DeactivateAgentModal';
import { WorkloadBar } from '@/features/agents/components/WorkloadBar';
import { useAgents, useSetAvailability } from '@/features/agents/hooks/useAgents';
import { useProjects } from '@/features/projects/hooks/useProjects';
import { useRoles } from '@/features/roles/hooks/useRoles';
import { useTeams } from '@/features/teams/hooks/useTeams';
import { UserFormModal, toUserPayload } from '@/features/users/components/UserFormModal';
import { useCreateUser, useSetUserStatus, useUpdateUser } from '@/features/users/hooks/useUsers';
import { useNotice } from '@/hooks/useNotice';
import { can, canAny } from '@/lib/permissions/can';
import { useAuthStore } from '@/store/auth.store';
import { useIsTeamAdmin } from '@/lib/permissions/teams';
import './AgentsPage.css';

const PAGE_SIZE = 10;
const EMPTY = { search: '', status: '', teamId: '', available: '' };

/** Agents with team, territory, availability and live workload. Create, edit, activate / deactivate happen here. */
export function AgentsPage() {
  const permissions = useAuthStore((s) => s.permissions);
  const canManage = can(permissions, 'user:manage');
  const admin = useIsTeamAdmin();
  const canCreate = admin && canManage; // accounts are created by Admin / Super Admin only
  const canAvailability = canAny(permissions, ['user:manage', 'lead:assign']);
  const [params, setParams] = useState({ page: 1, limit: PAGE_SIZE, sort: 'name', ...EMPTY });
  const [dialog, setDialog] = useState(null); // { type: 'create' } | { type, agent }
  const { show } = useNotice();

  const agents = useAgents(params);
  const roles = useRoles({ enabled: canAny(permissions, ['user:manage', 'role:view']) });
  const teams = useTeams({ limit: 100 }, { enabled: canAny(permissions, ['user:manage', 'team:view']) });
  const projects = useProjects({ limit: 100 });
  const createUser = useCreateUser();
  const updateUser = useUpdateUser();
  const setStatus = useSetUserStatus();
  const setAvailability = useSetAvailability();

  const roleOptions = useMemo(() => roles.data?.data ?? [], [roles.data]);
  const teamOptions = useMemo(() => teams.data?.data ?? [], [teams.data]);
  const projectOptions = useMemo(
    () => (can(permissions, 'project:view') ? (projects.data?.data ?? []).map((p) => ({ id: p.id, name: p.name })) : []),
    [projects.data, permissions],
  );
  const setFilter = (key) => (event) => setParams((p) => ({ ...p, [key]: event.target.value, page: 1 }));
  const hasFilters = Object.keys(EMPTY).some((key) => params[key] !== EMPTY[key]);

  async function run(promise, success) {
    try {
      await promise;
      show(success);
      setDialog(null);
    } catch (error) {
      show(error.message, 'danger');
      setDialog(null);
    }
  }

  let body;
  if (agents.isLoading) {
    body = <LoadingSkeleton variant="table" count={6} columns={7} label="Loading agents" />;
  } else if (agents.isError) {
    body = (
      <ErrorState
        kind={agents.error?.status === 403 ? 'forbidden' : 'error'}
        onRetry={() => agents.refetch()}
        retrying={agents.isFetching}
      />
    );
  } else if (!agents.data.data.length) {
    body = (
      <EmptyState
        title={hasFilters ? 'No agents match your filters' : 'No agents yet'}
        description={hasFilters ? 'Try a different search or clear the filters.' : 'Add the first agent to start assigning leads.'}
        action={hasFilters ? <Button onClick={() => setParams((p) => ({ ...p, ...EMPTY, page: 1 }))}>Clear filters</Button> : null}
      />
    );
  } else {
    body = (
      <>
        <div className="table-responsive">
          <Table hover className="crm-table crm-agents-table">
            <thead>
              <tr>
                <th scope="col">Agent</th>
                <th scope="col">Role</th>
                <th scope="col">Team</th>
                <th scope="col">Branch</th>
                <th scope="col">Territory</th>
                <th scope="col">Assigned leads</th>
                <th scope="col">Workload</th>
                <th scope="col">Availability</th>
                <th scope="col">Status</th>
                <th scope="col" className="crm-end">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody>
              {agents.data.data.map((a) => (
                <tr key={a.id}>
                  <td>
                    <Link to={agentDetailPath(a.id)} className="crm-strong crm-link">
                      {a.name}
                    </Link>
                    <div className="crm-small crm-muted">{a.email}</div>
                  </td>
                  <td>{a.roleName ?? '—'}</td>
                  <td>
                    <div>
                      <div>{a.teamName ?? '—'}</div>
                      {a.teamLeaderName ? <div className="crm-small crm-muted">Manager: {a.teamLeaderName}</div> : null}
                      {a.managesTeams?.length ? (
                        <StatusBadge tone="info" size="sm" dot={false}>
                          Manages {a.managesTeams.join(', ')}
                        </StatusBadge>
                      ) : null}
                    </div>
                  </td>
                  <td>{a.branch ?? '—'}</td>
                  <td>{a.territories.length ? a.territories.join(', ') : <span className="crm-muted">Everywhere</span>}</td>
                  <td>{a.workload.totalLeads}</td>
                  <td>
                    <WorkloadBar workload={a.workload} />
                  </td>
                  <td>
                    {a.status !== 'active' ? (
                      <span className="crm-muted">—</span>
                    ) : a.workload.canTakeLeads ? (
                      <StatusBadge tone="success" size="sm" dot={false}>
                        Available
                      </StatusBadge>
                    ) : (
                      <StatusBadge tone="warning" size="sm" dot={false}>
                        {blockedLabel(a.workload.blockedReason)}
                      </StatusBadge>
                    )}
                  </td>
                  <td>
                    <StatusBadge domain="user" value={a.status} size="sm" />
                  </td>
                  <td className="crm-end">
                    <div className="crm-row-actions">
                      <Button size="sm" as={Link} to={agentDetailPath(a.id)}>
                        Profile
                      </Button>
                      {(canAvailability && a.status === 'active') || canManage ? (
                        <Dropdown align="end" drop="up">
                          <Dropdown.Toggle size="sm" variant="light" aria-label={`More actions for ${a.name}`} className="crm-more-toggle">
                            <ThreeDots aria-hidden="true" />
                          </Dropdown.Toggle>
                          <FloatingMenu>
                            {canAvailability && a.status === 'active' ? (
                              <Dropdown.Item onClick={() => setDialog({ type: 'availability', agent: a })}>Availability</Dropdown.Item>
                            ) : null}
                            {canManage ? <Dropdown.Item onClick={() => setDialog({ type: 'edit', agent: a })}>Edit</Dropdown.Item> : null}
                            {canManage ? (
                              <Dropdown.Item
                                className={a.status === 'active' ? 'crm-danger' : undefined}
                                onClick={() => setDialog({ type: a.status === 'active' ? 'deactivate' : 'activate', agent: a })}
                              >
                                {a.status === 'active' ? 'Deactivate' : 'Activate'}
                              </Dropdown.Item>
                            ) : null}
                          </FloatingMenu>
                        </Dropdown>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
        <Pagination meta={agents.data.meta} onPageChange={(page) => setParams((p) => ({ ...p, page }))} className="crm-mt-3" />
      </>
    );
  }

  const agent = dialog?.agent;
  return (
    <div className="crm-stack crm-stack--lg">
      <PageHeader
        title="Agents"
        subtitle="Who is working, where, and how many open leads each person holds."
        actions={
          <>
            {can(permissions, 'report:view') ? (
              <Button as={Link} to={ROUTES.agentPerformance}>
                Performance report
              </Button>
            ) : null}
            {canCreate ? (
              <Button variant="primary" icon={<PlusLg />} onClick={() => setDialog({ type: 'create' })}>
                Add agent
              </Button>
            ) : null}
          </>
        }
      />
      <div className="crm-toolbar">
        <div className="crm-toolbar__primary">
          <SearchBar
            ariaLabel="Search agents"
            placeholder="Search name, email or phone"
            value={params.search}
            onSearch={(search) => setParams((p) => ({ ...p, search, page: 1 }))}
            className="crm-grow"
          />
        </div>
        <div className="crm-toolbar__filters">
          <Form.Select aria-label="Filter by status" value={params.status} onChange={setFilter('status')}>
            <option value="">All statuses</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
            <option value="invited">Invited</option>
          </Form.Select>
          {teamOptions.length ? (
            <Form.Select aria-label="Filter by team" value={params.teamId} onChange={setFilter('teamId')}>
              <option value="">All teams</option>
              {teamOptions.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </Form.Select>
          ) : null}
          <Form.Select aria-label="Filter by availability" value={params.available} onChange={setFilter('available')}>
            <option value="">Any availability</option>
            <option value="true">Available</option>
            <option value="false">Unavailable</option>
          </Form.Select>
        </div>
      </div>

      {body}

      {dialog?.type === 'create' ? (
        <UserFormModal
          mode="create"
          title="Add agent"
          roles={roleOptions}
          teams={teamOptions}
          projects={projectOptions}
          onClose={() => setDialog(null)}
          onSubmit={async (values) => {
            await createUser.mutateAsync(toUserPayload(values, 'create'));
            setDialog(null);
            show('Agent created.');
          }}
        />
      ) : null}
      {dialog?.type === 'edit' ? (
        <UserFormModal
          mode="edit"
          title={`Edit ${agent.name}`}
          user={agent}
          roles={roleOptions}
          teams={teamOptions}
          projects={projectOptions}
          onClose={() => setDialog(null)}
          onSubmit={async (values) => {
            await updateUser.mutateAsync({ id: agent.id, body: toUserPayload(values, 'edit') });
            setDialog(null);
            show('Agent updated.');
          }}
        />
      ) : null}
      {dialog?.type === 'availability' ? (
        <AvailabilityModal
          agent={agent}
          onClose={() => setDialog(null)}
          onSubmit={async (body) => {
            await setAvailability.mutateAsync({ id: agent.id, body });
            setDialog(null);
            show('Availability updated.');
          }}
        />
      ) : null}
      {dialog?.type === 'deactivate' ? (
        <DeactivateAgentModal
          user={agent}
          onClose={() => setDialog(null)}
          onSubmit={async (options) => {
            const res = await setStatus.mutateAsync({ id: agent.id, status: 'inactive', ...options });
            setDialog(null);
            const released = res.data?.released;
            const clashes = res.data?.followUpClashes;
            if (clashes) show(`Agent deactivated. ${clashes} moved follow-up(s) duplicate another open task, please review.`, 'warning');
            else show(released ? `Agent deactivated. ${released.moved} lead(s) moved.` : 'Agent deactivated and signed out everywhere.');
          }}
        />
      ) : null}
      {dialog?.type === 'activate' ? (
        <ConfirmDialog
          title={`Activate ${agent.name}?`}
          description="They can sign in again and take part in assignment."
          confirmText="Activate"
          onClose={() => setDialog(null)}
          onConfirm={() => run(setStatus.mutateAsync({ id: agent.id, status: 'active' }), 'Agent activated.')}
        />
      ) : null}
    </div>
  );
}
