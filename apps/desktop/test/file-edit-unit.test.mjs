// Saving a file from its tab (DTD-2015): bytes stay as they were outside the change, nothing goes over a newer file, and
// nothing leaves the worktree.
// VI: Lưu file từ tab (DTD-2015): byte ngoài phần sửa giữ nguyên, không đè lên file mới hơn, và không ra ngoài worktree.
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

const { openFile, saveFile, withEndings } = createRequire(import.meta.url)('../dist/ai/file-edit.js');
const { diffWithText } = createRequire(import.meta.url)('../dist/ai/source.js');
let folder, root;
const put = (name, bytes) => writeFile(join(root, name), bytes);
const bytes = (name) => readFile(join(root, name));

before(async () => {
   folder = await mkdtemp(join(tmpdir(), 'flowie-file-edit-'));
   root = join(folder, 'root');
   await mkdir(join(root, 'sub'), { recursive: true });
   await writeFile(join(folder, 'outside.txt'), 'secret');
});
after(() => rm(folder, { recursive: true, force: true }));

test('line endings stay as they were, new lines take the ones the file uses', () => {
   assert.equal(withEndings('a\r\nb\r\nc\r\n', 'a\nB\nnew\nc\n'), 'a\r\nB\r\nnew\r\nc\r\n');
   assert.equal(withEndings('a\r\nb\nc\n', 'a\nb\nC\n'), 'a\r\nb\nC\n');
   assert.equal(withEndings('a\nb', 'a\nb\n'), 'a\nb\n');
   assert.equal(withEndings('a\r\nb\r\nc', 'a\nb\nc\n'), 'a\r\nb\r\nc\r\n');
   // One line changed among mixed endings keeps its own. VI: Một dòng đổi giữa các kiểu xuống dòng lẫn lộn thì giữ kiểu của mình.
   assert.equal(withEndings('a\r\nb\nc\r\n', 'a\nB\nc\n'), 'a\r\nB\nc\r\n');
   assert.equal(withEndings('', 'x\ny'), 'x\ny');
   assert.equal(withEndings('a\r\na\r\n', 'a\n'), 'a\r\n');
});

test('the encoding, its mark and the mode of the file are kept', async () => {
   for (const [name, before, after] of [
      ['bom.txt', Buffer.from('\ufeffxin chào\r\n'), Buffer.from('\ufeffxin chào bạn\r\n')],
      ['wide.txt', Buffer.from('\ufeffxin chào\r\n', 'utf16le'), Buffer.from('\ufeffxin chào bạn\r\n', 'utf16le')],
   ]) {
      await put(name, before);
      const opened = await openFile(root, name);
      assert.equal(opened.text, 'xin chào\n');
      assert.equal(opened.editable, true);
      await saveFile(root, name, 'xin chào bạn\n', opened.version);
      assert.deepEqual(await bytes(name), after);
   }
   await writeFile(join(root, 'run.sh'), 'echo\n', { mode: 0o755 });
   const { version } = await openFile(root, 'run.sh');
   await saveFile(root, 'run.sh', 'echo hi\n', version);
   if (process.platform !== 'win32') assert.equal((await stat(join(root, 'run.sh'))).mode & 0o777, 0o755);
});

test('bytes that are not UTF-8, and a lone carriage return, are shown but not edited', async () => {
   await put('latin.txt', Buffer.from([0x63, 0x61, 0x66, 0xe9]));
   await put('mac.txt', 'a\rb\n');
   assert.equal((await openFile(root, 'latin.txt')).editable, false);
   assert.equal((await openFile(root, 'mac.txt')).editable, false);
   await assert.rejects(saveFile(root, 'latin.txt', 'x', (await openFile(root, 'latin.txt')).version), /not UTF-8/);
});

test('a file that changed or went away is not written over until the person says so', async () => {
   await put('note.txt', 'one\n');
   const { version } = await openFile(root, 'note.txt');
   await put('note.txt', 'an agent wrote this\n');
   const refused = await saveFile(root, 'note.txt', 'mine\n', version);
   assert.equal(refused.conflict, true);
   assert.equal(await readFile(join(root, 'note.txt'), 'utf8'), 'an agent wrote this\n');
   assert.match(await diffWithText(root, 'note.txt', 'mine\n'), /-an agent wrote this\n\+mine/);
   assert.equal(await diffWithText(root, 'note.txt', 'an agent wrote this\n'), '');
   assert.equal((await saveFile(root, 'note.txt', 'mine\n', refused.version)).conflict, undefined);
   assert.equal(await readFile(join(root, 'note.txt'), 'utf8'), 'mine\n');
   const again = await openFile(root, 'note.txt');
   await rm(join(root, 'note.txt'));
   const gone = await saveFile(root, 'note.txt', 'back\n', again.version);
   assert.deepEqual(gone, { version: '', conflict: true });
   await saveFile(root, 'note.txt', 'back\n', '');
   assert.equal(await readFile(join(root, 'note.txt'), 'utf8'), 'back\n');
});

test('nothing outside the worktree is read or written, also through a link', async () => {
   await assert.rejects(openFile(root, '../outside.txt'), /outside the worktree/);
   await assert.rejects(saveFile(root, '../outside.txt', 'x', ''), /outside the worktree/);
   try {
      await symlink(join(folder, 'outside.txt'), join(root, 'link.txt'));
      await symlink(folder, join(root, 'way-out'), 'dir');
   } catch (cause) {
      if (cause.code === 'EPERM') return; // Windows without the right to make links. VI: Windows không có quyền tạo liên kết.
      throw cause;
   }
   await assert.rejects(openFile(root, 'link.txt'), /outside the worktree/);
   await assert.rejects(saveFile(root, 'link.txt', 'x', ''), /outside the worktree/);
   await assert.rejects(saveFile(root, 'way-out/outside.txt', 'x', ''), /outside the worktree/);
   assert.equal(await readFile(join(folder, 'outside.txt'), 'utf8'), 'secret');
});

test('pictures and PDFs are recognised, and an SVG can be read as text', async () => {
   await put('dot.png', Buffer.from('iVBORw0KGgo=', 'base64'));
   await put('drawing.svg', '<svg xmlns="http://www.w3.org/2000/svg"/>');
   await put('paper.pdf', '%PDF-1.4');
   assert.match((await openFile(root, 'dot.png')).data, /^data:image\/png;base64,/);
   assert.equal((await openFile(root, 'drawing.svg')).kind, 'picture');
   assert.equal((await openFile(root, 'drawing.svg', true)).kind, 'text');
   assert.equal((await openFile(root, 'paper.pdf')).kind, 'pdf');
});
