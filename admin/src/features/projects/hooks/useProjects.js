import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { projectsApi } from '@/features/projects/api/projects.api';

export const projectKeys = {
  all: ['projects'],
  list: (params) => ['projects', 'list', params],
  detail: (id) => ['projects', 'detail', id],
  options: ['projects', 'options'],
};

export function useProjects(params) {
  return useQuery({ queryKey: projectKeys.list(params), queryFn: () => projectsApi.list(params), placeholderData: keepPreviousData });
}

export function useProject(id) {
  return useQuery({ queryKey: projectKeys.detail(id), queryFn: () => projectsApi.get(id), enabled: Boolean(id) });
}

export function useProjectOptions(enabled = true) {
  return useQuery({ queryKey: projectKeys.options, queryFn: projectsApi.options, enabled, staleTime: 60_000 });
}

/** Unit counts on a project come from the inventory, so property changes refresh these too. */
function useInvalidate() {
  const qc = useQueryClient();
  return () => Promise.all([qc.invalidateQueries({ queryKey: projectKeys.all }), qc.invalidateQueries({ queryKey: ['properties'] })]);
}

export function useCreateProject() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: projectsApi.create, onSuccess: invalidate });
}

export function useUpdateProject() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: ({ id, body }) => projectsApi.update(id, body), onSuccess: invalidate });
}

export function useArchiveProject() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: (id) => projectsApi.archive(id), onSuccess: invalidate });
}

export function useRestoreProject() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: (id) => projectsApi.restore(id), onSuccess: invalidate });
}
