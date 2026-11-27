import { useId, useState } from 'react';
import Form from 'react-bootstrap/Form';
import { Building, CalendarCheck, CardText, GeoAlt } from 'react-bootstrap-icons';
import { DatePicker } from '@/components/forms/DatePicker';
import { FormField, Modal } from '@/components/ui';
import { fieldErrorsFromApi } from '@/lib/api/query';
import './ProjectFormModal.css';

export const PROJECT_STATUSES = [
  ['upcoming', 'Upcoming'],
  ['under_construction', 'Under construction'],
  ['ready_to_move', 'Ready to move'],
  ['completed', 'Completed'],
];
export const PROJECT_TYPES = [
  ['residential', 'Residential'],
  ['commercial', 'Commercial'],
  ['mixed_use', 'Mixed use'],
  ['plotted', 'Plotted / land'],
];
export const projectTypeLabel = (v) => PROJECT_TYPES.find(([k]) => k === v)?.[1] ?? v;
export const projectStatusLabel = (v) => PROJECT_STATUSES.find(([k]) => k === v)?.[1] ?? v;

/** A titled group of related fields. */
function FormSection({ title, icon, children }) {
  const id = useId();
  return (
    <section className="crm-pform__section" aria-labelledby={id}>
      <h3 className="crm-pform__title" id={id}>
        {icon}
        {title}
      </h3>
      <div className="crm-grid">{children}</div>
    </section>
  );
}

const dateInput = (iso) => (iso ? String(iso).slice(0, 10) : '');

/** Create or edit a project. Mount only while open so the form resets each time. */
export function ProjectFormModal({ mode = 'create', project, managers = [], onClose, onSubmit }) {
  const [values, setValues] = useState({
    name: project?.name ?? '',
    developerName: project?.developerName ?? '',
    city: project?.address.city ?? '',
    locality: project?.address.locality ?? '',
    line1: project?.address.line1 ?? '',
    state: project?.address.state ?? '',
    pincode: project?.address.pincode ?? '',
    lifecycleStatus: project?.lifecycleStatus ?? 'upcoming',
    projectType: project?.projectType ?? 'residential',
    managerId: project?.managerId ?? '',
    expectedCompletionDate: dateInput(project?.expectedCompletionDate),
    reraNumber: project?.rera.number ?? '',
    amenities: (project?.amenities ?? []).join(', '),
    description: project?.description ?? '',
    isPublished: project?.isPublished ?? false,
  });
  const [errors, setErrors] = useState({});
  const set = (key) => (e) => setValues((v) => ({ ...v, [key]: e.target.value }));

  async function handleSubmit() {
    const found = {};
    if (values.name.trim().length < 2) found.name = 'Enter at least 2 characters';
    if (values.city.trim().length < 2) found['address.city'] = 'Enter the city';
    setErrors(found);
    if (Object.keys(found).length) return;

    const text = (v) => v.trim() || (mode === 'edit' ? null : undefined);
    const body = {
      name: values.name.trim(),
      developerName: text(values.developerName),
      description: text(values.description),
      lifecycleStatus: values.lifecycleStatus,
      projectType: values.projectType,
      managerId: values.managerId || (mode === 'edit' ? null : undefined),
      expectedCompletionDate: values.expectedCompletionDate || (mode === 'edit' ? null : undefined),
      rera: { number: text(values.reraNumber) },
      address: { city: values.city.trim(), locality: text(values.locality), line1: text(values.line1), state: text(values.state), pincode: text(values.pincode) },
      amenities: values.amenities.split(',').map((a) => a.trim()).filter(Boolean),
      isPublished: values.isPublished,
    };
    try {
      await onSubmit(body);
    } catch (error) {
      setErrors(fieldErrorsFromApi(error));
    }
  }

  return (
    <Modal
      open
      title={mode === 'create' ? 'Add project' : 'Edit project'}
      onClose={onClose}
      onSubmit={handleSubmit}
      submitText={mode === 'create' ? 'Create project' : 'Save changes'}
      size="lg"
    >
      {errors._form ? (
        <div className="alert alert-danger" role="alert">
          {errors._form}
        </div>
      ) : null}
      <FormSection title="Basic details" icon={<Building aria-hidden="true" />}>
        <div className="crm-col-12">
          <FormField label="Project name" required error={errors.name} className="crm-form-field--flush">
            <Form.Control value={values.name} onChange={set('name')} autoComplete="off" />
          </FormField>
        </div>
        <div className="crm-col-sm-6">
          <FormField label="Developer" optional className="crm-form-field--flush">
            <Form.Control value={values.developerName} onChange={set('developerName')} />
          </FormField>
        </div>
        <div className="crm-col-sm-6">
          <FormField label="Project manager" optional error={errors.managerId} className="crm-form-field--flush">
            <Form.Select value={values.managerId} onChange={set('managerId')}>
              <option value="">No manager</option>
              {managers.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </Form.Select>
          </FormField>
        </div>
        <div className="crm-col-sm-6">
          <FormField label="Project type" className="crm-form-field--flush">
            <Form.Select value={values.projectType} onChange={set('projectType')}>
              {PROJECT_TYPES.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </Form.Select>
          </FormField>
        </div>
        <div className="crm-col-sm-6">
          <FormField label="Status" className="crm-form-field--flush">
            <Form.Select value={values.lifecycleStatus} onChange={set('lifecycleStatus')}>
              {PROJECT_STATUSES.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </Form.Select>
          </FormField>
        </div>
      </FormSection>
      <FormSection title="Location" icon={<GeoAlt aria-hidden="true" />}>
        <div className="crm-col-12">
          <FormField label="Address" optional className="crm-form-field--flush">
            <Form.Control value={values.line1} onChange={set('line1')} />
          </FormField>
        </div>
        <div className="crm-col-sm-6">
          <FormField label="Locality" optional className="crm-form-field--flush">
            <Form.Control value={values.locality} onChange={set('locality')} />
          </FormField>
        </div>
        <div className="crm-col-sm-6">
          <FormField label="City" required error={errors['address.city']} className="crm-form-field--flush">
            <Form.Control value={values.city} onChange={set('city')} />
          </FormField>
        </div>
        <div className="crm-col-sm-6">
          <FormField label="State" optional className="crm-form-field--flush">
            <Form.Control value={values.state} onChange={set('state')} />
          </FormField>
        </div>
        <div className="crm-col-sm-6">
          <FormField label="Pincode" optional className="crm-form-field--flush">
            <Form.Control value={values.pincode} onChange={set('pincode')} inputMode="numeric" />
          </FormField>
        </div>
      </FormSection>
      <FormSection title="Registration and timeline" icon={<CalendarCheck aria-hidden="true" />}>
        <div className="crm-col-sm-6">
          <FormField label="RERA number" optional className="crm-form-field--flush">
            <Form.Control value={values.reraNumber} onChange={set('reraNumber')} />
          </FormField>
        </div>
        <div className="crm-col-sm-6">
          <FormField label="Expected completion" optional className="crm-form-field--flush">
            <DatePicker value={values.expectedCompletionDate} onChange={(date) => set('expectedCompletionDate')({ target: { value: date } })} />
          </FormField>
        </div>
      </FormSection>
      <FormSection title="More details" icon={<CardText aria-hidden="true" />}>
        <div className="crm-col-12">
          <FormField label="Amenities" optional help="Separate with commas." className="crm-form-field--flush">
            <Form.Control value={values.amenities} onChange={set('amenities')} />
          </FormField>
        </div>
        <div className="crm-col-12">
          <FormField label="Description" optional className="crm-form-field--flush">
            <Form.Control as="textarea" rows={3} value={values.description} onChange={set('description')} />
          </FormField>
        </div>
        <div className="crm-col-12">
          <Form.Check
            className="crm-pform__publish"
            type="checkbox"
            id="project-published"
            label="Show on the public website"
            checked={values.isPublished}
            onChange={(e) => setValues((v) => ({ ...v, isPublished: e.target.checked }))}
          />
        </div>
      </FormSection>
    </Modal>
  );
}
