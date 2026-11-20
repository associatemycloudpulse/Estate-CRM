import { StatusBadge } from '@/components/ui';
import { PRIORITY_TONE, priorityLabel } from '@/features/follow-ups/followUpFormat';

/** Priority as a coloured badge. */
export function PriorityBadge({ priority = 'normal' }) {
  return (
    <StatusBadge tone={PRIORITY_TONE[priority] ?? 'neutral'} size="sm" dot={false}>
      {priorityLabel(priority)}
    </StatusBadge>
  );
}

/**
 * One badge for where a task stands: Overdue wins over Pending, and a pending task that has been started shows
 * "In progress". Completed and cancelled tasks never look pending.
 */
export function FollowUpStatusBadge({ followUp }) {
  if (followUp.status === 'completed') return <StatusBadge domain="followUp" value="completed" size="sm" />;
  if (followUp.status === 'cancelled') return <StatusBadge domain="followUp" value="cancelled" size="sm" />;
  if (followUp.isOverdue) return <StatusBadge domain="followUp" value="overdue" size="sm" />;
  if (followUp.inProgress) {
    return (
      <StatusBadge tone="accent" size="sm">
        In progress
      </StatusBadge>
    );
  }
  return <StatusBadge domain="followUp" value="pending" size="sm" />;
}
