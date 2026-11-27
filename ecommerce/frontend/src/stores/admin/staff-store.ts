import { create } from 'zustand';
import { isApiError } from '@/lib/api/errors';
import { adminApi } from '@/lib/admin/browser';
import type { StaffUser } from '@/lib/admin/types';
import { useMetaStore } from './meta-store';

export type StaffAuthStatus = 'unknown' | 'signed-out' | 'signed-in';

export interface StaffState {
  staff: StaffUser | null;
  status: StaffAuthStatus;
  hydrate: () => Promise<void>;
  signIn: (credentials: { email: string; password: string }) => Promise<StaffUser>;
  signOut: () => Promise<void>;
}

export const initialStaffState: Omit<StaffState, 'hydrate' | 'signIn' | 'signOut'> = {
  staff: null,
  status: 'unknown',
};

export const useStaffStore = create<StaffState>((set) => ({
  ...initialStaffState,
  hydrate: async () => {
    try {
      const res = await adminApi.auth.me();
      set({ staff: res, status: 'signed-in' });
      useMetaStore.getState().load();
    } catch (err) {
      set({ staff: null, status: 'signed-out' });
    }
  },
  signIn: async ({ email, password }) => {
    const res = await adminApi.auth.signIn({ email, password });
    set({ staff: res, status: 'signed-in' });
    useMetaStore.getState().load();
    return res;
  },
  signOut: async () => {
    try {
      await adminApi.auth.signOut();
    } finally {
      set({ staff: null, status: 'signed-out' });
    }
  },
}));

export function handleAdminAuthError(e: unknown): boolean {
  if (isApiError(e) && e.status === 401) {
    useStaffStore.setState({ staff: null, status: 'signed-out' });
    return true;
  }
  return false;
}
