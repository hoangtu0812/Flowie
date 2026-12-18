// The rules the phone's lists use to read a computer's home, kept free of React Native so
// scripts/check-places.mjs can test them in Node: a terminal's agent state, a worktree's dot, which
// worktrees count as active, what waits in a bot, and where a chat opens.
// VI: Các quy tắc mà danh sách trên điện thoại dùng để đọc trang chính của máy, không phụ thuộc React Native
// VI: để scripts/check-places.mjs kiểm thử được bằng Node: trạng thái agent của terminal, chấm của worktree,
// VI: worktree nào tính là đang chạy, việc chờ trong bot, và chat mở ở đâu.
// It also lists a computer's worktrees by the Workspace options (`arrange`).
// VI: Nó cũng liệt kê worktree của một máy theo Workspace options (`arrange`).
import type { BotSummary, OverviewTab, OverviewWorktree } from './protocol';

// A live terminal whose agent the daemon follows shows that agent's state.
// VI: Terminal còn sống có agent được daemon theo dõi thì hiện trạng thái của agent.
const AGENT_STATUS: Record<string, string> = { blocked: 'waiting', working: 'working', failed: 'failed', done: 'done' };
export const withAgentState = (tab: OverviewTab): OverviewTab =>
   tab.kind === 'terminal' && tab.status === 'running' && tab.agentState && AGENT_STATUS[tab.agentState]
      ? { ...tab, status: AGENT_STATUS[tab.agentState] }
      : tab;

// A worktree's dot is its most urgent tab's: waiting, then working, then failed, then a live terminal;
// otherwise idle, or ended when it has no tab.
// VI: Chấm của worktree là của tab cấp bách nhất: chờ, rồi đang làm, rồi lỗi, rồi terminal còn sống; còn lại
// VI: là nghỉ, hoặc đã kết thúc khi không có tab nào.
// A live terminal is read by its own status, so one whose agent finished still shows as live.
// VI: Terminal còn sống được đọc theo trạng thái của chính nó, nên terminal có agent đã xong vẫn hiện là còn sống.
const DOT_ORDER = ['waiting', 'working', 'starting', 'failed'];
const liveTerminal = (tab: OverviewTab) => tab.kind === 'terminal' && tab.status === 'running';
export function treeState(tree: OverviewWorktree) {
   const states = tree.tabs.map((tab) => withAgentState(tab).status);
   const urgent = DOT_ORDER.find((status) => states.includes(status));
   if (urgent) return urgent;
   if (tree.tabs.some(liveTerminal)) return 'running';
   return states.length ? 'idle' : 'ended';
}

// Active: an agent waits or works, or a terminal is still alive whatever its agent last did. A failed tab
// alone is not active.
// VI: Đang chạy: có agent chờ hoặc đang làm, hoặc có terminal còn sống bất kể agent của nó vừa làm gì. Chỉ có
// VI: tab lỗi thì không tính.
export const isActive = (tree: OverviewWorktree) =>
   tree.tabs.some((tab) => {
      const status = withAgentState(tab).status;
      return status === 'waiting' || status === 'working' || status === 'starting' || liveTerminal(tab);
   });

// What waits for the person in a bot: questions on its list and permission cards in its chats.
// VI: Những gì chờ người dùng ở một bot: câu hỏi trong danh sách của bot và thẻ xin quyền trong các chat của nó.
export const botRequests = (bot: BotSummary) => bot.needsYou + (bot.waiting ?? 0);

// Where a chat opens: a bot's page for its Home Chat (or when no chat is named), any other chat in its
// worktree, a bot's own chats and workers included.
// VI: Chat mở ở đâu: trang bot với Home Chat của bot (hoặc khi không nêu chat), mọi chat khác mở trong worktree
// VI: của nó, kể cả các chat và worker khác của bot.
export function chatPlace(
   bots: BotSummary[],
   worktreeId: string,
   chatId?: string
): { botId: string } | { worktreeId: string; tabId?: string } {
   const bot = worktreeId.startsWith('bot::') ? bots.find(({ folder }) => `bot::${folder}` === worktreeId) : undefined;
   if (bot && (!chatId || chatId === bot.homeChatId)) return { botId: bot.id };
   return { worktreeId, tabId: chatId };
}

// How a computer's screen lists its worktrees, as Orca's Workspace options: one project or all, grouped by
// project or not, newest or by name, and whether sleeping worktrees (nothing open runs) and those on the
// default branch show.
// VI: Cách màn của máy liệt kê worktree, như Workspace options của Orca: một project hay tất cả, nhóm theo project hay
// VI: không, mới nhất hay theo tên, và có hiện worktree đang ngủ (không có gì đang chạy) và worktree ở nhánh mặc định không.
export type WorkspaceOptions = {
   project: string;
   groupBy: 'project' | 'none';
   sortBy: 'recent' | 'name';
   sleeping: boolean;
   defaultBranch: boolean;
};
export const WORKSPACE_OPTIONS: WorkspaceOptions = { project: '', groupBy: 'project', sortBy: 'recent', sleeping: true, defaultBranch: true };


// shortcut: the desktop does not send each repository's default branch, so main and master stand for it; send
// it from the desktop when a repository uses another one.
// VI: shortcut: desktop không gửi nhánh mặc định của từng repository, nên main và master đại diện; gửi từ desktop khi
// VI: có repository dùng nhánh khác.
const DEFAULT_BRANCHES = new Set(['main', 'master']);

// The worktrees the options keep, in groups: one per project in the order the computer lists them, or a single
// group named '' when not grouped. Sleeping means nothing in it runs or waits (`isActive`).
// VI: Các worktree được giữ theo tuỳ chọn, chia nhóm: mỗi project một nhóm theo thứ tự máy liệt kê, hoặc một nhóm tên ''
// VI: khi không nhóm. Đang ngủ là không có gì trong đó đang chạy hay đang chờ (`isActive`).
export function arrange(trees: OverviewWorktree[], options: WorkspaceOptions): [string, OverviewWorktree[]][] {
   const kept = trees.filter(
      (tree) =>
         (!options.project || tree.repo === options.project) &&
         (options.sleeping || isActive(tree)) &&
         (options.defaultBranch || !DEFAULT_BRANCHES.has(tree.branch ?? ''))
   );
   const sorted =
      options.sortBy === 'name'
         ? [...kept].sort((a, b) => (a.branch || a.name).localeCompare(b.branch || b.name))
         : [...kept].sort((a, b) => (b.at ?? 0) - (a.at ?? 0));
   if (options.groupBy === 'none') return sorted.length ? [['', sorted]] : [];
   const groups = new Map<string, OverviewWorktree[]>(trees.map(({ repo }) => [repo, []]));
   for (const tree of sorted) groups.get(tree.repo)!.push(tree);
   return [...groups].filter(([, list]) => list.length);
}

// The word being typed at the caret when it is a `/command` (alone at the start) or an `@file`, as Desktop's
// composer reads it; `start` is where its sign is, so a pick replaces the sign and the word.
// VI: Từ đang gõ tại con trỏ khi là `/command` (đứng một mình ở đầu) hoặc `@file`, như ô nhập của Desktop đọc;
// VI: `start` là vị trí của dấu, để lựa chọn thay cả dấu và từ.
export function tokenAt(text: string, caret: number) {
   const before = text.slice(0, caret);
   const match = /(^|\s)([/@])([^\s]*)$/.exec(before);
   if (!match) return undefined;
   const [, , sign, word] = match;
   if (sign === '/' && before.trim() !== `/${word}`) return undefined;
   return { sign: sign as '/' | '@', word, start: caret - word.length - 1 };
}

// The files one finished tool call changed, with lines added and removed, read from what the chat already
// holds, for Orca's "Changed N files +x −y" under a turn: Claude's and Antigravity's Edit, MultiEdit and Write,
// and Codex's Patch (its changes carry a unified diff, or the whole text of an added or deleted file). A Write
// counts every line as added, since the old text is not in the record.
// VI: Các file mà một lệnh gọi tool đã xong thay đổi, kèm số dòng thêm và bớt, đọc từ dữ liệu chat đã có, cho dòng
// VI: "Changed N files +x −y" dưới một lượt như Orca: Edit, MultiEdit và Write của Claude và Antigravity, và Patch của
// VI: Codex (thay đổi kèm unified diff, hoặc toàn bộ nội dung file được thêm hay xoá). Write tính mọi dòng là thêm,
// VI: vì bản ghi không có nội dung cũ.
export type FileChange = { path: string; added: number; removed: number };
const lines = (text: unknown) => (typeof text === 'string' && text ? text.replace(/\n$/, '').split('\n').length : 0);
export function toolChanges(name: string, input: { [key: string]: unknown }): FileChange[] {
   const path = typeof input.file_path === 'string' ? input.file_path : '';
   if (name === 'Write' && path) return [{ path, added: lines(input.content), removed: 0 }];
   if (name === 'Edit' && path) return [{ path, added: lines(input.new_string), removed: lines(input.old_string) }];
   if (name === 'MultiEdit' && path && Array.isArray(input.edits)) {
      const edits = input.edits as { old_string?: unknown; new_string?: unknown }[];
      return [{ path, added: edits.reduce((sum, edit) => sum + lines(edit.new_string), 0), removed: edits.reduce((sum, edit) => sum + lines(edit.old_string), 0) }];
   }
   if (name === 'Patch' && Array.isArray(input.changes)) {
      return (input.changes as { path?: unknown; kind?: unknown; diff?: unknown }[]).flatMap((change) => {
         if (typeof change.path !== 'string') return [];
         const kind = typeof change.kind === 'string' ? change.kind : (change.kind as { type?: string } | undefined)?.type;
         const diff = typeof change.diff === 'string' ? change.diff : '';
         if (kind === 'add') return [{ path: change.path, added: lines(diff), removed: 0 }];
         if (kind === 'delete') return [{ path: change.path, added: 0, removed: lines(diff) }];
         const all = diff.split('\n');
         return [
            {
               path: change.path,
               added: all.filter((line) => line.startsWith('+') && !line.startsWith('+++')).length,
               removed: all.filter((line) => line.startsWith('-') && !line.startsWith('---')).length,
            },
         ];
      });
   }
   return [];
}

// One entry per file across a turn's changes, in the order first touched. VI: Mỗi file một mục trên mọi thay đổi của lượt, theo thứ tự chạm đầu tiên.
export function mergeChanges(changes: FileChange[]): FileChange[] {
   const byPath = new Map<string, FileChange>();
   for (const { path, added, removed } of changes) {
      const now = byPath.get(path) ?? { path, added: 0, removed: 0 };
      byPath.set(path, { path, added: now.added + added, removed: now.removed + removed });
   }
   return [...byPath.values()];
}

// A worktree chat's state for the Agents tab: a chat that rests after a turn reads as that turn's end (done or
// failed), while a running, waiting or starting chat keeps its live state.
// VI: Trạng thái chat của worktree cho tab Agents: chat đang nghỉ sau một lượt được đọc theo kết thúc của lượt đó (xong
// VI: hay lỗi), còn chat đang chạy, đang chờ hay đang khởi động giữ trạng thái đang có.
export const chatState = (status: string, last?: { failed: boolean }) =>
   status === 'idle' && last ? (last.failed ? 'failed' : 'done') : status;

// Keeps only the newest of several answers to the same question, so a slow answer to an older one (an @ search
// typed further since) never replaces a newer one.
// VI: Chỉ giữ câu trả lời mới nhất trong nhiều lần hỏi cùng loại, để câu trả lời chậm của lần hỏi cũ (tìm @ đã gõ thêm
// VI: sau đó) không bao giờ thay câu trả lời mới hơn.
// `drop()` ends every question asked so far at once, for when the words change before the next one is asked.
// VI: `drop()` kết thúc ngay mọi câu hỏi đã hỏi, cho lúc chữ đổi trước khi câu hỏi kế tiếp được hỏi.
export function newestOnly() {
   let latest = 0;
   const ask = <T>(job: Promise<T>, use: (value: T) => void, fail: (cause: unknown) => void = () => {}) => {
      const mine = ++latest;
      job.then(
         (value) => mine === latest && use(value),
         (cause) => mine === latest && fail(cause)
      );
   };
   return Object.assign(ask, { drop: () => void ++latest });
}
