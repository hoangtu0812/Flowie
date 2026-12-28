'use client';

import { isTetSeason, TET_DECORATIONS, type TetDecoration, WEB_THEMES } from '@/lib/tet-theme';
import { type SeasonalEffects } from '@flowie/themes';
import { useMemo } from 'react';
import { create } from 'zustand';

export type Decoration = keyof SeasonalEffects | TetDecoration;

interface Selection {
   themeId: string;
   effects: boolean;
   hiddenDecorations?: Partial<Record<Decoration, boolean>>;
}

// Through 20 February 2027 everyone moves to the Tet theme once, including accounts that had picked another one;
// what they pick after that is kept (DTD-2200). The earlier choice is not overwritten: after Tet, an account that has
// not picked again gets it back. "Use web appearance" stores '', which counts as a choice.
// VI: Đến hết 20/02/2027 mọi người được chuyển sang theme Tết một lần, kể cả tài khoản đã chọn theme khác; chọn lại
// sau đó thì giữ. Lựa chọn cũ không bị ghi đè: hết Tết, tài khoản chưa chọn lại sẽ quay về theme cũ. "Use web
// appearance" lưu '', cũng tính là đã chọn.
const SEASON = 'tet-2027';
const defaultThemeId = () => (isTetSeason() ? 'flowie-tet-xuan' : '');
const HIDEABLE: Decoration[] = ['hat', 'gifts', 'lights', 'sleigh', ...TET_DECORATIONS];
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
            const picked =
               typeof saved?.themeId === 'string' && (!isTetSeason() || saved.season === SEASON);
            selection = {
               themeId: picked
                  ? (WEB_THEMES.find((preset) => preset.id === saved.themeId)?.id ?? '')
                  : selection.themeId,
               effects: saved?.effects !== false,
               hiddenDecorations: Object.fromEntries(
                  HIDEABLE.map((name) => [name, saved?.hiddenDecorations?.[name] === true])
               ),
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
         // Only what the person changed: turning the snow off is not picking a theme.
         // VI: Chỉ lưu phần người dùng đã đổi: tắt tuyết không phải là chọn theme.
         const season = 'themeId' in patch ? { season: SEASON } : undefined;
         localStorage.setItem(
            key(accountId),
            JSON.stringify({ ...stored(accountId), ...patch, ...season })
         );
      } catch {
         // The current page keeps the selection when persistence is unavailable.
         // VI: Trang hiện tại giữ lựa chọn khi không lưu được vào bộ nhớ.
      }
   },
}));

if (typeof window !== 'undefined') useSharedThemeStore.getState().load();

export function useSharedTheme() {
   const id = useSharedThemeStore((state) => state.selection.themeId);
   return WEB_THEMES.find((preset) => preset.id === id);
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
