import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { communicationsApi } from '@/features/communications/api/communications.api';
import { leadKeys } from '@/features/leads/hooks/useLeads';

export const commKeys = {
  all: ['communications'],
  inbox: ['communications', 'inbox'],
  inboxList: (params) => ['communications', 'inbox', params],
  messages: (leadId) => ['communications', 'messages', leadId],
  templates: (params) => ['communications', 'templates', params],
};

/** Live updates come over the socket (communication:changed). This slower re-check is only a safety net for when the
 *  connection is down, so a reply is never missed for long. */
const POLL_MS = 60_000;

export function useInbox(params = {}, options = {}) {
  return useQuery({ queryKey: commKeys.inboxList(params), queryFn: () => communicationsApi.inbox(params), placeholderData: keepPreviousData, refetchInterval: POLL_MS, ...options });
}

export function useMessages(leadId, options = {}) {
  return useQuery({
    queryKey: commKeys.messages(leadId),
    queryFn: () => communicationsApi.messages({ leadId, limit: 50 }),
    enabled: Boolean(leadId),
    refetchInterval: POLL_MS,
    ...options,
  });
}

export function useTemplates(params, options = {}) {
  return useQuery({ queryKey: commKeys.templates(params), queryFn: () => communicationsApi.templates(params), ...options });
}

/** A sent message also lands on the lead's timeline and changes its last-contacted time. */
export function useSendMessage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ leadId, body }) => communicationsApi.send(leadId, body),
    // A failed send (502) is still stored as a "failed" message, so the history is refreshed either way.
    onSettled: () => Promise.all([qc.invalidateQueries({ queryKey: commKeys.all }), qc.invalidateQueries({ queryKey: leadKeys.all })]),
  });
}

export function useMarkRead() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (leadId) => communicationsApi.markRead(leadId), onSuccess: () => qc.invalidateQueries({ queryKey: commKeys.inbox }) });
}

function useTemplateAction(fn) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => qc.invalidateQueries({ queryKey: ['communications', 'templates'] }) });
}

export const useCreateTemplate = () => useTemplateAction((body) => communicationsApi.createTemplate(body));
export const useUpdateTemplate = () => useTemplateAction(({ id, body }) => communicationsApi.updateTemplate(id, body));
export const useDeleteTemplate = () => useTemplateAction((id) => communicationsApi.deleteTemplate(id));
export const useCheckTemplateStatus = () => useTemplateAction((id) => communicationsApi.checkTemplateStatus(id));

/** Sends a failed message again on the same record. Like a new send, it also changes the lead's timeline and last contact. */
export function useResendMessage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id) => communicationsApi.resend(id),
    onSettled: () => Promise.all([qc.invalidateQueries({ queryKey: commKeys.all }), qc.invalidateQueries({ queryKey: leadKeys.all })]),
  });
}

/** Emails from people who are not leads yet, waiting for someone to link them to a lead or dismiss them. */
export function useUnmatched(enabled = true) {
  return useQuery({ queryKey: ['communications', 'unmatched'], queryFn: communicationsApi.unmatched, enabled, refetchInterval: POLL_MS });
}

export function useResolveUnmatched() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, leadId }) => (leadId ? communicationsApi.linkUnmatched(id, leadId) : communicationsApi.dismissUnmatched(id)),
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: commKeys.all }), qc.invalidateQueries({ queryKey: leadKeys.all })]),
  });
}

/** Moves a conversation onto another lead: both leads' threads, the inbox and the lead pages change. */
export function useRelinkConversation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ leadId, targetLeadId }) => communicationsApi.relink(leadId, targetLeadId),
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: commKeys.all }), qc.invalidateQueries({ queryKey: leadKeys.all })]),
  });
}

/**
 * Marks a conversation open, pending or resolved. The new status shows at once and a refused change is put back. The inbox
 * is re-read in the background, so the list and its filters stay true without anything waiting for it.
 */
export function useSetConversationStatus() {
  const qc = useQueryClient();
  const patch = (leadId, status) =>
    qc.setQueriesData({ queryKey: commKeys.inbox }, (cached) => (cached ? { ...cached, data: cached.data.map((r) => (r.leadId === leadId ? { ...r, status } : r)) } : cached));
  return useMutation({
    mutationFn: ({ leadId, status }) => communicationsApi.setStatus(leadId, status),
    onMutate: async ({ leadId, status }) => {
      await qc.cancelQueries({ queryKey: commKeys.inbox });
      const before = qc
        .getQueriesData({ queryKey: commKeys.inbox })
        .flatMap(([, cached]) => cached?.data ?? [])
        .find((r) => r.leadId === leadId)?.status;
      patch(leadId, status);
      return { before };
    },
    onError: (_error, { leadId }, context) => {
      if (context?.before) patch(leadId, context.before);
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: commKeys.inbox });
    },
  });
}
