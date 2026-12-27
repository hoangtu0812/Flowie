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
const EFFECT_WORDS = { background: ['snow', 'rain', 'none'], composer: ['frost', 'none'] } as const;
const SNOW_SHAPES = ['dot', 'star', 'crystal', 'flake6'] as const;
type BackgroundKind = (typeof EFFECT_WORDS.background)[number];
type ComposerKind = (typeof EFFECT_WORDS.composer)[number];
export type SnowShape = (typeof SNOW_SHAPES)[number];
type Span = { min: number; max: number };
export type BackgroundEffect = {
   kind: BackgroundKind;
   density?: number;
   size?: Span;
   opacity?: Span;
   speed?: number;
   wind?: number;
   sway?: number;
   rotation?: number;
   shapes?: SnowShape[];
   color?: string;
   layers?: number;
};
export type ComposerEffect = {
   kind: ComposerKind;
   ledgeTop?: number;
   ledgeBottom?: number;
   waviness?: number;
   ledgeColor?: string;
   glassOpacity?: number;
   crystals?: number;
   crystalSize?: number;
   glow?: number;
};
export type SeasonalEffects = {
   sleigh?: false | { intervalSeconds: number };
   gifts?: number;
   hat?: boolean;
   lights?: false | { periodSeconds: number };
};

export type ThemeEffects = {
   seasonal?: SeasonalEffects;
   background?: BackgroundKind | BackgroundEffect;
   composer?: ComposerKind | ComposerEffect;
   intensity?: number;
};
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
const DEFAULT_WALLPAPER_OPACITY = 1;

// Both the chat veil and the frost contrast gate use the opacity of the image actually loaded.
// VI: Lớp phủ nền chat và phép kiểm tra độ tương phản của khung kính mờ dùng độ đục của ảnh thực sự đã tải.
export function activeWallpaperOpacity(theme: ActiveTheme | undefined): number {
   return theme?.wallpaperUrl ? theme.wallpaper?.opacity ?? DEFAULT_WALLPAPER_OPACITY : 0;
}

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
const BACKGROUND_NUMBERS: Record<string, readonly [number, number]> = {
   density: [0, 1], speed: [0.1, 3], wind: [-1, 1], sway: [0, 1], rotation: [0, 1], layers: [1, 4],
};
const COMPOSER_NUMBERS: Record<string, readonly [number, number]> = {
   ledgeTop: [0, 24], ledgeBottom: [0, 24], waviness: [0, 1], glassOpacity: [0.5, 1],
   crystals: [0, 30], crystalSize: [2, 12], glow: [0, 1],
};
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

function checkEffect(group: 'background' | 'composer', value: unknown, problems: string[]) {
   const field = `effects.${group}`;
   const kinds: readonly unknown[] = EFFECT_WORDS[group];
   if (kinds.includes(value)) return;
   if (!isObject(value) || !kinds.includes(value.kind)) {
      problems.push(`${field} must be one of ${kinds.join(', ')} or an object with one of those kinds.`);
   }
   if (!isObject(value)) return;
   const numbers = group === 'background' ? BACKGROUND_NUMBERS : COMPOSER_NUMBERS;
   for (const [key, entry] of Object.entries(value)) {
      const path = `${field}.${shown(key)}`;
      if (key === 'kind') continue;
      if (Object.hasOwn(numbers, key)) {
         const range = numbers[key];
         const integer = key === 'layers' || key === 'crystals';
         if (!inRange(entry, range) || (integer && !Number.isInteger(entry))) {
            problems.push(`${path} must be ${integer ? 'an integer' : 'a number'} from ${range[0]} to ${range[1]}.`);
         }
      } else if (group === 'background' && (key === 'size' || key === 'opacity')) {
         const range = key === 'size' ? [1, 24] as const : [0, 1] as const;
         if (!isObject(entry) || Object.keys(entry).some((bound) => bound !== 'min' && bound !== 'max') ||
             !inRange(entry.min, range) || !inRange(entry.max, range) || Number(entry.min) > Number(entry.max)) {
            problems.push(`${path} must contain only numeric min and max from ${range[0]} to ${range[1]}, with min <= max.`);
         }
      } else if (group === 'background' && key === 'shapes') {
         const allowed: readonly unknown[] = SNOW_SHAPES;
         if (!Array.isArray(entry) || entry.length > allowed.length ||
             new Set(entry).size !== entry.length || ![...entry].every((shape) => allowed.includes(shape))) {
            problems.push(`${path} must be an array of unique shapes from ${allowed.join(', ')}.`);
         }
      } else if (key === (group === 'background' ? 'color' : 'ledgeColor')) {
         if (typeof entry !== 'string' || !HEX.test(entry)) problems.push(`${path} must be a hex colour.`);
      } else {
         problems.push(`Unknown effect field "${path}".`);
      }
   }
}

const SEASONAL_RANGES = {
   sleigh: { key: 'intervalSeconds', range: [30, 180] },
   lights: { key: 'periodSeconds', range: [5, 20] },
} as const;

function checkSeasonal(value: unknown, problems: string[]) {
   const name = 'effects.seasonal';
   if (!isObject(value)) {
      problems.push(`${name} must be an object.`);
      return;
   }
   for (const [key, entry] of Object.entries(value)) {
      const field = `${name}.${shown(key)}`;
      switch (key) {
         case 'hat':
            if (typeof entry !== 'boolean') problems.push(`${field} must be a boolean.`);
            break;
         case 'gifts':
            if (!inRange(entry, [0, 4]) || !Number.isInteger(entry))
               problems.push(`${field} must be an integer from 0 to 4.`);
            break;
         case 'sleigh':
         case 'lights': {
            const { key: parameter, range } = SEASONAL_RANGES[key];
            if (entry !== false &&
                (!isObject(entry) || Object.keys(entry).length !== 1 ||
                 !Object.hasOwn(entry, parameter) || !inRange(entry[parameter], range))) {
               problems.push(`${field} must be false or contain only ${parameter} from ${range[0]} to ${range[1]}.`);
            }
            break;
         }
         default:
            problems.push(`Unknown effect field "${field}".`);
      }
   }
}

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
               checkEffect(key, word, problems);
            } else if (key === 'seasonal') {
               checkSeasonal(word, problems);
            } else if (key === 'intensity') {
               if (!inRange(word, THEME_LIMITS.intensity)) problems.push('effects.intensity must be a number from 0.1 to 1.');
            } else problems.push(`Unknown effects field "${shown(key)}". Allowed: background, composer, seasonal, intensity.`);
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

// The CSS glass uses the theme background at `glass` opacity. The corners and their crystals share `tint`, and
// the snow canvas uses `flake` as its composite colour and opacity cap, including where sprites overlap.
// VI: Kính CSS dùng nền theme ở độ mờ `glass`. Các góc và bông trên kính dùng chung màu `tint`, còn canvas tuyết
// VI: dùng `flake` làm màu và giới hạn độ mờ tổng, kể cả nơi các sprite chồng nhau.
export const FROST = {
   glass: 0.9,
   tint: { light: [186, 212, 238, 0.26], dark: [220, 235, 255, 0.06] },
   crystalOpacity: 0.65,
   flake: { light: [110, 140, 178, 0.55], dark: [255, 255, 255, 0.7] },
   rain: { light: [80, 110, 150, 0.3], dark: [185, 205, 235, 0.32] },
} as const;
type Rgba = readonly [number, number, number, number];
const rgba = (hex: string): Rgba | undefined => {
   if (!HEX.test(hex)) return undefined;
   const digits = hex.length < 6 ? [...hex.slice(1)].map((digit) => digit + digit).join('') : hex.slice(1);
   const [r, g, b, a = 255] = (digits.match(/../g) ?? []).map((pair) => parseInt(pair, 16));
   return [r, g, b, a / 255];
};

export function resolveEffects(effects: ThemeEffects | undefined, dark: boolean) {
   const background: BackgroundEffect = typeof effects?.background === 'object' ? effects.background : { kind: effects?.background ?? 'none' };
   const composer: ComposerEffect = typeof effects?.composer === 'object' ? effects.composer : { kind: effects?.composer ?? 'none' };
   const rain = background.kind === 'rain';
   const mode = dark ? 'dark' : 'light';
   const fallback = FROST[rain ? 'rain' : 'flake'][mode];
   const [r, g, b, alpha] = (background.color && rgba(background.color)) || [fallback[0], fallback[1], fallback[2], 1];
   const opacity = background.opacity ?? { min: fallback[3] * 0.55, max: fallback[3] };
   const shapes: readonly (SnowShape | 'streak')[] = background.shapes ?? (rain ? ['streak'] : ['dot', 'star', 'flake6']);
   return {
      seasonal: effects?.seasonal,
      background: {
         kind: background.kind, shapes, opacity, color: [r, g, b, alpha] as Rgba,
         density: background.density ?? effects?.intensity ?? 0.6,
         size: background.size ?? (rain ? { min: 9, max: 18 } : { min: 2, max: 10 }),
         speed: background.speed ?? 1, wind: background.wind ?? (rain ? 0.2 : 0),
         sway: background.sway ?? (rain ? 0 : 0.6), rotation: background.rotation ?? (rain ? 0 : 0.4),
         layers: background.layers ?? 3,
      },
      composer: {
         kind: composer.kind, ledgeTop: composer.ledgeTop ?? 14, ledgeBottom: composer.ledgeBottom ?? 10,
         waviness: composer.waviness ?? 0.48, ledgeColor: composer.ledgeColor ?? (dark ? '#cbddef' : '#ffffff'),
         glassOpacity: composer.glassOpacity ?? FROST.glass, crystals: composer.crystals ?? 8,
         crystalSize: composer.crystalSize ?? 7, glow: composer.glow ?? 0.5,
      },
   };
}

export type ResolvedEffects = ReturnType<typeof resolveEffects>;

// Density scales by area, then saturates at one screenful. The cap applies across all shapes and layers.
// VI: Mật độ tăng theo diện tích rồi dừng ở một màn hình. Giới hạn tính chung mọi hình và lớp.
export function effectParticleCount(width: number, height: number, effect: ResolvedEffects['background']) {
   if (effect.kind === 'none' || effect.opacity.max === 0 || effect.color[3] === 0 || !effect.shapes.length) return 0;
   const cap = effect.kind === 'snow' ? 120 : 200;
   return Math.round(cap * effect.density * Math.min(1, (width * height) / (960 * 640)));
}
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

// Require AA on the plain background and at maximum particle opacity. With a fixed ink colour,
// intermediate opacities stay between those luminances when the RGB channels move together.
// VI: Yêu cầu AA trên nền gốc và tại độ mờ hạt tối đa. Với màu mực cố định, khi các kênh RGB cùng chiều,
// VI: độ sáng ở các mức mờ trung gian nằm giữa hai điểm này.
export function backgroundReadable(colors: Theme['colors'], effect: ResolvedEffects['background']) {
   const background = rgba(colors?.background ?? '');
   if (!background || background[3] !== 1) return false;
   const [r, g, b, alpha] = effect.color;
   const particle = over([r, g, b, effect.opacity.max * alpha], background);
   const low: Rgba = [Math.min(background[0], particle[0]), Math.min(background[1], particle[1]), Math.min(background[2], particle[2]), 1];
   const high: Rgba = [Math.max(background[0], particle[0]), Math.max(background[1], particle[1]), Math.max(background[2], particle[2]), 1];
   return [colors?.foreground, colors?.mutedForeground].every((value) => {
      const text = rgba(value ?? '');
      return !!text && text[3] === 1 &&
         (luminance(text) > luminance(high) && contrast(text, high) >= 4.5 ||
          luminance(text) < luminance(low) && contrast(text, low) >= 4.5);
   });
}

// Try the selected opacity first, then a subtler overlay. If neither keeps the text readable,
// suppress the effect on this surface. Desktop's chat continues to use the selected parameters.
// VI: Thử độ mờ đã chọn trước, rồi lớp phủ nhẹ hơn. Nếu cả hai đều khó đọc,
// VI: tắt hiệu ứng trên bề mặt này. Chat Desktop vẫn dùng tham số đã chọn.
export function readableBackground(colors: Theme['colors'], effect: ResolvedEffects['background']) {
   if (backgroundReadable(colors, effect)) return effect;
   const max = Math.min(effect.opacity.max, 0.3);
   const softened = { ...effect, opacity: { min: Math.min(effect.opacity.min, max), max } };
   return backgroundReadable(colors, softened) ? softened : undefined;
}

// Whether text (foreground) and the labels and placeholder (mutedForeground) keep WCAG AA, 4.5:1, everywhere on the
// frosted composer: on plain glass, under corner frost and under overlapping crystals, over the chat or snow. The
// colours are the ones in use (the theme's or its base's) as hex; anything else counts as unreadable. A theme that
// fails keeps the ordinary composer, so frost never makes a theme harder to read.
// VI: Chữ (foreground) và nhãn cùng placeholder (mutedForeground) có giữ WCAG AA, 4.5:1, ở mọi chỗ trên khung nhập kính
// VI: mờ không: trên kính trơn, dưới lớp sương ở góc và dưới bông chồng lên sương, với nền chat hay tuyết phía sau. Màu đang dùng (của
// VI: theme hay của base) dạng hex; thứ khác coi như không đọc được. Theme không đạt thì giữ khung nhập thường, nên kính
// VI: mờ không bao giờ làm theme khó đọc hơn.
export function frostReadable(
   colors: { background: string; foreground: string; mutedForeground: string },
   dark: boolean,
   effects = resolveEffects({ background: 'snow', composer: 'frost' }, dark),
   wallpaperOpacity = 0
) {
   const [background, foreground, muted] = [colors.background, colors.foreground, colors.mutedForeground].map(rgba);
   if (!background || !foreground || !muted) return false;
   const mode = dark ? 'dark' : 'light';
   const black: Rgba = [0, 0, 0, 1];
   const white: Rgba = [255, 255, 255, 1];
   const page = over(background, dark ? black : white);
   const tint = FROST.tint[mode];
   const crystal: Rgba = [tint[0], tint[1], tint[2], tint[3] * FROST.crystalOpacity];
   const { background: motion, composer } = effects;
   const veil: Rgba = [background[0], background[1], background[2], background[3] * (1 - wallpaperOpacity)];
   const backgrounds = wallpaperOpacity || background[3] < 1 ? [over(veil, black), over(veil, white)] : [page];
   const [r, g, b, alpha] = motion.color;
   const particle: Rgba = [r, g, b, effectParticleCount(960, 640, motion) ? motion.opacity.max * alpha : 0];
   const surfaces = backgrounds.flatMap((under) => [under, over(particle, under)]).flatMap((behind) => {
      const glass = over([background[0], background[1], background[2], background[3] * composer.glassOpacity], behind);
      const corner = over(tint, glass);
      return composer.crystals ? [glass, corner, over(crystal, corner)] : [glass, corner];
   });
   // Bound each channel across the layers to cover intermediate pixels from blur and anti-aliasing.
   // VI: Chặn từng kênh màu qua các lớp để tính cả pixel trung gian do làm mờ và khử răng cưa.
   for (const bound of [Math.min, Math.max]) {
      surfaces.push([bound(...surfaces.map(([r]) => r)), bound(...surfaces.map(([, g]) => g)), bound(...surfaces.map(([, , b]) => b)), 1]);
   }
   return [foreground, muted].every((text) => {
      const lighterText = luminance(over(text, surfaces[0])) > luminance(surfaces[0]);
      return surfaces.every((surface) => {
         const ink = over(text, surface);
         return (luminance(ink) > luminance(surface)) === lighterText && contrast(ink, surface) >= 4.5;
      });
   });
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

// What Flowie Desktop paints with (DTD-2156): themeVars and what follows from them, so the light, the tile in front and the code change
// with the theme too. The accent is the theme's primary when that has a colour of its own, else its ring. Words in a status colour, the
// accent and the code are moved towards the text colour until they can be read on the page and on a card.
// VI: Những gì Flowie Desktop dùng để vẽ (DTD-2156): themeVars và những màu suy ra từ đó, để quầng sáng, ô đang chọn và code cũng đổi
// VI: theo theme. Màu nhấn là primary của theme khi nó thật sự có màu, nếu không thì là ring. Chữ màu trạng thái, màu nhấn và code được
// VI: kéo về phía màu chữ cho tới khi đọc được trên nền trang và trên thẻ.
const PLAIN = { light: ['#fbfbfa', '#1b1c20', '#ffffff'], dark: ['#0f0f12', '#ededed', '#17171a'] } as const;
const CODE = { keyword: 'magenta', string: 'green', value: 'yellow', name: 'blue', type: 'cyan' } as const;
export function paneVars(theme: Theme): Record<string, string> {
   const vars = themeVars(theme);
   const { colors = {}, terminal = {} } = theme;
   const [page, ink, card] = (['background', 'foreground', 'card'] as const).map((token, index) => rgba(colors[token] ?? '') ?? rgba(PLAIN[theme.base][index])!);
   const readable = (colour: string) => {
      const from = rgba(colour)!;
      for (let share = 0; ; share += 0.05) {
         const mixed = over([ink[0], ink[1], ink[2], share], from);
         if (share >= 1 || Math.min(contrast(mixed, page), contrast(mixed, card)) >= 4.55) {
            return share ? `#${mixed.slice(0, 3).map((value) => Math.round(value).toString(16).padStart(2, '0')).join('')}` : colour;
         }
      }
   };
   for (const token of ['agentWorking', 'agentQuestion', 'agentDone', 'destructive'] as const) {
      if (colors[token]) vars[`--${kebab(token)}`] = readable(colors[token]);
   }
   const primary = rgba(colors.primary ?? '')?.slice(0, 3);
   const accent = primary && Math.max(...primary) - Math.min(...primary) > 40 ? colors.primary : colors.ring;
   if (accent) vars['--hot'] = readable(accent);
   for (const [part, token] of Object.entries(CODE)) {
      const colour = terminal[token];
      if (colour) vars[`--code-${part}`] = readable(colour);
   }
   if (terminal.magenta && colors.mutedForeground) vars['--code-comment'] = colors.mutedForeground;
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
   // Two of Flowie's own, near black and steel blue. VI: Hai theme của riêng Flowie, gần đen và xanh thép.
   {
      id: 'deep-night',
      label: 'Deep Night',
      base: 'dark',
      colors: palette(
         '#080b11 #e6e9ef #0f141c #0f141cf2 #e6e9ef #080b11 #171d26 #98a2b3 #171d26 #212936 #7db0ff #ff8088 #030508 #0f141c #212936 #f2c14e #ff9d5c #63d39b #7db0ff #63d39b #ff8088'
      ),
      terminal: ansi('#171d26 #ff7b7f #52d49b #e8bf55 #7aa2ff #c4a3ff #63cfe8 #c9d1dc #5d6878 #ff9a9d #7fe0b5 #f2d27e #a0bdff #d8c1ff #8fdff1 #f5f7fa'),
   },
   {
      id: 'blue-steel',
      label: 'Blue Steel',
      base: 'dark',
      colors: palette(
         '#16202b #e0e9f2 #1d2936 #1d2936f2 #e0e9f2 #16202b #263544 #a5b6c7 #263544 #2f4152 #74c4ec #ff8a8f #0e161e #1d2936 #2f4152 #f0c35a #ffa062 #72d3a0 #74c4ec #72d3a0 #ff8a8f'
      ),
      terminal: ansi('#263544 #ff7b7f #52d49b #e8bf55 #7aa2ff #c4a3ff #63cfe8 #cbd7e3 #6b7f92 #ff9a9d #7fe0b5 #f2d27e #a0bdff #d8c1ff #8fdff1 #f3f7fb'),
   },
   {
      id: 'nord',
      label: 'Nord',
      base: 'dark',
      colors: palette(
         '#2e3440 #eceff4 #3b4252 #3b4252f2 #88c0d0 #2e3440 #3b4252 #b4bdcc #434c5e #4c566a #81a1c1 #bf616a #272c36 #434c5e #4c566a #ebcb8b #d08770 #a3be8c #88c0d0 #a3be8c #bf616a'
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
         '#fdf6e3 #073642 #fffbf0 #fffbf0f0 #268bd2 #fdf6e3 #eee8d5 #4b5f66 #eee8d5 #e4dcc5 #93a1a1 #dc322f #eee8d5 #e4dcc5 #ddd6c1 #b58900 #cb4b16 #859900 #268bd2 #859900 #dc322f'
      ),
      terminal: ansi('#073642 #dc322f #859900 #b58900 #268bd2 #d33682 #2aa198 #eee8d5 #586e75 #cb4b16 #586e75 #657b83 #839496 #6c71c4 #93a1a1 #fdf6e3'),
   },
   {
      id: 'one-light',
      label: 'One Light',
      base: 'light',
      colors: palette(
         '#fafafa #383a42 #ffffff #fffffff0 #4078f2 #ffffff #f0f0f1 #5b5e68 #e5e5e6 #dbdbdc #a0a1a7 #e45649 #eaeaeb #dbdbdc #d4d4d6 #c18401 #d75f00 #50a14f #4078f2 #50a14f #e45649'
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
   // Winter uses cool whites for chat and ice blue for the sidebar. The prefix keeps "winter" available as a custom id.
   // VI: Winter dùng trắng lạnh cho chat và xanh băng cho sidebar. Tiền tố giữ "winter" làm id tùy chỉnh.
   {
      id: 'flowie-winter',
      label: 'Winter',
      base: 'light',
      colors: palette(
         '#f9fcff #203247 #ffffff #fbfdfff7 #29619a #ffffff #e8f2fb #465e76 #e0eefb #d2e3f3 #5687b7 #c83b47 #eaf3fc #dcebf9 #d7e8f8 #9a6017 #a84820 #27724d #29619a #27724d #c83b47'
      ),
      terminal: ansi('#1c2b3a #d1434b #2f855a #b7791f #2f6fb0 #8a4fb5 #1f7f8f #d3e0ec #4f6275 #e05d64 #38a169 #c98a2a #4a88c7 #a066c8 #2b97a8 #f4f8fc'),
      effects: {
         background: {
            kind: 'snow', density: 0.82, size: { min: 3, max: 15 }, opacity: { min: 0.24, max: 0.83 },
            speed: 0.8, wind: 0.12, sway: 0.6, rotation: 0.32, shapes: ['dot', 'star', 'crystal', 'flake6'],
            color: '#638fc4', layers: 4,
         },
         composer: {
            kind: 'frost', ledgeTop: 22, ledgeBottom: 16, waviness: 0.65, ledgeColor: '#ffffff',
            glassOpacity: 0.94, crystals: 14, crystalSize: 10, glow: 0.72,
         },
      },
   },
   {
      id: 'flowie-christmas',
      label: 'Christmas',
      base: 'dark',
      colors: palette(
         '#0d2118 #fbf5e9 #12291f #163226 #ff5f69 #1a0507 #183a2c #d6e3d9 #1e4434 #2a5242 #f1c35b #ff8a8a #0a1a13 #143023 #143023 #f1c35b #ff9b9f #8fdca5 #f1c35b #8fdca5 #ff8f95'
      ),
      terminal: ansi('#142b23 #ec8188 #92d9a6 #f3c371 #8fc5ed #deaac4 #92d7cf #f2f2dc #657c6c #ff9b9f #a4e7b5 #ffdd93 #b1dafa #efbdd5 #b8eee5 #fff8ee'),
      effects: {
         background: {
            kind: 'snow', density: 0.6, size: { min: 3, max: 14 }, opacity: { min: 0.2, max: 0.32 },
            speed: 0.72, sway: 0.42, rotation: 0.3, shapes: ['dot', 'flake6', 'star'], color: '#fff3d8',
         },
         seasonal: { sleigh: { intervalSeconds: 45 }, gifts: 4, hat: true, lights: { periodSeconds: 7 } },
      },
   },
];
