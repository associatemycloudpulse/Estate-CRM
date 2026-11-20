import { StatusBadge } from '@/components/ui';

/** Unit counts per status for a project, as compact badges (text + colour, never colour alone). */
export function UnitStats({ stats }) {
  if (!stats) return null;
  return (
    <div className="crm-cluster crm-cluster--tight" aria-label={`${stats.total} units`}>
      <span className="crm-small crm-muted crm-me-1">{stats.total} units</span>
      {['available', 'reserved', 'booked', 'sold'].map((s) =>
        stats[s] ? (
          <StatusBadge key={s} domain="property" value={s} size="sm" dot={false}>
            {stats[s]} {s}
          </StatusBadge>
        ) : null,
      )}
    </div>
  );
}
