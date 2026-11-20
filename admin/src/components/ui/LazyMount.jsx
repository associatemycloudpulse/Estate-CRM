import { useEffect, useRef, useState } from 'react';

/**
 * Mounts children only once the placeholder enters (or nears) the viewport.
 * Used on heavy lead-detail panels so their API calls do not all fire on first paint.
 * Without IntersectionObserver (e.g. some tests), children mount immediately.
 */
export function LazyMount({ children, rootMargin = '280px 0px', minHeight = '5rem', fallback = null }) {
  const ref = useRef(null);
  // Tests and environments without IO mount immediately so panels stay interactive.
  const [ready, setReady] = useState(() => import.meta.env.MODE === 'test' || typeof IntersectionObserver === 'undefined');

  useEffect(() => {
    if (ready) return undefined;
    const node = ref.current;
    if (!node) return undefined;

    const io = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        setReady(true);
        io.disconnect();
      },
      { rootMargin },
    );
    io.observe(node);
    return () => io.disconnect();
  }, [ready, rootMargin]);

  return (
    <div ref={ref} style={ready ? undefined : { minHeight }}>
      {ready ? children : fallback}
    </div>
  );
}
