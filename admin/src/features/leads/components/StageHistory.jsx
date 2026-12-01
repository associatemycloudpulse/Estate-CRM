import { EmptyState, ErrorState, LoadingSkeleton, StackedWhen, StatusBadge } from '@/components/ui';
import { STAGE_VIA_LABELS, formatDuration, toneForCategory } from '@/features/leads/leadFormat';
import { useLeadStageHistory } from '@/features/leads/hooks/useLeads';
import { useLookups } from '@/features/settings/hooks/useSettings';
import './StageHistory.css';

function Fact({ label, children, below }) {
  return (
    <div className="crm-stage-hist__fact">
      <dt className="crm-small crm-muted crm-normal">{label}</dt>
      <dd>{children || '—'}</dd>
      {below ? <dd className="crm-stage-hist__below">{below}</dd> : null}
    </div>
  );
}

/**
 * Every stage the lead has been through, one entry per move: where it moved, who moved it, when, how, how long it stayed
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
      <p className="crm-small crm-muted crm-flush crm-stage-hist__now">
        <span>Now in</span> <strong>{current.stageName}</strong>
      </p>
      <ul className="crm-stage-hist" aria-label="Stage history">
        {rows.map((row) => {
          let timeInStage = <span className="crm-muted">—</span>;
          if (row.legacy) timeInStage = <span className="crm-muted">Earlier history</span>;
          else if (row.durationMs != null) timeInStage = <span>After {formatDuration(row.durationMs)} in {row.fromStageName}</span>;

          return (
            <li key={row.id} className="crm-stage-hist__entry">
              <dl className="crm-stage-hist__facts">
                {/* Second line of the movement: the arrow on the card's left edge, the new stage on the right. */}
                <Fact
                  label="Movement"
                  below={
                    <>
                      {row.fromStageName ? (
                        <>
                          <span className="crm-stage-hist__arrow" aria-hidden="true">→</span>
                          <span className="visually-hidden">to</span>
                        </>
                      ) : null}
                      <StatusBadge tone={toneForCategory(row.toCategory)} size="sm" dot={false}>
                        {row.toStageName}
                      </StatusBadge>
                    </>
                  }
                >
                  {row.fromStageName ? <span>{row.fromStageName}</span> : <span className="crm-muted">Entered the pipeline in</span>}
                </Fact>
                <Fact label="Changed by">{row.actorName ?? 'System'}</Fact>
                <Fact label="Date">
                  <StackedWhen value={row.at} />
                </Fact>
                <Fact label="How">
                  <StatusBadge tone="neutral" size="sm" dot={false}>
                    {STAGE_VIA_LABELS[row.via] ?? row.via}
                  </StatusBadge>
                </Fact>
                <Fact label="Time in stage">{timeInStage}</Fact>
                <Fact label="Details">
                  {row.lostReasonKey || row.note ? (
                    <div className="crm-stage-hist__details">
                      {row.lostReasonKey ? <div>Reason: {reasonLabel(row.lostReasonKey)}</div> : null}
                      {row.note ? <div className="crm-prewrap">{row.note}</div> : null}
                    </div>
                  ) : null}
                </Fact>
              </dl>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
