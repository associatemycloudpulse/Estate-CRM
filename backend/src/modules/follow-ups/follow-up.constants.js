// Shared vocabulary of the follow-up / task module: types, priorities and outcomes.

/** `task` is the general follow-up: work that is not a call, message or meeting. */
export const FOLLOW_UP_TYPES = ['call', 'whatsapp', 'email', 'meeting', 'site_visit', 'task'];
export const FOLLOW_UP_STATUSES = ['pending', 'completed', 'cancelled'];
export const FOLLOW_UP_PRIORITIES = ['low', 'normal', 'high', 'urgent'];

/**
 * What happened when a task was done. `contact: true` means the outcome CONFIRMS that the agent really reached the
 * customer; only those outcomes update the lead's first/last contacted dates. An attempt that did not reach anyone
 * (no answer, busy, a message sent but not answered) is recorded as an attempt, never as contact.
 */
export const FOLLOW_UP_OUTCOMES = {
  connected: { label: 'Spoke to the customer', contact: true },
  interested: { label: 'Customer is interested', contact: true },
  not_interested: { label: 'Customer is not interested', contact: true },
  callback_requested: { label: 'Customer asked for a callback', contact: true },
  replied: { label: 'Customer replied', contact: true },
  meeting_held: { label: 'Meeting took place', contact: true },
  no_answer: { label: 'No answer', contact: false },
  busy: { label: 'Line was busy', contact: false },
  not_reachable: { label: 'Not reachable or switched off', contact: false },
  voicemail: { label: 'Left a voicemail', contact: false },
  wrong_number: { label: 'Wrong number', contact: false },
  message_sent: { label: 'Message sent, no reply yet', contact: false },
  meeting_missed: { label: 'Customer did not turn up', contact: false },
  done: { label: 'Done', contact: false },
  other: { label: 'Other', contact: false },
};
export const FOLLOW_UP_OUTCOME_CODES = Object.keys(FOLLOW_UP_OUTCOMES);

/** True when this outcome confirms the customer was actually reached. Unknown or missing codes never do. */
export const confirmsContact = (code) => Boolean(code && FOLLOW_UP_OUTCOMES[code]?.contact);

/** Task-history entry kinds. */
export const FOLLOW_UP_EVENT_TYPES = [
  'created',
  'updated',
  'rescheduled',
  'reassigned',
  'started',
  'completed',
  'outcome_updated',
  'cancelled',
  'note',
];

export const REMINDER_KINDS = ['reminder', 'overdue', 'escalation'];
export const REMINDER_STATUSES = ['pending', 'processing', 'sent', 'skipped', 'failed'];
