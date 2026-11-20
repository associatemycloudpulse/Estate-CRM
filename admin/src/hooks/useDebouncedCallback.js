import { useEffect, useRef } from 'react';

/**
 * Debounces calls to `callback`. Returns `{ run, cancel }`.
 * Always invokes the latest callback without resetting a pending timer
 * when the callback identity changes.
 */
export function useDebouncedCallback(callback, delayMs = 300) {
  const callbackRef = useRef(callback);
  const timerRef = useRef(null);

  useEffect(() => {
    callbackRef.current = callback;
  }, [callback]);

  useEffect(
    () => () => {
      if (timerRef.current != null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    },
    [],
  );

  function cancel() {
    if (timerRef.current != null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }

  function run(...args) {
    cancel();
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      callbackRef.current(...args);
    }, delayMs);
  }

  return { run, cancel };
}
