import { useState } from 'react';
import Form from 'react-bootstrap/Form';
import { FormField, Modal } from '@/components/ui';
import { useAgent, useAgentWorkload } from '@/features/agents/hooks/useAgents';
import { useAssignees, useFollowUps } from '@/features/follow-ups/hooks/useFollowUps';
import { fieldErrorsFromApi } from '@/lib/api/query';

/**
 * Confirm deactivating a user. When they still hold open leads the dialog asks what happens to them: keep them as they
 * are, return them to the unassigned queue, or hand them to another active agent. Pending follow-ups can likewise stay
 * or move to someone who can work on them.
 */
export function DeactivateAgentModal({ user, onClose, onSubmit }) {
  const detail = useAgent(user.id, { days: 30 });
  const workload = useAgentWorkload(true);
  const [leads, setLeads] = useState('keep');
  const [reassignToId, setReassignTo] = useState('');
  const [errors, setErrors] = useState({});
  const [followUps, setFollowUps] = useState('keep');
  const [assigneeId, setAssigneeId] = useState('');
  const tasks = useFollowUps({ ownerId: user.id, status: 'pending', page: 1, limit: 1 }, { retry: false });
  const pending = tasks.data?.meta?.total ?? 0;
  const people = useAssignees(undefined, { enabled: followUps === 'reassign', retry: false });

  const open = detail.data?.data.workload.openLeads ?? 0;
  const others = (workload.data?.data.agents ?? []).filter((a) => a.id !== user.id);

  async function handleSubmit() {
    const found = {};
    if (leads === 'reassign' && !reassignToId) found.reassignToId = 'Choose who takes over';
    if (followUps === 'reassign' && !assigneeId) found.followUpAssigneeId = 'Choose who takes over';
    if (Object.keys(found).length) {
      setErrors(found);
      return;
    }
    try {
      await onSubmit({
        ...(leads === 'keep' ? {} : { leads, ...(leads === 'reassign' ? { reassignToId } : {}) }),
        ...(followUps === 'reassign' ? { followUps, followUpAssigneeId: assigneeId } : {}),
      });
    } catch (error) {
      setErrors(fieldErrorsFromApi(error));
    }
  }

  return (
    <Modal
      open
      title={`Deactivate ${user.name}?`}
      description="They are signed out everywhere and can no longer sign in or receive new automatic assignments. Their history stays in the system."
      onClose={onClose}
      onSubmit={handleSubmit}
      submitText="Deactivate"
    >
      {errors._form ? (
        <div className="alert alert-danger" role="alert">
          {errors._form}
        </div>
      ) : null}
      {open > 0 ? (
        <FormField label={`What should happen to their ${open} open lead${open === 1 ? '' : 's'}?`} group>
          {(aria) => (
            <div role="radiogroup" {...aria}>
              <Form.Check type="radio" id="leads-keep" name="leads" label="Keep them assigned to this person" checked={leads === 'keep'} onChange={() => setLeads('keep')} />
              <Form.Check type="radio" id="leads-unassign" name="leads" label="Return them to the unassigned queue" checked={leads === 'unassign'} onChange={() => setLeads('unassign')} />
              <Form.Check type="radio" id="leads-reassign" name="leads" label="Move them to another agent" checked={leads === 'reassign'} onChange={() => setLeads('reassign')} />
            </div>
          )}
        </FormField>
      ) : null}
      {open > 0 && leads === 'reassign' ? (
        <FormField label="New owner" required error={errors.reassignToId}>
          <Form.Select value={reassignToId} onChange={(e) => setReassignTo(e.target.value)}>
            <option value="">Select an agent…</option>
            {others.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} ({a.workload.openLeads} open{a.workload.canTakeLeads ? '' : ', unavailable'})
              </option>
            ))}
          </Form.Select>
        </FormField>
      ) : null}
      {pending > 0 ? (
        <FormField label={`What should happen to their ${pending} pending follow-up${pending === 1 ? '' : 's'}?`} group>
          {(aria) => (
            <div role="radiogroup" {...aria}>
              <Form.Check type="radio" id="tasks-keep" name="followUps" label="Leave the follow-ups with this person" checked={followUps === 'keep'} onChange={() => setFollowUps('keep')} />
              <Form.Check type="radio" id="tasks-reassign" name="followUps" label="Give the follow-ups to someone else" checked={followUps === 'reassign'} onChange={() => setFollowUps('reassign')} />
            </div>
          )}
        </FormField>
      ) : null}
      {pending > 0 && followUps === 'reassign' ? (
        <FormField label="New assignee" required error={errors.followUpAssigneeId}>
          <Form.Select value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)}>
            <option value="">{people.isLoading ? 'Loading people…' : 'Select a person…'}</option>
            {(people.data?.data ?? [])
              .filter((p) => p.id !== user.id)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.roleName ? `${p.name} · ${p.roleName}` : p.name}
                </option>
              ))}
          </Form.Select>
        </FormField>
      ) : null}
    </Modal>
  );
}
