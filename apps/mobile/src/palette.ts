// The phone app's colours, from a theme of Flowie Desktop (packages/themes, copied here by scripts/build-engines.mjs). What a
// theme leaves out comes from the light or dark palette below, the same as Desktop's styles.css. Small words keep a contrast
// of 4.5:1 on every surface: a colour that is too faint there is moved towards black or white, step by step.
// VI: Màu của app điện thoại, lấy từ một theme của Flowie Desktop (packages/themes, scripts/build-engines.mjs chép vào đây). Thứ theme
// VI: bỏ trống lấy từ bảng sáng hay tối bên dưới, giống styles.css của Desktop. Chữ nhỏ giữ tương phản 4,5:1 trên mọi mặt nền:
// VI: màu nào quá nhạt ở đó thì được dịch dần về đen hoặc trắng.
import { backgroundReadable, PRESETS, resolveEffects, type ResolvedEffects, type Theme } from './theme-format.generated.ts';

const light = {
   bg: '#f4f4f2',
   // Behind a chat: plain, so words stand out. VI: Nền của chat: trơn, để chữ nổi rõ.
   page: '#fbfbfa',
   card: '#ffffff',
   text: '#1b1c20',
   muted: '#5f6169',
   border: '#e3e3e4',
   // A flat fill for quiet buttons, chips and fields. VI: Nền phẳng cho nút phụ, chip và ô nhập.
   subtle: '#ebebea',
   // The part of a segment bar that is chosen, over `subtle`. VI: Phần đang chọn của thanh chọn, nằm trên `subtle`.
   chosen: '#ffffff',
   switchOff: '#c9c9cb',
   switchOn: '#1b1c20',
   primary: '#1b1c20',
   onPrimary: '#fbfbfa',
   destructive: '#c4262e',
   attention: '#b93c0b',
   // Work going on, and words about a mode to be careful with. VI: Việc đang làm, và chữ nói về một chế độ cần cẩn thận.
   caution: '#8a6400',
   link: '#2a5be0',
   error: '#c4262e',
   added: '#15784b',
   removed: '#c4262e',
   addedFill: '#1f8f5f1f',
   removedFill: '#c4262e1a',
   // Keyword, string, value, name, type and comment, as Desktop's styles.css has them. VI: Từ khoá, chuỗi, giá trị, tên, kiểu và ghi chú, như styles.css của Desktop.
   code: ['#b91c3c', '#0a3069', '#0550ae', '#6639ba', '#8a3500', '#5c636b'],
};
const dark: typeof light = {
   bg: '#070709',
   page: '#0f0f12',
   card: '#17171a',
   text: '#ededed',
   muted: '#a1a1a1',
   border: '#27272a',
   subtle: '#1d1d20',
   chosen: '#3a3a3f',
   switchOff: '#3a3a3f',
   switchOn: '#8e8e93',
   primary: '#ededed',
   onPrimary: '#17171a',
   destructive: '#ff7b7f',
   attention: '#ff8a3d',
   caution: '#eab308',
   link: '#7aa2ff',
   error: '#ff7b7f',
   added: '#3ecf8e',
   removed: '#ff7b7f',
   addedFill: '#3ecf8e24',
   removedFill: '#ff7b7f24',
   code: ['#ff8b83', '#a5d6ff', '#79c0ff', '#d2a8ff', '#ffa657', '#9da5ae'],
};
// The dots with one colour in light and dark; the others follow the palettes above, as on Desktop.
// VI: Các chấm có một màu cho cả sáng và tối; những chấm khác theo hai bảng ở trên, như trên Desktop.
const STATES = { thinking: '#3b82f6', idle: '#95a2b3' };

type Rgb = [number, number, number];
const rgb = (hex: string): Rgb => {
   const digits = hex.length < 6 ? [...hex.slice(1)].map((digit) => digit + digit).join('') : hex.slice(1);
   return [0, 2, 4].map((at) => parseInt(digits.slice(at, at + 2), 16)) as Rgb;
};
const alphaOf = (hex: string) => (hex.length === 9 ? parseInt(hex.slice(7), 16) / 255 : 1);
export const mix = (over: string, under: string, share: number) =>
   '#' + rgb(over).map((value, at) => Math.round(value * share + rgb(under)[at] * (1 - share)).toString(16).padStart(2, '0')).join('');
// A colour that lets what is under it through, as it is seen there. VI: Một màu trong suốt, như khi nhìn thấy trên nền của nó.
export const flat = (hex: string, under: string) => mix(hex, under, alphaOf(hex));
export const veil = (hex: string, share: number) => flat(hex, hex).slice(0, 7) + Math.round(share * 255).toString(16).padStart(2, '0');
const luminance = (hex: string) =>
   rgb(hex)
      .map((value) => value / 255)
      .map((value) => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4))
      .reduce((sum, value, at) => sum + value * [0.2126, 0.7152, 0.0722][at], 0);
export const contrast = (a: string, b: string) => {
   const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
   return (high + 0.05) / (low + 0.05);
};
export const LEAST = 4.5;
const readable = (hex: string, on: string[], towards: string) => {
   for (let share = 1; share > 0; share -= 0.04) {
      const ink = mix(hex, towards, share);
      if (on.every((surface) => contrast(ink, surface) >= LEAST)) return ink;
   }
   return towards;
};
// The words on a filled button or badge. VI: Chữ trên nút hay huy hiệu có nền màu.
const onFill = (fill: string, wish: string) => (contrast(wish, fill) >= LEAST ? wish : contrast('#000000', fill) > contrast('#ffffff', fill) ? '#000000' : '#ffffff');

// Snow or rain as strong as the theme wants it, or fainter until words stay readable over it; none when they never do.
// VI: Tuyết hay mưa đậm như theme muốn, hoặc nhạt dần tới khi chữ trên đó vẫn đọc được; không có gì nếu không mức nào đạt.
function fading(effect: ResolvedEffects['background'], under: string[], { text, muted }: { text: string; muted: string }) {
   for (let max = effect.opacity.max; max >= 0.1; max -= 0.04) {
      const softer = { ...effect, opacity: { min: Math.min(effect.opacity.min, max), max } };
      if (under.every((background) => backgroundReadable({ background, foreground: text, mutedForeground: muted }, softer))) return softer;
   }
}

export function paletteOf(theme: Theme) {
   const isDark = theme.base === 'dark';
   const own = theme.colors ?? {};
   const base = isDark ? dark : light;
   const page = flat(own.background ?? base.page, isDark ? '#000000' : '#ffffff');
   const solid = (hex: string) => flat(hex, page);
   const surfaces = { bg: solid(own.shellFrame ?? base.bg), page, card: solid(own.card ?? base.card), subtle: solid(own.accent ?? base.subtle) };
   const on = Object.values(surfaces);
   const ink = (hex: string) => readable(solid(hex), on, isDark ? '#ffffff' : '#000000');
   const primary = solid(own.primary ?? base.primary);
   const addedFill = theme.colors ? veil(own.added ?? own.agentDone ?? base.added, 0.12) : base.addedFill;
   const removedFill = theme.colors ? veil(own.removed ?? base.removed, 0.1) : base.removedFill;
   const added = own.added ?? own.agentDone ?? base.added;
   const removed = own.removed ?? base.removed;
   const destructive = ink(own.destructive ?? base.destructive);
   const attention = ink(own.agentQuestion ?? base.attention);
   const states = {
      needs: solid(own.agentQuestion ?? base.attention),
      thinking: solid(own.unread ?? STATES.thinking),
      working: solid(own.agentWorking ?? base.caution),
      done: solid(own.agentDone ?? base.added),
      failed: solid(own.destructive ?? base.destructive),
      idle: STATES.idle,
   };
   const colors = {
      ...surfaces,
      text: ink(own.foreground ?? base.text),
      muted: ink(own.mutedForeground ?? base.muted),
      border: solid(own.border ?? base.border),
      chosen: theme.colors ? (isDark ? solid(own.tabActive ?? base.chosen) : surfaces.card) : base.chosen,
      switchOff: theme.colors ? mix(own.foreground ?? base.text, page, 0.25) : base.switchOff,
      switchOn: theme.colors ? mix(primary, page, isDark ? 0.7 : 1) : base.switchOn,
      primary,
      onPrimary: onFill(primary, solid(own.primaryForeground ?? base.onPrimary)),
      destructive,
      onDestructive: onFill(destructive, solid(own.primaryForeground ?? base.onPrimary)),
      attention,
      caution: ink(own.agentWorking ?? base.caution),
      onNeeds: onFill(states.needs, '#ffffff'),
      link: ink(own.unread ?? base.link),
      error: destructive,
      added: ink(added),
      removed: ink(removed),
      addedFill,
      removedFill,
      code: base.code.map((hex) => readable(hex, [page, flat(addedFill, page), flat(removedFill, page)], isDark ? '#ffffff' : '#000000')),
      terminal: solid(theme.terminal?.background ?? page),
      terminalText: solid(theme.terminal?.foreground ?? own.foreground ?? base.text),
   };
   const effects = theme.effects && resolveEffects(theme.effects, isDark);
   return {
      dark: isDark,
      colors,
      states,
      // The terminal's sixteen colours, where the theme names them. VI: Mười sáu màu của terminal, khi theme có đặt.
      ansi: theme.terminal ?? {},
      fall: effects && effects.background.kind !== 'none' ? fading(effects.background, [surfaces.bg, surfaces.page], colors) : undefined,
      frost: effects?.composer.kind === 'frost' ? effects.composer : undefined,
      seasonal: theme.effects?.seasonal,
   };
}
export type Palette = ReturnType<typeof paletteOf>;
export type Colors = Palette['colors'];

export const themeOf = (id: string) => PRESETS.find((one) => one.id === id);
// What the settings ask for: the computer's theme, the phone's light or dark, or one by its name. A computer that has none, or is too
// old to tell, leaves it to the phone. VI: Điều cài đặt yêu cầu: theme của máy tính, sáng hay tối của điện thoại, hoặc một theme theo tên. Máy tính
// VI: không áp dụng theme nào, hoặc quá cũ để cho biết, thì theo điện thoại.
export const pickTheme = (look: string, desk: Theme | null | undefined, phoneIsDark: boolean): Theme =>
   (look === 'desk' && desk) || themeOf(look) || themeOf(phoneIsDark ? 'dark' : 'light')!;
