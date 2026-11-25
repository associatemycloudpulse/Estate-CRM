/** Colours for charts without their own colour (sources, priorities). Built from the active theme, so every palette and
 *  light / dark mode gets muted, distinguishable colours: the two brand colours first, then softer tints and neutrals.
 *  Kept out of Charts.jsx because a component file that also exports a constant cannot be hot-reloaded in place. */
export const CHART_COLORS = [
  'var(--crm-accent)',
  'var(--crm-secondary)',
  'color-mix(in srgb, var(--crm-accent) 55%, var(--crm-surface))',
  'color-mix(in srgb, var(--crm-secondary) 55%, var(--crm-surface))',
  'var(--crm-text-muted)',
  'color-mix(in srgb, var(--crm-text-muted) 50%, var(--crm-surface))',
  'var(--crm-border-strong)',
];

/** Ten distinct colours for charts with many slices (pipeline stages), so no two slices share a colour. */
export const STAGE_COLORS = [
  '#6366f1',
  '#8b5cf6',
  '#0ea5e9',
  '#14b8a6',
  '#22c55e',
  '#eab308',
  '#f97316',
  '#ef4444',
  '#ec4899',
  '#64748b',
];

/** Fixed colours for lead priority: hot is red, warm is amber, cold is blue, not assessed is grey. */
export const PRIORITY_COLORS = { hot: '#ef4444', warm: '#f59e0b', cold: '#3b82f6', not_assessed: '#94a3b8' };
