export const DEAL_STAGES = [
  ['token_received', 'Token received'],
  ['agreement_pending', 'Agreement pending'],
  ['agreement_signed', 'Agreement signed'],
  ['registration_pending', 'Registration pending'],
  ['registered', 'Registered'],
  ['closed', 'Closed'],
];

export const dealStageLabel = (v) => DEAL_STAGES.find(([k]) => k === v)?.[1] ?? v ?? '—';

/** The stage a deal can move to next, or null when closed / not started. */
export function nextDealStage(current) {
  const i = DEAL_STAGES.findIndex(([k]) => k === current);
  return i >= 0 && i < DEAL_STAGES.length - 1 ? DEAL_STAGES[i + 1][0] : null;
}

export const VERIFICATION_STATUSES = [
  ['pending', 'Pending'],
  ['submitted', 'Submitted'],
  ['verified', 'Verified'],
  ['rejected', 'Rejected'],
];

/** "in 5h", "in 2 days" or "expired" for a reservation hold, relative to `now`. */
export function holdRemaining(reservedUntil, now = new Date()) {
  if (!reservedUntil) return null;
  const ms = new Date(reservedUntil).getTime() - now.getTime();
  if (ms <= 0) return 'expired';
  const hours = Math.floor(ms / 3_600_000);
  if (hours < 1) return `in ${Math.max(Math.round(ms / 60_000), 1)} min`;
  if (hours < 48) return `in ${hours} h`;
  return `in ${Math.floor(hours / 24)} days`;
}
