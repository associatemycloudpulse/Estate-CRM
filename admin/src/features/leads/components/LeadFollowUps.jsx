import { PlusLg } from 'react-bootstrap-icons';
import { Button, EmptyState, ErrorState, LoadingSkeleton } from '@/components/ui';
import { FollowUpTable } from '@/features/follow-ups/components/FollowUpTable';
import { useFollowUpDialogs } from '@/features/follow-ups/components/useFollowUpDialogs';
import { formatDate } from '@/lib/utils/format';
import { useFollowUps } from '@/features/follow-ups/hooks/useFollowUps';
import './LeadFollowUps.css';

/** Next follow-up, last contact and the pending / overdue counts at a glance. */
function FollowUpSummary({ lead, items }) {
  const pending = items.filter((f) => f.status === 'pending');
  const overdue = pending.filter((f) => f.isOverdue).length;
  const facts = [
    ['Next follow-up', lead.nextFollowUpAt ? formatDate(lead.nextFollowUpAt) : 'None scheduled'],
    ['Last contacted', lead.lastContactedAt ? formatDate(lead.lastContactedAt) : 'Not yet'],
    ['Last attempt', lead.lastContactAttemptAt ? formatDate(lead.lastContactAttemptAt) : 'None'],
    ['Next action', lead.nextActionTitle ?? 'None planned'],
  ];
  return (
    <div className="crm-lead-fu-summary">
      <dl className="crm-lead-fu-summary__facts" aria-label="Follow-up summary">
        {facts.map(([label, value]) => (
          <div key={label} className="crm-lead-fu-summary__fact">
            <dt className="crm-small crm-muted crm-normal">{label}</dt>
            <dd className="crm-flush crm-strong">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="crm-lead-fu-summary__counts" aria-label="Follow-up counts">
        <div className="crm-lead-fu-summary__count">
          <span className="crm-lead-fu-summary__count-label">Pending</span>
          <span className="crm-lead-fu-summary__count-value">{pending.length}</span>
        </div>
        <div className={`crm-lead-fu-summary__count ${overdue ? 'is-overdue' : ''}`}>
          <span className="crm-lead-fu-summary__count-label">Overdue</span>
          <span className="crm-lead-fu-summary__count-value">{overdue}</span>
        </div>
      </div>
    </div>
  );
}

/** A lead's follow-ups (pending first) with schedule / complete / reschedule / cancel. */
export function LeadFollowUps({ lead, canManage, owners, onMessage }) {
  const list = useFollowUps({ leadId: lead.id, limit: 20, page: 1, sort: 'dueAt' });
  const { open, dialogs } = useFollowUpDialogs({
    owners,
    lead: { id: lead.id, name: lead.name, leadCode: lead.leadCode },
    onMessage,
  });
  const items = (list.data?.data ?? []).filter((f) => f.status !== 'cancelled');

  let body;
  if (list.isLoading) body = <LoadingSkeleton count={2} label="Loading follow-ups" />;
  else if (list.isError) body = <ErrorState compact onRetry={() => list.refetch()} />;
  else if (!items.length) body = <EmptyState compact title="No follow-ups" description="Schedule the next call or visit." />;
  else body = <FollowUpTable items={items} canManage={canManage && !lead.archivedAt} showLead={false} onAction={open} />;

  return (
    <div className="crm-stack crm-stack--lg">
      <FollowUpSummary lead={lead} items={list.data?.data ?? []} />
      {canManage && !lead.archivedAt ? (
        <div className="crm-actions-end">
          <Button icon={<PlusLg />} onClick={() => open('create')}>
            Schedule follow-up
          </Button>
        </div>
      ) : null}
      {body}
      {dialogs}
    </div>
  );
}
