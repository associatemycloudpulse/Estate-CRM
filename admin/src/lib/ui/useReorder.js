import { useCallback, useRef, useState } from 'react';

const read = (key) => {
  try {
    const saved = JSON.parse(window.localStorage.getItem(key));
    return Array.isArray(saved) ? saved : [];
  } catch {
    return []; // storage blocked or unreadable: the normal order
  }
};
const write = (key, order) => {
  try {
    if (order.length) window.localStorage.setItem(key, JSON.stringify(order));
    else window.localStorage.removeItem(key);
  } catch {
    // the order still holds until the page is closed
  }
};

/**
 * Lets a person rearrange the items of one list by dragging them (or with Alt + arrow keys), like cards on a board.
 * The order is remembered in this browser under `storageKey`. Items never leave their own list: only a drag that started
 * in this list can be dropped on it. Items need a stable `key`; ones not seen before go to the end.
 *
 * Returns `{ ordered, custom, reset, itemProps }`; spread `itemProps(item.key)` on each item's element.
 */
export function useReorder(storageKey, items) {
  const [order, setOrder] = useState(() => read(storageKey));
  const [dragged, setDragged] = useState(null);
  const [over, setOver] = useState(null);
  const source = useRef(null);

  const place = (key) => {
    const at = order.indexOf(key);
    return at === -1 ? order.length + items.findIndex((i) => i.key === key) : at;
  };
  const ordered = order.length ? [...items].sort((a, b) => place(a.key) - place(b.key)) : items;
  const keys = ordered.map((i) => i.key);

  /** Moves one item to where `target` is now. */
  const move = (key, target) => {
    const from = keys.indexOf(key);
    const to = keys.indexOf(target);
    if (from === -1 || to === -1 || from === to) return;
    const next = [...keys];
    next.splice(to, 0, ...next.splice(from, 1));
    setOrder(next);
    write(storageKey, next);
  };

  const reset = useCallback(() => {
    setOrder([]);
    write(storageKey, []);
  }, [storageKey]);

  const finish = () => {
    source.current = null;
    setDragged(null);
    setOver(null);
  };

  const itemProps = (key) => ({
    draggable: true,
    tabIndex: 0,
    'aria-keyshortcuts': 'Alt+ArrowUp Alt+ArrowDown Alt+ArrowLeft Alt+ArrowRight',
    'data-dragging': dragged === key || undefined,
    'data-over': (over === key && dragged !== key) || undefined,
    onDragStart: (event) => {
      source.current = key;
      setDragged(key);
      if (event.dataTransfer) {
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', String(key)); // Firefox starts a drag only with some data
      }
    },
    onDragOver: (event) => {
      if (source.current == null) return; // something from another list: not accepted here
      event.preventDefault();
      setOver(key);
    },
    onDrop: (event) => {
      if (source.current == null) return;
      event.preventDefault();
      move(source.current, key);
      finish();
    },
    onDragEnd: finish,
    onKeyDown: (event) => {
      const step = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[event.key];
      if (!event.altKey || !step) return;
      event.preventDefault(); // Alt + Left would otherwise go back a page
      const neighbour = keys[keys.indexOf(key) + step];
      if (neighbour !== undefined) move(key, neighbour);
    },
  });

  return { ordered, custom: order.length > 0, reset, itemProps };
}
