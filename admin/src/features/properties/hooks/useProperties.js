import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { propertiesApi } from '@/features/properties/api/properties.api';

export const propertyKeys = {
  all: ['properties'],
  list: (params) => ['properties', 'list', params],
  summary: (params) => ['properties', 'summary', params],
  available: (params) => ['properties', 'available', params],
  detail: (id) => ['properties', 'detail', id],
};

export function useProperties(params, options = {}) {
  return useQuery({ queryKey: propertyKeys.list(params), queryFn: () => propertiesApi.list(params), placeholderData: keepPreviousData, ...options });
}

export function useInventorySummary(params, options = {}) {
  return useQuery({ queryKey: propertyKeys.summary(params), queryFn: () => propertiesApi.summary(params), ...options });
}

/** Bookable units for a picker. Only fetches once there is something to search or a project is chosen. */
export function useAvailableProperties(params, options = {}) {
  return useQuery({ queryKey: propertyKeys.available(params), queryFn: () => propertiesApi.available(params), ...options });
}

export function useProperty(id) {
  return useQuery({ queryKey: propertyKeys.detail(id), queryFn: () => propertiesApi.get(id), enabled: Boolean(id) });
}

function useInvalidate() {
  const qc = useQueryClient();
  return () => Promise.all([qc.invalidateQueries({ queryKey: propertyKeys.all }), qc.invalidateQueries({ queryKey: ['projects'] })]);
}

export function useCreateProperty() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: propertiesApi.create, onSuccess: invalidate });
}

export function useUpdateProperty() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: ({ id, body }) => propertiesApi.update(id, body), onSuccess: invalidate });
}

/** Every price a unit has had (PropertyPriceHistory), newest first. Refreshes after a price change like the rest of the inventory. */
export function usePriceHistory(id, options = {}) {
  return useQuery({ queryKey: [...propertyKeys.detail(id), 'price-history'], queryFn: () => propertiesApi.priceHistory(id), enabled: Boolean(id), ...options });
}

/** Every availability change of a unit, each linked to the booking behind it. Refreshes with the rest of the inventory. */
export function useStatusHistory(id, options = {}) {
  return useQuery({ queryKey: [...propertyKeys.detail(id), 'status-history'], queryFn: () => propertiesApi.statusHistory(id), enabled: Boolean(id), ...options });
}

export function useChangePrice() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: ({ id, body }) => propertiesApi.changePrice(id, body), onSuccess: invalidate });
}

export function useSetPropertyStatus() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: ({ id, body }) => propertiesApi.setStatus(id, body), onSuccess: invalidate });
}

export function useArchiveProperty() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: (id) => propertiesApi.archive(id), onSuccess: invalidate });
}

export function useRestoreProperty() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: (id) => propertiesApi.restore(id), onSuccess: invalidate });
}
