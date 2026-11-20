// In-process scheduler for the automation engine (see ../automation.engine.js) and the background lead-score refresh.
import { refreshStaleScores } from '../../scoring/lead-score.service.js';
import { runAutomationJobs } from '../automation.engine.js';

export { runAutomationJobs };

let timer = null;
let running = false;
let lastScoreRun = 0;
const SCORE_EVERY_MS = 10 * 60_000;

async function pass() {
  if (running) return; // never overlap two passes in this process
  running = true;
  try {
    await runAutomationJobs();
    if (Date.now() - lastScoreRun >= SCORE_EVERY_MS) {
      lastScoreRun = Date.now();
      await refreshStaleScores();
    }
  } catch (error) {
    console.error('[jobs] automation run failed', error);
  } finally {
    running = false;
  }
}

/** Starts the scheduler. Safe to call once at server start. */
export function startAutomationScheduler(intervalMs = 60_000) {
  if (timer) return;
  timer = setInterval(pass, intervalMs);
  timer.unref?.();
}

export function stopAutomationScheduler() {
  if (timer) clearInterval(timer);
  timer = null;
}
