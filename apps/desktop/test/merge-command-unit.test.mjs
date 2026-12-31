// Which commands of a job's bot are a merge or a push into the main branch, which only the person's button does (DTD-2430).
// VI: Lệnh nào của bot trong một việc là gộp hoặc đẩy vào nhánh chính, điều chỉ nút bấm của người dùng được làm (DTD-2430).
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const folder = await mkdtemp(join(tmpdir(), 'flowie-merge-command-'));
after(() => rm(folder, { recursive: true, force: true }));
await build({ entryPoints: ['src/ai/flowie-command.ts'], bundle: true, format: 'esm', platform: 'node', outfile: join(folder, 'out.mjs'), logLevel: 'silent', external: ['electron'], banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" } });
const { mergesItself } = await import(pathToFileURL(join(folder, 'out.mjs')).href);
const merges = (command, main = 'develop') => mergesItself('Bash', { command }, main);

test('a merge and a push into the main branch are known in the ways a bot writes them', () => {
   for (const command of [
      'gh pr merge 7 --squash', 'gh pr merge --auto', 'cd web && gh pr merge 7', 'gh -R a/b pr merge 7', "/bin/zsh -lc 'gh pr merge 7'", 'gh api -X PUT repos/a/b/pulls/7/merge', 'gh api repos/a/b/merges -f base=main',
      'az repos pr update --id 4 --status completed', 'az repos pr update --id 4 --auto-complete true', 'az repos pr create --auto-complete',
      'git push origin main', 'git push origin HEAD:develop', 'git push origin +HEAD:refs/heads/main', 'git -C ../web push origin x:master', 'npm test; git push --all', 'git push --mirror', 'git.exe push origin "main"',
   ]) assert.equal(merges(command), true, command);
});

test('PowerShell is read as well, with its quotes, its call sign and its broken lines, and so is what a shell is given to run', () => {
   for (const command of [
      'gh pr merge 5', "& 'C:\\Program Files\\GitHub CLI\\gh.exe' pr merge 5 --squash", '& "gh" pr merge 5', 'cd web; gh pr merge 5 --body "all good"', 'gh pr `\r\n  merge 5', "git push origin 'HEAD:main'", '$x = 1; git push origin HEAD:"develop"',
      'powershell.exe -NoProfile -Command "gh pr merge 5"', "pwsh -c 'git push origin main'", 'cmd /c "gh pr merge 5"',
   ]) assert.equal(mergesItself('PowerShell', { command }, 'develop'), true, command);
   for (const command of ['bash -c "gh pr merge 5"', '"C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" -Command \'gh pr merge 5\'', 'gh pr \\\n merge 5']) assert.equal(merges(command), true, command);
   for (const command of ["git commit -m 'gh pr merge 5 later'", 'Write-Output "git push origin main"', 'Get-Content "docs/how to merge.md"', 'powershell -Command "git status"', 'git push']) assert.equal(mergesItself('PowerShell', { command }, 'develop'), false, command);
});

test('ordinary work goes on, also when its words speak of a merge', () => {
   for (const command of [
      'git push', 'git push -u origin HEAD', 'git push origin kv-7', 'git push origin main:kv-7', 'git merge origin/main', 'git fetch origin main', 'git commit -m "gh pr merge comes later"', 'gh pr view 7', 'gh pr create --base main',
      'az repos pr update --id 4 --status active', 'az repos pr update --id 4 --auto-complete false', 'npm run push main', 'git checkout main', 'echo done',
   ]) assert.equal(merges(command), false, command);
   assert.equal(mergesItself('Read', { file_path: 'gh pr merge' }), false);
});
