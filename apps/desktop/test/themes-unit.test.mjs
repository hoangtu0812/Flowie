// AI Workspace themes without the app (DTD-1783): the check refuses anything that is not a known token with a valid
// value, so no CSS, script, URL or path can travel in a theme; every preset passes it; the CSS variables come only
// from known names; the store saves, applies, resets, removes and reads wallpapers safely; the CLI reads --file.
// VI: Theme của AI Workspace không cần app (DTD-1783): phép kiểm tra từ chối mọi thứ không phải token đã biết với giá trị
// VI: hợp lệ, nên không CSS, script, URL hay đường dẫn nào đi theo theme được; mọi preset đều qua; biến CSS chỉ lấy từ
// VI: tên đã biết; store lưu, áp dụng, về mặc định, xoá và đọc hình nền an toàn; CLI đọc --file.
import assert from 'node:assert/strict';
import { closeSync, linkSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { after, test } from 'node:test';

const require = createRequire(import.meta.url);
const { activeWallpaperOpacity, checkTheme, effectParticleCount, frostReadable, resolveEffects, themeVars, PRESETS, COLOR_TOKENS, TERMINAL_TOKENS } = require('../dist/ai/theme-format.js');
const { ThemeStore } = require('../dist/ai/themes.js');
const { clean, commandOf, parse, show, withFiles } = require('../dist/cli.js');

const root = mkdtempSync(join(tmpdir(), 'flowie-themes-'));
after(() => rmSync(root, { recursive: true, force: true }));

const calm = {
   id: 'calm-green',
   label: 'Calm Green',
   base: 'dark',
   colors: { background: '#1b2120', foreground: '#dfe7e2', primary: '#5fb87f', border: '#ffffff14' },
   terminal: { green: '#5fb87f', brightGreen: '#7fd39b' },
   fonts: { ui: "Inter, 'Segoe UI', sans-serif", mono: '"JetBrains Mono", monospace', size: 14, terminalSize: 13 },
   radius: 4,
   density: 'compact',
   wallpaper: { file: 'leaves.png', opacity: 0.3 },
};

test('a theme made only of known tokens with valid values is accepted as written', async () => {
   const { theme, problems } = checkTheme(calm);
   assert.deepEqual(problems, []);
   assert.deepEqual(theme, calm);
   // Left out, label is the id and base is dark. VI: Bỏ trống thì label là id và base là dark.
   assert.deepEqual(checkTheme({}, 'bare').theme, { id: 'bare', label: 'bare', base: 'dark' });
});

test('CSS, script, URLs, paths, unknown fields and out-of-range values are refused, each with its reason', async () => {
   const refused = (change, words) => {
      const { theme, problems } = checkTheme({ ...calm, ...change });
      assert.equal(theme, undefined, JSON.stringify(change));
      assert.ok(problems.some((problem) => problem.includes(words)), `${JSON.stringify(change)}: ${problems.join(' | ')}`);
   };
   refused({ colors: { background: 'red; background-image: url(https://x)' } }, 'colors.background');
   refused({ colors: { background: 'var(--x)' } }, 'colors.background');
   refused({ colors: { background: 'rgb(0 0 0)' } }, 'colors.background');
   refused({ colors: { 'background-image': '#000' } }, 'Unknown colors token');
   refused({ terminal: { red: 'expression(alert(1))' } }, 'terminal.red');
   refused({ fonts: { ui: 'x; } body { display: none' } }, 'fonts.ui');
   refused({ fonts: { mono: "url('https://x/font.woff')" } }, 'fonts.mono');
   refused({ fonts: { size: 40 } }, 'fonts.size');
   refused({ fonts: { weight: 700 } }, 'Unknown fonts field');
   refused({ radius: -1 }, '"radius"');
   refused({ density: 'tiny' }, '"density"');
   refused({ density: ['compact'] }, '"density"');
   refused({ css: 'body { color: red }' }, 'Unknown field "css"');
   refused({ wallpaper: { file: '../secret.png' } }, 'wallpaper.file');
   refused({ wallpaper: { file: 'C:/x.png' } }, 'wallpaper.file');
   refused({ wallpaper: { file: 'https://x/y.png' } }, 'wallpaper.file');
   refused({ wallpaper: { file: 'art.svg' } }, 'wallpaper.file');
   refused({ wallpaper: { file: 'a.png', opacity: 0 } }, 'wallpaper.opacity');
   refused({ id: 'Bad Id' }, '"id"');
   refused({ id: 'nord' }, 'built-in');
   refused({ id: 'active' }, 'built-in');
   refused({ label: 'two\nlines' }, '"label"');
   refused({ label: null }, '"label"');
   refused({ base: 'sepia' }, '"base"');
   refused({ base: null }, '"base"');
   assert.match(checkTheme({ id: 'a' }, 'b').problems.join(' '), /saved as "b"/);
   assert.deepEqual(checkTheme([]).problems, ['A theme is a JSON object.']);
});

// Theme effects (DTD-1795): only the listed words and an intensity in range; anything else refuses the whole theme.
// VI: Hiệu ứng theme (DTD-1795): chỉ các từ trong danh sách và cường độ trong khoảng; thứ khác làm cả theme bị từ chối.
test('effects take only the listed words and an intensity from 0.1 to 1, with no coercion', async () => {
   for (const effects of [
      { background: 'snow', composer: 'frost', intensity: 0.6 },
      { background: 'rain' },
      { background: 'none', composer: 'none' },
      { intensity: 0.1 },
      { intensity: 1 },
      {},
   ]) {
      const { theme, problems } = checkTheme({ ...calm, effects });
      assert.deepEqual(problems, [], JSON.stringify(effects));
      assert.deepEqual(theme.effects, effects);
   }
   const refused = (effects, words) => {
      const { theme, problems } = checkTheme({ ...calm, effects });
      assert.equal(theme, undefined, JSON.stringify(effects));
      assert.ok(problems.some((problem) => problem.includes(words)), `${JSON.stringify(effects)}: ${problems.join(' | ')}`);
   };
   refused('snow', '"effects" must be an object');
   refused(['snow'], '"effects" must be an object');
   refused(null, '"effects" must be an object');
   refused({ background: 'fireworks' }, 'effects.background');
   refused({ background: 'Snow' }, 'effects.background');
   refused({ background: ['snow'] }, 'effects.background');
   refused({ composer: 'glass' }, 'effects.composer');
   refused({ composer: true }, 'effects.composer');
   refused({ intensity: 0 }, 'effects.intensity');
   refused({ intensity: 1.5 }, 'effects.intensity');
   refused({ intensity: '0.5' }, 'effects.intensity');
   refused({ intensity: Number.NaN }, 'effects.intensity');
   refused({ script: 'alert(1)' }, 'Unknown effects field "script"');
   refused({ css: 'body{}' }, 'Unknown effects field "css"');
   // A theme without effects is read exactly as before. VI: Theme không có effects được đọc y như trước.
   assert.equal('effects' in checkTheme(calm).theme, false);
   assert.deepEqual(Object.keys(themeVars({ ...calm, effects: { background: 'snow' } })), Object.keys(themeVars(calm)));
});

test('the built-in Winter theme is light with snow and a frosted composer', async () => {
   const winter = PRESETS.find(({ id }) => id === 'flowie-winter');
   assert.equal(winter.label, 'Winter');
   assert.equal(winter.base, 'light');
   assert.equal(winter.effects.background.kind, 'snow');
   assert.equal(winter.effects.composer.kind, 'frost');
   assert.match(checkTheme({ id: 'flowie-winter' }).problems.join(' '), /built-in/);
   // "winter" was a valid custom id before Winter existed and still is. VI: "winter" là id tự tạo hợp lệ trước khi có Winter và vẫn hợp lệ.
   assert.deepEqual(checkTheme({ id: 'winter' }).problems, []);
});

test('a custom theme named winter from before the built-in keeps working and stays in use', async () => {
   const folder = join(root, 'upgrade');
   mkdirSync(folder);
   writeFileSync(join(folder, 'winter.json'), JSON.stringify({ id: 'winter', label: 'My Winter', base: 'dark' }));
   writeFileSync(join(folder, 'active.json'), JSON.stringify({ id: 'winter' }));
   const store = new ThemeStore(folder, () => {});
   assert.deepEqual(store.active(), { id: 'winter', label: 'My Winter', base: 'dark' });
   const listed = store.list();
   const mine = listed.find(({ id }) => id === 'winter');
   assert.equal(mine.source, 'custom');
   assert.equal(mine.active, true);
   assert.equal(mine.problems, undefined);
   assert.equal(listed.find(({ id }) => id === 'flowie-winter').active, false);
   assert.equal(listed.filter(({ active }) => active).length, 1);
});

// A person's file always wins over a built-in of the same id, for every built-in: the built-in is not offered while
// the file is there, nothing on disk is rewritten, and exactly one row is in use.
// VI: File của người dùng luôn thắng theme dựng sẵn trùng id, với mọi theme dựng sẵn: theme dựng sẵn không được đưa ra khi
// VI: file còn đó, không gì trên đĩa bị ghi lại, và đúng một dòng đang dùng.
test('a custom file with a built-in id wins over that built-in and keeps its selection', async () => {
   const folder = join(root, 'shadow');
   mkdirSync(folder);
   const mine = { id: 'flowie-winter', label: 'My Winter', base: 'dark', colors: { background: '#101820' } };
   const myNord = { id: 'nord', label: 'My Nord', base: 'light' };
   writeFileSync(join(folder, 'flowie-winter.json'), JSON.stringify(mine));
   writeFileSync(join(folder, 'nord.json'), JSON.stringify(myNord));
   writeFileSync(join(folder, 'active.json'), JSON.stringify({ id: 'flowie-winter' }));
   const before = readdirSync(folder).map((name) => [name, readFileSync(join(folder, name), 'utf8')]);
   const store = new ThemeStore(folder, () => {});

   assert.deepEqual(store.active(), mine);
   const listed = store.list();
   for (const [id, theme] of [['flowie-winter', mine], ['nord', myNord]]) {
      const rows = listed.filter((entry) => entry.id === id);
      assert.equal(rows.length, 1, `one ${id} row`);
      assert.equal(rows[0].source, 'custom');
      assert.equal(rows[0].problems, undefined);
      assert.deepEqual(rows[0].theme, theme);
   }
   assert.deepEqual(listed.filter(({ active }) => active).map(({ id }) => id), ['flowie-winter']);
   assert.deepEqual(readdirSync(folder).map((name) => [name, readFileSync(join(folder, name), 'utf8')]), before, 'nothing on disk changed');

   // Applying either id applies the person's theme; their file can be edited under its own id.
   // VI: Áp dụng id nào cũng áp dụng theme của người dùng; file của họ sửa được dưới chính id đó.
   assert.deepEqual(await store.apply('nord'), myNord);
   assert.deepEqual(store.active(), myNord);
   await store.save('nord', { ...myNord, label: 'My Nord 2' });
   assert.equal(store.active().label, 'My Nord 2');
   // Removing the file brings the built-in back. VI: Xoá file thì theme dựng sẵn trở lại.
   await store.remove('flowie-winter');
   assert.equal(store.list().find(({ id }) => id === 'flowie-winter').source, 'built-in');
   assert.equal(store.get('flowie-winter').label, 'Winter');
   // A new file still cannot take a built-in id. VI: File mới vẫn không được lấy id dựng sẵn.
   await assert.rejects(store.save('dracula', { label: 'Mine' }), /built-in/);
});

// The frost keeps WCAG AA for text and labels or is not used. VI: Kính mờ giữ WCAG AA cho chữ và nhãn, không thì không dùng.
test('frost is allowed only when text and labels keep 4.5:1 on the glass and under the corner frost', async () => {
   const winter = PRESETS.find(({ id }) => id === 'flowie-winter').colors;
   assert.equal(frostReadable(winter, false), true);
   // The base looks: Flowie Light and Flowie Dark. VI: Giao diện gốc: Flowie Light và Flowie Dark.
   assert.equal(frostReadable({ background: '#ffffff', foreground: '#0a0a0a', mutedForeground: '#696969' }, false), true);
   assert.equal(frostReadable({ background: '#0a0a0a', foreground: '#f0f0f0', mutedForeground: '#a3a3a3' }, true), true);
   assert.equal(frostReadable({ background: '#0f1724', foreground: '#e6eef8', mutedForeground: '#9fb2c8' }, true), true);
   // Labels at 4.54:1 on white pass on the ordinary composer but not under the frost. VI: Nhãn 4.54:1 trên nền trắng đạt ở khung thường nhưng không đạt dưới sương.
   assert.equal(frostReadable({ background: '#ffffff', foreground: '#0a0a0a', mutedForeground: '#767676' }, false), false);
   assert.equal(frostReadable({ background: '#1e1e1e', foreground: '#6a6a6a', mutedForeground: '#a3a3a3' }, true), false);
   assert.equal(frostReadable({ background: 'oklch(1 0 0)', foreground: '#000', mutedForeground: '#000' }, false), false);
   assert.equal(frostReadable({ background: '#fff', foreground: '#000', mutedForeground: '#000' }, false), true);
});

test('every preset is a valid theme with every colour set', async () => {
   for (const preset of PRESETS) {
      const { problems } = checkTheme({ ...preset, id: `copy-${preset.id}` });
      assert.deepEqual(problems, [], preset.id);
      if (preset.colors) assert.equal(Object.keys(preset.colors).length, COLOR_TOKENS.length, preset.id);
      if (preset.terminal) assert.equal(Object.keys(preset.terminal).length, TERMINAL_TOKENS.length - 5, preset.id);
   }
});

test('the CSS variables come from the token lists, not from the theme', async () => {
   assert.deepEqual(themeVars(calm), {
      '--background': '#1b2120',
      '--foreground': '#dfe7e2',
      '--primary': '#5fb87f',
      '--border': '#ffffff14',
      '--terminal-green': '#5fb87f',
      '--terminal-bright-green': '#7fd39b',
      '--ui-font': "Inter, 'Segoe UI', sans-serif",
      '--mono-font': '"JetBrains Mono", monospace',
      '--ui-size': '14px',
      '--terminal-size': '13',
      '--radius': '4px',
      '--spacing': '0.22rem',
   });
   // An unchecked object with a stray key still yields only known names. VI: Object chưa kiểm tra có khoá lạ vẫn chỉ ra tên đã biết.
   assert.deepEqual(themeVars({ id: 'x', label: 'x', base: 'dark', colors: { 'x;y': '#000' } }), {});
});

test('the store saves, lists, applies, resets and removes themes and tells each change', async () => {
   let changes = 0;
   const store = new ThemeStore(join(root, 'a'), () => (changes += 1));
   assert.equal(store.active(), null);
   assert.ok(store.list().some(({ id, source }) => id === 'nord' && source === 'built-in'));
   const saved = await store.save('calm-green', JSON.stringify({ ...calm, wallpaper: undefined }));
   assert.equal(saved.label, 'Calm Green');
   assert.equal(changes, 0, 'saving a theme not in use repaints nothing');
   await store.apply('calm-green');
   assert.equal(store.active().id, 'calm-green');
   assert.equal(store.list().find(({ id }) => id === 'calm-green').active, true);
   await store.save('calm-green', { ...calm, wallpaper: undefined, label: 'Calmer' });
   assert.equal(store.active().label, 'Calmer');
   await store.apply('nord');
   assert.equal(store.active().id, 'nord');
   await store.reset();
   assert.equal(store.active(), null);
   await store.apply('calm-green');
   await store.remove('calm-green');
   assert.equal(store.active(), null, 'removing the theme in use goes back to the default');
   assert.equal(changes, 6);
   await assert.rejects(store.remove('nord'), /built-in/);
   await assert.rejects(async () => store.apply('missing'), /missing/);
   await assert.rejects(async () => store.save('bad', '{"colors":{"background":"red"}}'), /colors\.background/);
   await assert.rejects(async () => store.save('bad', '{oops'), /not valid JSON/);
   await assert.rejects(async () => store.save('bad', JSON.stringify({ label: 'x'.repeat(70 * 1024) })), /64 KiB/);
});

test('a broken file is listed with its problem, and a theme in use that breaks falls back to the default', async () => {
   const folder = join(root, 'b');
   const store = new ThemeStore(folder, () => {});
   await store.save('fine', { base: 'light' });
   await store.apply('fine');
   writeFileSync(join(folder, 'fine.json'), '{"base":"sepia"}');
   writeFileSync(join(folder, 'junk.json'), 'not json');
   const listed = store.list();
   assert.match(listed.find(({ id }) => id === 'fine').problems.join(' '), /"base"/);
   assert.match(listed.find(({ id }) => id === 'junk').problems.join(' '), /Not valid JSON/);
   assert.equal(store.active(), null);
});

test('a wallpaper is read as a data URL only from a real picture file in the themes folder', async () => {
   const folder = join(root, 'c');
   mkdirSync(folder);
   const store = new ThemeStore(folder, () => {});
   writeFileSync(join(folder, 'leaves.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
   await store.save('calm-green', calm);
   await store.apply('calm-green');
   assert.equal(store.active().wallpaperUrl, 'data:image/png;base64,iVBORw==');
   // Too big: the theme still applies, without its wallpaper. VI: Quá lớn: theme vẫn áp dụng, không có hình nền.
   writeFileSync(join(folder, 'leaves.png'), Buffer.alloc(4 * 1024 * 1024 + 1));
   assert.equal(store.active().wallpaperUrl, undefined);
   assert.equal(store.active().id, 'calm-green');
   // A link to a file elsewhere is not followed. VI: Link tới file nơi khác không được đi theo.
   rmSync(join(folder, 'leaves.png'));
   writeFileSync(join(root, 'outside.png'), 'secret');
   let linked = true;
   try {
      symlinkSync(join(root, 'outside.png'), join(folder, 'leaves.png'));
   } catch {
      linked = false; // Windows without the right to make links. VI: Windows không có quyền tạo link.
   }
   if (linked) assert.equal(store.active().wallpaperUrl, undefined);
});

test('the CLI turns `flowie theme …` into theme commands and reads --file', async () => {
   const file = join(root, 'theme.json');
   writeFileSync(file, '{"base":"light"}\n');
   const { words, options } = parse(['theme', 'set', 'calm', '--file', file, '--apply']);
   assert.deepEqual(commandOf(words, withFiles(options)), {
      command: 'theme.set',
      options: { content: '{"base":"light"}', apply: true, id: 'calm' },
   });
   assert.deepEqual(commandOf(['theme', 'reset'], {}), { command: 'theme.reset', options: {} });
   const store = new ThemeStore(join(root, 'd'), () => {});
   assert.equal((await store.run('theme.set', { id: 'calm', content: '{"base":"light"}', apply: true })).base, 'light');
   assert.equal((await store.run('theme.list', {})).find(({ id }) => id === 'calm').active, true);
   assert.equal((await store.run('theme.show', {})).id, 'calm');
   assert.deepEqual(await store.run('theme.reset', {}), { following: 'the Flowie page (no theme applied)' });
   await assert.rejects(async () => store.run('theme.set', { id: 'x' }), /--file/);
});

// Links made before Flowie writes (PR #511 review): a symbolic link, a hard link or a linked themes folder must never
// carry a theme write to a file outside ~/.flowie/themes, and a linked theme file is never read through.
// VI: Link tạo sẵn trước khi Flowie ghi (review PR #511): symbolic link, hard link hay thư mục theme là link không bao giờ
// VI: được đưa việc ghi theme tới file ngoài ~/.flowie/themes, và file theme là link không bao giờ bị đọc xuyên qua.
const tryLink = (make) => {
   try {
      make();
      return true;
   } catch {
      return false; // Windows without the right to make symbolic links. VI: Windows không có quyền tạo symbolic link.
   }
};

test('a hard-linked theme file or active.json is refused, and the file it shares is left as it was', async () => {
   const folder = join(root, 'hard');
   mkdirSync(folder);
   const store = new ThemeStore(folder, () => {});
   const outside = join(root, 'hard-outside.json');
   writeFileSync(outside, '{}');
   linkSync(outside, join(folder, 'demo.json'));
   await assert.rejects(async () => store.save('demo', '{"radius":3}'), /link or not a plain file/);
   assert.equal(readFileSync(outside, 'utf8'), '{}');
   assert.match(store.list().find(({ id }) => id === 'demo').problems.join(' '), /link or not a plain file/);
   const shared = join(root, 'hard-active.json');
   writeFileSync(shared, 'keep');
   linkSync(shared, join(folder, 'active.json'));
   await assert.rejects(async () => store.apply('light'), /link or not a plain file/);
   assert.equal(readFileSync(shared, 'utf8'), 'keep');
   assert.equal(store.active(), null, 'a linked active.json is not read');
});

test('a symbolic link as a theme file is refused, written or read', async (context) => {
   const folder = join(root, 'soft');
   mkdirSync(folder);
   const store = new ThemeStore(folder, () => {});
   const outside = join(root, 'soft-outside.json');
   writeFileSync(outside, '{"base":"light"}');
   if (!tryLink(() => symlinkSync(outside, join(folder, 'demo.json'), 'file'))) return context.skip('no symbolic links here');
   await assert.rejects(async () => store.save('demo', '{"radius":3}'), /link or not a plain file/);
   assert.equal(readFileSync(outside, 'utf8'), '{"base":"light"}');
   assert.throws(() => store.get('demo'), /link or not a plain file/);
});

test('a themes folder that is a link or junction to elsewhere is never written or read through', async () => {
   const elsewhere = join(root, 'redirected-target');
   mkdirSync(elsewhere);
   const folder = join(root, 'redirected');
   // A junction needs no special right on Windows; elsewhere it is a plain directory link.
   // VI: Junction không cần quyền đặc biệt trên Windows; nơi khác nó là link thư mục thường.
   symlinkSync(elsewhere, folder, 'junction');
   const store = new ThemeStore(folder, () => {});
   await assert.rejects(async () => store.save('demo', '{"radius":3}'), /themes folder .* is a link/);
   await assert.rejects(async () => store.apply('nord'), /themes folder .* is a link/);
   assert.deepEqual(readdirSync(elsewhere), []);
   writeFileSync(join(elsewhere, 'planted.json'), '{"base":"light"}');
   assert.equal(store.list().some(({ id }) => id === 'planted'), false, 'nothing is read through the link');
});

test('the writes leave no temporary file behind', async () => {
   const folder = join(root, 'atomic');
   const store = new ThemeStore(folder, () => {});
   await store.save('calm', { base: 'light' });
   await store.apply('calm');
   assert.deepEqual(readdirSync(folder).sort(), ['active.json', 'calm.json']);
});

test('Windows device names are refused as theme ids and wallpaper names, before any file is touched', async () => {
   for (const id of ['con', 'nul', 'prn', 'aux', 'com1', 'lpt9', 'COM3']) {
      assert.match(checkTheme({}, id).problems.join(' '), /Windows device name|"id" must be/, id);
   }
   assert.match(checkTheme({ id: 'con' }).problems.join(' '), /Windows device name/);
   assert.match(checkTheme({ wallpaper: { file: 'AUX.png' } }, 'fine').problems.join(' '), /wallpaper\.file/);
   assert.match(checkTheme({ wallpaper: { file: 'nul.webp' } }, 'fine').problems.join(' '), /wallpaper\.file/);
   // Dots and spaces, which Windows trims from a name, were never allowed. VI: Dấu chấm và khoảng trắng, thứ Windows cắt khỏi tên, vốn không được phép.
   for (const id of ['demo.', 'demo ', 'con.json']) assert.ok(checkTheme({}, id).problems.length, id);
   assert.deepEqual(checkTheme({ wallpaper: { file: 'console.png' } }, 'comet').problems, []);
   const folder = join(root, 'devices');
   const store = new ThemeStore(folder, () => {});
   assert.throws(() => store.get('con'), /no theme "con"/);
   await assert.rejects(store.remove('nul'), /no theme "nul"/);
   await assert.rejects(async () => store.save('com1', '{}'), /Windows device name/);
   await assert.rejects(async () => store.apply('lpt1'), /no theme "lpt1"/);
});

test('terminal escapes in a refused theme never reach the CLI output as control characters', async () => {
   const red = '\u001b[31m';
   const store = new ThemeStore(join(root, 'escapes'), () => {});
   // A refused `theme set`. VI: Một `theme set` bị từ chối.
   let message = '';
   try {
      await store.run('theme.set', { id: 'bad', content: JSON.stringify({ [`bad${red}`]: 1 }) });
   } catch (cause) {
      message = cause.en;
   }
   assert.match(message, /Unknown field "bad\\u001b\[31m"/);
   assert.doesNotMatch(message, /\u001b/);
   assert.throws(() => store.get(`x${red}`), (cause) => !/\u001b/.test(cause.en));
   // A broken file in `theme list`. VI: Một file hỏng trong `theme list`.
   await store.save('fine', {});
   writeFileSync(join(root, 'escapes', 'broken.json'), JSON.stringify({ base: 'dark', [`x${red}`]: 1 }));
   const listed = show('theme.list', await store.run('theme.list', {}));
   assert.match(listed, /broken .*\n   cannot be used: Unknown field "x\\u001b\[31m"/);
   assert.doesNotMatch(listed, /\u001b/);
   // And whatever else reaches the CLI is cleaned where it is printed; newlines and tabs stay.
   // VI: Và mọi thứ khác tới CLI đều được làm sạch ở chỗ in; xuống dòng và tab vẫn giữ.
   assert.equal(clean(`a${red}b\u009b2J\r\n\tc`), 'a\\u001b[31mb\\u009b2J\\u000d\n\tc');
});

// A theme file another program holds open (PR #511 re-review). On Windows the rename that replaces it fails while the
// file is open, so the store tries again for a moment: a lock released meanwhile lets the write through, and a lock
// that stays leaves the old bytes, no temporary file and an error naming the busy file. Elsewhere an open file never
// blocks a rename, so the persistent case only means something on Windows.
// VI: File theme đang bị chương trình khác mở (review lại PR #511). Trên Windows, rename thay file thất bại khi file đang mở,
// VI: nên store thử lại một lúc: khoá được nhả trong lúc đó thì ghi được, khoá còn giữ thì nội dung cũ còn nguyên, không còn
// VI: file tạm và lỗi nêu tên file đang bận. Nơi khác, file đang mở không chặn rename, nên trường hợp khoá giữ mãi chỉ có
// VI: nghĩa trên Windows.
test('a theme file held open a moment is still saved once it is released', async () => {
   const folder = join(root, 'released');
   const store = new ThemeStore(folder, () => {});
   await store.save('demo', { radius: 2 });
   const held = openSync(join(folder, 'demo.json'), 'r');
   setTimeout(() => closeSync(held), 120);
   await store.save('demo', { radius: 9 });
   assert.equal(JSON.parse(readFileSync(join(folder, 'demo.json'), 'utf8')).radius, 9);
   assert.deepEqual(readdirSync(folder), ['demo.json']);
});

test('a theme file or active.json that stays open is left as it was, with a clear error', async (context) => {
   if (process.platform !== 'win32') return context.skip('an open file blocks a rename only on Windows');
   const folder = join(root, 'held');
   const store = new ThemeStore(folder, () => {});
   await store.save('demo', { radius: 2 });
   await store.apply('light');
   const before = readFileSync(join(folder, 'demo.json'), 'utf8');
   let held = openSync(join(folder, 'demo.json'), 'r');
   try {
      await assert.rejects(store.save('demo', { radius: 9 }), /demo\.json in the themes folder is in use by another program, so it was left as it was/);
   } finally {
      closeSync(held);
   }
   assert.equal(readFileSync(join(folder, 'demo.json'), 'utf8'), before);
   assert.deepEqual(readdirSync(folder).sort(), ['active.json', 'demo.json']);
   // `theme set --apply` with active.json held: the save stands and the error says it was not applied.
   // VI: `theme set --apply` khi active.json bị giữ: việc lưu vẫn giữ và lỗi nói rõ chưa áp dụng.
   held = openSync(join(folder, 'active.json'), 'r');
   try {
      await assert.rejects(
         store.run('theme.set', { id: 'demo', content: '{"radius":5}', apply: true }),
         /Theme "demo" was saved but not applied: The file active\.json in the themes folder is in use/
      );
   } finally {
      closeSync(held);
   }
   assert.equal(JSON.parse(readFileSync(join(folder, 'demo.json'), 'utf8')).radius, 5);
   assert.deepEqual(JSON.parse(readFileSync(join(folder, 'active.json'), 'utf8')), { id: 'light' });
   assert.deepEqual(readdirSync(folder).sort(), ['active.json', 'demo.json']);
});

test("the CLI's own errors (a file it cannot read, a Flowie it cannot reach) print no raw escape", () => {
   const red = '\u001b[31m';
   const cli = join(fileURLToPath(new URL('..', import.meta.url)), 'dist', 'cli.js');
   const home = join(root, 'cli-home');
   mkdirSync(home);
   const env = { ...process.env, FLOWIE_HOME: home };
   const unread = spawnSync(process.execPath, [cli, 'theme', 'set', 'demo', '--file', join(root, `missing${red}.json`)], { encoding: 'utf8', env });
   assert.equal(unread.status, 2);
   assert.match(unread.stderr, /flowie: cannot read .*missing\\u001b\[31m\.json/);
   assert.doesNotMatch(unread.stderr, /\u001b/);
   const pipe = process.platform === 'win32' ? `\\\\.\\pipe\\flowie-none-${red}` : join(home, `none${red}.sock`);
   writeFileSync(join(home, 'daemon.json'), JSON.stringify({ pipe, token: 'x' }));
   const unreached = spawnSync(process.execPath, [cli, 'theme', 'list'], { encoding: 'utf8', env });
   assert.equal(unreached.status, 1);
   assert.match(unreached.stderr, /flowie: cannot reach Flowie \(.*none-?\\u001b\[31m/);
   assert.doesNotMatch(unreached.stderr, /\u001b/);
});

// Changes that overlap while one waits for a busy file (PR #511, third review): they take effect in the order they
// were asked for, so an older write waiting on Windows never lands over a newer change, and a theme removed meanwhile
// is never left active. Blocking a rename takes an open file on Windows, so these run there.
// VI: Các thay đổi chồng lên nhau khi một thay đổi đang chờ file bận (review lần ba PR #511): chúng có hiệu lực theo đúng
// VI: thứ tự được yêu cầu, nên lần ghi cũ đang chờ trên Windows không bao giờ rơi đè lên thay đổi mới hơn, và theme bị xoá
// VI: trong lúc đó không bao giờ còn được dùng. Muốn chặn rename cần một file đang mở trên Windows, nên các test này chạy ở đó.
const activeOf = (folder) => {
   try {
      return JSON.parse(readFileSync(join(folder, 'active.json'), 'utf8')).id;
   } catch {
      return undefined;
   }
};
// Holds `file` open for `ms`, so the first rename of it fails and the write retries. VI: Giữ `file` mở trong `ms`, để lần rename đầu thất bại và việc ghi thử lại.
const holdFor = (file, ms) => {
   const held = openSync(file, 'r');
   setTimeout(() => closeSync(held), ms);
};

test('a newer apply, reset or save asked during a retry is the one that stays', async (context) => {
   if (process.platform !== 'win32') return context.skip('an open file blocks a rename only on Windows');
   const folder = join(root, 'order');
   const store = new ThemeStore(folder, () => {});
   await store.save('demo', { radius: 2 });
   await store.apply('light');
   holdFor(join(folder, 'active.json'), 80);
   const older = store.apply('demo');
   await store.apply('dark');
   await older;
   assert.equal(activeOf(folder), 'dark');

   holdFor(join(folder, 'active.json'), 80);
   const stale = store.apply('demo');
   await store.reset();
   await stale;
   assert.equal(activeOf(folder), undefined, 'the reset asked last stays');

   holdFor(join(folder, 'demo.json'), 80);
   const first = store.save('demo', { radius: 4 });
   await store.save('demo', { radius: 9 });
   await first;
   assert.equal(JSON.parse(readFileSync(join(folder, 'demo.json'), 'utf8')).radius, 9);
   assert.deepEqual(readdirSync(folder), ['demo.json']);
});

test('a theme removed while it is being applied is not left active', async (context) => {
   if (process.platform !== 'win32') return context.skip('an open file blocks a rename only on Windows');
   const folder = join(root, 'removed');
   const store = new ThemeStore(folder, () => {});
   await store.save('demo', { radius: 2 });
   await store.apply('light');
   // Through the store: the remove waits for the apply, then removes the theme and goes back to the default.
   // VI: Qua store: việc xoá chờ việc áp dụng, rồi xoá theme và quay về mặc định.
   holdFor(join(folder, 'active.json'), 80);
   const applying = store.apply('demo');
   await store.remove('demo');
   await applying;
   assert.equal(activeOf(folder), undefined);
   assert.equal(store.active(), null);
   assert.deepEqual(readdirSync(folder), []);
   // By hand, outside the store, while active.json waits: the theme is not activated and the old choice stays.
   // VI: Xoá tay, ngoài store, trong lúc active.json đang chờ: theme không được kích hoạt và lựa chọn cũ vẫn giữ.
   await store.save('demo', { radius: 2 });
   await store.apply('light');
   holdFor(join(folder, 'active.json'), 150);
   const pending = store.apply('demo');
   // Only once the write is waiting: its temporary file is there. VI: Chỉ khi việc ghi đang chờ: file tạm của nó đã có.
   while (!readdirSync(folder).some((name) => name.endsWith('.tmp'))) await new Promise((resolve) => setTimeout(resolve, 5));
   rmSync(join(folder, 'demo.json'));
   await assert.rejects(pending, /Theme "demo" was removed while it was being applied; nothing was changed/);
   assert.equal(activeOf(folder), 'light');
   assert.deepEqual(readdirSync(folder), ['active.json']);
});

test('a change that fails does not stop the changes asked after it', async () => {
   const folder = join(root, 'after-failure');
   const store = new ThemeStore(folder, () => {});
   const failed = store.apply('missing');
   const next = store.apply('nord');
   await assert.rejects(failed, /missing/);
   assert.equal((await next).id, 'nord');
   assert.equal(activeOf(folder), 'nord');
});

test('every object effect field refuses invalid types, values and bounds', () => {
   const background = [
      ['kind', ['snow', 'rain', 'none'], ['Snow', null, 1]],
      ['density', [0, 1], [-0.01, 1.01, '1']],
      ['size', [{ min: 1, max: 24 }], [{ min: 3 }, { min: 1, max: 25 }, { min: 0, max: 1 }, { min: 10, max: 2 }, { min: 1, max: 2, unit: 'px' }, { min: '1', max: 2 }]],
      ['opacity', [{ min: 0, max: 1 }], [{ min: 0.7, max: 0.5 }, { min: -1, max: 1 }, { min: 0, max: 2 }, { min: 0, max: true }, [0, 1]]],
      ['speed', [0.1, 3], [0.09, 3.1, '1']],
      ['wind', [-1, 1], [-1.01, 1.01, false]],
      ['sway', [0, 1], [-1, 2, null]],
      ['rotation', [0, 1], [-1, 2, Infinity]],
      ['shapes', [[], ['dot', 'star', 'crystal', 'flake6']], [['drop'], ['dot', 'dot'], ['star', 1], 'dot']],
      ['color', ['#fff', '#abcdef', '#12345680'], ['white', 'var(--color)', '#abcde', 3]],
      ['layers', [1, 4], [0, 5, 1.5, '2']],
      ['script', [], ['alert(1)']],
   ];
   const composer = [
      ['kind', ['frost', 'none'], ['glass', null, 1]],
      ['ledgeTop', [0, 24], [-1, 25, '12px']],
      ['ledgeBottom', [0, 24], [-1, 25, false]],
      ['waviness', [0, 1], [-1, 2, '0.5']],
      ['ledgeColor', ['#fff', '#abcdef', '#12345680'], ['white', 'url(a)', '#abcd']],
      ['glassOpacity', [0.5, 1], [0.49, 1.01, null]],
      ['crystals', [0, 30], [-1, 31, 2.5]],
      ['crystalSize', [2, 12], [1.9, 12.1, '2']],
      ['glow', [0, 1], [-1, 2, true]],
      ['css', [], ['body {}']],
   ];
   for (const [group, kind, fields] of [['background', 'snow', background], ['composer', 'frost', composer]]) {
      assert.equal(checkTheme({ ...calm, effects: { [group]: {} } }).theme, undefined);
      for (const [field, valid, invalid] of fields) {
         for (const value of valid) {
            const effects = { [group]: { kind, [field]: value } };
            assert.deepEqual(checkTheme({ ...calm, effects }).theme?.effects, effects);
         }
         for (const value of invalid) {
            const { theme, problems } = checkTheme({ ...calm, effects: { [group]: { kind, [field]: value } } });
            assert.equal(theme, undefined);
            const path = 'effects.' + group + (field === 'kind' ? '' : '.' + field);
            assert.ok(problems.some((problem) => problem.includes(path)), problems.join(' '));
         }
      }
   }
});

test('effect density resolves legacy intensity and stays bounded across layers and window sizes', () => {
   const legacy = resolveEffects({ background: 'snow', composer: 'frost', intensity: 0.4 }, false);
   assert.equal(legacy.background.density, 0.4);
   assert.equal(legacy.composer.glassOpacity, 0.9);
   const snow = resolveEffects({ background: { kind: 'snow', density: 1, layers: 4 }, intensity: 0.1 }, false).background;
   const rain = resolveEffects({ background: { kind: 'rain', density: 1, layers: 4 } }, false).background;
   assert.equal(effectParticleCount(20_000, 20_000, snow), 120);
   assert.equal(effectParticleCount(20_000, 20_000, rain), 200);
   assert.ok(effectParticleCount(944, 648, snow) > effectParticleCount(150, 64, snow));
   assert.equal(effectParticleCount(944, 648, { ...snow, density: 0 }), 0);
   assert.equal(effectParticleCount(944, 648, { ...snow, shapes: [] }), 0);
   assert.equal(effectParticleCount(944, 648, { ...snow, opacity: { min: 0, max: 0 } }), 0);
});

test('custom glass opacity and particle colour take part in the contrast gate', () => {
   const colors = { background: '#ffffff', foreground: '#121212', mutedForeground: '#696969' };
   const effects = {
      background: { kind: 'snow', color: '#000', opacity: { min: 0, max: 1 } },
      composer: { kind: 'frost', glassOpacity: 0.5 },
   };
   assert.equal(frostReadable(colors, false, resolveEffects(effects, false)), false);
   effects.composer.glassOpacity = 1;
   effects.composer.crystals = 0;
   assert.equal(frostReadable(colors, false, resolveEffects(effects, false)), true);
});

test('a loaded wallpaper with no opacity uses full opacity in the frost contrast gate', () => {
   for (const [id, glassOpacity] of [['dracula', 0.9], ['flowie-winter', 0.56]]) {
      const theme = {
         ...PRESETS.find((preset) => preset.id === id),
         wallpaper: { file: 'wall.png' },
         effects: { background: 'snow', composer: { kind: 'frost', glassOpacity } },
      };
      const dark = theme.base === 'dark';
      const effects = resolveEffects(theme.effects, dark);
      const readable = (active) => frostReadable(theme.colors, dark, effects, activeWallpaperOpacity(active));
      assert.equal(readable(theme), true, `${id} with no loaded image`);
      const loaded = { ...theme, wallpaperUrl: 'data:image/png;base64,iVBORw==' };
      assert.equal(activeWallpaperOpacity(loaded), 1);
      assert.equal(readable(loaded), false, id);
      assert.equal(readable({ ...loaded, wallpaper: { ...loaded.wallpaper, opacity: 0.2 } }), true, `${id} with an explicit veil`);
   }
});
