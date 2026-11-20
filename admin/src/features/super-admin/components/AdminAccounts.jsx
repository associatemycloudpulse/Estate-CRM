import { useState } from 'react';
import Table from 'react-bootstrap/Table';
import { useMutation } from '@tanstack/react-query';
import { Button, ConfirmDialog, EmptyState, ErrorState, LoadingSkeleton, StatusBadge } from '@/components/ui';
import { RestrictModal } from '@/features/super-admin/components/RestrictModal';
import { useLiftRestrictions, useRestrictUser, useSuperAdmins, useSuperModules } from '@/features/super-admin/hooks/useSuperAdmin';
import { ResetPasswordModal } from '@/features/users/components/ResetPasswordModal';
import { usersApi } from '@/features/users/api/users.api';
import { useResetUserPassword, useSetUserStatus } from '@/features/users/hooks/useUsers';
import { useNotice } from '@/hooks/useNotice';
import { formatDate } from '@/lib/utils/format';

/** One line saying how limited a person is. */
export function accessLabel(restrictions) {
  if (!restrictions?.active) return 'Full access';
  const parts = [];
  if (restrictions.readOnly) parts.push('Read-only');
  if (restrictions.deniedPermissions.length) parts.push(`${restrictions.deniedPermissions.length} denied`);
  return parts.join(' · ');
}

/**
 * Admin accounts (and anyone else carrying a restriction). The Super Admin can restrict or lift restrictions, switch an
 * account off, end its sessions and reset its password.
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

  if (admins.isLoading || modules.isLoading) return <LoadingSkeleton variant="table" count={4} columns={5} label="Loading admins" />;
  if (admins.isError || modules.isError) return <ErrorState onRetry={() => { admins.refetch(); modules.refetch(); }} />;

  const people = admins.data.data;
  const person = dialog?.person;
  return (
    <div className="crm-stack">
      <p className="crm-muted crm-flush">
        Restrictions apply to a person on their very next request, without signing them out. You can restrict Admins and any other staff; a Super Admin can never be restricted.
      </p>
      {people.length === 0 ? (
        <EmptyState title="No Admin accounts" description="Admin accounts and restricted people will be listed here." />
      ) : (
        <div className="table-responsive">
          <Table hover className="crm-table crm-table--scroll" aria-label="Admin accounts">
            <thead>
              <tr>
                <th scope="col">Account</th>
                <th scope="col">Role</th>
                <th scope="col">Status</th>
                <th scope="col">Access</th>
                <th scope="col">Last sign-in</th>
                <th scope="col" className="crm-end">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody>
              {people.map((p) => (
                <tr key={p.id}>
                  <td>
                    <span className="crm-strong">{p.name}</span>
                    <div className="crm-small crm-muted">{p.email}</div>
                  </td>
                  <td>{p.roleName}</td>
                  <td>
                    <StatusBadge domain="user" value={p.status} size="sm" />
                  </td>
                  <td>
                    {p.restrictions.active ? (
                      <>
                        <StatusBadge tone="warning" size="sm" dot={false}>
                          {accessLabel(p.restrictions)}
                        </StatusBadge>
                        {p.restrictions.reason ? <div className="crm-small crm-muted">{p.restrictions.reason}</div> : null}
                      </>
                    ) : (
                      <span className="crm-muted">Full access</span>
                    )}
                  </td>
                  <td className="crm-muted">{p.lastLoginAt ? formatDate(p.lastLoginAt) : 'Never'}</td>
                  <td className="crm-end">
                    <div className="crm-cluster crm-cluster--inline">
                      <Button size="sm" onClick={() => setDialog({ type: 'restrict', person: p })}>
                        {p.restrictions.active ? 'Edit restrictions' : 'Restrict'}
                      </Button>
                      {p.restrictions.active ? (
                        <Button size="sm" onClick={() => setDialog({ type: 'lift', person: p })}>
                          Lift restrictions
                        </Button>
                      ) : null}
                      <Button size="sm" onClick={() => setDialog({ type: 'signout', person: p })}>
                        Sign out everywhere
                      </Button>
                      <Button size="sm" onClick={() => setDialog({ type: 'password', person: p })}>
                        Reset password
                      </Button>
                      <Button
                        size="sm"
                        variant={p.status === 'active' ? 'danger-outline' : 'default'}
                        onClick={() => setDialog({ type: p.status === 'active' ? 'suspend' : 'activate', person: p })}
                      >
                        {p.status === 'active' ? 'Suspend' : 'Activate'}
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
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
