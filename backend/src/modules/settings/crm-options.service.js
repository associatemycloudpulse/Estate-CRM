// CRM configuration beyond stages and sources: the labels of lead priorities, property types and follow-up task types, and
// lead custom fields.
//
// The KEYS of priorities, property types and task types stay in code, because business rules and reports depend on
// them (a Hot lead, a Villa, a Site visit task). What a company can change is the label, the colour (priorities) and
// whether a type is offered for NEW records. Nothing else is stored, so a key is never defined in two places.
import { LEAD_PRIORITIES } from '../../constants/lead.js';
import { AppError } from '../../utils/AppError.js';
import { writeAudit } from '../audit-logs/audit.service.js';
import { FOLLOW_UP_TYPES } from '../follow-ups/follow-up.constants.js';
import { Lead } from '../leads/lead.model.js';
import { PROPERTY_TYPES } from '../properties/property.model.js';
import { CompanySettings } from './company-settings.model.js';
import { getSettingsDocument } from './company-settings.service.js';

const invalid = (path, message) => new AppError('Validation failed', { status: 422, code: 'VALIDATION_ERROR', details: [{ in: 'body', path, message }] });
const titleOf = (key) => key.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

const DEFAULT_PRIORITY = { hot: { label: 'Hot', color: '#dc2626' }, warm: { label: 'Warm', color: '#f59e0b' }, cold: { label: 'Cold', color: '#0ea5e9' }, not_assessed: { label: 'Not assessed', color: '#94a3b8' } };

export const OPTION_KINDS = {
  priorities: { keys: LEAD_PRIORITIES, field: 'priorities', title: 'lead priorities' },
  'property-types': { keys: PROPERTY_TYPES, field: 'propertyTypes', title: 'property types' },
  'follow-up-types': { keys: FOLLOW_UP_TYPES, field: 'followUpTypes', title: 'follow-up task types' },
};

/** Effective options: every code key, with the company's label / colour / active flag laid over the defaults. */
export function optionsOf(settings) {
  const stored = settings?.crmOptions ?? {};
  const merge = (keys, list, defaults) => keys.map((key) => {
    const own = (list ?? []).find((o) => o.key === key);
    return { key, label: own?.label ?? defaults(key).label, ...(defaults(key).color ? { color: own?.color ?? defaults(key).color } : {}), active: own?.active ?? true };
  });
  return {
    priorities: merge(LEAD_PRIORITIES, stored.priorities, (key) => DEFAULT_PRIORITY[key]).map((p) => ({ ...p, active: true })),
    propertyTypes: merge(PROPERTY_TYPES, stored.propertyTypes, (key) => ({ label: titleOf(key) })),
    followUpTypes: merge(FOLLOW_UP_TYPES, stored.followUpTypes, (key) => ({ label: titleOf(key) })),
  };
}

export async function getCrmOptions({ req }) {
  return optionsOf(await getSettingsDocument(req.companyId));
}

/**
 * Saves the labels of one kind. The submitted list must name every key exactly once (so nothing can be added or removed
 * through here), priorities cannot be switched off, and at least one property type / task type stays on.
 */
export async function saveCrmOptions({ req, kind, items }) {
  const config = OPTION_KINDS[kind];
  const keys = items.map((i) => i.key);
  if (new Set(keys).size !== keys.length || keys.length !== config.keys.length || config.keys.some((k) => !keys.includes(k))) {
    throw invalid('items', `List every one of the ${config.keys.length} ${config.title} once`);
  }
  if (kind !== 'priorities' && !items.some((i) => i.active !== false)) throw invalid('items', 'Keep at least one option switched on');
  if (new Set(items.map((i) => i.label.trim().toLowerCase())).size !== items.length) throw invalid('items', 'Two options cannot share the same label');
  const settings = await getSettingsDocument(req.companyId);
  const before = optionsOf(settings)[config.field];
  const clean = items.map((i) => ({ key: i.key, label: i.label.trim(), ...(kind === 'priorities' ? { color: i.color } : { active: i.active !== false }) }));
  await CompanySettings.updateOne({ companyId: req.companyId }, { $set: { [`crmOptions.${config.field}`]: clean } });
  const after = optionsOf(await getSettingsDocument(req.companyId))[config.field];
  await writeAudit({ req, action: 'settings.options_updated', entityType: 'CompanySettings', summary: `Changed ${config.title}`, before: { [config.field]: before }, after: { [config.field]: after } });
  return optionsOf(await getSettingsDocument(req.companyId));
}

/** A new record may only use a type the company still offers. `current` lets an existing record keep its own (now hidden) type. */
export async function assertTypeOffered({ companyId, kind, key, current, path = 'type' }) {
  if (!key || key === current) return;
  const option = optionsOf(await getSettingsDocument(companyId))[OPTION_KINDS[kind].field].find((o) => o.key === key);
  if (option && option.active === false) throw invalid(path, `${option.label} is not offered any more. Choose another.`);
}

/* ----------------------------------------------------------- custom fields */

export const CUSTOM_FIELD_TYPES = ['text', 'number', 'date', 'select', 'multiselect', 'boolean'];
const MAX_CUSTOM_FIELDS = 30;

const keyOf = (label, taken) => {
  const base = label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 30) || 'field';
  let key = base;
  for (let n = 2; taken.has(key); n += 1) key = `${base}_${n}`;
  return key;
};

export const serializeCustomFields = (settings) =>
  (settings?.customFields ?? []).map((f) => ({ key: f.key, label: f.label, type: f.type, options: f.options ?? [], required: Boolean(f.required), active: f.active !== false, order: f.order ?? 0 }));

export async function listCustomFields({ req }) {
  return serializeCustomFields(await getSettingsDocument(req.companyId));
}

/**
 * Replaces the field definitions. A field is matched by `key` (new ones get a key from their label). A field cannot be
 * removed, only switched off, so a value already stored on a lead never loses its definition; its type cannot change once
 * any lead holds a value for it.
 */
export async function saveCustomFields({ req, fields }) {
  if (fields.length > MAX_CUSTOM_FIELDS) throw invalid('fields', `At most ${MAX_CUSTOM_FIELDS} custom fields`);
  const settings = await getSettingsDocument(req.companyId);
  const current = new Map((settings.customFields ?? []).map((f) => [f.key, f]));
  const taken = new Set(current.keys());
  const submitted = new Set(fields.map((f) => f.key).filter(Boolean));
  for (const key of current.keys()) if (!submitted.has(key)) throw invalid('fields', 'A field cannot be removed. Switch it off instead, so values on existing leads are kept.');

  const labels = new Set();
  const next = [];
  for (const [index, f] of fields.entries()) {
    const label = f.label.trim();
    if (labels.has(label.toLowerCase())) throw invalid(`fields.${index}.label`, 'Two fields cannot share a label');
    labels.add(label.toLowerCase());
    const options = [...new Set((f.options ?? []).map((o) => o.trim()).filter(Boolean))];
    if (['select', 'multiselect'].includes(f.type) && !options.length) throw invalid(`fields.${index}.options`, 'Add at least one choice');
    const existing = f.key ? current.get(f.key) : null;
    if (f.key && !existing) throw invalid(`fields.${index}.key`, 'Unknown field');
    if (existing && existing.type !== f.type && (await Lead.exists({ companyId: req.companyId, [`customFields.${f.key}`]: { $exists: true } }))) {
      throw invalid(`fields.${index}.type`, 'The type cannot change because leads already hold values for this field');
    }
    const key = existing ? existing.key : keyOf(label, taken);
    taken.add(key);
    next.push({ key, label, type: f.type, options: ['select', 'multiselect'].includes(f.type) ? options : [], required: Boolean(f.required), active: f.active !== false, order: index });
  }
  const before = serializeCustomFields(settings);
  await CompanySettings.updateOne({ companyId: req.companyId }, { $set: { customFields: next } });
  const after = serializeCustomFields(await getSettingsDocument(req.companyId));
  await writeAudit({ req, action: 'settings.custom_fields_updated', entityType: 'CompanySettings', summary: 'Changed lead custom fields', before: { customFields: before }, after: { customFields: after } });
  return after;
}

/**
 * Checks the values a lead form sends against the active definitions. Unknown or switched-off fields are refused, values
 * must fit their type, and a required field must have a value when `requireAll` is set (when a lead is created).
 * Returns the cleaned values, empty ones removed.
 */
export async function cleanCustomFieldValues({ companyId, values = {}, requireAll = false }) {
  const settings = await getSettingsDocument(companyId);
  const active = new Map(serializeCustomFields(settings).filter((f) => f.active).map((f) => [f.key, f]));
  const out = {};
  for (const [key, raw] of Object.entries(values ?? {})) {
    const field = active.get(key);
    if (!field) throw invalid(`customFields.${key}`, 'This field does not exist or is switched off');
    if (raw === null || raw === '' || (Array.isArray(raw) && !raw.length)) continue;
    const bad = (message) => invalid(`customFields.${key}`, `${field.label}: ${message}`);
    switch (field.type) {
      case 'text':
        if (typeof raw !== 'string' || raw.length > 300) throw bad('enter text of at most 300 characters');
        out[key] = raw.trim();
        break;
      case 'number':
        if (!Number.isFinite(Number(raw))) throw bad('enter a number');
        out[key] = Number(raw);
        break;
      case 'date':
        if (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw) || Number.isNaN(Date.parse(raw))) throw bad('enter a date as YYYY-MM-DD');
        out[key] = raw;
        break;
      case 'boolean':
        if (typeof raw !== 'boolean') throw bad('choose yes or no');
        out[key] = raw;
        break;
      case 'select':
        if (!field.options.includes(raw)) throw bad('choose one of the listed options');
        out[key] = raw;
        break;
      case 'multiselect':
        if (!Array.isArray(raw) || raw.some((v) => !field.options.includes(v))) throw bad('choose from the listed options');
        out[key] = [...new Set(raw)];
        break;
      default:
        break;
    }
  }
  if (requireAll) await assertRequiredCustomFields({ companyId, values: out });
  return out;
}

/** Every active required field must hold a value. */
export async function assertRequiredCustomFields({ companyId, values }) {
  const settings = await getSettingsDocument(companyId);
  for (const field of serializeCustomFields(settings)) {
    if (field.active && field.required && (values[field.key] === undefined || values[field.key] === null)) throw invalid(`customFields.${field.key}`, `${field.label} is required`);
  }
}
