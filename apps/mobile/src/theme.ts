// The colours and effects in use on the phone: the computer's theme, or the one chosen in Settings (palette.ts).
// VI: Màu và hiệu ứng đang dùng trên điện thoại: theme của máy tính, hoặc theme chọn trong Cài đặt (palette.ts).
import { Appearance, useColorScheme } from 'react-native';
import { paletteOf, pickTheme, type Palette } from './palette';
import { getState, hostOf, useStore } from './store';
import type { Theme } from './theme-format.generated';

// Code and terminals, as on Desktop, and the app's own words unless the person chose Geist. VI: Mã và terminal, như trên Desktop, và chữ của app trừ khi người dùng chọn Geist.
export const MONO = 'Ioskeley Mono Term';

// Every size of text and every corner of the app: titles, what is read, what stands beside it, the small print; and 999 for what is
// round. `scripts/check-scale.mjs` refuses any other number unless its line says why with `off the scale:`.
// VI: Mọi cỡ chữ và độ bo góc của app: tiêu đề, phần để đọc, phần đi kèm, chữ nhỏ; và 999 cho thứ hình tròn.
// VI: `scripts/check-scale.mjs` từ chối số khác, trừ khi dòng đó nói lý do bằng `off the scale:`.
export const SIZES = [17, 16, 14, 13];
export const CORNERS = [8, 12, 16, 999];

const made = new WeakMap<Theme, Palette>();
export function paletteFor(theme: Theme) {
   if (!made.has(theme)) made.set(theme, paletteOf(theme));
   return made.get(theme)!;
}
const chosen = (now: ReturnType<typeof getState>, phoneIsDark: boolean) => pickTheme(now.settings.theme, now.themes[hostOf(now) ?? ''], phoneIsDark);
const STILL = { fall: undefined, frost: undefined, seasonal: undefined };

export function useTheme() {
   const phoneIsDark = useColorScheme() === 'dark';
   return useStore((now) => chosen(now, phoneIsDark));
}
export function useColors() {
   const palette = paletteFor(useTheme());
   return useStore((now) => now.settings.effects) ? palette : { ...palette, ...STILL };
}

// Agent and work states, in the colours of the theme in use at the time they are read. VI: Trạng thái agent và công việc, theo màu của theme đang dùng lúc được đọc.
export const STATE = new Proxy({} as Palette['states'], {
   get: (_, name: keyof Palette['states']) => paletteFor(chosen(getState(), Appearance.getColorScheme() === 'dark')).states[name],
});
