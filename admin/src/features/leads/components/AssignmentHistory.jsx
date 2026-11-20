import Table from 'react-bootstrap/Table';
import { EmptyState, ErrorState, LoadingSkeleton } from '@/components/ui';
import { useLeadAssignments } from '@/features/leads/hooks/useLeads';
import { formatDate } from '@/lib/utils/format';

const KIND = { manual: 'Manual', bulk: 'Bulk', auto: 'Automatic', fallback: 'Fallback' };

export function AssignmentHistory({ leadId }) {
  const history = useLeadAssignments(leadId);
  if (history.isLoading) return <LoadingSkeleton count={2} label="Loading assignment history" />;
  if (history.isError) return <ErrorState compact onRetry={() => history.refetch()} />;
  if (!history.data.data.length) return <EmptyState compact title="Never assigned" />;
  return (
    <div className="crm-hist-wrap">
      <Table className="crm-hist-table" aria-label="Assignment history">
        <thead>
          <tr>
            <th scope="col">Assigned to</th>
            <th scope="col" className="is-nowrap">Type</th>
            <th scope="col">By</th>
            <th scope="col" className="is-nowrap">Date</th>
            <th scope="col">Reason</th>
          </tr>
        </thead>
        <tbody>
          {history.data.data.map((h) => (
            <tr key={h.id}>
              <td>
                <strong>{h.to}</strong>
              </td>
              <td className="is-nowrap">{KIND[h.kind] ?? h.kind}</td>
              <td>{h.by ?? '—'}</td>
              <td className="is-nowrap">{formatDate(h.createdAt)}</td>
              <td>{h.reason ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </Table>
    </div>
  );
}
