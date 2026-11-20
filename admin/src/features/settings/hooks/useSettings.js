import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { settingsApi } from '@/features/settings/api/settings.api';

export const settingsKeys = {
  all: ['settings'],
  detail: ['settings', 'detail'],
  lookups: ['settings', 'lookups'],
  sources: ['settings', 'sources'],
};

export function useSettings(options = {}) {
  return useQuery({ queryKey: settingsKeys.detail, queryFn: settingsApi.get, ...options });
}

/** Active stages, lost reasons and sources for lead screens. Cached for a few minutes. */
export function useLookups(options = {}) {
  return useQuery({ queryKey: settingsKeys.lookups, queryFn: settingsApi.lookups, staleTime: 5 * 60_000, ...options });
}

export const settingsExtraKeys = { branches: ['settings', 'branches'], crmOptions: ['settings', 'crm-options'], customFields: ['settings', 'custom-fields'], files: (p) => ['settings', 'files', p], storage: ['settings', 'storage'], logo: ['settings', 'logo'], limits: ['settings', 'limits'] };

export function useSources(options = {}) {
  return useQuery({ queryKey: settingsKeys.sources, queryFn: settingsApi.listSources, ...options });
}

/** Any settings change can alter lookups, sources and the settings screen itself. */
function useInvalidate() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: settingsKeys.all });
}

export function useUpdateSettings() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: settingsApi.update, onSuccess: invalidate });
}

export function useUpdateStages() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: settingsApi.updateStages, onSuccess: invalidate });
}

/** Deleting a stage moves its leads, so lead screens refresh too. */
export function useDeleteStage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ key, migrateToKey }) => settingsApi.deleteStage(key, migrateToKey),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: settingsKeys.all });
      qc.invalidateQueries({ queryKey: ['leads'] });
    },
  });
}

export function useUpdateLostReasons() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: settingsApi.updateLostReasons, onSuccess: invalidate });
}

export function useCreateSource() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: settingsApi.createSource, onSuccess: invalidate });
}

export function useUpdateSource() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: ({ id, body }) => settingsApi.updateSource(id, body), onSuccess: invalidate });
}

export function useDeleteSource() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: settingsApi.removeSource, onSuccess: invalidate });
}

/* ------------------------------------------- branches, CRM options, files (Part 17) */

const invalidateSettings = (qc) => qc.invalidateQueries({ queryKey: settingsKeys.all });

export const useBranches = (options = {}) => useQuery({ queryKey: settingsExtraKeys.branches, queryFn: settingsApi.branches, ...options });

function useSettingsMutation(fn) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => invalidateSettings(qc) });
}

export const useCreateBranch = () => useSettingsMutation(settingsApi.createBranch);
export const useUpdateBranch = () => useSettingsMutation(({ id, body }) => settingsApi.updateBranch(id, body));
export const useDeleteBranch = () => useSettingsMutation(settingsApi.deleteBranch);

export const useCrmOptions = () => useQuery({ queryKey: settingsExtraKeys.crmOptions, queryFn: settingsApi.crmOptions });
export const useSaveCrmOptions = () => useSettingsMutation(({ kind, items }) => settingsApi.saveCrmOptions(kind, items));
export const useCustomFields = () => useQuery({ queryKey: settingsExtraKeys.customFields, queryFn: settingsApi.customFields });
export const useSaveCustomFields = () => useSettingsMutation(settingsApi.saveCustomFields);

export const usePlatformLimits = () => useQuery({ queryKey: settingsExtraKeys.limits, queryFn: settingsApi.platformLimits, staleTime: 5 * 60_000 });
export const useStorageSummary = () => useQuery({ queryKey: settingsExtraKeys.storage, queryFn: settingsApi.storageSummary });
export const useFiles = (params) => useQuery({ queryKey: settingsExtraKeys.files(params), queryFn: () => settingsApi.files(params) });

/** The logo as a blob URL (or null). Missing logo is a successful null — cached until upload/remove. */
export function useCompanyLogo() {
  return useQuery({
    queryKey: settingsExtraKeys.logo,
    queryFn: async () => {
      const blob = await settingsApi.logoBlob();
      return blob ? URL.createObjectURL(blob) : null;
    },
    staleTime: Infinity,
    gcTime: 60 * 60_000,
    refetchOnMount: false,
    refetchOnReconnect: false,
    retry: false,
  });
}

export function useLogoActions() {
  const qc = useQueryClient();
  const done = () => Promise.all([qc.invalidateQueries({ queryKey: settingsExtraKeys.logo }), invalidateSettings(qc)]);
  return {
    upload: useMutation({ mutationFn: settingsApi.uploadLogo, onSuccess: done }),
    remove: useMutation({ mutationFn: settingsApi.removeLogo, onSuccess: done }),
  };
}

export const useConsentHistory = (leadId) => useQuery({ queryKey: ['leads', 'consent-history', leadId], queryFn: () => settingsApi.consentHistory(leadId), enabled: Boolean(leadId) });
