import Card from 'react-bootstrap/Card';
import Table from 'react-bootstrap/Table';
import { Link } from 'react-router-dom';
import { EmptyState, StackedWhen, StatusBadge } from '@/components/ui';
import { ROUTES, bookingDetailPath, leadDetailPath } from '@/constants/routePaths';
import { compactMoney, overdueText } from '@/features/dashboard/dashboardFormat';

function Panel({ title, action, children, className = '' }) {
  return (
    <Card body className={`crm-panel ${className}`}>
      <div className="crm-panel__head">
        <h2 className="crm-panel__title">{title}</h2>
        {action}
      </div>
      {children}
    </Card>
  );
}

const ViewAll = ({ to, children = 'View all' }) => (
  <Link to={to} className="crm-link crm-panel__link">
    {children}
  </Link>
);

const ACTIVITY_LABELS = {
  created: 'Created',
  updated: 'Updated',
  stage_changed: 'Stage',
  priority_changed: 'Priority',
  assigned: 'Assignment',
  note: 'Note',
  follow_up: 'Follow-up',
  site_visit: 'Site visit',
  booking: 'Booking',
  payment: 'Payment',
  message: 'Message',
};

export function RecentActivity({ items }) {
  return (
    <Panel title="Recent activity">
      {items.length === 0 ? (
        <EmptyState compact title="No activity yet" />
      ) : (
        <ul className="crm-feed">
          {items.map((a) => (
            <li key={a.id} className="crm-feed__row">
              <div className="crm-feed__main">
                <span className="crm-feed__title">{a.summary}</span>
                <span className="crm-feed__sub">
                  <Link to={leadDetailPath(a.leadId)} className="crm-link">
                    {a.leadName}
                  </Link>
                  {' · '}
                  {a.actorName ?? 'System'}
                </span>
              </div>
              <div className="crm-feed__side crm-feed__side--pair crm-feed__side--activity">
                <StatusBadge tone="neutral" size="sm" dot={false}>
                  {ACTIVITY_LABELS[a.type] ?? a.type}
                </StatusBadge>
                <span className="crm-feed__meta">
                  <StackedWhen value={a.occurredAt} />
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

export function FollowUpList({ title, data, overdue = false, emptyTitle }) {
  return (
    <Panel
      title={title}
      action={
        <span className="crm-chart__meta">
          {data.total > data.items.length ? `${data.items.length} of ${data.total} · ` : ''}
          <ViewAll to={overdue ? ROUTES.followUpsOverdue : ROUTES.followUpsUpcoming} />
        </span>
      }
    >
      {data.items.length === 0 ? (
        <EmptyState compact title={emptyTitle} />
      ) : (
        <ul className="crm-feed">
          {data.items.map((f) => (
            <li key={f.id} className="crm-feed__row">
              <div className="crm-feed__main">
                {f.leadId ? (
                  <Link to={leadDetailPath(f.leadId)} className="crm-feed__title crm-link">
                    {f.title}
                  </Link>
                ) : (
                  <span className="crm-feed__title">{f.title}</span>
                )}
                <span className="crm-feed__sub">
                  {f.leadName ?? 'No lead'}
                  {f.ownerName ? ` · ${f.ownerName}` : ''}
                </span>
              </div>
              <div className={`crm-feed__side ${overdue ? 'is-overdue' : ''}`}>
                {overdue ? overdueText(f.overdueMinutes) : <StackedWhen value={f.dueAt} />}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

export function RecentLeads({ items }) {
  return (
    <Panel title="Recent leads" action={<ViewAll to={ROUTES.leads} />}>
      {items.length === 0 ? (
        <EmptyState compact title="No leads yet" />
      ) : (
        <ul className="crm-feed">
          {items.map((l) => (
            <li key={l.id} className="crm-feed__row">
              <div className="crm-feed__main">
                <Link to={leadDetailPath(l.id)} className="crm-feed__title crm-link">
                  {l.name}
                </Link>
                <span className="crm-feed__sub">
                  {l.leadCode} · {l.ownerName ?? 'Unassigned'}
                  {l.sourceName ? ` · ${l.sourceName}` : ''}
                </span>
              </div>
              <div className="crm-feed__side crm-feed__side--pair">
                <StatusBadge domain="leadPriority" value={l.priority} size="sm" dot={false} />
                <span className="crm-feed__meta">
                  <StackedWhen value={l.createdAt} />
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

export function UnassignedLeads({ data }) {
  return (
    <Panel
      title="Unassigned leads"
      action={
        <span className="crm-chart__meta">
          {data.total > data.items.length ? `${data.items.length} of ${data.total} · ` : ''}
          <ViewAll to={ROUTES.leadAssignment}>Assign</ViewAll>
        </span>
      }
    >
      {data.items.length === 0 ? (
        <EmptyState compact title="Every open lead has an owner" />
      ) : (
        <ul className="crm-feed">
          {data.items.map((l) => (
            <li key={l.id} className="crm-feed__row">
              <div className="crm-feed__main">
                <Link to={leadDetailPath(l.id)} className="crm-feed__title crm-link">
                  {l.name}
                </Link>
                <span className="crm-feed__sub">
                  {l.leadCode}
                  {l.sourceName ? ` · ${l.sourceName}` : ''}
                </span>
              </div>
              <div className="crm-feed__side crm-feed__side--waiting">
                <span className="crm-feed__waiting-label">Waiting since</span>
                <StackedWhen value={l.createdAt} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

const minutes = (m) => (m == null ? '—' : m >= 60 ? `${Math.round(m / 6) / 10} h` : `${m} min`);

export function AgentPerformance({ rows }) {
  return (
    <Panel title="Agent performance" action={<ViewAll to={ROUTES.agentPerformance}>Full report</ViewAll>} className="crm-panel--wide">
      {rows.length === 0 ? (
        <EmptyState compact title="No leads were assigned in this period" />
      ) : (
        <div className="table-responsive">
          <Table size="sm" className="crm-table" aria-label="Agent performance">
            <thead>
              <tr>
                <th scope="col">Agent</th>
                <th scope="col" className="crm-center">Leads</th>
                <th scope="col" className="crm-center">Contacted</th>
                <th scope="col" className="crm-center">Won</th>
                <th scope="col" className="crm-center">Lost</th>
                <th scope="col" className="crm-center">Conversion</th>
                <th scope="col" className="crm-center">First response</th>
                <th scope="col" className="crm-center">Overdue</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((a) => (
                <tr key={a.userId}>
                  <td>
                    <span className="crm-strong">{a.name}</span>
                    {a.teamName ? <div className="crm-small crm-muted">{a.teamName}</div> : null}
                  </td>
                  <td className="crm-center">{a.leads}</td>
                  <td className="crm-center">{a.contacted}</td>
                  <td className="crm-center">{a.won}</td>
                  <td className="crm-center">{a.lost}</td>
                  <td className="crm-center">{a.conversionRate}%</td>
                  <td className="crm-center">{minutes(a.avgFirstResponseMinutes)}</td>
                  <td className={`crm-center ${a.followUpsOverdue ? 'crm-danger' : ''}`}>{a.followUpsOverdue}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
      )}
    </Panel>
  );
}

export function RecentBookings({ items, currency }) {
  return (
    <Panel title="Recent bookings">
      {items.length === 0 ? (
        <EmptyState compact title="No bookings yet" />
      ) : (
        <ul className="crm-feed">
          {items.map((b) => (
            <li key={b.id} className="crm-feed__row">
              <div className="crm-feed__main">
                <Link to={bookingDetailPath(b.id)} className="crm-feed__title crm-link">
                  {b.bookingCode}
                  {b.leadName ? ` · ${b.leadName}` : ''}
                </Link>
                <span className="crm-feed__sub">
                  {[b.propertyTitle, b.agentName].filter(Boolean).join(' · ') || '—'}
                </span>
              </div>
              <div className="crm-feed__side">
                <StatusBadge domain="booking" value={b.status} size="sm" dot={false} />
                <span className="crm-num">{compactMoney(b.agreedPriceMinor, currency)}</span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

const STATUS_LABEL = { available: 'Available', reserved: 'Reserved', booked: 'Booked', sold: 'Sold', unavailable: 'Unavailable' };

export function InventorySummary({ data, currency }) {
  return (
    <Panel title="Inventory summary" action={<ViewAll to={ROUTES.properties}>Open inventory</ViewAll>}>
      {data.total === 0 ? (
        <EmptyState compact title="No units yet" />
      ) : (
        <>
          <div className="crm-inventory__bar" role="img" aria-label={data.byStatus.map((s) => `${STATUS_LABEL[s.key]} ${s.units}`).join(', ')}>
            {data.byStatus
              .filter((s) => s.units > 0)
              .map((s) => (
                <span key={s.key} className={`crm-inventory__seg crm-inventory__seg--${s.key}`} style={{ flexGrow: s.units }} title={`${STATUS_LABEL[s.key]}: ${s.units}`} />
              ))}
          </div>
          <ul className="crm-feed">
            {data.byStatus.map((s) => (
              <li key={s.key} className="crm-feed__row">
                <div className="crm-feed__main">
                  <span className="crm-feed__title">{STATUS_LABEL[s.key]}</span>
                </div>
                <div className="crm-feed__side">
                  <span className="crm-num">{s.units} units</span>
                  <span className="crm-num">{compactMoney(s.valueMinor, currency)}</span>
                </div>
              </li>
            ))}
          </ul>
          <div className="crm-small crm-muted crm-mt-2">
            {data.soldOrBookedPercent}% of {data.total} units are booked or sold · {compactMoney(data.availableValueMinor, currency)} still available
          </div>
        </>
      )}
    </Panel>
  );
}
