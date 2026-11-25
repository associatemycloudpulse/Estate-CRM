/**
 * Which forms on screen have changes that are not saved. A form registers itself with `useUnsavedChanges(dirty)`.
 * `UnsavedChangesGuard` reads this to ask before the person leaves the page.
 */
import { useEffect, useId } from 'react';
import { create } from 'zustand';

export const useUnsavedStore = create(() => ({ dirty: {}, allowUntil: 0 }));

const ALLOW_MS = 1500;

/** Marks the next navigation as safe (a save just succeeded), so no "unsaved changes" question is asked after saving. */
export function allowNextNavigation() {
  useUnsavedStore.setState({ allowUntil: Date.now() + ALLOW_MS });
}

/** True while the page has unsaved changes and the person has not just saved. */
export function shouldWarnBeforeLeaving() {
  const { dirty, allowUntil } = useUnsavedStore.getState();
  return Object.keys(dirty).length > 0 && Date.now() > allowUntil;
}

/** Call in a form with `dirty` true when its values differ from what was loaded or last saved. */
export function useUnsavedChanges(dirty) {
  const id = useId();
  useEffect(() => {
    if (!dirty) return undefined;
    useUnsavedStore.setState((s) => ({ dirty: { ...s.dirty, [id]: true } }));
    return () => {
      useUnsavedStore.setState((s) => {
        const rest = { ...s.dirty };
        delete rest[id];
        return { dirty: rest };
      });
    };
  }, [dirty, id]);
}
