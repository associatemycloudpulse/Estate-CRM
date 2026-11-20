import { useState } from 'react';
import Card from 'react-bootstrap/Card';
import { Button, Modal } from '@/components/ui';
import { useResolveUnmatched, useUnmatched } from '@/features/communications/hooks/useCommunications';
import { LeadPicker } from '@/components/forms/LeadPicker';
import { formatDate } from '@/lib/utils/format';

/**
 * Emails from people who are not leads. An email has no phone number to make a lead from, so each one waits here until a
 * person links it to the right lead (their address is then remembered on the lead) or dismisses it.
 */
export function UnmatchedEmails({ onMessage }) {
  const unmatched = useUnmatched();
  const resolve = useResolveUnmatched();
  const [linking, setLinking] = useState(null);
  const [target, setTarget] = useState(null);
  const rows = unmatched.data?.data ?? [];
  if (!rows.length) return null;

  async function handleLink() {
    if (!target) {
      onMessage?.('Choose the lead this email belongs to.', 'danger'); // shown, not thrown: nothing catches a throw here
      return;
    }
    try {
      await resolve.mutateAsync({ id: linking.id, leadId: target.id });
      onMessage?.(`Email linked to ${target.name}.`);
      setLinking(null);
      setTarget(null);
    } catch (error) {
      onMessage?.(error.message, 'danger');
    }
  }

  async function dismiss(row) {
    try {
      await resolve.mutateAsync({ id: row.id });
      onMessage?.('Dismissed.');
    } catch (error) {
      onMessage?.(error.message, 'danger');
    }
  }

  return (
    <Card body className="crm-stack crm-stack--sm" as="section" aria-label="Emails from unknown senders">
      <h2 className="crm-card-title crm-flush">
        Emails from people who are not leads yet <span className="crm-muted crm-normal">({rows.length})</span>
      </h2>
      <ul className="crm-list crm-unmatched">
        {rows.map((r) => (
          <li key={r.id} className="crm-unmatched__row">
            <div className="crm-min-0">
              <div className="crm-strong crm-truncate">
                {r.fromName ? `${r.fromName} ` : ''}
                <span className="crm-muted crm-normal">{r.fromAddress}</span>
              </div>
              <div className="crm-small crm-truncate">{r.subject || '(no subject)'}</div>
              <div className="crm-small crm-muted crm-truncate">
                {r.body} · {formatDate(r.receivedAt)}
                {r.attachments.length ? ` · ${r.attachments.length} file(s)` : ''}
              </div>
            </div>
            <div className="crm-cluster crm-cluster--nowrap">
              <Button size="sm" onClick={() => setLinking(r)} aria-label={`Link the email from ${r.fromAddress} to a lead`}>
                Link to a lead
              </Button>
              <Button size="sm" variant="danger-outline" onClick={() => dismiss(r)} aria-label={`Dismiss the email from ${r.fromAddress}`}>
                Dismiss
              </Button>
            </div>
          </li>
        ))}
      </ul>
      {linking ? (
        <Modal
          open
          title="Link this email to a lead"
          description={`From ${linking.fromAddress}. It is recorded on the lead you choose, and later emails from this address will match that lead by themselves.`}
          onClose={() => {
            setLinking(null);
            setTarget(null);
          }}
          onSubmit={handleLink}
          submitText="Link email"
        >
          <LeadPicker value={target} onChange={setTarget} />
        </Modal>
      ) : null}
    </Card>
  );
}
