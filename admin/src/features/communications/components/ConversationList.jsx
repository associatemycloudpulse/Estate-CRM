import Form from 'react-bootstrap/Form';
import { EmptyState, ErrorState, LoadingSkeleton, SearchBar, StatusBadge } from '@/components/ui';
import { UserAvatar } from '@/features/auth/components/UserAvatar';
import { formatDate } from '@/lib/utils/format';

export const CONVERSATION_STATUS_LABELS = { open: 'Open', pending: 'Pending', resolved: 'Resolved' };
const STATUS_TONE = { open: 'info', pending: 'warning', resolved: 'success' };
const CHANNEL_LABELS = { whatsapp: 'WhatsApp', email: 'Email' };

/** Left panel: search, filters and the conversations they leave. Filtering happens on the server, so it covers every conversation. */
export function ConversationList({ filters, onFilters, owners, inbox, selectedId, onSelect }) {
  const rows = inbox.data?.data ?? [];
  const filtered = Boolean(filters.q || filters.channel || filters.unread || filters.assignee || filters.status);
  const set = (key) => (e) => onFilters({ ...filters, [key]: e.target.value });

  let list;
  if (inbox.isLoading) list = <LoadingSkeleton count={4} label="Loading conversations" />;
  else if (inbox.isError) list = <ErrorState compact kind={inbox.error?.status === 403 ? 'forbidden' : 'error'} onRetry={() => inbox.refetch()} retrying={inbox.isFetching} />;
  else if (!rows.length) {
    list = filtered ? (
      <EmptyState compact title="No conversations match" description="Try a different search or clear the filters." />
    ) : (
      <EmptyState compact title="No conversations yet" description="Messages you send to leads, and their replies, show up here." />
    );
  } else {
    list = (
      <ul className="crm-list crm-inbox__list">
        {rows.map((r) => (
          <li key={r.leadId}>
            <button type="button" className={`crm-inbox__item ${r.leadId === selectedId ? 'crm-inbox__item--active' : ''}`} onClick={() => onSelect(r.leadId)} aria-label={`Open conversation with ${r.leadName}`}>
              <UserAvatar user={{ name: r.leadName }} size="2.5rem" />
              <div className="crm-inbox__body">
              <div className="crm-cluster crm-cluster--between crm-cluster--nowrap">
                <span className="crm-strong crm-truncate">{r.leadName}</span>
                {r.unread ? (
                  <StatusBadge tone="accent" size="sm" dot={false}>
                    {r.unread} new
                  </StatusBadge>
                ) : null}
              </div>
              <div className="crm-inbox__preview crm-small crm-muted">
                {r.last.direction === 'out' ? 'You: ' : ''}
                {r.last.body}
              </div>
              <div className="crm-inbox__foot crm-small crm-muted">
                <span>{formatDate(r.last.at)}</span>
                <span className="crm-inbox__tags">
                  {r.channels.map((c) => CHANNEL_LABELS[c] ?? c).join(' · ')}
                  {r.status !== 'open' ? (
                    <StatusBadge tone={STATUS_TONE[r.status]} size="sm" dot={false}>
                      {CONVERSATION_STATUS_LABELS[r.status]}
                    </StatusBadge>
                  ) : null}
                </span>
              </div>
              <div className="crm-small crm-muted crm-truncate">{r.ownerName ? `Assigned to ${r.ownerName}` : 'Unassigned'}</div>
              </div>
            </button>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <>
      <div className="crm-inbox__filters">
        <SearchBar ariaLabel="Search conversations" placeholder="Search name, code or phone" value={filters.q} onSearch={(q) => onFilters({ ...filters, q })} loading={inbox.isFetching && !inbox.isLoading} />
        <div className="crm-inbox__selects">
          <Form.Select size="sm" aria-label="Channel" value={filters.channel} onChange={set('channel')}>
            <option value="">All channels</option>
            <option value="whatsapp">WhatsApp</option>
            <option value="email">Email</option>
          </Form.Select>
          <Form.Select size="sm" aria-label="Status" value={filters.status} onChange={set('status')}>
            <option value="">Any status</option>
            {Object.entries(CONVERSATION_STATUS_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Form.Select>
          <Form.Select size="sm" aria-label="Assigned agent" value={filters.assignee} onChange={set('assignee')}>
            <option value="">Anyone</option>
            <option value="me">Assigned to me</option>
            <option value="unassigned">Unassigned</option>
            {owners.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </Form.Select>
          <Form.Check type="switch" className="crm-filter-switch" id="inbox-unread" label="Unread only" checked={Boolean(filters.unread)} onChange={(e) => onFilters({ ...filters, unread: e.target.checked ? 'true' : '' })} />
        </div>
      </div>
      {list}
    </>
  );
}
