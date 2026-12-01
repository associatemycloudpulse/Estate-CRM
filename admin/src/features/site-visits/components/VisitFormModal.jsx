import { useState } from 'react';
import Form from 'react-bootstrap/Form';
import { FormField, Modal } from '@/components/ui';
import { DateTimePicker } from '@/components/forms/DateTimePicker';
import { toLocalInput, fromLocalInput, defaultDueInput, nowInput, isBefore } from '@/features/follow-ups/followUpFormat';
import { LeadPicker } from '@/components/forms/LeadPicker';
import { useProjectOptions } from '@/features/projects/hooks/useProjects';
import { useProperties } from '@/features/properties/hooks/useProperties';
import { VISIT_PURPOSES } from '@/features/site-visits/visitFormat';
import { fieldErrorsFromApi } from '@/lib/api/query';
import { TEN_DIGIT_PHONE_MESSAGE, isTenDigitPhone } from '@/lib/utils/phone';

/**
 * Schedule a visit (`mode="create"`), move one (`mode="reschedule"`) or change its details (`mode="edit"`).
 * An overlapping slot for the same agent is refused by the server; when that happens we explain it and
 * offer "schedule anyway", which resends the request with `force: true`.
 */
export function VisitFormModal({ mode = 'create', visit, lead, owners, onClose, onSubmit }) {
  const [picked, setPicked] = useState(lead ?? null);
  const [values, setValues] = useState({
    projectId: visit?.projectId ?? '',
    propertyId: visit?.propertyId ?? '',
    agentId: mode === 'edit' ? (visit?.agentId ?? '') : '',
    scheduledAt: visit ? toLocalInput(visit.scheduledAt) : defaultDueInput(),
    durationMinutes: String(visit?.durationMinutes ?? 60),
    meetingPoint: visit?.meetingPoint ?? '',
    purpose: visit?.purpose ?? 'first_visit',
    notes: visit?.notes ?? '',
    contactName: mode === 'edit' && visit?.contactName !== visit?.leadName ? (visit?.contactName ?? '') : '',
    contactPhone: '',
    reason: '',
  });
  const [errors, setErrors] = useState({});
  const [conflict, setConflict] = useState(null);
  const [force, setForce] = useState(false);
  const set = (key) => (e) => setValues((v) => ({ ...v, [key]: e.target.value }));

  const picksPlace = mode === 'create' || mode === 'edit';
  const projects = useProjectOptions(picksPlace);
  const units = useProperties({ projectId: values.projectId, limit: 50, sort: 'unitNumber' }, { enabled: picksPlace && Boolean(values.projectId) });

  async function handleSubmit() {
    const found = {};
    if (mode === 'create' && !picked) found.leadId = 'Choose a lead';
    if (picksPlace && !values.projectId && !values.propertyId) found.projectId = 'Choose a project';
    if (mode !== 'edit' && !fromLocalInput(values.scheduledAt)) found.scheduledAt = 'Choose a date and time';
    if (mode === 'reschedule' && values.reason.trim().length < 2) found.reason = 'Give a reason for rescheduling';
    const minutes = Number(values.durationMinutes);
    if (mode === 'create' && (!Number.isInteger(minutes) || minutes < 15 || minutes > 720)) found.durationMinutes = 'Between 15 and 720 minutes';
    if (values.contactPhone.trim() && !isTenDigitPhone(values.contactPhone)) found.contactPhone = TEN_DIGIT_PHONE_MESSAGE;
    setErrors(found);
    if (Object.keys(found).length) return;

    let body;
    if (mode === 'create') {
      body = {
        leadId: picked.id,
        projectId: values.projectId || undefined,
        propertyId: values.propertyId || undefined,
        agentId: values.agentId || undefined,
        scheduledAt: fromLocalInput(values.scheduledAt),
        durationMinutes: minutes,
        meetingPoint: values.meetingPoint.trim() || undefined,
        purpose: values.purpose,
        notes: values.notes.trim() || undefined,
        contactName: values.contactName.trim() || undefined,
        contactPhone: values.contactPhone.trim() || undefined,
        force,
      };
    } else if (mode === 'edit') {
      body = {
        projectId: values.projectId || undefined,
        propertyId: values.propertyId || '',
        agentId: values.agentId && values.agentId !== visit.agentId ? values.agentId : undefined,
        meetingPoint: values.meetingPoint.trim(),
        purpose: values.purpose,
        notes: values.notes.trim(),
        contactName: values.contactName.trim(),
        ...(values.contactPhone.trim() ? { contactPhone: values.contactPhone.trim() } : {}),
        force,
      };
    } else {
      body = { scheduledAt: fromLocalInput(values.scheduledAt), reason: values.reason.trim(), force };
    }
    try {
      await onSubmit(body);
    } catch (error) {
      if (error.code === 'SLOT_CONFLICT') {
        setConflict(error.message);
        return;
      }
      setConflict(null);
      setErrors(fieldErrorsFromApi(error));
    }
  }

  const title = { create: 'Schedule a site visit', reschedule: `Reschedule ${visit?.visitCode}`, edit: `Edit ${visit?.visitCode}` }[mode];
  const submitText = { create: 'Schedule visit', reschedule: 'Reschedule', edit: 'Save changes' }[mode];

  return (
    <Modal open title={title} onClose={onClose} onSubmit={handleSubmit} submitText={submitText}>
      {errors._form ? (
        <div className="alert alert-danger" role="alert">
          {errors._form}
        </div>
      ) : null}
      {conflict ? (
        <div className="alert alert-warning" role="alert">
          {conflict}
          <Form.Check className="crm-mt-2" type="checkbox" id="force-visit" label="Schedule anyway" checked={force} onChange={(e) => setForce(e.target.checked)} />
        </div>
      ) : null}
      <div className="crm-stack">
        {mode === 'create' ? (
          <FormField label="Lead" required group error={!picked ? errors.leadId : undefined} className="crm-form-field--flush">
            {() =>
              lead ? (
                <div className="crm-item">
                  <strong>{lead.name}</strong> <span className="crm-muted">{lead.leadCode}</span>
                </div>
              ) : (
                <LeadPicker value={picked} onChange={setPicked} />
              )
            }
          </FormField>
        ) : null}
        {picksPlace ? (
          <div className="crm-grid">
            <div className="crm-col-sm-6">
              <FormField label="Project" required error={errors.projectId} className="crm-form-field--flush">
                <Form.Select value={values.projectId} onChange={(e) => setValues((v) => ({ ...v, projectId: e.target.value, propertyId: '' }))}>
                  <option value="">Select a project…</option>
                  {(projects.data?.data ?? []).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </Form.Select>
              </FormField>
            </div>
            <div className="crm-col-sm-6">
              <FormField label="Unit" optional className="crm-form-field--flush">
                <Form.Select value={values.propertyId} onChange={set('propertyId')} disabled={!values.projectId}>
                  <option value="">Any unit</option>
                  {(units.data?.data ?? [])
                    .filter((u) => u.status === 'available' || u.id === visit?.propertyId)
                    .map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.unitNumber ?? u.title}
                      </option>
                    ))}
                </Form.Select>
              </FormField>
            </div>
          </div>
        ) : null}
        {mode !== 'edit' ? (
          <div className="crm-grid">
            <div className="crm-col-sm-7">
              <FormField label="Date and time" required error={errors.scheduledAt} className="crm-form-field--flush">
                <DateTimePicker
                  value={values.scheduledAt}
                  min={nowInput()}
                  onChange={(scheduledAt) => {
                    if (scheduledAt && isBefore(scheduledAt, nowInput())) return;
                    setValues((v) => ({ ...v, scheduledAt }));
                    setConflict(null);
                    setForce(false);
                  }}
                />
              </FormField>
            </div>
            {mode === 'create' ? (
              <div className="crm-col-sm-5">
                <FormField label="Duration (min)" error={errors.durationMinutes} className="crm-form-field--flush">
                  <Form.Control value={values.durationMinutes} onChange={set('durationMinutes')} inputMode="numeric" />
                </FormField>
              </div>
            ) : null}
          </div>
        ) : null}
        {mode === 'reschedule' ? (
          <FormField label="Reason" required error={errors.reason} className="crm-form-field--flush">
            <Form.Control value={values.reason} onChange={set('reason')} maxLength={300} />
          </FormField>
        ) : (
          <>
            <div className="crm-grid">
              <div className="crm-col-sm-6">
                <FormField label="Purpose of visit" className="crm-form-field--flush">
                  <Form.Select value={values.purpose} onChange={set('purpose')}>
                    {VISIT_PURPOSES.map(([v, l]) => (
                      <option key={v} value={v}>
                        {l}
                      </option>
                    ))}
                  </Form.Select>
                </FormField>
              </div>
              <div className="crm-col-sm-6">
                <FormField label="Meeting point" optional className="crm-form-field--flush">
                  <Form.Control value={values.meetingPoint} onChange={set('meetingPoint')} maxLength={200} />
                </FormField>
              </div>
            </div>
            <div className="crm-grid">
              <div className="crm-col-sm-6">
                <FormField label="Who will visit" optional help="Leave blank if it is the lead" className="crm-form-field--flush">
                  <Form.Control value={values.contactName} onChange={set('contactName')} maxLength={120} />
                </FormField>
              </div>
              <div className="crm-col-sm-6">
                <FormField label="Contact phone" optional error={errors.contactPhone} className="crm-form-field--flush">
                  <Form.Control value={values.contactPhone} onChange={set('contactPhone')} inputMode="tel" maxLength={20} placeholder={mode === 'edit' ? 'Unchanged' : undefined} />
                </FormField>
              </div>
            </div>
            <FormField label="Notes" optional className="crm-form-field--flush">
              <Form.Control as="textarea" rows={2} value={values.notes} onChange={set('notes')} maxLength={1000} />
            </FormField>
            {owners ? (
              <FormField label="Agent" optional className="crm-form-field--flush">
                <Form.Select value={values.agentId} onChange={set('agentId')}>
                  <option value="">{mode === 'edit' ? 'Keep current agent' : 'Lead owner / me'}</option>
                  {owners.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </Form.Select>
              </FormField>
            ) : null}
          </>
        )}
      </div>
    </Modal>
  );
}
