import { useMemo } from 'react';
import { useToastStore } from '@/store/toast.store';

/** `const toast = useToast(); toast.success('Saved.'); toast.error(error.message);` */
export function useToast() {
  const push = useToastStore((s) => s.push);
  return useMemo(
    () => ({
      success: (message) => push(message, 'success'),
      error: (message) => push(message, 'danger'),
      warning: (message) => push(message, 'warning'),
      info: (message) => push(message, 'info'),
    }),
    [push],
  );
}
