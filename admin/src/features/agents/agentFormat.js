/** "12 / 30 open" or "12 open" when the agent has no limit. */
export function workloadLabel(workload) {
  if (!workload) return '—';
  return workload.capacity != null ? `${workload.openLeads} / ${workload.capacity} open` : `${workload.openLeads} open`;
}

const BLOCKED = {
  inactive: 'Inactive',
  unavailable: 'Unavailable',
  at_capacity: 'At capacity',
};

/** Why an agent cannot take new leads right now, or null. */
export const blockedLabel = (reason) => (reason ? (BLOCKED[reason] ?? reason) : null);

export const KIND_LABELS = {
  manual: 'Manual',
  bulk: 'Bulk',
  auto: 'Automatic',
  fallback: 'Fallback',
  transfer: 'Transferred',
  release: 'Released',
};

/** Splits "Baner, Wakad" into a clean list; empty text gives []. */
export const listFrom = (text) =>
  [...new Set(String(text ?? '').split(',').map((t) => t.trim()).filter(Boolean))];
