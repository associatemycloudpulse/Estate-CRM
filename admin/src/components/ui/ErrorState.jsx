import { ArrowClockwise, ExclamationTriangle, Lock, WifiOff } from 'react-bootstrap-icons';
import { Button } from './Button';
import { EmptyState } from './EmptyState';

const KINDS = {
  error: {
    icon: <ExclamationTriangle />,
    tone: 'danger',
    title: 'Something went wrong',
    description: 'We could not load this. Try again, and contact your administrator if it keeps happening.',
  },
  forbidden: {
    icon: <Lock />,
    tone: 'warning',
    title: 'You do not have access',
    description: 'Your role does not allow you to view this. Ask an administrator if you need access.',
  },
  offline: {
    icon: <WifiOff />,
    tone: 'danger',
    title: 'Cannot reach the server',
    description: 'Check your connection and try again.',
  },
};

/**
 * Failure message, announced to screen readers. Pass `onRetry` to show a
 * "Try again" button.
 *
 * @param {{ kind?: 'error'|'forbidden'|'offline', title?: string, description?: import('react').ReactNode, onRetry?: () => void, retrying?: boolean, action?: import('react').ReactNode, compact?: boolean }} props
 */
export function ErrorState({ kind = 'error', title, description, onRetry, retrying = false, action, compact, className }) {
  const defaults = KINDS[kind];
  const actions =
    onRetry || action ? (
      <>
        {onRetry ? (
          <Button icon={<ArrowClockwise />} onClick={onRetry} loading={retrying}>
            Try again
          </Button>
        ) : null}
        {action}
      </>
    ) : null;

  return (
    <EmptyState
      role="alert"
      icon={defaults.icon}
      tone={defaults.tone}
      title={title ?? defaults.title}
      description={description ?? defaults.description}
      action={actions}
      compact={compact}
      className={className}
    />
  );
}
