// Words on glass (DTD-2154): the light behind a tile and a floating layer never makes text hard to read, in every theme that comes with
// the app. The numbers are read from the style sheet, so a stronger light or thinner glass is checked too.
// VI: Chữ trên kính (DTD-2154): ánh sáng phía sau ô và lớp nổi không bao giờ làm chữ khó đọc, ở mọi theme có sẵn trong app. Các con số
// VI: đọc từ file style, nên tăng ánh sáng hay làm kính mỏng hơn cũng được kiểm tra.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const { PRESETS, paneVars } = require('../dist/ai/theme-format.js');
const css = readFileSync(new URL('../src/ai-ui/styles.css', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const block = (start) => Object.fromEntries([...css.slice(css.indexOf(start)).split('\n}')[0].matchAll(/^\s+(--[\w-]+): ([^;]+);/gm)].map(([, name, value]) => [name, value]));
const LOOKS = { light: block(':root,\n.light {'), dark: block('\n.dark {\n   --background') };

const read = (colour) => {
   if (colour.startsWith('#')) {
      const digits = colour.length < 6 ? [...colour.slice(1)].map((one) => one + one) : colour.slice(1).match(/../g);
      const [r, g, b, a = 255] = [...digits].map((pair) => parseInt(pair, 16));
      return [r, g, b, a / 255];
   }
   const [r, g, b, a = 1] = colour.match(/[\d.]+/g).map(Number);
   return [r, g, b, a];
};
const over = ([r, g, b], alpha, under) => [r, g, b].map((one, index) => one * alpha + under[index] * (1 - alpha));
const light = (colour) => colour.map((one) => one / 255).map((one) => (one <= 0.03928 ? one / 12.92 : ((one + 0.055) / 1.055) ** 2.4)).reduce((sum, one, index) => sum + one * [0.2126, 0.7152, 0.0722][index], 0);
const contrast = (one, other) => {
   const [high, low] = [light(one), light(other)].sort((a, b) => b - a);
   return (high + 0.05) / (low + 0.05);
};
const share = (value) => parseFloat(value) / 100;

test('text keeps 4.5 to 1 on a tile and on what floats, wherever the light falls, in every theme', () => {
   const themes = [{ id: 'light', base: 'light' }, { id: 'dark', base: 'dark' }, ...PRESETS];
   const bad = [];
   for (const theme of themes) {
      const look = { ...LOOKS[theme.base], ...paneVars(theme) };
      const [background, card, shell, hot] = ['background', 'card', 'shell-frame', 'hot'].map((name) => read(look[`--${name}`]));
      const [glow, glass] = [share(look['--glow']), share(look['--glass'])];
      // The light's centre is above the window: the tiles begin 140 px of its 460 from there, and it ends at 72%.
      // VI: Tâm quầng sáng nằm trên mép cửa sổ: các ô bắt đầu cách đó 140 trên 460 px, và nó tắt ở 72%.
      const lit = over(hot, glow * (1 - 140 / 460 / 0.72), shell);
      const places = {};
      for (const [where, room] of [['dark corner', shell], ['light', lit]]) {
         const tile = over(background, glass, room);
         places[`tile, ${where}`] = tile;
         places[`tile and its own light, ${where}`] = over(hot, 0.05, tile);
      }
      // Under a floating layer can be text too, which its blur spreads over at least twice its room. VI: Dưới lớp nổi có thể là chữ, và độ nhòe trải chữ ra ít nhất gấp đôi chỗ của nó.
      for (const [what, under] of [['text', over(read(look['--foreground']), 0.5, background)], ['room', shell], ['light', lit]]) places[`floating over ${what}`] = over(card, 0.88, under);
      for (const ink of ['foreground', 'muted-foreground']) {
         const colour = read(look[`--${ink}`]);
         for (const [where, behind] of Object.entries(places)) {
            const written = over(colour, colour[3], behind);
            const found = [contrast(written, behind)];
            // The light along the top of the tile in front lies over its name too, 15 px down of 44. VI: Vệt sáng dọc mép trên của ô ở trước phủ cả lên tên ô, ở 15 trên 44 px.
            if (where.startsWith('tile and')) found.push(contrast(over(hot, 0.15 * (29 / 44), written), over(hot, 0.15 * (29 / 44), behind)));
            const flat = contrast(over(colour, colour[3], background), background.slice(0, 3));
            if (Math.min(...found) < 4.5) bad.push(`${theme.id}: ${ink} on ${where} ${found.map((one) => one.toFixed(2)).join(' and ')}, ${flat.toFixed(2)} without glass`);
         }
      }
   }
   assert.deepEqual(bad, []);
});

test('a theme gives its own accent and code colours, which can be read on its page', () => {
   const look = (id) => ({ ...LOOKS.dark, ...paneVars(PRESETS.find((theme) => theme.id === id)) });
   assert.equal(look('dark')['--hot'], LOOKS.dark['--hot']);
   assert.equal(look('nord')['--hot'], '#88c0d0');
   // Its primary is the colour of its text, so the ring says it. VI: Primary của nó là màu chữ, nên lấy theo ring.
   assert.equal(look('deep-night')['--hot'], '#7db0ff');
   assert.equal(look('blue-steel')['--hot'], '#74c4ec');
   const bad = [];
   for (const theme of PRESETS) {
      const vars = { ...LOOKS[theme.base], ...paneVars(theme) };
      const page = read(vars['--background']).slice(0, 3);
      for (const name of ['foreground', 'muted-foreground', 'hot', 'agent-working', 'agent-question', 'agent-done', 'destructive', 'code-keyword', 'code-string', 'code-value', 'code-name', 'code-type', 'code-comment']) {
         const [r, g, b] = read(vars[`--${name}`]);
         const found = contrast([r, g, b], page);
         if (found < 4.5) bad.push(`${theme.id}: ${name} ${found.toFixed(2)}`);
      }
   }
   assert.deepEqual(bad, []);
   // A theme of the person's own that says little stays as written. VI: Theme tự tạo chỉ nêu ít màu thì giữ nguyên như đã viết.
   assert.deepEqual(paneVars({ id: 'x', label: 'x', base: 'dark' }), {});
});
