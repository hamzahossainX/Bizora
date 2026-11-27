import { create } from 'zustand';
import { adminApi } from '@/lib/admin/browser';
import type { AdminMeta } from '@/lib/admin/types';

export interface MetaState {
  meta: AdminMeta | null;
  loading: boolean;
  error: string | null;
  load: (force?: boolean) => Promise<AdminMeta | null>;
}

export const initialMetaState: Omit<MetaState, 'load'> = {
  meta: null,
  loading: false,
  error: null,
};

export const useMetaStore = create<MetaState>((set, get) => ({
  ...initialMetaState,
  load: async (force = false) => {
    if (get().meta && !force) return get().meta;
    set({ loading: true, error: null });
    try {
      const res = await adminApi.meta.get();
      set({ meta: res, loading: false });
      return res;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load meta';
      set({ error: message, loading: false });
      return null;
    }
  },
}));
