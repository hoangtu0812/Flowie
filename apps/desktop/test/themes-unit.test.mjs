// AI Workspace themes without the app (DTD-1783): the check refuses anything that is not a known token with a valid
// value, so no CSS, script, URL or path can travel in a theme; every preset passes it; the CSS variables come only
// from known names; the store saves, applies, resets, removes and reads wallpapers safely; the CLI reads --file.
// VI: Theme của AI Workspace không cần app (DTD-1783): phép kiểm tra từ chối mọi thứ không phải token đã biết với giá trị
// VI: hợp lệ, nên không CSS, script, URL hay đường dẫn nào đi theo theme được; mọi preset đều qua; biến CSS chỉ lấy từ
// VI: tên đã biết; store lưu, áp dụng, về mặc định, xoá và đọc hình nền an toàn; CLI đọc --file.
import assert from 'node:assert/strict';
import { linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

const require = createRequire(import.meta.url);
const { checkTheme, themeVars, PRESETS, COLOR_TOKENS, TERMINAL_TOKENS } = require('../dist/ai/theme-format.js');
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

test('a theme made only of known tokens with valid values is accepted as written', () => {
   const { theme, problems } = checkTheme(calm);
   assert.deepEqual(problems, []);
   assert.deepEqual(theme, calm);
   // Left out, label is the id and base is dark. VI: Bỏ trống thì label là id và base là dark.
   assert.deepEqual(checkTheme({}, 'bare').theme, { id: 'bare', label: 'bare', base: 'dark' });
});

test('CSS, script, URLs, paths, unknown fields and out-of-range values are refused, each with its reason', () => {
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

test('every preset is a valid theme with every colour set', () => {
   for (const preset of PRESETS) {
      const { problems } = checkTheme({ ...preset, id: `copy-${preset.id}` });
      assert.deepEqual(problems, [], preset.id);
      if (preset.colors) assert.equal(Object.keys(preset.colors).length, COLOR_TOKENS.length, preset.id);
      if (preset.terminal) assert.equal(Object.keys(preset.terminal).length, TERMINAL_TOKENS.length - 5, preset.id);
   }
});

test('the CSS variables come from the token lists, not from the theme', () => {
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

test('the store saves, lists, applies, resets and removes themes and tells each change', () => {
   let changes = 0;
   const store = new ThemeStore(join(root, 'a'), () => (changes += 1));
   assert.equal(store.active(), null);
   assert.ok(store.list().some(({ id, source }) => id === 'nord' && source === 'built-in'));
   const saved = store.save('calm-green', JSON.stringify({ ...calm, wallpaper: undefined }));
   assert.equal(saved.label, 'Calm Green');
   assert.equal(changes, 0, 'saving a theme not in use repaints nothing');
   store.apply('calm-green');
   assert.equal(store.active().id, 'calm-green');
   assert.equal(store.list().find(({ id }) => id === 'calm-green').active, true);
   store.save('calm-green', { ...calm, wallpaper: undefined, label: 'Calmer' });
   assert.equal(store.active().label, 'Calmer');
   store.apply('nord');
   assert.equal(store.active().id, 'nord');
   store.reset();
   assert.equal(store.active(), null);
   store.apply('calm-green');
   store.remove('calm-green');
   assert.equal(store.active(), null, 'removing the theme in use goes back to the default');
   assert.equal(changes, 6);
   assert.throws(() => store.remove('nord'), /built-in/);
   assert.throws(() => store.apply('missing'), /missing/);
   assert.throws(() => store.save('bad', '{"colors":{"background":"red"}}'), /colors\.background/);
   assert.throws(() => store.save('bad', '{oops'), /not valid JSON/);
   assert.throws(() => store.save('bad', JSON.stringify({ label: 'x'.repeat(70 * 1024) })), /64 KiB/);
});

test('a broken file is listed with its problem, and a theme in use that breaks falls back to the default', () => {
   const folder = join(root, 'b');
   const store = new ThemeStore(folder, () => {});
   store.save('fine', { base: 'light' });
   store.apply('fine');
   writeFileSync(join(folder, 'fine.json'), '{"base":"sepia"}');
   writeFileSync(join(folder, 'junk.json'), 'not json');
   const listed = store.list();
   assert.match(listed.find(({ id }) => id === 'fine').problems.join(' '), /"base"/);
   assert.match(listed.find(({ id }) => id === 'junk').problems.join(' '), /Not valid JSON/);
   assert.equal(store.active(), null);
});

test('a wallpaper is read as a data URL only from a real picture file in the themes folder', () => {
   const folder = join(root, 'c');
   mkdirSync(folder);
   const store = new ThemeStore(folder, () => {});
   writeFileSync(join(folder, 'leaves.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
   store.save('calm-green', calm);
   store.apply('calm-green');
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

test('the CLI turns `flowie theme …` into theme commands and reads --file', () => {
   const file = join(root, 'theme.json');
   writeFileSync(file, '{"base":"light"}\n');
   const { words, options } = parse(['theme', 'set', 'calm', '--file', file, '--apply']);
   assert.deepEqual(commandOf(words, withFiles(options)), {
      command: 'theme.set',
      options: { content: '{"base":"light"}', apply: true, id: 'calm' },
   });
   assert.deepEqual(commandOf(['theme', 'reset'], {}), { command: 'theme.reset', options: {} });
   const store = new ThemeStore(join(root, 'd'), () => {});
   assert.equal(store.run('theme.set', { id: 'calm', content: '{"base":"light"}', apply: true }).base, 'light');
   assert.equal(store.run('theme.list', {}).find(({ id }) => id === 'calm').active, true);
   assert.equal(store.run('theme.show', {}).id, 'calm');
   assert.deepEqual(store.run('theme.reset', {}), { following: 'the Flowie page (no theme applied)' });
   assert.throws(() => store.run('theme.set', { id: 'x' }), /--file/);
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

test('a hard-linked theme file or active.json is refused, and the file it shares is left as it was', () => {
   const folder = join(root, 'hard');
   mkdirSync(folder);
   const store = new ThemeStore(folder, () => {});
   const outside = join(root, 'hard-outside.json');
   writeFileSync(outside, '{}');
   linkSync(outside, join(folder, 'demo.json'));
   assert.throws(() => store.save('demo', '{"radius":3}'), /link or not a plain file/);
   assert.equal(readFileSync(outside, 'utf8'), '{}');
   assert.match(store.list().find(({ id }) => id === 'demo').problems.join(' '), /link or not a plain file/);
   const shared = join(root, 'hard-active.json');
   writeFileSync(shared, 'keep');
   linkSync(shared, join(folder, 'active.json'));
   assert.throws(() => store.apply('light'), /link or not a plain file/);
   assert.equal(readFileSync(shared, 'utf8'), 'keep');
   assert.equal(store.active(), null, 'a linked active.json is not read');
});

test('a symbolic link as a theme file is refused, written or read', (context) => {
   const folder = join(root, 'soft');
   mkdirSync(folder);
   const store = new ThemeStore(folder, () => {});
   const outside = join(root, 'soft-outside.json');
   writeFileSync(outside, '{"base":"light"}');
   if (!tryLink(() => symlinkSync(outside, join(folder, 'demo.json'), 'file'))) return context.skip('no symbolic links here');
   assert.throws(() => store.save('demo', '{"radius":3}'), /link or not a plain file/);
   assert.equal(readFileSync(outside, 'utf8'), '{"base":"light"}');
   assert.throws(() => store.get('demo'), /link or not a plain file/);
});

test('a themes folder that is a link or junction to elsewhere is never written or read through', () => {
   const elsewhere = join(root, 'redirected-target');
   mkdirSync(elsewhere);
   const folder = join(root, 'redirected');
   // A junction needs no special right on Windows; elsewhere it is a plain directory link.
   // VI: Junction không cần quyền đặc biệt trên Windows; nơi khác nó là link thư mục thường.
   symlinkSync(elsewhere, folder, 'junction');
   const store = new ThemeStore(folder, () => {});
   assert.throws(() => store.save('demo', '{"radius":3}'), /themes folder .* is a link/);
   assert.throws(() => store.apply('nord'), /themes folder .* is a link/);
   assert.deepEqual(readdirSync(elsewhere), []);
   writeFileSync(join(elsewhere, 'planted.json'), '{"base":"light"}');
   assert.equal(store.list().some(({ id }) => id === 'planted'), false, 'nothing is read through the link');
});

test('the writes leave no temporary file behind', () => {
   const folder = join(root, 'atomic');
   const store = new ThemeStore(folder, () => {});
   store.save('calm', { base: 'light' });
   store.apply('calm');
   assert.deepEqual(readdirSync(folder).sort(), ['active.json', 'calm.json']);
});

test('Windows device names are refused as theme ids and wallpaper names, before any file is touched', () => {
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
   assert.throws(() => store.remove('nul'), /no theme "nul"/);
   assert.throws(() => store.save('com1', '{}'), /Windows device name/);
   assert.throws(() => store.apply('lpt1'), /no theme "lpt1"/);
});

test('terminal escapes in a refused theme never reach the CLI output as control characters', () => {
   const red = '\u001b[31m';
   const store = new ThemeStore(join(root, 'escapes'), () => {});
   // A refused `theme set`. VI: Một `theme set` bị từ chối.
   let message = '';
   try {
      store.run('theme.set', { id: 'bad', content: JSON.stringify({ [`bad${red}`]: 1 }) });
   } catch (cause) {
      message = cause.en;
   }
   assert.match(message, /Unknown field "bad\\u001b\[31m"/);
   assert.doesNotMatch(message, /\u001b/);
   assert.throws(() => store.get(`x${red}`), (cause) => !/\u001b/.test(cause.en));
   // A broken file in `theme list`. VI: Một file hỏng trong `theme list`.
   store.save('fine', {});
   writeFileSync(join(root, 'escapes', 'broken.json'), JSON.stringify({ base: 'dark', [`x${red}`]: 1 }));
   const listed = show('theme.list', store.run('theme.list', {}));
   assert.match(listed, /broken .*\n   cannot be used: Unknown field "x\\u001b\[31m"/);
   assert.doesNotMatch(listed, /\u001b/);
   // And whatever else reaches the CLI is cleaned where it is printed; newlines and tabs stay.
   // VI: Và mọi thứ khác tới CLI đều được làm sạch ở chỗ in; xuống dòng và tab vẫn giữ.
   assert.equal(clean(`a${red}b\u009b2J\r\n\tc`), 'a\\u001b[31mb\\u009b2J\\u000d\n\tc');
});
