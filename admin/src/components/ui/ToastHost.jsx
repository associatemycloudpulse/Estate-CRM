import { useEffect, useRef, useState } from 'react';
import { CheckLg, ExclamationLg, InfoLg, XLg } from 'react-bootstrap-icons';
import { TOAST_MS, useToastStore } from '@/store/toast.store';
import './ToastHost.css';

const KINDS = {
  success: { title: 'Success', icon: <CheckLg /> },
  danger: { title: 'Something went wrong', icon: <XLg /> },
  warning: { title: 'Please note', icon: <ExclamationLg /> },
  info: { title: 'Info', icon: <InfoLg /> },
};

/** One toast. It leaves by itself after its time; hovering or focusing it pauses the countdown so it can be read. */
function ToastItem({ toast, onClose }) {
  const kind = KINDS[toast.variant] ?? KINDS.info;
  const duration = TOAST_MS[toast.variant] ?? TOAST_MS.success;
  const [paused, setPaused] = useState(false);
  const remaining = useRef(duration);
  const startedAt = useRef(0);
  // The host re-renders with a fresh onClose each time; keeping the latest in a ref stops that from restarting the timer.
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });

  useEffect(() => {
    if (paused) return undefined;
    startedAt.current = Date.now();
    const timer = setTimeout(() => closeRef.current(), remaining.current);
    return () => {
      clearTimeout(timer);
      remaining.current = Math.max(remaining.current - (Date.now() - startedAt.current), 0); // resume from where it stopped
    };
  }, [paused]);

  const urgent = toast.variant === 'danger';
  return (
    <div
      className="crm-toast"
      data-variant={toast.variant}
      role={urgent ? 'alert' : 'status'}
      aria-live={urgent ? 'assertive' : 'polite'}
      aria-atomic="true"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <span className="crm-toast__icon" aria-hidden="true">
        {kind.icon}
      </span>
      <div className="crm-toast__content">
        <p className="crm-toast__title">{kind.title}</p>
        <p className="crm-toast__message">{toast.message}</p>
      </div>
      <button type="button" className="crm-toast__close" aria-label="Dismiss notification" onClick={onClose}>
        <XLg aria-hidden="true" />
      </button>
      <span className="crm-toast__bar" aria-hidden="true" data-paused={paused} style={{ '--crm-toast-ms': `${duration}ms` }} />
    </div>
  );
}

/**
 * The global toast stack, in the top-right corner (along the top edge on phones). Anything can raise a toast through
 * `useToast()` or `useNotice().show`. Errors interrupt screen readers (role="alert"); everything else waits politely.
 * Mounted once, in AppProviders.
 */
export function ToastHost() {
  const toasts = useToastStore((s) => s.toasts);
  const dismiss = useToastStore((s) => s.dismiss);
  return (
    <div className="crm-toasts" aria-label="Notifications" role="region">
      {toasts.map((t) => (
        <ToastItem key={t.id} toast={t} onClose={() => dismiss(t.id)} />
      ))}
    </div>
  );
}
