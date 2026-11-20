import { useState } from 'react';
import Form from 'react-bootstrap/Form';
import { STATUS_PRESETS } from '@/components/ui/StatusBadge';
import { Button, FormField } from '@/components/ui';
import { CustomFieldInputs } from '@/features/leads/components/CustomFieldInputs';
import { offered } from '@/features/settings/crmOptions';
import {
  COUNTRY_CODES,
  PROPERTY_TYPES,
  PURPOSES,
  TIMELINES,
  fromMinor,
  joinPhone,
  splitPhone,
  toMinor,
} from '@/features/leads/leadFormat';
import { fieldErrorsFromApi } from '@/lib/api/query';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const phoneOk = (v) => v.replace(/\D/g, '').length >= 8 && /^[+\d][\d\s()-]*$/.test(v.trim());
const CONFIGURATIONS = ['Studio', '1 RK', '1 BHK', '2 BHK', '3 BHK', '4 BHK', '5+ BHK'];

const listFrom = (text) => text.split(',').map((t) => t.trim()).filter(Boolean);
const numberOrNull = (v) => (v === '' ? null : Number(String(v).replace(/,/g, '')));
const validNumber = (v) => v === '' || (Number.isFinite(numberOrNull(v)) && numberOrNull(v) >= 0);

/** Full phone as the API receives it: dial code + number. */
export const fullPhone = (values) => joinPhone(values.phoneCode, values.phone);

export function emptyLeadValues(lead) {
  const primary = splitPhone(lead?.phone);
  const alt = splitPhone(lead?.altPhone);
  const r = lead?.requirement;
  return {
    masked: Boolean(lead?.contactMasked), // phone/email arrive masked for restricted roles and must not be sent back
    name: lead?.name ?? '',
    phoneCode: primary.code,
    phone: primary.number,
    altPhoneCode: alt.code,
    altPhone: alt.number,
    email: lead?.email ?? '',
    city: lead?.location?.city ?? '',
    locality: lead?.location?.locality ?? '',
    purpose: r?.purpose ?? '',
    // One type only — older leads may still have several saved; the first is what the dropdown shows.
    propertyType: r?.propertyTypes?.[0] ?? '',
    preferredLocations: (lead?.location?.preferredLocations ?? []).join(', '),
    budgetMin: fromMinor(r?.budgetMinMinor),
    budgetMax: fromMinor(r?.budgetMaxMinor),
    configuration: r?.configuration ?? (r?.bedrooms != null ? `${r.bedrooms} BHK` : ''),
    areaMin: r?.minAreaSqFt != null ? String(r.minAreaSqFt) : '',
    areaMax: r?.maxAreaSqFt != null ? String(r.maxAreaSqFt) : '',
    timeline: r?.timeline ?? '',
    requirementNotes: r?.notes ?? '',
    sourceId: lead?.sourceId ?? '',
    sourceDetail: lead?.sourceDetail ?? '',
    campaignName: lead?.campaignName ?? '',
    stageKey: '',
    priority: lead?.priority ?? 'warm',
    ownerId: '',
    teamId: '',
    notes: '',
    tags: (lead?.tags ?? []).join(', '),
    custom: { ...(lead?.customFields ?? {}) },
  };
}

export function validateLeadValues(values) {
  const e = {};
  if (values.name.trim().length < 2) e.name = 'Enter at least 2 characters';
  if (!values.masked) {
    if (!values.phone.trim()) e.phone = 'Primary mobile number is required';
    else if (!phoneOk(fullPhone(values))) e.phone = 'Enter a valid mobile number';
    if (values.altPhone.trim() && !phoneOk(joinPhone(values.altPhoneCode, values.altPhone))) e.altPhone = 'Enter a valid mobile number';
    if (values.email.trim() && !EMAIL_RE.test(values.email.trim())) e.email = 'Enter a valid email address';
  }
  if (!values.sourceId) e.sourceId = 'Choose a source';
  const min = toMinor(values.budgetMin);
  const max = toMinor(values.budgetMax);
  if (values.budgetMin !== '' && min == null) e['requirement.budgetMinMinor'] = 'Enter a number';
  if (values.budgetMax !== '' && max == null) e['requirement.budgetMaxMinor'] = 'Enter a number';
  if (min != null && max != null && min > max) e['requirement.budgetMinMinor'] = 'Minimum cannot exceed maximum';
  if (!validNumber(values.areaMin)) e['requirement.minAreaSqFt'] = 'Enter a number';
  if (!validNumber(values.areaMax)) e['requirement.maxAreaSqFt'] = 'Enter a number';
  if (!e['requirement.minAreaSqFt'] && !e['requirement.maxAreaSqFt'] && values.areaMin !== '' && values.areaMax !== '' && numberOrNull(values.areaMin) > numberOrNull(values.areaMax)) {
    e['requirement.minAreaSqFt'] = 'Minimum cannot exceed maximum';
  }
  return e;
}

/** Form values -> API body. `mode` 'edit' sends nulls to clear fields; 'create' omits blanks. */
export function leadPayload(values, mode) {
  const blank = mode === 'edit' ? null : undefined;
  const text = (v) => v.trim() || blank;
  const bhk = /^(\d+)\+?\s*BHK$/i.exec(values.configuration);
  const preferred = listFrom(values.preferredLocations);
  const payload = {
    name: values.name.trim(),
    sourceId: values.sourceId,
    sourceDetail: text(values.sourceDetail),
    campaignName: text(values.campaignName),
    priority: values.priority,
    tags: listFrom(values.tags),
    // Blank values are sent when editing so a field can be cleared; on create they are simply left out.
    customFields: Object.keys(values.custom ?? {}).length ? values.custom : undefined,
    location: { city: text(values.city), locality: text(values.locality), preferredLocations: preferred },
    requirement: {
      purpose: values.purpose || blank,
      propertyTypes: values.propertyType ? [values.propertyType] : [],
      budgetMinMinor: toMinor(values.budgetMin) ?? blank,
      budgetMaxMinor: toMinor(values.budgetMax) ?? blank,
      configuration: values.configuration || blank,
      bedrooms: bhk ? Number(bhk[1]) : blank,
      minAreaSqFt: numberOrNull(values.areaMin) ?? blank,
      maxAreaSqFt: numberOrNull(values.areaMax) ?? blank,
      timeline: values.timeline || blank,
      notes: text(values.requirementNotes),
    },
  };
  if (!values.masked) {
    payload.phone = fullPhone(values);
    payload.altPhone = text(joinPhone(values.altPhoneCode, values.altPhone));
    payload.email = text(values.email);
  }
  if (mode === 'create') {
    if (values.ownerId) payload.ownerId = values.ownerId;
    if (values.teamId && !values.ownerId) payload.teamId = values.teamId;
    if (values.stageKey) payload.stageKey = values.stageKey;
    if (values.notes.trim()) payload.notes = values.notes.trim();
  }
  return payload;
}

function PhoneField({ label, codeLabel, code, number, onCode, onNumber, onBlur, error, required, optional, help }) {
  return (
    <FormField label={label} required={required} optional={optional} error={error} help={help} group className="crm-form-field--flush">
      {(aria) => (
        <div className="d-flex gap-2">
          <Form.Select value={code} onChange={onCode} aria-label={codeLabel} style={{ maxWidth: 150 }}>
            {COUNTRY_CODES.map(([value, text]) => (
              <option key={value} value={value}>
                {text}
              </option>
            ))}
          </Form.Select>
          <Form.Control
            {...aria}
            className={error ? 'is-invalid' : undefined}
            value={number}
            onChange={onNumber}
            onBlur={onBlur}
            inputMode="tel"
            autoComplete="off"
          />
        </div>
      )}
    </FormField>
  );
}

/**
 * Shared create / edit form in three sections: contact, property requirements, lead information.
 * `lookups` supplies sources, stages and teams; `owners` (optional) enables the agent picker.
 * `onSubmit(values)` returns a promise; a thrown ApiError is mapped to the fields.
 */
export function LeadForm({ mode, lead, lookups, owners, onSubmit, onCancel, submitText, onPhoneBlur, duplicateNotice }) {
  const [values, setValues] = useState(() => emptyLeadValues(lead));
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const set = (key) => (event) => setValues((v) => ({ ...v, [key]: event.target.value }));
  const openStages = (lookups.stages ?? []).filter((s) => s.category === 'open');
  const teams = lookups.teams ?? [];
  const create = mode === 'create';

  async function handleSubmit(event) {
    event.preventDefault();
    const found = validateLeadValues(values);
    setErrors(found);
    if (Object.keys(found).length) return;
    setSaving(true);
    try {
      await onSubmit(values);
    } catch (error) {
      setErrors(fieldErrorsFromApi(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Form autoComplete="off" onSubmit={handleSubmit} noValidate className="crm-stack crm-stack--lg">
      {errors._form ? (
        <div className="alert alert-danger" role="alert">
          {errors._form}
        </div>
      ) : null}

      <fieldset disabled={saving} className="crm-form-grid">
        <legend className="crm-legend">Contact details</legend>
        <div className="crm-span-6">
          <FormField label="Customer name" required error={errors.name} className="crm-form-field--flush">
            <Form.Control value={values.name} onChange={set('name')} autoComplete="off" />
          </FormField>
        </div>
        <div className="crm-span-6">
          <PhoneField
            label="Primary mobile number"
            codeLabel="Country code for primary number"
            required
            help="Choose the country code, or type the number with its own +code."
            code={values.phoneCode}
            number={values.phone}
            onCode={set('phoneCode')}
            onNumber={set('phone')}
            onBlur={() => onPhoneBlur?.(fullPhone(values))}
            error={errors.phone}
          />
          {duplicateNotice}
        </div>
        <div className="crm-span-6">
          <PhoneField
            label="Alternate mobile number"
            codeLabel="Country code for alternate number"
            optional
            code={values.altPhoneCode}
            number={values.altPhone}
            onCode={set('altPhoneCode')}
            onNumber={set('altPhone')}
            error={errors.altPhone}
          />
        </div>
        <div className="crm-span-6">
          <FormField label="Email" optional error={errors.email} className="crm-form-field--flush">
            <Form.Control type="email" value={values.email} onChange={set('email')} />
          </FormField>
        </div>
        <div className="crm-span-6">
          <FormField label="City" optional className="crm-form-field--flush">
            <Form.Control value={values.city} onChange={set('city')} />
          </FormField>
        </div>
        <div className="crm-span-6">
          <FormField label="Area / locality" optional className="crm-form-field--flush">
            <Form.Control value={values.locality} onChange={set('locality')} />
          </FormField>
        </div>
      </fieldset>

      <fieldset disabled={saving} className="crm-form-grid">
        <legend className="crm-legend">Property requirements</legend>
        <div className="crm-span-4">
          <FormField label="Purpose" optional className="crm-form-field--flush">
            <Form.Select value={values.purpose} onChange={set('purpose')}>
              <option value="">Not specified</option>
              {PURPOSES.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </Form.Select>
          </FormField>
        </div>
        <div className="crm-span-4">
          <FormField label="Property type" optional className="crm-form-field--flush">
            <Form.Select value={values.propertyType} onChange={set('propertyType')}>
              <option value="">Not specified</option>
              {offered(PROPERTY_TYPES, 'property', values.propertyType).map(([value, text]) => (
                <option key={value} value={value}>
                  {text}
                </option>
              ))}
            </Form.Select>
          </FormField>
        </div>
        <div className="crm-span-12">
          <FormField label="Preferred location" optional help="Separate several areas with commas." className="crm-form-field--flush">
            <Form.Control
              value={values.preferredLocations}
              onChange={set('preferredLocations')}
              placeholder="Sector 54, Golf Course Road"
              autoComplete="off-preferred-location" data-lpignore="true" data-form-type="other"
              name="crm-preferred-locations"
            />
          </FormField>
        </div>
        <div className="crm-span-6">
          <FormField label={`Minimum budget (${lookups.currency})`} optional error={errors['requirement.budgetMinMinor']} className="crm-form-field--flush">
            <Form.Control value={values.budgetMin} onChange={set('budgetMin')} inputMode="decimal" />
          </FormField>
        </div>
        <div className="crm-span-6">
          <FormField label={`Maximum budget (${lookups.currency})`} optional error={errors['requirement.budgetMaxMinor']} className="crm-form-field--flush">
            <Form.Control value={values.budgetMax} onChange={set('budgetMax')} inputMode="decimal" />
          </FormField>
        </div>
        <div className="crm-span-4">
          <FormField label="Preferred configuration" optional className="crm-form-field--flush">
            <Form.Select value={values.configuration} onChange={set('configuration')}>
              <option value="">Not specified</option>
              {CONFIGURATIONS.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Form.Select>
          </FormField>
        </div>
        <div className="crm-span-4">
          <FormField label="Minimum area (sq ft)" optional error={errors['requirement.minAreaSqFt']} className="crm-form-field--flush">
            <Form.Control value={values.areaMin} onChange={set('areaMin')} inputMode="decimal" />
          </FormField>
        </div>
        <div className="crm-span-4">
          <FormField label="Maximum area (sq ft)" optional error={errors['requirement.maxAreaSqFt']} className="crm-form-field--flush">
            <Form.Control value={values.areaMax} onChange={set('areaMax')} inputMode="decimal" />
          </FormField>
        </div>
        <div className="crm-span-6">
          <FormField label="Buying timeline" optional className="crm-form-field--flush">
            <Form.Select value={values.timeline} onChange={set('timeline')}>
              <option value="">Not specified</option>
              {TIMELINES.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </Form.Select>
          </FormField>
        </div>
        <div className="crm-span-12">
          <FormField label="Additional requirements" optional error={errors['requirement.notes']} className="crm-form-field--flush">
            <Form.Control as="textarea" rows={3} value={values.requirementNotes} onChange={set('requirementNotes')} />
          </FormField>
        </div>
      </fieldset>

      <fieldset disabled={saving} className="crm-form-grid">
        <legend className="crm-legend">Lead information</legend>
        <div className="crm-span-4">
          <FormField label="Lead source" required error={errors.sourceId} className="crm-form-field--flush">
            <Form.Select value={values.sourceId} onChange={set('sourceId')}>
              <option value="">Select a source…</option>
              {lookups.sources.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Form.Select>
          </FormField>
        </div>
        <div className="crm-span-4">
          <FormField label="Source details" optional className="crm-form-field--flush">
            <Form.Control value={values.sourceDetail} onChange={set('sourceDetail')} placeholder="Portal or referrer name" />
          </FormField>
        </div>
        <div className="crm-span-4">
          <FormField label="Campaign" optional className="crm-form-field--flush">
            <Form.Control value={values.campaignName} onChange={set('campaignName')} placeholder="e.g. Diwali launch" />
          </FormField>
        </div>
        {create ? (
          <div className="crm-span-4">
            <FormField label="Lead stage" className="crm-form-field--flush">
              <Form.Select value={values.stageKey} onChange={set('stageKey')}>
                <option value="">Default (first stage)</option>
                {openStages.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.name}
                  </option>
                ))}
              </Form.Select>
            </FormField>
          </div>
        ) : null}
        <div className="crm-span-4">
          <FormField label="Priority" className="crm-form-field--flush">
            <Form.Select value={values.priority} onChange={set('priority')}>
              {['hot', 'warm', 'cold'].map((p) => (
                <option key={p} value={p}>
                  {STATUS_PRESETS.leadPriority[p].label}
                </option>
              ))}
            </Form.Select>
          </FormField>
        </div>
        {create && owners ? (
          <div className="crm-span-4">
            <FormField label="Assigned agent" optional help="Leave empty to put the lead in the unassigned queue." className="crm-form-field--flush">
              <Form.Select value={values.ownerId} onChange={set('ownerId')}>
                <option value="">Unassigned</option>
                {owners.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </Form.Select>
            </FormField>
          </div>
        ) : null}
        {create && owners && teams.length ? (
          <div className="crm-span-4">
            <FormField
              label="Assigned team"
              optional
              help={values.ownerId ? 'The agent’s own team is used when an agent is chosen.' : undefined}
              className="crm-form-field--flush"
            >
              <Form.Select value={values.teamId} onChange={set('teamId')} disabled={Boolean(values.ownerId)}>
                <option value="">No team</option>
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </Form.Select>
            </FormField>
          </div>
        ) : null}
        <div className="crm-span-6">
          <FormField label="Tags" optional help="Separate with commas." className="crm-form-field--flush">
            <Form.Control value={values.tags} onChange={set('tags')} />
          </FormField>
        </div>
        <CustomFieldInputs fields={lookups.customFields} values={values.custom} errors={errors} onChange={(custom) => setValues((v) => ({ ...v, custom }))} />
        {create ? (
          <div className="crm-span-12">
            <FormField label="Notes" optional help="Saved as the first note on the lead timeline, visible to the team." className="crm-form-field--flush">
              <Form.Control as="textarea" rows={3} value={values.notes} onChange={set('notes')} />
            </FormField>
          </div>
        ) : null}
      </fieldset>

      <div className="crm-cluster">
        <Button type="submit" variant="primary" loading={saving}>
          {submitText}
        </Button>
        {onCancel ? (
          <Button onClick={onCancel} disabled={saving}>
            Cancel
          </Button>
        ) : null}
      </div>
    </Form>
  );
}
