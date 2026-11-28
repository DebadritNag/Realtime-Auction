import { create } from 'zustand';

export type ToastKind = 'info' | 'success' | 'warning' | 'error';
export interface ToastItem { id: number; kind: ToastKind; message: string; duration: number }
export const MAX_VISIBLE_TOASTS = 3;
export const TOAST_DEDUPE_MS = 2000;
const DURATION: Record<ToastKind, number> = { info: 4000, success: 4000, warning: 5000, error: 6000 };

interface ToastStore {
  toasts: ToastItem[];
  push: (kind: ToastKind, message: string) => void;
  dismiss: (id: number) => void;
  clear: () => void;
}

let nextId = 1;
const recent = new Map<string, number>();

/** Transient notifications. Identical messages fired within 2 s collapse into one so bursts do not spam. */
export const useToastStore = create<ToastStore>((set) => ({
  toasts: [],
  push: (kind, message) => {
    const text = message.trim();
    if (!text) return;
    const key = kind + '|' + text;
    const now = Date.now();
    const last = recent.get(key);
    if (last !== undefined && now - last < TOAST_DEDUPE_MS) return;
    recent.set(key, now);
    if (recent.size > 50) for (const [k, t] of recent) if (now - t > TOAST_DEDUPE_MS) recent.delete(k);
    set((s) => ({ toasts: [...s.toasts, { id: nextId++, kind, message: text, duration: DURATION[kind] }].slice(-MAX_VISIBLE_TOASTS) }));
  },
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
  clear: () => { recent.clear(); set({ toasts: [] }); },
}));

export const toast = {
  info: (m: string) => useToastStore.getState().push('info', m),
  success: (m: string) => useToastStore.getState().push('success', m),
  warning: (m: string) => useToastStore.getState().push('warning', m),
  error: (m: string) => useToastStore.getState().push('error', m),
};
