import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { rolesApi } from '@/features/roles/api/roles.api';

export const roleKeys = { all: ['roles'], catalogue: ['roles', 'catalogue'] };

export function useRoles(options = {}) {
  return useQuery({ queryKey: roleKeys.all, queryFn: rolesApi.list, ...options });
}

export function usePermissionCatalogue() {
  return useQuery({ queryKey: roleKeys.catalogue, queryFn: rolesApi.catalogue, staleTime: 5 * 60_000 });
}

function useInvalidate() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ['roles'] });
}

export function useCreateRole() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: rolesApi.create, onSuccess: invalidate });
}

export function useUpdateRole() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: ({ id, body }) => rolesApi.update(id, body), onSuccess: invalidate });
}

export function useDeleteRole() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: rolesApi.remove, onSuccess: invalidate });
}
