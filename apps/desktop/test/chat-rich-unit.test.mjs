import assert from 'node:assert/strict';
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
      const text = piece.repeat(20_000);
      const start = performance.now();
      mathOf(text);
      const took = performance.now() - start;
      assert.ok(took < 500, `${JSON.stringify(piece)} took ${Math.round(took)} ms`);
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
