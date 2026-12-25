// Which shortcut a key press is, in and out of a terminal, and the order of the command palette (DTD-2013).
// VI: Một lần bấm phím là phím tắt nào, trong và ngoài terminal, và thứ tự của bảng lệnh (DTD-2013).
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

async function load(entry) {
   const folder = await mkdtemp(join(tmpdir(), 'flowie-keys-'));
   const file = join(folder, 'out.mjs');
   try {
      await build({ entryPoints: [entry], bundle: true, format: 'esm', outfile: file, logLevel: 'silent' });
      return await import(pathToFileURL(file).href);
   } finally {
      await rm(folder, { recursive: true, force: true });
   }
}
const { shortcutOf } = await load('src/ai-ui/keys.ts');
const { matching } = await load('src/ai-ui/palette-match.ts');
const press = (keys) => ({
   key: keys.split(' ').at(-1),
   ctrlKey: keys.includes('Ctrl'),
   metaKey: keys.includes('Cmd'),
   shiftKey: keys.includes('Shift'),
   altKey: keys.includes('Alt'),
});

test('in a Windows terminal Ctrl with a letter goes to the shell, and Ctrl Shift to the app', () => {
   for (const key of 'blnkf') assert.equal(shortcutOf(press(`Ctrl ${key}`), true, false), undefined);
   assert.equal(shortcutOf(press('Ctrl Shift K'), true, false), 'palette');
   assert.equal(shortcutOf(press('Ctrl Shift F'), true, false), 'find');
   assert.equal(shortcutOf(press('Ctrl Shift T'), true, false), 'reopen');
   assert.equal(shortcutOf(press('Ctrl Shift D'), true, false), 'developer');
   assert.equal(shortcutOf(press('Ctrl Shift O'), true, false), 'overview');
   assert.equal(shortcutOf(press('Ctrl Shift F'), false, false), 'search');
   assert.equal(shortcutOf(press('Ctrl Shift K'), false, false), undefined);
   assert.deepEqual([...'yn'].map((key) => shortcutOf(press(`Ctrl Shift ${key}`), true, false)), ['allow', 'deny']);
   assert.deepEqual([...'blnkf'].map((key) => shortcutOf(press(`Ctrl ${key}`), false, false)), ['sidebar', 'right', 'worktree', 'palette', 'find']);
});

test('on macOS a terminal keeps Ctrl, and ⌘ is the app’s everywhere', () => {
   for (const key of 'blnkf') assert.equal(shortcutOf(press(`Ctrl ${key}`), true, true), undefined);
   assert.deepEqual([...'blnkf'].map((key) => shortcutOf(press(`Cmd ${key}`), true, true)), ['sidebar', 'right', 'worktree', 'palette', 'find']);
   assert.equal(shortcutOf(press('Cmd Shift F'), true, true), 'search');
   assert.deepEqual(['Cmd Shift D', 'Ctrl Shift D'].map((keys) => shortcutOf(press(keys), true, true)), ['developer', undefined]);
   assert.equal(shortcutOf(press('Ctrl k'), false, true), undefined);
   assert.equal(shortcutOf(press('Cmd Alt b'), false, true), undefined);
   assert.equal(shortcutOf(press('b'), false, true), undefined);
});

test('the palette wants every word, and puts names before paths', () => {
   const entries = [
      { name: 'index.ts', more: 'src/login/index.ts' },
      { name: 'old-login.ts', more: 'src/old-login.ts' },
      { name: 'Login.tsx', more: 'src/Login.tsx' },
   ];
   const names = (query, most) => matching(entries, query, most).map(({ name }) => name);
   assert.deepEqual(names('login'), ['Login.tsx', 'old-login.ts', 'index.ts']);
   assert.deepEqual(names('login src index'), ['index.ts']);
   assert.deepEqual(names('login nothing'), []);
   assert.deepEqual(names('', 2), ['index.ts', 'old-login.ts']);
});

test('the usual way to open an agent comes before the other one, whatever its name starts with', () => {
   const agents = [{ name: 'New Claude Code agent', word: 'Claude Code' }, { name: 'Claude Code in a terminal' }];
   for (const query of ['claude', 'Claude Code', 'new claude']) assert.equal(matching(agents, query)[0].name, 'New Claude Code agent', query);
   assert.equal(matching(agents, 'claude terminal')[0].name, 'Claude Code in a terminal');
});
