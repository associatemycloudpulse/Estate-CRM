import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import Dropdown from 'react-bootstrap/Dropdown';
import Form from 'react-bootstrap/Form';
import { Link } from 'react-router-dom';
import { CardList, GripVertical, PlusLg } from 'react-bootstrap-icons';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  NoticeBanner,
  PageHeader,
  SearchBar,
  StackedWhen,
  StatusBadge,
} from '@/components/ui';
import { ROUTES, companySettingsPath, leadDetailPath } from '@/constants/routePaths';
import { ChangeStageModal } from '@/features/leads/components/ChangeStageModal';
import { PipelineCard } from '@/features/leads/components/PipelineCard';
import { CARD_FIELDS, loadCardFields, loadPipelineView, saveCardFields, savePipelineView } from '@/features/leads/pipelineCard';
import { compactMoney, sourceText, stageAllows,stageShortName, toneForCategory } from '@/features/leads/leadFormat';
import { useChangeLeadStage, usePipelineBoard, useUserOptions } from '@/features/leads/hooks/useLeads';
import { firstOpenStage, moveStage, stagePayload } from '@/features/leads/stageOrder';
import { useLookups, useSettings, useUpdateStages } from '@/features/settings/hooks/useSettings';
import { useNotice } from '@/hooks/useNotice';
import { can } from '@/lib/permissions/can';
import { useAuthStore } from '@/store/auth.store';
import './LeadPipelinePage.css';
import '@/components/ui/Board.css';

const PER_COLUMN = 20;
const EMPTY = { search: '', priority: '', ownerId: '', teamId: '', stalled: false };

const PRIORITY_GROUPS = [
  ['hot', 'Hot'],
  ['warm', 'Warm'],
  ['cold', 'Cold'],
  ['not_assessed', 'Not assessed'],
];

/** Splits one stage's leads into Hot / Warm / Cold subgroups (empty ones are dropped, unknown priorities go last). */
function groupByPriority(leads) {
  const known = new Set(PRIORITY_GROUPS.map(([key]) => key));
  const groups = PRIORITY_GROUPS.map(([key, label]) => ({ key, label, leads: leads.filter((l) => l.priority === key) }));
  const other = leads.filter((l) => !known.has(l.priority));
  if (other.length) groups.push({ key: 'other', label: 'Other', leads: other });
  return groups.filter((g) => g.leads.length > 0);
}

const COLUMNS = ['Name', 'Phone', 'Email', 'Owner', 'Location', 'Source', 'In stage since', 'Created', 'Tags', 'Move to'];

/** One fixed-width cell; an empty value shows — so columns never shift. data-label is the caption on phones. */
function Cell({ label, className = '', children }) {
  const empty = children == null || children === '';
  return (
    <span className={`crm-pipe__cell ${className}`} data-label={label} title={typeof children === 'string' ? children : undefined}>
      {empty ? <span className="crm-muted">—</span> : children}
    </span>
  );
}

/** The stages a person may move this lead to by hand: never Won or Cancelled, which follow the booking. */
const targetsFor = (stages, lead) =>
  stages.filter((s) => s.key !== lead.stageKey && s.category !== 'won' && s.category !== 'cancelled' && stageAllows(stages, lead.stageKey, s.key));

/** One lead row. Won leads are fixed in place; everyone else can be dragged when the user can edit leads. */
function LeadRow({ lead, stages, canMove, onDragStart, onDragEnd, onMove }) {
  const moveTargets = targetsFor(stages, lead);
  const movable = canMove && lead.stageCategory !== 'won';
  const place = [lead.location?.locality, lead.location?.city].filter(Boolean).join(', ');
  return (
    <li
      className={`crm-pipe__row ${movable ? 'is-movable' : ''}`}
      draggable={movable}
      onDragStart={movable ? () => onDragStart(lead) : undefined}
      onDragEnd={onDragEnd}
    >
      <div className="crm-pipe__cell crm-pipe__who" data-label="Name">
        <Link to={leadDetailPath(lead.id)} className="crm-pipe__name">
          {lead.name}
        </Link>
        <span className="crm-pipe__code">{lead.leadCode}</span>
        {lead.stalled ? (
          <span className="crm-pipe__stalled">
            <StatusBadge tone="warning" size="sm" dot={false}>
              Stalled · {lead.daysInStage}d
            </StatusBadge>
          </span>
        ) : null}
      </div>
      <Cell label="Phone" className="crm-pipe__phone">{lead.phone}</Cell>
      <Cell label="Email">{lead.email}</Cell>
      <Cell label="Owner">{lead.ownerName ?? 'Unassigned'}</Cell>
      <Cell label="Location">{place}</Cell>
      <Cell label="Source">{sourceText(lead)}</Cell>
      <Cell label="In stage since">{lead.stageEnteredAt ? <StackedWhen value={lead.stageEnteredAt} /> : ''}</Cell>
      <Cell label="Created">{lead.createdAt ? <StackedWhen value={lead.createdAt} /> : ''}</Cell>
      <Cell label="Tags">{(lead.tags ?? []).join(', ')}</Cell>
      <span className="crm-pipe__cell crm-pipe__action" data-label="Move to">
        {movable ? (
          <Form.Select size="sm" aria-label={`Move ${lead.name} to stage`} value="" onChange={(e) => e.target.value && onMove(lead, e.target.value)}>
            <option value="">Move to…</option>
            {moveTargets.map((s) => (
              <option key={s.key} value={s.key}>
                {stageShortName(stages, s.key)}
              </option>
            ))}
          </Form.Select>
        ) : (
          <span className="crm-muted">—</span>
        )}
      </span>
    </li>
  );
}

/**
 * Pipeline in two views over the same data. Board: the stages side by side as columns of cards, with the details each
 * person chose. List: every stage a full-width section of rows. In both, a lead moves by dragging it onto another stage
 * or by its "Move to…" menu (the keyboard / touch route).
 * Won is never a drop target: a lead becomes Won only when its booking is confirmed. Lost asks for a reason first.
 */
export function LeadPipelinePage() {
  const permissions = useAuthStore((s) => s.permissions);
  const canUpdate = can(permissions, 'lead:update');
  const canAssign = can(permissions, 'lead:assign');
  const canCreate = can(permissions, 'lead:create');
  const canEditStages = can(permissions, 'settings:manage');
  const [view, setView] = useState(loadPipelineView);
  const [cardFields, setCardFields] = useState(loadCardFields);
  const isBoard = view === 'board';
  const chooseView = (next) => {
    savePipelineView(next);
    setView(next);
  };
  const toggleField = (key) => {
    const next = CARD_FIELDS.map((f) => f.key).filter((k) => (k === key ? !cardFields.includes(k) : cardFields.includes(k)));
    saveCardFields(next);
    setCardFields(next);
  };
  const [filters, setFilters] = useState(EMPTY);
  const [stageKey, setStageKey] = useState(''); // '' = all stages; otherwise only that stage
  const [dragging, setDragging] = useState(null);
  const [overStage, setOverStage] = useState(null);
  const [lostFor, setLostFor] = useState(null); // { lead, stageKey }
  const { notice, show, clear } = useNotice();

  const board = usePipelineBoard({ ...filters, perColumn: PER_COLUMN });
  const lookups = useLookups();
  const owners = useUserOptions(canAssign);
  const changeStage = useChangeLeadStage();

  // Dragging a column changes the stage order for the whole company, so only people who manage settings may do it.
  const queryClient = useQueryClient();
  const settings = useSettings({ enabled: canEditStages });
  const updateStages = useUpdateStages();
  const [columnDrag, setColumnDrag] = useState(null);
  const [columnOver, setColumnOver] = useState(null);
  const [order, setOrder] = useState(null); // the new order, shown while it is being saved
  const [confirmOrder, setConfirmOrder] = useState(null); // { stages, first }
  const allStages = settings.data?.data.pipelineStages;
  const canReorder = isBoard && canEditStages && !stageKey && Boolean(allStages);

  async function saveOrder(next) {
    setOrder(next.map((s) => s.key));
    try {
      await updateStages.mutateAsync(stagePayload(next));
      await queryClient.invalidateQueries({ queryKey: ['leads', 'pipeline'] });
      show('Stage order saved.');
    } catch (error) {
      show(error.message, 'danger');
    } finally {
      setOrder(null);
    }
  }

  function reorder(fromKey, toKey) {
    setColumnDrag(null);
    setColumnOver(null);
    const next = moveStage(allStages, fromKey, toKey);
    if (!next) return;
    const first = firstOpenStage(next);
    // New enquiries start in the first open stage, so changing which one that is needs a clear yes.
    if (first?.key !== firstOpenStage(allStages)?.key) setConfirmOrder({ stages: next, first });
    else saveOrder(next);
  }

  const stages = lookups.data?.data.stages ?? [];
  const hasFilters = Boolean(filters.search || filters.priority || filters.ownerId || filters.teamId || filters.stalled || stageKey);

  async function moveLead(lead, stageKey) {
    const target = stages.find((s) => s.key === stageKey);
    if (!target || stageKey === lead.stageKey) return;
    if (target.category === 'won') {
      show('A lead becomes Won only when its booking is confirmed.', 'danger');
      return;
    }
    if (target.category === 'cancelled') {
      show('A lead becomes Cancelled only when its confirmed booking is cancelled.', 'danger');
      return;
    }
    if (lead.stageCategory === 'won') {
      show('A Won lead changes only through its booking.', 'danger');
      return;
    }
    if (!stageAllows(stages, lead.stageKey, stageKey)) {
      show(`A lead in ${stageShortName(stages, lead.stageKey)} cannot move straight to ${target.name}.`, 'danger');
      return;
    }
    if (target.category === 'lost') {
      setLostFor({ lead, stageKey });
      return;
    }
    try {
      await changeStage.mutateAsync({ id: lead.id, body: { stageKey } });
      show(`Moved ${lead.name} to ${target.name}.`);
    } catch (error) {
      show(error.message, 'danger');
    }
  }

  function handleDrop(stage) {
    const lead = dragging;
    setDragging(null);
    setOverStage(null);
    if (lead) moveLead(lead, stage.key);
  }

  let body;
  if (board.isLoading || lookups.isLoading) {
    body = <LoadingSkeleton variant="cards" count={4} label="Loading pipeline" />;
  } else if (board.isError) {
    body = (
      <ErrorState
        kind={board.error?.status === 403 ? 'forbidden' : 'error'}
        onRetry={() => board.refetch()}
        retrying={board.isFetching}
      />
    );
  } else {
    const columns = board.data.data.columns;
    const arranged = order ? [...columns].sort((a, b) => order.indexOf(a.stage.key) - order.indexOf(b.stage.key)) : columns;
    const visible = stageKey ? columns.filter((c) => c.stage.key === stageKey) : arranged;
    const totalLeads = columns.reduce((sum, c) => sum + c.total, 0);
    const visibleTotal = visible.reduce((sum, c) => sum + c.total, 0);
    body =
      totalLeads === 0 ? (
        <EmptyState
          title={hasFilters ? 'No leads match your filters' : 'No leads in the pipeline yet'}
          description={hasFilters ? 'Try a different search or clear the filters.' : 'New enquiries will appear here by stage.'}
          action={
            hasFilters ? (
              <Button
                onClick={() => {
                  setFilters(EMPTY);
                  setStageKey('');
                }}
              >
                Clear filters
              </Button>
            ) : null
          }
        />
      ) : visibleTotal === 0 && stageKey ? (
        <EmptyState
          title={`No leads in ${stageShortName(stages, stageKey)}`}
          description="Try another stage, or clear the stage filter to see the full pipeline."
          action={<Button onClick={() => setStageKey('')}>Show all stages</Button>}
        />
      ) : (
        <div className={isBoard ? 'crm-board' : 'crm-pipe'} role="list" aria-label="Pipeline stages">
          {visible.map((col, position) => {
            const droppable =
              dragging &&
              col.stage.category !== 'won' &&
              col.stage.category !== 'cancelled' &&
              col.stage.key !== dragging.stageKey &&
              stageAllows(stages, dragging.stageKey, col.stage.key);
            return (
              <section
                key={col.stage.key}
                role="listitem"
                aria-label={`${stageShortName(stages, col.stage.key)}, ${col.total} leads`}
                className={`crm-pipe__stage ${overStage === col.stage.key && droppable ? 'is-drop-target' : ''}${dragging && !droppable && col.stage.key !== dragging.stageKey ? ' is-blocked' : ''}${columnOver === col.stage.key ? ' is-column-target' : ''}`}
                style={{ '--crm-stage-color': col.stage.color }}
                onDragOver={(e) => {
                  if (columnDrag) {
                    if (columnDrag !== col.stage.key) {
                      e.preventDefault();
                      setColumnOver(col.stage.key);
                    }
                  } else if (droppable) {
                    e.preventDefault();
                    setOverStage(col.stage.key);
                  } else if (dragging && (col.stage.category === 'won' || col.stage.category === 'cancelled')) {
                    e.preventDefault(); // accept the drop only to say why it is not allowed
                  }
                }}
                onDragLeave={() => {
                  setOverStage((cur) => (cur === col.stage.key ? null : cur));
                  setColumnOver((cur) => (cur === col.stage.key ? null : cur));
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (columnDrag) {
                    reorder(columnDrag, col.stage.key);
                    return;
                  }
                  // A drop on Won or Cancelled never moves anything; moveLead explains why.
                  if (droppable || col.stage.category === 'won' || col.stage.category === 'cancelled') handleDrop(col.stage);
                }}
              >
                <header className="crm-pipe__head">
                  <div className="crm-pipe__stage-label">
                    <span aria-hidden="true" className="crm-board__dot" style={{ '--crm-stage-color': col.stage.color }} />
                    <h2 className="crm-pipe__title">{stageShortName(stages, col.stage.key)}</h2>
                    <StatusBadge tone={toneForCategory(col.stage.category)} color={col.stage.color} size="sm" dot={false}>
                      {col.total}
                    </StatusBadge>
                    {col.stage.category === 'won' ? (
                      <span className="crm-pipe__note">Set automatically when a booking is confirmed.</span>
                    ) : null}
                    {col.stage.category === 'cancelled' ? (
                      <span className="crm-pipe__note">Set automatically when a confirmed booking is cancelled.</span>
                    ) : null}
                    {col.valueMinor > 0 ? (
                      <span className="crm-pipe__note">Value {compactMoney(col.valueMinor, lookups.data?.data.currency)}</span>
                    ) : null}
                    {col.stalledCount > 0 ? (
                      <StatusBadge tone="warning" size="sm" dot={false}>
                        {col.stalledCount} stalled
                      </StatusBadge>
                    ) : null}
                    {canReorder ? (
                      <button
                        type="button"
                        className="crm-board__grip"
                        draggable
                        disabled={updateStages.isPending}
                        aria-label={`Move the ${stageShortName(stages, col.stage.key)} column (drag, or use the left and right arrow keys)`}
                        title="Drag to reorder"
                        onDragStart={(e) => {
                          e.dataTransfer?.setData?.('text/plain', col.stage.key);
                          setColumnDrag(col.stage.key);
                        }}
                        onDragEnd={() => {
                          setColumnDrag(null);
                          setColumnOver(null);
                        }}
                        onKeyDown={(e) => {
                          const step = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
                          const neighbour = step ? visible[position + step] : null;
                          if (!neighbour) return;
                          e.preventDefault();
                          reorder(col.stage.key, neighbour.stage.key);
                        }}
                      >
                        <GripVertical aria-hidden="true" />
                      </button>
                    ) : null}
                  </div>
                </header>
                {col.leads.length && isBoard ? (
                  <ul className="crm-board__cards">
                    {col.leads.map((lead) => (
                      <PipelineCard
                        key={lead.id}
                        lead={lead}
                        stages={stages}
                        fields={cardFields}
                        currency={lookups.data?.data.currency}
                        movable={canUpdate && lead.stageCategory !== 'won'}
                        targets={targetsFor(stages, lead)}
                        onDragStart={setDragging}
                        onDragEnd={() => {
                          setDragging(null);
                          setOverStage(null);
                        }}
                        onMove={moveLead}
                      />
                    ))}
                  </ul>
                ) : col.leads.length ? (
                  <div className="crm-pipe__scroll">
                  <div className="crm-pipe__groups">
                    <div className="crm-pipe__cols" aria-hidden="true">
                      {COLUMNS.map((c) => (
                        <span key={c}>{c}</span>
                      ))}
                    </div>
                    {groupByPriority(col.leads).map((group) => (
                      <div key={group.key} className="crm-pipe__group">
                        <div className="crm-pipe__group-head">
                          {group.key === 'other' ? (
                            <span className="crm-pipe__group-title">{group.label}</span>
                          ) : (
                            <StatusBadge domain="leadPriority" value={group.key} size="sm" dot={false} />
                          )}
                          <span className="crm-pipe__group-count">{group.leads.length}</span>
                        </div>
                        <ul className="crm-pipe__list">
                          {group.leads.map((lead) => (
                            <LeadRow
                              key={lead.id}
                              lead={lead}
                              stages={stages}
                              canMove={canUpdate}
                              onDragStart={setDragging}
                              onDragEnd={() => {
                                setDragging(null);
                                setOverStage(null);
                              }}
                              onMove={moveLead}
                            />
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                  </div>
                ) : (
                  <p className="crm-pipe__empty">{dragging && droppable ? 'Drop here to move the lead to this stage.' : 'No leads in this stage.'}</p>
                )}
                {/* A new lead always starts in the first stage, so only that column offers to add one. */}
                {isBoard && canCreate && col.stage.key === stages[0]?.key ? (
                  <Link to={ROUTES.leadCreate} className="crm-board__add">
                    <PlusLg aria-hidden="true" /> New enquiry
                  </Link>
                ) : null}
                <Link to={`${ROUTES.leads}?stageKey=${encodeURIComponent(col.stage.key)}`} className="crm-pipe__more">
                  {col.total > col.leads.length ? `View all ${col.total} in list` : `Open ${stageShortName(stages, col.stage.key)} list`}
                </Link>
              </section>
            );
          })}
          {isBoard && canEditStages && !stageKey ? (
            <div role="listitem" className="crm-board__new">
              <Link to={companySettingsPath('pipeline')} className="crm-board__new-link">
                <PlusLg aria-hidden="true" /> Add stage
              </Link>
            </div>
          ) : null}
        </div>
      );
  }

  const stageCounts = new Map((board.data?.data.columns ?? []).map((c) => [c.stage.key, c.total]));
  const allCount = [...stageCounts.values()].reduce((sum, n) => sum + n, 0);
  const summary = board.data?.data.summary;

  return (
    <div className="crm-stack crm-stack--lg">
      <PageHeader
        title="Pipeline"
        subtitle="Use the stage buttons to focus on one stage. Priority, team and owner stay as dropdowns."
        actions={
          <>
            <div role="group" aria-label="Pipeline view" className="crm-segmented">
              {[
                ['board', 'Board'],
                ['list', 'List'],
              ].map(([key, label]) => (
                <button key={key} type="button" className={`crm-segmented__item${view === key ? ' is-active' : ''}`} aria-pressed={view === key} onClick={() => chooseView(key)}>
                  {label}
                </button>
              ))}
            </div>
            {isBoard ? (
              <Dropdown align="end" autoClose="outside">
                <Dropdown.Toggle variant="outline-secondary">
                  <CardList aria-hidden="true" /> Card details
                </Dropdown.Toggle>
                <Dropdown.Menu className="crm-board__fields">
                  {CARD_FIELDS.map((f) => (
                    <Form.Check key={f.key} type="checkbox" id={`card-field-${f.key}`} label={f.label} checked={cardFields.includes(f.key)} onChange={() => toggleField(f.key)} />
                  ))}
                </Dropdown.Menu>
              </Dropdown>
            ) : null}
            {canCreate ? (
              <Button as={Link} to={ROUTES.leadCreate} variant="primary" icon={<PlusLg aria-hidden="true" />}>
                Add lead
              </Button>
            ) : null}
          </>
        }
      />
      <NoticeBanner notice={notice} onClose={clear} />

      <div className="crm-toolbar">
        <div className="crm-toolbar__primary">
          <SearchBar
            ariaLabel="Search pipeline"
            placeholder="Search name, code, phone or email"
            value={filters.search}
            onSearch={(search) => setFilters((f) => ({ ...f, search }))}
            className="crm-grow"
          />
        </div>
        <div className="crm-toolbar__filters">
          <Form.Select
            aria-label="Filter by priority"
            value={filters.priority}
            onChange={(e) => setFilters((f) => ({ ...f, priority: e.target.value }))}
          >
            <option value="">All temperatures</option>
            <option value="hot">Hot</option>
            <option value="warm">Warm</option>
            <option value="cold">Cold</option>
            <option value="not_assessed">Not assessed</option>
          </Form.Select>
          {(lookups.data?.data.teams ?? []).length ? (
            <Form.Select
              aria-label="Filter by team"
              value={filters.teamId}
              onChange={(e) => setFilters((f) => ({ ...f, teamId: e.target.value }))}
            >
              <option value="">All teams</option>
              {lookups.data.data.teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </Form.Select>
          ) : null}
          {canAssign ? (
            <Form.Select
              aria-label="Filter by owner"
              value={filters.ownerId}
              onChange={(e) => setFilters((f) => ({ ...f, ownerId: e.target.value }))}
            >
              <option value="">All owners</option>
              {(owners.data?.data ?? []).map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </Form.Select>
          ) : null}
          <Form.Check
            type="switch"
            id="pipeline-stalled"
            className="crm-filter-switch"
            label="Stalled only"
            checked={filters.stalled}
            onChange={(e) => setFilters((f) => ({ ...f, stalled: e.target.checked }))}
          />
        </div>
      </div>

      {summary ? (
        <div className="crm-pipe__summary" aria-label="Pipeline summary">
          <span>
            <strong>{summary.openLeads}</strong> open {summary.openLeads === 1 ? 'lead' : 'leads'}
          </span>
          <span>
            Pipeline value <strong>{compactMoney(summary.pipelineValueMinor, lookups.data?.data.currency)}</strong>
            <span className="crm-pipe__hint"> (lead budgets, open stages)</span>
          </span>
          <span>
            <strong>{summary.stalled}</strong> stalled
          </span>
        </div>
      ) : null}

      <div className="crm-pipe__stages" role="toolbar" aria-label="Pipeline stage filters">
        <button
          type="button"
          className={`crm-pipe__chip${!stageKey ? ' is-active' : ''}`}
          aria-pressed={!stageKey}
          onClick={() => setStageKey('')}
        >
          <span className="crm-pipe__chip-name">All</span>
          <span className="crm-pipe__chip-count">{allCount}</span>
        </button>
        {stages.map((stage) => {
          const count = stageCounts.get(stage.key) ?? 0;
          const active = stageKey === stage.key;
          return (
            <button
              key={stage.key}
              type="button"
              className={`crm-pipe__chip${active ? ' is-active' : ''}`}
              aria-pressed={active}
              style={{ '--crm-stage-color': stage.color }}
              onClick={() => setStageKey(active ? '' : stage.key)}
            >
              <span className="crm-pipe__chip-name">
                <span aria-hidden="true" className="crm-board__dot" />
                {stageShortName(stages, stage.key)}
              </span>
              <span className="crm-pipe__chip-count">{count}</span>
            </button>
          );
        })}
      </div>

      {body}

      {confirmOrder ? (
        <ConfirmDialog
          title="Change where new leads start?"
          description={`With this order, new enquiries will start in "${confirmOrder.first?.name}". The order changes for everyone in the company.`}
          confirmText="Change order"
          onConfirm={async () => {
            await saveOrder(confirmOrder.stages);
          }}
          onClose={() => setConfirmOrder(null)}
        />
      ) : null}

      {lostFor ? (
        <ChangeStageModal
          lead={lostFor.lead}
          lookups={lookups.data.data}
          initialStageKey={lostFor.stageKey}
          onClose={() => setLostFor(null)}
          onSubmit={async (payload) => {
            await changeStage.mutateAsync({ id: lostFor.lead.id, body: payload });
            setLostFor(null);
            show(`Moved ${lostFor.lead.name} to Lost.`);
          }}
        />
      ) : null}
    </div>
  );
}
