import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link, useLocation } from 'react-router-dom';
import { Clock } from 'react-bootstrap-icons';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { ROUTES } from '@/constants/routePaths';
import { useAuthStore } from '@/store/auth.store';

const MESSAGES = {
  idle: {
    title: 'You were signed out for inactivity',
    text: 'There was no activity for 30 minutes, so for your security you were signed out. Sign in again to carry on.',
  },
  absolute: {
    title: 'Your session reached its time limit',
    text: 'Sessions last at most 8 hours, whatever you are doing. Sign in again to carry on.',
  },
  revoked: {
    title: 'Your session has ended',
    text: 'You were signed out on another device, an administrator ended your session, or your password changed. Sign in again to carry on.',
  },
};
const FALLBACK = {
  title: 'Your session has ended',
  text: 'For your security you were signed out. This happens after a long time away, when you sign out on another device, or when your password changes. Sign in again to carry on.',
};

/**
 * Shown when the server ends a session that was in use (signed out from another device, revoked by an
 * administrator, password changed, or the refresh period ran out). Signing in again returns to the page the person was on.
 */
export function SessionExpiredPage() {
  const location = useLocation();
  const queryClient = useQueryClient();
  const from = location.state?.from;
  const reason = useAuthStore((s) => s.expiredReason);
  const message = MESSAGES[reason] ?? FALLBACK;

  // Nothing fetched for the old session should stay in memory for the next person at this screen.
  useEffect(() => {
    queryClient.clear();
  }, [queryClient]);

  return (
    <EmptyState
      icon={<Clock />}
      tone="warning"
      role="alert"
      title={message.title}
      description={message.text}
      action={
        <Button as={Link} to={ROUTES.login} state={from ? { from } : undefined} variant="primary">
          Sign in again
        </Button>
      }
    />
  );
}
