import { useState } from 'react';
import Form from 'react-bootstrap/Form';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { FormField } from '@/components/forms/FormField';
import { PasswordInput } from '@/components/forms/PasswordInput';
import { ROUTES } from '@/constants/routePaths';
import { login } from '@/lib/auth/session';
import { safeReturnPath } from '@/lib/permissions/returnPath';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [loading, setLoading] = useState(false);

  // The browser's own "Please fill out this field" bubble is not used: problems are shown under the field, in the app's style.
  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    const found = {};
    if (!email.trim()) found.email = 'Enter your work email';
    else if (!EMAIL_RE.test(email.trim())) found.email = 'Enter a valid email address';
    if (!password) found.password = 'Enter your password';
    setFieldErrors(found);
    if (Object.keys(found).length) return;
    setLoading(true);
    try {
      await login({ email: email.trim(), password });
      navigate(safeReturnPath(location.state?.from), { replace: true });
    } catch (err) {
      setError(
        err.code === 'INVALID_CREDENTIALS'
          ? 'Email or password is wrong. Please check both and try again.' // one message for both: it never reveals which one is wrong
          : err.message || 'Unable to sign in',
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <Form onSubmit={handleSubmit} className="crm-stack" noValidate>
      <h1 className="crm-auth__title crm-auth__title--center">Login</h1>
      <FormField label="Work email" required error={fieldErrors.email}>
        <Form.Control
          type="email"
          autoComplete="username"
          value={email}
          onChange={(event) => {
            setEmail(event.target.value);
            if (fieldErrors.email) setFieldErrors((f) => ({ ...f, email: undefined }));
          }}
        />
      </FormField>
      <FormField label="Password" required error={fieldErrors.password}>
        <PasswordInput
          autoComplete="current-password"
          value={password}
          onChange={(event) => {
            setPassword(event.target.value);
            if (fieldErrors.password) setFieldErrors((f) => ({ ...f, password: undefined }));
          }}
        />
      </FormField>
      {location.state?.notice && !error ? (
        <div className="crm-success" role="status">
          {location.state.notice}
        </div>
      ) : null}
      {error ? (
        <div className="crm-auth__alert" role="alert">
          {error}
        </div>
      ) : null}
      <Button type="submit" variant="primary" loading={loading}>
        Sign in
      </Button>
      <Link to={ROUTES.forgotPassword} className="crm-small">
        Forgot password?
      </Link>
    </Form>
  );
}
