import { useCallback, useEffect, useRef, useState } from 'react';

/** True when the browser can animate and the person has not asked for reduced motion. */
const canAnimate = () =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  !window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Counts from the number shown now to `target` (ease-out), keeping `decimals` places. Without animation support the
 * final number shows straight away.
 */
export function useCountUp(target, duration = 650, decimals = 0) {
  const [value, setValue] = useState(0);
  const shown = useRef(0);
  const finite = Number.isFinite(target);
  const animate = canAnimate();
  useEffect(() => {
    if (!finite || !animate) return undefined;
    let frame;
    const from = shown.current;
    const scale = 10 ** decimals;
    const start = performance.now();
    const tick = (now) => {
      const progress = Math.min(Math.max((now - start) / duration, 0), 1);
      const next = Math.round((from + (target - from) * (1 - (1 - progress) ** 3)) * scale) / scale;
      shown.current = next;
      setValue(next);
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, duration, decimals, finite, animate]);
  if (!finite) return null;
  return animate ? value : target;
}

/** False on the first paint, true a moment later, so bars and rings animate from empty to full. Resets when `key` changes. */
export function useGrown(key) {
  const [grown, setGrown] = useState({ key: null });
  useEffect(() => {
    if (!canAnimate()) return undefined;
    const timer = setTimeout(() => setGrown({ key }), 60);
    return () => clearTimeout(timer);
  }, [key]);
  return !canAnimate() || grown.key === key;
}

/**
 * Lets a card fill up again from empty (on hover or focus). `progress` runs from 0 to 1 after `replay()` and rests at 1;
 * multiply the figures and bar lengths by it. Nothing moves without animation support.
 */
export function useReplay(duration = 900) {
  const [progress, setProgress] = useState(1);
  const frame = useRef(0);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  const replay = useCallback(() => {
    if (!canAnimate()) return;
    cancelAnimationFrame(frame.current);
    const start = performance.now();
    const tick = (now) => {
      const t = Math.min(Math.max((now - start) / duration, 0), 1);
      setProgress(1 - (1 - t) ** 3);
      if (t < 1) frame.current = requestAnimationFrame(tick);
    };
    setProgress(0);
    frame.current = requestAnimationFrame(tick);
  }, [duration]);
  return { progress, replaying: progress < 1, replay };
}
