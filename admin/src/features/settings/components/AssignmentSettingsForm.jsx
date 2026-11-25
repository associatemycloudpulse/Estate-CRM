import { useState } from 'react';
import Card from 'react-bootstrap/Card';
import Form from 'react-bootstrap/Form';
import { Button, FormField } from '@/components/ui';
import { fieldErrorsFromApi } from '@/lib/api/query';

// A blank box must not count as 0: Number('') is 0, which would silently save an empty field as zero.
const filled = (value) => String(value ?? '').trim() !== '';
const intIn = (value, min, max) => {
  const n = Number(value);
  return filled(value) && Number.isInteger(n) && n >= min && n <= max;
};

/** Lead assignment, follow-up defaults and booking hold settings. */
export function AssignmentSettingsForm({ settings, canManage, onSave }) {
  const { assignment, followUp, booking } = settings;
  const toValues = () => ({
    mode: assignment.mode,
    responseTargetMinutes: String(assignment.responseTargetMinutes),
    acceptanceRequired: assignment.acceptanceRequired,
    matchTeam: assignment.rules?.matchTeam === true,
    matchTerritory: assignment.rules?.matchTerritory === true,
    matchProject: assignment.rules?.matchProject === true,
    reminderMinutes: String(followUp.defaultReminderMinutesBefore),
    escalationCount: String(followUp.escalationAfterOverdueCount),
    holdHours: String(booking.reservationHoldHours),
    discountPercent: String(booking.discountApprovalThresholdPercent),
  });
  const [values, setValues] = useState(toValues);
  const [errors, setErrors] = useState({});
  const dirty = JSON.stringify(values) !== JSON.stringify(toValues());
  function handleCancel() {
    setValues(toValues());
    setErrors({});
  }
  const [saving, setSaving] = useState(false);
  const set = (key) => (event) =>
    setValues((v) => ({ ...v, [key]: event.target.type === 'checkbox' ? event.target.checked : event.target.value }));

  async function handleSubmit(event) {
    event.preventDefault();
    const found = {};
    if (!intIn(values.responseTargetMinutes, 5, 10080)) found['assignment.responseTargetMinutes'] = 'Between 5 and 10080 minutes';
    if (!intIn(values.reminderMinutes, 0, 10080)) found['followUp.defaultReminderMinutesBefore'] = 'Between 0 and 10080 minutes';
    if (!intIn(values.escalationCount, 0, 100)) found['followUp.escalationAfterOverdueCount'] = 'Between 0 and 100';
    if (!intIn(values.holdHours, 1, 720)) found['booking.reservationHoldHours'] = 'Between 1 and 720 hours';
    const pct = Number(values.discountPercent);
    if (!(filled(values.discountPercent) && pct >= 0 && pct <= 100)) found['booking.discountApprovalThresholdPercent'] = 'Between 0 and 100';
    setErrors(found);
    if (Object.keys(found).length) return;

    setSaving(true);
    try {
      await onSave({
        assignment: {
          mode: values.mode,
          responseTargetMinutes: Number(values.responseTargetMinutes),
          acceptanceRequired: values.acceptanceRequired,
          rules: { matchTeam: values.matchTeam, matchTerritory: values.matchTerritory, matchProject: values.matchProject },
        },
        followUp: {
          defaultReminderMinutesBefore: Number(values.reminderMinutes),
          escalationAfterOverdueCount: Number(values.escalationCount),
        },
        booking: { reservationHoldHours: Number(values.holdHours), discountApprovalThresholdPercent: pct },
      });
    } catch (error) {
      setErrors(fieldErrorsFromApi(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card body>
      <Form onSubmit={handleSubmit} noValidate>
        {errors._form ? (
          <div className="alert alert-danger" role="alert">
            {errors._form}
          </div>
        ) : null}
        <fieldset disabled={!canManage || saving} className="crm-grid">
          <legend className="crm-legend">Lead assignment</legend>
          <div className="crm-col-md-4">
            <FormField
              label="Assignment mode"
              help={values.mode === 'automatic' ? 'New leads are assigned by the automatic rules.' : 'New leads wait in the unassigned queue until a manager assigns them.'}
              className="crm-flush"
            >
              <Form.Select value={values.mode} onChange={set('mode')}>
                <option value="manual">Manual</option>
                <option value="automatic">Automatic</option>
              </Form.Select>
            </FormField>
          </div>
          <div className="crm-col-md-4">
            <FormField label="First response target (minutes)" error={errors['assignment.responseTargetMinutes']} className="crm-form-field--flush">
              <Form.Control inputMode="numeric" value={values.responseTargetMinutes} onChange={set('responseTargetMinutes')} />
            </FormField>
          </div>
          <div className="crm-col-md-4 crm-cluster crm-cluster--nowrap">
            <Form.Check
              type="switch"
              id="acceptance-required"
              label="Agent must accept assigned leads"
              checked={values.acceptanceRequired}
              onChange={set('acceptanceRequired')}
            />
          </div>
          <div className="crm-col-12" role="group" aria-label="Automatic assignment rules">
            <div className="crm-small crm-muted crm-mb-2">
              Automatic mode always skips inactive, unavailable and full agents and rotates fairly. These extra rules narrow the choice further.
            </div>
            <Form.Check type="switch" id="rule-team" label="A lead that already has a team goes only to that team" checked={values.matchTeam} onChange={set('matchTeam')} />
            <Form.Check type="switch" id="rule-territory" label="Match the lead's city or locality to the agent's territory" checked={values.matchTerritory} onChange={set('matchTerritory')} />
            <Form.Check type="switch" id="rule-project" label="Prefer agents assigned to the project the lead asked about" checked={values.matchProject} onChange={set('matchProject')} />
          </div>

          <legend className="crm-legend crm-mt-4">Follow-ups</legend>
          <div className="crm-col-md-6">
            <FormField label="Default reminder (minutes before)" error={errors['followUp.defaultReminderMinutesBefore']} className="crm-form-field--flush">
              <Form.Control inputMode="numeric" value={values.reminderMinutes} onChange={set('reminderMinutes')} />
            </FormField>
          </div>
          <div className="crm-col-md-6">
            <FormField
              label="Escalate after overdue follow-ups"
              error={errors['followUp.escalationAfterOverdueCount']}
              help="0 turns escalation off."
              className="crm-flush"
            >
              <Form.Control inputMode="numeric" value={values.escalationCount} onChange={set('escalationCount')} />
            </FormField>
          </div>

          <legend className="crm-legend crm-mt-4">Bookings</legend>
          <div className="crm-col-md-6">
            <FormField label="Reservation hold (hours)" error={errors['booking.reservationHoldHours']} className="crm-form-field--flush">
              <Form.Control inputMode="numeric" value={values.holdHours} onChange={set('holdHours')} />
            </FormField>
          </div>
          <div className="crm-col-md-6">
            <FormField
              label="Discount needing approval (%)"
              error={errors['booking.discountApprovalThresholdPercent']}
              className="crm-flush"
            >
              <Form.Control inputMode="decimal" value={values.discountPercent} onChange={set('discountPercent')} />
            </FormField>
          </div>
        </fieldset>
        {canManage ? (
          <div className="crm-mt-4 crm-form-actions">
            <Button onClick={handleCancel} disabled={saving || !dirty}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={saving}>
              Save changes
            </Button>
          </div>
        ) : null}
      </Form>
    </Card>
  );
}
