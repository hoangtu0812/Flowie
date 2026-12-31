import assert from 'node:assert/strict';
import test from 'node:test';
import {
   altText,
   draftToSend,
   isAccepted,
   MAX_FILES,
   NOT_PASTED,
   plainToMarkdown,
   restoredText,
   sizeProblem,
   storedDraft,
   type StagedFile,
} from '../features/intake/draft-files';
import { markdownParser } from '../features/issues/description-markdown';
import { markdownHeadings } from '../lib/markdown-headings';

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

test('a stored text opens with its pictures and is sent back with the same addresses', async () => {
   const files = ['p1', 'p2', 'd1'].map((id) => ({
      id,
      filename: `${id}.bin`,
      mimeType: id === 'd1' ? 'application/pdf' : 'image/png',
      size: 1,
   }));
   const text = 'A ![x](/api/v1/attachments/p1/preview) B ![x](/api/v1/attachments/p2/preview)';
   const draft = await storedDraft(text, files, async () => new Blob(['x']));
   assert.equal(draft.content.match(/blob:/g)?.length, 2);
   const same = draftToSend(draft.content, draft.pictures, draft.attached);
   assert.equal(same.text, text);
   assert.deepEqual([same.files, same.missing], [[], 0]);
   assert.deepEqual(same.kept.sort(), ['d1', 'p1', 'p2']);
   const without = draftToSend(draft.content.replace(/ B .*$/, ''), draft.pictures, []);
   assert.deepEqual(without.kept, ['p1']);
   // One lost picture does not lock the text; it blocks the save until it is taken out.
   // VI: Mất một ảnh không khoá cả bài; nó chặn việc lưu cho tới khi được bỏ ra.
   const broken = await storedDraft(text, files, async (id) =>
      id === 'p1' ? undefined : new Blob(['x'])
   );
   assert.equal(draftToSend(broken.content, broken.pictures, broken.attached).missing, 1);
   assert.deepEqual(
      broken.attached.map((item) => item.key),
      ['d1']
   );
});

test('plain text written before the editor reads the same as Markdown', () => {
   const text =
      '# Không phải tiêu đề\n* sao\n  1. thụt vào\n- gạch\n\n<b>thẻ</b> `mã` $x$ [a](b) a_b _c_ 1|2 ~~d~~ &amp; \\ ![z](y)\n=== \n> trích';
   const read = (node: { type: string; value?: string; children?: unknown[] }): string =>
      node.type === 'break'
         ? '\n'
         : (node.value ??
           (node.children ?? []).map((child) => read(child as typeof node)).join(''));
   const tree = markdownParser.parse(plainToMarkdown(text));
   assert.deepEqual(
      tree.children.map((node) => node.type),
      ['paragraph', 'paragraph']
   );
   assert.equal(
      tree.children
         .map(read)
         .join('\n\n')
         .replace(/\u00a0/g, ' '),
      text.replace('=== ', '===')
   );
});

test('the contents show a heading as it reads, without the escapes of the visual editor', () => {
   assert.deepEqual(markdownHeadings('# 1\\. Gửi \\*nhanh\\*'), [
      { level: 1, text: '1. Gửi *nhanh*', id: '1-gui-nhanh' },
   ]);
});
