import { Fragment, useState } from 'react';
import Form from 'react-bootstrap/Form';
import { DatePicker } from '@/components/forms/DatePicker';
import Table from 'react-bootstrap/Table';
import { Button, EmptyState, ErrorState, LoadingSkeleton, PageHeader, Pagination, SearchBar, StackedWhen } from '@/components/ui';
import { useAuditActions, useAuditLogs } from '@/features/audit-logs/hooks/useAuditLogs';
import { auditLogsApi } from '@/features/audit-logs/api/audit-logs.api';
import { useNotice } from '@/hooks/useNotice';
import { can } from '@/lib/permissions/can';
import { useAuthStore } from '@/store/auth.store';
import { formatDate, toIsoDate } from '@/lib/utils/format';
import './AuditLogsPage.css';

const EMPTY = { search: '', action: '', from: '', to: '' };

/** "assignedAgentId" or "max_open_leads" -> "Assigned agent id" / "Max open leads". */
function readable(key) {
  const words = String(key)
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
    .toLowerCase();
  return words ? words[0].toUpperCase() + words.slice(1) : String(key);
}

const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
const isPlain = (v) => ['string', 'number', 'boolean'].includes(typeof v);

/** Shows a stored value the way a person would write it: lists as tags, records as named lines, never raw data. */
function Value({ value }) {
  if (value == null || value === '') return <span className="crm-muted">—</span>;
  if (typeof value === 'boolean') return <span>{value ? 'Yes' : 'No'}</span>;
  if (Array.isArray(value)) {
    if (!value.length) return <span className="crm-muted">None</span>;
    if (value.every(isPlain)) {
      return (
        <ul className="crm-audit-chips">
          {value.map((item, i) => (
            <li key={`${item}-${i}`} className="crm-audit-chip">
              {String(item)}
            </li>
          ))}
        </ul>
      );
    }
    return (
      <ul className="crm-audit-records">
        {value.map((item, i) => (
          <li key={i}>
            <Value value={item} />
          </li>
        ))}
      </ul>
    );
  }
  if (typeof value === 'object') {
    const pairs = Object.entries(value);
    if (!pairs.length) return <span className="crm-muted">None</span>;
    return (
      <dl className="crm-audit-kv">
        {pairs.map(([key, item]) => (
          <div key={key}>
            <dt>{readable(key)}</dt>
            <dd>
              <Value value={item} />
            </dd>
          </div>
        ))}
      </dl>
    );
  }
  return <span className="crm-audit-text">{typeof value === 'string' && ISO_TIME.test(value) ? formatDate(value) : String(value)}</span>;
}

function Changes({ entry }) {
  const keys = Object.keys(entry.changes?.after ?? {});
  return (
    <div className="crm-audit-detail">
      {keys.length ? (
        <section>
          <h3 className="crm-audit-heading">What changed</h3>
          <div className="crm-audit-diff" role="table" aria-label="Field changes">
            <div className="crm-audit-diff__head" role="row">
              <span role="columnheader">Field</span>
              <span role="columnheader">Before</span>
              <span role="columnheader">After</span>
            </div>
            {keys.map((k) => (
              <div key={k} className="crm-audit-diff__row" role="row">
                <div className="crm-audit-diff__field" role="rowheader">
                  {readable(k)}
                </div>
                <div className="crm-audit-diff__cell" role="cell" data-label="Before">
                  <Value value={entry.changes.before?.[k]} />
                </div>
                <div className="crm-audit-diff__cell" role="cell" data-label="After">
                  <Value value={entry.changes.after?.[k]} />
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : (
        <p className="crm-muted crm-flush">No field changes recorded.</p>
      )}

      {entry.meta ? (
        <section className="crm-audit-block">
          <h3 className="crm-audit-heading">More information</h3>
          <Value value={entry.meta} />
        </section>
      ) : null}

      <div className="crm-audit-foot">
        <span>Request {entry.requestId ?? '—'}</span>
        <span>IP {entry.ip ?? '—'}</span>
      </div>
    </div>
  );
}

/** Append-only history of who did what. Read-only; entries cannot be edited or deleted. */
export function AuditLogsPage() {
  const [filters, setFilters] = useState(EMPTY);
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState(null);
  const logs = useAuditLogs({ ...filters, page, limit: 25 });
  const actions = useAuditActions();
  const hasFilters = Object.values(filters).some(Boolean);
  const canExport = can(useAuthStore((s) => s.permissions), 'audit:export');
  const { show } = useNotice();
  const [exporting, setExporting] = useState(false);

  /** Downloads the entries that match the current filters. The export itself is recorded in this log. */
  async function exportCsv() {
    setExporting(true);
    try {
      const blob = await auditLogsApi.exportCsv(Object.fromEntries(Object.entries(filters).filter(([, v]) => v)));
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'audit-log.csv';
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      show('Audit log exported. The export was recorded.');
    } catch (error) {
      show(error.message, 'danger');
    } finally {
      setExporting(false);
    }
  }

  const set = (patch) => {
    setFilters((f) => ({ ...f, ...patch }));
    setPage(1);
  };

  let body;
  if (logs.isLoading) body = <LoadingSkeleton variant="table" count={8} columns={4} label="Loading audit log" />;
  else if (logs.isError) {
    body = (
      <ErrorState
        kind={logs.error?.status === 403 ? 'forbidden' : 'error'}
        onRetry={() => logs.refetch()}
        retrying={logs.isFetching}
      />
    );
  } else if (!logs.data.data.length) {
    body = (
      <EmptyState
        title={hasFilters ? 'No entries match your filters' : 'No activity recorded yet'}
        action={hasFilters ? <Button onClick={() => set(EMPTY)}>Clear filters</Button> : null}
      />
    );
  } else {
    body = (
      <>
        <div className="table-responsive crm-audit-table">
          <Table className="crm-table crm-table--scroll">
            <thead>
              <tr>
                <th scope="col">When</th>
                <th scope="col">Who</th>
                <th scope="col">Action</th>
                <th scope="col">Summary</th>
                <th scope="col">
                  <span className="visually-hidden">Details</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {logs.data.data.map((e) => {
                const open = openId === e.id;
                return (
                  <Fragment key={e.id}>
                    <tr className={open ? 'is-open' : undefined}>
                      <td><StackedWhen value={e.createdAt} /></td>
                      <td>{e.actorName ?? 'System'}</td>
                      <td>
                        <span className="crm-audit-action">{e.action}</span>
                      </td>
                      <td>{e.summary ?? '—'}</td>
                      <td className="crm-end">
                        <Button size="sm" variant={open ? 'default' : 'primary'} className="crm-audit-toggle" aria-expanded={open} onClick={() => setOpenId(open ? null : e.id)}>
                          {open ? 'Hide' : 'Details'}
                        </Button>
                      </td>
                    </tr>
                    {open ? (
                      <tr className="crm-audit-expand">
                        <td colSpan={5} className="crm-audit-detail-cell" data-label="">
                          <Changes entry={e} />
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })}
            </tbody>
          </Table>
        </div>
        <Pagination meta={logs.data.meta} onPageChange={setPage} className="crm-mt-3" />
      </>
    );
  }

  return (
    <div className="crm-stack crm-stack--lg">
      <PageHeader
        title="Audit logs"
        subtitle="A permanent record of changes. Entries cannot be edited or removed."
        actions={canExport ? <Button onClick={exportCsv} loading={exporting}>Export CSV</Button> : null}
      />
      <div className="crm-cluster crm-cluster--bottom crm-audit-filters">
        <SearchBar
          ariaLabel="Search audit log"
          placeholder="Search summary, action or person"
          value={filters.search}
          loading={logs.isFetching && !logs.isLoading}
          onSearch={(search) => set({ search })}
          className="crm-grow"
        />
        <Form.Select aria-label="Filter by action" value={filters.action} onChange={(e) => set({ action: e.target.value })} className="crm-fit">
          <option value="">All actions</option>
          {(actions.data?.data ?? []).map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </Form.Select>
        <DatePicker
          aria-label="From date"
          value={filters.from}
          max={filters.to && filters.to < toIsoDate(new Date()) ? filters.to : toIsoDate(new Date())}
          onChange={(from) => set({ from })}
          wrapperClassName="crm-datepicker--fixed"
        />
        <DatePicker
          aria-label="To date"
          value={filters.to}
          min={filters.from || undefined}
          max={toIsoDate(new Date())}
          onChange={(to) => set({ to })}
          wrapperClassName="crm-datepicker--fixed"
        />
      </div>
      {body}
    </div>
  );
}
