// The rules the phone's lists use to read a computer's home, kept free of React Native so
// scripts/check-places.mjs can test them in Node: a terminal's agent state, a worktree's dot, which
// worktrees count as active, what waits in a bot, and where a chat opens.
// VI: Các quy tắc mà danh sách trên điện thoại dùng để đọc trang chính của máy, không phụ thuộc React Native
// VI: để scripts/check-places.mjs kiểm thử được bằng Node: trạng thái agent của terminal, chấm của worktree,
// VI: worktree nào tính là đang chạy, việc chờ trong bot, và chat mở ở đâu.
// It also lists a computer's worktrees by the Workspace options (`arrange`).
// VI: Nó cũng liệt kê worktree của một máy theo Workspace options (`arrange`).
import type { BotSummary, HomeView, NeedItem, OverviewTab, OverviewWorktree } from './protocol';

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
// project or not, projects in the computer's order or by name or by their newest worktree, worktrees newest or by
// name, and whether sleeping worktrees (nothing open runs), those on the default branch and those on no branch show.
// VI: Cách màn của máy liệt kê worktree, như Workspace options của Orca: một project hay tất cả, nhóm theo project hay
// VI: không, project theo thứ tự trên máy hay theo tên hay theo worktree mới nhất, worktree mới nhất hay theo tên, và có
// VI: hiện worktree đang ngủ (không có gì đang chạy), worktree ở nhánh mặc định và worktree không ở nhánh nào không.
export type WorkspaceOptions = {
   project: string;
   groupBy: 'project' | 'none';
   sortBy: 'recent' | 'name';
   projectOrder: 'computer' | 'name' | 'recent';
   sleeping: boolean;
   defaultBranch: boolean;
   noBranch: boolean;
};
export const WORKSPACE_OPTIONS: WorkspaceOptions = { project: '', groupBy: 'project', sortBy: 'recent', projectOrder: 'computer', sleeping: true, defaultBranch: true, noBranch: true };

// shortcut: the desktop does not send each repository's default branch, so main and master stand for it; send
// it from the desktop when a repository uses another one.
// VI: shortcut: desktop không gửi nhánh mặc định của từng repository, nên main và master đại diện; gửi từ desktop khi
// VI: có repository dùng nhánh khác.
const DEFAULT_BRANCHES = new Set(['main', 'master']);

// The worktrees the options keep, in groups: one per project in the order chosen, or a single
// group named '' when not grouped. Sleeping means nothing in it runs or waits (`isActive`).
// VI: Các worktree được giữ theo tuỳ chọn, chia nhóm: mỗi project một nhóm theo thứ tự đã chọn, hoặc một nhóm tên ''
// VI: khi không nhóm. Đang ngủ là không có gì trong đó đang chạy hay đang chờ (`isActive`).
export function arrange(trees: OverviewWorktree[], options: WorkspaceOptions): [string, OverviewWorktree[]][] {
   const kept = trees.filter(
      (tree) =>
         (!options.project || tree.repo === options.project) &&
         (options.sleeping || isActive(tree)) &&
         (options.defaultBranch || !DEFAULT_BRANCHES.has(tree.branch ?? '')) &&
         (options.noBranch || !!tree.branch)
   );
   const sorted =
      options.sortBy === 'name'
         ? [...kept].sort((a, b) => (a.branch || a.name).localeCompare(b.branch || b.name))
         : [...kept].sort((a, b) => (b.at ?? 0) - (a.at ?? 0));
   if (options.groupBy === 'none') return sorted.length ? [['', sorted]] : [];
   const groups = new Map<string, OverviewWorktree[]>(trees.map(({ repo }) => [repo, []]));
   for (const tree of sorted) groups.get(tree.repo)!.push(tree);
   const shown = [...groups].filter(([, list]) => list.length);
   const newest = (list: OverviewWorktree[]) => Math.max(...list.map(({ at }) => at ?? 0));
   if (options.projectOrder === 'name') shown.sort(([a], [b]) => a.localeCompare(b));
   if (options.projectOrder === 'recent') shown.sort(([, a], [, b]) => newest(b) - newest(a));
   return shown;
}

// Orca's Clear on the Agents tab. `clearedAt` gives, for each computer, the time of its newest finished chat now, on
// that computer's clock; `isCleared` hides a finished chat until it says something newer. `before` keeps what was
// cleared on computers that are offline.
// VI: Nút Clear của Orca ở tab Agents. `clearedAt` cho biết, với từng máy, giờ của chat đã xong mới nhất lúc này, theo
// VI: đồng hồ của máy đó; `isCleared` ẩn một chat đã xong cho tới khi nó nói điều gì mới hơn. `before` giữ những gì đã xoá
// VI: khỏi danh sách trên các máy đang offline.
export type Cleared = Record<string, number>;
type Finished = { hostId: string; at?: number };
export const isCleared = ({ hostId, at }: Finished, cleared: Cleared = {}) => hostId in cleared && (at ?? 0) <= cleared[hostId];
export function clearedAt(finished: Finished[], before: Cleared = {}): Cleared {
   const now = { ...before };
   for (const { hostId, at } of finished) now[hostId] = Math.max(now[hostId] ?? 0, at ?? 0);
   return now;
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

export const AGENT_NAMES: Record<string, string> = { claude: 'Claude Code', codex: 'Codex', antigravity: 'Antigravity', opencode: 'OpenCode' };
// A chat with no name of its own is labelled with its agent's, which tells nothing in a list beside the agent's mark.
// VI: Chat chưa có tên riêng thì mang tên agent, không nói thêm được gì trong danh sách đã có sẵn dấu của agent.
export const tabTitle = ({ label }: Pick<OverviewTab, 'label'>) => (label && !Object.values(AGENT_NAMES).includes(label) ? label : undefined);

// The last part of a path, on either system. VI: Phần cuối của đường dẫn, trên cả hai hệ điều hành.
export const base = (path: string) => path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;
const str = (value: unknown) => (typeof value === 'string' ? value : '');

// Claude runs commands with PowerShell on Windows. VI: Trên Windows, Claude chạy lệnh bằng PowerShell.
export const isCommand = (tool: string) => tool === 'Bash' || tool === 'PowerShell';

// How a tool reads: its verb while it runs and once done, and what it acted on.
// VI: Cách đọc một tool: động từ khi đang chạy và khi xong, và nó tác động lên gì.
export function toolLine(name: string, input: { [key: string]: unknown }): [string, string, string] {
   switch (name) {
      case 'Read':
         return ['Reading', 'Read', base(str(input.file_path))];
      case 'Edit':
      case 'MultiEdit':
      case 'NotebookEdit':
         return ['Editing', 'Edited', base(str(input.file_path ?? input.notebook_path))];
      case 'Write':
         return ['Writing', 'Wrote', base(str(input.file_path))];
      case 'Bash':
      case 'PowerShell':
         return ['Running', 'Ran', str(input.command)];
      case 'Grep':
         return ['Searching', 'Searched', str(input.pattern)];
      case 'Glob':
         return ['Listing', 'Listed', str(input.pattern)];
      case 'WebFetch':
         return ['Fetching', 'Fetched', str(input.url)];
      case 'WebSearch':
         return ['Searching the web for', 'Searched the web for', str(input.query)];
      case 'TodoWrite':
      case 'TaskCreate':
      case 'TaskUpdate':
         return ['Updating the to-do list', 'Updated the to-do list', ''];
      case 'Patch':
         return ['Editing', 'Edited', ''];
      case 'AskUserQuestion':
         return ['Asking you', 'Asked you', ''];
      case 'ExitPlanMode':
         return ['Proposing a plan', 'Proposed a plan', ''];
      default:
         return [name, name, ''];
   }
}

// The step a computer says a chat is at (`HomeView.doing`), in the same words. VI: Bước mà máy tính báo một chat đang làm (`HomeView.doing`), cùng cách viết đó.
export function doingLine(step?: { tool: string; target: string }) {
   if (!step) return '';
   const { tool, target } = step;
   const [verb, , what] = toolLine(tool, { file_path: target, command: target, pattern: target, url: target, query: target });
   return what ? `${verb} ${what}` : verb;
}

// A run of finished tools in one line: "Read 3 files, ran 1 command". VI: Một chuỗi tool đã xong trên một dòng: "Read 3 files, ran 1 command".
const STEP_WORDS: { [name: string]: [string, string] } = {
   Read: ['read', 'file'],
   Edit: ['edited', 'file'],
   MultiEdit: ['edited', 'file'],
   NotebookEdit: ['edited', 'file'],
   Write: ['edited', 'file'],
   Patch: ['edited', 'file'],
   Bash: ['ran', 'command'],
   PowerShell: ['ran', 'command'],
   WebFetch: ['read', 'web page'],
   Grep: ['made', 'search'],
   Glob: ['made', 'search'],
   WebSearch: ['made', 'search'],
};
export function stepsLabel(tools: { name: string; input: { [key: string]: unknown } }[]) {
   const groups = new Map<string, Set<string>>();
   tools.forEach(({ name, input }, index) => {
      const words = STEP_WORDS[name] ?? ['used', 'tool'];
      const key = words.join('|');
      // The same file touched twice is one file. VI: Cùng một file chạm hai lần chỉ là một file.
      const path = words[1] === 'file' ? str(input.file_path ?? input.notebook_path) : '';
      groups.set(key, (groups.get(key) ?? new Set()).add(path || `#${index}`));
   });
   const label = [...groups]
      .map(([key, those]) => {
         const [verb, thing] = key.split('|');
         return `${verb} ${those.size} ${thing}${those.size === 1 ? '' : thing === 'search' ? 'es' : 's'}`;
      })
      .join(', ');
   return label.charAt(0).toUpperCase() + label.slice(1);
}

const isEdit = (tool: string) => ['Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'Patch'].includes(tool);
// The question a permission asks, on its card and its sheet. VI: Câu hỏi của một yêu cầu cấp quyền, trên thẻ và trên bảng.
export function askTitle(tool: string, target: string) {
   if (isCommand(tool)) return 'Run this command?';
   if (tool === 'ExitPlanMode') return 'Start this plan?';
   if (isEdit(tool)) return `Edit ${base(target) || 'file'}?`;
   return `Use ${tool}?`;
}

// What a request asks, in one line of a list, and who asks: the chat's own name when the computer lists it.
// VI: Một yêu cầu hỏi gì, trên một dòng của danh sách, và ai hỏi: tên của chat khi máy tính có liệt kê nó.
export function needLine(need: NeedItem, view?: Pick<HomeView, 'worktrees' | 'bots'>): { title: string; text: string } {
   if (need.kind === 'bot') return { title: need.bot, text: need.ask };
   if (need.kind === 'terminal') return { title: need.worktree, text: need.detail ? `Terminal · ${need.detail}` : 'Terminal agent needs approval' };
   const tab = view?.worktrees.flatMap(({ tabs }) => tabs).find(({ chatId }) => chatId === need.chatId);
   const title =
      (tab && tabTitle(tab)) ||
      view?.bots.flatMap(({ sessions }) => sessions ?? []).find(({ chatId }) => chatId === need.chatId)?.title ||
      need.worktree;
   if (need.tool === 'AskUserQuestion') return { title, text: 'Has a question' };
   if (need.tool === 'ExitPlanMode') return { title, text: 'Review its plan' };
   if (isCommand(need.tool)) return { title, text: `Run: ${need.detail}` };
   if (isEdit(need.tool)) return { title, text: `Edit ${base(need.detail)}` };
   return { title, text: `Use ${need.tool}` };
}

// The requests to tell now, and those held back because their computer is in use: those are told once it is left, if they
// still wait then. VI: Các yêu cầu cần báo ngay, và những yêu cầu được giữ lại vì máy tính đang được dùng: chúng được báo khi
// VI: người dùng rời máy, nếu lúc đó vẫn còn chờ.
export function toTell(before: NeedItem[], after: NeedItem[], held: ReadonlySet<string>, inUse: boolean, needKey: (need: NeedItem) => string) {
   const known = new Set(before.map(needKey));
   const fresh = after.filter((need) => !known.has(needKey(need)) || held.has(needKey(need)));
   return inUse ? { tell: [], held: new Set(fresh.map(needKey)) } : { tell: fresh, held: new Set<string>() };
}
