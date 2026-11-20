import { useState } from 'react';
import Card from 'react-bootstrap/Card';
import { Button, ConfirmDialog, EmptyState, ErrorState, LoadingSkeleton, StatusBadge } from '@/components/ui';
import { useLoginHistory, useRevokeAllSessions, useRevokeSession, useSessions } from '@/features/auth/hooks/useSessions';
import { logout } from '@/lib/auth/session';
import { formatDate } from '@/lib/utils/format';
import './SessionsPanel.css';

const VISIBLE = 8; // long lists (many old sign-ins) start collapsed

const OUTCOMES = {
  ok: { label: 'Signed in', tone: 'success' },
  invalid_credentials: { label: 'Wrong password', tone: 'danger' },
  locked: { label: 'Account locked', tone: 'warning' },
  inactive: { label: 'Account inactive', tone: 'warning' },
  company_suspended: { label: 'Company suspended', tone: 'warning' },
};

/**
 * Where a user is signed in. Without `userId` it shows the signed-in user's own sessions (with "Sign out other
 * devices"); with `userId` an administrator sees another user's sessions (with "Sign out everywhere").
 * Signing out the session you are using ends your own session, so that case also clears the local sign-in.
 */
export function SessionsPanel({ userId, onMessage }) {
  const sessions = useSessions(userId);
  const revoke = useRevokeSession(userId);
  const revokeAll = useRevokeAllSessions(userId);
  const [dialog, setDialog] = useState(null); // { type: 'one', session } | { type: 'all' }
  const [showAll, setShowAll] = useState(false);
  const list = sessions.data?.data ?? [];
  const visible = showAll ? list : list.slice(0, VISIBLE);
  const others = list.filter((s) => !s.current);
  const own = !userId;

  async function confirmOne(session) {
    await revoke.mutateAsync(session.id);
    if (session.current) {
      await logout();
      return;
    }
    onMessage?.('Device signed out.');
  }

  async function confirmAll() {
    const res = await revokeAll.mutateAsync();
    const n = res?.data?.ended ?? 0;
    onMessage?.(n === 1 ? 'Signed out 1 device.' : `Signed out ${n} devices.`);
  }

  return (
    <Card body className="crm-stack">
      <div className="crm-sessions__head">
        <h2 className="crm-card-title">Active sessions</h2>
        {(own ? others.length > 0 : list.length > 0) ? (
          <Button size="sm" variant="danger-outline" onClick={() => setDialog({ type: 'all' })}>
            {own ? 'Sign out other devices' : 'Sign out everywhere'}
          </Button>
        ) : null}
      </div>

      {sessions.isLoading ? <LoadingSkeleton count={2} /> : null}
      {sessions.isError ? <ErrorState compact onRetry={() => sessions.refetch()} retrying={sessions.isFetching} /> : null}
      {sessions.isSuccess && list.length === 0 ? <EmptyState compact title="No active sessions" /> : null}

      {list.length > 0 ? (
        <ul className="crm-sessions">
          {visible.map((s) => (
            <li key={s.id} className="crm-sessions__row">
              <div className="crm-sessions__main">
                <span className="crm-strong">{s.device}</span>
                {s.current ? (
                  <StatusBadge tone="success" size="sm" dot={false}>
                    This device
                  </StatusBadge>
                ) : null}
                <span className="crm-small crm-muted crm-sessions__meta">
                  {s.ip ? `${s.ip} · ` : ''}Signed in {formatDate(s.signedInAt)} · Last active {formatDate(s.lastActiveAt)}
                </span>
              </div>
              <Button size="sm" onClick={() => setDialog({ type: 'one', session: s })}>
                {s.current ? 'Sign out' : 'Revoke'}
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      {list.length > VISIBLE ? (
        <div>
          <Button size="sm" onClick={() => setShowAll((v) => !v)}>
            {showAll ? 'Show fewer' : `Show all ${list.length} sessions`}
          </Button>
        </div>
      ) : null}

      {dialog?.type === 'one' ? (
        <ConfirmDialog
          title={dialog.session.current ? 'Sign out of this device?' : `Sign out ${dialog.session.device}?`}
          description={
            dialog.session.current
              ? 'You will be signed out and asked to sign in again.'
              : 'That device is signed out immediately and has to sign in again.'
          }
          confirmText={dialog.session.current ? 'Sign out' : 'Revoke'}
          danger
          onConfirm={() => confirmOne(dialog.session)}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog?.type === 'all' ? (
        <ConfirmDialog
          title={own ? 'Sign out all other devices?' : 'Sign this user out everywhere?'}
          description={own ? 'This device stays signed in. Every other device has to sign in again.' : 'Every device of this user is signed out immediately.'}
          confirmText="Sign out"
          danger
          onConfirm={confirmAll}
          onClose={() => setDialog(null)}
        />
      ) : null}
    </Card>
  );
}

/** Recent sign-in attempts (successful and failed) for the signed-in user, or for `userId` when an administrator looks. */
export function LoginHistoryPanel({ userId }) {
  const history = useLoginHistory(userId);
  const rows = history.data?.data ?? [];

  return (
    <Card body className="crm-stack">
      <h2 className="crm-card-title">Sign-in history</h2>
      {history.isLoading ? <LoadingSkeleton count={3} /> : null}
      {history.isError ? <ErrorState compact onRetry={() => history.refetch()} retrying={history.isFetching} /> : null}
      {history.isSuccess && rows.length === 0 ? <EmptyState compact title="No sign-ins recorded yet" /> : null}
      {rows.length > 0 ? (
        <div className="crm-sessions__scroll" tabIndex={0} aria-label="Sign-in history list">
          <ul className="crm-sessions">
            {rows.map((r) => {
              const outcome = OUTCOMES[r.outcome] ?? { label: r.outcome, tone: 'neutral' };
              return (
                <li key={r.id} className="crm-sessions__row">
                  <div className="crm-sessions__main">
                    <StatusBadge tone={outcome.tone} size="sm" dot={false}>
                      {outcome.label}
                    </StatusBadge>
                    <span>{r.device ?? 'Unknown device'}</span>
                    <span className="crm-small crm-muted crm-sessions__meta">
                      {r.ip ? `${r.ip} · ` : ''}
                      {formatDate(r.at)}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </Card>
  );
}
