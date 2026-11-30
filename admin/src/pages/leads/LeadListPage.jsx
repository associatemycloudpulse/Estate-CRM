import { useMemo, useState } from 'react';
import Dropdown from 'react-bootstrap/Dropdown';
import Form from 'react-bootstrap/Form';
import { DatePicker } from '@/components/forms/DatePicker';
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
  FloatingMenu,
} from '@/components/ui';
import { ROUTES, leadDetailPath } from '@/constants/routePaths';
import { AssignModal } from '@/features/leads/components/AssignModal';
import { ChangeStageModal } from '@/features/leads/components/ChangeStageModal';
import { LeadBulkActions } from '@/features/leads/components/LeadBulkActions';
import { LEAD_COLUMNS, loadVisibleColumns, saveVisibleColumns } from '@/features/leads/leadColumns';
import { stageShortName } from '@/features/leads/leadFormat';
import {
  useArchiveLead,
  useAssignLead,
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
import { can, leadEntryBlocked } from '@/lib/permissions/can';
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
  const roleKey = useAuthStore((s) => s.user?.roleKey);
  const access = useAuthStore((s) => s.access);
  const entryBlocked = leadEntryBlocked(roleKey, access);
  const canCreate = can(permissions, 'lead:create') && !entryBlocked;
  const canUpdate = can(permissions, 'lead:update');
  const canAssign = can(permissions, 'lead:assign');
  const canArchive = can(permissions, 'lead:archive');
  const canDelete = can(permissions, 'lead:delete');
  const canExport = can(permissions, 'lead:export');
  const canImport = can(permissions, 'lead:import') && !entryBlocked;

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
  const [dialog, setDialog] = useState(null); // { type, lead? }
  const [selected, setSelected] = useState([]); // ids ticked on the page being shown

  // Follow URL deep-links (?search=, ?stageKey=) when they change while this page is already open.
  const urlSearch = searchParams.get('search') ?? '';
  const urlStageKey = searchParams.get('stageKey') ?? '';
  const urlKey = `${urlSearch}|${urlStageKey}`;
  const [seenUrlKey, setSeenUrlKey] = useState(urlKey);
  if (seenUrlKey !== urlKey) {
    setSeenUrlKey(urlKey);
    setParams((p) => ({ ...p, search: urlSearch, stageKey: urlStageKey, page: 1 }));
  }

  // Another page or filter shows other leads, so a selection never carries over to rows nobody can see.
  const paramsKey = JSON.stringify(params);
  const [seenParamsKey, setSeenParamsKey] = useState(paramsKey);
  if (seenParamsKey !== paramsKey) {
    setSeenParamsKey(paramsKey);
    setSelected([]);
  }

  const apiParams = useMemo(() => toApiParams(params), [params]);
  const leads = useLeads(apiParams);
  const lookups = useLookups();
  const owners = useUserOptions(canAssign);
  const archiveLead = useArchiveLead();
  const restoreLead = useRestoreLead();
  const changeStage = useChangeLeadStage();
  const assignLead = useAssignLead();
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
  const selectable = canUpdate || canArchive;
  const selectedLeads = rows.filter((r) => selected.includes(r.id));
  const allSelected = rows.length > 0 && selectedLeads.length === rows.length;
  const toggleSelected = (id) => setSelected((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));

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
                {selectable ? (
                  <th scope="col" className="crm-leads-col--select">
                    <Form.Check
                      type="checkbox"
                      id="select-all-leads"
                      aria-label="Select all leads on this page"
                      checked={allSelected}
                      ref={(input) => {
                        if (input) input.indeterminate = selectedLeads.length > 0 && !allSelected;
                      }}
                      onChange={() => setSelected(allSelected ? [] : rows.map((r) => r.id))}
                    />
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
                  <tr key={lead.id} className={selected.includes(lead.id) ? 'table-active' : undefined}>
                    {selectable ? (
                      <td className="crm-leads-col--select">
                        <Form.Check
                          type="checkbox"
                          id={`select-lead-${lead.id}`}
                          aria-label={`Select ${lead.name}`}
                          checked={selected.includes(lead.id)}
                          onChange={() => toggleSelected(lead.id)}
                        />
                      </td>
                    ) : null}
                    {columns.map((col) => (
                      <td key={col.key} className={`crm-leads-col--${col.key}`}>
                        <span className="crm-leads-cell">
                          {col.key === 'owner' && !lead.ownerId && canAssign && !archived ? (
                            <Button
                              variant="primary"
                              size="sm"
                              className="crm-leads-assign-btn"
                              onClick={() => setDialog({ type: 'assign', lead })}
                            >
                              Assign
                            </Button>
                          ) : (
                            col.render(lead, { stages, currency })
                          )}
                        </span>
                      </td>
                    ))}
                    <td className="crm-leads-col--actions">
                      <Dropdown align="end" drop="up">
                        <Dropdown.Toggle
                          variant="link"
                          size="sm"
                          className="p-1 text-reset"
                          aria-label={`Actions for ${lead.name}`}
                          bsPrefix="btn"
                        >
                          <ThreeDotsVertical aria-hidden />
                        </Dropdown.Toggle>
                        <FloatingMenu>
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
                        </FloatingMenu>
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
          <Form.Select aria-label="Filter by lead temperature" value={params.priority} onChange={setFilter('priority')}>
            <option value="">All temperatures</option>
            <option value="hot">Hot</option>
            <option value="warm">Warm</option>
            <option value="cold">Cold</option>
            <option value="not_assessed">Not assessed</option>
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
          <DatePicker
            aria-label="Created from"
            value={params.createdFrom}
            max={params.createdTo && params.createdTo < today ? params.createdTo : today}
            onChange={(date) => setFilter('createdFrom')({ target: { value: date } })}
          />
          <DatePicker
            aria-label="Created to"
            value={params.createdTo}
            min={params.createdFrom || undefined}
            max={today}
            onChange={(date) => setFilter('createdTo')({ target: { value: date } })}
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

      {selectable ? (
        <LeadBulkActions
          key={paramsKey}
          leads={selectedLeads}
          lookups={lookups.data?.data}
          canUpdate={canUpdate}
          canArchive={canArchive}
          onSelectionChange={setSelected}
        />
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
