import { defaultDueInput, isBefore, joinDateTime, splitDateTime, todayInput } from '@/features/follow-ups/followUpFormat';

/** Kinds of task that are about a person, so they must be linked to a lead. A general task may stand alone. */
export const NEEDS_LEAD = new Set(['call', 'whatsapp', 'email', 'meeting', 'site_visit']);

/** Starting values of the task form, from an existing task (edit) or a blank one (create). */
export function initialValues(followUp) {
  const fallback = defaultDueInput(); // tomorrow 10:00, as a local "YYYY-MM-DDTHH:mm"
  const due = followUp ? splitDateTime(followUp.dueAt) : { date: fallback.slice(0, 10), time: fallback.slice(11, 16) };
  return {
    type: followUp?.type ?? 'call',
    title: followUp?.title ?? '',
    date: due.date,
    time: due.time,
    priority: followUp?.priority ?? 'normal',
    reminderMinutesBefore: followUp ? String(followUp.reminderMinutesBefore ?? 30) : '',
    ownerId: followUp?.ownerId ?? '',
    description: followUp?.description ?? '',
  };
}

/** Field errors for the form; an empty object means it can be sent. */
export function validate(values, { mode, lead, followUp }) {
  const found = {};
  if (mode === 'create' && NEEDS_LEAD.has(values.type) && !lead) found.leadId = 'Choose the lead this is about';
  const saved = followUp ? splitDateTime(followUp.dueAt).date : ''; // an overdue task may keep its date
  if (!joinDateTime(values.date, values.time)) found.dueAt = 'Choose a date and a time';
  else if (values.date !== saved && isBefore(values.date, todayInput())) found.dueAt = 'The date cannot be in the past';
  if (values.title.trim() && values.title.trim().length < 2) found.title = 'Enter at least 2 characters';
  return found;
}

/** The API body: only what the person filled in, in the shape the server expects. */
export function buildBody(values, { mode, followUp, lead }) {
  const reminder = values.reminderMinutesBefore === '' ? undefined : Number(values.reminderMinutesBefore);
  const base = { type: values.type, priority: values.priority, dueAt: joinDateTime(values.date, values.time) };
  if (reminder !== undefined) base.reminderMinutesBefore = reminder;
  if (mode === 'create') {
    return {
      ...base,
      ...(values.title.trim() ? { title: values.title.trim() } : {}),
      ...(values.description.trim() ? { description: values.description.trim() } : {}),
      ...(lead ? { leadId: lead.id } : {}),
      ...(values.ownerId ? { ownerId: values.ownerId } : {}),
    };
  }
  const body = { ...base, title: values.title.trim() || followUp.title, description: values.description.trim() };
  if (values.ownerId && values.ownerId !== followUp.ownerId) body.ownerId = values.ownerId;
  return body;
}
