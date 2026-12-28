// Checks src/palette.ts: every theme of Desktop is readable on the phone. VI: Kiểm tra src/palette.ts: mọi theme của Desktop đều đọc được trên điện thoại.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { contrast, flat, LEAST, paletteOf, pickTheme, themeOf } from '../src/palette.ts';
import { checkTheme, PRESETS } from '../src/theme-format.generated.ts';

const WORDS = ['text', 'muted', 'destructive', 'attention', 'caution', 'link', 'error', 'added', 'removed'];
assert.equal(PRESETS.length, 13);
// A theme a person made, with translucent and faint colours. VI: Một theme tự tạo, có màu trong suốt và màu nhạt.
const faint = { id: 'faint', label: 'Faint', base: 'light', colors: { background: '#ffffffcc', foreground: '#999', mutedForeground: '#cccccc80', primary: '#ffee00', accent: '#00000010' } };
assert.deepEqual(checkTheme(faint).problems, []);
for (const theme of [...PRESETS, faint]) {
   const { colors, states } = paletteOf(theme);
   const good = (ink, on, what) => assert.ok(contrast(ink, on) >= LEAST, `${theme.id}: ${what} ${ink} on ${on} is ${contrast(ink, on).toFixed(2)}`);
   for (const word of WORDS) for (const surface of ['bg', 'page', 'card', 'subtle']) good(colors[word], colors[surface], `${word} on ${surface}`);
   for (const fill of ['addedFill', 'removedFill']) good(colors.text, flat(colors[fill], colors.page), fill);
   for (const ink of colors.code) for (const on of [colors.page, flat(colors.addedFill, colors.page), flat(colors.removedFill, colors.page)]) good(ink, on, 'code');
   good(colors.onPrimary, colors.primary, 'onPrimary');
   good(colors.onDestructive, colors.destructive, 'onDestructive');
   good(colors.onNeeds, states.needs, 'onNeeds');
   for (const colour of [...Object.values(colors).flat(), ...Object.values(states)]) assert.match(colour, /^#[0-9a-f]{6}([0-9a-f]{2})?$/i, `${theme.id}: ${colour}`);
}
// The plain themes show a state in the colours Desktop's styles.css gives it, light first and then dark.
// VI: Hai theme gốc hiện trạng thái đúng màu mà styles.css của Desktop quy định, sáng trước rồi tối.
const desktop = readFileSync(new URL('../../desktop/src/ai-ui/styles.css', import.meta.url), 'utf8');
for (const [state, name] of [['needs', 'agent-question'], ['working', 'agent-working'], ['done', 'agent-done'], ['failed', 'destructive']]) {
   const theirs = [...desktop.matchAll(new RegExp(`^\\s*--${name}: (#[0-9a-f]{6});`, 'gm'))].map(([, colour]) => colour);
   assert.deepEqual(['light', 'dark'].map((id) => paletteOf(themeOf(id)).states[state]), theirs, state);
}
assert.deepEqual([paletteOf(themeOf('light')).colors.muted, paletteOf(themeOf('dark')).colors.link], ['#5f6169', '#7aa2ff']);
assert.ok(paletteOf(themeOf('flowie-winter')).fall && paletteOf(themeOf('flowie-winter')).frost);
assert.ok(paletteOf(themeOf('flowie-christmas')).seasonal.lights);
assert.equal(paletteOf(themeOf('nord')).fall, undefined);

const nord = themeOf('nord');
assert.equal(pickTheme('desk', nord, false).id, 'nord');
assert.equal(pickTheme('desk', null, true).id, 'dark');
assert.equal(pickTheme('desk', undefined, false).id, 'light');
assert.equal(pickTheme('phone', nord, true).id, 'dark');
assert.equal(pickTheme('dracula', nord, false).id, 'dracula');
assert.equal(pickTheme('gone-since', nord, false).id, 'light');
console.log('ok: palette');
