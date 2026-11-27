import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import Card from 'react-bootstrap/Card';
import Form from 'react-bootstrap/Form';
import { UserAvatar } from '@/features/auth/components/UserAvatar';
import { Button, EmptyState, Modal, NoticeBanner } from '@/components/ui';
import { ConversationList, CONVERSATION_STATUS_LABELS } from '@/features/communications/components/ConversationList';
import { LeadContextPanel } from '@/features/communications/components/LeadContextPanel';
import { MessagePanel } from '@/features/communications/components/MessagePanel';
import { UnmatchedEmails } from '@/features/communications/components/UnmatchedEmails';
import { LeadPicker } from '@/components/forms/LeadPicker';
import { useInbox, useRelinkConversation, useSetConversationStatus } from '@/features/communications/hooks/useCommunications';
import { useUserOptions } from '@/features/leads/hooks/useLeads';
import { useNotice } from '@/hooks/useNotice';
import { can } from '@/lib/permissions/can';
import { useAuthStore } from '@/store/auth.store';
import './InboxPage.css';

const NO_FILTERS = { q: '', channel: '', status: '', assignee: '', unread: '' };

/**
 * Three panels: conversations (search + filters) / the thread with its composer / the lead's profile.
 * Updates arrive over the socket (see useRealtime), so a new reply or delivery change appears without a refresh.
 */
export function InboxPage() {
  const permissions = useAuthStore((s) => s.permissions);
  const [filters, setFilters] = useState(NO_FILTERS);
  const [searchParams] = useSearchParams();
  const [selectedId, setSelectedId] = useState(() => searchParams.get('lead') || null); // ?lead=<id> opens that conversation (e.g. from the dashboard)
  const { notice, show, clear } = useNotice();
  const query = Object.fromEntries(Object.entries(filters).filter(([, v]) => v));
  const inbox = useInbox(query);
  const owners = useUserOptions(can(permissions, 'lead:assign'));
  const setStatus = useSetConversationStatus();
  const relink = useRelinkConversation();
  const [linking, setLinking] = useState(false);
  const [target, setTarget] = useState(null);
  const rows = inbox.data?.data ?? [];
  // A lead opened from the list stays open even if a filter later hides it, so typing in search never closes the thread.
  const selected = rows.find((r) => r.leadId === selectedId);
  const canSend = can(permissions, 'communication:send');

  async function handleStatus(status) {
    try {
      await setStatus.mutateAsync({ leadId: selectedId, status });
      show(`Marked as ${CONVERSATION_STATUS_LABELS[status].toLowerCase()}.`);
    } catch (error) {
      show(error.message, 'danger');
    }
  }

  /** Moves the open conversation onto the lead the agent picked, and follows it there. */
  async function handleRelink() {
    if (!target) {
      show('Choose the lead these messages belong to.', 'danger'); // shown, not thrown: nothing catches a throw here
      return;
    }
    try {
      const res = await relink.mutateAsync({ leadId: selectedId, targetLeadId: target.id });
      setLinking(false);
      setSelectedId(target.id);
      setTarget(null);
      show(`${res.data.moved} message(s) moved to ${target.name}.`);
    } catch (error) {
      show(error.message, 'danger');
    }
  }

  return (
    <div className="crm-stack crm-stack--lg crm-inbox-page" data-view={selectedId ? 'thread' : 'list'}>
      {/* The breadcrumb already names the page; the heading is kept for screen readers so the chat gets the room. */}
      <h1 className="visually-hidden">Inbox</h1>
      <NoticeBanner notice={notice} onClose={clear} />
      {canSend && can(permissions, 'lead:assign') ? <UnmatchedEmails onMessage={show} /> : null}
      <div className="crm-inbox">
        <Card className="crm-inbox__panel crm-inbox__panel--list" as="section" aria-label="Conversations">
          <ConversationList filters={filters} onFilters={setFilters} owners={owners.data?.data ?? []} inbox={inbox} selectedId={selectedId} onSelect={setSelectedId} />
        </Card>

        <Card body className="crm-inbox__panel crm-inbox__panel--thread" as="section" aria-label="Conversation">
          {selectedId ? (
            <div className="crm-stack crm-inbox__conv">
              <div className="crm-inbox__thead">
                <div className="crm-inbox__who">
                  <Button size="sm" className="crm-inbox__back" onClick={() => setSelectedId(null)} aria-label="Back to conversations">
                    ←
                  </Button>
                  <UserAvatar user={{ name: selected?.leadName }} size="2.5rem" />
                  <div className="crm-inbox__id">
                    <h2 className="crm-card-title crm-flush crm-inbox__name">{selected?.leadName ?? 'Conversation'}</h2>
                    {selected ? <span className="crm-inbox__sub">Lead · {CONVERSATION_STATUS_LABELS[selected.status] ?? selected.status}</span> : null}
                  </div>
                </div>
                <div className="crm-cluster crm-inbox__actions">
                {canSend && can(permissions, 'lead:update') && selected ? (
                  <Button size="sm" onClick={() => setLinking(true)}>
                    Link to another lead
                  </Button>
                ) : null}
                {canSend && selected ? (
                  <Form.Select size="sm" className="crm-w-auto" aria-label="Conversation status" value={selected.status} onChange={(e) => handleStatus(e.target.value)}>
                    {Object.entries(CONVERSATION_STATUS_LABELS).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </Form.Select>
                ) : null}
                </div>
              </div>
              <MessagePanel key={selectedId} leadId={selectedId} canSend={canSend} onMessage={show} internalNotes canNote={can(permissions, 'lead:update')} />
            </div>
          ) : (
            <EmptyState compact title="Choose a conversation" description="Pick a lead on the left to read and reply." />
          )}
        </Card>

        <Card body className="crm-inbox__panel crm-inbox__panel--context" as="aside" aria-label="Lead profile">
          {selectedId && can(permissions, 'lead:view') ? (
            <LeadContextPanel key={selectedId} leadId={selectedId} onMessage={show} />
          ) : (
            <EmptyState compact title="Lead profile" description="Details of the lead you open appear here." />
          )}
        </Card>
      </div>
      {linking ? (
        <Modal
          open
          title="Link to another lead"
          description="Use this when the messages came from someone who is already a lead under another record. Every message in this conversation moves to the lead you choose."
          onClose={() => {
            setLinking(false);
            setTarget(null);
          }}
          onSubmit={handleRelink}
          submitText="Move conversation"
        >
          <LeadPicker value={target} onChange={setTarget} />
        </Modal>
      ) : null}
    </div>
  );
}
