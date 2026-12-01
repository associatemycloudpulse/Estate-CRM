import { useState } from 'react';
import Form from 'react-bootstrap/Form';
import { Link } from 'react-router-dom';
import { Button, EmptyState, ErrorState, LoadingSkeleton, NoteEditModal, StatusBadge, TypeTile } from '@/components/ui';
import { siteVisitDetailPath } from '@/constants/routePaths';
import { ActivityRow } from '@/components/ui/ActivityRow';
import { useAddNote, useDeleteNote, useLeadActivities, useUpdateNote } from '@/features/leads/hooks/useLeads';
import { titleWithoutType } from '@/features/follow-ups/followUpFormat';
import { can } from '@/lib/permissions/can';
import { formatDate } from '@/lib/utils/format';
import { useAuthStore } from '@/store/auth.store';
import './LeadTimeline.css';

const ACTIVITY_LABELS = {
  created: 'Created',
  updated: 'Updated',
  stage_changed: 'Stage change',
  priority_changed: 'Priority',
  assigned: 'Assigned',
  note: 'Note',
  archived: 'Archived',
  restored: 'Restored',
  merged: 'Merged',
  follow_up: 'Follow-up',
  attachment: 'Attachment',
  site_visit: 'Site visit',
  booking: 'Booking',
  payment: 'Payment',
  message: 'Message',
  bulk_update: 'Bulk update',
  purged: 'Purged',
};

/** Backend `fmt` writes UTC as `2026-11-20 04:30` — turn that into a Date for StackedWhen. */
const RAW_TS = /\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z)?/;
function parseRawTimestamp(raw) {
  if (!raw) return null;
  const normalized = raw.includes('T') ? raw : raw.replace(' ', 'T');
  const withZone = /Z$|[+-]\d{2}:?\d{2}$/.test(normalized) ? normalized : `${normalized}Z`;
  const date = new Date(withZone);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function activityLabel(a) {
  if (a.type === 'note' && a.visibility === 'private') return 'Private note';
  const s = a.summary ?? '';
  if (a.type === 'follow_up') {
    if (s.startsWith('Follow-up scheduled')) return 'Scheduled';
    if (s.startsWith('Follow-up rescheduled')) return 'Rescheduled';
    if (s.startsWith('Follow-up completed')) return 'Completed';
    if (s.startsWith('Follow-up cancelled')) return 'Cancelled';
    if (s.startsWith('Outcome updated')) return 'Outcome';
    if (s.startsWith('Note on follow-up')) return 'FU note';
  }
  if (a.type === 'site_visit') {
    if (/scheduled for/.test(s)) return 'Visit scheduled';
    if (/rescheduled to/.test(s)) return 'Visit rescheduled';
  }
  if (a.type === 'assigned' && s.startsWith('Reassigned')) return 'Reassigned';
  return ACTIVITY_LABELS[a.type] ?? a.type;
}

const TILEABLE = new Set(['site_visit', 'booking', 'payment', 'assigned', 'attachment', 'created', 'stage_changed', 'follow_up', 'note', 'message']);

/** Map activity rows onto the shared TypeTile tones used in Follow-ups / Visits lists. */
function activityTileType(a) {
  if (a.type === 'message') {
    const channel = a.data?.channel;
    if (channel === 'email') return 'email';
    if (channel === 'whatsapp') return 'whatsapp';
    return 'message';
  }
  if (a.type === 'note') return 'note';
  if (a.type === 'follow_up') {
    const s = a.summary ?? '';
    if (/whatsapp/i.test(s)) return 'whatsapp';
    if (/email/i.test(s)) return 'email';
    if (/call/i.test(s)) return 'call';
    if (/visit|meeting/i.test(s)) return 'meeting';
    return 'follow_up';
  }
  if (TILEABLE.has(a.type)) return a.type;
  return 'task';
}

const asIso = (raw) => {
  if (!raw) return null;
  const parsed = parseRawTimestamp(String(raw)) ?? String(raw);
  return Number.isNaN(new Date(parsed).getTime()) ? null : parsed; // a user id or stage key in the data is not a date
};

/**
 * The facts of an activity as labelled rows (With / Outcome / Due / From / To / Source ...), so every fact reads label on the
 * left and value on the right, and the activity and icon are never repeated. Every row is { label, value } or
 * { label, when }.
 */
/** "high" reads as "High", "not_assessed" as "Not assessed". */
const capital = (word) => String(word).replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

/** Sentences the API writes, split into their facts. The first pattern that matches wins; groups follow the labels. */
const PATTERNS = {
  stage_changed: [
    [/^Stage changed from (.+?) to (.+)$/i, ['From', 'To']],
    [/^Booking (\S+) (confirmed|cancelled) — lead is now (.+)$/i, ['Booking', 'Status', 'Lead stage'], capital],
  ],
  booking: [
    [/^Booking (\S+) (confirmed|cancelled)$/i, ['Booking', 'Status'], capital],
    [/^Booking (\S+) cancelled: (.+)$/i, ['Booking', 'Reason']],
    [/^Booking (\S+): deal stage (.+)$/i, ['Booking', 'Deal stage'], capital],
  ],
  priority_changed: [[/^Priority changed from (\S+) to (\S+)$/i, ['From', 'To'], capital]],
  site_visit: [
    [/^Site visit (\S+) completed — interest: (.+?)\. Next: (.+)$/i, ['Visit', 'Interest', 'Next step'], capital],
    [/^Site visit (\S+) cancelled: (.+)$/i, ['Visit', 'Reason']],
    [/^Site visit (\S+) updated: (.+)$/i, ['Visit', 'Changed']],
    [/^Feedback for (\S+) updated — interest: (.+)$/i, ['Visit', 'Interest'], capital],
    [/^Site visit (\S+) (confirmed|marked no-show)$/i, ['Visit', 'Status'], capital],
  ],
  updated: [[/^Updated (.+)$/i, ['Changed']]],
  attachment: [[/^File added: (.+)$/i, ['File']]],
  merged: [[/^Merged (.+?) into this lead$/i, ['Merged']]],
};

function patternRows(type, summary) {
  for (const [pattern, labels, format] of PATTERNS[type] ?? []) {
    const m = pattern.exec(summary);
    // `format` tidies the words that come from stored keys; the first value of a visit is its code and stays as it is.
    if (m) return labels.map((label, i) => ({ label, value: format && !['Visit', 'Next step'].includes(label) ? format(m[i + 1]) : m[i + 1] }));
  }
  return null;
}

function detailRows(activity) {
  const summary = activity.summary ?? '';
  const dataWhen = activity.data?.to ?? activity.data?.dueAt ?? null;
  const rows = [];
  const due = (raw) => {
    const iso = asIso(raw);
    if (iso) rows.push({ label: 'Due', when: iso });
  };
  // "Call Rohan Gupt — Spoke to the customer": the task title, then what came of it.
  const withTitle = (title) => {
    const tile = activityTileType(activity);
    const [name, ...outcome] = title.split(/\s+—\s+/);
    rows.push({ label: 'With', value: titleWithoutType(name, tile) });
    if (outcome.length) rows.push({ label: 'Outcome', value: outcome.join(' — ') });
  };

  let m;
  if (activity.type === 'follow_up') {
    if ((m = /^Follow-up scheduled:\s*(.+)\s+on\s+(\d{4}-\d{2}-\d{2} \d{2}:\d{2})\s*$/.exec(summary))) {
      withTitle(m[1]);
      due(dataWhen ?? m[2]);
      return rows;
    }
    if ((m = /^Follow-up rescheduled to\s+(\d{4}-\d{2}-\d{2} \d{2}:\d{2}):\s*(.+)\s*$/.exec(summary))) {
      withTitle(m[2]);
      due(dataWhen ?? m[1]);
      return rows;
    }
    if ((m = /^(?:Follow-up (?:completed|cancelled)|Outcome updated):\s*(.+)$/.exec(summary))) {
      withTitle(m[1]);
      return rows;
    }
  }
  if (activity.type === 'site_visit') {
    if ((m = /^Site visit\s+(\S+)\s+scheduled for\s+(\d{4}-\d{2}-\d{2} \d{2}:\d{2})/.exec(summary))) {
      rows.push({ label: 'Visit', value: m[1] });
      due(dataWhen ?? m[2]);
      return rows;
    }
    if ((m = /^Site visit\s+(\S+)\s+rescheduled to\s+(\d{4}-\d{2}-\d{2} \d{2}:\d{2}):\s*(.*)$/.exec(summary))) {
      rows.push({ label: 'Visit', value: m[1] });
      due(dataWhen ?? m[2]);
      if (m[3]) rows.push({ label: 'Reason', value: m[3] });
      return rows;
    }
  }
  if (activity.type === 'assigned') {
    if ((m = /^(?:Re)?assigned to\s+(.+)$/i.exec(summary))) return [{ label: 'To', value: m[1] }];
    if ((m = /^Added to the\s+(.+?)\s+team queue$/i.exec(summary))) return [{ label: 'Team queue', value: m[1] }];
  }
  if (activity.type === 'created' && (m = /^Lead created from\s+(.+)$/i.exec(summary))) return [{ label: 'Source', value: m[1] }];

  const split = activity.type === 'note' ? null : patternRows(activity.type, summary);
  if (split) return split;

  // Anything else is shown as written, with raw timestamps turned into readable dates.
  const text = summary.replace(new RegExp(RAW_TS.source, 'g'), (raw) => formatDate(parseRawTimestamp(raw)) || raw);
  rows.push({ label: activity.type === 'note' ? 'Note' : 'Details', value: text });
  due(dataWhen && activity.type !== 'assigned' && activity.type !== 'stage_changed' ? dataWhen : null);
  return rows;
}

const VISIT_TITLES = [
  [/^Site visit \S+ completed/, 'Site visit completed'],
  [/^Site visit \S+ cancelled/, 'Site visit cancelled'],
  [/^Site visit \S+ confirmed/, 'Visit confirmed'],
  [/^Site visit \S+ marked no-show/, 'Visit marked no-show'],
  [/^Site visit \S+ updated/, 'Visit updated'],
  [/^Feedback for \S+ updated/, 'Visit feedback updated'],
];

function activityTitle(a) {
  if (a.type === 'note') return a.visibility === 'private' ? 'Private note' : 'Team note added';
  const label = activityLabel(a);
  if (a.type === 'site_visit') return VISIT_TITLES.find(([pattern]) => pattern.test(a.summary ?? ''))?.[1] ?? label;
  if (a.type === 'follow_up' && ['Scheduled', 'Rescheduled', 'Completed', 'Cancelled'].includes(label)) return 'Follow-up ' + label.toLowerCase();
  return label;
}

const STATES = [
  [/rescheduled/i, { label: 'Rescheduled', tone: 'info' }],
  [/completed/i, { label: 'Completed', tone: 'success' }],
  [/cancelled/i, { label: 'Cancelled', tone: 'danger' }],
  [/no-show/i, { label: 'No-show', tone: 'danger' }],
  [/confirmed/i, { label: 'Confirmed', tone: 'accent' }],
  [/scheduled/i, { label: 'Scheduled', tone: 'info' }],
];

/** The badge beside the heading: the state a visit, follow-up or booking reached; for a note, who can read it. */
function activityState(a) {
  if (a.type === 'note') return a.visibility === 'private' ? { label: 'Private', tone: 'warning' } : { label: 'Team', tone: 'info' };
  let text = '';
  if (a.type === 'site_visit' || a.type === 'follow_up') text = activityTitle(a);
  if (a.type === 'booking') text = /^Booking \S+ (confirmed|cancelled)/i.exec(a.summary ?? '')?.[1] ?? '';
  return STATES.find(([pattern]) => pattern.test(text))?.[1] ?? null;
}

const VISIT_TIME = /^Site visit\s+(\S+)\s+(?:re)?scheduled (?:for|to)\s+(\d{4}-\d{2}-\d{2} \d{2}:\d{2})/;

/** For each reschedule, the time the visit had before it, read from the older entries: activity id -> ISO time. */
function previousVisitTimes(items) {
  const last = new Map();
  const previous = new Map();
  for (const a of [...items].reverse()) {
    const m = a.type === 'site_visit' ? VISIT_TIME.exec(a.summary ?? '') : null;
    if (!m) continue;
    if (/rescheduled to/.test(a.summary) && last.has(m[1])) previous.set(a.id, last.get(m[1]));
    last.set(m[1], asIso(a.data?.to ?? a.data?.dueAt ?? m[2]));
  }
  return previous;
}

const INTEREST_TONE = { High: 'success', Medium: 'warning' };

function detailValue(row) {
  if (row.when) return formatDate(row.when);
  if (row.label !== 'Interest') return row.value;
  return (
    <StatusBadge tone={INTEREST_TONE[row.value] ?? 'neutral'} size="sm" dot={false}>
      {row.value}
    </StatusBadge>
  );
}

/** The facts of one activity as a table: the visit (when there is one), when, who, then what happened. */
function ActivityDetails({ activity, previousTime }) {
  const rows = detailRows(activity);
  const visit = rows.find((r) => r.label === 'Visit');
  const next = rows.find((r) => r.label === 'Next step');
  const moved = activity.type === 'site_visit' && /rescheduled to/.test(activity.summary ?? '');
  return (
    <dl className={'crm-activity__facts' + (activity.type === 'note' ? ' crm-activity__facts--note' : '')}>
      {visit ? <ActivityRow label="Visit">{visit.value}</ActivityRow> : null}
      <ActivityRow label="Date and time" kind="meta">
        {formatDate(activity.occurredAt)}
      </ActivityRow>
      <ActivityRow label="Performed by" kind="meta">
        {activity.actorName ?? 'System'}
      </ActivityRow>
      {previousTime ? (
        <ActivityRow label="Previous time" kind="meta">
          {formatDate(previousTime)}
        </ActivityRow>
      ) : null}
      {rows
        .filter((r) => r !== visit && r !== next)
        .map((r) => (
          <ActivityRow key={r.label} label={moved && r.label === 'Due' ? 'New time' : r.label}>
            {detailValue(r)}
          </ActivityRow>
        ))}
      {next ? (
        <ActivityRow label="Next step" kind="next">
          {next.value}
        </ActivityRow>
      ) : null}
    </dl>
  );
}

function NoteComposer({ leadId, visibility, onError }) {
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const addNote = useAddNote();
  const isPrivate = visibility === 'private';

  async function handleSubmit(event) {
    event.preventDefault();
    if (!text.trim()) {
      setError('Write something first');
      return;
    }
    setError('');
    try {
      await addNote.mutateAsync({ id: leadId, body: { text: text.trim(), visibility } });
      setText('');
    } catch (err) {
      onError?.(err.message);
    }
  }

  return (
    <Form onSubmit={handleSubmit} noValidate className="crm-stack crm-stack--sm crm-timeline__form">
      <Form.Group controlId={`note-${visibility}-${leadId}`}>
        <Form.Label>{isPrivate ? 'Add a private note' : 'Add a note about this lead'}</Form.Label>
        <Form.Control
          as="textarea"
          rows={3}
          placeholder={isPrivate ? 'Add a private note (only you can see it)…' : 'Add a note: an update, a customer discussion or something important…'}
          value={text}
          maxLength={2000}
          isInvalid={Boolean(error)}
          onChange={(e) => {
            setText(e.target.value);
            setError('');
          }}
        />
        {error ? <div className="invalid-feedback">{error}</div> : null}
      </Form.Group>
      <div className="crm-cluster crm-note-actions">
        <span className="crm-small crm-muted">
          {isPrivate ? 'Never shown to customers or colleagues.' : 'Visible to your team.'}
        </span>
        <Button type="submit" variant="primary" size="sm" loading={addNote.isPending}>
          {isPrivate ? 'Add private note' : 'Add note'}
        </Button>
      </div>
    </Form>
  );
}

const ALL = { page: 1, limit: 100 };
const SHOWN_AT_FIRST = 10;
const isPrivateNote = (a) => a.type === 'note' && a.visibility === 'private';

/** Activities newest first, each a card on one line down the left side. Older ones are shown on request. */
function NoteList({ items, canAddNotes, canDeleteNotes, readOnly, onEdit, onDelete, label = 'Activity' }) {
  const [editing, setEditing] = useState(null);
  const [shown, setShown] = useState(SHOWN_AT_FIRST);
  const permissions = useAuthStore((s) => s.permissions);
  const canOpenVisit = can(permissions, 'sitevisit:view');
  const previous = previousVisitTimes(items);
  return (
    <div className="crm-activity">
      <div className="crm-activity__summary">
        <span>
          {items.length} {items.length === 1 ? 'activity' : 'activities'}
        </span>
        <span>Newest first</span>
      </div>
      <ol className="crm-activity__list" aria-label={label}>
        {items.slice(0, shown).map((a) => {
          const canEdit = a.type === 'note' && a.isMine && canAddNotes && !readOnly;
          const canDelete = canEdit && canDeleteNotes;
          const state = activityState(a);
          const visitId = a.type === 'site_visit' && canOpenVisit ? a.data?.visitId : null;
          return (
            <li key={a.id} className="crm-activity__item">
              <span className="crm-activity__icon">
                <TypeTile type={activityTileType(a)} size="sm" title={activityLabel(a)} />
              </span>
              <div className="crm-activity__card">
                <div className="crm-activity__head">
                  <h3 className="crm-activity__title">{activityTitle(a)}</h3>
                  {state ? (
                    <StatusBadge tone={state.tone} size="sm" dot={false}>
                      {state.label}
                    </StatusBadge>
                  ) : null}
                </div>
                <ActivityDetails activity={a} previousTime={previous.get(a.id)} />
                {canEdit || visitId ? (
                  <div className="crm-activity__actions">
                    {visitId ? (
                      <Link to={siteVisitDetailPath(visitId)} className="crm-link crm-small">
                        View details
                      </Link>
                    ) : null}
                    {canEdit ? (
                      <Button size="sm" onClick={() => setEditing(a)}>
                        Edit
                      </Button>
                    ) : null}
                    {canDelete ? (
                      <Button size="sm" variant="danger-outline" onClick={() => onDelete(a.id)}>
                        Delete
                      </Button>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </li>
          );
        })}
      </ol>
      {items.length > shown ? (
        <div className="crm-activity__more">
          <Button size="sm" onClick={() => setShown((n) => n + SHOWN_AT_FIRST)}>
            Load older activities
          </Button>
        </div>
      ) : null}
      {editing ? <NoteEditModal initialText={editing.summary} onSave={(text) => onEdit(editing.id, text)} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}

function useNotes(leadId) {
  const activities = useLeadActivities(leadId, ALL);
  const deleteNote = useDeleteNote();
  const updateNote = useUpdateNote();
  const [error, setError] = useState('');
  const edit = (noteId, text) => updateNote.mutateAsync({ id: leadId, noteId, text });
  async function remove(noteId) {
    setError('');
    try {
      await deleteNote.mutateAsync({ id: leadId, noteId });
    } catch (err) {
      setError(err.message);
    }
  }
  return { activities, error, setError, edit, remove };
}

function ErrorAlert({ error }) {
  return error ? (
    <div className="alert alert-danger" role="alert">
      {error}
    </div>
  ) : null;
}

/** Activity timeline (every event and team note, newest first) with a team-note composer. Private notes live in PrivateNotes. */
export function LeadTimeline({ leadId, canAddNotes, canDeleteNotes = false, readOnly = false }) {
  const { activities, error, setError, edit, remove } = useNotes(leadId);
  let body;
  if (activities.isLoading) body = <LoadingSkeleton count={3} label="Loading timeline" />;
  else if (activities.isError) body = <ErrorState compact onRetry={() => activities.refetch()} />;
  else {
    const items = activities.data.data.filter((a) => !isPrivateNote(a));
    body = items.length ? (
      <NoteList items={items} canAddNotes={canAddNotes} canDeleteNotes={canDeleteNotes} readOnly={readOnly} onEdit={edit} onDelete={remove} label="Activity" />
    ) : (
      <EmptyState compact title="No activity yet" />
    );
  }
  return (
    <div>
      {canAddNotes && !readOnly ? <NoteComposer leadId={leadId} visibility="team" onError={setError} /> : null}
      <ErrorAlert error={error} />
      {body}
    </div>
  );
}

/** The signed-in user's own private notes about this lead. The API never returns anyone else's private notes. */
export function PrivateNotes({ leadId, canAddNotes, canDeleteNotes = false, readOnly = false }) {
  const { activities, error, setError, edit, remove } = useNotes(leadId);
  let body;
  if (activities.isLoading) body = <LoadingSkeleton count={2} label="Loading private notes" />;
  else if (activities.isError) body = <ErrorState compact onRetry={() => activities.refetch()} />;
  else {
    const items = activities.data.data.filter(isPrivateNote);
    body = items.length ? (
      <NoteList
        items={items}
        canAddNotes={canAddNotes}
        canDeleteNotes={canDeleteNotes}
        readOnly={readOnly}
        onEdit={edit}
        onDelete={remove}
        label="Private notes"
      />
    ) : (
      <EmptyState compact title="No private notes" description="Notes you keep here are visible only to you." />
    );
  }
  return (
    <div>
      {canAddNotes && !readOnly ? <NoteComposer leadId={leadId} visibility="private" onError={setError} /> : null}
      <ErrorAlert error={error} />
      {body}
    </div>
  );
}
