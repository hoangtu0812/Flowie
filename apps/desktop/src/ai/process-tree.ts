// The agent processes the daemon starts, and everything they start in turn: how a whole tree is stopped, and how a
// daemon that ended without stopping its agents (a crash, a kill) has them stopped by the next daemon. Every engine
// process outside Windows runs as the leader of its own process group (`detached`), so its group is its tree.
// Each daemon writes the agents it runs to <home>/children/<daemon pid>.json, with its own start time and each
// agent's start time as the operating system reports them; a pid alone is not enough, since a pid that ended can
// be given to another process. A Windows Job Object, which would end the tree with the daemon itself, needs native
// code and is not here.
// VI: Các tiến trình agent daemon mở, và mọi thứ chúng mở tiếp: cách dừng cả cây, và cách daemon kết thúc mà không
// VI: dừng agent của nó (sập, bị kill) được daemon kế tiếp dừng giúp. Ngoài Windows mỗi tiến trình engine chạy làm
// VI: trưởng nhóm tiến trình riêng (`detached`), nên nhóm của nó là cây của nó. Mỗi daemon ghi các agent nó chạy vào
// VI: <home>/children/<pid daemon>.json, kèm thời điểm khởi động của chính nó và của từng agent theo hệ điều hành
// VI: báo; chỉ pid thì chưa đủ, vì pid đã kết thúc có thể được cấp cho tiến trình khác. Windows Job Object, thứ sẽ
// VI: dừng cả cây cùng daemon, cần mã native và không nằm ở đây.
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { writeWhole } from './whole-file';

type Owned = { pid: number; startedAt: string };
type Journal = { owner: Owned; children: Owned[] };

// Stops a process and every process it started, while it still runs (once it has exited its tree can no longer be
// found). Windows: `taskkill /T /F` on its id, and a plain kill when taskkill cannot start or fails. Elsewhere:
// SIGTERM to its process group, which `detached` made, and a plain kill when there is no such group.
// VI: Dừng một tiến trình và mọi tiến trình nó đã mở, khi nó còn chạy (đã thoát thì không còn tìm được cây của nó).
// VI: Windows: `taskkill /T /F` theo id của nó, và kill thường khi taskkill không chạy được hoặc báo lỗi. Nơi khác:
// VI: SIGTERM cho nhóm tiến trình mà `detached` đã tạo, và kill thường khi không có nhóm đó.
export function stopTree(child: ChildProcess) {
   if (child.exitCode !== null || child.signalCode !== null || !child.pid) return;
   if (process.platform === 'win32') {
      spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true })
         .on('error', () => child.kill())
         .on('exit', (code) => code !== 0 && child.kill());
      return;
   }
   try {
      process.kill(-child.pid);
   } catch {
      child.kill();
   }
}

// The start time the operating system reports for each of these pids that runs, as an opaque string compared only
// for equality: Windows' FILETIME (100 ns) through Get-Process, elsewhere `ps -o lstart` (one second) in the C
// locale. A pid that does not run, or whose start time cannot be read, is missing from the map.
// VI: Thời điểm khởi động hệ điều hành báo cho từng pid đang chạy trong danh sách, là chuỗi chỉ dùng để so bằng:
// VI: Windows là FILETIME (100 ns) qua Get-Process, nơi khác là `ps -o lstart` (một giây) theo locale C. Pid không
// VI: chạy, hoặc không đọc được thời điểm khởi động, thì không có trong map.
export function startTimes(pids: number[]): Promise<Map<number, string>> {
   const wanted = [...new Set(pids.filter((pid) => Number.isInteger(pid) && pid > 0))];
   if (!wanted.length) return Promise.resolve(new Map());
   const [file, args] =
      process.platform === 'win32'
         ? [
              'powershell.exe',
              [
                 '-NoProfile',
                 '-NonInteractive',
                 '-Command',
                 `Get-Process -Id ${wanted.join(',')} -ErrorAction SilentlyContinue | ForEach-Object { "$($_.Id) $($_.StartTime.ToFileTimeUtc())" }`,
              ],
           ]
         : ['ps', ['-o', 'pid=,lstart=', '-p', wanted.join(',')]];
   return new Promise((resolve) => {
      // `ps` exits 1 when one of the pids does not run; what it printed for the others still counts.
      // VI: `ps` thoát mã 1 khi có pid không chạy; những gì nó in cho các pid khác vẫn được tính.
      execFile(file, args, { windowsHide: true, env: { ...process.env, LC_ALL: 'C' } }, (_error, stdout) => {
         const times = new Map<number, string>();
         for (const line of String(stdout ?? '').split(/\r?\n/)) {
            const match = /^\s*(\d+)\s+(\S.*?)\s*$/.exec(line);
            if (match && wanted.includes(Number(match[1]))) times.set(Number(match[1]), match[2]);
         }
         resolve(times);
      });
   });
}

// Stops a process that is no child of this one, with everything it started: Windows `taskkill /T /F`, elsewhere
// SIGKILL to its process group and to itself. Already ended is not an error.
// VI: Dừng một tiến trình không phải con của tiến trình này, cùng mọi thứ nó đã mở: Windows `taskkill /T /F`, nơi
// VI: khác SIGKILL cho nhóm tiến trình của nó và cho chính nó. Đã kết thúc thì không phải lỗi.
function stopOrphan(pid: number) {
   if (process.platform === 'win32') {
      spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true }).on('error', () => {});
      return;
   }
   for (const target of [-pid, pid]) {
      try {
         process.kill(target, 'SIGKILL');
      } catch {
         // Already ended, or no such group. VI: Đã kết thúc, hoặc không có nhóm đó.
      }
   }
}

const read = (file: string): Journal | undefined => {
   try {
      const journal = JSON.parse(readFileSync(file, 'utf8')) as Journal;
      const fine = (one: Owned) => Number.isInteger(one?.pid) && one.pid > 0 && typeof one.startedAt === 'string';
      return fine(journal.owner) && Array.isArray(journal.children) && journal.children.every(fine)
         ? journal
         : undefined;
   } catch {
      return undefined;
   }
};

// Stops the agents left by daemons that no longer run, then returns this daemon's own journal. A journal whose
// daemon still runs (same pid and start time) is left alone: that daemon still owns its agents. Every other one is
// removed after each of its agents that still runs with the same start time is stopped; an agent whose pid now
// belongs to another process is not touched. An unreadable journal is removed.
// VI: Dừng các agent do daemon không còn chạy để lại, rồi trả về journal của chính daemon này. Journal mà daemon của
// VI: nó còn chạy (cùng pid và thời điểm khởi động) được để nguyên: daemon đó vẫn sở hữu agent của nó. Mọi journal
// VI: khác bị xoá sau khi từng agent của nó còn chạy với cùng thời điểm khởi động bị dừng; agent mà pid nay thuộc về
// VI: tiến trình khác thì không bị đụng tới. Journal không đọc được bị xoá.
export async function sweepOrphans(folder: string, self = process.pid) {
   mkdirSync(folder, { recursive: true });
   const journals = readdirSync(folder)
      .filter((name) => /^\d+\.json$/.test(name))
      .map((name) => ({ file: join(folder, name), journal: read(join(folder, name)) }));
   const pids = [self];
   for (const { journal } of journals) {
      if (journal) pids.push(journal.owner.pid, ...journal.children.map(({ pid }) => pid));
   }
   const times = await startTimes(pids);
   // Start times that cannot be read even for this process prove nothing about the others, so nothing is removed.
   // VI: Không đọc được thời điểm khởi động cả của chính tiến trình này thì không chứng minh được gì về tiến trình
   // VI: khác, nên không xoá gì.
   if (!times.has(self)) throw new Error('Process start times cannot be read.');
   for (const { file, journal } of journals) {
      if (journal && times.get(journal.owner.pid) === journal.owner.startedAt) continue;
      for (const child of journal?.children ?? []) {
         if (times.get(child.pid) === child.startedAt) stopOrphan(child.pid);
      }
      rmSync(file, { force: true });
   }
   return { owner: { pid: self, startedAt: times.get(self) as string }, children: [] } satisfies Journal;
}

let ready: Promise<{ file: string; journal: Journal } | undefined> = Promise.resolve(undefined);

// Called once when the daemon starts: sweeps what earlier daemons left in <home>/children and starts this one's
// journal. Without it (the app, a test), owning a child records nothing. A failure leaves this daemon unjournaled
// rather than stopping it from starting.
// VI: Gọi một lần khi daemon khởi động: dọn những gì daemon trước để lại trong <home>/children và bắt đầu journal của
// VI: daemon này. Không gọi (app, test) thì việc sở hữu tiến trình con không ghi gì. Lỗi thì daemon này chạy không có
// VI: journal thay vì không khởi động được.
export function journalChildren(home: string) {
   const folder = join(home, 'children');
   ready = sweepOrphans(folder)
      .then((journal) => {
         const file = join(folder, `${process.pid}.json`);
         writeWhole(file, JSON.stringify(journal));
         return { file, journal };
      })
      .catch(() => undefined);
   return ready;
}

// Writes an agent process the daemon started into its journal, and takes it out again when it exits.
// VI: Ghi tiến trình agent daemon đã mở vào journal, và bỏ ra khi nó thoát.
export function ownChild(child: ChildProcess) {
   const pid = child.pid;
   if (!pid) return;
   const ended = () => child.exitCode !== null || child.signalCode !== null;
   void ready.then(async (own) => {
      if (!own || ended()) return;
      const startedAt = (await startTimes([pid])).get(pid);
      if (!startedAt || ended()) return;
      own.journal.children.push({ pid, startedAt });
      const save = () => {
         try {
            writeWhole(own.file, JSON.stringify(own.journal));
         } catch {
            // The next daemon sweeps by what was written last. VI: Daemon kế tiếp dọn theo lần ghi cuối.
         }
      };
      save();
      child.once('exit', () => {
         own.journal.children = own.journal.children.filter((one) => one.pid !== pid);
         save();
      });
   });
}
