import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { bookingsApi } from '@/features/bookings/api/bookings.api';

export const bookingKeys = {
  all: ['bookings'],
  list: (params) => ['bookings', 'list', params],
  summary: ['bookings', 'summary'],
  detail: (id) => ['bookings', 'detail', id],
  payments: (id) => ['bookings', 'payments', id],
};

export function useBookings(params, options = {}) {
  return useQuery({ queryKey: bookingKeys.list(params), queryFn: () => bookingsApi.list(params), placeholderData: keepPreviousData, ...options });
}

export function useBookingSummary(options = {}) {
  return useQuery({ queryKey: bookingKeys.summary, queryFn: bookingsApi.summary, ...options });
}

export function useBooking(id) {
  return useQuery({ queryKey: bookingKeys.detail(id), queryFn: () => bookingsApi.get(id), enabled: Boolean(id) });
}

export const useBookingHistory = (id) => useQuery({ queryKey: ['bookings', 'history', id], queryFn: () => bookingsApi.history(id), enabled: Boolean(id) });

export function useBookingPayments(id, options = {}) {
  return useQuery({ queryKey: bookingKeys.payments(id), queryFn: () => bookingsApi.payments(id), enabled: Boolean(id), ...options });
}

/**
 * A booking change moves the unit's availability, the lead's stage, its timeline, the instalments and the
 * dashboard, so all of those refresh together.
 */
function useInvalidate() {
  const qc = useQueryClient();
  return () =>
    Promise.all(['bookings', 'payments', 'properties', 'projects', 'leads', 'dashboard'].map((key) => qc.invalidateQueries({ queryKey: [key] })));
}

function useAction(fn) {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: fn, onSuccess: invalidate });
}

export const useCreateBooking = () => useAction(bookingsApi.create);
export const useUpdateBooking = () => useAction(({ id, body }) => bookingsApi.update(id, body));
export const useApproveDiscount = () => useAction((id) => bookingsApi.approveDiscount(id));
export const useExtendBooking = () => useAction(({ id, hours }) => bookingsApi.extend(id, hours));
export const useConfirmBooking = () => useAction((id) => bookingsApi.confirm(id));
export const useCancelBooking = () => useAction(({ id, reason }) => bookingsApi.cancel(id, reason));
export const useRequestCancellation = () => useAction(({ id, body }) => bookingsApi.requestCancellation(id, body));
export const useApproveCancellation = () => useAction((id) => bookingsApi.approveCancellation(id));
export const useRejectCancellation = () => useAction(({ id, reason }) => bookingsApi.rejectCancellation(id, reason));
export const useUpdateVerification = () => useAction(({ id, body }) => bookingsApi.verification(id, body));
export const useAdvanceDealStage = () => useAction(({ id, dealStage }) => bookingsApi.dealStage(id, dealStage));
export const useAddInstalment = () => useAction(({ id, body }) => bookingsApi.addInstalment(id, body));
