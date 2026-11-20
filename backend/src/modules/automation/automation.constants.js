// Vocabulary of the automation module (docs/DATA_ARCHITECTURE.md §3.28-3.29). Everything a rule may use is listed here,
// so a rule can never reach a field, event or action that was not deliberately allowed.

/** Events a rule can start from. Every one resolves to a lead: the lead is the record an automation acts on. */
export const TRIGGER_EVENTS = [
  'lead.created',
  'lead.assigned',
  'lead.not_contacted',
  'follow_up.due',
  'follow_up.overdue',
  'site_visit.scheduled',
  'site_visit.completed',
  'lead.stage_changed',
  'booking.confirmed',
  'payment.overdue',
];

export const TRIGGER_LABELS = {
  'lead.created': 'New lead created',
  'lead.assigned': 'Lead assigned',
  'lead.not_contacted': 'Lead not contacted within time',
  'follow_up.due': 'Follow-up due',
  'follow_up.overdue': 'Follow-up overdue',
  'site_visit.scheduled': 'Site visit scheduled',
  'site_visit.completed': 'Site visit completed',
  'lead.stage_changed': 'Lead stage changed',
  'booking.confirmed': 'Booking confirmed',
  'payment.overdue': 'Payment overdue',
};

export const ACTION_TYPES = [
  'assign_agent',
  'create_follow_up',
  'notify_agent',
  'notify_manager',
  'send_whatsapp_template',
  'send_email_template',
  'create_escalation_task',
  'update_workflow_fields',
];

export const ACTION_LABELS = {
  assign_agent: 'Assign eligible agent',
  create_follow_up: 'Create follow-up',
  notify_agent: 'Notify agent',
  notify_manager: 'Notify manager',
  send_whatsapp_template: 'Send approved WhatsApp template',
  send_email_template: 'Send approved email template',
  create_escalation_task: 'Create escalation task',
  update_workflow_fields: 'Update workflow fields',
};

/**
 * Fields a condition may read: a snapshot of the lead plus `event.*` values. Business records that matter (money,
 * consent, ownership history) are deliberately absent.
 */
export const CONDITION_FIELDS = [
  'priority',
  'stageKey',
  'stageCategory',
  'sourceId',
  'hasOwner',
  'createdVia',
  'location.city',
  'requirement.purpose',
  'requirement.timeline',
  'score.category',
  'event.toStageKey',
  'event.fromStageKey',
];

export const CONDITION_OPERATORS = ['eq', 'ne', 'in', 'nin', 'exists'];

/**
 * The only lead fields an automation may change. Stage, owner, consent, money and contact details are not on this
 * list: those need a person's decision (a Won stage, for example, only ever comes from a confirmed booking).
 */
export const WORKFLOW_FIELDS = ['priority', 'tags'];

export const EXECUTION_STATUSES = ['queued', 'running', 'succeeded', 'partially_failed', 'failed', 'skipped'];
export const EXECUTION_MODES = ['live', 'test'];
export const ACTION_RESULT_STATUSES = ['done', 'skipped', 'failed', 'would_run', 'would_skip'];

export const MAX_EXECUTION_ATTEMPTS = 4;
export const MAX_ACTIONS_PER_RULE = 6;
