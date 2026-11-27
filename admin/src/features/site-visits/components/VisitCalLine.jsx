import { HouseDoor } from 'react-bootstrap-icons';
import { Link } from 'react-router-dom';
import { StatusBadge } from '@/components/ui';
import { siteVisitDetailPath } from '@/constants/routePaths';
import { formatTime } from '@/features/follow-ups/followUpFormat';

/** One site visit as a line inside another calendar: time, who, where, status. Links to the visit. */
export function VisitCalLine({ v }) {
  const off = v.status === 'cancelled' || v.status === 'no_show';
  return (
    <Link to={siteVisitDetailPath(v.id)} className={`crm-cal-item crm-cal-item--visit ${off ? 'is-done' : ''}`} title={`Site visit ${v.visitCode}`}>
      <HouseDoor aria-hidden="true" /> {formatTime(v.scheduledAt)} Visit · {v.leadName}
      {v.projectName ? ` · ${v.projectName}` : ''}
      <span className="visually-hidden"> ({v.status.replace('_', ' ')})</span>
    </Link>
  );
}

/** The visits of one day, under a small heading. Renders nothing when there are none. */
export function VisitDayList({ items }) {
  if (!items?.length) return null;
  return (
    <section className="crm-stack crm-stack--sm" aria-label="Site visits">
      <h3 className="crm-card-title">Site visits</h3>
      <ul className="crm-list crm-stack crm-stack--sm">
        {items.map((v) => (
          <li key={v.id} className="crm-cluster crm-cluster--between crm-item">
            <VisitCalLine v={v} />
            <StatusBadge domain="siteVisit" value={v.status} size="sm" />
          </li>
        ))}
      </ul>
    </section>
  );
}
