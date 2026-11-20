import { useEffect } from 'react';
import { authApi } from '@/features/auth/api/auth.api';

// The server ends a session after 30 minutes without genuine activity. "Genuine" means the person touched the page: a click,
// a key, a scroll, a touch. Background work (live updates, polling, token refresh) never counts, so this hook is the only
// thing that moves the idle clock, and it reports at most once a minute.
const EVENTS = ['pointerdown', 'keydown', 'wheel', 'scroll', 'touchstart'];
const MIN_GAP_MS = 60_000;
const TICK_MS = 30_000;

export function useActivityHeartbeat() {
  useEffect(() => {
    let lastSent = 0;
    let pending = false; // activity happened since the last report
    let inFlight = false;

    async function send() {
      if (inFlight) return;
      inFlight = true;
      pending = false;
      lastSent = Date.now();
      try {
        await authApi.activity();
      } catch {
        // A refused heartbeat means the session is over; the HTTP layer has already shown the expired screen.
      } finally {
        inFlight = false;
      }
    }

    // The first touch after a quiet spell is reported straight away, so coming back at minute 29 is not lost to a timer.
    function onActivity() {
      if (document.visibilityState === 'hidden') return;
      if (Date.now() - lastSent >= MIN_GAP_MS) send();
      else pending = true;
    }

    const timer = setInterval(() => {
      if (pending && Date.now() - lastSent >= MIN_GAP_MS) send();
    }, TICK_MS);

    for (const name of EVENTS) window.addEventListener(name, onActivity, { passive: true, capture: true });
    return () => {
      clearInterval(timer);
      for (const name of EVENTS) window.removeEventListener(name, onActivity, { capture: true });
    };
  }, []);
}
