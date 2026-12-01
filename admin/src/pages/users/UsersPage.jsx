import { useMemo, useState } from 'react';
import Form from 'react-bootstrap/Form';
import Table from 'react-bootstrap/Table';
import { Link } from 'react-router-dom';
import { PlusLg } from 'react-bootstrap-icons';
import {
  Button,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  NoticeBanner,
  PageHeader,
  Pagination,
  SearchBar,
  StatusBadge,
} from '@/components/ui';
import { userDetailPath } from '@/constants/routePaths';
import { useRoles } from '@/features/roles/hooks/useRoles';
import { useTeams } from '@/features/teams/hooks/useTeams';
import { UserFormModal, toUserPayload } from '@/features/users/components/UserFormModal';
import { useCreateUser, useUsers } from '@/features/users/hooks/useUsers';
import { useNotice } from '@/hooks/useNotice';
import { can, canAny } from '@/lib/permissions/can';
import { formatDate } from '@/lib/utils/format';
import { useAuthStore } from '@/store/auth.store';
import { useIsTeamAdmin } from '@/lib/permissions/teams';

const PAGE_SIZE = 10;
const EMPTY_FILTERS = { search: '', status: '', roleId: '', teamId: '' };

function permissionText(summary) {
  if (!summary) return '—';
  return summary.all ? 'All permissions' : `${summary.count} permissions`;
}

/** Staff accounts. Users are deactivated, never deleted, so their history stays attributable. */
export function UsersPage() {
  const permissions = useAuthStore((s) => s.permissions);
  const canManage = can(permissions, 'user:manage');
  const admin = useIsTeamAdmin();
  const canCreate = admin && canManage; // accounts are created by Admin / Super Admin only
  const [params, setParams] = useState({ page: 1, limit: PAGE_SIZE, sort: 'name', ...EMPTY_FILTERS });
  const [creating, setCreating] = useState(false);
  const { notice, show, clear } = useNotice();

  const users = useUsers(params);
  const roles = useRoles({ enabled: canAny(permissions, ['user:manage', 'role:view']) });
  const teams = useTeams({ limit: 100 }, { enabled: canAny(permissions, ['user:manage', 'team:view']) });
  const createUser = useCreateUser();

  const roleOptions = useMemo(() => roles.data?.data ?? [], [roles.data]);
  const teamOptions = useMemo(() => teams.data?.data ?? [], [teams.data]);

  const setFilter = (key) => (event) => setParams((p) => ({ ...p, [key]: event.target.value, page: 1 }));
  const hasFilters = Boolean(params.search || params.status || params.roleId || params.teamId);

  async function handleCreate(values) {
    await createUser.mutateAsync(toUserPayload(values, 'create'));
    setCreating(false);
    show('User created.');
  }

  let body;
  if (users.isLoading) {
    body = <LoadingSkeleton variant="table" count={6} columns={5} label="Loading users" />;
  } else if (users.isError) {
    body = (
      <ErrorState
        kind={users.error?.status === 403 ? 'forbidden' : 'error'}
        onRetry={() => users.refetch()}
        retrying={users.isFetching}
      />
    );
  } else if (!users.data?.data.length) {
    body = (
      <EmptyState
        title={hasFilters ? 'No users match your filters' : 'No users yet'}
        description={hasFilters ? 'Try a different search or clear the filters.' : 'Add your first teammate to get started.'}
        action={
          hasFilters ? (
            <Button onClick={() => setParams((p) => ({ ...p, ...EMPTY_FILTERS, page: 1 }))}>Clear filters</Button>
          ) : canCreate ? (
            <Button variant="primary" icon={<PlusLg />} onClick={() => setCreating(true)}>
              Add user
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
                <th scope="col">Name</th>
                <th scope="col">Role</th>
                <th scope="col">Permissions</th>
                <th scope="col">Team</th>
                <th scope="col">Status</th>
                <th scope="col">Last login</th>
                <th scope="col">Created</th>
              </tr>
            </thead>
            <tbody>
              {users.data.data.map((u) => (
                <tr key={u.id}>
                  <td>
                    <Link to={userDetailPath(u.id)} className="crm-strong crm-link">
                      {u.name}
                    </Link>
                    <div className="crm-small crm-muted">{u.email}</div>
                  </td>
                  <td>{u.roleName ?? '—'}</td>
                  <td>{permissionText(u.permissionSummary)}</td>
                  <td>{u.teamName ?? '—'}</td>
                  <td>
                    <StatusBadge domain="user" value={u.status} size="sm" />
                  </td>
                  <td className="crm-muted">{u.lastLoginAt ? formatDate(u.lastLoginAt) : 'Never'}</td>
                  <td className="crm-muted">{u.createdAt ? formatDate(u.createdAt) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
        <Pagination meta={users.data.meta} onPageChange={(page) => setParams((p) => ({ ...p, page }))} className="crm-mt-3" />
      </>
    );
  }

  return (
    <div className="crm-stack crm-stack--lg">
      <PageHeader
        title="Users"
        subtitle="Staff accounts, roles and teams."
        actions={
          canCreate ? (
            <Button variant="primary" icon={<PlusLg />} onClick={() => setCreating(true)}>
              Add user
            </Button>
          ) : null
        }
      />
      <NoticeBanner notice={notice} onClose={clear} />

      <div className="crm-cluster">
        <SearchBar
          ariaLabel="Search users"
          placeholder="Search name, email or phone"
          value={params.search}
          loading={users.isFetching && !users.isLoading}
          onSearch={(search) => setParams((p) => ({ ...p, search, page: 1 }))}
          className="crm-grow"
        />
        <Form.Select aria-label="Filter by status" value={params.status} onChange={setFilter('status')} className="crm-fit">
          <option value="">All statuses</option>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
          <option value="invited">Invited</option>
        </Form.Select>
        <Form.Select aria-label="Filter by role" value={params.roleId} onChange={setFilter('roleId')} className="crm-fit">
          <option value="">All roles</option>
          {roleOptions.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </Form.Select>
        <Form.Select aria-label="Filter by team" value={params.teamId} onChange={setFilter('teamId')} className="crm-fit">
          <option value="">All teams</option>
          {teamOptions.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </Form.Select>
      </div>

      {body}

      {creating ? (
        <UserFormModal
          mode="create"
          roles={roleOptions}
          teams={teamOptions}
          onClose={() => setCreating(false)}
          onSubmit={handleCreate}
        />
      ) : null}
    </div>
  );
}
