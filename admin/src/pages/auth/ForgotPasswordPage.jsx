import { useState } from 'react';
import Form from 'react-bootstrap/Form';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { FormField } from '@/components/forms/FormField';
import { ROUTES } from '@/constants/routePaths';
import { requestPasswordReset } from '@/lib/auth/session';

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [fieldError, setFieldError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    setMessage('');
    // Checked here (not only by the browser) so a blank or spaces-only box never reaches the server.
    const value = email.trim();
    if (!value) return setFieldError('Enter your work email');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return setFieldError('Enter a valid email address');
    setFieldError('');
    setLoading(true);
    try {
      await requestPasswordReset(value);
      setMessage('If that email belongs to an account, a reset link is on its way. It works once and expires in 60 minutes.');
    } catch (err) {
      setError(err.message || 'Could not start password reset');
    } finally {
      setLoading(false);
    }
  }

  return (
    <Form onSubmit={handleSubmit} className="crm-stack" noValidate>
      <div>
        <h1 className="crm-auth__title">Forgot password</h1>
        <p className="crm-auth__subtitle">Enter your work email and we will send a reset link</p>
      </div>
      <FormField label="Work email" required error={fieldError}>
        <Form.Control
          type="email"
          value={email}
          onChange={(event) => {
            setEmail(event.target.value);
            setFieldError('');
          }}
        />
      </FormField>
      {error ? (
        <div className="crm-danger" role="alert">
          {error}
        </div>
      ) : null}
      {message ? (
        <div className="crm-success" role="status">
          {message}
        </div>
      ) : null}
      <Button type="submit" variant="primary" loading={loading}>
        Send reset link
      </Button>
      <Link to={ROUTES.login} className="crm-small">
        Back to sign in
      </Link>
    </Form>
  );
}
