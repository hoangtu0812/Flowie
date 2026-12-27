// Which code blocks of a chat answer get a Run button, and what is typed when it is pressed (DTD-1734).
// VI: Khối code nào trong câu trả lời của chat có nút Chạy, và gõ gì khi bấm (DTD-1734).
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const { commandOf, diagramKind, fenceOf, isPlain, typedOf, MOST_COMMAND } = require('../dist/ai/command-block.js');

const block = (language, code, extra = {}) => ({ language, code, fenced: true, closed: true, ...extra });

test('a block that names a shell may run, in any letter case, over one line or many', () => {
   for (const language of ['bash', 'sh', 'zsh', 'shell', 'powershell', 'pwsh', 'ps1', 'Bash', 'PowerShell']) {
      assert.equal(commandOf(block(language, 'mv a b\n')), 'mv a b', language);
   }
   assert.equal(commandOf(block('bash', 'cd app\nnpm test\n')), 'cd app\nnpm test');
});

test('other languages, and shell sessions that mix output with commands, never run', () => {
   for (const language of ['json', 'ts', 'typescript', 'python', 'diff', 'console', 'shell-session', 'cmd', 'bat', 'yaml', 'sql']) {
      assert.equal(commandOf(block(language, 'mv a b\n')), undefined, language);
   }
});

test('a block with no language runs only when it is one line', () => {
   assert.equal(commandOf(block(undefined, 'mv a b\n')), 'mv a b');
   assert.equal(commandOf(block('', 'mv a b\n')), 'mv a b');
   assert.equal(commandOf(block(undefined, 'cd app\nnpm test\n')), undefined);
});

test('an indented block, a block still open, an empty one and a huge one never run', () => {
   assert.equal(commandOf(block('bash', 'mv a b\n', { fenced: false })), undefined);
   assert.equal(commandOf(block('bash', 'mv a b\n', { closed: false })), undefined);
   assert.equal(commandOf(block('bash', '\n')), undefined);
   assert.equal(commandOf(block('bash', '   \n')), undefined);
   assert.equal(commandOf(block('bash', `${'x'.repeat(MOST_COMMAND)}\n`)), 'x'.repeat(MOST_COMMAND));
   assert.equal(commandOf(block('bash', `${'x'.repeat(MOST_COMMAND + 1)}\n`)), undefined);
});

test('a character a person cannot see, or that a terminal reads as a key, keeps Run away', () => {
   const hidden = {
      'escape sequence': 'echo \u001b[2Jhi',
      'carriage return': 'echo a\r\necho b',
      'tab (a terminal completes it)': 'echo\ta',
      'null': 'echo a\u0000b',
      'bell': 'echo \u0007',
      'delete': 'echo a\u007f',
      'zero-width space': 'rm​ -rf x',
      'zero-width joiner': 'ec‍ho a',
      'right-to-left override': 'echo hidden‮text',
      'bidirectional isolate': 'echo ⁦a⁩',
      'byte order mark': '﻿echo a',
      'soft hyphen': 'ec­ho a',
      'no-break space': 'echo a',
      'ideographic space': 'echo　a',
      'line separator': 'echo a echo b',
      'tag character': 'echo a\u{e0041}',
      'private use': 'echo ',
      'hangul filler': 'echo ㅤ',
      'braille blank': 'echo ⠀',
      'variation selector': 'echo a️',
   };
   for (const [name, text] of Object.entries(hidden)) {
      assert.equal(isPlain(text), false, name);
      assert.equal(commandOf(block('bash', `${text}\n`)), undefined, name);
   }
});

test('ordinary text, accents, Vietnamese and symbols are what they look like', () => {
   for (const text of ['mv "Tài liệu" ~/docs', 'echo "ñ ü é — ✓"', "grep -rn 'a|b' src/ | wc -l", 'git commit -m "feat: x"\nls']) {
      assert.equal(isPlain(text), true, text);
      assert.equal(commandOf(block('bash', `${text}\n`)), text, text);
   }
});

test('the typed text is the shown text with an Enter between lines', () => {
   assert.equal(typedOf('echo a'), 'echo a');
   assert.equal(typedOf('echo a\necho b\necho c'), 'echo a\recho b\recho c');
});

test('a fence is closed only by a line of the same mark, at least as long, at the end', () => {
   assert.deepEqual(fenceOf('```bash\nmv a b\n```'), { fenced: true, closed: true });
   assert.deepEqual(fenceOf('```bash\nmv a b\n```\n'), { fenced: true, closed: true });
   assert.deepEqual(fenceOf('~~~\nmv a b\n~~~'), { fenced: true, closed: true });
   assert.deepEqual(fenceOf('````\nmv a b\n`````'), { fenced: true, closed: true });
   assert.deepEqual(fenceOf('  ```bash\n  mv a b\n  ```'), { fenced: true, closed: true });
   // Cut off by Stop or by a turn that is still going. VI: Bị cụt do Stop hay lượt còn đang chạy.
   assert.deepEqual(fenceOf('```bash\nmv a b'), { fenced: true, closed: false });
   assert.deepEqual(fenceOf('```bash'), { fenced: true, closed: false });
   assert.deepEqual(fenceOf('```bash\nmv a b\n``'), { fenced: true, closed: false });
   assert.deepEqual(fenceOf('````\nmv a b\n```'), { fenced: true, closed: false });
   assert.deepEqual(fenceOf('~~~\nmv a b\n```'), { fenced: true, closed: false });
   // An indented block has no fence. VI: Khối thụt đầu dòng không có rào.
   assert.deepEqual(fenceOf('    mv a b'), { fenced: false, closed: false });
});

test('the kind of a diagram is read past its comments, and at once however they are written', () => {
   for (const [source, kind] of [
      ['graph TD\nA', 'flowchart'],
      ['  sequenceDiagram\nA->>B: x', 'sequenceDiagram'],
      ['%% a note\n%%{init: {}}%%\n\nstateDiagram-v2\n', 'stateDiagram-v2'],
      ['---\ntitle: x\n---\n%% note\npie', 'pie'],
      ['%% only a note', undefined],
      ['', undefined],
   ]) assert.equal(diagramKind(source), kind);
   const from = performance.now();
   assert.equal(diagramKind('%'.repeat(20_000)), undefined);
   assert.equal(diagramKind('%%\n'.repeat(5_000)), undefined);
   assert.ok(performance.now() - from < 1000);
});
