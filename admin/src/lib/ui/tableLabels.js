import { useEffect } from 'react';

/**
 * On a phone every table row is shown as a small card (see styles/index.css), and each value needs its column
 * name beside it. Writing `data-label` into every cell by hand in 18 tables would be easy to forget, so this reads
 * the header row of each table and copies the names onto the cells below it. It is harmless on wide screens
 * (the attribute is not displayed there).
 */
export function labelTables(root) {
  for (const table of root.querySelectorAll('table')) {
    const headers = [...table.querySelectorAll('thead th')].map((th) => th.textContent.trim());
    if (!headers.length) continue;
    for (const row of table.querySelectorAll('tbody tr')) {
      let column = 0;
      for (const cell of row.children) {
        const span = cell.colSpan || 1;
        // Expanded detail rows (colspan across the table) are not a normal column — leave them unlabeled.
        if (span > 1 || cell.hasAttribute('data-label-skip')) {
          if (cell.getAttribute('data-label') !== '') cell.setAttribute('data-label', '');
          column += span;
          continue;
        }
        // A cell that holds only buttons is an action cell (Edit, Details...): the button already says what it does,
        // so a column name beside it would just repeat it.
        const onlyButtons = cell.children.length > 0 && [...cell.children].every((child) => child.tagName === 'BUTTON');
        const label = onlyButtons ? '' : (headers[column] ?? '');
        if (cell.getAttribute('data-label') !== label) cell.setAttribute('data-label', label);
        column += span;
      }
    }
  }
}

/** Keeps the labels up to date as pages load data, sort or paginate. */
export function useTableLabels(ref) {
  useEffect(() => {
    const root = ref.current;
    if (!root) return undefined;
    let frame = 0;
    const run = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => labelTables(root)); // once per frame, however many rows changed
    };
    run();
    const observer = new MutationObserver(run);
    observer.observe(root, { childList: true, subtree: true });
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [ref]);
}
