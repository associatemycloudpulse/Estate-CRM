// Housekeeping that enforces the Super Admin's platform controls. Runs about hourly; each task is safe to repeat.
import { purgeDeletedFiles } from '../../media/files.service.js';
import { purgeExpiredAudit } from '../platform.service.js';

let timer = null;
let running = false;
const EVERY_MS = 60 * 60_000;

export async function runPlatformJobs() {
  return { audit: await purgeExpiredAudit(), files: await purgeDeletedFiles() };
}

async function pass() {
  if (running) return;
  running = true;
  try {
    await runPlatformJobs();
  } catch (error) {
    console.error('[jobs] platform housekeeping failed', error);
  } finally {
    running = false;
  }
}

export function startPlatformScheduler() {
  if (timer) return;
  timer = setInterval(pass, EVERY_MS);
  timer.unref?.();
}

export function stopPlatformScheduler() {
  if (timer) clearInterval(timer);
  timer = null;
}
