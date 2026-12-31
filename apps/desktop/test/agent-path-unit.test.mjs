// Where the programs of agents are found on Windows when npm installed them (DTD-2432): the text of each shim is what npm's cmd-shim writes.
// VI: Nơi tìm thấy chương trình của agent trên Windows khi cài bằng npm (DTD-2432): nội dung mỗi shim đúng như cmd-shim của npm ghi ra.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { after, beforeEach, test } from 'node:test';
import { findClaude, findCodex, findNamed, programInShim } from '../dist/ai/agent-path.js';
import { pathOfPerson } from '../dist/ai/agents.js';
import { phoneRuns } from '../dist/mobile/phone.js';

const HEAD = ['@ECHO off', 'GOTO start', ':find_dp0', 'SET dp0=%~dp0', 'EXIT /b', ':start', 'SETLOCAL', 'CALL :find_dp0'];
const nodeShim = (script) =>
   [...HEAD, '', 'IF EXIST "%dp0%\\node.exe" (', '  SET "_prog=%dp0%\\node.exe"', ') ELSE (', '  SET "_prog=node"', '  SET PATHEXT=%PATHEXT:;.JS;=;%', ')', '', `endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\${script}" %*`, ''].join('\r\n');
const CODEX = 'node_modules\\@openai\\codex\\bin\\codex.js';
const CLAUDE = 'node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe';
const claudeShim = [...HEAD, `"%dp0%\\${CLAUDE}"   %*`, ''].join('\r\n');

test('a shim names the script Node runs, and never Node itself', () => {
   assert.equal(programInShim('C:/npm', nodeShim(CODEX)), join('C:/npm', CODEX));
   assert.equal(programInShim('C:/npm', claudeShim), join('C:/npm', CLAUDE));
   // pnpm writes its shims with %~dp0 and no variable. VI: pnpm viết shim bằng %~dp0 và không dùng biến.
   assert.equal(programInShim('C:/pnpm', '@IF EXIST "%~dp0\\node.exe" (\r\n  "%~dp0\\node.exe"  "%~dp0\\global\\codex.js" %*\r\n) ELSE (\r\n  node  "%~dp0\\global\\codex.js" %*\r\n)'), join('C:/pnpm', 'global\\codex.js'));
   assert.equal(programInShim('C:/npm', 'IF EXIST "%dp0%\\node.exe" (\r\n)'), undefined);
});

const only = { skip: process.platform !== 'win32' && 'npm writes these shims on Windows' };
const NAMES = ['PATH', 'ProgramFiles', 'LOCALAPPDATA', 'USERPROFILE', 'FLOWIE_CODEX_PATH', 'FLOWIE_CLAUDE_PATH', 'FLOWIE_GH_PATH', 'FLOWIE_GIT_HOSTING'];
const old = NAMES.map((name) => [name, process.env[name]]);
const folders = [];
let home, npm;
const put = (file, text = '') => {
   mkdirSync(dirname(file), { recursive: true });
   writeFileSync(file, text);
   return file;
};
beforeEach(async () => {
   // A computer of its own: nothing the person has installed is in sight. VI: Một máy riêng: không thấy gì người dùng đã cài.
   home = await realpath(await mkdtemp(join(tmpdir(), 'flowie-shims-')));
   folders.push(home);
   npm = join(home, 'npm');
   Object.assign(process.env, { PATH: npm, ProgramFiles: join(home, 'Program Files'), LOCALAPPDATA: join(home, 'Local'), USERPROFILE: home });
   for (const name of NAMES.slice(4)) delete process.env[name];
   put(join(npm, 'codex.cmd'), nodeShim(CODEX));
   put(join(npm, CODEX), 'console.log(process.argv.slice(2).join(" "));');
});
after(async () => {
   for (const [name, value] of old) value === undefined ? delete process.env[name] : (process.env[name] = value);
   for (const folder of folders) await rm(folder, { recursive: true, force: true, maxRetries: 5 });
});
const node = (folder) => put(join(folder, 'node.exe'));

test('Codex installed by npm is found, with Node beside its shim or elsewhere on PATH', only, async () => {
   node(npm);
   assert.equal(await findCodex(), join(npm, CODEX));
   assert.equal(await findNamed('codex', 'Mine'), join(npm, CODEX));
   assert.equal(await findNamed(join(npm, 'codex.cmd'), 'Mine'), join(npm, CODEX));
   rmSync(join(npm, 'node.exe'));
   process.env.PATH = [npm, dirname(node(join(home, 'node')))].join(delimiter);
   assert.equal(await findCodex(), join(npm, CODEX));
});

test('a Node installed after Flowie was opened runs it, and comes last on PATH', only, async () => {
   const late = dirname(node(join(home, 'Program Files', 'nodejs')));
   assert.equal(await pathOfPerson(), [npm, late].join(delimiter));
   assert.equal(await findCodex(), join(npm, CODEX));
   node(npm);
   assert.equal(await pathOfPerson(), npm, 'the person’s own Node is enough');
});

test('without Node it says that Node is missing, or takes the Codex app', only, async () => {
   await assert.rejects(findCodex(), /needs Node\.js/);
   await assert.rejects(findNamed(join(npm, 'codex.cmd'), 'Mine'), /needs Node\.js/);
   const app = put(join(home, 'Local', 'Programs', 'OpenAI', 'Codex', 'bin', 'codex.exe'));
   assert.equal(await findCodex(), app);
   rmSync(join(npm, 'codex.cmd'));
   rmSync(app);
   await assert.rejects(findCodex(), /Codex is not installed/);
});

test('Claude Code installed by npm is a program and needs no Node', only, async () => {
   put(join(npm, 'claude.cmd'), claudeShim);
   const program = put(join(npm, CLAUDE));
   assert.equal(await findClaude(), program);
});

test('a package from npm whose command is `gh` is not taken for GitHub’s program', only, async () => {
   const git = dirname(execFileSync('where.exe', ['git'], { encoding: 'utf8', env: { ...process.env, PATH: old[0][1] } }).trim().split(/\r?\n/)[0]);
   put(join(npm, 'gh.cmd'), nodeShim('node_modules\\gh\\bin\\gh.js'));
   put(join(npm, 'node_modules', 'gh', 'bin', 'gh.js'));
   node(npm);
   process.env.PATH = [npm, git].join(delimiter);
   process.env.FLOWIE_GIT_HOSTING = 'github';
   const work = join(home, 'work');
   execFileSync('git', ['init', '-q', work]);
   assert.match((await phoneRuns(work)).problem.en, /not installed|not found|Install/i);
});
