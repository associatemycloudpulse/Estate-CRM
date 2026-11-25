import { useRef, useState } from 'react';
import Card from 'react-bootstrap/Card';
import Form from 'react-bootstrap/Form';
import { Button, ErrorState, LoadingSkeleton } from '@/components/ui';
import { useNotificationPreferences } from '@/features/notifications/hooks/useNotifications';
import { useCompanyLogo, useLogoActions } from '@/features/settings/hooks/useSettings';
import { useNotice } from '@/hooks/useNotice';
import './SettingsEditors.css';

const LOGO_TYPES = ['png', 'jpg', 'jpeg', 'webp'];
const LOGO_MAX_BYTES = 5 * 1024 * 1024;

/** The company logo: shown in the sidebar for everyone, kept in private storage, replaced by uploading again. */
export function CompanyLogoCard({ canManage }) {
  const logo = useCompanyLogo();
  const { upload, remove } = useLogoActions();
  const input = useRef(null);
  const [error, setError] = useState('');
  const { show } = useNotice();

  async function pick(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    setError('');
    if (!file) return;
    const ext = file.name.split('.').pop().toLowerCase();
    if (!LOGO_TYPES.includes(ext)) return setError(`Use a ${LOGO_TYPES.join(', ')} image.`);
    if (file.size > LOGO_MAX_BYTES) return setError('The logo must be smaller than 5 MB.');
    try {
      await upload.mutateAsync(file);
      show('Logo updated.');
    } catch (err) {
      setError(err.message);
    }
  }

  async function clear() {
    setError('');
    try {
      await remove.mutateAsync();
      show('Logo removed.');
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <Card body className="crm-stack">
      <h2 className="crm-card-title crm-flush">Company logo</h2>
      <div className="crm-cluster crm-logo-card">
        <div className="crm-logo-card__preview" aria-live="polite">
          {logo.isLoading ? <span className="crm-small crm-muted">Loading…</span> : logo.data ? <img src={logo.data} alt="Company logo" /> : <span className="crm-small crm-muted">No logo yet</span>}
        </div>
        {canManage ? (
          <div className="crm-stack crm-stack--sm">
            <input ref={input} type="file" accept=".png,.jpg,.jpeg,.webp" className="visually-hidden" aria-label="Upload company logo" onChange={pick} />
            <div className="crm-cluster">
              <Button size="sm" loading={upload.isPending} onClick={() => input.current?.click()}>
                {logo.data ? 'Replace logo' : 'Upload logo'}
              </Button>
              {logo.data ? (
                <Button size="sm" variant="danger-outline" loading={remove.isPending} onClick={clear}>
                  Remove
                </Button>
              ) : null}
            </div>
            <span className="crm-small crm-muted">PNG, JPG or WebP, up to 5 MB. It is stored privately and shown only to signed-in staff.</span>
          </div>
        ) : null}
      </div>
      {error ? (
        <div className="alert alert-danger crm-alert-tight crm-flush" role="alert">
          {error}
        </div>
      ) : null}
    </Card>
  );
}

/**
 * Which notification groups are off for people who have not chosen for themselves. A person's own choice (on their profile)
 * always wins; groups marked locked cannot be switched off.
 */
export function NotificationDefaultsCard({ settings, canManage, onSave }) {
  const groups = useNotificationPreferences();
  const initial = settings.notificationDefaults?.disabledGroups ?? [];
  const [off, setOff] = useState(() => new Set(initial));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const dirty = JSON.stringify([...off].sort()) !== JSON.stringify([...initial].sort());

  async function save() {
    setSaving(true);
    setError('');
    try {
      await onSave({ notificationDefaults: { disabledGroups: [...off] } });
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  const toggle = (key) =>
    setOff((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  return (
    <Card body className="crm-stack">
      <h2 className="crm-card-title crm-flush">Notification defaults</h2>
      <p className="crm-muted crm-flush">Switch off the kinds of notification that people should not get unless they turn them on themselves.</p>
      {groups.isLoading ? (
        <LoadingSkeleton label="Loading notification groups" />
      ) : groups.isError ? (
        <ErrorState onRetry={() => groups.refetch()} />
      ) : (
        <div className="crm-grid" role="group" aria-label="Notification groups">
          {groups.data.data.map((g) => (
            <div key={g.key} className="crm-col-sm-6 crm-col-lg-4">
              <Form.Check
                type="switch"
                id={`notify-default-${g.key}`}
                label={g.label}
                checked={g.locked || !off.has(g.key)}
                disabled={!canManage || g.locked}
                onChange={() => toggle(g.key)}
              />
            </div>
          ))}
        </div>
      )}
      {error ? (
        <div className="alert alert-danger crm-alert-tight crm-flush" role="alert">
          {error}
        </div>
      ) : null}
      {canManage ? (
        <div className="crm-form-actions">
          <Button onClick={() => { setOff(new Set(initial)); setError(''); }} disabled={saving || !dirty}>
            Cancel
          </Button>
          <Button variant="primary" onClick={save} loading={saving} disabled={!dirty}>
            Save defaults
          </Button>
        </div>
      ) : null}
    </Card>
  );
}
