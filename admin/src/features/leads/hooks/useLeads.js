import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { agentKeys } from '@/features/agents/hooks/useAgents';
import { leadsApi } from '@/features/leads/api/leads.api';
import { moveLeadInBoard, rememberOwnMove, rememberOwnPriority } from '@/features/leads/pipelineBoard';

export const leadKeys = {
  all: ['leads'],
  list: (params) => ['leads', 'list', params],
  detail: (id) => ['leads', 'detail', id],
  activities: (id, params) => ['leads', 'activities', id, params],
  duplicates: (id) => ['leads', 'duplicates', id],
  assignments: (id) => ['leads', 'assignments', id],
  pipeline: (params) => ['leads', 'pipeline', params],
  tags: ['leads', 'tags'],
  userOptions: ['leads', 'user-options'],
  assignmentOptions: ['leads', 'assignment-options'],
};

export function useLeads(params) {
  return useQuery({
    queryKey: leadKeys.list(params),
    queryFn: () => leadsApi.list(params),
    placeholderData: keepPreviousData,
  });
}

export function useLead(id) {
  return useQuery({ queryKey: leadKeys.detail(id), queryFn: () => leadsApi.get(id), enabled: Boolean(id) });
}

export function useLeadActivities(id, params = { page: 1, limit: 20 }, options = {}) {
  return useQuery({
    queryKey: leadKeys.activities(id, params),
    queryFn: () => leadsApi.activities(id, params),
    enabled: Boolean(id) && options.enabled !== false,
  });
}

export function useLeadDuplicates(id) {
  return useQuery({ queryKey: leadKeys.duplicates(id), queryFn: () => leadsApi.duplicates(id), enabled: Boolean(id) });
}

export function useLeadAssignments(id) {
  return useQuery({ queryKey: leadKeys.assignments(id), queryFn: () => leadsApi.assignments(id), enabled: Boolean(id) });
}

export function useLeadAttachments(id) {
  return useQuery({ queryKey: ['leads', 'attachments', id], queryFn: () => leadsApi.attachments(id), enabled: Boolean(id) });
}

export function useTagSuggestions(enabled = true) {
  return useQuery({ queryKey: leadKeys.tags, queryFn: leadsApi.tags, enabled, staleTime: 60_000 });
}

export function usePipelineBoard(params) {
  return useQuery({
    queryKey: leadKeys.pipeline(params),
    queryFn: () => leadsApi.pipeline(params),
    placeholderData: keepPreviousData,
  });
}

/** Active users for the owner picker. Only fetched when `enabled` (needs lead:assign / user access). */
export function useUserOptions(enabled = true) {
  return useQuery({ queryKey: leadKeys.userOptions, queryFn: leadsApi.userOptions, enabled, staleTime: 60_000 });
}

/** Active teams and the people who can be given a lead (needs lead:assign). */
export function useAssignmentOptions(enabled = true) {
  return useQuery({ queryKey: leadKeys.assignmentOptions, queryFn: leadsApi.assignmentOptions, enabled, staleTime: 60_000 });
}

/** Acquisition campaigns of one lead source (for the new-lead form). Nothing is fetched until a source is chosen. */
export function useLeadCampaigns(sourceId) {
  return useQuery({
    queryKey: ['leads', 'campaigns', sourceId],
    queryFn: () => leadsApi.campaigns({ sourceId, status: 'active' }),
    enabled: Boolean(sourceId),
    staleTime: 60_000,
  });
}

/** Every acquisition campaign, for the Ad Sources screen. `params`: { status, sourceId, q }. */
export function useLeadCampaignList(params) {
  return useQuery({ queryKey: ['leads', 'campaigns', 'manage', params], queryFn: () => leadsApi.campaigns(params), placeholderData: keepPreviousData });
}

/** Refreshes the screen above and the campaign choices on the lead form. */
function useCampaignMutation(mutationFn) {
  const qc = useQueryClient();
  return useMutation({ mutationFn, onSuccess: () => qc.invalidateQueries({ queryKey: ['leads', 'campaigns'] }) });
}

export const useCreateLeadCampaign = () => useCampaignMutation((body) => leadsApi.createCampaign(body));
export const useUpdateLeadCampaign = () => useCampaignMutation(({ id, body }) => leadsApi.updateCampaign(id, body));

export function useLeadMerges(id) {
  return useQuery({ queryKey: ['leads', 'merges', id], queryFn: () => leadsApi.merges(id), enabled: Boolean(id) });
}

export function useUpdateNote() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: ({ id, noteId, text }) => leadsApi.updateNote(id, noteId, { text }), onSuccess: invalidate });
}

function useInvalidate() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: leadKeys.all });
}

export function useCreateLead() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: leadsApi.create, onSuccess: invalidate });
}

export function useUpdateLead() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: ({ id, body }) => leadsApi.update(id, body), onSuccess: invalidate });
}

/**
 * Changes only the lead temperature. The lead page shows the new value at once and puts the old one back if the server
 * refuses. Only the lead and its timeline are read again; other lead data is marked stale and reloads when next opened.
 */
export function useChangeLeadPriority() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, priority }) => leadsApi.update(id, { priority }),
    onMutate: async ({ id, priority }) => {
      rememberOwnPriority(id);
      await qc.cancelQueries({ queryKey: leadKeys.detail(id) }); // an answer already on its way must not undo the change
      const previous = qc.getQueryData(leadKeys.detail(id));
      qc.setQueryData(leadKeys.detail(id), (old) => old && { ...old, data: { ...old.data, priority } });
      return { previous };
    },
    onError: (error, { id }, context) => qc.setQueryData(leadKeys.detail(id), context?.previous),
    // Nothing is returned, so the form is free again as soon as the save answers, not after the reloads.
    onSettled: (data, error, { id }) => {
      qc.invalidateQueries({ queryKey: leadKeys.all, refetchType: 'none' });
      qc.invalidateQueries({ queryKey: leadKeys.detail(id) });
      qc.invalidateQueries({ queryKey: ['leads', 'activities', id] });
    },
  });
}

/** Record or withdraw WhatsApp / email consent: `{ id, body: { channel, status, source, note } }`. */
export function useUpdateLeadConsent() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: ({ id, body }) => leadsApi.updateConsent(id, body), onSuccess: invalidate });
}

/** Every stage change of a lead (who, when, from, to, how long). Refreshed after any lead change. */
export function useLeadStageHistory(id) {
  return useQuery({ queryKey: ['leads', 'stage-history', id], queryFn: () => leadsApi.stageHistory(id), enabled: Boolean(id) });
}

/**
 * Moves a lead to another stage. The pipeline board is updated at once (optimistic), the server confirms in the
 * background, and the board is put back exactly as it was if the server refuses the move.
 */
export function useChangeLeadStage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }) => leadsApi.changeStage(id, body),
    onMutate: async ({ id, body }) => {
      rememberOwnMove(id);
      await qc.cancelQueries({ queryKey: ['leads', 'pipeline'] }); // an answer already on its way must not overwrite the move
      const previous = qc.getQueriesData({ queryKey: ['leads', 'pipeline'] });
      for (const [key, board] of previous) qc.setQueryData(key, moveLeadInBoard(board, id, body.stageKey));
      return { previous };
    },
    onError: (error, variables, context) => {
      for (const [key, board] of context?.previous ?? []) qc.setQueryData(key, board);
    },
    // Settle with the server (lists, detail pages). The board is NOT reloaded after a successful move: it already shows the
    // result, and is marked stale so it refreshes the next time it is opened. After a refusal it is reloaded.
    onSettled: (data, error) =>
      qc.invalidateQueries({
        queryKey: leadKeys.all,
        predicate: (query) => (error ? true : query.queryKey[1] !== 'pipeline'),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['leads', 'pipeline'], refetchType: 'none' }),
  });
}

export function useArchiveLead() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: (id) => leadsApi.archive(id), onSuccess: invalidate });
}

export function useRestoreLead() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: (id) => leadsApi.restore(id), onSuccess: invalidate });
}

/** Archive, restore, change stage or temperature for many leads. Resolves with { succeeded, failed }. */
export function useBulkUpdateLeads() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: (body) => leadsApi.bulkUpdate(body), onSuccess: invalidate });
}

export function useDeleteLead() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: (id) => leadsApi.remove(id), onSuccess: invalidate });
}

export function useUploadAttachment() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: ({ id, file }) => leadsApi.uploadAttachment(id, file), onSuccess: invalidate });
}

export function useDeleteAttachment() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ id, attachmentId }) => leadsApi.deleteAttachment(id, attachmentId),
    onSuccess: invalidate,
  });
}

export function useImportLeads() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ file, dryRun, duplicates }) => leadsApi.importLeads(file, { dryRun, duplicates }),
    onSuccess: (res, vars) => (vars.dryRun ? undefined : invalidate()),
  });
}

export function useAddNote() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: ({ id, body }) => leadsApi.addNote(id, body), onSuccess: invalidate });
}

export function useDeleteNote() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: ({ id, noteId }) => leadsApi.deleteNote(id, noteId), onSuccess: invalidate });
}

export function useMergeLead() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: ({ id, sourceId }) => leadsApi.merge(id, sourceId), onSuccess: invalidate });
}

export function useDismissDuplicate() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: (id) => leadsApi.dismissDuplicate(id), onSuccess: invalidate });
}

function useInvalidateAfterAssign() {
  const qc = useQueryClient();
  const invalidateLeads = useInvalidate();
  return () => {
    invalidateLeads();
    // Open-lead counts live on the agents workload view; refresh them with the lead list.
    qc.invalidateQueries({ queryKey: agentKeys.all });
  };
}

export function useAssignLead() {
  const invalidate = useInvalidateAfterAssign();
  return useMutation({ mutationFn: ({ id, body }) => leadsApi.assign(id, body), onSuccess: invalidate });
}

export function useBulkAssign() {
  const invalidate = useInvalidateAfterAssign();
  return useMutation({ mutationFn: (body) => leadsApi.bulkAssign(body), onSuccess: invalidate });
}
