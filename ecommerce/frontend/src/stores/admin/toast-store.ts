import { create } from 'zustand';
import { announce } from '@/stores/announce-store';

export type ToastKind = 'success' | 'error' | 'info';

export interface ToastItem {
  id: string;
  kind: ToastKind;
  message: string;
}

export interface ToastState {
  toasts: ToastItem[];
  push: (item: { kind: ToastKind; message: string }) => string;
  dismiss: (id: string) => void;
}

export const initialToastState: Omit<ToastState, 'push' | 'dismiss'> = {
  toasts: [],
};

const timers = new Map<string, ReturnType<typeof setTimeout>>();

let nextToastId = 1;

export const useToastStore = create<ToastState>((set, get) => ({
  ...initialToastState,
  push: ({ kind, message }) => {
    const id = `toast_${Date.now()}_${nextToastId++}`;
    set((state) => {
      const nextToasts = [...state.toasts, { id, kind, message }];
      // Keep max 3, drop oldest if needed
      while (nextToasts.length > 3) {
        const dropped = nextToasts.shift();
        if (dropped && timers.has(dropped.id)) {
          clearTimeout(timers.get(dropped.id));
          timers.delete(dropped.id);
        }
      }
      return { toasts: nextToasts };
    });

    if (kind !== 'error') {
      const timer = setTimeout(() => {
        get().dismiss(id);
      }, 5000);
      timers.set(id, timer);
    }

    return id;
  },
  dismiss: (id: string) => {
    if (timers.has(id)) {
      clearTimeout(timers.get(id));
      timers.delete(id);
    }
    set((state) => ({
      toasts: state.toasts.filter((t) => t.id !== id),
    }));
  },
}));

function toastFn(
  message: string,
  options?: { variant?: 'success' | 'danger' | 'info'; kind?: ToastKind },
): string {
  const kind: ToastKind =
    options?.variant === 'danger' || options?.kind === 'error'
      ? 'error'
      : options?.variant === 'info' || options?.kind === 'info'
        ? 'info'
        : 'success';
  announce(message);
  return useToastStore.getState().push({ kind, message });
}

export const toast = Object.assign(toastFn, {
  success(message: string): string {
    announce(message);
    return useToastStore.getState().push({ kind: 'success', message });
  },
  error(message: string): string {
    announce(message);
    return useToastStore.getState().push({ kind: 'error', message });
  },
  info(message: string): string {
    announce(message);
    return useToastStore.getState().push({ kind: 'info', message });
  },
});
