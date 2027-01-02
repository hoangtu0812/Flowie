// Checks the app's two languages: every word a screen shows goes through words.ts, and each has its Vietnamese with the same
// `{0}` places. VI: Kiểm tra hai ngôn ngữ của app: mọi chữ trên màn hình đều đi qua words.ts, và câu nào cũng có bản tiếng
// VI: Việt với cùng các chỗ `{0}`.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import ts from 'typescript';
import { VI } from '../src/vi.ts';
import { many, setLanguage, t } from '../src/words.ts';

const SHOWN = new Set(['label', 'title', 'subtitle', 'placeholder', 'accessibilityLabel', 'accessibilityHint', 'about', 'text', 'hint', 'addLabel']);
const folder = new URL('../src/', import.meta.url);
const keys = new Set();
const bare = [];
const halfHidden = [];
for (const name of readdirSync(folder).filter((one) => /\.tsx?$/.test(one) && !one.includes('.generated.'))) {
   const source = readFileSync(new URL(name, folder), 'utf8');
   if (/no-hide-descendants|accessibilityElementsHidden/.test(source)) halfHidden.push(name);
   const file = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true);
   const place = (node) => `${name}:${file.getLineAndCharacterOfPosition(node.getStart()).line + 1} ${node.getText().trim()}`;
   const visit = (node) => {
      if (ts.isCallExpression(node) && ['t', 'w', 'many'].includes(node.expression.getText())) {
         const words = node.arguments[node.expression.getText() === 'many' ? 1 : 0];
         if (words && ts.isStringLiteralLike(words)) keys.add(words.text);
      }
      if (ts.isJsxText(node) && /[A-Za-z]{2,}/.test(node.text)) bare.push(place(node));
      // A pairing link and the key caps `paste` and `copy` read the same in both. VI: Link ghép đôi và các phím `paste`, `copy` giống nhau ở cả hai.
      if (ts.isJsxAttribute(node) && SHOWN.has(node.name.getText()) && node.initializer && ts.isStringLiteral(node.initializer) && /[A-Za-z]{2,}/.test(node.initializer.text)) {
         if (!/^(flowie:\/\/|paste$|copy$)/.test(node.initializer.text)) bare.push(place(node));
      }
      ts.forEachChild(node, visit);
   };
   visit(file);
}
if (process.argv.includes('--list')) console.log(JSON.stringify([...keys].filter((key) => !(key in VI)), null, 1));
assert.deepEqual(bare, [], 'Words shown without t()');
// Each of these works on one system only: VoiceOver went on reading the page under the one in front. `aria-hidden` covers both.
// VI: Mỗi thuộc tính này chỉ có tác dụng trên một hệ: VoiceOver vẫn đọc trang nằm dưới trang đang hiện. `aria-hidden` có tác dụng trên cả hai.
assert.deepEqual(halfHidden, [], 'Hidden from one screen reader only: use aria-hidden');
assert.deepEqual([...keys].filter((key) => !(key in VI)), [], 'Words with no Vietnamese');
// The state of a chat comes from the computer (`ChatStatus`), so no screen spells it out. VI: Trạng thái của chat do máy tính gửi (`ChatStatus`), nên không màn hình nào viết sẵn chữ đó.
assert.deepEqual(['Idle', 'Starting', 'Working', 'Failed'].filter((key) => !(key in VI)), [], 'States of a chat with no Vietnamese');
const places = (text) => (text.match(/\{\d\}/g) ?? []).sort().join();
for (const [english, vietnamese] of Object.entries(VI)) assert.equal(places(vietnamese), places(english), english);

assert.equal(t('Pair a computer'), 'Pair a computer');
assert.equal(many(1, 'file') + many(2, 'search'), '1 file2 searches');
setLanguage('vi');
assert.equal(t('Pair a computer'), VI['Pair a computer']);
assert.equal(t('{0} of {1}', 1, 'a {0}'), VI['{0} of {1}'].replace('{0}', '1').replace('{1}', 'a {0}'));
assert.equal(many(2, 'file'), `2 ${VI.file}`);
console.log('ok: words');
