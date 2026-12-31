// The real Codex from npm, on a Windows machine of GitHub (DTD-2432): Flowie finds it and it says its version, started as a chat starts it and
// as a terminal does, while Node is only in the folder its installer uses. Nothing signs in and no question is asked. It downloads a package, so it
// is not among the tests of `pnpm test` and refuses to run anywhere else. Run it with `files` of desktop-installers: ci/codex-npm.test.mjs.
// VI: Codex thật từ npm, trên máy Windows của GitHub (DTD-2432): Flowie tìm thấy nó và nó nói phiên bản, được mở theo cách chat mở và theo cách
// VI: terminal mở, trong khi Node chỉ nằm ở thư mục mà bộ cài Node dùng. Không đăng nhập và không hỏi câu nào. Bài này tải một gói về, nên không
// VI: nằm trong các test của `pnpm test` và từ chối chạy ở nơi khác. Chạy bằng ô `files` của desktop-installers: ci/codex-npm.test.mjs.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync } from 'node:fs';
import { mkdtemp, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { findCodex } from '../dist/ai/agent-path.js';
import { pathOfPerson } from '../dist/ai/agents.js';
import { nodeOn } from '../dist/ai/node-path.js';

const VERSION = '0.180.0';

test('the real Codex from npm is found and says its version', async () => {
   assert.ok(process.env.GITHUB_ACTIONS && process.platform === 'win32', 'only on a Windows machine of GitHub');
   const home = await realpath(await mkdtemp(join(tmpdir(), 'flowie-codex-npm-')));
   const npm = join(home, 'npm');
   execFileSync('npm', ['install', '-g', '--prefix', npm, `@openai/codex@${VERSION}`], { shell: true, stdio: 'inherit' });
   const node = join(home, 'Program Files', 'nodejs');
   mkdirSync(node, { recursive: true });
   copyFileSync(process.execPath, join(node, 'node.exe'));
   delete process.env.FLOWIE_CODEX_PATH;
   Object.assign(process.env, { PATH: [npm, join(process.env.SystemRoot, 'System32')].join(';'), ProgramFiles: join(home, 'Program Files'), LOCALAPPDATA: home, USERPROFILE: home, CODEX_HOME: home });

   const program = await findCodex();
   assert.equal(program, join(npm, 'node_modules', '@openai', 'codex', 'bin', 'codex.js'));
   const PATH = await pathOfPerson();
   assert.equal(nodeOn(PATH), join(node, 'node.exe'));
   const said = [
      execFileSync(nodeOn(PATH), [program, '--version'], { encoding: 'utf8' }),
      execFileSync(join(process.env.SystemRoot, 'System32', 'cmd.exe'), ['/d', '/c', 'codex --version'], { encoding: 'utf8', env: { ...process.env, PATH } }),
   ];
   for (const one of said) assert.match(one, new RegExp(`codex-cli ${VERSION.replaceAll('.', '\\.')}`));
});
