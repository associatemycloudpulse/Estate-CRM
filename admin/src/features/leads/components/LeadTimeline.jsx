import { useState } from 'react';
import Form from 'react-bootstrap/Form';
import { Button, EmptyState, ErrorState, LoadingSkeleton, StatusBadge } from '@/components/ui';
import { useAddNote, useDeleteNote, useLeadActivities } from '@/features/leads/hooks/useLeads';
import { formatDate } from '@/lib/utils/format';
import './LeadTimeline.css';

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

function NoteList({ items, canAddNotes, readOnly, onDelete }) {
  return (
    <ol className="crm-list crm-stack">
      {items.map((a) => (
        <li key={a.id} className={`crm-timeline__item ${a.type === 'note' ? 'is-note' : ''}`}>
          <div className={a.type === 'note' ? 'crm-prewrap' : undefined}>{a.summary}</div>
          <div className="crm-small crm-muted crm-cluster">
            <span>
              {a.actorName ?? 'System'} · {formatDate(a.occurredAt)}
            </span>
            {a.type === 'note' ? (
              <StatusBadge tone={a.visibility === 'private' ? 'warning' : 'info'} size="sm" dot={false}>
                {a.visibility === 'private' ? 'Private note' : 'Note'}
              </StatusBadge>
            ) : null}
            {a.type === 'note' && a.isMine && canAddNotes && !readOnly ? (
              <Button size="sm" variant="link" className="crm-timeline__delete" onClick={() => onDelete(a.id)}>
                Delete
              </Button>
            ) : null}
          </div>
        </li>
      ))}
    </ol>
  );
}

function useNotes(leadId) {
  const activities = useLeadActivities(leadId, ALL);
  const deleteNote = useDeleteNote();
  const [error, setError] = useState('');
  async function remove(noteId) {
    setError('');
    try {
      await deleteNote.mutateAsync({ id: leadId, noteId });
    } catch (err) {
      setError(err.message);
    }
  }
  return { activities, error, setError, remove };
}

function ErrorAlert({ error }) {
  return error ? (
    <div className="alert alert-danger" role="alert">
      {error}
    </div>
  ) : null;
}

/** Activity timeline (every event and team note, newest first) with a team-note composer. Private notes live in PrivateNotes. */
export function LeadTimeline({ leadId, canAddNotes, readOnly = false }) {
  const { activities, error, setError, remove } = useNotes(leadId);
  let body;
  if (activities.isLoading) body = <LoadingSkeleton count={3} label="Loading timeline" />;
  else if (activities.isError) body = <ErrorState compact onRetry={() => activities.refetch()} />;
  else {
    const items = activities.data.data.filter((a) => !isPrivateNote(a));
    body = items.length ? <NoteList items={items} canAddNotes={canAddNotes} readOnly={readOnly} onDelete={remove} /> : <EmptyState compact title="No activity yet" />;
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
export function PrivateNotes({ leadId, canAddNotes, readOnly = false }) {
  const { activities, error, setError, remove } = useNotes(leadId);
  let body;
  if (activities.isLoading) body = <LoadingSkeleton count={2} label="Loading private notes" />;
  else if (activities.isError) body = <ErrorState compact onRetry={() => activities.refetch()} />;
  else {
    const items = activities.data.data.filter(isPrivateNote);
    body = items.length ? (
      <NoteList items={items} canAddNotes={canAddNotes} readOnly={readOnly} onDelete={remove} />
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
