import { startAutomationScheduler, stopAutomationScheduler } from '../modules/automation/jobs/automation.jobs.js';
import { startPlatformScheduler, stopPlatformScheduler } from '../modules/platform/jobs/platform.jobs.js';
import { startBookingScheduler, stopBookingScheduler } from '../modules/bookings/jobs/bookings.jobs.js';
import { startCommunicationScheduler, stopCommunicationScheduler } from '../modules/communications/jobs/communications.jobs.js';
import { startFollowUpScheduler, stopFollowUpScheduler } from '../modules/follow-ups/jobs/follow-ups.jobs.js';
import { startPaymentScheduler, stopPaymentScheduler } from '../modules/payments/jobs/payments.jobs.js';
import { startSiteVisitScheduler, stopSiteVisitScheduler } from '../modules/site-visits/jobs/site-visits.jobs.js';

/**
 * Shared job bootstrap: called once from server.js.
 * Each module owns its job in `modules/<name>/jobs/`; register it here.
 */
export function startJobs({ intervalMs }) {
  startFollowUpScheduler(intervalMs); // follow-up reminders + overdue alerts
  startBookingScheduler(intervalMs); // expires reservations whose hold has ended
  startPaymentScheduler(intervalMs); // flags overdue instalments
  startSiteVisitScheduler(intervalMs); // reminds agents an hour before a visit
  startCommunicationScheduler(intervalMs); // retries messages the provider could not take yet
  startPlatformScheduler(); // enforces the Super Admin's retention controls (audit, deleted files)
  startAutomationScheduler(intervalMs); // runs queued automation rules, finds uncontacted leads, refreshes lead scores
}

/** Stops every scheduler so no job starts while the server is shutting down. */
export function stopJobs() {
  stopFollowUpScheduler();
  stopBookingScheduler();
  stopPaymentScheduler();
  stopSiteVisitScheduler();
  stopCommunicationScheduler();
  stopAutomationScheduler();
  stopPlatformScheduler();
}
