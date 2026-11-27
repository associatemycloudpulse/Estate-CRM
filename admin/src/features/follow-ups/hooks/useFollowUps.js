import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { followUpsApi } from '@/features/follow-ups/api/follow-ups.api';

export const followUpKeys = {
  all: ['follow-ups'],
  list: (params) => ['follow-ups', 'list', params],
  counts: ['follow-ups', 'counts'],
  calendar: (params) => ['follow-ups', 'calendar', params],
  detail: (id) => ['follow-ups', 'detail', id],
  assignees: (leadId) => ['follow-ups', 'assignees', leadId ?? null],
  history: (id) => ['follow-ups', 'history', id],
  reminders: (id) => ['follow-ups', 'reminders', id],
};

export function useFollowUps(params, options = {}) {
  return useQuery({
    queryKey: followUpKeys.list(params),
    queryFn: () => followUpsApi.list(params),
    placeholderData: keepPreviousData,
    ...options,
  });
}

export function useFollowUpCounts(options = {}) {
  return useQuery({ queryKey: followUpKeys.counts, queryFn: followUpsApi.counts, ...options });
}

/** Tasks in a date range plus a per-day summary (company timezone). */
export function useFollowUpCalendar(params, options = {}) {
  return useQuery({
    queryKey: followUpKeys.calendar(params),
    queryFn: () => followUpsApi.calendar(params),
    placeholderData: keepPreviousData,
    ...options,
  });
}

/** The people a task can be given to, and who gets it by default (for `leadId`, when given). */
export const assigneesQuery = (leadId) => ({
  queryKey: followUpKeys.assignees(leadId),
  queryFn: () => followUpsApi.assignees(leadId ? { leadId } : {}),
  staleTime: 30_000,
});

export function useAssignees(leadId, options = {}) {
  return useQuery({ ...assigneesQuery(leadId), ...options });
}

export function useFollowUp(id) {
  return useQuery({ queryKey: followUpKeys.detail(id), queryFn: () => followUpsApi.get(id), enabled: Boolean(id) });
}

export function useFollowUpHistory(id) {
  return useQuery({ queryKey: followUpKeys.history(id), queryFn: () => followUpsApi.history(id), enabled: Boolean(id) });
}

export function useFollowUpReminders(id) {
  return useQuery({ queryKey: followUpKeys.reminders(id), queryFn: () => followUpsApi.reminders(id), enabled: Boolean(id) });
}

/** A follow-up change also moves lead.nextFollowUpAt, the timeline, the dashboard and the task's own history. */
function useInvalidate() {
  const qc = useQueryClient();
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: followUpKeys.all }),
      qc.invalidateQueries({ queryKey: ['leads'] }),
      qc.invalidateQueries({ queryKey: ['dashboard'] }),
    ]);
}

function useAction(fn) {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: fn, onSuccess: invalidate });
}

export const useCreateFollowUp = () => useAction(followUpsApi.create);
export const useUpdateFollowUp = () => useAction(({ id, body }) => followUpsApi.update(id, body));
export const useRescheduleFollowUp = () => useAction(({ id, body }) => followUpsApi.reschedule(id, body));
export const useStartFollowUp = () => useAction((id) => followUpsApi.start(id));
export const useCompleteFollowUp = () => useAction(({ id, body }) => followUpsApi.complete(id, body));
export const useUpdateFollowUpOutcome = () => useAction(({ id, body }) => followUpsApi.updateOutcome(id, body));
/** `variables` is the id, or `{ id, reason }`. */
export const useCancelFollowUp = () =>
  useAction((vars) => (typeof vars === 'object' ? followUpsApi.cancel(vars.id, vars.reason ? { reason: vars.reason } : {}) : followUpsApi.cancel(vars)));
export const useAddFollowUpNote = () => useAction(({ id, text }) => followUpsApi.addNote(id, { text }));
export const useUpdateFollowUpNote = () => useAction(({ id, noteId, text }) => followUpsApi.updateNote(id, noteId, { text }));
export const useDeleteFollowUpNote = () => useAction(({ id, noteId }) => followUpsApi.deleteNote(id, noteId));
