import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { textDiff } from '../features/intake/text-diff';

const side = (before: string, after: string, dropped: string) =>
   textDiff(before, after)
      .filter((change) => change.kind !== dropped)
      .map((change) => change.text)
      .join('');

test('a diff names the words that changed and rebuilds both texts', () => {
   assert.deepEqual(textDiff('Nút lưu bị ẩn trên Edge', 'Nút lưu bị mờ trên Edge'), [
      { kind: 'same', text: 'Nút lưu bị ' },
      { kind: 'removed', text: 'ẩn' },
      { kind: 'added', text: 'mờ' },
      { kind: 'same', text: ' trên Edge' },
   ]);
   assert.deepEqual(textDiff('nút mờ', 'nút mờ hẳn').at(-1), { kind: 'added', text: ' hẳn' });
   const pairs = [
      ['', 'mới'],
      ['cũ', ''],
      ['a b c d e', 'a x c e f'],
      ['một\n\nhai ![a b](/x/1) ba', 'một\n\n![a b](/x/2) ba bốn'],
      ['giống', 'giống'],
   ];
   for (const [before, after] of pairs) {
      assert.equal(side(before, after, 'added'), before);
      assert.equal(side(before, after, 'removed'), after);
   }
   assert.deepEqual(textDiff('', ''), []);
});

test('two long texts with nothing in common are compared without filling the memory', () => {
   const before = 'a '.repeat(10_000);
   const after = 'b '.repeat(10_000);
   assert.deepEqual(
      textDiff(before, after).map((change) => change.kind),
      ['removed', 'added', 'same']
   );
});
