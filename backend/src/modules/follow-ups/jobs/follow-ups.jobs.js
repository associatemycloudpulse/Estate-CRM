// In-process scheduler for the follow-up reminder engine (see ../reminders.service.js for what a pass does).
import { migrateLegacyReminderMarkers, runFollowUpJobs } from '../reminders.service.js';

export { runFollowUpJobs };

let timer = null;
let running = false;

async function pass() {
  if (running) return; // never overlap two passes in this process
  running = true;
  try {
    await runFollowUpJobs();
  } catch (error) {
    console.error('[jobs] follow-up run failed', error);
  } finally {
    running = false;
  }
}

/** Starts the scheduler. Safe to call once at server start. */
export function startFollowUpScheduler(intervalMs = 60_000) {
  if (timer) return;
  migrateLegacyReminderMarkers().catch((error) => console.error('[jobs] reminder marker migration failed', error));
  timer = setInterval(pass, intervalMs);
  timer.unref?.();
}

export function stopFollowUpScheduler() {
  if (timer) clearInterval(timer);
  timer = null;
}
