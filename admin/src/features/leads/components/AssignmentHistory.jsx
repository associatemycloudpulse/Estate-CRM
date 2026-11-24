import { EmptyState, ErrorState, LoadingSkeleton, StackedWhen } from '@/components/ui';
import { useLeadAssignments } from '@/features/leads/hooks/useLeads';
import './AssignmentHistory.css';

const KIND = { manual: 'Manual', bulk: 'Bulk', auto: 'Automatic', fallback: 'Fallback' };

function Fact({ label, children }) {
  return (
    <div className="crm-assign-hist__fact">
      <dt className="crm-small crm-muted crm-normal">{label}</dt>
      <dd>{children || '—'}</dd>
    </div>
  );
}

/** Each assignment as a vertical label → value block (fits the narrow lead sidebar). */
export function AssignmentHistory({ leadId }) {
  const history = useLeadAssignments(leadId);
  if (history.isLoading) return <LoadingSkeleton count={2} label="Loading assignment history" />;
  if (history.isError) return <ErrorState compact onRetry={() => history.refetch()} />;
  if (!history.data.data.length) return <EmptyState compact title="Never assigned" />;
  return (
    <ul className="crm-assign-hist" aria-label="Assignment history">
      {history.data.data.map((h) => (
        <li key={h.id} className="crm-assign-hist__entry">
          <dl className="crm-assign-hist__facts">
            <Fact label="Assigned to">
              <strong>{h.to}</strong>
            </Fact>
            <Fact label="Type">{KIND[h.kind] ?? h.kind}</Fact>
            <Fact label="By">{h.by}</Fact>
            <Fact label="Date">
              <StackedWhen value={h.createdAt} />
            </Fact>
            <Fact label="Reason">{h.reason}</Fact>
          </dl>
        </li>
      ))}
    </ul>
  );
}
