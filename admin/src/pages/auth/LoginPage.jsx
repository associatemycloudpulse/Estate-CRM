import { useState } from 'react';
import Form from 'react-bootstrap/Form';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { FormField } from '@/components/forms/FormField';
import { PasswordInput } from '@/components/forms/PasswordInput';
import { ROUTES } from '@/constants/routePaths';
import { useToast } from '@/hooks/useToast';
import { login } from '@/lib/auth/session';
import { safeReturnPath } from '@/lib/permissions/returnPath';
import { useAuthStore } from '@/store/auth.store';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function welcomeName(user) {
  const name = user?.name || user?.fullName || [user?.firstName, user?.lastName].filter(Boolean).join(' ');
  if (name?.trim()) return name.trim().split(/\s+/)[0];
  if (user?.email) return user.email.split('@')[0];
  return '';
}

export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();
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
      const user = await login({ email: email.trim(), password });
      const first = welcomeName(user);
      toast.success(first ? `Welcome back, ${first}!` : 'Welcome back!');
      navigate(safeReturnPath(location.state?.from, { switchedUser: useAuthStore.getState().switchedUser }), { replace: true });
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
      <p className="crm-auth__brand">
        <img
          src="/icons/icon-64.png"
          srcSet="/icons/icon-64.png 1x, /icons/icon-128.png 2x"
          width="36"
          height="36"
          alt=""
          aria-hidden="true"
        />
        <span>Estate CRM</span>
      </p>
      <div className="crm-auth__header">
        <h1 className="crm-auth__title">Login</h1>
       {/* <p className="crm-auth__subtitle">Please enter your details</p> */}
      </div>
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
      <div className="crm-auth__forgot">
        <Link to={ROUTES.forgotPassword}>Forgot password?</Link>
      </div>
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
      <Button type="submit" variant="primary" className="crm-auth__submit" loading={loading}>
        Sign in
      </Button>
    </Form>
  );
}
