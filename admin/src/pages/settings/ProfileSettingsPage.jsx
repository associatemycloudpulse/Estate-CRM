import { useEffect, useRef, useState } from 'react';
import { Envelope, PersonVcard, Person, Save, Telephone } from 'react-bootstrap-icons';
import Card from 'react-bootstrap/Card';
import Form from 'react-bootstrap/Form';
import { PasswordInput } from '@/components/forms/PasswordInput';
import { Button, FormField, NoticeBanner, PageHeader } from '@/components/ui';
import { authApi } from '@/features/auth/api/auth.api';
import { ProfilePhotoCard } from '@/features/auth/components/ProfilePhotoCard';
import { NotificationPreferences } from '@/features/notifications/components/NotificationPreferences';
import { LoginHistoryPanel, SessionsPanel } from '@/features/auth/components/SessionsPanel';
import { useNotice } from '@/hooks/useNotice';
import './ProfileSettingsPage.css';
import { fieldErrorsFromApi } from '@/lib/api/query';
import { logout } from '@/lib/auth/session';
import { useAuthStore } from '@/store/auth.store';

const PASSWORD_HELP = 'At least 8 characters with a letter and a number.';
const passwordOk = (v) => v.length >= 8 && /[A-Za-z]/.test(v) && /\d/.test(v);

function ProfileForm({ user, onSaved }) {
  const [values, setValues] = useState({ name: user.name ?? '', phone: user.phone ?? '' });
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const set = (key) => (e) => setValues((v) => ({ ...v, [key]: e.target.value }));

  async function handleSubmit(event) {
    event.preventDefault();
    const found = {};
    if (values.name.trim().length < 2) found.name = 'Enter at least 2 characters';
    if (values.phone.trim() && !/^[+\d][\d\s()-]{6,19}$/.test(values.phone.trim())) found.phone = 'Enter a valid phone number';
    setErrors(found);
    if (Object.keys(found).length) return;
    setSaving(true);
    try {
      const res = await authApi.updateProfile({ name: values.name.trim(), phone: values.phone.trim() || null });
      onSaved(res.data.user);
    } catch (error) {
      setErrors(fieldErrorsFromApi(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card body>
      <Form onSubmit={handleSubmit} noValidate className="crm-stack">
        <h2 className="crm-card-title crm-card-title--icon">
          <span className="crm-card-title__icon">
            <PersonVcard aria-hidden />
          </span>
          Your details
        </h2>
        {errors._form ? (
          <div className="alert alert-danger crm-flush" role="alert">
            {errors._form}
          </div>
        ) : null}
        <div className="crm-profile-fields">
          <FormField label="Full name" required error={errors.name} className="crm-form-field--flush">
            {(controlProps, { status }) => (
              <div className="crm-input-icon">
                <Person aria-hidden />
                <Form.Control {...controlProps} className={status === 'error' ? 'is-invalid' : undefined} value={values.name} onChange={set('name')} />
              </div>
            )}
          </FormField>
          <FormField label="Email" help="Contact an administrator to change your email." className="crm-form-field--flush">
            {(controlProps) => (
              <div className="crm-input-icon">
                <Envelope aria-hidden />
                <Form.Control {...controlProps} value={user.email ?? ''} readOnly disabled />
              </div>
            )}
          </FormField>
          <FormField label="Phone" optional error={errors.phone} className="crm-form-field--flush">
            {(controlProps, { status }) => (
              <div className="crm-input-icon">
                <Telephone aria-hidden />
                <Form.Control {...controlProps} className={status === 'error' ? 'is-invalid' : undefined} value={values.phone} onChange={set('phone')} inputMode="tel" />
              </div>
            )}
          </FormField>
        </div>
        <div className="crm-form-actions">
          <Button type="submit" variant="primary" icon={<Save aria-hidden />} loading={saving}>
            Save changes
          </Button>
        </div>
      </Form>
    </Card>
  );
}

function PasswordForm({ onChanged }) {
  const [values, setValues] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const set = (key) => (e) => setValues((v) => ({ ...v, [key]: e.target.value }));

  async function handleSubmit(event) {
    event.preventDefault();
    const found = {};
    if (!values.currentPassword) found.currentPassword = 'Enter your current password';
    if (!passwordOk(values.newPassword)) found.newPassword = PASSWORD_HELP;
    if (values.confirm !== values.newPassword) found.confirm = 'The passwords do not match';
    setErrors(found);
    if (Object.keys(found).length) return;
    setSaving(true);
    try {
      await authApi.changePassword({ currentPassword: values.currentPassword, newPassword: values.newPassword });
      onChanged();
    } catch (error) {
      setErrors(fieldErrorsFromApi(error));
      setSaving(false);
    }
  }

  return (
    <Card body>
      <Form onSubmit={handleSubmit} noValidate className="crm-stack">
        <h2 className="crm-card-title">Change password</h2>
        {errors._form ? (
          <div className="alert alert-danger crm-flush" role="alert">
            {errors._form}
          </div>
        ) : null}
        <FormField label="Current password" required error={errors.currentPassword} className="crm-form-field--flush">
          <PasswordInput value={values.currentPassword} onChange={set('currentPassword')} autoComplete="current-password" />
        </FormField>
        <FormField label="New password" required error={errors.newPassword} help={PASSWORD_HELP} className="crm-form-field--flush">
          <PasswordInput value={values.newPassword} onChange={set('newPassword')} autoComplete="new-password" />
        </FormField>
        <FormField label="Confirm new password" required error={errors.confirm} className="crm-form-field--flush">
          <PasswordInput value={values.confirm} onChange={set('confirm')} autoComplete="new-password" />
        </FormField>
        <p className="crm-small crm-muted crm-flush">You will be signed out everywhere and asked to sign in again.</p>
        <div className="crm-form-actions">
          <Button type="submit" variant="primary" loading={saving}>
            Change password
          </Button>
        </div>
      </Form>
    </Card>
  );
}

const NOT_SENT = 'Email is not set up on this server yet, so nothing was sent. Ask your administrator to configure it.';

/** Shown while the user's email address is unverified. `onVerified` runs when the server says it already is. */
function VerifyEmailBanner({ onMessage, onVerified }) {
  const [sending, setSending] = useState(false);

  async function resend() {
    setSending(true);
    try {
      const res = await authApi.resendVerification();
      onMessage(res.data.sent ? 'Verification email sent. Check your inbox.' : NOT_SENT);
    } catch (error) {
      if (error.code === 'ALREADY_VERIFIED') onVerified();
      else onMessage(error.message || 'Could not send the email', 'danger');
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="alert alert-warning crm-cluster crm-flush" role="status">
      <span>Your email address is not verified yet. Check your inbox for the link, or ask for a new one.</span>
      <Button size="sm" onClick={resend} loading={sending}>
        Resend email
      </Button>
    </div>
  );
}

/** The signed-in user's own profile. Changing the password signs the user out everywhere (the API revokes all sessions). */
export function ProfileSettingsPage() {
  const user = useAuthStore((s) => s.user);
  const permissions = useAuthStore((s) => s.permissions);
  const { notice, show, clear } = useNotice();
  const timer = useRef(null);

  useEffect(() => () => clearTimeout(timer.current), []);

  if (!user) return null;

  function handleSaved(next) {
    useAuthStore.getState().setSession({ user: { ...user, ...next }, permissions });
    show('Profile updated.');
  }

  function handlePasswordChanged() {
    show('Password changed. Signing you out…');
    timer.current = setTimeout(() => logout(), 1500);
  }

  return (
    <div className="crm-stack crm-stack--lg">
      <PageHeader title="My profile" subtitle="Your details, password, and where you are signed in." />
      <NoticeBanner notice={notice} onClose={clear} />
      {user.emailVerifiedAt ? null : (
        <VerifyEmailBanner
          onMessage={show}
          onVerified={() => useAuthStore.getState().setSession({ user: { ...user, emailVerifiedAt: new Date().toISOString() }, permissions })}
        />
      )}
      {/* Three rows of two cards, side by side from the large breakpoint: photo | password, details | notifications, sessions | history. */}
      <div className="crm-profile-grid">
        <ProfilePhotoCard user={user} onMessage={show} />
        <PasswordForm onChanged={handlePasswordChanged} />
        <ProfileForm user={user} onSaved={handleSaved} />
        <NotificationPreferences />
        <SessionsPanel onMessage={show} />
        <LoginHistoryPanel />
      </div>
    </div>
  );
}
