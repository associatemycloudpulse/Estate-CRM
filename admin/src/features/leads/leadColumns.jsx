import { Link } from 'react-router-dom';
import { StatusBadge } from '@/components/ui';
import { leadDetailPath } from '@/constants/routePaths';
import { SourceBadge } from '@/features/leads/components/SourceBadge';
import { StageBadge } from '@/features/leads/components/StageBadge';
import { PURPOSES, formatBudget, labelOf } from '@/features/leads/leadFormat';
import { formatDate } from '@/lib/utils/format';

const dash = <span className="crm-muted">—</span>;

/** "Buy · 3 BHK · Apartment" – the short requirement summary used in the list. */
export function requirementSummary(lead) {
  const r = lead.requirement ?? {};
  const parts = [];
  if (r.purpose) parts.push(labelOf(PURPOSES, r.purpose));
  if (r.configuration) parts.push(r.configuration);
  else if (r.bedrooms != null) parts.push(`${r.bedrooms} BHK`);
  if (r.propertyTypes?.length) parts.push(r.propertyTypes.join(', '));
  return parts.join(' · ');
}

export function locationSummary(lead) {
  return [lead.location?.locality, lead.location?.city].filter(Boolean).join(', ');
}

/**
 * Every column of the lead list. `sort` is the API sort field (absent = not sortable); `defaultVisible` is what a
 * new user sees before they customise columns. `required` columns cannot be hidden.
 */
export const LEAD_COLUMNS = [
  {
    key: 'leadCode',
    label: 'Lead ID',
    sort: 'leadCode',
    defaultVisible: true,
    render: (lead) => <span className="crm-muted">{lead.leadCode}</span>,
  },
  {
    key: 'name',
    label: 'Customer',
    sort: 'name',
    required: true,
    defaultVisible: true,
    render: (lead) => (
      <Link to={leadDetailPath(lead.id)} className="crm-strong crm-link">
        {lead.name}
      </Link>
    ),
  },
  { key: 'phone', label: 'Mobile', defaultVisible: true, render: (lead) => lead.phone },
  { key: 'email', label: 'Email', sort: 'email', defaultVisible: true, render: (lead) => lead.email ?? dash },
  { key: 'location', label: 'Location', defaultVisible: true, render: (lead) => locationSummary(lead) || dash },
  { key: 'requirement', label: 'Requirement', defaultVisible: true, render: (lead) => requirementSummary(lead) || dash },
  {
    key: 'budget',
    label: 'Budget',
    defaultVisible: true,
    render: (lead, { currency }) => formatBudget(lead.requirement?.budgetMinMinor, lead.requirement?.budgetMaxMinor, currency),
  },
  { key: 'source', label: 'Source', defaultVisible: true, render: (lead) => <SourceBadge lead={lead} /> },
  {
    key: 'stage',
    label: 'Stage',
    defaultVisible: true,
    render: (lead, { stages }) => <StageBadge stageKey={lead.stageKey} category={lead.stageCategory} stages={stages} />,
  },
  {
    key: 'priority',
    label: 'Priority',
    defaultVisible: true,
    render: (lead) => <StatusBadge domain="leadPriority" value={lead.priority} size="sm" />,
  },
  {
    key: 'owner',
    label: 'Assigned agent',
    defaultVisible: true,
    render: (lead) => lead.ownerName ?? <span className="crm-muted">Unassigned</span>,
  },
  {
    key: 'createdAt',
    label: 'Created',
    sort: 'createdAt',
    defaultVisible: true,
    render: (lead) => <span className="crm-muted">{formatDate(lead.createdAt)}</span>,
  },
  {
    key: 'lastContactedAt',
    label: 'Last contacted',
    sort: 'lastContactedAt',
    defaultVisible: true,
    render: (lead) => (lead.lastContactedAt ? <span className="crm-muted">{formatDate(lead.lastContactedAt)}</span> : dash),
  },
  {
    key: 'nextFollowUpAt',
    label: 'Next follow-up',
    sort: 'nextFollowUpAt',
    defaultVisible: true,
    render: (lead) => (lead.nextFollowUpAt ? <span className="crm-muted">{formatDate(lead.nextFollowUpAt)}</span> : dash),
  },
];

const STORAGE_KEY = 'crm.leads.columns';

/** Visible column keys from localStorage; falls back to the defaults when storage is empty, blocked or stale. */
export function loadVisibleColumns() {
  const defaults = LEAD_COLUMNS.filter((c) => c.defaultVisible).map((c) => c.key);
  try {
    const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? 'null');
    if (Array.isArray(saved)) {
      const known = saved.filter((key) => LEAD_COLUMNS.some((c) => c.key === key));
      for (const col of LEAD_COLUMNS) if (col.required && !known.includes(col.key)) known.push(col.key);
      return known;
    }
  } catch {
    /* storage unavailable: use defaults */
  }
  return defaults;
}

export function saveVisibleColumns(keys) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(keys));
  } catch {
    /* storage unavailable: the choice lasts until reload */
  }
}
