import { useState } from 'react';
import Card from 'react-bootstrap/Card';
import { useParams } from 'react-router-dom';
import { Button, ErrorState, LoadingSkeleton, Modal, NoticeBanner, PageHeader, StatusBadge } from '@/components/ui';
import { useRoles } from '@/features/roles/hooks/useRoles';
import { useTeams } from '@/features/teams/hooks/useTeams';
import { LoginHistoryPanel, SessionsPanel } from '@/features/auth/components/SessionsPanel';
import { ResetPasswordModal } from '@/features/users/components/ResetPasswordModal';
import { DeactivateAgentModal } from '@/features/agents/components/DeactivateAgentModal';
import { UserFormModal, toUserPayload } from '@/features/users/components/UserFormModal';
import { useResetUserPassword, useSendUserVerification, useSetUserStatus, useUpdateUser, useUser } from '@/features/users/hooks/useUsers';
import { useNotice } from '@/hooks/useNotice';
import { can, canAny } from '@/lib/permissions/can';
import { formatDate } from '@/lib/utils/format';
import { useAuthStore } from '@/store/auth.store';

function Field({ label, children }) {
  return (
    <div className="crm-field-row">
      <dt className="crm-small crm-muted crm-normal">{label}</dt>
      <dd className="crm-flush">{children || '—'}</dd>
    </div>
  );
}

/** One user: details, role/team edit, password reset and (de)activation. You cannot change your own status. */
export function UserDetailPage() {
  const { userId } = useParams();
  const permissions = useAuthStore((s) => s.permissions);
  const me = useAuthStore((s) => s.user);
  const canManage = can(permissions, 'user:manage');

  const user = useUser(userId);
  const roles = useRoles({ enabled: canAny(permissions, ['user:manage', 'role:view']) });
  const teams = useTeams({ limit: 100 }, { enabled: canAny(permissions, ['user:manage', 'team:view']) });
  const updateUser = useUpdateUser();
  const setStatus = useSetUserStatus();
  const resetPassword = useResetUserPassword();
  const sendVerification = useSendUserVerification();

  const [dialog, setDialog] = useState(null); // 'edit' | 'password' | 'status'
  const { notice, show, clear } = useNotice();

  if (user.isLoading) return <LoadingSkeleton count={5} label="Loading user" />;
  if (user.isError) {
    return (
      <ErrorState
        kind={user.error?.status === 403 ? 'forbidden' : 'error'}
        title={user.error?.status === 404 ? 'User not found' : undefined}
        description={user.error?.status === 404 ? 'This user does not exist or belongs to another company.' : undefined}
        onRetry={user.error?.status === 404 ? undefined : () => user.refetch()}
      />
    );
  }

  const u = user.data.data;
  const isSelf = me?.id === u.id;
  const activating = u.status !== 'active';
  // A Super Admin's account can only be changed by another Super Admin.
  const protectedTarget = u.roleKey === 'super_admin' && me?.roleKey !== 'super_admin';

  async function handleEdit(values) {
    await updateUser.mutateAsync({ id: u.id, body: toUserPayload(values, 'edit') });
    setDialog(null);
    show('User updated.');
  }

  async function handleStatus() {
    try {
      await setStatus.mutateAsync({ id: u.id, status: 'active' });
      show('User activated.');
    } catch (error) {
      show(error.message, 'danger');
    }
    setDialog(null);
  }

  async function handleSendVerification() {
    try {
      const res = await sendVerification.mutateAsync(u.id);
      show(res.data.sent ? `Verification email sent to ${u.email}.` : 'Email is not set up on this server yet, so nothing was sent.', res.data.sent ? 'success' : 'warning');
    } catch (error) {
      show(error.message, 'danger');
    }
  }

  async function handleReset(password) {
    await resetPassword.mutateAsync({ id: u.id, password });
    setDialog(null);
    show('Password reset. The user has been signed out everywhere.');
  }

  return (
    <div className="crm-stack crm-stack--lg">
      <PageHeader
        title={u.name}
        subtitle={u.email}
        titleExtra={<StatusBadge domain="user" value={u.status} />}
        actions={
          canManage && !protectedTarget ? (
            <>
              <Button onClick={() => setDialog('edit')}>Edit</Button>
              <Button onClick={() => setDialog('password')}>Reset password</Button>
              {u.emailVerifiedAt ? null : (
                <Button onClick={handleSendVerification} loading={sendVerification.isPending}>
                  Send verification email
                </Button>
              )}
              {!isSelf ? (
                <Button variant={activating ? 'primary' : 'danger-outline'} onClick={() => setDialog('status')}>
                  {activating ? 'Activate' : 'Deactivate'}
                </Button>
              ) : null}
            </>
          ) : null
        }
      />
      <NoticeBanner notice={notice} onClose={clear} />

      <Card body>
        <dl className="crm-fields crm-flush">
          <Field label="Role">{u.roleName}</Field>
          <Field label="Team">{u.teamName}</Field>
          <Field label="Phone">{u.phone}</Field>
          <Field label="Email verified">{u.emailVerifiedAt ? formatDate(u.emailVerifiedAt) : 'Not verified'}</Field>
          <Field label="Last login">{u.lastLoginAt ? formatDate(u.lastLoginAt) : 'Never'}</Field>
          <Field label="Created">{formatDate(u.createdAt)}</Field>
        </dl>
      </Card>

      {canManage ? (
        <div className="crm-grid crm-grid--lg">
          <div className="crm-col-lg-6">
            <SessionsPanel userId={u.id} onMessage={show} />
          </div>
          <div className="crm-col-lg-6">
            <LoginHistoryPanel userId={u.id} />
          </div>
        </div>
      ) : null}

      {dialog === 'edit' ? (
        <UserFormModal
          mode="edit"
          user={u}
          roles={roles.data?.data ?? []}
          teams={teams.data?.data ?? []}
          onClose={() => setDialog(null)}
          onSubmit={handleEdit}
        />
      ) : null}
      {dialog === 'password' ? (
        <ResetPasswordModal user={u} onClose={() => setDialog(null)} onSubmit={handleReset} />
      ) : null}
      {dialog === 'status' && !activating ? (
        <DeactivateAgentModal
          user={u}
          onClose={() => setDialog(null)}
          onSubmit={async (options) => {
            const res = await setStatus.mutateAsync({ id: u.id, status: 'inactive', ...options });
            setDialog(null);
            const moved = res?.data?.movedFollowUps;
            const clashes = res?.data?.followUpClashes;
            if (clashes) show(`User deactivated. ${moved} follow-up(s) moved. ${clashes} of them duplicate another open task, please review.`, 'warning');
            else show(moved ? `User deactivated. ${moved} follow-up(s) moved.` : 'User deactivated and signed out everywhere.');
          }}
        />
      ) : null}
      {dialog === 'status' && activating ? (
        <Modal
          open
          title={`Activate ${u.name}?`}
          description="They will be able to sign in again."
          onClose={() => setDialog(null)}
          onSubmit={handleStatus}
          submitText="Activate"
        />
      ) : null}
    </div>
  );
}
