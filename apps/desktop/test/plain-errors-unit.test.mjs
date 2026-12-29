// A program that does not answer in time, or fails without a word, is told in the app's words: Node's own message holds the
// whole command line, for PowerShell an encoded script (DTD-2159).
// VI: Chương trình không trả lời kịp, hoặc hỏng mà không nói gì, được báo bằng lời của app: câu lỗi của Node chứa cả dòng
// VI: lệnh, với PowerShell là script đã mã hoá (DTD-2159).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, afterEach, test } from 'node:test';

const require = createRequire(import.meta.url);
const program = require('node:child_process');
const { git, silent } = require('../dist/ai/git.js');
const { endProcess, listProcesses } = require('../dist/ai/processes.js');
const { whoHolds } = require('../dist/ai/holders.js');

const real = program.execFile;
const home = mkdtempSync(join(tmpdir(), 'flowie-words-'));
afterEach(() => void (program.execFile = real));
after(() => {
   rmSync(home, { recursive: true, force: true, maxRetries: 5 });
});
// The real failure of a program stopped by its time limit. VI: Lỗi thật của chương trình bị dừng vì hết giờ.
const late = await new Promise((done) => real(process.execPath, ['-e', 'setTimeout(() => {}, 60000)', '--', '-EncodedCommand'], { timeout: 200 }, done));
const plain = (vi, en) => (problem) => {
   assert.doesNotMatch(`${problem.message} ${problem.vi} ${problem.en}`, /Command failed|EncodedCommand/);
   assert.match(problem.vi, vi);
   assert.match(problem.en, en);
   return true;
};

test('a program stopped by its time limit is said to be slow, one that says nothing to have failed', () => {
   assert.match(late.message, /Command failed.*EncodedCommand/);
   plain(/^gh không trả lời kịp/, /^gh did not answer in time/)(silent('gh', late));
   plain(/không cho biết lý do \(3\)/, /without saying why \(3\)/)(silent('gh', Object.assign(new Error('Command failed: gh'), { code: 3 })));
});

test('Processes: a list that cannot be read, and a stop that did nothing', async (t) => {
   t.mock.method(console, 'error', () => {});
   program.execFile = (...args) => void args.at(-1)(late, '', '#< CLIXML');
   const sessions = { daemon: process.pid, roots: [] };
   await assert.rejects(listProcesses(sessions), plain(/^Chưa đọc được danh sách tiến trình.*đang thử lại/, /could not be read.*trying again/));
   await assert.rejects(endProcess(sessions, 1, 'x', 'force'), plain(/Chưa dừng gì cả/, /Nothing was stopped/));
   assert.equal(console.error.mock.callCount(), 2, 'the details are in the log');
});

test('who holds a folder: no script in the answer', { skip: process.platform !== 'win32' && 'Only checked on Windows' }, async (t) => {
   t.mock.method(console, 'error', () => {});
   program.execFile = (...args) => void args.at(-1)(late, '', '#< CLIXML');
   await assert.rejects(whoHolds(home), plain(/^PowerShell không trả lời kịp/, /^PowerShell did not answer in time/));
});

test('Git keeps its own words, also those it prints as ordinary output', async () => {
   const run = (...args) => execFileSync('git', args, { cwd: home, stdio: 'pipe' });
   run('init', '-q');
   writeFileSync(join(home, 'a.txt'), 'a\n');
   run('add', '.');
   // Kept in the repository: the commit under test needs an author on a machine whose git has none.
   // VI: Ghi trong kho: commit đang thử cần có tác giả cả trên máy mà git chưa đặt tên.
   run('config', 'user.name', 'T');
   run('config', 'user.email', 't@e.com');
   run('commit', '-qm', 'first');
   await assert.rejects(git(home, 'commit', '-m', 'again'), /nothing to commit/);
   await assert.rejects(git(home, 'switch', 'nowhere'), /nowhere/);
});
