import { useState } from 'react';
import Card from 'react-bootstrap/Card';
import Form from 'react-bootstrap/Form';
import { Link, useParams } from 'react-router-dom';
import { Button, ConfirmDialog, EmptyState, ErrorState, LoadingSkeleton, NoteEditModal, NoticeBanner, PageHeader, StackedWhen, StatusBadge } from '@/components/ui';
import { ROUTES, followUpEditPath, leadDetailPath } from '@/constants/routePaths';
import { FollowUpStatusBadge, PriorityBadge } from '@/features/follow-ups/components/FollowUpBadges';
import { useFollowUpDialogs } from '@/features/follow-ups/components/useFollowUpDialogs';
import {
  HISTORY_LABEL,
  REMINDER_KIND_LABEL,
  REMINDER_STATUS,
  SKIP_REASON,
  outcomeLabel,
  typeLabel,
} from '@/features/follow-ups/followUpFormat';
import { useAddFollowUpNote, useDeleteFollowUpNote, useFollowUp, useFollowUpHistory, useFollowUpReminders, useUpdateFollowUpNote } from '@/features/follow-ups/hooks/useFollowUps';
import { useNotice } from '@/hooks/useNotice';
import { can } from '@/lib/permissions/can';
import { formatDate } from '@/lib/utils/format';
import { useAuthStore } from '@/store/auth.store';
import './FollowUpPages.css';

function Field({ label, children }) {
  return (
    <div className="crm-field-row">
      <dt className="crm-small crm-muted crm-normal">{label}</dt>
      <dd className="crm-flush">{children || '—'}</dd>
    </div>
  );
}

/** One line of the history: what happened and the text that goes with it. */
function eventSummary(e) {
  if (e.type === 'rescheduled' && e.data?.to) return `Moved to ${formatDate(e.data.to)}${e.text ? `: ${e.text}` : ''}`;
  if (e.type === 'completed' && e.data?.outcomeCode) return `${outcomeLabel(e.data.outcomeCode)}${e.text ? `: ${e.text}` : ''}`;
  return e.text ?? '';
}

function NotesAndHistory({ id, canManage, onMessage }) {
  const history = useFollowUpHistory(id);
  const addNote = useAddFollowUpNote();
  const updateNote = useUpdateFollowUpNote();
  const deleteNote = useDeleteFollowUpNote();
  const [editing, setEditing] = useState(null);
  const [removing, setRemoving] = useState(null);
  const [text, setText] = useState('');
  const [error, setError] = useState('');

  async function submit(event) {
    event.preventDefault();
    if (!text.trim()) {
      setError('Write a note first');
      return;
    }
    setError('');
    try {
      await addNote.mutateAsync({ id, text: text.trim() });
      setText('');
      onMessage('Note added.');
    } catch (err) {
      setError(err.message || 'Could not add the note');
    }
  }

  return (
    <Card body className="crm-stack">
      <h2 className="crm-card-title">Notes and history</h2>
      {canManage ? (
        <Form onSubmit={submit} className="crm-stack" noValidate>
          <Form.Control as="textarea" rows={2} aria-label="Add a note" placeholder="Add a note" value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} isInvalid={Boolean(error)} />
          {error ? (
            <div className="crm-danger crm-small" role="alert">
              {error}
            </div>
          ) : null}
          <div className="crm-actions-end">
            <Button type="submit" variant="primary" size="lg" loading={addNote.isPending}>
              Add note
            </Button>
          </div>
        </Form>
      ) : null}
      {history.isLoading ? <LoadingSkeleton count={3} label="Loading history" /> : null}
      {history.isError ? <ErrorState compact onRetry={() => history.refetch()} /> : null}
      {history.isSuccess && !history.data.data.length ? <EmptyState compact title="No history yet" /> : null}
      {history.isSuccess && history.data.data.length ? (
        <div className="crm-hist-wrap">
          <table className="table crm-hist-table" aria-label="Notes and history entries">
            <thead>
              <tr>
                <th scope="col">Event</th>
                <th scope="col">By</th>
                <th scope="col" className="is-nowrap">Date</th>
                <th scope="col">Details</th>
              </tr>
            </thead>
            <tbody>
              {history.data.data.map((e) => (
                <tr key={e.id}>
                  <td>
                    <StatusBadge tone={e.type === 'note' ? 'accent' : 'neutral'} size="sm" dot={false}>
                      {HISTORY_LABEL[e.type] ?? e.type}
                    </StatusBadge>
                  </td>
                  <td>{e.actorName ?? '—'}</td>
                  <td><StackedWhen value={e.at} /></td>
                  <td className={e.type === 'note' ? 'crm-prewrap' : undefined}>
                    {eventSummary(e) || '—'}
                    {e.type === 'note' && e.editedAt ? <span className="crm-small crm-muted"> (edited)</span> : null}
                    {e.type === 'note' && e.isMine && canManage ? (
                      <div className="crm-cluster crm-cluster--tight">
                        <Button size="sm" variant="link" onClick={() => setEditing(e)}>
                          Edit
                        </Button>
                        <Button size="sm" variant="link" onClick={() => setRemoving(e)}>
                          Delete
                        </Button>
                      </div>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {editing ? (
        <NoteEditModal
          initialText={editing.text}
          maxLength={1000}
          onSave={async (value) => {
            await updateNote.mutateAsync({ id, noteId: editing.id, text: value });
            onMessage('Note updated.');
          }}
          onClose={() => setEditing(null)}
        />
      ) : null}
      {removing ? (
        <ConfirmDialog
          title="Delete this note?"
          description="The note is removed from this task."
          confirmText="Delete note"
          danger
          onClose={() => setRemoving(null)}
          onConfirm={async () => {
            await deleteNote.mutateAsync({ id, noteId: removing.id });
            onMessage('Note deleted.');
          }}
        />
      ) : null}
    </Card>
  );
}

function Reminders({ id }) {
  const reminders = useFollowUpReminders(id);
  const rows = reminders.data?.data ?? [];
  return (
    <Card body className="crm-stack">
      <h2 className="crm-card-title">Reminders</h2>
      {reminders.isLoading ? <LoadingSkeleton count={2} label="Loading reminders" /> : null}
      {reminders.isError ? <ErrorState compact onRetry={() => reminders.refetch()} /> : null}
      {reminders.isSuccess && !rows.length ? <p className="crm-muted crm-flush">No reminder has been sent yet.</p> : null}
      {rows.length ? (
        <ul className="crm-fu-events">
          {rows.map((r) => {
            const status = REMINDER_STATUS[r.status] ?? { label: r.status, tone: 'neutral' };
            return (
              <li key={r.id} className="crm-fu-events__row">
                <div className="crm-fu-events__head">
                  <span className="crm-strong">{REMINDER_KIND_LABEL[r.kind] ?? r.kind}</span>
                  <StatusBadge tone={status.tone} size="sm" dot={false}>
                    {status.label}
                  </StatusBadge>
                  <span className="crm-small crm-muted">{r.sentAt ? formatDate(r.sentAt) : r.nextAttemptAt ? `next try ${formatDate(r.nextAttemptAt)}` : ''}</span>
                </div>
                <div className="crm-small crm-muted">
                  {r.channels.inApp ? 'In-app' : ''}
                  {r.channels.inApp && r.channels.email ? ' and ' : ''}
                  {r.channels.email ? 'Email' : ''}
                  {r.attempts > 1 ? ` · ${r.attempts} attempts` : ''}
                  {r.skipReason ? ` · ${SKIP_REASON[r.skipReason] ?? r.skipReason}` : ''}
                  {r.lastError ? ` · ${r.lastError}` : ''}
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}
    </Card>
  );
}

/** One task: its details, outcome, notes and history, and the actions that are allowed for it. */
export function FollowUpDetailPage() {
  const { followUpId } = useParams();
  const permissions = useAuthStore((s) => s.permissions);
  const canManage = can(permissions, 'followup:manage');
  const { notice, show, clear } = useNotice();
  const task = useFollowUp(followUpId);
  const { open, dialogs } = useFollowUpDialogs({ onMessage: show });

  if (task.isLoading) return <LoadingSkeleton count={5} label="Loading task" />;
  if (task.isError) {
    const missing = task.error?.status === 404;
    return (
      <ErrorState
        kind={task.error?.status === 403 ? 'forbidden' : 'error'}
        title={missing ? 'Task not found' : undefined}
        description={missing ? 'It does not exist, or you cannot see it.' : undefined}
        onRetry={missing ? undefined : () => task.refetch()}
      />
    );
  }

  const f = task.data.data;
  const pending = f.status === 'pending';

  return (
    <div className="crm-stack crm-stack--lg">
      <PageHeader
        title={f.title}
        subtitle={`${typeLabel(f.type)} · due ${formatDate(f.dueAt)}`}
        titleExtra={
          <span className="crm-fu-detail__badges">
            <FollowUpStatusBadge followUp={f} />
            <PriorityBadge priority={f.priority} />
          </span>
        }
        actions={
          canManage && pending ? (
            <>
              {f.inProgress ? null : <Button onClick={() => open('start', f)}>Start</Button>}
              <Button variant="primary" onClick={() => open('complete', f)}>
                Complete
              </Button>
              <Button onClick={() => open('reschedule', f)}>Reschedule</Button>
              <Button as={Link} to={followUpEditPath(f.id)}>
                Edit
              </Button>
              <Button variant="danger-outline" onClick={() => open('cancel', f)}>
                Cancel
              </Button>
            </>
          ) : (
            <Button as={Link} to={ROUTES.followUps} variant="primary" size="lg">
              All follow-ups
            </Button>
          )
        }
      />
      <NoticeBanner notice={notice} onClose={clear} />

      <div className="crm-grid crm-grid--lg">
        <div className="crm-col-lg-7 crm-stack">
          <Card body className="crm-stack">
            <h2 className="crm-card-title">Details</h2>
            <dl className="crm-fields crm-flush">
              <Field label="Linked to">
                {f.leadId ? (
                  <Link to={leadDetailPath(f.leadId)} className="crm-link">
                    {f.leadName} ({f.leadCode})
                  </Link>
                ) : (
                  (f.customerName ?? 'General task (no lead)')
                )}
              </Field>
              <Field label="Assigned to">{f.ownerName}</Field>
              <Field label="Due">
                <StackedWhen value={f.dueAt} />
                {f.isOverdue ? <span className="crm-danger crm-small"> · overdue by {f.overdueMinutes} min</span> : null}
              </Field>
              <Field label="Reminder">{f.reminderMinutesBefore === 0 ? 'At the due time' : `${f.reminderMinutesBefore} minutes before`}</Field>
              <Field label="Rescheduled">{f.rescheduleCount ? `${f.rescheduleCount} time${f.rescheduleCount > 1 ? 's' : ''}` : 'Never'}</Field>
              <Field label="Created"><StackedWhen value={f.createdAt} /></Field>
              <div className="crm-col-12">
                <dt className="crm-small crm-muted crm-normal">Description</dt>
                <dd className="crm-flush">{f.description || '—'}</dd>
              </div>
            </dl>
          </Card>

          {f.status === 'completed' ? (
            <Card body className="crm-stack">
              <div className="crm-fu-section-head">
                <h2 className="crm-card-title">Outcome</h2>
                {canManage ? (
                  <Button variant="primary" size="lg" onClick={() => open('outcome', f)}>
                    {f.outcomeCode ? 'Edit outcome' : 'Add outcome'}
                  </Button>
                ) : null}
              </div>
              <dl className="crm-fields crm-flush">
                <Field label="Result">{f.outcomeLabel ?? 'Not recorded'}</Field>
                <Field label="Completed"><StackedWhen value={f.completedAt} /></Field>
                <Field label="Contact with the customer">{f.contactConfirmed ? 'Confirmed' : 'Not confirmed'}</Field>
                <Field label="Comment">{f.outcome}</Field>
              </dl>
            </Card>
          ) : null}

          {f.status === 'cancelled' ? (
            <Card body className="crm-stack">
              <h2 className="crm-card-title">Cancelled</h2>
              <p className="crm-flush">
                {formatDate(f.cancelledAt)}
                {f.cancelReason ? ` · ${f.cancelReason}` : ''}
              </p>
            </Card>
          ) : null}
          <NotesAndHistory id={f.id} canManage={canManage} onMessage={show} />
        </div>
        <div className="crm-col-lg-5 crm-stack">
          <Reminders id={f.id} />
        </div>
      </div>
      {dialogs}
    </div>
  );
}
