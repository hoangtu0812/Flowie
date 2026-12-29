// How agent process trees end, with no app and no window: stopTree ends an agent together with what it started, also
// a command that ignores SIGTERM after the agent itself exited; the daemon's journal names the agents it runs and
// forgets those that exit; the next daemon stops only what it proves a dead daemon of the same profile left, and
// keeps the record of what it cannot prove or stop; pids 0, 1, negative ones and this process are never signalled;
// and the test cleanup finds every descendant of a process. Dangerous cases run against stand-ins, never real signals.
// VI: Cây tiến trình agent kết thúc thế nào, không cần app hay cửa sổ: stopTree dừng agent cùng những gì nó đã mở, cả
// VI: lệnh bỏ qua SIGTERM sau khi chính agent đã thoát; journal của daemon ghi các agent nó chạy và bỏ những agent đã
// VI: thoát; daemon kế tiếp chỉ dừng những gì nó chứng minh được là daemon đã chết của cùng profile để lại, và giữ bản
// VI: ghi của những gì nó không chứng minh được hay không dừng được; pid 0, 1, số âm và chính tiến trình này không bao
// VI: giờ nhận tín hiệu; và phần dọn của test tìm được mọi tiến trình con cháu. Ca nguy hiểm chạy trên bản giả, không
// VI: gửi tín hiệu thật.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { chmodSync, closeSync, existsSync, linkSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir, uptime } from 'node:os';
import { join, resolve } from 'node:path';
import { after, test } from 'node:test';
import { descendants, endApp, killable, killTree, matchesProfile, stopDaemon, withoutModulePath } from './stop-daemon.mjs';
import { until } from './wait.mjs';

const require = createRequire(import.meta.url);
const { endGroup, endTreesNow, identities, journalChildren, ownChild, safePid, stopTree, sweepOrphans } = require(
   '../dist/ai/process-tree.js'
);

const WINDOWS = process.platform === 'win32';
const LINUX = process.platform === 'linux';
const root = mkdtempSync(join(tmpdir(), 'flowie-process-tree-'));
if (WINDOWS) {
   // Fixture journals inherit a private DACL even on runners with shared temp folders.
   // VI: Journal giả kế thừa DACL riêng kể cả trên runner có thư mục tạm dùng chung.
   const path = Buffer.from(root).toString('base64');
   execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', [
      "$ErrorActionPreference = 'Stop'",
      `$path = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${path}'))`,
      '$acl = Get-Acl -LiteralPath $path',
      '$acl.SetAccessRuleProtection($true, $false)',
      'foreach ($id in @([Security.Principal.WindowsIdentity]::GetCurrent().User.Value, "S-1-5-18", "S-1-5-32-544")) {',
      '$sid = [Security.Principal.SecurityIdentifier]::new($id)',
      "$acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($sid, 'FullControl', 3, 0, 'Allow'))",
      '}',
      'Set-Acl -LiteralPath $path -AclObject $acl',
   ].join('\n')], { timeout: 10_000, env: withoutModulePath });
}
const running = [];
after(() => {
   for (const child of running) child.kill('SIGKILL');
   rmSync(root, { recursive: true, force: true });
});

const alive = (pid) => {
   try {
      process.kill(pid, 0);
      return true;
   } catch {
      return false;
   }
};

// A process that runs until it is killed, in a group of its own outside Windows as the engines' are.
// VI: Một tiến trình chạy tới khi bị kill, ngoài Windows trong nhóm riêng như các engine.
function sleeper(script = 'setInterval(() => {}, 1000)') {
   const child = spawn(process.execPath, ['-e', script], {
      detached: !WINDOWS,
      env: { ...process.env, FLOWIE_HOME: root },
      stdio: ['ignore', 'pipe', 'ignore'],
      windowsHide: true,
   });
   running.push(child);
   return child;
}

const firstLine = (child) =>
   new Promise((done) => child.stdout.once('data', (chunk) => done(Number(String(chunk).trim()))));

// The pid of a process that has already ended. VI: Pid của một tiến trình đã kết thúc.
async function endedPid() {
   const child = spawn(process.execPath, ['-e', ''], { stdio: 'ignore' });
   await new Promise((done) => child.once('exit', done));
   return child.pid;
}

const boot = () => LINUX
   ? `${readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim()}/${readlinkSync('/proc/self/ns/pid')}`
   : Math.round(Date.now() / 1000 - uptime());
// A well-formed start time for stand-in identities. VI: Thời điểm khởi động đúng dạng cho danh tính giả.
const STAMP = WINDOWS ? '134000000000000000' : LINUX ? '12345' : 'Fri Dec 18 03:04:05 2026';
const LATER = WINDOWS ? '134000000000000999' : LINUX ? '12346' : 'Sat Dec 19 03:04:05 2026';
const fake = (pid, more = {}) => ({
   pid, startedAt: STAMP, name: 'agent', ppid: 4000, ...(WINDOWS ? {} : { pgid: pid }), ...(LINUX ? { sid: pid } : {}), ...more,
});

let folders = 0;
// A children folder holding one journal of `home` written by `owner`. VI: Thư mục children chứa một journal của `home` do `owner` ghi.
function journalOf(owner, children, recordedHome, extra = {}) {
   const home = join(root, `case-${(folders += 1)}`);
   const folder = join(home, 'children');
   mkdirSync(folder, { recursive: true, mode: 0o700 });
   const file = join(folder, `${owner.pid}-ab12.json`);
   writeFileSync(file, JSON.stringify({
      home: recordedHome ?? realpathSync(home), boot: boot(), owner,
      children: children.map((one) => ({ ...one, ppid: owner.pid })), ...extra,
   }), { mode: 0o600 });
   return { folder, file, home };
}

// Stand-ins for the operating system: what each read reports and which pids run; `reported` collects the orphans
// the sweep reports. VI: Bản giả cho hệ điều hành: mỗi lần đọc báo gì và pid nào đang chạy; `reported` gom các tiến
// VI: trình mồ côi mà việc dọn báo ra.
function system({ reads, runs = () => true }) {
   const reported = [];
   let turn = 0;
   let owner;
   const me = fake(process.pid);
   return {
      reported,
      options: {
         read: async (pids) => {
            const now = reads[Math.min(turn, reads.length - 1)];
            turn += 1;
            if (pids[0] === process.pid) owner = pids[1];
            return new Map([[process.pid, me], ...pids.filter((pid) => now[pid]).map((pid) => [
               pid, pid !== owner ? { ...now[pid], ppid: owner } : now[pid],
            ])]);
         },
         running: runs,
         report: (orphans) => reported.push(...orphans.map(({ pid }) => pid)),
      },
   };
}

// Every signal other than the probe (0) this test makes, recorded instead of sent.
// VI: Mọi tín hiệu khác lần dò (0) mà test này tạo ra, được ghi lại thay vì gửi đi.
async function withoutSignals(run) {
   const sent = [];
   const kill = process.kill;
   process.kill = (pid, signal) => (signal === 0 ? kill.call(process, pid, 0) : (sent.push([pid, signal]), true));
   try {
      await run();
   } finally {
      process.kill = kill;
   }
   return sent;
}

test('stopTree ends an agent together with the process it started', async () => {
   const agent = sleeper(
      "const c = require('child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });" +
         "process.stdout.write(String(c.pid) + '\\n'); setInterval(() => {}, 1000);"
   );
   const started = await firstLine(agent);
   assert.ok(alive(started));
   stopTree(agent);
   await until('agent and its child gone', () => !alive(agent.pid) && !alive(started), 15_000);
});

test('a command that ignores SIGTERM goes too, after the agent itself exited on it', async () => {
   // The agent exits on SIGTERM; its command ignores SIGTERM, so only the SIGKILL that follows ends it.
   // VI: Agent thoát khi nhận SIGTERM; lệnh của nó bỏ qua SIGTERM, nên chỉ SIGKILL theo sau mới dừng được nó.
   const agent = sleeper(
      "const c = require('child_process').spawn(process.execPath, ['-e', \"process.on('SIGTERM', () => {}); setInterval(() => {}, 1000)\"], { stdio: 'ignore' });" +
         "process.stdout.write(String(c.pid) + '\\n'); setInterval(() => {}, 1000);"
   );
   const stubborn = await firstLine(agent);
   await new Promise((done) => setTimeout(done, 300));
   stopTree(agent);
   await until('agent gone', () => !alive(agent.pid), 10_000);
   await until('its stubborn command gone', () => !alive(stubborn), 15_000);
});

test('pids 0, 1, negative ones, this process and non-numbers are never signalled', async () => {
   const sent = [];
   const kill = process.kill;
   process.kill = (pid, signal) => {
      sent.push([pid, signal]);
      return true;
   };
   try {
      for (const pid of [0, 1, -1, -42, process.pid, 1.5, '7', NaN, 2 ** 32, 2 ** 53]) {
         assert.equal(safePid(pid), false, String(pid));
         assert.equal(killable(pid), false, String(pid));
         assert.equal(await endGroup(pid, 10), false);
         killTree(pid);
      }
   } finally {
      process.kill = kill;
   }
   assert.deepEqual(sent, []);
   assert.ok(safePid(4242));
});

test('identities are read for running pids only, the same each time', async () => {
   const gone = await endedPid();
   const first = await identities([process.pid, gone]);
   const second = await identities([process.pid]);
   const me = first.get(process.pid);
   assert.ok(me?.startedAt && me.name);
   assert.deepEqual(me, second.get(process.pid));
   assert.equal(first.has(gone), false);
   assert.equal((await identities([])).size, 0);
});

test('a journal naming a real process this daemon did not start is reported, never stopped', async () => {
   // The review's case: a separate Node starts a detached child and exits; a journal of this profile names both with
   // their real identities, unchanged. Everything in it matches, and still nothing may stop the child.
   // VI: Ca của review: một Node riêng mở tiến trình con detached rồi thoát; journal của profile này ghi cả hai với
   // VI: danh tính thật, không sửa gì. Mọi thứ trong đó đều khớp, và vẫn không được dừng tiến trình con.
   const parent = spawn(process.execPath, ['-e',
      "const c = require('child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { detached: true, stdio: 'ignore' });" +
      "c.unref(); process.stdout.write(String(c.pid) + '\\n'); process.stdin.on('end', () => process.exit()); process.stdin.resume();",
   ], { env: { ...process.env, FLOWIE_HOME: root }, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
   const child = await firstLine(parent);
   const now = await identities([parent.pid, child]);
   assert.ok(now.get(parent.pid) && now.get(child), 'both identities read');
   const { folder, home } = journalOf(now.get(parent.pid), [now.get(child)]);
   parent.stdin.end();
   await until('the parent gone', () => !alive(parent.pid), 10_000);
   const reported = [];
   const sent = await withoutSignals(() => sweepOrphans(folder, { home, report: (list) => reported.push(...list) }));
   assert.deepEqual(sent, []);
   assert.ok(alive(child), 'the child still runs');
   assert.deepEqual(reported.map(({ pid }) => pid), [child]);
   process.kill(child, 'SIGKILL');
});

test('a daemon about to exit ends what still waits for its grace at once', async () => {
   // The daemon no longer waits for its trees before exiting; endTreesNow sends SIGKILL to a group that got SIGTERM
   // and still holds a command ignoring it, long before the 3 s grace. Windows' taskkill /F needs no second step.
   // VI: Daemon không còn chờ cây của nó trước khi thoát; endTreesNow gửi SIGKILL cho nhóm đã nhận SIGTERM mà còn lệnh
   // VI: bỏ qua nó, sớm hơn nhiều so với 3 giây chờ. taskkill /F của Windows không cần bước thứ hai.
   const agent = sleeper(
      "const c = require('child_process').spawn(process.execPath, ['-e', \"process.on('SIGTERM', () => {}); setInterval(() => {}, 1000)\"], { stdio: 'ignore' });" +
         "process.stdout.write(String(c.pid) + '\\n'); setInterval(() => {}, 1000);"
   );
   const stubborn = await firstLine(agent);
   await new Promise((done) => setTimeout(done, 300));
   const started = Date.now();
   stopTree(agent);
   await new Promise((done) => setTimeout(done, 200));
   endTreesNow();
   // Windows stops through PowerShell and taskkill /F, whose time depends on load, not on a grace.
   // VI: Windows dừng qua PowerShell và taskkill /F, thời gian phụ thuộc tải máy, không phụ thuộc thời gian chờ.
   await until('its stubborn command gone', () => !alive(stubborn), WINDOWS ? 15_000 : 2_500);
   if (!WINDOWS) assert.ok(Date.now() - started < 2_800, 'before the grace ran out');
   // The stop's own watch notices the empty group within one 100 ms turn; let it end before the next test mocks kill.
   // VI: Việc theo dõi của lần dừng thấy nhóm trống trong một vòng 100 ms; để nó xong trước khi test sau giả lập kill.
   await until('the agent gone', () => !alive(agent.pid), 2_500);
   await new Promise((done) => setTimeout(done, 300));
});

test('a daemon that exits right after closing its agents leaves none of their children behind', async () => {
   // The review's case, with a real daemon process that exits and is watched from outside: it starts an agent that
   // starts a child of its own and exits on stdin EOF, stops it, and exits 200 ms later as leave() does. The agent's
   // stdin closes with the daemon, so a stop that is still on its way when the daemon goes finds no tree any more.
   // VI: Ca của review, với tiến trình daemon thật sự thoát và được quan sát từ bên ngoài: nó mở một agent, agent mở một
   // VI: tiến trình con của riêng nó và thoát khi stdin hết, daemon dừng agent rồi thoát sau 200 ms như leave(). stdin của
   // VI: agent đóng cùng daemon, nên việc dừng còn đang trên đường khi daemon đi sẽ không còn tìm thấy cây nào.
   const tree = require.resolve('../dist/ai/process-tree.js');
   const daemon = spawn(process.execPath, ['-e', `
      const t = require(${JSON.stringify(tree)});
      const agent = require('node:child_process').spawn(process.execPath, ['-e', \`
         const c = require('node:child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 20000)'],
            { detached: process.platform === 'win32', stdio: 'ignore' });
         c.unref();
         console.log(c.pid);
         process.stdin.resume();
         process.stdin.on('end', () => process.exit());
      \`], { detached: process.platform !== 'win32' });
      agent.stdout.once('data', (line) => {
         console.log(agent.pid, String(line).trim());
         t.ownChild(agent);
         t.stopTree(agent);
         setTimeout(() => t.endTreesNow().then(() => process.exit()), 200);
      });
   `], { stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true });
   const [agent, child] = await new Promise((done) =>
      daemon.stdout.once('data', (line) => done(String(line).trim().split(/\s+/).map(Number))));
   await new Promise((done) => daemon.once('exit', done));
   await until('the agent gone', () => !alive(agent), 5_000);
   await until("the agent's child gone", () => !alive(child), 5_000);
});

test("a dead daemon's agent is reported and kept; a live daemon's is left alone", async () => {
   const left = journalOf(fake(4101), [fake(5101)]);
   const live = journalOf(fake(4102), [fake(5102)]);
   const { reported, options } = system({
      reads: [{ 5101: fake(5101), 4102: fake(4102), 5102: fake(5102) }],
      runs: (pid) => pid !== 4101,
   });
   const own = await sweepOrphans(left.folder, { ...options, home: left.home });
   assert.equal(own.owner.pid, process.pid);
   assert.deepEqual(own.children, []);
   assert.ok(existsSync(left.file), 'the record stays while the agent runs');
   await sweepOrphans(live.folder, { ...options, home: live.home });
   assert.deepEqual(reported, [5101]);
   assert.ok(existsSync(live.file));
});

test('an agent whose pid now belongs to another process is dropped, not reported', async () => {
   const { folder, file, home } = journalOf(fake(4001), [fake(5001)]);
   const { reported, options } = system({
      reads: [{ 5001: fake(5001, { startedAt: LATER }) }],
      runs: (pid) => pid !== 4001,
   });
   await sweepOrphans(folder, { ...options, home });
   assert.deepEqual(reported, []);
   assert.equal(existsSync(file), false);
});

test("another profile's journal, a misnamed one and a broken one are left as they are", async () => {
   const other = journalOf(fake(4003), [fake(5003)], join(root, 'another-profile'));
   const misnamed = journalOf(fake(4004), [fake(5004)]);
   const renamed = join(misnamed.folder, '9999-ab12.json');
   writeFileSync(renamed, readFileSync(misnamed.file));
   rmSync(misnamed.file);
   const broken = join(misnamed.folder, '4005-ab12.json');
   writeFileSync(broken, '{broken');
   for (const { folder, home } of [other, misnamed]) {
      const { reported, options } = system({ reads: [{ 5003: fake(5003), 5004: fake(5004) }], runs: (pid) => pid > 5000 });
      await sweepOrphans(folder, { ...options, home });
      assert.deepEqual(reported, []);
   }
   assert.ok(existsSync(other.file) && existsSync(renamed) && existsSync(broken));
});

test('a daemon that runs but cannot be read is not taken for dead', async () => {
   // The read returns this process and the agent, but not the daemon (a partial answer, a refused StartTime).
   // VI: Lần đọc trả về tiến trình này và agent, nhưng không có daemon (câu trả lời thiếu, StartTime bị từ chối).
   const { folder, file, home } = journalOf(fake(4006), [fake(5006)]);
   const { reported, options } = system({ reads: [{ 5006: fake(5006) }] });
   await sweepOrphans(folder, { ...options, home });
   assert.deepEqual(reported, []);
   assert.ok(existsSync(file));
   // A daemon recorded with an empty start time is no journal at all. VI: Daemon ghi thời điểm rỗng thì không phải journal.
   const empty = journalOf(fake(4007, { startedAt: '' }), [fake(5007)]);
   const second = system({ reads: [{ 5007: fake(5007) }], runs: (pid) => pid !== 4007 });
   await sweepOrphans(empty.folder, { ...second.options, home: empty.home });
   assert.deepEqual(second.reported, []);
   assert.ok(existsSync(empty.file));
});

test('the sweep keeps agents that run or cannot be read and skips journals from a different boot', async () => {
   const { folder, file, home } = journalOf(fake(4008), [fake(5008), fake(5009), fake(5010)]);
   const { reported, options } = system({
      reads: [{ 5008: fake(5008), 5010: fake(5010) }],
      runs: (pid) => pid !== 4008,
   });
   await sweepOrphans(folder, { ...options, home });
   assert.deepEqual(reported.sort(), [5008, 5010]);
   const kept = JSON.parse(readFileSync(file, 'utf8')).children.map(({ pid }) => pid).sort();
   assert.deepEqual(kept, [5008, 5009, 5010]);
   const old = journalOf(fake(4011), [fake(5011)], undefined, {
      boot: LINUX ? '11111111-2222-3333-4444-555555555555/pid:[123]' : boot() - 86_400,
   });
   const later = system({ reads: [{ 5011: fake(5011) }], runs: (pid) => pid !== 4011 });
   await sweepOrphans(old.folder, { ...later.options, home: old.home });
   assert.deepEqual(later.reported, []);
   assert.ok(existsSync(old.file));
});

test('the sweep drops gone agents and keeps ambiguous ones without reporting them', async () => {
   const { folder, file, home } = journalOf(fake(4020), [fake(5020), fake(5021), fake(5022)]);
   const { options, reported } = system({
      reads: [{ 5020: fake(5020), 5021: fake(5021, { name: 'different' }) }],
      runs: (pid) => pid !== 4020 && pid !== 5022,
   });
   await sweepOrphans(folder, { ...options, home });
   assert.deepEqual(reported, [5020]);
   assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')).children.map(({ pid }) => pid), [5020, 5021]);
});

test('POSIX escalation skips a group with only replacement processes', { skip: WINDOWS }, async () => {
   const leader = fake(5201, { ppid: process.pid });
   const replacement = fake(5201, { startedAt: LATER, ppid: process.pid });
   const sent = [];
   const original = process.kill;
   process.kill = (pid, signal) => {
      sent.push([pid, signal]);
      return true;
   };
   let reads = 0;
   try {
      assert.equal(await endGroup(leader.pid, 0, () => new Map([[leader.pid, reads++ ? replacement : leader]])), false);
   } finally {
      process.kill = original;
   }
   assert.deepEqual(sent, [[-leader.pid, 'SIGTERM'], [-leader.pid, 0]]);
});

test('a hard-linked or publicly readable journal is kept without acting on it', async () => {
   const { folder, file, home } = journalOf(fake(4021), [fake(5023)]);
   const link = join(home, 'journal-link');
   linkSync(file, link);
   const { reported, options } = system({ reads: [{ 5023: fake(5023) }], runs: (pid) => pid !== 4021 });
   await sweepOrphans(folder, { ...options, home });
   assert.deepEqual(reported, []);
   assert.ok(existsSync(file));
   rmSync(link);
   if (!WINDOWS) {
      chmodSync(file, 0o644);
      await sweepOrphans(folder, { ...options, home });
      assert.deepEqual(reported, []);
      assert.ok(existsSync(file));
   }
});

test('a valid-looking daemon PID cannot make test cleanup cross profiles', () => {
   const profile = resolve(root, 'profile one');
   const other = resolve(root, 'profile one-other');
   const args = (home) => ['electron', `--flowie-daemon=${home}`, `--user-data-dir=${join(home, 'daemon')}`];
   assert.ok(matchesProfile(args(profile), profile));
   assert.ok(matchesProfile(args(profile).join(' '), profile));
   assert.equal(matchesProfile(args(other), profile), false);
   assert.equal(matchesProfile(args(other).join(' '), profile), false);
   assert.equal(matchesProfile(['electron', `--flowie-daemon=${profile}`], profile), false);
});

test('test cleanup signals only the fixture whose command line names the recorded profile', async () => {
   const profile = mkdtempSync(join(root, 'daemon profile '));
   const other = mkdtempSync(join(root, 'daemon profile other '));
   const fixture = (home) => {
      const child = spawn(process.execPath, [
         '-e', 'setInterval(() => {}, 1000)', '--', `--flowie-daemon=${home}`, `--user-data-dir=${join(home, 'daemon')}`,
      ], { stdio: 'ignore' });
      running.push(child);
      return child;
   };
   const own = fixture(profile);
   const kept = fixture(other);
   const file = join(profile, 'daemon.json');
   writeFileSync(file, JSON.stringify({ pid: kept.pid }));
   stopDaemon(profile);
   assert.ok(alive(kept.pid));
   writeFileSync(file, JSON.stringify({ pid: own.pid }));
   stopDaemon(profile);
   await until('verified test daemon stopped', () => !alive(own.pid), 10_000);
   assert.ok(alive(kept.pid));
});

test('a daemon still there when a test file has ended its app is stopped, and fails the file', async () => {
   const folder = mkdtempSync(join(root, 'left-'));
   const other = mkdtempSync(join(root, 'left-'));
   // As one whose daemon.json is gone with its profile. VI: Như daemon mà daemon.json đã mất cùng profile.
   const [left, kept] = [folder, other].map((home) => {
      const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)', '--', `--flowie-daemon=${join(home, 'profile')}`], { stdio: 'ignore' });
      running.push(child);
      return child;
   });
   const server = { closeAllConnections() {}, close() {} };
   await assert.rejects(endApp({ profile: join(folder, 'profile'), server, folder }), new RegExp(`still running after its app was stopped \\(pid ${left.pid}\\)`));
   await until('the daemon stopped', () => !alive(left.pid), 10_000);
   assert.ok(alive(kept.pid));
   assert.equal(existsSync(folder), false);
});

test('the journal names an agent while it runs and forgets it when it exits', async () => {
   const home = join(root, 'journal');
   const journal = await journalChildren(home);
   assert.ok(journal, 'the journal started');
   assert.match(journal.file, /children[\\/]\d+-[0-9a-f]{16}\.json$/);
   assert.equal(journal.journal.home, realpathSync(home));
   const read = () => JSON.parse(readFileSync(journal.file, 'utf8'));
   assert.deepEqual(read().children, []);
   const agent = sleeper();
   // A busy computer gives no answer three times in a row. VI: Máy đang bận thì ba lần liền không có câu trả lời.
   let asked = 0;
   ownChild(agent, (pids) => (asked++ < 3 ? Promise.resolve(new Map()) : identities(pids)));
   await until('agent in the journal', () => read().children.some(({ pid }) => pid === agent.pid), 60_000);
   agent.kill('SIGKILL');
   await until('agent out of the journal', () => read().children.length === 0, 15_000);
   assert.deepEqual(readdirSync(join(home, 'children')), [journal.file.split(/[\\/]/).pop()]);
});

test('an agent is written down while another program has the journal open', async () => {
   const { file } = await journalChildren(join(root, 'journal-open'));
   // On Windows a file that is open cannot be replaced. VI: Trên Windows, file đang mở thì không thay được.
   const held = openSync(file, 'r');
   const agent = sleeper();
   try {
      ownChild(agent);
      await until('agent in the journal', () => JSON.parse(readFileSync(file, 'utf8')).children.some(({ pid }) => pid === agent.pid), 60_000);
   } finally {
      closeSync(held);
      agent.kill('SIGKILL');
   }
});

test('an agent that ends before it could be read is not asked about again', async () => {
   await journalChildren(join(root, 'journal-ended'));
   const agent = sleeper();
   let asked = 0;
   ownChild(agent, () => ((asked += 1), Promise.resolve(new Map())));
   await until('the first read', () => asked === 1);
   agent.kill('SIGKILL');
   await until('the agent gone', () => agent.exitCode !== null || agent.signalCode !== null);
   await new Promise((done) => setTimeout(done, 1_500));
   assert.equal(asked, 1);
});

test('a daemon that gets no answer while starting asks again, and then has its journal', async () => {
   let asked = 0;
   const journal = await journalChildren(join(root, 'journal-busy'), {
      read: (pids) => (asked++ ? identities(pids) : Promise.resolve(new Map())),
   });
   assert.ok(journal && existsSync(journal.file));
   assert.equal(asked, 2);
});

test('PowerShell that fails is asked again; a folder that is not private is refused at once', { skip: !WINDOWS }, async () => {
   const home = join(root, 'journal-refused');
   // The environment PowerShell is started with: without a path it is not found, as good as one that fails.
   // VI: Môi trường dùng để mở PowerShell: thiếu đường dẫn thì không tìm thấy nó, cũng như khi nó lỗi.
   const env = require('../dist/ai/process-tree.js').withoutModulePath;
   const key = Object.keys(env).find((one) => /^path$/i.test(one));
   const path = env[key];
   env[key] = '';
   const busy = journalChildren(home);
   await new Promise((done) => setTimeout(done, 500));
   env[key] = path;
   assert.ok(await busy, 'the journal started once PowerShell answered');
   let asked = 0;
   assert.equal(await journalChildren(home, { privatePaths: async () => ((asked += 1), new Set([0])) }), undefined);
   assert.equal(asked, 1);
});

test('the test cleanup finds every descendant, not only children', () => {
   const table = [
      [10, 1],
      [11, 10],
      [12, 11],
      [13, 10],
      [20, 1],
      [21, 20],
   ];
   assert.deepEqual(descendants(10, table).sort(), [11, 12, 13]);
   assert.deepEqual(descendants(99, table), []);
});
