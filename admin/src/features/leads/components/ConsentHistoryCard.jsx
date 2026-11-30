import Card from 'react-bootstrap/Card';
import { ByLine, ErrorState, LoadingSkeleton, StackedWhen, StatusBadge } from '@/components/ui';
import { useConsentHistory } from '@/features/settings/hooks/useSettings';

const SOURCE = {
  verbal: 'Told by the customer',
  written: 'In writing',
  form: 'Website form',
  website_form: 'Website form',
  whatsapp: 'WhatsApp',
  whatsapp_stop: 'Replied STOP on WhatsApp',
  email: 'Email',
  email_reply: 'Replied STOP by email',
  email_complaint: 'Marked an email as spam',
  unsubscribe_link: 'Clicked the unsubscribe link',
  other: 'Other',
};

/** The append-only trail of consent and opt-out decisions. The current answer is on the lead; this is the evidence behind it. */
export function ConsentHistoryCard({ leadId }) {
  const history = useConsentHistory(leadId);
  const rows = history.data?.data ?? [];
  return (
    <Card body>
      <h2 className="crm-card-title crm-card-title--spaced">Consent history</h2>
      {history.isLoading ? (
        <LoadingSkeleton label="Loading consent history" />
      ) : history.isError ? (
        <ErrorState compact onRetry={() => history.refetch()} />
      ) : !rows.length ? (
        <p className="crm-muted crm-flush">No consent decisions recorded yet.</p>
      ) : (
        <ul className="crm-list crm-stack crm-stack--sm">
          {rows.map((r) => (
            <li key={r.id} className="crm-stack crm-stack--xs">
              <div className="crm-cluster crm-cluster--between">
                <span className="crm-strong">{r.channel === 'whatsapp' ? 'WhatsApp' : 'Email'}</span>
                <StatusBadge tone={r.status === 'granted' ? 'success' : 'danger'}>{r.status === 'granted' ? 'Agreed' : 'Opted out'}</StatusBadge>
              </div>
              <span className="crm-small crm-cell-wrap">
                {SOURCE[r.source] ?? r.source}
                {r.note ? ` · ${r.note}` : ''}
              </span>
              <StackedWhen value={r.at} className="crm-small crm-muted" />
              {r.recordedByName ? <ByLine label="Recorded by" name={r.recordedByName} /> : null}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
