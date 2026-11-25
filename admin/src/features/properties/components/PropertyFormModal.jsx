import { useState } from 'react';
import Form from 'react-bootstrap/Form';
import { FormField, Modal } from '@/components/ui';
import { offered } from '@/features/settings/crmOptions';
import { fieldErrorsFromApi } from '@/lib/api/query';
import { fromMinor, isPositiveAmount, toMinor } from '@/lib/utils/money';

export const PROPERTY_TYPES = [
  ['apartment', 'Apartment'],
  ['villa', 'Villa'],
  ['plot', 'Plot'],
  ['commercial', 'Commercial'],
  ['office', 'Office'],
  ['shop', 'Shop'],
  ['other', 'Other'],
];
/** "Other" with a name written in shows that name: "Other · Penthouse". */
export const typeLabel = (v, other) => {
  const label = PROPERTY_TYPES.find(([k]) => k === v)?.[1] ?? v;
  return v === 'other' && other ? `${label} · ${other}` : label;
};

export const FACINGS = ['north', 'south', 'east', 'west', 'north_east', 'north_west', 'south_east', 'south_west'];
const num = (v) => (v === '' ? undefined : Number(v));
const intOk = (v) => v === '' || (Number.isInteger(Number(v)) && Number(v) >= 0);

/**
 * Create or edit a unit / listing. In create mode the price is entered here; in edit mode it is changed through
 * "Change price" so every change lands in the price history. `projects` fills the project picker; pass
 * `fixedProjectId` to lock it (adding a unit from a project page).
 * In create mode the Project field can also be typed into: a name that is not in the list becomes a NEW project (asked for its
 * city), created through `onCreateProject({ name, address: { city } })` before the property is saved. That needs `canCreateProject`.
 */
export function PropertyFormModal({ mode = 'create', property, projects = [], fixedProjectId, currency = 'INR', canCreateProject = false, onCreateProject, onClose, onSubmit }) {
  const [values, setValues] = useState({
    projectId: property?.projectId ?? fixedProjectId ?? '',
    unitNumber: property?.unitNumber ?? '',
    title: property?.title ?? '',
    type: property?.type ?? 'apartment',
    typeOther: property?.typeOther ?? '',
    listingPurpose: property?.listingPurpose ?? 'sale',
    configuration: property?.configuration ?? '',
    bedrooms: property?.bedrooms != null ? String(property.bedrooms) : '',
    bathrooms: property?.bathrooms != null ? String(property.bathrooms) : '',
    floor: property?.floor != null ? String(property.floor) : '',
    totalFloors: property?.totalFloors != null ? String(property.totalFloors) : '',
    facing: property?.facing ?? '',
    carpet: property?.area.carpetSqFt != null ? String(property.area.carpetSqFt) : '',
    builtUp: property?.area.builtUpSqFt != null ? String(property.area.builtUpSqFt) : '',
    description: property?.description ?? '',
    price: property ? fromMinor(property.priceMinor) : '',
    amenities: (property?.amenities ?? []).join(', '),
    isPublished: property?.isPublished ?? false,
  });
  const [errors, setErrors] = useState({});
  const [projectText, setProjectText] = useState(() => projects.find((p) => p.id === (property?.projectId ?? fixedProjectId))?.name ?? '');
  const [newCity, setNewCity] = useState('');
  const typing = mode === 'create' && !fixedProjectId; // the project can be typed (and created) only when adding a property
  const typedName = projectText.trim();
  const isNewProject = typing && typedName.length > 0 && !values.projectId;
  const set = (key) => (e) => setValues((v) => ({ ...v, [key]: e.target.value }));
  const locked = mode === 'edit' && Boolean(property?.activeBookingId);

  /** Typing a name picks the project with exactly that name (ignoring case); anything else is a new project. */
  function changeProjectText(event) {
    const text = event.target.value;
    const match = projects.find((p) => p.name.toLowerCase() === text.trim().toLowerCase());
    setProjectText(text);
    setValues((v) => ({ ...v, projectId: match?.id ?? '' }));
  }

  async function handleSubmit() {
    const found = {};
    if (values.title.trim().length < 2) found.title = 'Enter at least 2 characters';
    if ((values.projectId || isNewProject) && !values.unitNumber.trim()) found.unitNumber = 'Units inside a project need a unit number';
    if (isNewProject && !canCreateProject) found.projectId = 'Choose a project from the list. You do not have permission to create a new one.';
    if (isNewProject && canCreateProject) {
      if (typedName.length < 2) found.projectId = 'A project name needs at least 2 characters';
      if (newCity.trim().length < 2) found.newProjectCity = 'Enter the city of the new project';
    }
    if (mode === 'create' && !isPositiveAmount(values.price)) found.priceMinor = 'Enter a price greater than zero';
    for (const key of ['bedrooms', 'bathrooms', 'floor', 'totalFloors']) if (!intOk(values[key])) found[key] = 'Whole number';
    if (values.floor !== '' && values.totalFloors !== '' && Number(values.floor) > Number(values.totalFloors)) found.floor = 'Floor cannot be above the total floors';
    if (values.carpet !== '' && !(Number(values.carpet) > 0)) found['area.carpetSqFt'] = 'Enter a positive number';
    if (values.builtUp !== '' && !(Number(values.builtUp) > 0)) found['area.builtUpSqFt'] = 'Enter a positive number';
    setErrors(found);
    if (Object.keys(found).length) return;

    const body = {
      title: values.title.trim(),
      type: values.type,
      typeOther: values.type === 'other' ? values.typeOther.trim() || (mode === 'edit' ? null : undefined) : mode === 'edit' ? null : undefined,
      listingPurpose: values.listingPurpose,
      bedrooms: num(values.bedrooms),
      bathrooms: num(values.bathrooms),
      floor: num(values.floor),
      totalFloors: num(values.totalFloors),
      facing: values.facing || undefined,
      area: values.carpet || values.builtUp ? { ...(values.carpet ? { carpetSqFt: Number(values.carpet) } : {}), ...(values.builtUp ? { builtUpSqFt: Number(values.builtUp) } : {}) } : undefined,
      description: values.description.trim() || (mode === 'edit' ? null : undefined),
      amenities: values.amenities.split(',').map((a) => a.trim()).filter(Boolean),
      isPublished: values.isPublished,
    };
    if (mode === 'create') {
      Object.assign(body, {
        projectId: values.projectId || undefined,
        unitNumber: values.unitNumber.trim() || undefined,
        configuration: values.configuration.trim() || undefined,
        priceMinor: toMinor(values.price),
      });
    } else {
      body.configuration = values.configuration.trim() || null;
      if (!locked) {
        body.projectId = values.projectId || null;
        if (values.unitNumber.trim()) body.unitNumber = values.unitNumber.trim();
      }
    }
    try {
      if (isNewProject) {
        let created;
        try {
          created = await onCreateProject({ name: typedName, address: { city: newCity.trim() } });
        } catch (error) {
          // Problems with the new project show beside the project fields (a duplicate name, a bad city).
          const mapped = fieldErrorsFromApi(error);
          setErrors({ ...mapped, projectId: mapped.name ?? mapped.projectId, newProjectCity: mapped['address.city'] ?? mapped.newProjectCity, _form: mapped._form });
          return;
        }
        body.projectId = created.id;
      }
      await onSubmit(body);
    } catch (error) {
      setErrors(fieldErrorsFromApi(error));
    }
  }

  return (
    <Modal
      open
      size="lg"
      title={mode === 'create' ? 'Add property' : 'Edit property'}
      onClose={onClose}
      onSubmit={handleSubmit}
      submitText={mode === 'create' ? 'Create property' : 'Save changes'}
    >
      {errors._form ? (
        <div className="alert alert-danger" role="alert">
          {errors._form}
        </div>
      ) : null}
      {locked ? (
        <div className="alert alert-info" role="status">
          This unit has a live booking, so its project and unit number are locked.
        </div>
      ) : null}
      <div className="crm-stack">
        <div className="crm-grid">
          <div className="crm-col-sm-8">
            {typing ? (
              <FormField
                label="Project"
                optional
                help={
                  isNewProject
                    ? canCreateProject
                      ? `"${typedName}" is not in your projects yet. It will be created as a new project.`
                      : 'Not in your projects. Choose one from the list; creating a project needs the project:manage permission.'
                    : 'Pick a project or type a new name. Leave empty for a standalone listing.'
                }
                error={errors.projectId}
                className="crm-form-field--flush"
              >
                {(aria) => (
                  <>
                    <Form.Control {...aria} value={projectText} onChange={changeProjectText} list="property-project-options" placeholder="Type or choose a project" maxLength={120} autoComplete="off" />
                    <datalist id="property-project-options">
                      {projects.map((p) => (
                        <option key={p.id} value={p.name} />
                      ))}
                    </datalist>
                  </>
                )}
              </FormField>
            ) : (
              <FormField label="Project" optional help="Leave empty for a standalone listing." error={errors.projectId} className="crm-form-field--flush">
                <Form.Select value={values.projectId} onChange={set('projectId')} disabled={Boolean(fixedProjectId) || locked}>
                  <option value="">No project (standalone)</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </Form.Select>
              </FormField>
            )}
          </div>
          <div className="crm-col-sm-4">
            <FormField label="Unit number" required={Boolean(values.projectId) || isNewProject} error={errors.unitNumber} className="crm-form-field--flush">
              <Form.Control value={values.unitNumber} onChange={set('unitNumber')} disabled={locked} />
            </FormField>
          </div>
          {isNewProject && canCreateProject ? (
            <div className="crm-col-sm-8">
              <FormField label="City of the new project" required error={errors.newProjectCity} help="Needed to create the project. You can add its address and details later on the Projects page." className="crm-form-field--flush">
                <Form.Control value={newCity} onChange={(e) => setNewCity(e.target.value)} maxLength={80} autoComplete="off" />
              </FormField>
            </div>
          ) : null}
        </div>

        <FormField label="Title" required error={errors.title} className="crm-form-field--flush">
          <Form.Control value={values.title} onChange={set('title')} />
        </FormField>

        <div className="crm-grid">
          <div className="crm-col-sm-4">
            <FormField label="Type" className="crm-form-field--flush">
              <Form.Select value={values.type} onChange={set('type')}>
                {offered(PROPERTY_TYPES, 'property', values.type).map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </Form.Select>
            </FormField>
          </div>
          <div className="crm-col-sm-4">
            <FormField label="For" className="crm-form-field--flush">
              <Form.Select value={values.listingPurpose} onChange={set('listingPurpose')}>
                <option value="sale">Sale</option>
                <option value="rent">Rent</option>
              </Form.Select>
            </FormField>
          </div>
          <div className="crm-col-sm-4">
            <FormField label="Configuration" optional className="crm-form-field--flush">
              <Form.Control value={values.configuration} onChange={set('configuration')} placeholder="3 BHK" />
            </FormField>
          </div>
        </div>

        {values.type === 'other' ? (
          <FormField label="Specify the type" optional error={errors.typeOther} help="Write what kind of property this is, for example Penthouse or Farmhouse." className="crm-form-field--flush">
            <Form.Control value={values.typeOther} onChange={set('typeOther')} maxLength={60} placeholder="e.g. Penthouse" autoComplete="off" />
          </FormField>
        ) : null}

        {mode === 'create' ? (
          <FormField label={`Price (${currency})`} required error={errors.priceMinor} help="Later changes are recorded in the price history." className="crm-form-field--flush">
            <Form.Control value={values.price} onChange={set('price')} inputMode="decimal" />
          </FormField>
        ) : null}

        <div className="crm-grid">
          {[
            ['bedrooms', 'Bedrooms'],
            ['bathrooms', 'Bathrooms'],
            ['floor', 'Floor'],
            ['totalFloors', 'Total floors'],
          ].map(([key, label]) => (
            <div className="crm-col-6 crm-col-md-3" key={key}>
              <FormField label={label} optional error={errors[key]} className="crm-form-field--flush">
                <Form.Control value={values[key]} onChange={set(key)} inputMode="numeric" />
              </FormField>
            </div>
          ))}
        </div>

        <div className="crm-grid">
          <div className="crm-col-sm-4">
            <FormField label="Carpet area (sq ft)" optional error={errors['area.carpetSqFt']} className="crm-form-field--flush">
              <Form.Control value={values.carpet} onChange={set('carpet')} inputMode="decimal" />
            </FormField>
          </div>
          <div className="crm-col-sm-4">
            <FormField label="Built-up area (sq ft)" optional error={errors['area.builtUpSqFt']} className="crm-form-field--flush">
              <Form.Control value={values.builtUp} onChange={set('builtUp')} inputMode="decimal" />
            </FormField>
          </div>
          <div className="crm-col-sm-4">
            <FormField label="Facing" optional className="crm-form-field--flush">
              <Form.Select value={values.facing} onChange={set('facing')}>
                <option value="">Not specified</option>
                {FACINGS.map((f) => (
                  <option key={f} value={f}>
                    {f.replace('_', '-')}
                  </option>
                ))}
              </Form.Select>
            </FormField>
          </div>
        </div>

        <FormField label="Description" optional className="crm-form-field--flush">
          <Form.Control as="textarea" rows={3} maxLength={20000} value={values.description} onChange={set('description')} />
        </FormField>

        <FormField label="Amenities" optional help="Separate with commas." className="crm-form-field--flush">
          <Form.Control value={values.amenities} onChange={set('amenities')} />
        </FormField>

        <Form.Check
          type="checkbox"
          id="property-published"
          label="Show on the public website"
          checked={values.isPublished}
          onChange={(e) => setValues((v) => ({ ...v, isPublished: e.target.checked }))}
        />
      </div>
    </Modal>
  );
}
