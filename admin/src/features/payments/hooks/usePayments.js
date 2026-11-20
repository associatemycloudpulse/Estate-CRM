import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { paymentsApi } from '@/features/payments/api/payments.api';

export const paymentKeys = {
  all: ['payments'],
  list: (params) => ['payments', 'list', params],
  summary: ['payments', 'summary'],
};

export function usePayments(params, options = {}) {
  return useQuery({ queryKey: paymentKeys.list(params), queryFn: () => paymentsApi.list(params), placeholderData: keepPreviousData, ...options });
}

/** Payment and refund history: one row per money movement. */
export function useTransactions(params, options = {}) {
  return useQuery({ queryKey: ['payments', 'transactions', params], queryFn: () => paymentsApi.transactions(params), placeholderData: keepPreviousData, ...options });
}

export function usePaymentSummary(options = {}) {
  return useQuery({ queryKey: paymentKeys.summary, queryFn: paymentsApi.summary, ...options });
}

/** Money movements change the instalments, the booking totals and the dashboard. */
function useInvalidate() {
  const qc = useQueryClient();
  return () => Promise.all(['payments', 'bookings', 'dashboard'].map((key) => qc.invalidateQueries({ queryKey: [key] })));
}

function useAction(fn) {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: fn, onSuccess: invalidate });
}

export const useUpdateInstalment = () => useAction(({ id, body }) => paymentsApi.update(id, body));
export const useAddTransaction = () => useAction(({ id, body }) => paymentsApi.addTransaction(id, body));
export const useVoidTransaction = () => useAction(({ id, transactionId, reason }) => paymentsApi.voidTransaction(id, transactionId, reason));
export const useWaiveInstalment = () => useAction(({ id, reason }) => paymentsApi.waive(id, reason));
