import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { EmptyState } from '@/components/ui/EmptyState';
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton';
import { ROUTES } from '@/constants/routePaths';
import { authApi } from '@/features/auth/api/auth.api';

export function VerifyEmailPage() {
  const [params] = useSearchParams();
  const token = params.get('token') || '';
  const [status, setStatus] = useState(token ? 'loading' : 'missing');
  const [message, setMessage] = useState('');
  const started = useRef(false);

  useEffect(() => {
    // React runs effects twice in development: send the token once. (The link also stays valid on the server, so a repeat is harmless.)
    if (!token || started.current) return;
    started.current = true;
    authApi
      .verifyEmail({ token })
      .then(() => setStatus('success'))
      .catch((error) => {
        setStatus('error');
        setMessage(error.message || 'Verification failed');
      });
  }, [token]);

  if (status === 'loading') return <LoadingSkeleton count={3} />;

  if (status === 'success') {
    return (
      <EmptyState
        tone="success"
        title="Email verified"
        description="You can sign in with your account."
        action={<Link to={ROUTES.login}>Go to sign in</Link>}
      />
    );
  }

  return (
    <EmptyState
      tone="danger"
      title={status === 'missing' ? 'Missing verification token' : 'Could not verify email'}
      description={message || 'Ask an administrator to resend the invitation.'}
      action={<Link to={ROUTES.login}>Back to sign in</Link>}
    />
  );
}
