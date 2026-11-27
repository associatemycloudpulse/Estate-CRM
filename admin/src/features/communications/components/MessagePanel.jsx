import { Fragment, useEffect, useImperativeHandle, useRef, useState } from 'react';
import Form from 'react-bootstrap/Form';
import { Check, CheckAll, Clock, ExclamationCircle, FileEarmarkText, Reply, Send, Upload } from 'react-bootstrap-icons';
import { Button, EmptyState, ErrorState, FormField, LoadingSkeleton } from '@/components/ui';
import { AttachPicker, MAX_FILES, MAX_FILES_BY_CHANNEL } from '@/features/communications/components/AttachPicker';
import { useAddNote, useLeadActivities, useUploadAttachment } from '@/features/leads/hooks/useLeads';
import { downloadFile } from '@/lib/api/download';
import { datePart } from '@/lib/utils/dateFormat';
import { formatDate, formatFileSize, splitDateTime } from '@/lib/utils/format';
import { useMarkRead, useMessages, useResendMessage, useSendMessage, useTemplates } from '@/features/communications/hooks/useCommunications';
import { ACCEPT, MAX_BYTES } from '@/features/leads/components/AttachmentsPanel';
import { can } from '@/lib/permissions/can';
import { useAuthStore } from '@/store/auth.store';
import './MessagePanel.css';

export const CHANNELS = [
  ['whatsapp', 'WhatsApp'],
  ['email', 'Email'],
];
const channelLabel = (value) => CHANNELS.find(([k]) => k === value)?.[1] ?? value;

function sameCalendarDay(a, b) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

function dayKey(value) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

/** Chat-style day heading: Today, Yesterday, or the company date format. */
function dayHeading(value) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (sameCalendarDay(d, today)) return 'Today';
  if (sameCalendarDay(d, yesterday)) return 'Yesterday';
  return datePart(d);
}

/** Small WhatsApp-style ticks beside the time (outbound only). */
function DeliveryTicks({ status }) {
  if (!status || status === 'received') return null;
  if (status === 'failed' || status === 'bounced') {
    return (
      <span className="crm-bubble__ticks is-failed" aria-label="Failed" title="Failed">
        <ExclamationCircle aria-hidden />
      </span>
    );
  }
  if (status === 'queued') {
    return (
      <span className="crm-bubble__ticks is-pending" aria-label="Sending" title="Sending">
        <Clock aria-hidden />
      </span>
    );
  }
  if (status === 'delivered' || status === 'read') {
    return (
      <span className={`crm-bubble__ticks is-done${status === 'read' ? ' is-read' : ''}`} aria-label={status === 'read' ? 'Read' : 'Delivered'} title={status === 'read' ? 'Read' : 'Delivered'}>
        <CheckAll aria-hidden />
      </span>
    );
  }
  // sent / simulated
  return (
    <span className="crm-bubble__ticks is-sent" aria-label={status === 'simulated' ? 'Simulated, not sent' : 'Sent'} title={status === 'simulated' ? 'Simulated, not sent' : 'Sent'}>
      <Check aria-hidden />
    </span>
  );
}

/** Two-part label: on a narrow composer the first part is hidden from view (still read aloud), so the row stays one line. */
const ShortLabel = ({ extra, word }) => (
  <span>
    <span className="crm-composer__extra">{extra}</span>
    <span className="crm-composer__word">{word}</span>
  </span>
);

/** Sends one message to a lead: free text or an approved template, over WhatsApp or email. */
function Composer({ leadId, onSent, replySubject, tabs = null, ref }) {
  const send = useSendMessage();
  const upload = useUploadAttachment();
  const canUpload = can(useAuthStore((s) => s.permissions), 'lead:update');
  const [uploading, setUploading] = useState(0); // dropped files still on their way; Send waits for them
  const draft = useRef(0); // changes whenever the chosen files are thrown away, so a late upload is not added back
  const [channel, setChannel] = useState('whatsapp');
  const [useTemplate, setUseTemplate] = useState(false);
  const [templateId, setTemplateId] = useState('');
  const [subject, setSubject] = useState('');
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [attachmentIds, setAttachmentIds] = useState([]);
  const templates = useTemplates({ channel, active: true }, { enabled: useTemplate });
  const chosen = templates.data?.data.find((t) => t.id === templateId);

  /** Files dropped on the conversation: each is checked, saved on the lead and attached to this message. */
  async function addFiles(files) {
    setError('');
    if (!canUpload) return setError('You need permission to edit this lead to upload files.');
    if (useTemplate && channel === 'whatsapp') return setError('A WhatsApp template message cannot carry a file. Turn off the template first.');
    const max = MAX_FILES_BY_CHANNEL[channel] ?? MAX_FILES;
    const room = max === 1 ? 1 : max - attachmentIds.length;
    if (room <= 0) return setError(`At most ${max} files can be sent with one email.`);
    const problems = [];
    const good = files.filter((file) => {
      const fits = file.size > 0 && file.size <= MAX_BYTES;
      const known = ACCEPT.split(',').some((ext) => file.name.toLowerCase().endsWith(ext));
      if (!known) problems.push(`"${file.name}" is not a supported file type.`);
      else if (!fits) problems.push(`"${file.name}" must be between 1 byte and ${formatFileSize(MAX_BYTES)}.`);
      return known && fits;
    });
    if (good.length > room) problems.push(max === 1 ? `WhatsApp sends one file per message, so only "${good[0].name}" was attached.` : `At most ${max} files can be sent with one email.`);
    const started = draft.current;
    const take = good.slice(0, room);
    setUploading((n) => n + take.length);
    for (const file of take) {
      try {
        const res = await upload.mutateAsync({ id: leadId, file });
        const id = res?.data?.id;
        if (id && draft.current === started) setAttachmentIds((ids) => (max === 1 ? [id] : [...ids, id].slice(0, max)));
      } catch (err) {
        problems.push(err.message);
      } finally {
        setUploading((n) => n - 1);
      }
    }
    if (problems.length) setError(problems.join(' '));
  }
  useImperativeHandle(ref, () => ({ addFiles }));

  async function handleSend() {
    if (uploading) return;
    setError('');
    if (useTemplate && !templateId) return setError('Choose a template');
    if (!useTemplate && !text.trim()) return setError('Write a message');
    if (channel === 'email' && !useTemplate && !subject.trim()) return setError('Add a subject for the email');
    try {
      const sent = await send.mutateAsync({
        leadId,
        body: {
          ...(useTemplate ? { channel, templateId } : { channel, text: text.trim(), ...(channel === 'email' ? { subject: subject.trim() } : {}) }),
          // A file goes with free text on either channel; a WhatsApp template message cannot carry one.
          ...(attachmentIds.length && (channel === 'email' || !useTemplate) ? { attachmentIds } : {}),
        },
      });
      setText('');
      setSubject('');
      draft.current += 1;
      setAttachmentIds([]);
      // Say what really happened: a simulated or queued message has not been sent to the customer.
      const status = sent?.data?.status;
      onSent?.(
        status === 'simulated'
          ? `${channelLabel(channel)} message recorded as a simulation. Nothing was sent.`
          : status === 'queued'
            ? `${channelLabel(channel)} provider is busy. The message will be retried automatically.`
            : `${channelLabel(channel)} message sent.`,
      );
    } catch (err) {
      setError(err.message);
    }
  }

  // Attach + Send stay in the same footer bar for free text and templates (compact Attach, not the full picker).
  const sendButton = (
    <Button variant="primary" className="crm-send" icon={<Send aria-hidden />} onClick={handleSend} loading={send.isPending || uploading > 0}>
      Send
    </Button>
  );
  const footerBar = (
    <div className="crm-compose__bar">
      {channel === 'email' || !useTemplate ? (
        <AttachPicker key={channel} leadId={leadId} channel={channel} value={attachmentIds} onChange={setAttachmentIds} compact />
      ) : null}
      {sendButton}
    </div>
  );

  return (
    <div className="crm-composer">
      <div className="crm-composer__top">
        {tabs}
        <div className="crm-composer__opts">
          <FormField label="Channel" hideLabel className="crm-form-field--flush">
            <Form.Select
              className="crm-composer__channel"
              value={channel}
              onChange={(e) => {
                setChannel(e.target.value);
                setTemplateId('');
                draft.current += 1;
                setAttachmentIds([]);
                // Answering an email: start the subject with the customer's own ("Re: ...").
                if (e.target.value === 'email' && !subject && replySubject) setSubject(replySubject);
              }}
            >
              {CHANNELS.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Form.Select>
          </FormField>
          <Form.Check
            type="switch"
            id={`tpl-${leadId}`}
            className="crm-composer__tpl"
            label={<ShortLabel extra="Use a " word="template" />}
            checked={useTemplate}
            onChange={(e) => {
              setUseTemplate(e.target.checked);
              if (channel === 'whatsapp') {
                draft.current += 1;
                setAttachmentIds([]); // a template message cannot carry a file
              }
            }}
          />
        </div>
      </div>

      {useTemplate ? (
        <div className="crm-composer__main crm-stack crm-stack--sm">
          <FormField label="Template" className="crm-form-field--flush">
            <Form.Select value={templateId} onChange={(e) => setTemplateId(e.target.value)} disabled={templates.isLoading}>
              <option value="">{templates.isLoading ? 'Loading…' : 'Choose a template'}</option>
              {(templates.data?.data ?? []).map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </Form.Select>
          </FormField>
          {chosen ? <div className="crm-small crm-muted crm-prewrap">{chosen.subject ? `${chosen.subject}\n` : ''}{chosen.body}</div> : null}
          {error ? (
            <div className="alert alert-danger crm-alert-tight crm-flush" role="alert">
              {error}
            </div>
          ) : null}
          <div className="crm-compose">{footerBar}</div>
        </div>
      ) : (
        <>
          {channel === 'email' ? (
            <FormField label="Subject" hideLabel className="crm-form-field--flush crm-composer__subject">
              <Form.Control value={subject} maxLength={200} placeholder="Subject" onChange={(e) => setSubject(e.target.value)} />
            </FormField>
          ) : null}
          <FormField label="Message" hideLabel className="crm-form-field--flush">
            {(controlProps) => (
              <div className="crm-compose">
                <Form.Control {...controlProps} as="textarea" rows={2} value={text} maxLength={2000} placeholder="Type your message…" onChange={(e) => setText(e.target.value)} />
                {footerBar}
              </div>
            )}
          </FormField>
          {error ? (
            <div className="alert alert-danger crm-alert-tight crm-flush crm-composer__error" role="alert">
              {error}
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}

/** An internal note: stored on the lead, shown in this thread, and never sent to the customer. */
function NoteComposer({ leadId, onAdded, tabs = null }) {
  const addNote = useAddNote();
  const [text, setText] = useState('');
  const [visibility, setVisibility] = useState('team');
  const [error, setError] = useState('');

  async function handleAdd() {
    if (!text.trim()) return setError('Write the note first');
    setError('');
    try {
      await addNote.mutateAsync({ id: leadId, body: { text: text.trim(), visibility } });
      setText('');
      onAdded?.(visibility === 'private' ? 'Private note saved. Only you can see it.' : 'Internal note saved. It was not sent to the customer.');
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="crm-composer">
      <div className="crm-composer__top">{tabs}</div>
      <div className="crm-composer__main crm-stack crm-stack--sm">
      <FormField label="Internal note" className="crm-form-field--flush" help="Not sent to the customer.">
        <Form.Control as="textarea" rows={3} value={text} maxLength={2000} onChange={(e) => setText(e.target.value)} />
      </FormField>
      <div className="crm-cluster crm-cluster--between">
        <Form.Select size="sm" className="crm-w-auto" aria-label="Who can see this note" value={visibility} onChange={(e) => setVisibility(e.target.value)}>
          <option value="team">Visible to my team</option>
          <option value="private">Only me</option>
        </Form.Select>
        <Button variant="primary" onClick={handleAdd} loading={addNote.isPending}>
          Add note
        </Button>
      </div>
      {error ? (
        <div className="alert alert-danger crm-alert-tight crm-flush" role="alert">
          {error}
        </div>
      ) : null}
      </div>
    </div>
  );
}

/**
 * WhatsApp and email history of one lead (oldest first) with a composer.
 * Opening the panel marks the lead's inbound messages as read.
 */
export function MessagePanel({ leadId, canSend, readOnly = false, onMessage, internalNotes = false, canNote = false }) {
  const messages = useMessages(leadId);
  const activities = useLeadActivities(leadId, { page: 1, limit: 100 }, { enabled: internalNotes });
  const [mode, setMode] = useState('reply');
  const markRead = useMarkRead();
  const resend = useResendMessage();
  const [resending, setResending] = useState(null);
  const composerRef = useRef(null);
  const [dropping, setDropping] = useState(false); // files are being dragged over the conversation
  const { mutate: markAsRead } = markRead;
  const threadRef = useRef(null);
  const shownCount = (messages.data?.data?.length ?? 0) + (activities.data?.data?.length ?? 0);

  // Show the latest message when a conversation opens or a new one arrives.
  useEffect(() => {
    const el = threadRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [leadId, shownCount]);

  // Opening the conversation marks it read; a reply that arrives while it is open (live, over the socket) is read at
  // once too, so the unread badge never counts a message the person is looking at.
  const unreadInbound = (messages.data?.data ?? []).filter((m) => m.direction === 'in' && !m.read).length;
  useEffect(() => {
    if (leadId) markAsRead(leadId);
  }, [leadId, unreadInbound, markAsRead]);

  /** Sends a failed message again. The server repeats every check of a new send, so a refusal comes back with its reason. */
  async function handleResend(m) {
    setResending(m.id);
    try {
      await resend.mutateAsync(m.id);
      onMessage?.(`${channelLabel(m.channel)} message sent again.`);
    } catch (error) {
      onMessage?.(error.message, 'danger');
    } finally {
      setResending(null);
    }
  }

  // Internal notes (when asked for) are shown in time order between the messages, styled apart so they cannot be
  // mistaken for something the customer saw.
  const notes = internalNotes ? (activities.data?.data ?? []).filter((a) => a.type === 'note') : [];
  async function handleDownload(m, index, file) {
    try {
      await downloadFile(`/communications/${m.id}/attachments/${index}`, file.name);
    } catch (error) {
      onMessage?.(error.message, 'danger');
    }
  }

  let body;
  if (messages.isLoading) body = <LoadingSkeleton count={2} label="Loading messages" />;
  else if (messages.isError) body = <ErrorState compact onRetry={() => messages.refetch()} />;
  else if (!messages.data.data.length && !notes.length) body = <EmptyState compact title="No messages yet" description="WhatsApp and email messages with this lead appear here." />;
  else {
    const items = [
      ...messages.data.data.map((m) => ({ kind: 'message', at: new Date(m.createdAt).getTime(), m })),
      ...notes.map((n) => ({ kind: 'note', at: new Date(n.occurredAt).getTime(), n })),
    ].sort((x, y) => x.at - y.at);
    const timeOf = (item) => (item.kind === 'note' ? item.n.occurredAt : item.m.createdAt);
    body = (
      <div className="crm-thread" role="log" ref={threadRef} aria-label="Messages">
        {items.map((item, index) => {
          const at = timeOf(item);
          const key = dayKey(at);
          // A day heading goes above the first item of each day.
          const showDay = Boolean(key) && (index === 0 || key !== dayKey(timeOf(items[index - 1])));
          if (item.kind === 'note') {
            const n = item.n;
            const { time } = splitDateTime(n.occurredAt);
            return (
              <Fragment key={`note-${n.id}`}>
                {showDay ? (
                  <div className="crm-thread__day" role="separator">
                    <span>{dayHeading(at)}</span>
                  </div>
                ) : null}
                <div className="crm-bubble crm-bubble--note" aria-label="Internal note">
                  <div className="crm-bubble__label">{n.visibility === 'private' ? 'Private note · only you can see this' : 'Internal note · your team only'} · not sent to the customer</div>
                  <div>{n.summary}</div>
                  <div className="crm-bubble__foot">
                    <span className="crm-bubble__time">{time || formatDate(n.occurredAt)}</span>
                  </div>
                </div>
              </Fragment>
            );
          }

          const m = item.m;
          const { time } = splitDateTime(m.createdAt);
          return (
            <Fragment key={m.id}>
              {showDay ? (
                <div className="crm-thread__day" role="separator">
                  <span>{dayHeading(at)}</span>
                </div>
              ) : null}
              <div className={`crm-bubble crm-bubble--${m.direction}`}>
                {m.subject ? <div className="crm-bubble__subject">{m.subject}</div> : null}
                <div className="crm-bubble__body">{m.body}</div>
                {m.attachments?.length ? (
                  <ul className="crm-bubble__files" aria-label="Attachments">
                    {m.attachments.map((a, index) => (
                      <li key={a.name}>
                        {a.stored ? (
                          <button type="button" className="crm-link crm-linklike" onClick={() => handleDownload(m, index, a)} aria-label={`Download ${a.name}`}>
                            {a.name}
                          </button>
                        ) : (
                          <span>{a.name}</span>
                        )}{' '}
                        <span className="crm-muted">({a.size ? formatFileSize(a.size) : 'size unknown'}{a.stored ? '' : ', not kept'})</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
                <div className="crm-bubble__foot">
                  <span className="crm-bubble__time">{time || formatDate(m.createdAt)}</span>
                  {m.direction === 'out' ? <DeliveryTicks status={m.status} /> : null}
                </div>
                {m.status === 'queued' && m.nextRetryAt ? (
                  <div className="crm-bubble__status crm-muted">
                    {m.unconfirmed ? 'Waiting for the provider to confirm it before trying again, so it is not sent twice.' : 'Will retry automatically.'}
                  </div>
                ) : null}
                {m.error ? <div className="crm-bubble__status crm-danger">{m.error}</div> : null}
                {m.direction === 'out' && m.status === 'failed' && canSend && !readOnly ? (
                  <div className="crm-bubble__actions">
                    <Button size="sm" onClick={() => handleResend(m)} loading={resending === m.id} aria-label={`Send message again: ${m.body.slice(0, 40)}`}>
                      Send again
                    </Button>
                  </div>
                ) : null}
              </div>
            </Fragment>
          );
        })}
      </div>
    );
  }

  // Replying to an email starts from the customer's subject.
  const lastEmail = (messages.data?.data ?? []).find((m) => m.channel === 'email' && m.subject);
  const replySubject = lastEmail ? `Re: ${lastEmail.subject.replace(/^(re:\s*)+/i, '')}`.slice(0, 200) : '';
  const showNoteTab = internalNotes && canNote && !readOnly;
  const tabs = showNoteTab ? (
    <div className="crm-inbox__modes" role="tablist" aria-label="Reply or add a note">
      {[
        ['reply', 'Reply', Reply],
        ['note', <ShortLabel key="note" extra="Internal " word="note" />, FileEarmarkText],
      ].map(([key, label, Icon]) => (
        <button key={key} type="button" role="tab" aria-selected={mode === key} aria-label={key === 'note' ? 'Internal note' : undefined} title={key === 'note' ? 'Internal note' : undefined} className={`crm-inbox__mode ${mode === key ? 'is-active' : ''}`} onClick={() => setMode(key)}>
          <Icon aria-hidden /> {label}
        </button>
      ))}
    </div>
  ) : null;
  const composer =
    showNoteTab && mode === 'note' ? (
      <NoteComposer leadId={leadId} onAdded={onMessage} tabs={tabs} />
    ) : canSend && !readOnly ? (
      <Composer ref={composerRef} leadId={leadId} onSent={onMessage} replySubject={replySubject} tabs={tabs} />
    ) : tabs ? (
      <div className="crm-composer__top">{tabs}</div>
    ) : null;
  const takesFiles = canSend && !readOnly;
  const carriesFiles = (event) => Array.from(event.dataTransfer?.types ?? []).includes('Files');

  function handleDrag(event) {
    if (!takesFiles || !carriesFiles(event)) return;
    event.preventDefault(); // without this the browser opens the file instead
    setDropping(true);
  }

  function handleDrop(event) {
    if (!takesFiles || !carriesFiles(event)) return;
    event.preventDefault();
    setDropping(false);
    const files = Array.from(event.dataTransfer.files ?? []);
    if (!files.length) return;
    if (composerRef.current) composerRef.current.addFiles(files);
    else onMessage?.('Switch to Reply to attach a file.', 'danger');
  }

  return (
    <div
      className={`crm-stack crm-msgpanel${dropping ? ' is-dropping' : ''}`}
      onDragEnter={handleDrag}
      onDragOver={handleDrag}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setDropping(false);
      }}
      onDrop={handleDrop}
    >
      {dropping ? (
        <div className="crm-msgpanel__drop" aria-hidden="true">
          <Upload />
          <span>Drop images or files to attach</span>
        </div>
      ) : null}
      {body}
      <div className="crm-msgpanel__composer">{composer}</div>
    </div>
  );
}
