import { useRef, useState } from 'react';
import { allowNextNavigation, useUnsavedChanges } from '@/store/unsaved.store';
import Card from 'react-bootstrap/Card';
import Form from 'react-bootstrap/Form';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Button, ErrorState, FormField, LoadingSkeleton, PageHeader } from '@/components/ui';
import { ROUTES, followUpDetailPath } from '@/constants/routePaths';
import { FollowUpErrorAlert } from '@/features/follow-ups/components/FollowUpErrorAlert';
import { FollowUpFields } from '@/features/follow-ups/components/FollowUpFields';
import { buildBody, initialValues, validate } from '@/features/follow-ups/followUpForm';
import { useCreateFollowUp, useFollowUp, useUpdateFollowUp } from '@/features/follow-ups/hooks/useFollowUps';
import { LeadPicker } from '@/components/forms/LeadPicker';
import { useNotice } from '@/hooks/useNotice';
import { fieldErrorsFromApi } from '@/lib/api/query';

/** The form itself. `followUp` is set when editing; `key` it by id so a different task starts from its own values. */
function TaskForm({ mode, followUp }) {
  const navigate = useNavigate();
  const create = useCreateFollowUp();
  const update = useUpdateFollowUp();
  const { show } = useNotice();
  const [lead, setLead] = useState(null);
  const [values, setValues] = useState(() => initialValues(followUp));
  const [errors, setErrors] = useState({});
  const [initialJson] = useState(() => JSON.stringify(initialValues(followUp)));
  useUnsavedChanges(JSON.stringify(values) !== initialJson);
  const set = (key) => (event) => setValues((v) => ({ ...v, [key]: event.target.value }));

  const submitting = useRef(false); // blocks a second submit before the button has re-rendered as disabled

  async function handleSubmit(event) {
    event.preventDefault();
    if (submitting.current) return;
    const found = validate(values, { mode, followUp, lead });
    setErrors(found);
    if (Object.keys(found).length) return;
    submitting.current = true;
    try {
      const body = buildBody(values, { mode, followUp, lead });
      const res = mode === 'create' ? await create.mutateAsync(body) : await update.mutateAsync({ id: followUp.id, body });
      allowNextNavigation();
      // A new task returns to the main list; an edit returns to the task. replace: Back never reopens the saved form.
      if (mode === 'create') show('Task created.');
      navigate(mode === 'create' ? ROUTES.followUps : followUpDetailPath(res.data.id), { replace: true });
    } catch (error) {
      setErrors(fieldErrorsFromApi(error));
    } finally {
      submitting.current = false;
    }
  }

  return (
    <Card body>
      <Form onSubmit={handleSubmit} noValidate className="crm-stack">
        <FollowUpErrorAlert errors={errors} className="crm-flush" />
        {mode === 'create' ? (
          <FormField label="Lead" required={values.type !== 'task'} optional={values.type === 'task'} group error={!lead ? errors.leadId : undefined} help="A general follow-up does not need a lead.">
            {() => <LeadPicker value={lead} onChange={setLead} />}
          </FormField>
        ) : (
          <p className="crm-flush crm-muted">
            Linked to: {followUp.leadName ? `${followUp.leadName} (${followUp.leadCode})` : (followUp.customerName ?? 'General task')}
          </p>
        )}
        <FollowUpFields
          values={values}
          errors={errors}
          set={set}
          leadId={mode === 'edit' ? followUp.leadId : lead?.id}
          current={mode === 'edit' ? { id: followUp.ownerId, name: followUp.ownerName } : undefined}
        />
        <div className="crm-form-actions">
          <Button type="submit" variant="primary" loading={create.isPending || update.isPending}>
            {mode === 'create' ? 'Create task' : 'Save changes'}
          </Button>
          <Button as={Link} to={mode === 'edit' ? followUpDetailPath(followUp.id) : ROUTES.followUps}>
            Cancel
          </Button>
        </div>
      </Form>
    </Card>
  );
}

/** Create a task (/follow-ups/new) or edit a pending one (/follow-ups/:id/edit). */
export function FollowUpFormPage({ mode = 'create' }) {
  const { followUpId } = useParams();
  const task = useFollowUp(mode === 'edit' ? followUpId : undefined);

  if (mode === 'edit') {
    if (task.isLoading) return <LoadingSkeleton count={5} label="Loading task" />;
    if (task.isError) {
      return (
        <ErrorState
          kind={task.error?.status === 403 ? 'forbidden' : 'error'}
          title={task.error?.status === 404 ? 'Task not found' : undefined}
          onRetry={task.error?.status === 404 ? undefined : () => task.refetch()}
        />
      );
    }
    if (task.data.data.status !== 'pending') {
      return (
        <ErrorState
          title="This task can no longer be edited"
          description={`It is ${task.data.data.status}. Only pending tasks can be changed.`}
          action={
            <Button as={Link} to={followUpDetailPath(followUpId)}>
              Open the task
            </Button>
          }
        />
      );
    }
  }

  return (
    <div className="crm-stack crm-stack--lg">
      <PageHeader title={mode === 'create' ? 'New task' : 'Edit task'} subtitle={mode === 'create' ? 'Schedule a call, message, meeting or any follow-up.' : 'Change the details, or move it to a new time.'} />
      <TaskForm key={mode === 'edit' ? followUpId : 'new'} mode={mode} followUp={mode === 'edit' ? task.data.data : undefined} />
    </div>
  );
}
