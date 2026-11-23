import { useState } from 'react';
import Form from 'react-bootstrap/Form';
import { PasswordInput } from '@/components/forms/PasswordInput';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { FormField } from '@/components/forms/FormField';
import { ROUTES } from '@/constants/routePaths';
import { resetPassword } from '@/lib/auth/session';

const PASSWORD_HELP = 'At least 8 characters with a letter and a number.';
const passwordOk = (v) => v.length >= 8 && /[A-Za-z]/.test(v) && /\d/.test(v);

/** Opened from the emailed link (`?token=`). A link works once; an old or used one shows a clear way forward. */
export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const token = params.get('token') || '';
  const [values, setValues] = useState({ password: '', confirm: '' });
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const set = (key) => (event) => {
    setValues((v) => ({ ...v, [key]: event.target.value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
  };

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    // Same rule the server enforces, so the person sees what is wrong before anything is sent.
    const found = {};
    if (!values.password.trim()) found.password = 'Enter a new password';
    else if (!passwordOk(values.password)) found.password = PASSWORD_HELP;
    if (values.confirm !== values.password) found.confirm = 'The passwords do not match';
    setErrors(found);
    if (Object.keys(found).length) return;
    setLoading(true);
    try {
      await resetPassword({ token, password: values.password });
      navigate(ROUTES.login, { replace: true, state: { notice: 'Password updated. Sign in with your new password.' } });
    } catch (err) {
      setError(
        err.code === 'INVALID_TOKEN'
          ? 'This reset link is invalid, has already been used, or has expired. Request a new one.'
          : err.message || 'Could not reset password',
      );
    } finally {
      setLoading(false);
    }
  }

  if (!token) {
    return (
      <div className="crm-stack">
        <h2>Reset link missing</h2>
        <p className="crm-muted crm-flush">Open the link from your reset email, or request a new one.</p>
        <Link to={ROUTES.forgotPassword}>Request a new link</Link>
        <Link to={ROUTES.login} className="crm-small">
          Back to sign in
        </Link>
      </div>
    );
  }

  return (
    <Form onSubmit={handleSubmit} className="crm-stack" noValidate>
      <h2>Choose a new password</h2>
      <FormField label="New password" required error={errors.password} help={PASSWORD_HELP}>
        <PasswordInput autoComplete="new-password" value={values.password} onChange={set('password')} />
      </FormField>
      <FormField label="Confirm new password" required error={errors.confirm}>
        <PasswordInput autoComplete="new-password" value={values.confirm} onChange={set('confirm')} />
      </FormField>
      {error ? (
        <div className="crm-danger" role="alert">
          {error}{' '}
          {error.includes('Request a new one') ? <Link to={ROUTES.forgotPassword}>Request a new link</Link> : null}
        </div>
      ) : null}
      <Button type="submit" variant="primary" loading={loading}>
        Update password
      </Button>
      <Link to={ROUTES.login} className="crm-small">
        Back to sign in
      </Link>
    </Form>
  );
}
