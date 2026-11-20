// The company's labels for priorities, property types and follow-up task types (Settings > CRM options).
//
// The keys never change, so the screens keep their lists of [key, label] pairs and this module only lays the company's
// labels over them (in place) when the lookups arrive. A type the company switched off is not offered for NEW records,
// but its label is kept so existing records still read correctly.
import { STATUS_PRESETS } from '@/components/ui/StatusBadge';
import { FOLLOW_UP_TYPES } from '@/features/follow-ups/followUpFormat';
import { PROPERTY_TYPES as LEAD_PROPERTY_TYPES } from '@/features/leads/leadFormat';
import { PROPERTY_TYPES as INVENTORY_PROPERTY_TYPES } from '@/features/properties/components/PropertyFormModal';

const switchedOff = { property: new Set(), followUp: new Set() };

function relabel(pairs, options) {
  const label = new Map(options.map((o) => [o.key, o.label]));
  for (const pair of pairs) if (label.has(pair[0])) pair[1] = label.get(pair[0]);
}

/**
 * Applies the options found in `lookups` (property types and task types arrive as the ACTIVE ones only, priorities as all
 * three). Safe to call on every render: it only writes values that differ.
 */
export function applyCrmOptions(lookups) {
  if (!lookups) return;
  if (lookups.priorityOptions) {
    for (const p of lookups.priorityOptions) if (STATUS_PRESETS.leadPriority[p.key]) STATUS_PRESETS.leadPriority[p.key].label = p.label;
  }
  if (lookups.propertyTypes) {
    relabel(LEAD_PROPERTY_TYPES, lookups.propertyTypes);
    relabel(INVENTORY_PROPERTY_TYPES, lookups.propertyTypes);
    const on = new Set(lookups.propertyTypes.map((o) => o.key));
    switchedOff.property = new Set(INVENTORY_PROPERTY_TYPES.map(([k]) => k).filter((k) => !on.has(k)));
  }
  if (lookups.followUpTypes) {
    relabel(FOLLOW_UP_TYPES, lookups.followUpTypes);
    const on = new Set(lookups.followUpTypes.map((o) => o.key));
    switchedOff.followUp = new Set(FOLLOW_UP_TYPES.map(([k]) => k).filter((k) => !on.has(k)));
  }
}

/**
 * The [key, label] pairs to offer in a picker: without the types the company switched off, except the ones already chosen
 * (`keep`), so editing an old record never makes its own type vanish from the form.
 */
export function offered(pairs, kind, keep = []) {
  const off = switchedOff[kind];
  const kept = new Set([].concat(keep));
  return pairs.filter(([key]) => !off.has(key) || kept.has(key));
}
