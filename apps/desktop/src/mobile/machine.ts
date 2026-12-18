// What Orca's phone shows about a computer and its worktrees that the daemon does not keep: the computer's
// model and system, and each worktree's branch and pull request. All of it is read lazily and in the
// background, so `mobile.home` never waits on `reg`, `git`, `gh` or `az`.
// VI: Những gì điện thoại Orca hiện về máy và worktree mà daemon không lưu sẵn: model và hệ điều hành của máy, và
// VI: nhánh cùng pull request của từng worktree. Tất cả đọc khi cần và ở nền, để `mobile.home` không bao giờ phải
// VI: chờ `reg`, `git`, `gh` hay `az`.
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { git } from '../ai/git';
import { pullRequestOf } from '../ai/hosting';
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

// Each worktree's branch and pull request, read one worktree at a time in the background and kept ten
// minutes; `changed` is told after a pass that learned something, so phones ask for their home again.
// A worktree whose hosting cannot be asked (no `gh`/`az`, signed out) is kept with its branch only.
// VI: Nhánh và pull request của từng worktree, đọc từng worktree một ở nền và giữ mười phút; `changed` được báo sau
// VI: một lượt có thông tin mới, để điện thoại hỏi lại trang chính. Worktree không hỏi được hosting (không có
// VI: `gh`/`az`, chưa đăng nhập) chỉ giữ nhánh.
export class WorktreePulls {
   private readonly known = new Map<string, Known>();
   private running = false;

   constructor(
      private readonly changed: () => void,
      private readonly read = async (path: string) => {
         const branch = (await git(path, 'branch', '--show-current')).trim();
         const found = branch ? await pullRequestOf(path, branch) : undefined;
         return { branch, pr: found?.pr && { number: found.pr.number, state: found.pr.state } };
      }
   ) {}

   get(worktreeId: string) {
      const known = this.known.get(worktreeId);
      return known && { branch: known.branch || undefined, pr: known.pr };
   }

   // Starts one pass over the worktrees that are not fresh, unless one already runs.
   // VI: Bắt đầu một lượt qua các worktree chưa mới, trừ khi đang có lượt chạy.
   update(worktrees: { id: string; path: string }[]) {
      const now = Date.now();
      const due = worktrees.filter(({ id }) => now - (this.known.get(id)?.at ?? 0) > FRESH);
      if (this.running || !due.length) return;
      this.running = true;
      void (async () => {
         let learned = false;
         for (const { id, path } of due) {
            const before = this.known.get(id);
            const read = await this.read(path).catch(() => ({ branch: before?.branch ?? '', pr: before?.pr }));
            this.known.set(id, { ...read, at: Date.now() });
            learned ||= read.branch !== before?.branch || read.pr?.number !== before?.pr?.number || read.pr?.state !== before?.pr?.state;
         }
         if (learned) this.changed();
      })().finally(() => (this.running = false));
   }
}
