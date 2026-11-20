import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { siteVisitsApi } from '@/features/site-visits/api/site-visits.api';

export const visitKeys = {
  all: ['site-visits'],
  list: (params) => ['site-visits', 'list', params],
  calendar: (params) => ['site-visits', 'calendar', params],
  schedule: (params) => ['site-visits', 'schedule', params],
  detail: (id) => ['site-visits', 'detail', id],
  history: (id) => ['site-visits', 'history', id],
};

export function useSiteVisits(params, options = {}) {
  return useQuery({ queryKey: visitKeys.list(params), queryFn: () => siteVisitsApi.list(params), placeholderData: keepPreviousData, ...options });
}

/** Visits in a date range with a per-day summary (the calendar views). */
export function useVisitCalendar(params, options = {}) {
  return useQuery({ queryKey: visitKeys.calendar(params), queryFn: () => siteVisitsApi.calendar(params), placeholderData: keepPreviousData, ...options });
}

/** The same range grouped by agent. */
export function useAgentSchedule(params, options = {}) {
  return useQuery({ queryKey: visitKeys.schedule(params), queryFn: () => siteVisitsApi.schedule(params), placeholderData: keepPreviousData, ...options });
}

export const useVisit = (id) => useQuery({ queryKey: visitKeys.detail(id), queryFn: () => siteVisitsApi.get(id), enabled: Boolean(id) });
export const useVisitHistory = (id) => useQuery({ queryKey: visitKeys.history(id), queryFn: () => siteVisitsApi.history(id), enabled: Boolean(id) });

/** A visit also moves the lead's stage, its timeline and any follow-up created on completion. */
function useInvalidate() {
  const qc = useQueryClient();
  return () => Promise.all(['site-visits', 'leads', 'follow-ups', 'dashboard'].map((key) => qc.invalidateQueries({ queryKey: [key] })));
}

function useAction(fn) {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: fn, onSuccess: invalidate });
}

export const useCreateVisit = () => useAction(siteVisitsApi.create);
export const useUpdateVisit = () => useAction(({ id, body }) => siteVisitsApi.update(id, body));
export const useSaveVisitFeedback = () => useAction(({ id, body }) => siteVisitsApi.saveFeedback(id, body));
export const useConfirmVisit = () => useAction((id) => siteVisitsApi.confirm(id));
export const useRescheduleVisit = () => useAction(({ id, body }) => siteVisitsApi.reschedule(id, body));
export const useCancelVisit = () => useAction(({ id, reason }) => siteVisitsApi.cancel(id, reason));
export const useNoShowVisit = () => useAction((id) => siteVisitsApi.noShow(id));
export const useCompleteVisit = () => useAction(({ id, body }) => siteVisitsApi.complete(id, body));
