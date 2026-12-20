'use client';

import { PRESETS } from '@flowie/themes';
import { create } from 'zustand';

interface Selection {
   themeId: string;
   effects: boolean;
}

const DEFAULT: Selection = { themeId: '', effects: true };
interface State {
   accountId?: string;
   selection: Selection;
   load: (accountId?: string) => void;
   update: (patch: Partial<Selection>) => void;
}

const key = (id: string) => `flowie:shared-theme:${id}`;

export const useSharedThemeStore = create<State>((set, get) => ({
   selection: DEFAULT,
   load: (accountId) => {
      let selection = DEFAULT;
      if (accountId) {
         try {
            const stored = JSON.parse(localStorage.getItem(key(accountId)) ?? 'null');
            selection = {
               themeId: PRESETS.find((preset) => preset.id === stored?.themeId)?.id ?? '',
               effects: stored?.effects !== false,
            };
         } catch {
            // An unavailable browser store leaves the theme at its defaults.
            // VI: Khi kh?ng truy c?p ???c b? nh? tr?nh duy?t, theme gi? gi? tr? m?c ??nh.
         }
      }
      set({ accountId, selection });
   },
   update: (patch) => {
      const { accountId, selection } = get();
      if (!accountId) return;
      const next = { ...selection, ...patch };
      set({ selection: next });
      try {
         localStorage.setItem(key(accountId), JSON.stringify(next));
      } catch {
         // The current page keeps the selection when persistence is unavailable.
         // VI: Trang hi?n t?i gi? l?a ch?n khi kh?ng l?u ???c v?o b? nh?.
      }
   },
}));

export function useSharedTheme() {
   const id = useSharedThemeStore((state) => state.selection.themeId);
   return PRESETS.find((preset) => preset.id === id);
}
