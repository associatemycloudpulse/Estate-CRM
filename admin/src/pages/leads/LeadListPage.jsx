import { useMemo, useState } from 'react';
import Dropdown from 'react-bootstrap/Dropdown';
import Form from 'react-bootstrap/Form';
import Table from 'react-bootstrap/Table';
import { Link, useSearchParams } from 'react-router-dom';
import { ChevronDown, ChevronUp, ColumnsGap, PlusLg, ThreeDotsVertical } from 'react-bootstrap-icons';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  PageHeader,
  Pagination,
  SearchBar,
} from '@/components/ui';
import { ROUTES, leadDetailPath } from '@/constants/routePaths';
import { AssignModal } from '@/features/leads/components/AssignModal';
import { BulkPriorityModal, BulkStageModal, describeBulkResult } from '@/features/leads/components/BulkModals';
import { ChangeStageModal } from '@/features/leads/components/ChangeStageModal';
import { LEAD_COLUMNS, loadVisibleColumns, saveVisibleColumns } from '@/features/leads/leadColumns';
import { stageShortName } from '@/features/leads/leadFormat';
import {
  useArchiveLead,
  useAssignLead,
  useBulkAssign,
  useBulkLeads,
  useChangeLeadStage,
  useDeleteLead,
  useLeads,
  useRestoreLead,
  useUserOptions,
} from '@/features/leads/hooks/useLeads';
import { useLookups } from '@/features/settings/hooks/useSettings';
import { useNotice } from '@/hooks/useNotice';
import { downloadFile } from '@/lib/api/download';
import { toQueryString } from '@/lib/api/query';
import { can } from '@/lib/permissions/can';
import { toIsoDate } from '@/lib/utils/format';
import { useAuthStore } from '@/store/auth.store';
import './LeadListPage.css';

const PAGE_SIZE = 10;
const EMPTY = {
  search: '',
  stageKey: '',
  stageCategory: '',
  priority: '',
  sourceId: '',
  ownerId: '',
  teamId: '',
  hasFollowUp: '',
  createdFrom: '',
  createdTo: '',
  archived: 'exclude',
};
const FILTER_KEYS = Object.keys(EMPTY);

/** The API wants full timestamps; the date inputs give plain dates, so the end date covers the whole day. */
function toApiParams(params) {
  return {
    ...params,
    createdFrom: params.createdFrom ? `${params.createdFrom}T00:00:00` : '',
    createdTo: params.createdTo ? `${params.createdTo}T23:59:59.999` : '',
  };
}

export function LeadListPage() {
  const permissions = useAuthStore((s) => s.permissions);
  const canCreate = can(permissions, 'lead:create');
  const canUpdate = can(permissions, 'lead:update');
  const canAssign = can(permissions, 'lead:assign');
  const canArchive = can(permissions, 'lead:archive');
  const canDelete = can(permissions, 'lead:delete');
  const canExport = can(permissions, 'lead:export');
  const canImport = can(permissions, 'lead:import');
  const canSelect = canUpdate || canAssign || canArchive;

  const { show } = useNotice();
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const [searchParams] = useSearchParams();
  const [params, setParams] = useState(() => ({
    page: 1,
    limit: PAGE_SIZE,
    sort: '-createdAt',
    ...EMPTY,
    stageKey: searchParams.get('stageKey') ?? '', // deep link from the pipeline board
    stageCategory: searchParams.get('stageCategory') ?? '', // deep link from the dashboard
    search: searchParams.get('search') ?? '', // from the header search box
  }));
  const [visible, setVisible] = useState(loadVisibleColumns);
  const [selected, setSelected] = useState(() => new Set());
  const [dialog, setDialog] = useState(null); // { type, lead? }

  // Follow URL deep-links (?search=, ?stageKey=) when they change while this page is already open.
  const urlSearch = searchParams.get('search') ?? '';
  const urlStageKey = searchParams.get('stageKey') ?? '';
  const urlKey = `${urlSearch}|${urlStageKey}`;
  const [seenUrlKey, setSeenUrlKey] = useState(urlKey);
  if (seenUrlKey !== urlKey) {
    setSeenUrlKey(urlKey);
    setParams((p) => ({ ...p, search: urlSearch, stageKey: urlStageKey, page: 1 }));
  }

  // A selection belongs to the page of results it was made on, so changing the page, sort or filters clears it.
  const viewKey = JSON.stringify(params);
  const [seenViewKey, setSeenViewKey] = useState(viewKey);
  if (seenViewKey !== viewKey) {
    setSeenViewKey(viewKey);
    if (selected.size) setSelected(new Set());
  }

  const apiParams = useMemo(() => toApiParams(params), [params]);
  const leads = useLeads(apiParams);
  const lookups = useLookups();
  const owners = useUserOptions(canAssign);
  const archiveLead = useArchiveLead();
  const restoreLead = useRestoreLead();
  const changeStage = useChangeLeadStage();
  const assignLead = useAssignLead();
  const bulkAssign = useBulkAssign();
  const bulkLeads = useBulkLeads();
  const deleteLead = useDeleteLead();

  const stages = lookups.data?.data.stages ?? [];
  const sources = lookups.data?.data.sources ?? [];
  const teams = lookups.data?.data.teams ?? [];
  const currency = lookups.data?.data.currency ?? 'INR';
  const setFilter = (key) => (event) => setParams((p) => ({ ...p, [key]: event.target.value, page: 1 }));
  const hasFilters = FILTER_KEYS.some((key) => params[key] !== EMPTY[key]);
  const stageFilterLabel = params.stageKey ? stageShortName(stages, params.stageKey) : '';
  const columns = LEAD_COLUMNS.filter((c) => visible.includes(c.key));
  const rows = leads.data?.data ?? [];
  const allSelected = rows.length > 0 && rows.every((r) => selected.has(r.id));
  const selectedRows = rows.filter((r) => selected.has(r.id));

  function toggleColumn(key) {
    setVisible((current) => {
      const next = current.includes(key) ? current.filter((k) => k !== key) : [...current, key];
      saveVisibleColumns(next);
      return next;
    });
  }

  function toggleSort(field) {
    setParams((p) => ({ ...p, sort: p.sort === field ? `-${field}` : field, page: 1 }));
  }
  const sortState = (field) => (params.sort === field ? 'ascending' : params.sort === `-${field}` ? 'descending' : 'none');

  const toggleRow = (id) =>
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(rows.map((r) => r.id)));

  async function handleExport() {
    setExporting(true);
    setExportError('');
    try {
      // Same filters as the table, without paging.
      const { page, limit, ...filters } = apiParams; // eslint-disable-line no-unused-vars
      await downloadFile(`/leads/export${toQueryString(filters)}`, 'leads.csv');
    } catch (error) {
      setExportError(error.message);
    } finally {
      setExporting(false);
    }
  }

  async function runBulk(verb, body) {
    try {
      const result = await bulkLeads.mutateAsync({ ...body, leadIds: selectedRows.map((r) => r.id) });
      show(describeBulkResult(verb, result.data), result.data.failed.length ? 'warning' : 'success');
      setSelected(new Set());
    } catch (error) {
      show(error.message, 'danger');
    }
    setDialog(null);
  }

  async function runSingle(action, success) {
    try {
      await action();
      show(success);
    } catch (error) {
      show(error.message, 'danger');
    }
    setDialog(null);
  }

  let body;
  if (leads.isLoading) {
    body = <LoadingSkeleton variant="table" count={6} columns={6} label="Loading leads" />;
  } else if (leads.isError) {
    body = (
      <ErrorState
        kind={leads.error?.status === 403 ? 'forbidden' : 'error'}
        onRetry={() => leads.refetch()}
        retrying={leads.isFetching}
      />
    );
  } else if (!rows.length) {
    body = (
      <EmptyState
        title={hasFilters ? 'No leads match your filters' : 'No leads yet'}
        description={hasFilters ? 'Try a different search or clear the filters.' : 'New enquiries will appear here. You can also add one manually.'}
        action={
          hasFilters ? (
            <Button onClick={() => setParams((p) => ({ ...p, ...EMPTY, page: 1 }))}>Clear filters</Button>
          ) : canCreate ? (
            <Button as={Link} to={ROUTES.leadCreate} variant="primary" icon={<PlusLg />}>
              Add lead
            </Button>
          ) : null
        }
      />
    );
  } else {
    body = (
      <>
        <div className="table-responsive crm-leads-wrap">
          <Table hover className="crm-table crm-table--scroll crm-leads-table">
            <thead>
              <tr>
                {canSelect ? (
                  <th scope="col" className="crm-leads-col--select">
                    <Form.Check aria-label="Select all leads on this page" checked={allSelected} onChange={toggleAll} />
                  </th>
                ) : null}
                {columns.map((col) => (
                  <th
                    key={col.key}
                    scope="col"
                    className={`crm-leads-col--${col.key}`}
                    aria-sort={col.sort ? sortState(col.sort) : undefined}
                  >
                    {col.sort ? (
                      <button
                        type="button"
                        className="btn btn-link p-0 text-reset text-decoration-none fw-semibold"
                        onClick={() => toggleSort(col.sort)}
                        aria-label={`Sort by ${col.label}`}
                      >
                        {col.label}
                        {params.sort === col.sort ? <ChevronUp className="ms-1" aria-hidden /> : null}
                        {params.sort === `-${col.sort}` ? <ChevronDown className="ms-1" aria-hidden /> : null}
                      </button>
                    ) : (
                      col.label
                    )}
                  </th>
                ))}
                <th scope="col" className="crm-leads-col--actions">
                  <span className="visually-hidden">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((lead) => {
                const archived = Boolean(lead.archivedAt);
                return (
                  <tr key={lead.id} className={selected.has(lead.id) ? 'table-active' : undefined}>
                    {canSelect ? (
                      <td className="crm-leads-col--select">
                        <Form.Check
                          aria-label={`Select ${lead.name}`}
                          checked={selected.has(lead.id)}
                          onChange={() => toggleRow(lead.id)}
                        />
                      </td>
                    ) : null}
                    {columns.map((col) => (
                      <td key={col.key} className={`crm-leads-col--${col.key}`}>
                        <span className="crm-leads-cell">{col.render(lead, { stages, currency })}</span>
                      </td>
                    ))}
                    <td className="crm-leads-col--actions">
                      <Dropdown align="end">
                        <Dropdown.Toggle
                          variant="link"
                          size="sm"
                          className="p-1 text-reset"
                          aria-label={`Actions for ${lead.name}`}
                          bsPrefix="btn"
                        >
                          <ThreeDotsVertical aria-hidden />
                        </Dropdown.Toggle>
                        <Dropdown.Menu>
                          <Dropdown.Item as={Link} to={leadDetailPath(lead.id)}>
                            View
                          </Dropdown.Item>
                          {canUpdate && !archived ? (
                            <Dropdown.Item as={Link} to={`${leadDetailPath(lead.id)}?edit=1`}>
                              Edit
                            </Dropdown.Item>
                          ) : null}
                          {canUpdate && !archived ? (
                            <Dropdown.Item onClick={() => setDialog({ type: 'stage', lead })}>Change stage</Dropdown.Item>
                          ) : null}
                          {canAssign && !archived && (!lead.ownerId || can(permissions, 'lead:reassign')) ? (
                            <Dropdown.Item onClick={() => setDialog({ type: 'assign', lead })}>
                              {lead.ownerId ? 'Reassign' : 'Assign'}
                            </Dropdown.Item>
                          ) : null}
                          {canArchive ? (
                            <Dropdown.Item onClick={() => setDialog({ type: archived ? 'restore' : 'archive', lead })}>
                              {archived ? 'Restore' : 'Archive'}
                            </Dropdown.Item>
                          ) : null}
                          {canDelete && archived ? (
                            <>
                              <Dropdown.Divider />
                              <Dropdown.Item className="text-danger" onClick={() => setDialog({ type: 'delete', lead })}>
                                Delete permanently
                              </Dropdown.Item>
                            </>
                          ) : null}
                        </Dropdown.Menu>
                      </Dropdown>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        </div>
        <Pagination meta={leads.data.meta} onPageChange={(page) => setParams((p) => ({ ...p, page }))} className="crm-mt-3" />
      </>
    );
  }

  const target = dialog?.lead;
  const today = toIsoDate(new Date());
  return (
    <div className="crm-stack crm-stack--lg">
      <PageHeader
        title={stageFilterLabel ? `${stageFilterLabel} leads` : 'Leads'}
        subtitle={
          stageFilterLabel
            ? `Showing leads in the ${stageFilterLabel} stage. Clear the stage filter to see the full list.`
            : 'Search, filter and manage the enquiry pipeline.'
        }
        actions={
          <>
            {canExport ? (
              <Button onClick={handleExport} loading={exporting}>
                Export CSV
              </Button>
            ) : null}
            {canImport ? (
              <Button as={Link} to={ROUTES.leadImport}>
                Import
              </Button>
            ) : null}
            {canCreate ? (
              <Button as={Link} to={ROUTES.leadCreate} variant="primary" icon={<PlusLg />}>
                Add lead
              </Button>
            ) : null}
          </>
        }
      />
      {exportError ? (
        <div className="alert alert-danger crm-flush" role="alert">
          {exportError}
        </div>
      ) : null}

      <div className="crm-toolbar">
        <div className="crm-toolbar__primary">
          <SearchBar
            ariaLabel="Search leads"
            placeholder="Search name, Lead ID, phone or email"
            value={params.search}
            loading={leads.isFetching && !leads.isLoading}
            onSearch={(search) => setParams((p) => ({ ...p, search, page: 1 }))}
            className="crm-grow"
          />
          <Dropdown autoClose="outside" align="end">
            <Dropdown.Toggle variant="light" className="crm-fit" aria-label="Choose columns">
              <ColumnsGap className="me-1" aria-hidden /> Columns
            </Dropdown.Toggle>
            <Dropdown.Menu className="px-3 py-2">
              {LEAD_COLUMNS.map((col) => (
                <Form.Check
                  key={col.key}
                  id={`col-${col.key}`}
                  type="checkbox"
                  label={col.label}
                  checked={visible.includes(col.key)}
                  disabled={col.required}
                  onChange={() => toggleColumn(col.key)}
                />
              ))}
            </Dropdown.Menu>
          </Dropdown>
        </div>
        <div className="crm-toolbar__filters">
          <Form.Select aria-label="Filter by stage" value={params.stageKey} onChange={setFilter('stageKey')}>
            <option value="">All stages</option>
            {stages.map((s) => (
              <option key={s.key} value={s.key}>
                {stageShortName(stages, s.key)}
              </option>
            ))}
          </Form.Select>
          <Form.Select aria-label="Filter by priority" value={params.priority} onChange={setFilter('priority')}>
            <option value="">All priorities</option>
            <option value="hot">Hot</option>
            <option value="warm">Warm</option>
            <option value="cold">Cold</option>
          </Form.Select>
          <Form.Select aria-label="Filter by source" value={params.sourceId} onChange={setFilter('sourceId')}>
            <option value="">All sources</option>
            {sources.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Form.Select>
          {canAssign ? (
            <Form.Select aria-label="Filter by owner" value={params.ownerId} onChange={setFilter('ownerId')}>
              <option value="">All owners</option>
              {(owners.data?.data ?? []).map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </Form.Select>
          ) : null}
          {teams.length ? (
            <Form.Select aria-label="Filter by team" value={params.teamId} onChange={setFilter('teamId')}>
              <option value="">All teams</option>
              {teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </Form.Select>
          ) : null}
          <Form.Select aria-label="Filter by follow-up" value={params.hasFollowUp} onChange={setFilter('hasFollowUp')}>
            <option value="">Any follow-up</option>
            <option value="true">Has follow-up</option>
            <option value="false">No follow-up</option>
          </Form.Select>
          <Form.Control
            type="date"
            aria-label="Created from"
            value={params.createdFrom}
            max={params.createdTo && params.createdTo < today ? params.createdTo : today}
            onChange={setFilter('createdFrom')}
          />
          <Form.Control
            type="date"
            aria-label="Created to"
            value={params.createdTo}
            min={params.createdFrom || undefined}
            max={today}
            onChange={setFilter('createdTo')}
          />
          <Form.Select aria-label="Archived leads" value={params.archived} onChange={setFilter('archived')}>
            <option value="exclude">Active leads</option>
            <option value="only">Archived only</option>
            <option value="include">Active and archived</option>
          </Form.Select>
          {hasFilters ? (
            <Button onClick={() => setParams((p) => ({ ...p, ...EMPTY, page: 1 }))}>Reset</Button>
          ) : null}
        </div>
      </div>

      {selectedRows.length ? (
        <div className="crm-toolbar" role="region" aria-label="Bulk actions">
          <strong>{selectedRows.length} selected</strong>
          <div className="crm-cluster">
            {canAssign ? <Button onClick={() => setDialog({ type: 'bulk-assign' })}>Assign</Button> : null}
            {canUpdate ? <Button onClick={() => setDialog({ type: 'bulk-stage' })}>Change stage</Button> : null}
            {canUpdate ? <Button onClick={() => setDialog({ type: 'bulk-priority' })}>Set priority</Button> : null}
            {canArchive ? <Button onClick={() => setDialog({ type: 'bulk-archive' })}>Archive</Button> : null}
            {canArchive ? <Button onClick={() => setDialog({ type: 'bulk-restore' })}>Restore</Button> : null}
            <Button onClick={() => setSelected(new Set())}>Clear selection</Button>
          </div>
        </div>
      ) : null}

      {body}

      {dialog?.type === 'stage' ? (
        <ChangeStageModal
          lead={target}
          lookups={lookups.data.data}
          onClose={() => setDialog(null)}
          onSubmit={async (b) => {
            await changeStage.mutateAsync({ id: target.id, body: b });
            show('Stage updated.');
            setDialog(null);
          }}
        />
      ) : null}
      {dialog?.type === 'assign' ? (
        <AssignModal
          title={target.ownerId ? `Reassign ${target.name}` : `Assign ${target.name}`}
          owners={owners.data?.data ?? []}
          currentOwnerId={target.ownerId}
          onClose={() => setDialog(null)}
          onSubmit={async (b) => {
            await assignLead.mutateAsync({ id: target.id, body: b });
            show('Lead assigned.');
            setDialog(null);
          }}
        />
      ) : null}
      {dialog?.type === 'bulk-assign' ? (
        <AssignModal
          title={`Assign ${selectedRows.length} lead${selectedRows.length === 1 ? '' : 's'}`}
          description="Leads that already belong to the chosen person, or that you may not reassign, are skipped."
          owners={owners.data?.data ?? []}
          onClose={() => setDialog(null)}
          onSubmit={async (b) => {
            const res = await bulkAssign.mutateAsync({ ...b, leadIds: selectedRows.map((r) => r.id) });
            show(
              `Assigned ${res.data.assigned} lead${res.data.assigned === 1 ? '' : 's'}.${res.data.skipped.length ? ` ${res.data.skipped.length} skipped.` : ''}`,
              res.data.skipped.length ? 'warning' : 'success',
            );
            setSelected(new Set());
            setDialog(null);
          }}
        />
      ) : null}
      {dialog?.type === 'bulk-stage' ? (
        <BulkStageModal
          count={selectedRows.length}
          lookups={lookups.data.data}
          onClose={() => setDialog(null)}
          onSubmit={(b) => runBulk('Updated', b)}
        />
      ) : null}
      {dialog?.type === 'bulk-priority' ? (
        <BulkPriorityModal count={selectedRows.length} onClose={() => setDialog(null)} onSubmit={(b) => runBulk('Updated', b)} />
      ) : null}
      {dialog?.type === 'bulk-archive' ? (
        <ConfirmDialog
          title={`Archive ${selectedRows.length} lead${selectedRows.length === 1 ? '' : 's'}?`}
          description="Archived leads are hidden from the active list and become read-only. History is kept and you can restore them later."
          confirmText="Archive"
          onClose={() => setDialog(null)}
          onConfirm={() => runBulk('Archived', { action: 'archive' })}
        />
      ) : null}
      {dialog?.type === 'bulk-restore' ? (
        <ConfirmDialog
          title={`Restore ${selectedRows.length} lead${selectedRows.length === 1 ? '' : 's'}?`}
          confirmText="Restore"
          onClose={() => setDialog(null)}
          onConfirm={() => runBulk('Restored', { action: 'restore' })}
        />
      ) : null}
      {dialog?.type === 'archive' ? (
        <ConfirmDialog
          title={`Archive ${target.name}?`}
          description="Archived leads are hidden from the active list and become read-only. History is kept and you can restore the lead later."
          confirmText="Archive"
          onClose={() => setDialog(null)}
          onConfirm={() => runSingle(() => archiveLead.mutateAsync(target.id), 'Lead archived.')}
        />
      ) : null}
      {dialog?.type === 'restore' ? (
        <ConfirmDialog
          title={`Restore ${target.name}?`}
          description="The lead returns to the active list."
          confirmText="Restore"
          onClose={() => setDialog(null)}
          onConfirm={() => runSingle(() => restoreLead.mutateAsync(target.id), 'Lead restored.')}
        />
      ) : null}
      {dialog?.type === 'delete' ? (
        <ConfirmDialog
          danger
          title={`Delete ${target.name} permanently?`}
          description="This cannot be undone. Only leads archived for longer than the retention period, and without bookings, can be deleted. The activity history is kept."
          confirmText="Delete permanently"
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            await deleteLead.mutateAsync(target.id);
            show('Lead deleted permanently.');
          }}
        />
      ) : null}
    </div>
  );
}
