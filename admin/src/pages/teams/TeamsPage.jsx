import { useState } from 'react';
import Table from 'react-bootstrap/Table';
import { PlusLg } from 'react-bootstrap-icons';
import {
  Button,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  Modal,
  NoticeBanner,
  PageHeader,
  Pagination,
  SearchBar,
  StatusBadge,
} from '@/components/ui';
import { Link } from 'react-router-dom';
import { teamDetailPath } from '@/constants/routePaths';
import { TeamFormModal } from '@/features/teams/components/TeamFormModal';
import { TeamMembersDrawer } from '@/features/teams/components/TeamMembersDrawer';
import { useCreateTeam, useDeleteTeam, useTeams, useUpdateTeam } from '@/features/teams/hooks/useTeams';
import { useUsers } from '@/features/users/hooks/useUsers';
import { useNotice } from '@/hooks/useNotice';
import { can, canAny } from '@/lib/permissions/can';
import { useIsTeamAdmin } from '@/lib/permissions/teams';
import { TeamRequests } from '@/features/teams/components/TeamRequests';
import { useAuthStore } from '@/store/auth.store';

const PAGE_SIZE = 10;

/** Teams list. Deleting is allowed only for empty teams; use "inactive" to retire a team that has history. */
export function TeamsPage() {
  const permissions = useAuthStore((s) => s.permissions);
  const admin = useIsTeamAdmin();
  const canManage = admin && can(permissions, 'team:manage');
  const [params, setParams] = useState({ page: 1, limit: PAGE_SIZE, search: '', sort: 'name' });
  const [dialog, setDialog] = useState(null); // { type: 'create' } | { type: 'edit'|'delete'|'members', team }
  const { notice, show, clear } = useNotice();

  const teams = useTeams(params);
  const managers = useUsers({ limit: 100, status: 'active', sort: 'name' }, { enabled: canAny(permissions, ['user:view']) });
  const createTeam = useCreateTeam();
  const updateTeam = useUpdateTeam();
  const deleteTeam = useDeleteTeam();

  const managerOptions = (managers.data?.data ?? []).map((u) => ({ id: u.id, name: u.name, roleKey: u.roleKey }));

  async function handleCreate(payload) {
    await createTeam.mutateAsync(payload);
    setDialog(null);
    show('Team created.');
  }

  async function handleEdit(payload) {
    await updateTeam.mutateAsync({ id: dialog.team.id, body: payload });
    setDialog(null);
    show('Team updated.');
  }

  async function handleDelete() {
    try {
      await deleteTeam.mutateAsync(dialog.team.id);
      show('Team deleted.');
    } catch (error) {
      show(error.message, 'danger');
    }
    setDialog(null);
  }

  let body;
  if (teams.isLoading) {
    body = <LoadingSkeleton variant="table" count={5} columns={4} label="Loading teams" />;
  } else if (teams.isError) {
    body = (
      <ErrorState
        kind={teams.error?.status === 403 ? 'forbidden' : 'error'}
        onRetry={() => teams.refetch()}
        retrying={teams.isFetching}
      />
    );
  } else if (!teams.data?.data.length) {
    body = (
      <EmptyState
        title={params.search ? 'No teams match your search' : 'No teams yet'}
        description={params.search ? 'Try a different name.' : 'Group agents into teams and assign a manager.'}
        action={
          !params.search && canManage ? (
            <Button variant="primary" icon={<PlusLg />} onClick={() => setDialog({ type: 'create' })}>
              Add team
            </Button>
          ) : null
        }
      />
    );
  } else {
    body = (
      <>
        <div className="table-responsive">
          <Table hover className="crm-table">
            <thead>
              <tr>
                <th scope="col">Team</th>
                <th scope="col">Manager</th>
                <th scope="col">Members</th>
                <th scope="col">Status</th>
                <th scope="col" className="crm-end">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody>
              {teams.data.data.map((team) => (
                <tr key={team.id}>
                  <td>
                    <Link to={teamDetailPath(team.id)} className="crm-strong crm-link">
                      {team.name}
                    </Link>
                    {team.description ? <div className="crm-small crm-muted">{team.description}</div> : null}
                  </td>
                  <td>{team.managerName ?? '—'}</td>
                  <td>{team.memberCount}</td>
                  <td>
                    <StatusBadge domain="user" value={team.status} size="sm" />
                  </td>
                  <td className="crm-end">
                    <div className="crm-cluster crm-cluster--inline">
                      <Button size="sm" onClick={() => setDialog({ type: 'members', team })}>
                        Members
                      </Button>
                      {canManage ? (
                        <>
                          <Button size="sm" onClick={() => setDialog({ type: 'edit', team })}>
                            Edit
                          </Button>
                          <Button size="sm" variant="danger-outline" onClick={() => setDialog({ type: 'delete', team })}>
                            Delete
                          </Button>
                        </>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
        <Pagination meta={teams.data.meta} onPageChange={(page) => setParams((p) => ({ ...p, page }))} className="crm-mt-3" />
      </>
    );
  }

  return (
    <div className="crm-stack crm-stack--lg">
      <PageHeader
        title="Teams"
        subtitle="Sales teams and their managers."
        actions={
          canManage ? (
            <Button variant="primary" icon={<PlusLg />} onClick={() => setDialog({ type: 'create' })}>
              Add team
            </Button>
          ) : null
        }
      />
      <NoticeBanner notice={notice} onClose={clear} />
      <SearchBar
        ariaLabel="Search teams"
        placeholder="Search teams"
        value={params.search}
        onSearch={(search) => setParams((p) => ({ ...p, search, page: 1 }))}
      />

      {body}

      {canManage ? <TeamRequests canDecide onMessage={show} /> : null}

      {dialog?.type === 'create' ? (
        <TeamFormModal mode="create" managers={managerOptions} onClose={() => setDialog(null)} onSubmit={handleCreate} />
      ) : null}
      {dialog?.type === 'edit' ? (
        <TeamFormModal
          mode="edit"
          team={dialog.team}
          managers={managerOptions}
          onClose={() => setDialog(null)}
          onSubmit={handleEdit}
        />
      ) : null}
      {dialog?.type === 'members' ? (
        <TeamMembersDrawer teamId={dialog.team.id} canManage={canManage} onClose={() => setDialog(null)} />
      ) : null}
      {dialog?.type === 'delete' ? (
        <Modal
          open
          title={`Delete ${dialog.team.name}?`}
          description="Teams with members cannot be deleted. Mark the team inactive instead if you want to keep its history."
          onClose={() => setDialog(null)}
          onSubmit={handleDelete}
          submitText="Delete team"
        />
      ) : null}
    </div>
  );
}
