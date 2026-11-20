import Form from 'react-bootstrap/Form';
import { FormField } from '@/components/ui';
import { FOLLOW_UP_PRIORITIES, FOLLOW_UP_TYPES, REMINDER_OPTIONS, isBefore, todayInput } from '@/features/follow-ups/followUpFormat';
import { offered } from '@/features/settings/crmOptions';
import './FollowUpForms.css';

/**
 * The fields of a task, shared by the quick dialog and the full Create/Edit page.
 * `values` / `errors` come from followUpForm.js; `set(key)` returns a change handler; `owners` (people the user may
 * assign to) switches on the "Assigned to" picker; `editing` changes the wording of the assignee hint.
 */
export function FollowUpFields({ values, errors = {}, set, owners, editing = false }) {
  return (
    <>
      <div className="crm-form-grid">
        <div className="crm-span-6">
          <FormField label="Task type" error={errors.type} className="crm-form-field--flush">
            <Form.Select value={values.type} onChange={set('type')}>
              {offered(FOLLOW_UP_TYPES, 'followUp', values.type).map(([v, l]) => (
                <option key={v} value={v}>
                  {v === 'task' ? 'General follow-up' : l}
                </option>
              ))}
            </Form.Select>
          </FormField>
        </div>
        <div className="crm-span-6">
          <FormField label="Priority" error={errors.priority} className="crm-form-field--flush">
            <Form.Select value={values.priority} onChange={set('priority')}>
              {FOLLOW_UP_PRIORITIES.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </Form.Select>
          </FormField>
        </div>
      </div>
      <div className="crm-followup__title">
        <FormField label="Task title" optional error={errors.title} help="Defaults to the type and the lead's name.">
          <Form.Control value={values.title} onChange={set('title')} maxLength={120} />
        </FormField>
      </div>
      <div className="crm-form-grid">
        <div className="crm-span-6">
          <FormField label="Due date" required error={errors.dueAt} className="crm-form-field--flush">
            <Form.Control type="date" value={values.date} min={todayInput()} onChange={(e) => !isBefore(e.target.value, todayInput()) && set('date')(e)} />
          </FormField>
        </div>
        <div className="crm-span-6">
          <FormField label="Due time" required className="crm-form-field--flush">
            <Form.Control type="time" value={values.time} onChange={set('time')} />
          </FormField>
        </div>
      </div>
      <div className="crm-form-grid crm-followup__title">
        <div className="crm-span-6">
          <FormField label="Remind me" className="crm-form-field--flush">
            <Form.Select value={values.reminderMinutesBefore} onChange={set('reminderMinutesBefore')}>
              <option value="">Company default</option>
              {REMINDER_OPTIONS.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </Form.Select>
          </FormField>
        </div>
        {owners ? (
          <div className="crm-span-6">
            <FormField label="Assigned to" className="crm-form-field--flush">
              <Form.Select value={values.ownerId} onChange={set('ownerId')}>
                <option value="">{editing ? 'Keep current assignee' : 'Lead owner / me'}</option>
                {owners.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </Form.Select>
            </FormField>
          </div>
        ) : null}
      </div>
      <div className="crm-followup__title">
        <FormField label="Description" optional error={errors.description}>
          <Form.Control as="textarea" rows={3} value={values.description} onChange={set('description')} maxLength={1000} />
        </FormField>
      </div>
    </>
  );
}
