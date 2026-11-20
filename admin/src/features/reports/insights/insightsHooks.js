import { useEffect, useState } from 'react';

/** True when the browser can animate and the person has not asked for reduced motion. */
const canAnimate = () =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  !window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Counts up to `target` (ease-out). Without animation support the final number shows straight away. */
export function useCountUp(target, duration = 650) {
  const [value, setValue] = useState(0);
  const finite = Number.isFinite(target);
  const animate = canAnimate();
  useEffect(() => {
    if (!finite || !animate) return undefined;
    let frame;
    const start = performance.now();
    const tick = (now) => {
      const progress = Math.min((now - start) / duration, 1);
      setValue(Math.round(target * (1 - (1 - progress) ** 3)));
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, duration, finite, animate]);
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
