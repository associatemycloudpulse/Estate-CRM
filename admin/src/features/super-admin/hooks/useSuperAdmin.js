import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { superAdminApi } from '@/features/super-admin/api/superAdmin.api';

const KEY = ['super-admin'];

export const useSuperOverview = () => useQuery({ queryKey: [...KEY, 'overview'], queryFn: superAdminApi.overview });
export const useSuperModules = () => useQuery({ queryKey: [...KEY, 'modules'], queryFn: superAdminApi.modules, staleTime: 10 * 60_000 });
export const useSuperAdmins = () => useQuery({ queryKey: [...KEY, 'admins'], queryFn: superAdminApi.admins });
export const useSuperCompany = () => useQuery({ queryKey: [...KEY, 'company'], queryFn: superAdminApi.company });

/** Any control change can alter the overview, the admin list and the company, and the user lists too. */
function useRefresh() {
  const qc = useQueryClient();
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: KEY }),
      qc.invalidateQueries({ queryKey: ['users'] }),
      qc.invalidateQueries({ queryKey: ['agents'] }),
    ]);
}

export function useRestrictUser() {
  const refresh = useRefresh();
  return useMutation({ mutationFn: ({ id, body }) => superAdminApi.restrict(id, body), onSuccess: refresh });
}

export function useLiftRestrictions() {
  const refresh = useRefresh();
  return useMutation({ mutationFn: (id) => superAdminApi.lift(id), onSuccess: refresh });
}

export function useUpdateCompanyControls() {
  const refresh = useRefresh();
  return useMutation({ mutationFn: (body) => superAdminApi.updateCompany(body), onSuccess: refresh });
}
