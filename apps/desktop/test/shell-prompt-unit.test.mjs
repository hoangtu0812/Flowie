// Flowie's prompt in a real bash and zsh (DTD-2152): on macOS bash is the old 3.2. The marks say what runs and how it ended, a folder
// whose name reads as a command is never run, and a prompt the person made stays until they choose.
// VI: Dấu nhắc của Flowie trong bash và zsh thật (DTD-2152): trên macOS bash là bản 3.2 cũ. Các dấu nói lệnh nào chạy và kết thúc ra sao,
// VI: thư mục có tên giống một lệnh không bao giờ bị chạy, và dấu nhắc do người dùng tự làm được giữ tới khi họ chọn.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { until } from './wait.mjs';

const load = createRequire(import.meta.url);
const { BASH_LOADS, BASHRC, SAYS_PLACE, ZSHENV } = load('../dist/ai/shell-marks.js');
const folder = realpathSync(mkdtempSync(join(tmpdir(), 'flowie-prompt-')));
after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 5 }));

const SHELLS = { bash: ['.bash_profile', "PS1='\\h:\\W \\u\\$ '\n"], zsh: ['.zshrc', "PROMPT='%n@%m %1~ %# '\n"] };
const OWN = { bash: 'PS1="mine> "\nPROMPT_COMMAND="true; $PROMPT_COMMAND"\n', zsh: 'setopt prompt_subst\nPROMPT="mine> "\nRPROMPT=right\n' };
function open(shell, name, rc, style = '') {
   const home = join(folder, `${shell}-${name}`);
   mkdirSync(home);
   for (const [file, text] of [[SHELLS[shell][0], rc], ['.zshenv', ''], ['.hushlogin', '']]) writeFileSync(join(home, file), text);
   const marks = join(home, 'marks');
   mkdirSync(marks);
   for (const [file, text] of [['.zshenv', ZSHENV], ['bash', BASHRC], ['style', style]]) writeFileSync(join(marks, file), text);
   const terminal = load('node-pty').spawn(`/bin/${shell}`, ['-l'], {
      name: 'xterm-256color', cols: 90, rows: 30, cwd: home,
      env: { PATH: process.env.PATH, HOME: home, LANG: 'en_US.UTF-8', TERM: 'xterm-256color', FLOWIE_PROMPT: join(marks, 'style'), ...(shell === 'zsh' ? { ZDOTDIR: marks } : { FLOWIE_BASH: join(marks, 'bash'), PROMPT_COMMAND: BASH_LOADS }) },
   });
   let said = '';
   terminal.onData((text) => (said += text));
   // Its marks in order; a prompt drawn again says the same twice. VI: Các dấu theo thứ tự; dấu nhắc vẽ lại thì báo trùng.
   const heard = () => [...said.matchAll(/\x1b\]133;([^\x07]*)\x07/g)].map(([, one]) => one).filter((one, index, all) => one !== all[index - 1]);
   const prompts = () => heard().filter((one) => one.startsWith('A')).length;
   return {
      home, heard, choose: (one) => writeFileSync(join(marks, 'style'), one), write: (text) => terminal.write(text),
      // Waits for the shell to be gone: zsh writes its history as it leaves, into the folder that is removed next.
      // VI: Chờ shell thoát hẳn: zsh ghi lịch sử lúc thoát, vào đúng thư mục sắp bị xoá.
      end: () => new Promise((done) => (terminal.onExit(done), terminal.kill())),
      since: () => { const from = said.length; return () => said.slice(from); },
      ready: () => until(`the prompt of ${shell}: ${JSON.stringify(said)}`, () => prompts() > 0),
      async run(line) {
         const before = heard().length;
         terminal.write(`${line}\r`);
         await until(`the prompt after ${line}`, () => heard().slice(before).some((one) => one.startsWith('A'))).catch(() => assert.fail(`no prompt after ${line}: ${JSON.stringify(said)}`));
         return heard().slice(before);
      },
   };
}

for (const shell of Object.keys(SHELLS)) {
   const skip = !existsSync(`/bin/${shell}`) || process.platform === 'win32';
   test(`${shell}: the prompt with its marks`, { skip }, async () => {
      // As the files of macOS do, these end in a line that failed. VI: Như các file của macOS, file này kết thúc bằng một dòng lỗi.
      const one = open(shell, 'plain', `${SHELLS[shell][1]}false\n`);
      const start = one.since();
      await one.ready();
      await until('a green arrow', () => /\x1b\[32m❯/.test(start()));
      assert.match(one.heard()[0], /^A;flowie=\d+;cwd=\/.*-plain$/);
      const number = Number(/\d+/.exec(one.heard()[0])[0]);
      const [ran, ended, next] = await one.run('echo hi');
      assert.deepEqual([ran, ended, next], ['C;cmdline=echo hi', 'D;0', `A;flowie=${(number + 1) % 2048};cwd=${one.home}`]);
      let printed = one.since();
      assert.equal((await one.run('false'))[1], 'D;1');
      await until('a red arrow', () => /\x1b\[31m❯/.test(printed()));
      assert.deepEqual((await one.run('')).map((mark) => mark[0]), ['A'], 'an empty line is no command');
      const name = '$(touch ran)100%d-long-name';
      printed = one.since();
      assert.equal((await one.run(`mkdir '${name}' && cd *long*`)).at(-1).split(';cwd=')[1], join(one.home, name));
      await until('its short name', () => printed().includes(`${name.slice(0, 19)}…`));
      assert.ok(!readdirSync(one.home).includes('ran') && !readdirSync(join(one.home, name)).includes('ran'), 'the name was run');
      await one.end();
   });
   test(`${shell}: a prompt of one's own stays until another is chosen, and comes back`, { skip }, async () => {
      const one = open(shell, 'own', OWN[shell]);
      await one.ready();
      assert.equal(one.heard()[0], 'A;flowie=own');
      const printed = one.since();
      assert.deepEqual(await one.run('false'), ['C;cmdline=false', 'D;1', 'A;flowie=own']);
      await until('it', () => printed().includes('mine> '));
      one.choose('flowie');
      assert.match((await one.run('')).at(-1), /^A;flowie=\d+;cwd=/);
      one.choose('mine');
      if (shell === 'zsh') {
         one.write('half');
         const from = one.since();
         one.write('\x1b[24;8~');
         await until('it changes where it stands', () => /mine> .*half/.test(from()));
      } else assert.equal((await one.run('')).at(-1), 'A;flowie=mine');
      await one.end();
   });
}

// PowerShell in the app is terminal-prompt.test.mjs; here is the choice between its prompt and the person's, whose profile a test cannot set.
// VI: PowerShell trong app nằm ở terminal-prompt.test.mjs; ở đây là việc chọn giữa dấu nhắc của nó và của người dùng, vì test không đặt được profile của họ.
test('PowerShell: a prompt of one\'s own stays until another is chosen', { skip: process.platform !== 'win32' }, () => {
   const style = join(folder, 'style');
   const first = (own, chosen) => {
      writeFileSync(style, chosen);
      const said = spawnSync('powershell.exe', ['-NoProfile', '-Command', `${own}; ${SAYS_PLACE}; prompt`], { cwd: folder, encoding: 'utf8', env: { ...process.env, FLOWIE_PROMPT: style } });
      assert.equal(said.stderr, '');
      return said.stdout;
   };
   const drawn = /\x1b\[38;2;\d+;\d+;\d+m[^\n]*\n\x1b\]133;A;flowie=\d+;cwd=/;
   assert.match(first('$null', ''), drawn);
   for (const own of ["function prompt { 'mine> ' }", "function prompt { 'PS ' + (Get-Date) + '> ' }"]) {
      const said = first(own, '');
      assert.match(said, /\x1b\]133;A;flowie=own\x07(mine|PS \d)/);
      assert.doesNotMatch(said, drawn);
      assert.match(first(own, 'flowie'), drawn);
   }
   assert.match(first('$null', 'mine'), /\x1b\]133;A;flowie=mine\x07PS /);
});
