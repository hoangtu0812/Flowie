// What the phone shows about a computer and its worktrees that the daemon does not keep: the computer's
// model and system, and each worktree's branch and pull request. All of it is read lazily and in the
// background, so `mobile.home` never waits on `reg`, `git`, `gh` or `az`.
// VI: Những gì điện thoại hiện về máy và worktree mà daemon không lưu sẵn: model và hệ điều hành của máy, và
// VI: nhánh cùng pull request của từng worktree. Tất cả đọc khi cần và ở nền, để `mobile.home` không bao giờ phải
// VI: chờ `reg`, `git`, `gh` hay `az`.
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { git } from '../ai/git';
import { pullNumberOf } from '../ai/hosting';
import { isAsleep } from '../ai/wsl-program';
import type { OverviewWorktree } from './protocol';

const run = promisify(execFile);
const SYSTEMS: Record<string, string> = { win32: 'Windows', darwin: 'macOS', linux: 'Linux' };
// Firmware that never named the product says so with one of these. VI: Firmware không ghi tên sản phẩm thì ghi một trong các chữ này.
const UNNAMED = /^(to be filled|system product name|default string|not specified|none|o\.e\.m)/i;

async function model() {
   if (process.platform === 'win32') {
      const { stdout } = await run('reg', ['query', 'HKLM\\HARDWARE\\DESCRIPTION\\System\\BIOS', '/v', 'SystemProductName'], {
         timeout: 5000,
         windowsHide: true,
      });
      return /SystemProductName\s+REG_SZ\s+(.+)/.exec(stdout)?.[1] ?? '';
   }
   if (process.platform === 'darwin') return (await run('sysctl', ['-n', 'hw.model'], { timeout: 5000 })).stdout;
   return readFile('/sys/devices/virtual/dmi/id/product_name', 'utf8');
}

// "HP ZBook 8 G1i 14 inch Mobile Workstation PC · Windows", or only the system when the model is unknown.
// VI: "HP ZBook 8 G1i 14 inch Mobile Workstation PC · Windows", hoặc chỉ hệ điều hành khi không biết model.
export async function machineName() {
   const system = SYSTEMS[process.platform] ?? process.platform;
   const named = (await model().catch(() => '')).trim().slice(0, 80);
   return named && !UNNAMED.test(named) ? `${named} · ${system}` : system;
}

type Known = { branch: string; pr?: OverviewWorktree['pr']; at: number };
// How long a worktree's branch and pull request count as fresh. VI: Nhánh và pull request của worktree được coi là mới trong bao lâu.
const FRESH = 10 * 60_000;

// Each worktree's branch and pull request, read in the background and kept ten minutes. A pass reads every due
// worktree's branch first (git, fast) and tells `changed`, then asks the hosting for each pull request's number
// and state alone, telling `changed` after each one learned, so one slow repository delays only its own chip. A
// call to `update` while a pass runs is kept, and the worktrees it adds get their own pass right after. A
// worktree whose hosting cannot be asked keeps its branch only.
// VI: Nhánh và pull request của từng worktree, đọc ở nền và giữ mười phút. Một lượt đọc nhánh của mọi worktree tới hạn
// VI: trước (git, nhanh) rồi báo `changed`, sau đó hỏi hosting chỉ số và trạng thái của từng pull request, báo `changed`
// VI: sau mỗi cái vừa biết, để một repository chậm chỉ làm chậm chip của chính nó. Lời gọi `update` trong lúc đang chạy
// VI: được giữ lại, và các worktree nó thêm có lượt riêng ngay sau. Worktree không hỏi được hosting chỉ giữ nhánh.
export class WorktreePulls {
   private readonly known = new Map<string, Known>();
   private running = false;
   private wanted: { id: string; path: string }[] = [];

   constructor(
      private readonly changed: () => void,
      private readonly readBranch = async (path: string) => (await git(path, 'branch', '--show-current')).trim(),
      private readonly readPull: (path: string, branch: string) => Promise<OverviewWorktree['pr']> = pullNumberOf
   ) {}

   get(worktreeId: string) {
      const known = this.known.get(worktreeId);
      return known && { branch: known.branch || undefined, pr: known.pr };
   }

   // What a phone just read, so its first screen says the same. VI: Những gì điện thoại vừa đọc, để màn đầu của nó nói giống vậy.
   learn(id: string, branch: string, pr: OverviewWorktree['pr']) {
      const known = this.known.get(id);
      if (known?.branch !== branch || (pr?.number === known.pr?.number && pr?.state === known.pr?.state)) return;
      this.known.set(id, { ...known, pr });
      this.changed();
   }

   // An agent may have switched the branch in its turn, so it is read again without waiting; another branch has another pull request, read next.
   // VI: Agent có thể đã đổi nhánh trong lượt của nó, nên nhánh được đọc lại ngay; nhánh khác thì có pull request khác, đọc ở lần kế.
   async again(worktreeId: string) {
      const path = this.wanted.find(({ id }) => id === worktreeId)?.path;
      if (!path || (await isAsleep(path))) return;
      const branch = await this.readBranch(path).catch(() => undefined);
      const known = this.known.get(worktreeId);
      if (branch === undefined || !known || known.branch === branch) return;
      this.known.set(worktreeId, { branch, pr: undefined, at: 0 });
      this.changed();
   }

   // The person pulled the list down on the phone: the branch of each is read again, one after the other.
   // VI: Người dùng kéo danh sách trên điện thoại: nhánh của từng worktree được đọc lại, lần lượt từng cái.
   async refresh() {
      for (const { id } of this.wanted) await this.again(id);
   }

   update(worktrees: { id: string; path: string }[]) {
      this.wanted = worktrees;
      if (this.running) return;
      this.running = true;
      void this.pass().finally(() => (this.running = false));
   }

   private async pass() {
      for (;;) {
         const now = Date.now();
         const due = this.wanted.filter(({ id }) => now - (this.known.get(id)?.at ?? 0) > FRESH);
         if (!due.length) return;
         let learned = false;
         // One inside WSL is left as it was while its Linux is off. VI: Worktree trong WSL thì giữ như cũ khi bản Linux của nó đang tắt.
         const off = new Set<string>();
         for (const { id, path } of due) {
            const before = this.known.get(id);
            if (await isAsleep(path)) {
               off.add(id);
               this.known.set(id, { branch: '', ...before, at: Date.now() });
               continue;
            }
            const branch = await this.readBranch(path).catch(() => before?.branch ?? '');
            this.known.set(id, { branch, pr: branch === before?.branch ? before?.pr : undefined, at: Date.now() });
            learned ||= branch !== before?.branch;
         }
         if (learned) this.changed();
         for (const { id, path } of due) {
            const known = this.known.get(id)!;
            if (!known.branch || off.has(id)) continue;
            const pr = await this.readPull(path, known.branch).catch(() => known.pr);
            if (pr?.number === known.pr?.number && pr?.state === known.pr?.state) continue;
            this.known.set(id, { ...known, pr });
            this.changed();
         }
      }
   }
}
