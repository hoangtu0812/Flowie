// A prompt typed into a terminal reaches the agent word for word and runs nothing (DTD-1684). On Windows
// each prompt goes through a real PowerShell 5.1, as a terminal tab types it, into a program (node.exe)
// and into an npm-style `.cmd` shim that passes it on through cmd.exe.
// VI: Prompt gõ vào terminal tới agent nguyên văn và không chạy gì (DTD-1684). Trên Windows mỗi prompt đi qua
// VI: PowerShell 5.1 thật, như tab terminal gõ, vào một chương trình (node.exe) và vào shim `.cmd` kiểu npm chuyển tiếp
// VI: qua cmd.exe.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

const require = createRequire(import.meta.url);
const { quoteForShell } = require('../dist/ai/agents.js');
const windows = process.platform === 'win32';
let folder;

const PROMPTS = [
   'don’t run anything; echo hacked',
   'say "hi" & echo pwned > PWNED',
   'a"&echo pwned>PWNED',
   '"quoted" | echo pwned > PWNED',
   '$(whoami) and `backtick` and $env:PATH',
   '‘curly’ ‚low‛ \'plain\'',
   'path C:\\some dir\\',
   'ends with a quote\\"',
   '50% of the work',
];

before(async () => {
   folder = await mkdtemp(join(tmpdir(), 'flowie-quote-'));
   await writeFile(
      join(folder, 'probe.js'),
      "require('fs').writeFileSync(require('path').join(__dirname, 'heard.json'), JSON.stringify(process.argv.slice(2)));\n"
   );
   await writeFile(join(folder, 'probe.cmd'), '@node "%~dp0probe.js" %*\r\n');
});

after(() => rm(folder, { recursive: true, force: true }));

// Types one line into PowerShell 5.1 as a terminal does, and returns what the program heard.
// VI: Gõ một dòng vào PowerShell 5.1 như terminal, và trả về những gì chương trình nghe được.
async function through(line) {
   await rm(join(folder, 'heard.json'), { force: true });
   await writeFile(join(folder, 'line.ps1'), `Set-Location -LiteralPath '${folder}'\r\n${line}\r\n`, 'utf8');
   // A .ps1 written by Node has no BOM, so PowerShell 5.1 reads it as the system code page; a BOM makes it UTF-8.
   // VI: File .ps1 do Node ghi không có BOM nên PowerShell 5.1 đọc theo code page; thêm BOM để đọc UTF-8.
   const text = await readFile(join(folder, 'line.ps1'), 'utf8');
   await writeFile(join(folder, 'line.ps1'), `\ufeff${text}`, 'utf8');
   execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', join(folder, 'line.ps1')], {
      stdio: 'ignore',
   });
   return JSON.parse(await readFile(join(folder, 'heard.json'), 'utf8'));
}

test('a prompt reaches a program word for word through PowerShell', { skip: !windows }, async () => {
   for (const prompt of PROMPTS) {
      const heard = await through(`& node '${join(folder, 'probe.js')}' ${quoteForShell(prompt, 'program')}`);
      // A prompt with `"` starts with a space. VI: Prompt có `"` bắt đầu bằng một khoảng trắng.
      assert.deepEqual(heard.map((word) => word.trimStart()), [prompt], prompt);
      assert.equal(existsSync(join(folder, 'PWNED')), false, prompt);
   }
});

test('a prompt reaches a .cmd shim word for word, and cmd.exe runs nothing in it', { skip: !windows }, async () => {
   for (const prompt of PROMPTS) {
      const heard = await through(`& '${join(folder, 'probe.cmd')}' ${quoteForShell(prompt, 'batch')}`);
      // A prompt without a space gets one at its end, so PowerShell quotes it. VI: Prompt không có khoảng trắng được thêm một ở cuối để PowerShell bọc nháy.
      assert.deepEqual(heard.map((word) => word.trimEnd()), [prompt], prompt);
      assert.equal(existsSync(join(folder, 'PWNED')), false, prompt);
   }
});

test('POSIX shells get single quotes', () => {
   assert.equal(quoteForShell("it's $(x) \"y\"", 'program', false), `'it'\\''s $(x) "y"'`);
});
