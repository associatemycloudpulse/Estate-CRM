// In-process scheduler for message retries (see ../delivery.service.js for what a pass does).
import { runCampaignPass } from '../../campaigns/campaign-runner.service.js';
import { runRetryPass } from '../delivery.service.js';

export { runCampaignPass, runRetryPass };

let timer = null;
let running = false;
let everyMs = 60_000;

async function pass() {
  if (running) return; // never overlap two passes in this process
  running = true;
  try {
    await runRetryPass();
    // Each channel has its own campaign speed (per minute); the pass gets the share that fits the time between passes.
    await runCampaignPass({ intervalMs: everyMs });
  } catch (error) {
    console.error('[jobs] communication run failed', error);
  } finally {
    running = false;
  }
}

/** Starts the scheduler. Safe to call once at server start. */
export function startCommunicationScheduler(intervalMs = 60_000) {
  if (timer) return;
  everyMs = intervalMs;
  timer = setInterval(pass, intervalMs);
  timer.unref?.();
}

export function stopCommunicationScheduler() {
  if (timer) clearInterval(timer);
  timer = null;
}
