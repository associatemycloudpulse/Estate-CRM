import Card from 'react-bootstrap/Card';
import { ByLine, StackedWhen } from '@/components/ui';
import { useLeadMerges } from '@/features/leads/hooks/useLeads';

/** Which leads were merged into this one, and by whom. Renders nothing for a lead that was never merged into. */
export function MergeHistoryCard({ leadId }) {
  const merges = useLeadMerges(leadId);
  const rows = merges.data?.data ?? [];
  if (!rows.length) return null;
  return (
    <Card body>
      <h2 className="crm-card-title crm-card-title--spaced">Merge history</h2>
      <ul className="crm-list crm-stack crm-stack--sm">
        {rows.map((m) => (
          <li key={m.id} className="crm-stack crm-stack--xs">
            <span className="crm-strong crm-cell-wrap">{[m.sourceName, m.sourceLeadCode].filter(Boolean).join(' · ')}</span>
            <span className="crm-small crm-cell-wrap">
              Merged into this lead
              {m.reason ? ` · ${m.reason}` : ''}
            </span>
            <StackedWhen value={m.mergedAt} className="crm-small crm-muted" />
            {m.mergedByName ? <ByLine name={m.mergedByName} /> : null}
          </li>
        ))}
      </ul>
    </Card>
  );
}
