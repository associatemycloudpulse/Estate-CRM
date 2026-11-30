import { useState } from 'react';
import Card from 'react-bootstrap/Card';
import { Link } from 'react-router-dom';
import { Button, Modal } from '@/components/ui';
import { leadDetailPath } from '@/constants/routePaths';
import { StageBadge } from '@/features/leads/components/StageBadge';
import { useDismissDuplicate, useLeadDuplicates, useMergeLead } from '@/features/leads/hooks/useLeads';

const REASON = { phone: 'same phone', email: 'same email' };

/**
 * Lists other leads sharing a phone or email with this lead. Managers (`canMerge`) can merge one into this
 * lead; anyone who can edit can mark the flag as "not a duplicate". Renders nothing when there are none.
 */
import './DuplicatesPanel.css';

export function DuplicatesPanel({ lead, stages, canUpdate, canMerge, onMessage }) {
  const duplicates = useLeadDuplicates(lead.id);
  const merge = useMergeLead();
  const dismiss = useDismissDuplicate();
  const [confirm, setConfirm] = useState(null);

  const list = duplicates.data?.data ?? [];
  if (!list.length && !lead.duplicateOf) return null;

  async function handleMerge() {
    try {
      const res = await merge.mutateAsync({ id: lead.id, sourceId: confirm.id });
      const clashes = res?.data?.followUpClashes;
      if (clashes) onMessage?.(`Merged ${confirm.leadCode} into this lead. ${clashes} moved follow-up(s) duplicate another open task, please review.`, 'warning');
      else onMessage?.(`Merged ${confirm.leadCode} into this lead.`);
    } catch (error) {
      onMessage?.(error.message, 'danger');
    }
    setConfirm(null);
  }

  async function handleDismiss() {
    try {
      await dismiss.mutateAsync(lead.id);
      onMessage?.('Duplicate flag dismissed.');
    } catch (error) {
      onMessage?.(error.message, 'danger');
    }
  }

  return (
    <Card body className="crm-dup">
      <div className="crm-cluster crm-cluster--between crm-dup__head">
        <h2 className="crm-card-title">Possible duplicates</h2>
        {lead.duplicateOf && canUpdate ? (
          <Button size="sm" onClick={handleDismiss} loading={dismiss.isPending}>
            Not a duplicate
          </Button>
        ) : null}
      </div>
      {list.length === 0 ? (
        <p className="crm-muted crm-flush">No other leads currently match.</p>
      ) : (
        <ul className="crm-list crm-stack crm-stack--sm">
          {list.map((d) => (
            <li key={d.id} className="crm-cluster crm-cluster--between">
              <div>
                <Link to={leadDetailPath(d.id)} className="crm-strong crm-link">
                  {d.name}
                </Link>{' '}
                <span className="crm-small crm-muted">
                  {d.leadCode} · {d.matchedOn.map((m) => REASON[m] ?? m).join(', ')}
                </span>{' '}
                <StageBadge stageKey={d.stageKey} category={d.stageCategory} stages={stages} />
              </div>
              {canMerge && !lead.archivedAt ? (
                <Button size="sm" onClick={() => setConfirm(d)} disabled={d.stageCategory === 'won'}>
                  Merge into this lead
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {confirm ? (
        <Modal
          open
          title={`Merge ${confirm.leadCode} into ${lead.leadCode}?`}
          description={`${confirm.name}'s history moves to this lead and empty fields are filled from it. ${confirm.name} is hidden afterwards, not deleted. This cannot be undone from the screen.`}
          onClose={() => setConfirm(null)}
          onSubmit={handleMerge}
          submitText="Merge leads"
        />
      ) : null}
    </Card>
  );
}
