/** Changing the order of the pipeline stages from the board. */

/** A copy of `stages` with `fromKey` moved to where `toKey` is, or null when there is nothing to change. */
export function moveStage(stages, fromKey, toKey) {
  const from = stages.findIndex((s) => s.key === fromKey);
  const to = stages.findIndex((s) => s.key === toKey);
  if (from < 0 || to < 0 || from === to) return null;
  const next = [...stages];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

/** The stage a new lead starts in: the first open, active one. */
export const firstOpenStage = (stages) => stages.find((s) => s.category === 'open' && s.active !== false);

/** What the save endpoint takes: every stage with its own settings, in the order given. */
export const stagePayload = (stages) =>
  stages.map(({ key, name, color, active, requiredFields, allowedNext, stalledAfterDays }) => ({ key, name, color, active, requiredFields, allowedNext, stalledAfterDays }));
