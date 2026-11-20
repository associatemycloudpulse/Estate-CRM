// The one door through which business events reach the automation engine.
//
// Modules call `emitAutomationEvent(...)` after something happened (a lead was created, a visit completed, ...). It never
// throws and never slows the caller: it runs in the background, finds the enabled rules for that event and queues ONE
// execution per rule. Nothing is done here; the engine does the work later and re-checks the record first.
import { AsyncLocalStorage } from 'node:async_hooks';
import { runInBackground } from '../../utils/background.js';
import { AutomationExecution } from './automation-execution.model.js';
import { AutomationRule } from './automation-rule.model.js';

/**
 * Loop protection: while an automation action runs, this store is set. Anything that action causes (an assignment, a
 * follow-up) calls emitAutomationEvent inside the same async flow and is ignored, so automations can never trigger
 * automations, directly or in a circle.
 */
export const automationContext = new AsyncLocalStorage();

/** Dedupe key of one execution. Same rule + event + lead + occurrence always gives the same key. */
export const dedupeKeyOf = ({ ruleId, event, leadId, occurrence }) => `${ruleId}:${event}:${leadId}:${occurrence}`;

/**
 * Queues executions for every enabled rule listening to `event`.
 *  - `occurrence` tells two occurrences of the same event apart (the stage-change time, a follow-up's due time ...). The
 *    same occurrence reported twice queues nothing new, because the key is unique.
 *  - `source` is the record the event came from; the engine re-reads it before acting.
 *  - `data` holds small facts conditions may read (for example `toStageKey`).
 */
export function emitAutomationEvent({ companyId, event, leadId, source, occurrence, data }) {
  if (!leadId || automationContext.getStore()) return;
  runInBackground(async () => {
    const rules = await AutomationRule.find({ companyId, enabled: true, archivedAt: null, 'trigger.event': event }).select('_id version');
    if (!rules.length) return;
    for (const rule of rules) {
      await queueExecution({ companyId, rule, event, leadId, source, occurrence: String(occurrence ?? 'once'), data });
    }
    const { runAutomationJobs } = await import('./automation.engine.js');
    await runAutomationJobs();
  }, 'automation event');
}

/** Creates the execution if it does not exist yet. Returns true when this call created it. */
export async function queueExecution({ companyId, rule, event, leadId, source, occurrence, data, now = new Date() }) {
  const dedupeKey = dedupeKeyOf({ ruleId: rule._id, event, leadId, occurrence });
  try {
    const result = await AutomationExecution.updateOne(
      { companyId, dedupeKey },
      { $setOnInsert: { ruleId: rule._id, ruleVersion: rule.version, event, leadId, source, eventData: data, mode: 'live', status: 'queued', nextAttemptAt: now } },
      { upsert: true },
    );
    return result.upsertedCount > 0;
  } catch (error) {
    if (error?.code === 11000) return false; // another process queued it a moment ago
    throw error;
  }
}
