import { useState } from 'react';
import Dropdown from 'react-bootstrap/Dropdown';
import Form from 'react-bootstrap/Form';
import Table from 'react-bootstrap/Table';
import { Lock, PencilSquare, ThreeDots } from 'react-bootstrap-icons';
import { useMutation } from '@tanstack/react-query';
import { Button, ConfirmDialog, EmptyState, ErrorState, LoadingSkeleton, StackedWhen, StatusBadge, FloatingMenu } from '@/components/ui';
import { UserAvatar } from '@/features/auth/components/UserAvatar';
import { RestrictModal } from '@/features/super-admin/components/RestrictModal';
import { useLiftRestrictions, useRestrictUser, useSuperAdmins, useSuperModules } from '@/features/super-admin/hooks/useSuperAdmin';
import { ResetPasswordModal } from '@/features/users/components/ResetPasswordModal';
import { usersApi } from '@/features/users/api/users.api';
import { useResetUserPassword, useSetUserStatus } from '@/features/users/hooks/useUsers';
import { useNotice } from '@/hooks/useNotice';
import './AdminAccounts.css';

/** The built-in roles in their usual order; custom roles follow. */
const ROLE_ORDER = ['company_admin', 'sales_manager', 'sales_agent', 'telecaller', 'property_manager'];
const roleRank = (key) => (ROLE_ORDER.includes(key) ? ROLE_ORDER.indexOf(key) : ROLE_ORDER.length);

/** One line saying how limited a person is. */
export function accessLabel(restrictions) {
  if (!restrictions?.active) return 'Full access';
  const parts = [];
  if (restrictions.readOnly) parts.push('Read-only');
  if (restrictions.deniedPermissions.length) parts.push(`${restrictions.deniedPermissions.length} denied`);
  return parts.join(' · ');
}

const SCOPES = { own: 'Own records', team: 'Team records', company: 'All company records' };
const LEVELS = { full: { label: 'Full access', tone: 'success' }, limited: { label: 'Limited access', tone: 'info' } };

/** full = every permission; limited = the role (or a switched-off module) allows less; restricted = limited by the Super Admin. */
export function accessLevel(person) {
  if (person.restrictions.active) return 'restricted';
  if (!person.effective) return 'unknown';
  return person.effective.allowed >= person.effective.total ? 'full' : 'limited';
}

/** How much one person can do: the level, then how many permissions and which records. */
function AccessCell({ person }) {
  const level = accessLevel(person);
  if (level === 'unknown') return <span className="crm-muted">—</span>;
  const { effective, restrictions } = person;
  return (
    <div className="crm-acc__access">
      <StatusBadge tone={LEVELS[level]?.tone ?? 'warning'} size="sm" dot={false}>
        {LEVELS[level]?.label ?? accessLabel(restrictions)}
      </StatusBadge>
      {effective ? (
        <>
          <div className="crm-small crm-muted">
            {effective.allowed} of {effective.total} permissions
          </div>
          <div className="crm-small crm-muted">{SCOPES[effective.dataScope] ?? SCOPES.own}</div>
        </>
      ) : null}
      {restrictions.active && restrictions.reason ? <div className="crm-small crm-muted">{restrictions.reason}</div> : null}
    </div>
  );
}

/**
 * Every staff account below the Super Admin, whatever its role. The Super Admin can restrict or lift restrictions, switch
 * an account off, end its sessions and reset its password.
 */
export function AdminAccounts() {
  const admins = useSuperAdmins();
  const modules = useSuperModules();
  const restrict = useRestrictUser();
  const lift = useLiftRestrictions();
  const setStatus = useSetUserStatus();
  const resetPassword = useResetUserPassword();
  const signOut = useMutation({ mutationFn: (id) => usersApi.revokeAllSessions(id) });
  const [dialog, setDialog] = useState(null); // { type, person }
  const [search, setSearch] = useState('');
  const [role, setRole] = useState('');
  const [access, setAccess] = useState('');
  const { show } = useNotice();

  async function run(promise, success) {
    try {
      await promise;
      show(success);
    } catch (error) {
      show(error.message, 'danger');
    }
    setDialog(null);
  }

  if (admins.isLoading || modules.isLoading) return <LoadingSkeleton variant="table" count={4} columns={5} label="Loading accounts" />;
  if (admins.isError || modules.isError) return <ErrorState onRetry={() => { admins.refetch(); modules.refetch(); }} />;

  const people = admins.data.data;
  const roles = [...new Map(people.map((p) => [p.roleKey, p.roleName])).entries()].sort((x, y) => roleRank(x[0]) - roleRank(y[0]) || x[1].localeCompare(y[1]));
  const term = search.trim().toLowerCase();
  const shown = people
    .filter((p) => (!term || `${p.name} ${p.email}`.toLowerCase().includes(term)) && (!role || p.roleKey === role) && (!access || accessLevel(p) === access))
    .sort((x, y) => roleRank(x.roleKey) - roleRank(y.roleKey) || x.name.localeCompare(y.name));
  const clearFilters = () => {
    setSearch('');
    setRole('');
    setAccess('');
  };
  const person = dialog?.person;
  return (
    <div className="crm-stack">
      <p className="crm-muted crm-flush">
        Restrictions apply to a person on their very next request, without signing them out. You can restrict Admins and every other role; a Super Admin can never be restricted.
      </p>
      {people.length === 0 ? (
        <EmptyState title="No accounts" description="Staff accounts will be listed here." />
      ) : (
        <>
          <div className="crm-toolbar">
            <div className="crm-toolbar__primary">
              <Form.Control type="search" aria-label="Search accounts" placeholder="Search name or email" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <div className="crm-toolbar__filters">
              <Form.Select aria-label="Filter by role" value={role} onChange={(e) => setRole(e.target.value)}>
                <option value="">All roles</option>
                {roles.map(([key, name]) => (
                  <option key={key} value={key}>
                    {name}
                  </option>
                ))}
              </Form.Select>
              <Form.Select aria-label="Filter by access" value={access} onChange={(e) => setAccess(e.target.value)}>
                <option value="">Any access</option>
                <option value="full">Full access</option>
                <option value="limited">Limited access</option>
                <option value="restricted">Restricted</option>
              </Form.Select>
            </div>
          </div>
          <div className="crm-muted crm-small">
            Showing {shown.length} of {people.length} account{people.length === 1 ? '' : 's'}
          </div>
          {shown.length === 0 ? (
            <EmptyState title="No accounts match your filters" description="Try a different search or clear the filters." action={<Button onClick={clearFilters}>Clear filters</Button>} />
          ) : (
            <div className="table-responsive">
              <Table hover className="crm-table" aria-label="Accounts">
                <thead>
                  <tr>
                    <th scope="col">Account</th>
                    <th scope="col">Role</th>
                    <th scope="col">Status</th>
                    <th scope="col">Access</th>
                    <th scope="col">Last sign-in</th>
                    <th scope="col" className="crm-center">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((p) => (
                    <tr key={p.id}>
                      <td>
                        <div className="crm-acc__who">
                          <UserAvatar user={{ name: p.name }} size="2.25rem" />
                          <div className="crm-acc__name">
                            <span className="crm-strong">{p.name}</span>
                            <div className="crm-small crm-muted">{p.email}</div>
                          </div>
                        </div>
                      </td>
                      <td>{p.roleName}</td>
                      <td>
                        <StatusBadge domain="user" value={p.status} size="sm" />
                      </td>
                      <td>
                        <AccessCell person={p} />
                      </td>
                      <td className="crm-muted">{p.lastLoginAt ? <StackedWhen value={p.lastLoginAt} /> : 'Never'}</td>
                      <td className="crm-center">
                        <div className="crm-acc__actions">
                          <Button size="sm" variant="primary" icon={p.restrictions.active ? <PencilSquare aria-hidden="true" /> : <Lock aria-hidden="true" />} onClick={() => setDialog({ type: 'restrict', person: p })}>
                            {p.restrictions.active ? 'Edit restrictions' : 'Restrict'}
                          </Button>
                          <Dropdown align="end" drop="up">
                            <Dropdown.Toggle size="sm" variant="outline-secondary" className="crm-more-toggle" aria-label={`More actions for ${p.name}`}>
                              <ThreeDots aria-hidden="true" />
                            </Dropdown.Toggle>
                            <FloatingMenu>
                              {p.restrictions.active ? <Dropdown.Item onClick={() => setDialog({ type: 'lift', person: p })}>Lift restrictions</Dropdown.Item> : null}
                              <Dropdown.Item onClick={() => setDialog({ type: 'signout', person: p })}>Sign out everywhere</Dropdown.Item>
                              <Dropdown.Item onClick={() => setDialog({ type: 'password', person: p })}>Reset password</Dropdown.Item>
                              <Dropdown.Item
                                className={p.status === 'active' ? 'crm-danger' : undefined}
                                onClick={() => setDialog({ type: p.status === 'active' ? 'suspend' : 'activate', person: p })}
                              >
                                {p.status === 'active' ? 'Suspend' : 'Activate'}
                              </Dropdown.Item>
                            </FloatingMenu>
                          </Dropdown>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </div>
          )}
        </>
      )}

      {dialog?.type === 'restrict' ? (
        <RestrictModal
          person={person}
          groups={modules.data.data}
          onClose={() => setDialog(null)}
          onSubmit={async (body) => {
            await restrict.mutateAsync({ id: person.id, body });
            setDialog(null);
            show(`${person.name} is now restricted.`);
          }}
        />
      ) : null}
      {dialog?.type === 'lift' ? (
        <ConfirmDialog
          title={`Lift restrictions on ${person.name}?`}
          description="They get back everything their role allows, immediately."
          confirmText="Lift restrictions"
          onClose={() => setDialog(null)}
          onConfirm={() => run(lift.mutateAsync(person.id), `Restrictions on ${person.name} lifted.`)}
        />
      ) : null}
      {dialog?.type === 'signout' ? (
        <ConfirmDialog
          title={`Sign ${person.name} out everywhere?`}
          description="All their sessions end now. They can sign in again."
          confirmText="Sign out"
          onClose={() => setDialog(null)}
          onConfirm={() => run(signOut.mutateAsync(person.id), `${person.name} was signed out everywhere.`)}
        />
      ) : null}
      {dialog?.type === 'suspend' ? (
        <ConfirmDialog
          danger
          title={`Suspend ${person.name}?`}
          description="They are signed out everywhere and cannot sign in until you activate the account again."
          confirmText="Suspend"
          onClose={() => setDialog(null)}
          onConfirm={() => run(setStatus.mutateAsync({ id: person.id, status: 'inactive' }), `${person.name} was suspended.`)}
        />
      ) : null}
      {dialog?.type === 'activate' ? (
        <ConfirmDialog
          title={`Activate ${person.name}?`}
          confirmText="Activate"
          onClose={() => setDialog(null)}
          onConfirm={() => run(setStatus.mutateAsync({ id: person.id, status: 'active' }), `${person.name} was activated.`)}
        />
      ) : null}
      {dialog?.type === 'password' ? (
        <ResetPasswordModal
          user={person}
          onClose={() => setDialog(null)}
          onSubmit={async (password) => {
            await resetPassword.mutateAsync({ id: person.id, password });
            setDialog(null);
            show(`Password reset for ${person.name}. Their sessions ended.`);
          }}
        />
      ) : null}
    </div>
  );
}
