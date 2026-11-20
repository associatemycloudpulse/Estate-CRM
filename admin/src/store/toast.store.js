import { create } from 'zustand';

/** How long each kind stays on screen. Errors stay longer: they need reading, and sometimes acting on. */
export const TOAST_MS = { success: 4000, info: 4000, warning: 6000, danger: 8000 };
const MAX_VISIBLE = 4;
const DUPLICATE_WINDOW_MS = 1500;

let counter = 0;

/**
 * Global toast queue. Anything can push a message (`useToast()` / `useNotice().show`); one <ToastHost /> shows them.
 * The same message pushed twice in quick succession (a double click) is shown once.
 */
export const useToastStore = create((set, get) => ({
  toasts: [],

  push(message, variant = 'success') {
    const text = String(message ?? '').trim();
    if (!text) return null;
    const now = Date.now();
    const recent = get().toasts.find((t) => t.message === text && t.variant === variant && now - t.createdAt < DUPLICATE_WINDOW_MS);
    if (recent) return recent.id;
    counter += 1;
    const toast = { id: counter, message: text, variant, createdAt: now };
    // Newest last; when the screen is full the oldest goes first.
    set((state) => ({ toasts: [...state.toasts, toast].slice(-MAX_VISIBLE) }));
    return toast.id;
  },

  dismiss(id) {
    set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) }));
  },

  clear() {
    set({ toasts: [] });
  },
}));
