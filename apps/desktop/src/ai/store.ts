// What AI Workspace keeps on disk: one JSON file in userData, written whole (to a temporary file, then
// renamed) so a crash never leaves half of it. Orca keeps the same top-level parts in SQLite; one file
// is enough here.
// VI: Những gì AI Workspace lưu trên đĩa: một file JSON trong userData, ghi nguyên khối (ghi file tạm rồi
// VI: đổi tên) để có sập cũng không để lại nửa file. Orca giữ cùng các phần đó trong SQLite; ở đây một file
// VI: là đủ.
import { writeWhole } from './whole-file';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { PersistedState, Settings, WorkspaceSession } from './types';
import { UPDATE_DEFAULTS } from '../update-policy';

export const emptySession = (): WorkspaceSession => ({
   activeWorktreeId: null,
   tabsByWorktree: {},
   groupsByWorktree: {},
   layoutByWorktree: {},
   activeGroupIdByWorktree: {},
   pendingStartupByTabId: {},
   ptyIdByTabId: {},
});

export const defaultSettings = (): Settings => ({
   workspaceDir: join(homedir(), 'flowie', 'workspaces'),
   nestWorkspaces: true,
   branchPrefix: 'git-username',
   branchPrefixCustom: '',
   defaultAgent: 'claude',
   usage: { claude: true, codex: true, antigravity: true, show: 'used' },
   orchestration: { enabled: true, depth: 2, autoClose: true, coordinatorApproves: false },
   updates: { ...UPDATE_DEFAULTS },
});

const empty = (): PersistedState => ({
   schemaVersion: 1,
   repos: [],
   worktreeMeta: {},
   worktreeLineageById: {},
   retiredWorktreeNamesByRepo: {},
   settings: defaultSettings(),
   session: emptySession(),
});

export class Store {
   private state: PersistedState;
   private timer: NodeJS.Timeout | undefined;

   constructor(private readonly file: string) {
      this.state = Store.read(file);
   }

   // A missing or damaged file starts empty rather than stopping the app.
   // VI: File thiếu hoặc hỏng thì bắt đầu trống thay vì làm app dừng.
   private static read(file: string): PersistedState {
      try {
         const saved = JSON.parse(readFileSync(file, 'utf8')) as Partial<PersistedState>;
         const base = empty();
         return {
            ...base,
            ...saved,
            settings: { ...base.settings, ...saved.settings },
            session: { ...base.session, ...saved.session },
         };
      } catch {
         return empty();
      }
   }

   get(): PersistedState {
      return this.state;
   }

   update(change: (state: PersistedState) => void) {
      change(this.state);
      this.schedule();
   }

   // Written at most 300 ms after the first change, however many follow: changes that keep coming
   // must not put the write off forever.
   // VI: Ghi chậm nhất 300 ms sau thay đổi đầu tiên, dù có thêm bao nhiêu thay đổi: thay đổi đến liên tục
   // VI: không được làm việc ghi bị hoãn mãi.
   private schedule() {
      this.timer ??= setTimeout(() => this.flush(), 300);
   }

   flush() {
      clearTimeout(this.timer);
      this.timer = undefined;
      writeWhole(this.file, JSON.stringify(this.state));
   }
}
