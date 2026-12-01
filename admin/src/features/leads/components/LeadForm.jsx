import { useMemo, useRef, useState } from 'react';
import { useUnsavedChanges } from '@/store/unsaved.store';
import Form from 'react-bootstrap/Form';
import { STATUS_PRESETS } from '@/components/ui/StatusBadge';
import { Button, FormField } from '@/components/ui';
import { CustomFieldInputs } from '@/features/leads/components/CustomFieldInputs';
import { TagInput } from '@/features/leads/components/TagInput';
import { useLeadCampaigns, useTagSuggestions } from '@/features/leads/hooks/useLeads';
import { offered } from '@/features/settings/crmOptions';
import {
  COUNTRY_CODES,
  PLATFORMS,
  PROPERTY_TYPES,
  PURPOSES,
  TIMELINES,
  configurationsFor,
  fromMinor,
  joinPhone,
  splitPhone,
  toMinor,
} from '@/features/leads/leadFormat';
import { fieldErrorsFromApi } from '@/lib/api/query';
import { amountPreview } from '@/lib/utils/money';

const SOURCE_OFF = 'This source was switched off. Choose another.';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const phoneOk = (v) => v.replace(/\D/g, '').length >= 8 && /^[+\d][\d\s()-]*$/.test(v.trim());
// Lead temperature choices, hottest first. Labels come from STATUS_PRESETS so a company's own wording is used.
const TEMPERATURES = ['hot', 'warm', 'cold', 'not_assessed'];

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
    sourcePlatform: lead?.sourcePlatform ?? '',
    sourceDetail: lead?.sourceDetail ?? '',
    campaignId: lead?.campaignId ?? '',
    campaignName: lead?.campaignName ?? '', // older leads carry only a name; it is kept until a campaign is picked
    campaignWasLinked: Boolean(lead?.campaignId),
    priority: lead?.priority ?? 'not_assessed', // lead temperature
    ownerId: '',
    teamId: '',
    tags: [],
    notes: '',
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
    sourcePlatform: values.sourcePlatform || blank,
    priority: values.priority,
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
  // A chosen campaign wins (the server stores its name too). With none chosen, an older lead keeps its free-text name
  // unless it was linked to a campaign that has just been cleared.
  if (values.campaignId) payload.campaignId = values.campaignId;
  else if (mode === 'edit') {
    payload.campaignId = values.campaignWasLinked ? null : undefined;
    payload.campaignName = values.campaignWasLinked ? null : text(values.campaignName);
  }
  if (!values.masked) {
    payload.phone = fullPhone(values);
    payload.altPhone = text(joinPhone(values.altPhoneCode, values.altPhone));
    payload.email = text(values.email);
  }
  if (mode === 'create') {
    // The server re-checks all of this; the stage, creator and time are never sent.
    if (values.ownerId) payload.ownerId = values.ownerId;
    if (values.teamId) payload.teamId = values.teamId;
    if (values.tags?.length) payload.tags = values.tags;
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

const agentLabel = (a) => `${a.name}${a.designation ? ` – ${a.designation}` : ''}${a.teamName ? ` · ${a.teamName}` : ''}${a.available ? '' : ' (unavailable)'}`;

/**
 * Shared create / edit form in five sections: customer, property requirements, source & tracking, assignment &
 * classification, and (create only) the first internal note.
 * `lookups` supplies sources and custom fields. The stage is not asked: a new lead starts in the pipeline's first open
 * stage, the creator and time are the signed-in user and now. `assignment` ({ teams, agents }, optional) turns on the team
 * and agent pickers: the agent list follows the team, and choosing an agent fills in their team.
 * `onSubmit(values)` returns a promise; a thrown ApiError is mapped to the fields.
 */
export function LeadForm({ mode, lead, lookups, assignment, onSubmit, onCancel, submitText, onPhoneBlur, duplicateNotice }) {
  const [values, setValues] = useState(() => emptyLeadValues(lead));
  const [errors, setErrors] = useState({});
  const [initialJson] = useState(() => JSON.stringify(emptyLeadValues(lead)));
  const changed = JSON.stringify(values) !== initialJson;
  useUnsavedChanges(changed);
  const [saving, setSaving] = useState(false);
  const submitting = useRef(false); // blocks a second submit before the first has re-rendered the form as disabled
  const create = mode === 'create';
  const set = (key) => (event) => setValues((v) => ({ ...v, [key]: event.target.value }));

  const tagSuggestions = useTagSuggestions(create);
  const campaigns = useLeadCampaigns(values.sourceId);

  // Every source switched on in company settings can be chosen (the lookups carry only the active ones).
  const sources = useMemo(() => lookups.sources ?? [], [lookups.sources]);
  const source = sources.find((s) => s.id === values.sourceId);
  // The list updates live: the chosen source can be switched off while the form is being filled.
  const sourceOff = Boolean(values.sourceId) && !source && values.sourceId !== lead?.sourceId;
  const platforms = source?.platforms?.length ? PLATFORMS.filter(([key]) => source.platforms.includes(key)) : [];
  const detail = source ? (source.detail ?? (source.standard === false ? { label: 'Source details', placeholder: '' } : null)) : null;
  const campaignList = campaigns.data?.data ?? [];

  const configurations = configurationsFor(values.propertyType);
  const configurationOptions = values.configuration && !configurations.includes(values.configuration) && !create ? [...configurations, values.configuration] : configurations;

  const teams = assignment?.teams ?? [];
  const agents = assignment?.agents ?? [];
  const agentsOfTeam = values.teamId ? agents.filter((a) => a.teamId === values.teamId) : agents;

  function changePropertyType(event) {
    const propertyType = event.target.value;
    // A configuration that belongs to another property type is dropped, never carried over silently.
    setValues((v) => ({ ...v, propertyType, configuration: configurationsFor(propertyType).includes(v.configuration) ? v.configuration : '' }));
  }

  function changeSource(event) {
    // Platform, details and campaign belong to one source; a new source starts them afresh.
    setValues((v) => ({ ...v, sourceId: event.target.value, sourcePlatform: '', sourceDetail: '', campaignId: '' }));
  }

  function changeTeam(event) {
    const teamId = event.target.value;
    setValues((v) => {
      const owner = agents.find((a) => a.id === v.ownerId);
      return { ...v, teamId, ownerId: owner && teamId && owner.teamId !== teamId ? '' : v.ownerId };
    });
  }

  function changeAgent(event) {
    const ownerId = event.target.value;
    const agent = agents.find((a) => a.id === ownerId);
    // The agent decides the team: choosing one fills it in (an agent without a team clears it).
    setValues((v) => ({ ...v, ownerId, teamId: agent ? (agent.teamId ?? '') : v.teamId }));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (submitting.current || (!create && !changed)) return;
    const found = validateLeadValues(values);
    if (sourceOff) found.sourceId = SOURCE_OFF;
    setErrors(found);
    if (Object.keys(found).length) return;
    submitting.current = true;
    setSaving(true);
    try {
      await onSubmit(values);
    } catch (error) {
      setErrors(fieldErrorsFromApi(error));
    } finally {
      submitting.current = false;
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
        <legend className="crm-legend">Customer information</legend>
        <div className="crm-span-6">
          <FormField label="Customer name" required error={errors.name} className="crm-form-field--flush">
            <Form.Control value={values.name} onChange={set('name')} autoComplete="off" placeholder="Full name" />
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
            <Form.Control type="email" value={values.email} onChange={set('email')} placeholder="name@example.com" />
          </FormField>
        </div>
        <div className="crm-span-6">
          <FormField label="City" optional className="crm-form-field--flush">
            <Form.Control value={values.city} onChange={set('city')} placeholder="e.g. Pune" />
          </FormField>
        </div>
        <div className="crm-span-6">
          <FormField label="Area / locality" optional className="crm-form-field--flush">
            <Form.Control value={values.locality} onChange={set('locality')} placeholder="e.g. Wakad" />
          </FormField>
        </div>
      </fieldset>

      <fieldset disabled={saving} className="crm-form-grid">
        <legend className="crm-legend">Property requirements</legend>
        <div className="crm-span-6">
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
        <div className="crm-span-6">
          <FormField label="Property type" optional className="crm-form-field--flush">
            <Form.Select value={values.propertyType} onChange={changePropertyType}>
              <option value="">Not specified</option>
              {offered(PROPERTY_TYPES, 'property', values.propertyType).map(([value, text]) => (
                <option key={value} value={value}>
                  {text}
                </option>
              ))}
            </Form.Select>
          </FormField>
        </div>
        <div className="crm-span-6">
          <FormField
            label="Preferred configuration"
            optional
            help={!configurationOptions.length ? (values.propertyType ? 'No configurations for this property type.' : 'Choose a property type first.') : undefined}
            className="crm-form-field--flush"
          >
            <Form.Select value={values.configuration} onChange={set('configuration')} disabled={!configurationOptions.length}>
              <option value="">Not specified</option>
              {configurationOptions.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Form.Select>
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
          <FormField label={`Minimum budget (${lookups.currency})`} preview={amountPreview(values.budgetMin, lookups.currency)} optional error={errors['requirement.budgetMinMinor']} className="crm-form-field--flush">
            <Form.Control value={values.budgetMin} onChange={set('budgetMin')} inputMode="decimal" placeholder="e.g. 5000000" />
          </FormField>
        </div>
        <div className="crm-span-6">
          <FormField label={`Maximum budget (${lookups.currency})`} preview={amountPreview(values.budgetMax, lookups.currency)} optional error={errors['requirement.budgetMaxMinor']} className="crm-form-field--flush">
            <Form.Control value={values.budgetMax} onChange={set('budgetMax')} inputMode="decimal" placeholder="e.g. 8000000" />
          </FormField>
        </div>
        <div className="crm-span-6">
          <FormField label="Minimum area (sq ft)" optional error={errors['requirement.minAreaSqFt']} className="crm-form-field--flush">
            <Form.Control value={values.areaMin} onChange={set('areaMin')} inputMode="decimal" />
          </FormField>
        </div>
        <div className="crm-span-6">
          <FormField label="Maximum area (sq ft)" optional error={errors['requirement.maxAreaSqFt']} className="crm-form-field--flush">
            <Form.Control value={values.areaMax} onChange={set('areaMax')} inputMode="decimal" />
          </FormField>
        </div>
        <div className="crm-span-12">
          <FormField label="Additional requirements" optional error={errors['requirement.notes']} help="What the customer wants from the property. Team notes go under Internal note." className="crm-form-field--flush">
            <Form.Control as="textarea" rows={3} value={values.requirementNotes} onChange={set('requirementNotes')} />
          </FormField>
        </div>
      </fieldset>

      <fieldset disabled={saving} className="crm-form-grid">
        <legend className="crm-legend">Lead source &amp; tracking</legend>
        <div className="crm-span-6">
          <FormField label="Lead source" required error={sourceOff ? SOURCE_OFF : errors.sourceId} className="crm-form-field--flush">
            <Form.Select value={sourceOff ? '' : values.sourceId} onChange={changeSource}>
              <option value="">Select a source…</option>
              {sources.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Form.Select>
          </FormField>
        </div>
        {platforms.length ? (
          <div className="crm-span-6">
            <FormField label="Platform" optional error={errors.sourcePlatform} className="crm-form-field--flush">
              <Form.Select value={values.sourcePlatform} onChange={set('sourcePlatform')}>
                <option value="">Not specified</option>
                {platforms.map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </Form.Select>
            </FormField>
          </div>
        ) : null}
        {detail ? (
          <div className="crm-span-6">
            <FormField label={detail.label} optional error={errors.sourceDetail} className="crm-form-field--flush">
              <Form.Control value={values.sourceDetail} onChange={set('sourceDetail')} placeholder={detail.placeholder} />
            </FormField>
          </div>
        ) : null}
        <div className="crm-span-6">
          <FormField
            label="Campaign"
            optional
            help={
              values.campaignName && !values.campaignId
                ? `Currently recorded as "${values.campaignName}".`
                : !values.sourceId
                  ? 'Choose a lead source to see its campaigns.'
                  : !campaigns.isLoading && !campaignList.length
                    ? 'No active campaigns for this source.'
                    : undefined
            }
            error={errors.campaignId}
            className="crm-form-field--flush"
          >
            <Form.Select value={values.campaignId} onChange={set('campaignId')} disabled={!values.sourceId || !campaignList.length}>
              <option value="">No campaign</option>
              {campaignList.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Form.Select>
          </FormField>
        </div>
      </fieldset>

      <fieldset disabled={saving} className="crm-form-grid">
        <legend className="crm-legend">Assignment &amp; classification</legend>
        {assignment ? (
          <>
            <div className="crm-span-6">
              <FormField
                label="Assigned team"
                optional
                help={values.teamId && !values.ownerId ? 'The lead waits in this team’s queue until someone takes it.' : undefined}
                error={errors.teamId}
                className="crm-form-field--flush"
              >
                <Form.Select value={values.teamId} onChange={changeTeam}>
                  <option value="">Unassigned</option>
                  {teams.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </Form.Select>
              </FormField>
            </div>
            <div className="crm-span-6">
              <FormField
                label="Assigned agent"
                optional
                help={
                  values.teamId && !agentsOfTeam.length
                    ? 'No eligible agents in this team.'
                    : !values.teamId && !values.ownerId
                      ? 'Leave team and agent empty to put the lead in the unassigned queue.'
                      : undefined
                }
                error={errors.ownerId}
                className="crm-form-field--flush"
              >
                <Form.Select value={values.ownerId} onChange={changeAgent}>
                  <option value="">Unassigned</option>
                  {agentsOfTeam.map((a) => (
                    <option key={a.id} value={a.id}>
                      {agentLabel(a)}
                    </option>
                  ))}
                </Form.Select>
              </FormField>
            </div>
          </>
        ) : null}
        <div className="crm-span-6">
          <FormField label="Lead temperature" help="How interested the customer is. Leave as Not assessed until you have spoken to them." className="crm-form-field--flush">
            <Form.Select value={values.priority} onChange={set('priority')}>
              {TEMPERATURES.map((p) => (
                <option key={p} value={p}>
                  {STATUS_PRESETS.leadPriority[p].label}
                </option>
              ))}
            </Form.Select>
          </FormField>
        </div>
        {create ? (
          <div className="crm-span-6">
            <FormField label="Tags" optional help="Pick an existing tag or type a new one and press Enter." className="crm-form-field--flush">
              <TagInput value={values.tags} onChange={(tags) => setValues((v) => ({ ...v, tags }))} suggestions={tagSuggestions.data?.data ?? []} disabled={saving} />
            </FormField>
          </div>
        ) : null}
        <CustomFieldInputs fields={lookups.customFields} values={values.custom} errors={errors} onChange={(custom) => setValues((v) => ({ ...v, custom }))} />
      </fieldset>

      {create ? (
        <fieldset disabled={saving} className="crm-form-grid">
          <legend className="crm-legend">Internal notes</legend>
          <div className="crm-span-12">
            <FormField label="Internal note" optional help="Saved on the lead timeline with your name and the time. Only CRM staff can see it, never the customer." className="crm-form-field--flush">
              <Form.Control as="textarea" rows={3} value={values.notes} onChange={set('notes')} placeholder="Anything the team should know about this lead" />
            </FormField>
          </div>
        </fieldset>
      ) : null}

      <div className="crm-form-actions">
        {/* Editing has nothing to save until a field differs from the saved lead; Cancel always works. */}
        <Button type="submit" variant="primary" loading={saving} disabled={!create && !changed}>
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
