import { create } from 'zustand';

export type AdminDensity = 'comfortable' | 'compact';

export interface AdminUiState {
  sidebarCollapsed: boolean;
  mobileNavOpen: boolean;
  density: AdminDensity;
  paletteOpen: boolean;
  setSidebarCollapsed: (v: boolean | ((prev: boolean) => boolean)) => void;
  setMobileNavOpen: (v: boolean) => void;
  setDensity: (v: AdminDensity) => void;
  setPaletteOpen: (v: boolean) => void;
}

function readStoredSidebar(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem('aurelo-admin-sidebar') === 'true';
  } catch {
    return false;
  }
}

function readStoredDensity(): AdminDensity {
  if (typeof window === 'undefined') return 'comfortable';
  try {
    const val = window.localStorage.getItem('aurelo-admin-density');
    return val === 'compact' ? 'compact' : 'comfortable';
  } catch {
    return 'comfortable';
  }
}

export const initialAdminUiState: Omit<
  AdminUiState,
  'setSidebarCollapsed' | 'setMobileNavOpen' | 'setDensity' | 'setPaletteOpen'
> = {
  sidebarCollapsed: false,
  mobileNavOpen: false,
  density: 'comfortable',
  paletteOpen: false,
};

export const useAdminUiStore = create<AdminUiState>((set) => ({
  sidebarCollapsed: readStoredSidebar(),
  mobileNavOpen: false,
  density: readStoredDensity(),
  paletteOpen: false,
  setSidebarCollapsed: (v) =>
    set((state) => {
      const next = typeof v === 'function' ? v(state.sidebarCollapsed) : v;
      try {
        if (typeof window !== 'undefined') {
          window.localStorage.setItem('aurelo-admin-sidebar', String(next));
        }
      } catch {
        // ignore
      }
      return { sidebarCollapsed: next };
    }),
  setMobileNavOpen: (v) => set({ mobileNavOpen: v }),
  setDensity: (v) => {
    try {
      if (typeof window !== 'undefined') {
        window.localStorage.setItem('aurelo-admin-density', v);
      }
    } catch {
      // ignore
    }
    set({ density: v });
  },
  setPaletteOpen: (v) => set({ paletteOpen: v }),
}));
