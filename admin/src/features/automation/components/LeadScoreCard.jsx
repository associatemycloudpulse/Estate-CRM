import Card from 'react-bootstrap/Card';
import { ArrowRepeat } from 'react-bootstrap-icons';
import { Button, ErrorState, LoadingSkeleton, StatusBadge } from '@/components/ui';
import { useLeadScore, useRefreshLeadScore } from '@/features/automation/hooks/useAutomation';
import { formatDate } from '@/lib/utils/format';
import './LeadScoreCard.css';

/**
 * The advisory lead score with the reasons behind it. It is shown beside, never instead of, the pipeline stage and the
 * Hot / Warm / Cold priority: the card says so, because a score must not be read as a decision.
 */
export function LeadScoreCard({ leadId }) {
  const score = useLeadScore(leadId);
  const refresh = useRefreshLeadScore(leadId);
  const data = score.data?.data;

  return (
    <Card body className="crm-stack crm-lead-score-card">
      <div className="crm-cluster crm-cluster--between crm-lead-score-card__head">
        <h2 className="crm-card-title crm-flush">Lead score</h2>
        <Button icon={<ArrowRepeat aria-hidden />} loading={refresh.isPending} onClick={() => refresh.mutate()} aria-label="Recalculate lead score">
          Recalculate
        </Button>
      </div>
      {score.isLoading ? (
        <LoadingSkeleton label="Calculating the score" />
      ) : score.isError ? (
        <ErrorState error={score.error} onRetry={() => score.refetch()} />
      ) : data ? (
        <div className="crm-stack crm-lead-score">
          <div className="crm-cluster crm-cluster--between crm-lead-score__summary">
            <span className="crm-lead-score__value crm-mono">
              {data.value}
              <span className="crm-small crm-muted"> / 100</span>
            </span>
            <StatusBadge domain="leadScore" value={data.category} />
          </div>
          <p className="crm-small crm-muted crm-flush crm-lead-score__note">
            Advisory only. It does not change the stage or the Hot / Warm / Cold priority.
          </p>
          <ul className="crm-lead-score__factors">
            {data.factors.map((f) => (
              <li key={f.key} className="crm-lead-score__factor">
                <div className="crm-cluster crm-cluster--between">
                  <span className="crm-small crm-strong">{f.label}</span>
                  <span className="crm-small crm-mono">
                    {f.points} / {f.max}
                  </span>
                </div>
                <div className="crm-lead-score__bar" role="progressbar" aria-label={f.label} aria-valuemin={0} aria-valuemax={f.max} aria-valuenow={f.points}>
                  <span style={{ '--crm-bar-size': `${f.max ? Math.round((f.points / f.max) * 100) : 0}%` }} />
                </div>
                <span className="crm-small crm-muted">{f.detail}</span>
              </li>
            ))}
          </ul>
          <span className="crm-small crm-muted crm-lead-score__updated">Last updated {formatDate(data.calculatedAt)}</span>
        </div>
      ) : null}
    </Card>
  );
}
