import assert from 'node:assert/strict';
import test from 'node:test';
import {
   altText,
   draftToSend,
   isAccepted,
   MAX_FILES,
   NOT_PASTED,
   restoredText,
   sizeProblem,
   type StagedFile,
} from '../features/intake/draft-files';

const staged = (key: string, size = 1, name = `${key}.png`): StagedFile => {
   const file = new File(['x'], name, { type: 'image/png' });
   Object.defineProperty(file, 'size', { value: size });
   return { key, file, url: `blob:https://flowie/${key}` };
};
const MB = 1024 * 1024;

test('a draft names its pictures by key and leaves out the ones deleted from the text', () => {
   const [first, second, unused] = [staged('a'), staged('b'), staged('c')];
   const report = { ...staged('d', 1, 'report.pdf'), url: undefined };
   const sent = draftToSend(
      ` One ![x](${first.url}) two ![y](${second.url}) again ![x](${first.url}) `,
      [first, second, unused],
      [report]
   );
   assert.equal(sent.text, 'One ![x](upload:a) two ![y](upload:b) again ![x](upload:a)');
   assert.deepEqual(sent.files.map((item) => item.key).sort(), ['a', 'b', 'd']);
   assert.equal(sent.missing, 0);
});

test('a picture without its file is counted, whatever its address', () => {
   const { missing } = draftToSend(
      `![](${NOT_PASTED.url}) ![x](blob:https://flowie/gone) ![y](https://elsewhere.test/a.png)`,
      [staged('a')],
      []
   );
   assert.equal(missing, 3);
});

test('a draft read back after a reload shows a frame where each picture was', () => {
   const text = restoredText('One ![x](blob:https://flowie/a) two [link](https://flowie.test)');
   assert.equal(text, `One ![x](${NOT_PASTED.url}) two [link](https://flowie.test)`);
   assert.equal(draftToSend(text, [], []).missing, 1);
});

test('limits count the files, each size and the whole post', () => {
   assert.equal(sizeProblem([staged('a', 10 * MB)]), undefined);
   assert.match(sizeProblem([staged('a', 10 * MB + 1)])!.key, /10 MB for each file/);
   assert.match(
      sizeProblem(Array.from({ length: 5 }, (_, i) => staged(`${i}`, 9.5 * MB)))!.key,
      /45 MB/
   );
   assert.match(
      sizeProblem(Array.from({ length: MAX_FILES + 1 }, (_, i) => staged(`${i}`)))!.key,
      /20 files/
   );
});

test('file names stay inside the picture syntax, and only known types are taken', () => {
   assert.equal(altText('a[1]\n.png'), 'a 1   .png'.replace('   ', '  '));
   assert.equal(altText('[]'), 'image');
   assert.equal(isAccepted(new File([''], 'a.svg', { type: 'image/svg+xml' })), false);
   assert.equal(isAccepted(new File([''], 'Plan.XLSX')), true);
});
