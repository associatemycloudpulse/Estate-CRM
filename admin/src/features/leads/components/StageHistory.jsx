import Table from 'react-bootstrap/Table';
import { EmptyState, ErrorState, LoadingSkeleton, StatusBadge } from '@/components/ui';
import { STAGE_VIA_LABELS, formatDuration, toneForCategory } from '@/features/leads/leadFormat';
import { useLeadStageHistory } from '@/features/leads/hooks/useLeads';
import { useLookups } from '@/features/settings/hooks/useSettings';
import { formatDate } from '@/lib/utils/format';

// formatDate gives "17 Nov 2026, 15:26": the date goes on the first line and the time under it.
const dateOf = (text) => text.split(', ')[0];
const timeOf = (text) => text.split(', ')[1] ?? '';

/**
 * Every stage the lead has been through, one row per move: where it moved, who moved it, when, how, how long it stayed
 * in the stage it left, and why (lost reason, note). Newest first. Entries rebuilt from the old timeline are marked
 * as earlier history.
 */
export function StageHistory({ leadId }) {
  const history = useLeadStageHistory(leadId);
  const lookups = useLookups();

  if (history.isLoading) return <LoadingSkeleton count={2} label="Loading stage history" />;
  if (history.isError) return <ErrorState compact onRetry={() => history.refetch()} />;

  const { current, history: rows } = history.data.data;
  const reasonLabel = (key) => lookups.data?.data.lostReasons.find((r) => r.key === key)?.label ?? key;

  if (!rows.length) return <EmptyState compact title="No stage changes yet" />;

  return (
    <div className="crm-stack">
      <p className="crm-small crm-muted crm-flush">
        Now in <strong>{current.stageName}</strong>
        {current.enteredAt ? ` since ${formatDate(current.enteredAt)}` : ''}.
      </p>
      <div className="crm-hist-wrap">
        <Table className="crm-hist-table" aria-label="Stage history">
          <thead>
            <tr>
              <th scope="col">Movement</th>
              <th scope="col">Changed by</th>
              <th scope="col" className="is-nowrap">Date</th>
              <th scope="col">How</th>
              <th scope="col" className="is-nowrap is-center">Time in stage</th>
              <th scope="col">Details</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td>
                  <span className="crm-cluster">
                    {row.fromStageName ? (
                      <>
                        <span>{row.fromStageName}</span>
                        <span aria-hidden="true">→</span>
                        <span className="visually-hidden">to</span>
                      </>
                    ) : (
                      <span className="crm-muted">Entered the pipeline in</span>
                    )}
                    <StatusBadge tone={toneForCategory(row.toCategory)} size="sm" dot={false}>
                      {row.toStageName}
                    </StatusBadge>
                  </span>
                </td>
                <td>{row.actorName ?? 'System'}</td>
                <td className="is-nowrap crm-stage-when">
                  <span className="crm-stage-when__date">{dateOf(formatDate(row.at))}</span>
                  <span className="crm-stage-when__time">{timeOf(formatDate(row.at))}</span>
                </td>
                <td>
                  <StatusBadge tone="neutral" size="sm" dot={false}>
                    {STAGE_VIA_LABELS[row.via] ?? row.via}
                  </StatusBadge>
                </td>
                <td className="is-nowrap is-center">
                  {row.legacy ? <span className="crm-muted">Earlier history</span> : null}
                  {row.durationMs != null ? <span>After {formatDuration(row.durationMs)} in {row.fromStageName}</span> : null}
                  {!row.legacy && row.durationMs == null ? <span className="crm-muted">—</span> : null}
                </td>
                <td>
                  {row.lostReasonKey ? <div>Reason: {reasonLabel(row.lostReasonKey)}</div> : null}
                  {row.note ? <div className="crm-prewrap">{row.note}</div> : null}
                  {!row.lostReasonKey && !row.note ? <span className="crm-muted">—</span> : null}
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      </div>
    </div>
  );
}
