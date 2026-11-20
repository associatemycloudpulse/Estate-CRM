import Card from 'react-bootstrap/Card';
import { Link } from 'react-router-dom';
import { ErrorState, LoadingSkeleton, StatusBadge } from '@/components/ui';
import { propertyDetailPath } from '@/constants/routePaths';
import { useLeadMatches } from '@/features/automation/hooks/useAutomation';
import { formatMoney } from '@/features/leads/leadFormat';
import { formatDate } from '@/lib/utils/format';
import './PropertyMatchesCard.css';

const RESULT_TEXT = { match: 'Matches', partial: 'Partly', miss: 'Does not match' };

/**
 * Available properties that fit the lead's requirement. Everything is read live from the inventory (status and price are
 * what the unit is right now) and nothing here reserves a unit: a unit is held only by creating a booking.
 */
export function PropertyMatchesCard({ leadId, currency }) {
  const matches = useLeadMatches(leadId);
  const data = matches.data?.data;

  return (
    <Card body>
      <h2 className="crm-card-title crm-card-title--spaced">Matching properties</h2>
      {matches.isLoading ? (
        <LoadingSkeleton label="Finding matching properties" />
      ) : matches.isError ? (
        <ErrorState error={matches.error} onRetry={() => matches.refetch()} />
      ) : data?.matches.length ? (
        <div className="crm-stack crm-stack--sm">
          <ul className="crm-matches">
            {data.matches.map((m) => (
              <li key={m.propertyId} className="crm-matches__item">
                <div className="crm-cluster crm-cluster--between">
                  <div className="crm-matches__title">
                    <Link to={propertyDetailPath(m.propertyId)} className="crm-link crm-strong">
                      {m.title}
                      {m.unitNumber ? ` (${m.unitNumber})` : ''}
                    </Link>
                    <span className="crm-small crm-muted">{[m.project?.name, m.locality, m.city, m.configuration].filter(Boolean).join(' · ')}</span>
                  </div>
                  <div className="crm-cluster crm-cluster--inline">
                    <StatusBadge domain="property" value={m.availability} />
                    <StatusBadge tone={m.matchPercent >= 80 ? 'success' : m.matchPercent >= 60 ? 'warning' : 'neutral'} dot={false}>
                      {m.matchPercent}% match
                    </StatusBadge>
                  </div>
                </div>
                <span className="crm-mono crm-strong">{formatMoney(m.priceMinor, currency)}</span>
                <details className="crm-matches__why">
                  <summary className="crm-small">Why it matches</summary>
                  <ul className="crm-matches__reasons">
                    {m.rationale.map((r) => (
                      <li key={r.key} className={`crm-matches__reason crm-matches__reason--${r.result}`}>
                        <span className="crm-small crm-strong">{r.label}</span> <span className="crm-small crm-muted">{RESULT_TEXT[r.result]}</span>
                        <div className="crm-small">{r.note}</div>
                      </li>
                    ))}
                  </ul>
                </details>
              </li>
            ))}
          </ul>
          <span className="crm-small crm-muted">Live availability and price as of {formatDate(data.generatedAt)}. Viewing a match does not reserve the unit.</span>
        </div>
      ) : (
        <p className="crm-muted crm-flush">{data?.message ?? 'No matching properties.'}</p>
      )}
    </Card>
  );
}
