'use client';

import { PRESETS, type SeasonalEffects } from '@flowie/themes';
import { useMemo } from 'react';
import { create } from 'zustand';

export type Decoration = keyof SeasonalEffects;

interface Selection {
   themeId: string;
   effects: boolean;
   hiddenDecorations?: Partial<Record<Decoration, boolean>>;
}

// Accounts that never picked a theme in this browser get Christmas through 6 January 2027, then the
// web appearance (DTD-1902). "Use web appearance" stores '', which counts as a choice.
// VI: Tài khoản chưa từng chọn theme trên trình duyệt này dùng Christmas đến hết 06/01/2027, sau đó
// VI: dùng giao diện web (DTD-1902). "Use web appearance" lưu '', cũng tính là đã chọn.
const CHRISTMAS_ENDS = new Date(2027, 0, 7);
const defaultThemeId = () => (new Date() < CHRISTMAS_ENDS ? 'flowie-christmas' : '');
interface State {
   accountId?: string;
   selection: Selection;
   load: (accountId?: string) => void;
   update: (patch: Partial<Selection>) => void;
}

export const SHARED_THEME_KEY = 'flowie:shared-theme:';
const key = (id: string) => `${SHARED_THEME_KEY}${id}`;

const stored = (accountId: string) => JSON.parse(localStorage.getItem(key(accountId)) ?? 'null');

export const useSharedThemeStore = create<State>((set, get) => ({
   // What the server renders, whatever day the page was built. VI: Bản server render, bất kể trang được build ngày nào.
   selection: { themeId: '', effects: true },
   load: (accountId) => {
      let selection: Selection = { themeId: defaultThemeId(), effects: true };
      if (accountId) {
         try {
            const saved = stored(accountId);
            selection = {
               themeId:
                  typeof saved?.themeId === 'string'
                     ? (PRESETS.find((preset) => preset.id === saved.themeId)?.id ?? '')
                     : selection.themeId,
               effects: saved?.effects !== false,
               hiddenDecorations: {
                  hat: saved?.hiddenDecorations?.hat === true,
                  gifts: saved?.hiddenDecorations?.gifts === true,
                  lights: saved?.hiddenDecorations?.lights === true,
                  sleigh: saved?.hiddenDecorations?.sleigh === true,
               },
            };
         } catch {
            // An unavailable browser store leaves the theme at its defaults.
            // VI: Khi không truy cập được bộ nhớ trình duyệt, theme giữ giá trị mặc định.
         }
      }
      set({ accountId, selection });
   },
   update: (patch) => {
      const { accountId, selection } = get();
      if (!accountId) return;
      set({ selection: { ...selection, ...patch } });
      try {
         // Only what the person changed: turning the snow off is not picking the Christmas theme.
         // VI: Chỉ lưu phần người dùng đã đổi: tắt tuyết không phải là chọn theme Christmas.
         localStorage.setItem(key(accountId), JSON.stringify({ ...stored(accountId), ...patch }));
      } catch {
         // The current page keeps the selection when persistence is unavailable.
         // VI: Trang hiện tại giữ lựa chọn khi không lưu được vào bộ nhớ.
      }
   },
}));

if (typeof window !== 'undefined') useSharedThemeStore.getState().load();

export function useSharedTheme() {
   const id = useSharedThemeStore((state) => state.selection.themeId);
   return PRESETS.find((preset) => preset.id === id);
}

export function useWebSeasonal(): SeasonalEffects | undefined {
   const seasonal = useSharedTheme()?.effects?.seasonal;
   const { effects, hiddenDecorations } = useSharedThemeStore((state) => state.selection);
   return useMemo(() => {
      if (!effects || !seasonal) return undefined;
      return {
         hat: !hiddenDecorations?.hat && seasonal.hat,
         gifts: hiddenDecorations?.gifts ? 0 : seasonal.gifts,
         lights: !hiddenDecorations?.lights && seasonal.lights,
         sleigh: !hiddenDecorations?.sleigh && seasonal.sleigh,
      };
   }, [effects, seasonal, hiddenDecorations]);
}
