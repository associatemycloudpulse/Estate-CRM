import { useCallback } from 'react';
import { useToastStore } from '@/store/toast.store';

/**
 * Success / error messages after an action: `const { notice, show, clear } = useNotice()`.
 * `show(message, variant = 'success')` raises a global toast (see components/ui/ToastHost.jsx) instead of an
 * inline banner, so the message is visible wherever the page is scrolled and goes away by itself.
 * `notice` stays null and `clear` closes all toasts, so pages written for the old banner keep working unchanged.
 */
export function useNotice() {
  const push = useToastStore((s) => s.push);
  const clearAll = useToastStore((s) => s.clear);
  const show = useCallback((message, variant = 'success') => push(message, variant), [push]);
  const clear = useCallback(() => clearAll(), [clearAll]);
  return { notice: null, show, clear };
}
