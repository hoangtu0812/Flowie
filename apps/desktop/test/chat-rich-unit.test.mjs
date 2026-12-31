import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { mathOf } from '../dist/ai/chat-math.js';
import { quoteOf } from '../dist/ai/quote.js';

const same = (text) => assert.deepEqual(mathOf(text), { text, single: false }, text);

test('prices, shell variables, escaped brackets and code are not TeX', () => {
   same('It costs $5 for **one** and $10 for two.');
   same('Set $HOME/bin:$PATH, or $FOO_BAR:$BAZ_QUX, in the profile.');
   same('A list \\[ \\] and a \\(note\\).');
   same('Run `echo $a_b$` or ``\\(x_1\\)``.');
   same('```bash\necho \\(a_1\\) $x_1$\n```');
   same('~~~\n\\[\na_1\n\\]\n~~~');
   // A block that is still being written. VI: Khối còn đang được viết.
   same('```bash\necho \\(a_1\\)');
   same('```mermaid\ngraph TD\nA["$x_1$"] --> B');
});

test('TeX in brackets becomes dollars of the same length, and only a pair alone on its lines keeps its line breaks', () => {
   assert.equal(mathOf('so \\(a_1\\) holds').text, 'so $$a_1$$ holds');
   assert.equal(mathOf('\\[\nE = mc^2\n\\]\nThen').text, '$$\nE = mc^2\n$$\nThen');
   // These would open a block that takes the rest of the answer. VI: Những cặp này sẽ mở một khối nuốt phần còn lại của câu trả lời.
   assert.equal(mathOf('\\[ E = \\frac{a}{b}\n + c \\]\n\nThen').text, '$$ E = \\frac{a}{b}  + c $$\n\nThen');
   assert.equal(mathOf('so \\[\na_1\n\\] then').text, 'so $$ a_1 $$ then');
   assert.equal(mathOf('$$x = 1\n+ 2$$\n\nThen').text, '$$x = 1 + 2$$\n\nThen');
   for (const text of ['\\[ a_1\n\\] b', 'x \\(a_1\\) `\\(b_1\\)` \\[c_1\\]']) assert.equal(mathOf(text).text.length, text.length);
   assert.equal(mathOf('x \\(a_1\\) `\\(b_1\\)`').text, 'x $$a_1$$ `\\(b_1\\)`');
});

test('a single dollar starts TeX only in an answer that has some', () => {
   assert.equal(mathOf('where $x$ is the size').single, true);
   assert.equal(mathOf('where $\\alpha + 1$ is the size').single, true);
   assert.equal(mathOf('```\n$x_1$\n```\nwhere $x_1$ is').single, true);
   assert.equal(mathOf('from $5 to $10').single, false);
});

// Every answer passes through this on every word that arrives. VI: Mọi câu trả lời đi qua đây ở mỗi chữ mới đến.
test('a long answer is read quickly, also when nothing in it closes', () => {
   for (const piece of ['\\( a ', '$$ a ', '\\[ a\n', '`` a ', '$a ', 'word `code` $5 \\(x\\) ']) {
      // Four times the words may take four times as long, not sixteen. The best of a few turns, as other work on the machine only makes one slower.
      // VI: Chữ dài gấp bốn thì được lâu gấp bốn, không phải mười sáu. Lấy lượt nhanh nhất, vì việc khác trên máy chỉ làm một lượt chậm đi.
      // Up to ten rounds, and one good one is enough: a busy machine has a quiet moment, code that takes sixteen times as long has none.
      // VI: Tối đa mười vòng, một vòng tốt là đủ: máy bận vẫn có lúc rảnh, còn mã lâu gấp mười sáu thì không vòng nào đạt.
      const best = (count) => Math.min(...Array.from({ length: 5 }, () => {
         const text = piece.repeat(count);
         const start = performance.now();
         mathOf(text);
         return performance.now() - start;
      }));
      let one, four;
      for (let round = 1; round <= 10 && !(four < one * 9 + 5); round++) {
         [one, four] = [best(5_000), best(20_000)];
         console.log(`# ${JSON.stringify(piece)} round ${round}: ${one.toFixed(1)} ms, and ${four.toFixed(1)} ms for four times as much`);
      }
      assert.ok(four < one * 9 + 5, `${JSON.stringify(piece)} took ${one.toFixed(1)} ms, and ${four.toFixed(1)} ms for four times as much`);
   }
});

test('a quote names the file and its lines, and its fence cannot be ended from inside', () => {
   const line = (now, text) => ({ kind: 'same', text, now });
   assert.equal(quoteOf('src/a.ts', [line(12, 'const a = 1;\r'), line(13, 'const b = 2;')], false), '`src/a.ts:12-13`\n```ts\nconst a = 1;\nconst b = 2;\n```\n');
   assert.equal(quoteOf('README.md', [line(3, '```')], false), '`README.md:3`\n````md\n```\n````\n');
   assert.equal(quoteOf('Makefile', [line(1, 'all:')], false), '`Makefile:1`\n```\nall:\n```\n');
   const diff = [{ kind: 'same', text: 'a', old: 4, now: 5 }, { kind: 'del', text: 'b', old: 5 }, { kind: 'add', text: 'c', now: 6 }];
   assert.equal(quoteOf('a.txt', diff, true), '`a.txt:5-6`\n```diff\n a\n-b\n+c\n```\n');
   assert.equal(quoteOf('a.txt', [diff[1]], true), '`a.txt:5`\n```diff\n-b\n```\n');
});

// Words on a diagram's boxes, as diagramLook mixes them: the text over 5% of itself, and over 15% of the accent on the first and last.
// VI: Chữ trên các ô của sơ đồ, đúng cách diagramLook trộn màu: chữ trên 5% màu của chính nó, và trên 15% màu nhấn ở ô đầu và ô cuối.
test('a diagram can be read in every built-in theme', async () => {
   const { PRESETS, themeVars } = await import('../dist/ai/theme-format.js');
   const css = await readFile('src/ai-ui/styles.css', 'utf8');
   const base = (name, dark) => [...css.matchAll(new RegExp(`--${name}: (#[0-9a-f]{6});`, 'g'))].map(([, colour]) => colour)[dark ? 1 : 0];
   const rgb = (colour) => [1, 3, 5].map((at) => parseInt(colour.slice(at, at + 2), 16));
   const mix = (colour, under, share) => rgb(colour).map((one, at) => one * share + rgb(under)[at] * (1 - share));
   const light = (colour) => colour.map((one) => ((one /= 255) <= 0.04045 ? one / 12.92 : ((one + 0.055) / 1.055) ** 2.4)).reduce((sum, one, at) => sum + one * [0.2126, 0.7152, 0.0722][at], 0);
   const contrast = (...pair) => pair.map(light).sort((a, b) => b - a).reduce((high, low) => (high + 0.05) / (low + 0.05));
   for (const theme of PRESETS) {
      const colour = (name) => themeVars(theme)[`--${name}`] ?? base(name, theme.base === 'dark');
      const [background, text, line, hot] = ['background', 'foreground', 'muted-foreground', 'hot'].map(colour);
      for (const under of [rgb(background), mix(text, background, 0.05), mix(hot, background, 0.15)]) assert.ok(contrast(rgb(text), under) >= 4.5, theme.id);
      assert.ok(contrast(rgb(line), rgb(background)) >= 3, `${theme.id} lines`);
   }
});
