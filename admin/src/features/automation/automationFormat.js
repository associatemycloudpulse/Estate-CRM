// Words and shapes shared by the automation screens.

export const FIELD_LABELS = {
  priority: 'Priority (Hot / Warm / Cold)',
  stageKey: 'Stage',
  stageCategory: 'Stage category (open / won / lost)',
  sourceId: 'Lead source id',
  hasOwner: 'Has an assigned agent',
  createdVia: 'Created via',
  'location.city': 'City',
  'requirement.purpose': 'Purpose (buy / rent / invest)',
  'requirement.timeline': 'Buying timeline',
  'score.category': 'Lead score band (high / medium / low)',
  'event.toStageKey': 'Stage moved to',
  'event.fromStageKey': 'Stage moved from',
};

/** Which fields only make sense for the "stage changed" trigger. */
export const isEventField = (field) => field.startsWith('event.');

export const OPERATORS = [
  { value: 'eq', label: 'is' },
  { value: 'ne', label: 'is not' },
  { value: 'in', label: 'is one of' },
  { value: 'nin', label: 'is none of' },
  { value: 'exists', label: 'is set' },
];

export const FOLLOW_UP_TYPES = ['call', 'whatsapp', 'email', 'meeting', 'site_visit', 'task'];

export const EMPTY_RULE = {
  name: '',
  description: '',
  trigger: { event: 'lead.created', params: { minutes: '' } },
  conditions: [],
  actions: [{ type: 'notify_agent', params: {} }],
  limits: { maxRunsPerLeadPerDay: 1, cooldownMinutes: 60 },
};

/** A saved rule as the editor works with it (blank numbers become empty strings so the inputs stay controlled). */
export const ruleToForm = (rule) => ({
  name: rule.name,
  description: rule.description ?? '',
  trigger: { event: rule.trigger.event, params: { minutes: rule.trigger.params?.minutes ?? '' } },
  conditions: rule.conditions.map((c) => ({ field: c.field, operator: c.operator, value: Array.isArray(c.value) ? c.value.join(', ') : (c.value ?? '') })),
  actions: rule.actions.map((a) => ({ type: a.type, params: { ...a.params, addTags: a.params?.addTags?.join(', ') } })),
  limits: { ...rule.limits },
});

const list = (text) => String(text ?? '').split(',').map((v) => v.trim()).filter(Boolean);
const num = (v) => (v === '' || v == null ? undefined : Number(v));
const blankless = (obj) => Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== '' && v != null && !(Array.isArray(v) && !v.length)));

/** The request body the API expects, built from the editor's form values. */
export function formToPayload(form) {
  const params = form.trigger.event === 'lead.not_contacted' ? { minutes: num(form.trigger.params.minutes) } : {};
  return {
    name: form.name.trim(),
    description: form.description.trim() || undefined,
    trigger: { event: form.trigger.event, params },
    conditions: form.conditions.map((c) => ({
      field: c.field,
      operator: c.operator,
      value: ['in', 'nin'].includes(c.operator) ? list(c.value) : c.operator === 'exists' ? c.value !== 'false' && c.value !== false : c.field === 'hasOwner' ? c.value === 'true' || c.value === true : c.value,
    })),
    actions: form.actions.map((a) => ({
      type: a.type,
      params: blankless({
        ...a.params,
        dueInMinutes: num(a.params.dueInMinutes),
        addTags: a.params.addTags !== undefined ? list(a.params.addTags) : undefined,
      }),
    })),
    limits: { maxRunsPerLeadPerDay: Number(form.limits.maxRunsPerLeadPerDay), cooldownMinutes: Number(form.limits.cooldownMinutes) },
  };
}
