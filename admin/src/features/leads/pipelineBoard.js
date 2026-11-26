/**
 * Moves one lead between stages inside a cached pipeline board (the `{ data: { columns, perColumn, summary } }` the
 * pipeline API returns), so the card jumps at once while the server confirms the change in the background.
 *
 * It mirrors what the server does: the lead leaves its column and lands at the top of the target one (newest first), the
 * totals, open-stage value and stalled counts follow, and the lead is no longer "stalled" because its stage clock restarts.
 * A board that does not hold the lead (another filter, or past the per-column limit) is returned unchanged.
 */
export const leadValueMinor = (lead) => lead?.requirement?.budgetMaxMinor ?? lead?.requirement?.budgetMinMinor ?? 0;

export function moveLeadInBoard(board, leadId, toStageKey, now = new Date()) {
  const columns = board?.data?.columns;
  if (!columns) return board;
  const source = columns.find((c) => c.leads.some((l) => l.id === leadId));
  const target = columns.find((c) => c.stage.key === toStageKey);
  if (!source || !target || source === target) return board;

  const lead = source.leads.find((l) => l.id === leadId);
  const value = leadValueMinor(lead);
  const moved = { ...lead, stageKey: target.stage.key, stageCategory: target.stage.category, stageEnteredAt: now.toISOString(), daysInStage: 0, stalled: false };

  const next = columns.map((c) => {
    if (c === source) {
      return {
        ...c,
        leads: c.leads.filter((l) => l.id !== leadId),
        total: Math.max(0, c.total - 1),
        valueMinor: c.stage.category === 'open' ? Math.max(0, c.valueMinor - value) : c.valueMinor,
        stalledCount: lead.stalled ? Math.max(0, c.stalledCount - 1) : c.stalledCount,
      };
    }
    if (c === target) {
      return {
        ...c,
        leads: [moved, ...c.leads].slice(0, board.data.perColumn ?? undefined),
        total: c.total + 1,
        valueMinor: c.stage.category === 'open' ? c.valueMinor + value : c.valueMinor,
      };
    }
    return c;
  });

  const open = next.filter((c) => c.stage.category === 'open');
  return {
    ...board,
    data: {
      ...board.data,
      columns: next,
      summary: {
        ...board.data.summary,
        openLeads: open.reduce((sum, c) => sum + c.total, 0),
        pipelineValueMinor: open.reduce((sum, c) => sum + c.valueMinor, 0),
        stalled: open.reduce((sum, c) => sum + c.stalledCount, 0),
      },
    },
  };
}

/**
 * Leads this browser has just moved. The server also announces every stage change over the socket, and for our own move
 * that announcement would reload a board that is already correct. Remembering the lead for a few seconds lets the
 * realtime handler skip that one reload (other people's moves still refresh the board).
 */
const ownMoves = new Map();
const OWN_MOVE_MS = 8000;

export function rememberOwnMove(leadId, now = Date.now()) {
  ownMoves.set(leadId, now + OWN_MOVE_MS);
}

export function isOwnMove(leadId, now = Date.now()) {
  const until = ownMoves.get(leadId);
  if (until == null) return false;
  if (until < now) {
    ownMoves.delete(leadId);
    return false;
  }
  return true;
}

/** The same memory for a temperature change made here: the lead page already shows it, so its announcement reloads nothing. */
export const rememberOwnPriority = (leadId, now) => rememberOwnMove(`priority:${leadId}`, now);
export const isOwnPriority = (leadId, now) => isOwnMove(`priority:${leadId}`, now);
