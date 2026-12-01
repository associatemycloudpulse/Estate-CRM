import { useState } from 'react';
import Form from 'react-bootstrap/Form';
import Table from 'react-bootstrap/Table';
import { Button, EmptyState, ErrorState, LoadingSkeleton, NoteEditModal, StackedWhen, StatusBadge, TypeTile } from '@/components/ui';
import { useAddNote, useDeleteNote, useLeadActivities, useUpdateNote } from '@/features/leads/hooks/useLeads';
import { titleWithoutType } from '@/features/follow-ups/followUpFormat';
import { formatDate } from '@/lib/utils/format';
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
 * The Details column as labelled rows (With / Outcome / Due / From / To / Source ...), so every fact reads label on the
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

function ActivityDetails({ activity }) {
  const rows = detailRows(activity);
  return (
    <dl className={`crm-timeline-table__details${activity.type === 'note' ? ' crm-prewrap' : ''}`}>
      {rows.map((r, i) => (
        <div key={i} className="crm-timeline-table__details-row">
          <dt className="crm-small crm-muted crm-normal">{r.label}</dt>
          <dd>{r.when ? <StackedWhen value={r.when} /> : r.value}</dd>
        </div>
      ))}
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
        <Form.Label className="visually-hidden">{isPrivate ? 'Add a private note' : 'Add a note'}</Form.Label>
        <Form.Control
          as="textarea"
          rows={3}
          placeholder={isPrivate ? 'Add a private note (only you can see it)…' : 'Add a note about this lead…'}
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
const isPrivateNote = (a) => a.type === 'note' && a.visibility === 'private';

function NoteList({ items, canAddNotes, canDeleteNotes, readOnly, onEdit, onDelete, label = 'Activity' }) {
  const [editing, setEditing] = useState(null);
  return (
    <div className="crm-timeline-wrap">
      <Table className="crm-timeline-table" aria-label={label}>
        <thead>
          <tr>
            <th scope="col">Activity</th>
            <th scope="col">Details</th>
            <th scope="col">Performed By</th>
            <th scope="col">Date &amp; Time</th>
          </tr>
        </thead>
        <tbody>
          {items.map((a) => {
            const canEdit = a.type === 'note' && a.isMine && canAddNotes && !readOnly;
            const canDelete = canEdit && canDeleteNotes;
            return (
              <tr key={a.id}>
                <td>
                  <div className="crm-timeline-table__activity">
                    <TypeTile type={activityTileType(a)} size="sm" title={activityLabel(a)} />
                    <div className="crm-timeline-table__activity-text">
                      <span>{activityLabel(a)}</span>
                      {a.type === 'note' ? (
                        <StatusBadge tone={a.visibility === 'private' ? 'warning' : 'info'} size="sm" dot={false}>
                          {a.visibility === 'private' ? 'Private' : 'Team'}
                        </StatusBadge>
                      ) : null}
                    </div>
                  </div>
                </td>
                <td>
                  <ActivityDetails activity={a} />
                  {canEdit ? (
                    <div className="crm-timeline__note-actions">
                      <Button size="sm" onClick={() => setEditing(a)}>
                        Edit
                      </Button>
                      {canDelete ? (
                        <Button size="sm" variant="danger-outline" onClick={() => onDelete(a.id)}>
                          Delete
                        </Button>
                      ) : null}
                    </div>
                  ) : null}
                </td>
                <td>{a.actorName ?? 'System'}</td>
                <td>
                  <StackedWhen value={a.occurredAt} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </Table>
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
