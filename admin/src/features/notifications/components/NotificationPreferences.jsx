import { useState } from 'react';
import Card from 'react-bootstrap/Card';
import Form from 'react-bootstrap/Form';
import { ErrorState, LoadingSkeleton } from '@/components/ui';
import { useNotificationPreferences, useUpdateNotificationPreferences } from '@/features/notifications/hooks/useNotifications';

/**
 * Which in-app notifications the person receives, one switch per kind. A change is saved as soon as it is made.
 * "Access and system notices" is always on and shown as locked, so nobody misses a change to their own access.
 */
export function NotificationPreferences() {
  const prefs = useNotificationPreferences();
  const update = useUpdateNotificationPreferences();
  const [error, setError] = useState('');
  const [pending, setPending] = useState(null);

  async function toggle(group, enabled) {
    setError('');
    setPending(group.key);
    try {
      await update.mutateAsync({ [group.key]: enabled });
    } catch (e) {
      setError(e.message);
    } finally {
      setPending(null);
    }
  }

  let body;
  if (prefs.isLoading) body = <LoadingSkeleton count={3} label="Loading notification settings" />;
  else if (prefs.isError) body = <ErrorState compact onRetry={() => prefs.refetch()} retrying={prefs.isFetching} />;
  else {
    body = (
      <div className="crm-stack crm-stack--sm">
        {prefs.data.data.map((group) => (
          <Form.Check
            key={group.key}
            type="switch"
            id={`pref-${group.key}`}
            label={group.locked ? `${group.label} (always on)` : group.label}
            checked={group.enabled}
            disabled={group.locked || pending === group.key}
            onChange={(e) => toggle(group, e.target.checked)}
          />
        ))}
      </div>
    );
  }

  return (
    <Card body className="crm-stack" data-testid="notification-preferences">
      <h2 className="crm-card-title">Notifications</h2>
      <p className="crm-small crm-muted crm-flush">Choose which in-app notifications you receive. Changes are saved straight away and only affect you.</p>
      {error ? (
        <div className="alert alert-danger crm-alert-tight crm-flush" role="alert">
          {error}
        </div>
      ) : null}
      {body}
    </Card>
  );
}
