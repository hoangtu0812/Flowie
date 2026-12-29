// The agent processes the daemon starts, and everything they start in turn: how a whole tree is stopped by the
// daemon that holds it, and how a daemon that ended without stopping its agents (a crash, a kill) has them reported
// by the next daemon. Every engine process outside Windows runs as the leader of its own process group (`detached`),
// so its group is its tree. Each daemon writes the agents it runs to <home>/children/<daemon pid>-<nonce>.json, a
// private folder, with the profile folder, the boot time, its own identity and each agent's identity: pid, start
// time and program as the operating system reports them, and the process group outside Windows. The rule
// throughout: only a process this daemon holds is stopped; a journal is only read to report, since any process of
// the same account can write one. A Windows Job Object, which would end the tree with the daemon itself, needs
// native code and is not here.
// VI: Các tiến trình agent daemon mở, và mọi thứ chúng mở tiếp: cách daemon đang giữ một cây dừng cả cây, và cách daemon
// VI: kết thúc mà không dừng agent của nó (sập, bị kill) được daemon kế tiếp báo lại. Ngoài Windows mỗi tiến trình engine
// VI: chạy làm trưởng nhóm tiến trình riêng (`detached`), nên nhóm của nó là cây của nó. Mỗi daemon ghi các agent nó chạy
// VI: vào <home>/children/<pid daemon>-<nonce>.json, một thư mục riêng tư, kèm thư mục profile, thời điểm khởi động
// VI: máy, danh tính của chính nó và của từng agent: pid, thời điểm khởi động và chương trình theo hệ điều hành báo, và
// VI: nhóm tiến trình ngoài Windows. Quy tắc xuyên suốt: chỉ dừng tiến trình daemon này đang giữ; journal chỉ được đọc
// VI: để báo, vì mọi tiến trình cùng tài khoản đều ghi được nó. Windows Job Object, thứ sẽ dừng cả cây cùng daemon, cần
// VI: mã native và không nằm ở đây.
import { ChildProcess, execFile, execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { chmodSync, closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { uptime } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const WINDOWS = process.platform === 'win32';
const LINUX = process.platform === 'linux';
const MAX_PID = 0x7fffffff;
const STAMP = WINDOWS ? /^[1-9]\d{16,17}$/ : LINUX ? /^[1-9]\d*$/ :
   /^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (?:[1-9]|[12]\d|3[01]) (?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d \d{4}$/;
// Grace a process group gets after SIGTERM before SIGKILL. VI: Thời gian nhóm tiến trình được chờ sau SIGTERM trước SIGKILL.
const GRACE = 3_000;

export type Identity = { pid: number; startedAt: string; name: string; ppid: number; pgid?: number; sid?: number };
type Journal = { home: string; boot: number | string; owner: Identity; children: Identity[] };

// A pid that may be signalled: a whole number above 1 that the system could give, and not this process. 0, 1 and
// negative numbers name groups or every process the user may signal (kill(-1)), so they are never let through.
// VI: Pid được phép gửi tín hiệu: số nguyên lớn hơn 1 trong miền hệ thống cấp, và không phải tiến trình này. 0, 1 và số
// VI: âm chỉ nhóm hoặc mọi tiến trình người dùng được gửi tín hiệu (kill(-1)), nên không bao giờ được cho qua.
export const safePid = (pid: unknown): pid is number =>
   validPid(pid) && pid > 1 && pid !== process.pid;

function validPid(pid: unknown): pid is number {
   return typeof pid === 'number' && Number.isInteger(pid) && pid > 0 && pid <= MAX_PID;
}

// Whether a pid runs: a refusal (EPERM) still means it runs. VI: Pid có đang chạy không: bị từ chối (EPERM) vẫn là đang chạy.
export function exists(pid: number) {
   if (!validPid(pid)) return false;
   try {
      process.kill(pid, 0);
      return true;
   } catch (cause) {
      return (cause as NodeJS.ErrnoException).code !== 'ESRCH';
   }
}

// Whether a process group still has a member, after sending it `signal` (0 only asks).
// VI: Nhóm tiến trình còn thành viên không, sau khi gửi `signal` (0 chỉ hỏi).
function signalGroup(pgid: number, signal: NodeJS.Signals | 0) {
   if (!safePid(pgid)) return false;
   try {
      process.kill(-pgid, signal);
      return true;
   } catch (cause) {
      return (cause as NodeJS.ErrnoException).code !== 'ESRCH';
   }
}

function waitForGroup(pgid: number, timeout: number): Promise<boolean> {
   const started = Date.now();
   return new Promise((done) => {
      const timer = setInterval(() => {
         const gone = !signalGroup(pgid, 0);
         if (gone || Date.now() - started >= timeout) {
            clearInterval(timer);
            done(gone);
         }
      }, 100);
   });
}

// Escalation requires a surviving member of the original group. A numeric PGID can be reused after the group empties.
// VI: Việc nâng lên SIGKILL cần một thành viên còn sống của nhóm ban đầu. Số PGID có thể tái sử dụng sau khi nhóm rỗng.
export async function endGroup(pgid: number, grace = GRACE, snapshot = groupMembers): Promise<boolean> {
   if (WINDOWS || !safePid(pgid)) return false;
   const original = snapshot(pgid);
   if (original.get(pgid)?.ppid !== process.pid) return !signalGroup(pgid, 0);
   ending.set(pgid, original);
   try {
      if (!signalGroup(pgid, 'SIGTERM') || await waitForGroup(pgid, grace)) return true;
      return killSurvivors(pgid, original, snapshot) && waitForGroup(pgid, 2_000);
   } finally {
      ending.delete(pgid);
   }
}

// SIGKILL for a group still holding a member of the original snapshot; false when only other processes are left.
// VI: SIGKILL cho nhóm còn thành viên của ảnh chụp ban đầu; false khi chỉ còn tiến trình khác.
function killSurvivors(pgid: number, original: Map<number, Identity>, snapshot = groupMembers) {
   if (!Array.from(snapshot(pgid).values()).some((one) => same(one, original.get(one.pid)))) return false;
   signalGroup(pgid, 'SIGKILL');
   return true;
}

// Groups this process sent SIGTERM and is still waiting on, with their original members.
// VI: Các nhóm tiến trình này đã gửi SIGTERM và còn đang chờ, kèm thành viên ban đầu.
const ending = new Map<number, Map<number, Identity>>();

// The taskkills this process started on Windows that have not finished yet.
// VI: Các lần taskkill tiến trình này đã mở trên Windows mà chưa xong.
const stoppingOnWindows = new Set<Promise<boolean>>();

// Called by a daemon right before it exits: what is still waiting for its grace gets SIGKILL now, since no timer
// survives the exit, and the returned promise settles once the taskkills started on Windows have finished, or after
// `limit`. Those must finish first: once the daemon exits, a child's stdin closes and the child may exit before
// taskkill has walked its tree, and then the processes it started can no longer be found. The wait is short
// (taskkill starts at once in stopTree) and bounded, so an app opened meanwhile does not wait on a dying daemon.
// The daemon calls it once, from leave(); starting a process while Electron is already exiting hangs the daemon.
// VI: Daemon gọi ngay trước khi thoát: những gì còn đang chờ hết thời gian nhận SIGKILL ngay, vì không bộ hẹn giờ nào sống
// VI: qua lúc thoát, và promise trả về xong khi các lần taskkill đã mở trên Windows hoàn tất, hoặc sau `limit`. Chúng phải
// VI: xong trước: khi daemon thoát, stdin của tiến trình con đóng và nó có thể thoát trước khi taskkill duyệt xong cây,
// VI: rồi không còn tìm được các tiến trình nó đã mở. Việc chờ ngắn (taskkill được mở ngay trong stopTree) và có giới
// VI: hạn, nên app mở trong lúc đó không phải chờ daemon sắp đi. Daemon gọi nó một lần, từ leave(); mở tiến trình khi
// VI: Electron đã đang thoát làm daemon treo.
export function endTreesNow(limit = 1_500) {
   for (const [pgid, original] of ending) killSurvivors(pgid, original);
   return Promise.race([Promise.allSettled(stoppingOnWindows), delay(limit)]);
}

const closingTrees = new WeakMap<ChildProcess, Promise<boolean>>();
const trackStop = (child: ChildProcess, stopped: Promise<boolean>) => closingTrees.set(child, stopped);

// Stops a child of this process and every process it started, while it still runs (once it has exited its tree can
// no longer be found). Windows: `taskkill /T /F` on its id at once, and a plain kill when taskkill cannot start or
// fails. The id is safe to name: Node holds the child's process handle until it reports the exit, and Windows does
// not give a pid to another process while a handle to it is open. Elsewhere: its process group, which `detached`
// made, through endGroup; a plain kill when there is no such group.
// VI: Dừng một tiến trình con của tiến trình này và mọi tiến trình nó đã mở, khi nó còn chạy (đã thoát thì không còn
// VI: tìm được cây của nó). Windows: `taskkill /T /F` theo id của nó ngay, và kill thường khi taskkill không chạy được
// VI: hoặc báo lỗi. Dùng id đó là an toàn: Node giữ handle tiến trình con tới khi báo thoát, và Windows không cấp pid cho
// VI: tiến trình khác khi còn handle mở tới nó. Nơi khác: nhóm tiến trình mà `detached` đã tạo, qua endGroup; kill
// VI: thường khi không có nhóm đó.
export function stopTree(child: ChildProcess) {
   if (child.exitCode !== null || child.signalCode !== null || !safePid(child.pid)) return;
   if (closingTrees.has(child)) return;
   if (WINDOWS) {
      const stopped = new Promise<boolean>((done) => {
         execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, timeout: 10_000 }, (error) => {
            if (error && child.exitCode === null && child.signalCode === null) child.kill();
            stoppingOnWindows.delete(stopped);
            done(!error);
         });
      });
      stoppingOnWindows.add(stopped);
      trackStop(child, stopped);
      return;
   }
   if (!signalGroup(child.pid, 0)) child.kill();
   else trackStop(child, endGroup(child.pid));
}

// PSModulePath is left out: one inherited from PowerShell 7 (a pwsh terminal, a CI runner) makes Windows PowerShell 5.1
// load the wrong module and fail to find Get-Acl; without it, powershell.exe uses its own default.
// VI: Bỏ PSModulePath: biến kế thừa từ PowerShell 7 (terminal pwsh, runner CI) khiến Windows PowerShell 5.1 nạp sai module
// VI: và không tìm thấy Get-Acl; không có nó, powershell.exe dùng giá trị mặc định của chính nó.
export const withoutModulePath = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^psmodulepath$/i.test(key)));
const shellOptions = { windowsHide: true, timeout: 10_000, env: withoutModulePath };
// `ps` alone gets the C locale and UTC, so its start times read the same in every daemon.
// VI: Chỉ `ps` nhận locale C và UTC, để thời điểm khởi động nó in ra giống nhau ở mọi daemon.
const psOptions = { ...shellOptions, env: { ...process.env, LC_ALL: 'C', TZ: 'UTC' } };
const psColumns = 'pid=,ppid=,pgid=,lstart=,comm=';

// /proc fields after the closing parenthesis start with state (field 3), so starttime (field 22) is index 19. The
// program is the executable's path, not the name in stat: a program may rename itself (Node calls its main thread
// "MainThread" once it runs), and a process whose executable cannot be read has no identity.
// VI: Các trường /proc sau dấu ngoặc đóng bắt đầu bằng trạng thái (trường 3), nên starttime (trường 22) có chỉ số 19.
// VI: Chương trình là đường dẫn file thực thi, không phải tên trong stat: chương trình có thể tự đổi tên (Node gọi luồng
// VI: chính là "MainThread" khi đã chạy), và tiến trình không đọc được file thực thi thì không có danh tính.
function linuxIdentity(pid: number): Identity | undefined {
   try {
      const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
      const end = stat.lastIndexOf(')');
      if (!stat.startsWith(`${pid} (`) || end < 0) return undefined;
      const fields = stat.slice(end + 2).trim().split(/\s+/);
      return {
         pid, ppid: Number(fields[1]), pgid: Number(fields[2]), sid: Number(fields[3]),
         startedAt: fields[19], name: readlinkSync(`/proc/${pid}/exe`),
      };
   } catch {
      return undefined;
   }
}

function psIdentity(line: string): Identity | undefined {
   const match = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\w{3} \w{3} +\d+ [\d:]{8} \d{4})\s+(.+?)\s*$/.exec(line);
   if (!match) return undefined;
   return {
      pid: Number(match[1]), ppid: Number(match[2]), pgid: Number(match[3]),
      startedAt: match[4].replace(/ +/g, ' '), name: match[5],
   };
}

function groupMembers(pgid: number): Map<number, Identity> {
   const found = new Map<number, Identity>();
   try {
      const rows = LINUX
         ? readdirSync('/proc').map(Number).filter(validPid).map(linuxIdentity)
         : execFileSync('/bin/ps', ['-A', '-o', psColumns], { ...psOptions, encoding: 'utf8' }).split(/\r?\n/).map(psIdentity);
      for (const one of rows) {
         if (one && fine(one, false) && one.pgid === pgid && (!LINUX || one.sid === pgid)) found.set(one.pid, one);
      }
   } catch {
      return new Map();
   }
   return found;
}

// A missing identity can mean an exited process or an incomplete query. The sweep probes liveness separately.
// VI: Thiếu danh tính có thể do tiến trình đã thoát hoặc truy vấn chưa đủ. Quá trình dọn kiểm tra trạng thái sống riêng.
export function identities(pids: number[]): Promise<Map<number, Identity>> {
   const wanted = new Set(pids.filter(validPid));
   if (!wanted.size) return Promise.resolve(new Map());
   if (LINUX) {
      const found = new Map<number, Identity>();
      for (const pid of wanted) {
         const one = linuxIdentity(pid);
         if (one && fine(one, false)) found.set(pid, one);
      }
      return Promise.resolve(found);
   }
   const [file, args] = WINDOWS
      ? [
           'powershell.exe',
           [
              '-NoProfile',
              '-NonInteractive',
              '-Command',
              `$ErrorActionPreference = 'Stop'; Get-CimInstance Win32_Process -Filter '${[...wanted].map((pid) => `ProcessId = ${pid}`).join(' OR ')}' | ForEach-Object { try { $p = Get-Process -Id $_.ProcessId; $started = $p.StartTime.ToFileTimeUtc(); if ([Math]::Abs($started - $_.CreationDate.ToFileTimeUtc()) -lt 10) { "$($p.Id)|$started|$($_.ParentProcessId)|$($p.ProcessName)" } } catch {} }`,
           ],
        ]
      : ['/bin/ps', ['-ww', '-o', psColumns, '-p', [...wanted].join(',')]];
   return new Promise((done) => {
      execFile(file, args, WINDOWS ? shellOptions : psOptions, (error, stdout, stderr) => {
         const found = new Map<number, Identity>();
         // ps can exit 1 for an absent PID. A timeout, query error or diagnostic cannot establish identity.
         // VI: ps có thể thoát mã 1 vì thiếu PID. Timeout, lỗi truy vấn hay thông báo lỗi không xác minh được danh tính.
         if (error && (WINDOWS || error.code !== 1 || stderr.trim())) return done(found);
         for (const line of String(stdout ?? '').split(/\r?\n/)) {
            const match = WINDOWS ? /^(\d+)\|(\d+)\|(\d+)\|(.+)$/.exec(line.trim()) : null;
            const one = WINDOWS
               ? match && { pid: Number(match[1]), startedAt: match[2], ppid: Number(match[3]), name: match[4] }
               : psIdentity(line);
            if (one && wanted.has(one.pid) && fine(one, false)) found.set(one.pid, one);
         }
         done(found);
      });
   });
}

// The system gave no answer: on a busy computer PowerShell can run out of time. Asked again later, unlike an answer that refuses.
// VI: Hệ thống không trả lời: trên máy đang bận PowerShell có thể hết giờ. Sẽ hỏi lại sau, khác với một câu trả lời từ chối.
class NoAnswer extends Error {}

// Before asking again: 1 s, then twice as long each time, up to 5 minutes. The wait never keeps the daemon from ending.
// VI: Trước khi hỏi lại: 1 giây, rồi mỗi lần gấp đôi, tối đa 5 phút. Lần chờ này không bao giờ giữ daemon lại khi thoát.
const pause = (turn: number) => delay(Math.min(1_000 * 2 ** turn, 300_000), undefined, { ref: false });

const same = (a: Identity, b: Identity | undefined) =>
   !!b && a.pid === b.pid && a.startedAt === b.startedAt && a.name === b.name && a.pgid === b.pgid &&
   a.sid === b.sid && (!WINDOWS || a.ppid === b.ppid);

// A changed start time proves PID reuse. Other mismatches at the same start time may come from exec or a group change.
// VI: Thời điểm bắt đầu khác xác nhận PID đã tái sử dụng. Khác biệt khác cùng thời điểm có thể do exec hoặc đổi nhóm.
function stateOf(recorded: Identity, now: Map<number, Identity>, running: (pid: number) => boolean) {
   if (!running(recorded.pid)) return 'gone';
   const found = now.get(recorded.pid);
   if (!found) return 'unknown';
   if (!fine(found, false) || found.pid !== recorded.pid) return 'unknown';
   if (recorded.startedAt !== found.startedAt) return 'gone';
   return same(recorded, found) ? 'ours' : 'unknown';
}

// A recorded identity in its expected form. An agent is signalled, so its pid must be safe, and outside Windows it
// must lead its own group (`detached`). A daemon is only compared, never signalled.
// VI: Danh tính đã ghi đúng dạng. Agent sẽ nhận tín hiệu, nên pid phải an toàn, và ngoài Windows phải là trưởng nhóm
// VI: riêng (`detached`). Daemon chỉ được so sánh, không bao giờ nhận tín hiệu.
const fine = (one: Identity, agent = true) =>
   (agent ? safePid(one?.pid) : validPid(one?.pid) && one.pid > 1) &&
   (one.ppid === 0 || validPid(one.ppid)) &&
   typeof one.startedAt === 'string' &&
   STAMP.test(one.startedAt) &&
   typeof one.name === 'string' &&
   one.name.length > 0 &&
   one.name.length <= 260 &&
   (WINDOWS ? one.pgid === undefined : agent ? one.pgid === one.pid : validPid(one.pgid)) &&
   (LINUX ? agent ? one.sid === one.pid : validPid(one.sid) : one.sid === undefined);

const bootTime = () => LINUX
   ? `${readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim()}/${readlinkSync('/proc/self/ns/pid')}`
   : Math.round(Date.now() / 1000 - uptime());
const sameHome = (a: string, b: string) => (WINDOWS ? a.toLowerCase() === b.toLowerCase() : a === b);

// The folder made private, or an error when it cannot be: a link, not a folder, or another account's.
// VI: Thư mục được đặt riêng tư, hoặc báo lỗi khi không thể: là link, không phải thư mục, hay của tài khoản khác.
function privateFolder(folder: string) {
   mkdirSync(folder, { recursive: true, mode: 0o700 });
   const info = lstatSync(folder);
   if (!info.isDirectory()) throw new Error('The children folder is not a folder.');
   if (process.getuid && (info.uid !== process.getuid() || (info.mode & 0o022) !== 0)) {
      throw new Error('The children folder is not private.');
   }
   if (!WINDOWS && (info.mode & 0o077) !== 0) chmodSync(folder, 0o700);
}

// Give a new Windows journal directory an explicit private ACL, even when the profile inherits shared permissions.
// Check existing journals and their directory for effective write access by any other identity.
// VI: Đặt ACL riêng cho thư mục journal Windows mới, kể cả khi profile kế thừa quyền chia sẻ.
// VI: Kiểm tra quyền ghi hiệu lực của các danh tính khác trên journal có sẵn và thư mục chứa chúng.
function windowsPrivatePaths(paths: string[], createFolder = false): Promise<Set<number>> {
   const encoded = Buffer.from(JSON.stringify(paths), 'utf8').toString('base64');
   const script = [
      "$ErrorActionPreference = 'Stop'",
      "$identity = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value",
      "$trusted = @($identity, 'S-1-5-18', 'S-1-5-32-544')",
      `[string[]]$paths = ConvertFrom-Json -InputObject ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${encoded}')))`,
      createFolder ? [
         'if (-not (Test-Path -LiteralPath $paths[1])) {',
         '$security = [Security.AccessControl.DirectorySecurity]::new()',
         '$security.SetAccessRuleProtection($true, $false)',
         'foreach ($id in $trusted) {',
         '$sid = [Security.Principal.SecurityIdentifier]::new($id)',
         "$access = [Security.AccessControl.FileSystemAccessRule]::new($sid, 'FullControl', 3, 0, 'Allow')",
         '$security.AddAccessRule($access)',
         '}',
         '$null = [IO.Directory]::CreateDirectory($paths[1], $security)',
         '}',
      ].join('\n') : '',
      'for ($i = 0; $i -lt $paths.Count; $i++) { try {',
      '$acl = Get-Acl -LiteralPath $paths[$i]',
      'if ($trusted -notcontains $acl.GetOwner([Security.Principal.SecurityIdentifier]).Value) { continue }',
      'if ($i -eq 0) { $i; continue }',
      '$descriptor = [Security.AccessControl.RawSecurityDescriptor]::new($acl.GetSecurityDescriptorBinaryForm(), 0)',
      'if ($null -eq $descriptor.DiscretionaryAcl) { continue }',
      '$unsafe = $acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier]) | Where-Object {',
      "  $_.AccessControlType -eq 'Allow' -and -not ($_.PropagationFlags -band 2) -and",
      '  ($_.FileSystemRights -band 0x500D0156) -and $trusted -notcontains $_.IdentityReference.Value',
      '}',
      'if (-not $unsafe) { $i }',
      '} catch {} }',
   ].join('\n');
   return new Promise((done, fail) => {
      execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], shellOptions, (error, stdout) => {
         if (error) fail(new NoAnswer(error.killed ? 'PowerShell ran out of time.' : `PowerShell failed (${error.code}).`));
         else done(new Set(stdout.trim().split(/\r?\n/).filter((line) => /^\d+$/.test(line)).map(Number)));
      });
   });
}

// Each write uses a new private file and renames it over the journal. If rename fails the previous record survives.
// VI: Mỗi lần ghi dùng file riêng mới rồi đổi tên đè lên journal. Nếu đổi tên lỗi, bản ghi trước được giữ lại.
function writeJournal(file: string, journal: Journal) {
   const temp = `${file}-${randomBytes(8).toString('hex')}.tmp`;
   writeFileSync(temp, JSON.stringify(journal), { flag: 'wx', mode: 0o600 });
   try {
      renameSync(temp, file);
   } finally {
      rmSync(temp, { force: true });
   }
}

// A journal file as written, or undefined when it is not a plain file of ours, cannot be read now, or is not a
// journal. Nothing here deletes it: what cannot be proven is left for a later try.
// VI: Một file journal như đã ghi, hoặc undefined khi không phải file thường của mình, chưa đọc được, hoặc không phải
// VI: journal. Ở đây không xoá gì: điều chưa chứng minh được thì để cho lần thử sau.
function readJournal(file: string, name: string): Journal | undefined {
   try {
      const before = lstatSync(file);
      if (!before.isFile() || before.nlink !== 1) return undefined;
      const fd = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
      let journal: Journal;
      try {
         const info = fstatSync(fd);
         if (!info.isFile() || info.nlink !== 1 || before.ino !== info.ino || before.dev !== info.dev) return undefined;
         if (process.getuid && (info.uid !== process.getuid() || (info.mode & 0o077) !== 0)) return undefined;
         journal = JSON.parse(readFileSync(fd, 'utf8')) as Journal;
      } finally {
         closeSync(fd);
      }
      return typeof journal?.home === 'string' &&
         (LINUX ? typeof journal.boot === 'string' && /^[0-9a-f-]{36}\/pid:\[\d+\]$/.test(journal.boot) : Number.isSafeInteger(journal.boot)) &&
         fine(journal.owner, false) &&
         name.startsWith(`${journal.owner.pid}-`) &&
         Array.isArray(journal.children) &&
         journal.children.every((one) => fine(one) && one.ppid === journal.owner.pid && one.pid !== journal.owner.pid) &&
         new Set(journal.children.map(({ pid }) => pid)).size === journal.children.length
         ? journal
         : undefined;
   } catch {
      return undefined;
   }
}

type Sweep = {
   home: string;
   read?: typeof identities;
   privatePaths?: typeof windowsPrivatePaths;
   running?: (pid: number) => boolean;
   report?: (orphans: Identity[]) => void;
};

// Reports the agents left running by daemons of this profile that no longer run, then returns this daemon's own
// journal. It never stops them: a journal is a file any process of the same account can write, so no field in it,
// however exactly it matches a live process, proves that a Flowie daemon started that process. Only a daemon that
// holds the child itself stops it (stopTree); a crash leaves its agents to a Windows Job Object (not here yet) or to
// the person, who is told through `report` (the daemon's log).
// - Another profile's journal, an unreadable one and one whose daemon cannot be read are left as they are.
// - A journal whose daemon still runs (same identity) is left alone: that daemon still owns its agents.
// - A different boot or PID namespace is skipped so another host sharing this profile can still read its journal.
// - Otherwise each agent that is gone is dropped, and each that still runs, or cannot be read, stays in the journal.
//   The journal is removed when no agent is left in it.
// VI: Báo các agent còn chạy do daemon của profile này đã không còn chạy để lại, rồi trả về journal của chính daemon
// VI: này. Không bao giờ dừng chúng: journal là file mà mọi tiến trình cùng tài khoản đều ghi được, nên không trường nào
// VI: trong đó, dù khớp chính xác tới đâu với một tiến trình đang chạy, chứng minh được daemon Flowie đã mở tiến trình
// VI: đó. Chỉ daemon đang giữ chính tiến trình con mới dừng nó (stopTree); sau một lần sập, agent của nó chờ Windows Job
// VI: Object (chưa có ở đây) hoặc người dùng, người được báo qua `report` (log của daemon).
// VI: - Journal của profile khác, journal không đọc được và journal có daemon không đọc được thì để nguyên.
// VI: - Journal có daemon còn chạy (cùng danh tính) được để nguyên: daemon đó vẫn sở hữu agent của nó.
// VI: - Bỏ qua lần khởi động hoặc không gian PID khác để máy khác dùng chung profile vẫn đọc được journal của nó.
// VI: - Còn lại, agent đã hết thì bỏ, agent còn chạy hoặc không đọc được thì ở lại trong journal. Journal bị xoá khi
// VI:   không còn agent nào.
export async function sweepOrphans(folder: string, options: Sweep) {
   const home = realpathSync(options.home);
   const {
      read = identities,
      privatePaths = windowsPrivatePaths,
      running = exists,
      report = (orphans) => console.warn(`Agent processes left by an earlier session daemon still run: ${orphans.map(({ pid, name }) => `${name} (${pid})`).join(', ')}`),
   } = options;
   const self = process.pid;
   const homeInfo = lstatSync(home);
   if (!homeInfo.isDirectory() || (process.getuid && (homeInfo.uid !== process.getuid() || (homeInfo.mode & 0o022) !== 0))) {
      throw new Error('The journal profile is not private.');
   }
   if (!sameHome(resolve(folder), join(resolve(options.home), 'children'))) {
      throw new Error('The journal folder does not belong to the profile.');
   }
   folder = join(home, 'children');
   if (WINDOWS) {
      const trusted = await privatePaths([home, folder], true);
      if (!trusted.has(0) || !trusted.has(1)) throw new Error('The journal profile is not private.');
   }
   privateFolder(folder);
   const boot = bootTime();
   let names = readdirSync(folder, { withFileTypes: true })
      .filter((entry) => entry.isFile() && /^\d+-[0-9a-f]+\.json$/.test(entry.name))
      .map((entry) => entry.name);
   if (WINDOWS && names.length) {
      const trusted = await privatePaths([home, folder, ...names.map((name) => join(folder, name))]);
      if (!trusted.has(0) || !trusted.has(1)) throw new Error('The journal profile is not private.');
      names = names.filter((_, index) => trusted.has(index + 2));
   }
   const journals = names
      .map((name) => ({ file: join(folder, name), journal: readJournal(join(folder, name), name) }))
      .filter((one): one is { file: string; journal: Journal } => !!one.journal && sameHome(one.journal.home, home));
   const pids = [self];
   for (const { journal } of journals) pids.push(journal.owner.pid, ...journal.children.map(({ pid }) => pid));
   const now = await read(pids);
   // This process unreadable means nothing else can be proven either. VI: Không đọc được chính mình thì cũng không chứng minh được gì khác.
   const me = now.get(self);
   if (!me || !fine(me, false) || me.pid !== self) throw new NoAnswer('Process identities cannot be read.');
   const orphans: Identity[] = [];
   for (const { file, journal } of journals) {
      if (typeof boot === 'string') {
         if (journal.boot !== boot) continue;
      } else if (typeof journal.boot === 'number' && Math.abs(journal.boot - boot) > 120) {
         continue;
      }
      if (journal.owner.pid === self && journal.owner.startedAt === me.startedAt) continue;
      if (stateOf(journal.owner, now, running) !== 'gone') continue;
      const left = journal.children.filter((child) => stateOf(child, now, running) !== 'gone');
      orphans.push(...left.filter((child) => stateOf(child, now, running) === 'ours'));
      try {
         if (!left.length) rmSync(file, { force: true });
         else if (left.length !== journal.children.length) writeJournal(file, { ...journal, children: left });
      } catch {
         // Keep the prior record if a transient filesystem error prevents updating it.
         // VI: Giữ bản ghi trước nếu lỗi hệ thống file tạm thời cản trở cập nhật.
      }
   }
   if (orphans.length) report(orphans);
   return {
      home,
      boot,
      owner: me,
      children: [],
   } satisfies Journal;
}

let ready: Promise<{ file: string; journal: Journal } | undefined> = Promise.resolve(undefined);

// Called once when the daemon starts: sweeps what earlier daemons of this profile left in <home>/children and starts
// this one's journal. Without it (the app, a test), owning a child records nothing. No answer from the system is asked
// for again, about ten minutes in all; a refusal, such as a folder others can write, is final. Either way the log says
// that this daemon runs unjournaled, and it starts all the same. An agent opened meanwhile is recorded once this is done.
// VI: Gọi một lần khi daemon khởi động: dọn những gì daemon trước của profile này để lại trong <home>/children và bắt
// VI: đầu journal của daemon này. Không gọi (app, test) thì việc sở hữu tiến trình con không ghi gì. Hệ thống không trả
// VI: lời thì hỏi lại, tổng cộng khoảng mười phút; bị từ chối, như thư mục mà người khác ghi được, thì dứt khoát thôi. Cả
// VI: hai trường hợp log đều nói daemon này chạy không có journal, và nó vẫn khởi động. Agent mở trong lúc đó được ghi khi
// VI: việc này xong.
export function journalChildren(home: string, options: Omit<Sweep, 'home'> = {}) {
   const start = async () => {
      for (let turn = 0; ; turn++) {
         try {
            mkdirSync(home, { recursive: true, mode: 0o700 });
            const journal = await sweepOrphans(join(home, 'children'), { ...options, home });
            const file = join(journal.home, 'children', `${process.pid}-${randomBytes(8).toString('hex')}.json`);
            writeJournal(file, journal);
            return { file, journal };
         } catch (cause) {
            if (!(cause instanceof NoAnswer) || turn === 9) {
               console.warn('[daemon] the agents it runs are not written down:', (cause as Error).message);
               return undefined;
            }
            await pause(turn);
         }
      }
   };
   ready = Promise.resolve().then(start);
   return ready;
}

// Record only a verified direct child, reading it for as long as it runs until the system answers. Keep the record if
// tree shutdown failed or the group outlived its leader.
// VI: Chỉ ghi tiến trình con trực tiếp đã xác minh, đọc nó chừng nào nó còn chạy cho tới khi hệ thống trả lời. Giữ bản ghi
// VI: nếu dừng cây thất bại hoặc nhóm còn sống sau trưởng nhóm.
export function ownChild(child: ChildProcess, read = identities) {
   const pid = child.pid;
   if (!safePid(pid)) return;
   let forget = () => {};
   child.once('exit', () => {
      const stopping = closingTrees.get(child);
      if (stopping) void stopping.then((gone) => { if (gone) forget(); }, () => {});
      else if (WINDOWS || !signalGroup(pid, 0)) forget();
   });
   const ended = () => child.exitCode !== null || child.signalCode !== null;
   void ready.then(async (own) => {
      if (!own || ended()) return;
      // macOS ps reports whole seconds. Record a still-owned child after its start second has passed.
      // VI: ps trên macOS báo theo giây. Ghi tiến trình con vẫn còn thuộc daemon sau khi giây khởi động đã qua.
      if (process.platform === 'darwin') await delay(1_100);
      let found: Identity | undefined;
      for (let turn = 0; !ended(); turn++) {
         found = (await read([pid])).get(pid);
         if (found) break;
         if (turn === 2) console.warn(`[daemon] agent ${pid} is not written down yet: it cannot be read. Trying again while it runs.`);
         await pause(turn);
      }
      if (!found || ended() || !fine(found) || found.ppid !== own.journal.owner.pid) return;
      const save = () => {
         try {
            writeJournal(own.file, own.journal);
         } catch {
            // The next daemon sweeps by what was written last. VI: Daemon kế tiếp dọn theo lần ghi cuối.
         }
      };
      own.journal.children.push(found);
      save();
      forget = () => {
         own.journal.children = own.journal.children.filter((one) => one.pid !== pid);
         save();
      };
   });
}

// Lets go of the pipes to the programs this process still runs, as the last thing before it ends. On Windows, closing what was written to a
// program waits until that program has read it, and Electron ends only after that: one slow to start, as an agent asked for its
// usage, kept Flowie there for as long as it ran, out of sight and in the way of opening it again.
// VI: Buông các pipe tới những chương trình mà tiến trình này còn chạy, là việc cuối cùng trước khi kết thúc. Trên Windows, đóng phần đã ghi cho
// VI: một chương trình phải chờ tới khi chương trình đó đọc xong, và Electron chỉ kết thúc sau đó: một chương trình mở chậm, như agent đang được
// VI: hỏi mức dùng, giữ Flowie nằm lại suốt thời gian nó chạy, không ai thấy và chặn lần mở sau.
export function letGoOfPrograms() {
   const active = (process as unknown as { _getActiveHandles?: () => unknown[] })._getActiveHandles?.() ?? [];
   for (const one of active) if (one instanceof ChildProcess) one.stdio?.forEach((pipe) => pipe?.destroy());
}
