import { useEffect } from 'react';

/**
 * Tells the style sheet how tall the header and the Back / breadcrumb row are (`--crm-head-h`, `--crm-crumbs-h` on the
 * shell), so the breadcrumb row and the page title can stay in place right under one another while the page scrolls.
 * The heights change with the window, the zoom and long breadcrumbs, so they are measured rather than assumed.
 */
export function useStickyPageHead(shellRef, enabled) {
  useEffect(() => {
    const shell = shellRef.current;
    if (!shell || !enabled) return undefined;
    const header = shell.querySelector('.crm-header');
    const crumbs = shell.querySelector('.crm-shell__top');
    const measure = () => {
      shell.style.setProperty('--crm-head-h', `${header?.offsetHeight ?? 0}px`);
      shell.style.setProperty('--crm-crumbs-h', `${crumbs?.offsetHeight ?? 0}px`);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    for (const element of [header, crumbs]) if (element) observer.observe(element);
    return () => observer.disconnect();
  }, [shellRef, enabled]);
}
