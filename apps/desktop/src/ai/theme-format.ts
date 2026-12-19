// The theme format of AI Workspace (DTD-1783): what a theme may set, the built-in presets, and the check every
// theme passes before it is saved or shown. A theme is data only: each value is a colour, a font name, a number
// in a range or one word of a list, and the pane turns it into known CSS variables (themeVars). Nothing in a theme
// is ever used as CSS or script text, so a theme written by an agent cannot load anything or run anything. It has
// no Node imports: the daemon, the CLI's tests and the pane's bundle all use it.
// VI: Định dạng theme của AI Workspace (DTD-1783): theme được đặt những gì, các preset dựng sẵn, và phép kiểm tra mọi
// VI: theme phải qua trước khi được lưu hay hiển thị. Theme chỉ là dữ liệu: mỗi giá trị là một màu, tên font, một số
// VI: trong khoảng hoặc một từ trong danh sách, và pane đổi nó thành các biến CSS đã biết (themeVars). Không gì trong
// VI: theme được dùng làm chữ CSS hay script, nên theme do agent viết không nạp được hay chạy được gì. File không nạp
// VI: module Node: daemon, test của CLI và bundle của pane đều dùng nó.

// The interface colours, named as the CSS variables of src/ai-ui/styles.css in camelCase.
// VI: Các màu giao diện, đặt tên như biến CSS trong src/ai-ui/styles.css nhưng viết camelCase.
export const COLOR_TOKENS = [
   'background',
   'foreground',
   'card',
   'popover',
   'primary',
   'primaryForeground',
   'muted',
   'mutedForeground',
   'accent',
   'border',
   'ring',
   'destructive',
   'shellFrame',
   'sidebarAccent',
   'tabActive',
   'agentWorking',
   'agentQuestion',
   'agentDone',
   'unread',
   'added',
   'removed',
] as const;

// The terminal colours, named as xterm's ITheme names them. VI: Các màu terminal, đặt tên theo ITheme của xterm.
export const TERMINAL_TOKENS = [
   'background',
   'foreground',
   'cursor',
   'cursorAccent',
   'selectionBackground',
   'black',
   'red',
   'green',
   'yellow',
   'blue',
   'magenta',
   'cyan',
   'white',
   'brightBlack',
   'brightRed',
   'brightGreen',
   'brightYellow',
   'brightBlue',
   'brightMagenta',
   'brightCyan',
   'brightWhite',
] as const;

export type ColorToken = (typeof COLOR_TOKENS)[number];
export type TerminalToken = (typeof TERMINAL_TOKENS)[number];
export type ThemeBase = 'light' | 'dark';
export type Density = 'compact' | 'default' | 'comfortable';
// Motion and glass the app draws itself (DTD-1795): a theme only picks from these words and an intensity, never code.
// VI: Chuyển động và kính mờ do app tự vẽ (DTD-1795): theme chỉ chọn trong các từ này và một cường độ, không bao giờ là code.
export type ThemeEffects = { background?: 'snow' | 'rain' | 'none'; composer?: 'frost' | 'none'; intensity?: number };
export type Theme = {
   id: string;
   label: string;
   // The light or dark look every token the theme leaves out comes from. VI: Giao diện sáng hay tối cho mọi token theme bỏ trống.
   base: ThemeBase;
   colors?: Partial<Record<ColorToken, string>>;
   terminal?: Partial<Record<TerminalToken, string>>;
   fonts?: { ui?: string; mono?: string; size?: number; terminalSize?: number };
   radius?: number;
   density?: Density;
   // A picture behind the chat, a file in the themes folder. VI: Ảnh nền sau chat, là một file trong thư mục theme.
   wallpaper?: { file: string; opacity?: number };
   // Falling snow or rain behind the chat and a frosted composer. VI: Tuyết hay mưa rơi sau chat và khung nhập kính mờ.
   effects?: ThemeEffects;
};
// The theme in use, as the pane gets it: the wallpaper comes read, as a data URL.
// VI: Theme đang dùng, như pane nhận: hình nền đã được đọc sẵn thành data URL.
export type ActiveTheme = Theme & { wallpaperUrl?: string };
// One row of `flowie theme list` and of Settings › Appearance. VI: Một dòng của `flowie theme list` và của Settings › Giao diện.
export type ThemeEntry = {
   id: string;
   label: string;
   base: ThemeBase;
   source: 'built-in' | 'custom';
   active: boolean;
   theme?: Theme;
   problems?: string[];
};

export const THEME_LIMITS = {
   bytes: 64 * 1024,
   wallpaperBytes: 4 * 1024 * 1024,
   size: [11, 18],
   terminalSize: [9, 24],
   radius: [0, 16],
   intensity: [0.1, 1],
} as const;
const EFFECT_WORDS = { background: ['snow', 'rain', 'none'], composer: ['frost', 'none'] } as const;
const DENSITY_SPACING: Record<Density, string | undefined> = {
   compact: '0.22rem',
   default: undefined,
   comfortable: '0.28rem',
};
// Opaque or translucent hex colours only: `rgb()`, names and `var()` are refused, so a value can never carry more
// than a colour. VI: Chỉ màu hex đặc hoặc trong suốt: `rgb()`, tên màu và `var()` bị từ chối, nên giá trị không bao giờ mang
// VI: gì ngoài một màu.
const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
// Font names and the commas and quotes of a font list; no `;`, braces, brackets, slashes or `url(`.
// VI: Tên font cùng dấu phẩy và nháy của danh sách font; không có `;`, ngoặc, gạch chéo hay `url(`.
const FONT = /^[A-Za-z0-9 ,'"-]{1,200}$/;
const THEME_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
const WALLPAPER = /^[A-Za-z0-9][\w-]{0,80}\.(?:png|jpe?g|webp)$/i;
// Windows device names: a file named `con.json` or `AUX.png` opens the device, not a file, whatever its extension.
// The patterns above already rule out dots, spaces and the other characters Windows trims or refuses.
// VI: Tên thiết bị của Windows: file tên `con.json` hay `AUX.png` mở thiết bị chứ không phải file, bất kể đuôi gì. Các
// VI: mẫu ở trên đã loại dấu chấm, khoảng trắng và các ký tự khác Windows cắt bỏ hay từ chối.
const DEVICE = /^(?:con|prn|aux|nul|conin\$|conout\$|clock\$|com[0-9]|lpt[0-9])$/i;
// A theme name that is safe as a file name on every system. VI: Tên theme an toàn làm tên file trên mọi hệ thống.
export const isThemeId = (name: string) => THEME_ID.test(name) && !DEVICE.test(name);
const isWallpaperName = (name: string) => WALLPAPER.test(name) && !DEVICE.test(name.replace(/\.[^.]+$/, ''));
// Untrusted text (a field name, a JSON parser's message) as it may appear in a problem: control characters, which a
// terminal would run as escape sequences, are shown as `\u001b` and the like.
// VI: Chữ không tin cậy (tên trường, thông báo của bộ đọc JSON) khi nằm trong một lỗi: ký tự điều khiển, thứ terminal sẽ
// VI: chạy như chuỗi escape, được hiện thành `\u001b` và tương tự.
export const shown = (text: string) =>
   text.replace(/[\u0000-\u001f\u007f-\u009f]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`);
const KEYS = ['id', 'label', 'base', 'colors', 'terminal', 'fonts', 'radius', 'density', 'wallpaper', 'effects'];

const isObject = (value: unknown): value is Record<string, unknown> =>
   !!value && typeof value === 'object' && !Array.isArray(value);
const inRange = (value: unknown, [least, most]: readonly [number, number]) =>
   typeof value === 'number' && Number.isFinite(value) && value >= least && value <= most;

// Checks a theme as it came from a file, the CLI or Settings. Anything unknown or out of range is a problem, and a
// theme with any problem is refused whole, so an agent learns every mistake at once instead of getting a theme that
// silently looks different from what it wrote. `id` is the name the theme is saved under, when it is known.
// VI: Kiểm tra một theme như nó đến từ file, CLI hay Settings. Thứ không biết hay ngoài khoảng đều là lỗi, và theme có
// VI: lỗi nào thì bị từ chối cả, để agent biết mọi sai sót một lần thay vì nhận theme trông khác điều nó viết mà không
// VI: báo gì. `id` là tên theme được lưu, khi đã biết.
// `ownFile` is true for a theme file already in the themes folder: a built-in added later may share its id, and the
// person's file keeps it (themes.ts), so only "active" stays refused.
// VI: `ownFile` là true cho file theme đã có trong thư mục theme: theme dựng sẵn thêm sau có thể trùng id, và file của
// VI: người dùng giữ id đó (themes.ts), nên chỉ "active" vẫn bị từ chối.
export function checkTheme(value: unknown, id?: string, ownFile = false): { theme?: Theme; problems: string[] } {
   const problems: string[] = [];
   if (!isObject(value)) return { problems: ['A theme is a JSON object.'] };
   for (const key of Object.keys(value)) {
      if (!KEYS.includes(key)) problems.push(`Unknown field "${shown(key)}". Allowed: ${KEYS.join(', ')}.`);
   }
   const name = id ?? value.id;
   if (typeof name !== 'string' || !isThemeId(name)) {
      problems.push('"id" must be 1-40 lowercase letters, digits or "-", starting with a letter or digit, and not a Windows device name such as "con" or "com1".');
   } else if (id !== undefined && value.id !== undefined && value.id !== id) {
      problems.push(`"id" in the file is "${shown(String(value.id))}" but the theme is being saved as "${id}".`);
   } else if (name === 'active' || (!ownFile && PRESETS.some((preset) => preset.id === name))) {
      problems.push(`"${name}" is a built-in name; choose another id.`);
   }
   const label = value.label === undefined ? name : value.label;
   if (typeof label !== 'string' || !label.trim() || label.length > 60 || /[\u0000-\u001f\u007f-\u009f]/.test(label)) {
      problems.push('"label" must be 1-60 characters on one line.');
   }
   const base = value.base === undefined ? 'dark' : value.base;
   if (base !== 'light' && base !== 'dark') problems.push('"base" must be "light" or "dark".');
   const colourGroup = (field: 'colors' | 'terminal', tokens: readonly string[]) => {
      const group = value[field];
      if (group === undefined) return undefined;
      if (!isObject(group)) {
         problems.push(`"${field}" must be an object.`);
         return undefined;
      }
      for (const [key, colour] of Object.entries(group)) {
         if (!tokens.includes(key)) problems.push(`Unknown ${field} token "${shown(key)}". Allowed: ${tokens.join(', ')}.`);
         else if (typeof colour !== 'string' || !HEX.test(colour)) {
            problems.push(`${field}.${key} must be a hex colour such as #1e2127 or #1e2127cc.`);
         }
      }
      return group as Record<string, string>;
   };
   const colors = colourGroup('colors', COLOR_TOKENS);
   const terminal = colourGroup('terminal', TERMINAL_TOKENS);
   let fonts: Theme['fonts'];
   if (value.fonts !== undefined) {
      if (!isObject(value.fonts)) problems.push('"fonts" must be an object.');
      else {
         fonts = value.fonts as Theme['fonts'];
         for (const [key, font] of Object.entries(value.fonts)) {
            if (key === 'ui' || key === 'mono') {
               if (typeof font !== 'string' || !FONT.test(font)) {
                  problems.push(`fonts.${key} must be a font list such as "Inter, 'Segoe UI', sans-serif" (letters, digits, spaces, commas, quotes, "-").`);
               }
            } else if (key === 'size' || key === 'terminalSize') {
               const range = THEME_LIMITS[key];
               if (!inRange(font, range)) problems.push(`fonts.${key} must be a number of pixels from ${range[0]} to ${range[1]}.`);
            } else problems.push(`Unknown fonts field "${shown(key)}". Allowed: ui, mono, size, terminalSize.`);
         }
      }
   }
   if (value.radius !== undefined && !inRange(value.radius, THEME_LIMITS.radius)) {
      problems.push(`"radius" must be a number of pixels from ${THEME_LIMITS.radius[0]} to ${THEME_LIMITS.radius[1]}.`);
   }
   if (value.density !== undefined && (typeof value.density !== 'string' || !Object.hasOwn(DENSITY_SPACING, value.density))) {
      problems.push('"density" must be "compact", "default" or "comfortable".');
   }
   let wallpaper: Theme['wallpaper'];
   if (value.wallpaper !== undefined) {
      const given = value.wallpaper;
      if (!isObject(given)) problems.push('"wallpaper" must be an object.');
      else {
         wallpaper = given as Theme['wallpaper'];
         for (const key of Object.keys(given)) {
            if (key !== 'file' && key !== 'opacity') problems.push(`Unknown wallpaper field "${shown(key)}". Allowed: file, opacity.`);
         }
         if (typeof given.file !== 'string' || !isWallpaperName(given.file)) {
            problems.push('wallpaper.file must be the name of a .png, .jpg or .webp file in the themes folder, without a path, and not a Windows device name such as "aux.png".');
         }
         if (given.opacity !== undefined && !(inRange(given.opacity, [0, 1]) && Number(given.opacity) > 0)) {
            problems.push('wallpaper.opacity must be a number above 0 and at most 1.');
         }
      }
   }
   if (value.effects !== undefined) {
      const given = value.effects;
      if (!isObject(given)) problems.push('"effects" must be an object.');
      else {
         for (const [key, word] of Object.entries(given)) {
            if (key === 'background' || key === 'composer') {
               const words: readonly string[] = EFFECT_WORDS[key];
               if (typeof word !== 'string' || !words.includes(word)) {
                  problems.push(`effects.${key} must be ${words.map((one) => `"${one}"`).join(', ')}.`);
               }
            } else if (key === 'intensity') {
               if (!inRange(word, THEME_LIMITS.intensity)) problems.push('effects.intensity must be a number from 0.1 to 1.');
            } else problems.push(`Unknown effects field "${shown(key)}". Allowed: background, composer, intensity.`);
         }
      }
   }
   if (problems.length) return { problems };
   const theme: Theme = { id: name as string, label: (label as string).trim(), base: base as ThemeBase };
   if (colors) theme.colors = colors;
   if (terminal) theme.terminal = terminal;
   if (fonts) theme.fonts = fonts;
   if (value.radius !== undefined) theme.radius = value.radius as number;
   if (value.density !== undefined) theme.density = value.density as Density;
   if (wallpaper) theme.wallpaper = wallpaper;
   if (value.effects !== undefined) theme.effects = value.effects as ThemeEffects;
   return { theme, problems };
}

// The frosted composer (styles.css .composer-frost) and the snow behind it (effects.tsx) as [r, g, b, alpha]: the
// glass is the theme's background at `glass`, the bottom corners add `tint`, and a flake may fall behind. frostReadable
// checks text against exactly these, so a change to the CSS or the flakes must change them too.
// VI: Khung nhập kính mờ (styles.css .composer-frost) và tuyết phía sau (effects.tsx) dạng [r, g, b, alpha]: kính là nền
// VI: của theme ở mức `glass`, hai góc dưới phủ thêm `tint`, và một hạt tuyết có thể rơi phía sau. frostReadable kiểm chữ
// VI: theo đúng các giá trị này, nên đổi CSS hay hạt tuyết thì phải đổi ở đây.
export const FROST = {
   glass: 0.9,
   tint: { light: [186, 212, 238, 0.4], dark: [220, 235, 255, 0.1] },
   flake: { light: [110, 140, 178, 0.55], dark: [255, 255, 255, 0.7] },
} as const;
type Rgba = readonly [number, number, number, number];
const rgba = (hex: string): Rgba | undefined => {
   if (!HEX.test(hex)) return undefined;
   const digits = hex.length < 6 ? [...hex.slice(1)].map((digit) => digit + digit).join('') : hex.slice(1);
   const [r, g, b, a = 255] = (digits.match(/../g) ?? []).map((pair) => parseInt(pair, 16));
   return [r, g, b, a / 255];
};
const over = (top: Rgba, under: Rgba): Rgba => [
   top[0] * top[3] + under[0] * (1 - top[3]),
   top[1] * top[3] + under[1] * (1 - top[3]),
   top[2] * top[3] + under[2] * (1 - top[3]),
   1,
];
const luminance = (colour: Rgba) =>
   colour
      .slice(0, 3)
      .map((value) => value / 255)
      .map((value) => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4))
      .reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
const contrast = (a: Rgba, b: Rgba) => {
   const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
   return (light + 0.05) / (dark + 0.05);
};

// Whether text (foreground) and the labels and placeholder (mutedForeground) keep WCAG AA, 4.5:1, everywhere on the
// frosted composer: on the plain glass and under the corner frost, with the chat background or a flake behind. The
// colours are the ones in use (the theme's or its base's) as hex; anything else counts as unreadable. A theme that
// fails keeps the ordinary composer, so frost never makes a theme harder to read.
// VI: Chữ (foreground) và nhãn cùng placeholder (mutedForeground) có giữ WCAG AA, 4.5:1, ở mọi chỗ trên khung nhập kính
// VI: mờ không: trên kính trơn và dưới lớp sương ở góc, với nền chat hay một hạt tuyết phía sau. Màu là màu đang dùng (của
// VI: theme hay của base) dạng hex; thứ khác coi như không đọc được. Theme không đạt thì giữ khung nhập thường, nên kính
// VI: mờ không bao giờ làm theme khó đọc hơn.
export function frostReadable(colors: { background: string; foreground: string; mutedForeground: string }, dark: boolean) {
   const [background, foreground, muted] = [colors.background, colors.foreground, colors.mutedForeground].map(rgba);
   if (!background || !foreground || !muted) return false;
   const mode = dark ? 'dark' : 'light';
   const page = over(background, dark ? [0, 0, 0, 1] : [255, 255, 255, 1]);
   const surfaces = [page, over(FROST.flake[mode], page)].flatMap((behind) => {
      const glass = over([page[0], page[1], page[2], FROST.glass], behind);
      return [glass, over(FROST.tint[mode], glass)];
   });
   return [foreground, muted].every((text) => surfaces.every((surface) => contrast(over(text, surface), surface) >= 4.5));
}

export const kebab = (name: string) => name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);

// The CSS variables a checked theme sets. Names come only from the token lists above, never from the theme's keys.
// VI: Các biến CSS một theme đã kiểm tra đặt. Tên chỉ lấy từ danh sách token ở trên, không bao giờ từ khoá của theme.
export function themeVars(theme: Theme): Record<string, string> {
   const vars: Record<string, string> = {};
   for (const token of COLOR_TOKENS) {
      const colour = theme.colors?.[token];
      if (colour) vars[`--${kebab(token)}`] = colour;
   }
   for (const token of TERMINAL_TOKENS) {
      const colour = theme.terminal?.[token];
      if (colour) vars[`--terminal-${kebab(token)}`] = colour;
   }
   if (theme.fonts?.ui) vars['--ui-font'] = theme.fonts.ui;
   if (theme.fonts?.mono) vars['--mono-font'] = theme.fonts.mono;
   if (theme.fonts?.size) vars['--ui-size'] = `${theme.fonts.size}px`;
   if (theme.fonts?.terminalSize) vars['--terminal-size'] = String(theme.fonts.terminalSize);
   if (theme.radius !== undefined) vars['--radius'] = `${theme.radius}px`;
   const spacing = theme.density && DENSITY_SPACING[theme.density];
   if (spacing) vars['--spacing'] = spacing;
   return vars;
}

// Built-in presets after the palettes Antigravity ships (its Settings › Appearance › Preset), so Flowie offers at
// least as much out of the box. "Flowie Light" and "Flowie Dark" pin the look regardless of the Flowie page; with no
// theme applied, AI Workspace follows the page as before. High Contrast stands in for Antigravity's Strong contrast.
// VI: Preset dựng sẵn theo các bảng màu Antigravity có (Settings › Appearance › Preset của nó), để Flowie có sẵn ít nhất
// VI: chừng ấy. "Flowie Light" và "Flowie Dark" cố định giao diện bất kể trang Flowie; khi không áp dụng theme nào, AI
// VI: Workspace theo trang như trước. High Contrast thay cho chế độ Strong contrast của Antigravity.
const ansi = (colours: string) => {
   const values = colours.split(' ');
   return Object.fromEntries(TERMINAL_TOKENS.slice(5).map((token, index) => [token, values[index]]));
};
const palette = (
   colours: string
): Partial<Record<ColorToken, string>> => {
   const values = colours.split(' ');
   return Object.fromEntries(COLOR_TOKENS.map((token, index) => [token, values[index]]));
};
// Order of `palette`: background foreground card popover primary primaryForeground muted mutedForeground accent
// border ring destructive shellFrame sidebarAccent tabActive agentWorking agentQuestion agentDone unread added removed.
// VI: Thứ tự của `palette` như dòng trên; thứ tự của `ansi`: black red green yellow blue magenta cyan white rồi bản bright.
export const PRESETS: Theme[] = [
   { id: 'light', label: 'Flowie Light', base: 'light' },
   { id: 'dark', label: 'Flowie Dark', base: 'dark' },
   {
      id: 'nord',
      label: 'Nord',
      base: 'dark',
      colors: palette(
         '#2e3440 #eceff4 #3b4252 #3b4252f2 #88c0d0 #2e3440 #3b4252 #b2bbcb #434c5e #4c566a #81a1c1 #bf616a #272c36 #434c5e #4c566a #ebcb8b #d08770 #a3be8c #88c0d0 #a3be8c #bf616a'
      ),
      terminal: ansi('#3b4252 #bf616a #a3be8c #ebcb8b #81a1c1 #b48ead #88c0d0 #e5e9f0 #4c566a #bf616a #a3be8c #ebcb8b #81a1c1 #b48ead #8fbcbb #eceff4'),
   },
   {
      id: 'dracula',
      label: 'Dracula',
      base: 'dark',
      colors: palette(
         '#282a36 #f8f8f2 #343746 #343746f2 #bd93f9 #282a36 #343746 #b6bcd6 #44475a #44475a #6272a4 #ff5555 #21222c #44475a #4d5066 #f1fa8c #ffb86c #50fa7b #8be9fd #50fa7b #ff5555'
      ),
      terminal: ansi('#21222c #ff5555 #50fa7b #f1fa8c #bd93f9 #ff79c6 #8be9fd #f8f8f2 #6272a4 #ff6e6e #69ff94 #ffffa5 #d6acff #ff92df #a4ffff #ffffff'),
   },
   {
      id: 'tokyo-night',
      label: 'Tokyo Night',
      base: 'dark',
      colors: palette(
         '#1a1b26 #c0caf5 #24283b #24283bf2 #7aa2f7 #1a1b26 #24283b #9aa5ce #292e42 #2f3549 #565f89 #f7768e #16161e #292e42 #2f3549 #e0af68 #ff9e64 #9ece6a #7dcfff #9ece6a #f7768e'
      ),
      terminal: ansi('#15161e #f7768e #9ece6a #e0af68 #7aa2f7 #bb9af7 #7dcfff #a9b1d6 #414868 #f7768e #9ece6a #e0af68 #7aa2f7 #bb9af7 #7dcfff #c0caf5'),
   },
   {
      id: 'gruvbox-dark',
      label: 'Gruvbox Dark',
      base: 'dark',
      colors: palette(
         '#282828 #ebdbb2 #32302f #32302ff2 #fabd2f #282828 #3c3836 #bdae93 #3c3836 #504945 #7c6f64 #fb4934 #1d2021 #3c3836 #504945 #fabd2f #fe8019 #b8bb26 #83a598 #b8bb26 #fb4934'
      ),
      terminal: ansi('#282828 #cc241d #98971a #d79921 #458588 #b16286 #689d6a #a89984 #928374 #fb4934 #b8bb26 #fabd2f #83a598 #d3869b #8ec07c #ebdbb2'),
   },
   {
      id: 'solarized-light',
      label: 'Solarized Light',
      base: 'light',
      colors: palette(
         '#fdf6e3 #073642 #fffbf0 #fffbf0f0 #268bd2 #fdf6e3 #eee8d5 #586e75 #eee8d5 #e4dcc5 #93a1a1 #dc322f #eee8d5 #e4dcc5 #ddd6c1 #b58900 #cb4b16 #859900 #268bd2 #859900 #dc322f'
      ),
      terminal: ansi('#073642 #dc322f #859900 #b58900 #268bd2 #d33682 #2aa198 #eee8d5 #586e75 #cb4b16 #586e75 #657b83 #839496 #6c71c4 #93a1a1 #fdf6e3'),
   },
   {
      id: 'one-light',
      label: 'One Light',
      base: 'light',
      colors: palette(
         '#fafafa #383a42 #ffffff #fffffff0 #4078f2 #ffffff #f0f0f1 #62656f #e5e5e6 #dbdbdc #a0a1a7 #e45649 #eaeaeb #dbdbdc #d4d4d6 #c18401 #d75f00 #50a14f #4078f2 #50a14f #e45649'
      ),
      terminal: ansi('#383a42 #e45649 #50a14f #c18401 #4078f2 #a626a4 #0184bc #a0a1a7 #696c77 #e45649 #50a14f #c18401 #4078f2 #a626a4 #0184bc #fafafa'),
   },
   {
      id: 'high-contrast',
      label: 'High Contrast',
      base: 'dark',
      colors: palette(
         '#000000 #ffffff #0a0a0a #0a0a0af5 #ffd400 #000000 #1a1a1a #e6e6e6 #262626 #8a8a8a #ffd400 #ff6b6b #000000 #333333 #404040 #ffd400 #ff9f1c #3dff8b #5cc8ff #3dff8b #ff6b6b'
      ),
   },
   // A cold light theme with snow behind the chat and a frosted composer, as in the request's reference (DTD-1795).
   // Its id has the "flowie-" prefix because "winter" was a valid custom id before, and a built-in id hides a custom
   // theme of the same name.
   // VI: Theme sáng lạnh có tuyết rơi sau chat và khung nhập kính mờ, như ảnh tham chiếu của yêu cầu (DTD-1795). Id có
   // VI: tiền tố "flowie-" vì "winter" từng là id tự tạo hợp lệ, và id dựng sẵn sẽ che theme tự tạo trùng tên.
   {
      id: 'flowie-winter',
      label: 'Winter',
      base: 'light',
      colors: palette(
         '#f4f8fc #1c2b3a #ffffff #fffffff2 #2f6fb0 #ffffff #e8f0f7 #4f6275 #e3edf6 #d3e0ec #7fa6cc #d1434b #e6eef6 #dbe7f2 #d0deeb #b7791f #c05621 #2f855a #2f6fb0 #2f855a #d1434b'
      ),
      terminal: ansi('#1c2b3a #d1434b #2f855a #b7791f #2f6fb0 #8a4fb5 #1f7f8f #d3e0ec #4f6275 #e05d64 #38a169 #c98a2a #4a88c7 #a066c8 #2b97a8 #f4f8fc'),
      effects: { background: 'snow', composer: 'frost', intensity: 0.6 },
   },
];
