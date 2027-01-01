// The AI Workspace model: a Repo owns git worktrees; each worktree
// has tabs, shown in tiles; a terminal tab runs a pty, and an agent runs in a terminal.
// Shared by the main process and the interface, so it holds plain data only.
// VI: Mô hình AI Workspace: một Repo có các git worktree; mỗi worktree có
// VI: các tab, hiện trong các ô; tab terminal chạy một pty, và agent chạy trong terminal.
// VI: Dùng chung cho tiến trình chính và giao diện, nên chỉ chứa dữ liệu thuần.

export type Repo = {
   id: string;
   path: string;
   displayName: string;
   badgeColor: string;
   addedAt: number;
   kind: 'git' | 'folder';
   // A base ref chosen for this repo; otherwise the detected default (origin/HEAD, main, master…).
   // VI: Nhánh gốc chọn riêng cho repo; không có thì dùng nhánh mặc định dò được.
   worktreeBaseRef?: string;
   // Worktrees found on disk the person chose to keep hidden. VI: Worktree tìm thấy mà người dùng chọn ẩn.
   hiddenWorktreePaths?: string[];
   // The Flowie project it is, on the server at `address`; it counts only while that server is the connected one.
   // VI: Dự án Flowie tương ứng, trên server ở `address`; chỉ có hiệu lực khi đang kết nối đúng server đó.
   flowie?: { address: string; projectId: string; name: string; identifier: string; teamId: string | null };
   // The id of the repository whose desk this one shares, when a project has several. VI: Id của repository mà repo này dùng chung bàn, khi một dự án có nhiều repository.
   project?: string;
   // What the person set up for new worktrees: files copied from the main one, then a command (prepare.ts).
   // VI: Những gì người dùng khai cho worktree mới: file chép từ worktree chính, rồi một lệnh (prepare.ts).
   prepare?: { files: string[]; command: string };
};

// How getting a new worktree ready went. `skipped` names the files that could not be copied, never what is in them; `then` is
// the agent that opens once it is ready, with what it was asked.
// VI: Việc chuẩn bị một worktree mới đi tới đâu. `skipped` nêu các file không chép được, không bao giờ nêu nội dung; `then` là agent sẽ
// VI: mở khi đã sẵn sàng, kèm yêu cầu của nó.
export type Prepared = {
   state: 'running' | 'done' | 'failed' | 'stopped' | 'late';
   code?: number;
   command: string;
   skipped: { file: string; vi: string; en: string }[];
   startedAt: number;
   endedAt?: number;
   then?: { agent: AgentId; prompt?: string };
};

// What a worker waits for, next to other workers, while its worktree is prepared. VI: Thứ worker chờ, bên cạnh các worker khác, khi worktree của nó đang được chuẩn bị.
export const SETUP = 'worktree setup';

export type WorktreeMeta = {
   displayName?: string;
   isPinned?: boolean;
   isArchived?: boolean;
   isUnread?: boolean;
   lastActivityAt?: number;
   createdAt?: number;
   createdWithAgent?: AgentId;
   baseRef?: string;
   // Set when this app made the worktree: it decides ownership and visibility.
   // VI: Có khi app này tạo worktree: quyết định quyền sở hữu và việc hiện hay ẩn.
   flowieCreatedAt?: number;
   // A random mark this app also wrote into git's record of the worktree (`<admin>/flowie-mark`) when it made
   // it: a checkout made again later at the same path does not have it, so it is not taken for this one.
   // VI: Dấu ngẫu nhiên app này cũng ghi vào bản ghi của git về worktree (`<admin>/flowie-mark`) khi tạo nó: checkout tạo
   // VI: lại sau đó ở cùng đường dẫn không có dấu này, nên không bị nhầm là worktree này.
   flowieMark?: string;
   prepared?: Prepared;
};

export type Worktree = WorktreeMeta & {
   // `${repoId}::${path}` VI: `${repoId}::${path}`
   id: string;
   repoId: string;
   path: string;
   head: string;
   // Short branch name, '' when detached. VI: Tên nhánh ngắn, rỗng khi detached.
   branch: string;
   isMainWorktree: boolean;
   locked?: boolean;
   prunable?: boolean;
   name: string;
   // Found on disk, not made by this app: listed behind the "Hiding N discovered worktrees" row.
   // VI: Tìm thấy trên đĩa, không do app này tạo: nằm sau dòng "Đang ẩn N worktree tìm thấy".
   discovered?: true;
   // Said once, by its making: this branch could not be fetched, so the worktree starts at what the computer had of it.
   // VI: Chỉ nói một lần, lúc vừa tạo: nhánh này không fetch được, nên worktree bắt đầu từ bản mà máy đang có.
   behind?: string;
   // From the lineage the app keeps; children are listed under their parent.
   // VI: Từ quan hệ cha–con app lưu; worktree con được liệt kê dưới worktree cha.
   parentWorktreeId?: string;
};

export type WorktreeLineage = {
   worktreeId: string;
   parentWorktreeId: string;
   origin: 'manual' | 'orchestration' | 'cli';
   createdAt: number;
};

// A repo as the interface lists it: its worktrees, the discovered ones flagged.
// VI: Một repo như giao diện liệt kê: các worktree của nó, worktree tìm thấy được đánh dấu.
export type RepoListing = {
   repo: Repo;
   worktrees: Worktree[];
   // Whose GitHub picture the sidebar shows, when origin is on GitHub.
   // VI: Ảnh GitHub của ai được sidebar hiện, khi origin nằm trên GitHub.
   githubOwner?: string;
   error?: string;
   errorVi?: string;
};

export type BuiltInAgent = 'claude' | 'codex' | 'antigravity' | 'opencode';
// `acp-…` is an agent the person added (custom-agent.ts). VI: `acp-…` là agent người dùng tự thêm (custom-agent.ts).
export type AgentId = BuiltInAgent | `acp-${string}`;

export type AgentInfo = {
   id: AgentId;
   name: string;
   installed: boolean;
   version?: string;
   chat: 'claude-sdk' | 'codex-app-server' | 'acp';
   install: { url: string; command?: string };
   // Its own update command, as typed. VI: Lệnh cập nhật của chính nó, như khi gõ.
   update: string;
};

// The newest version of each agent's CLI that could be read. VI: Phiên bản CLI mới nhất đọc được của từng agent.
export type AgentVersions = Partial<Record<AgentId, string>>;

// What an agent says about its account. `signedIn: null` means it cannot tell until it runs.
// VI: Điều agent cho biết về tài khoản của nó. `signedIn: null` nghĩa là chưa biết cho tới khi agent chạy.
export type AgentAccount = { signedIn: boolean | null; plan?: string; mcp: boolean };

export type TabContent = 'terminal' | 'agent-session' | 'diff' | 'file' | 'git' | 'checks' | 'processes' | 'workers' | 'flow' | 'tasks' | 'browser' | 'people';
// The desk that belongs to no project (DTD-2052): it stands where a worktree id does, so its tabs and tiles are kept like a
// worktree's. Its terminals start in the home folder.
// VI: Bàn không thuộc dự án nào (DTD-2052): đứng ở chỗ của mã worktree, nên tab và ô của nó được giữ như của một worktree.
// VI: Terminal ở đây mở tại thư mục nhà.
export const DESK = 'desk';
// Whether an id names a project's worktree, not the shared desk. VI: Mã này có phải worktree của một dự án không, thay vì Bàn chung.
export const inWorktree = (id: string) => id !== DESK;
// What the agent is doing, from its terminal's title without the spinner. Nothing when no agent set one: Windows then puts the path of the
// shell's program there, after a word such as “Administrator” when it has those rights.
// VI: Agent đang làm gì, từ tiêu đề của terminal bỏ dấu xoay. Trống khi không agent nào đặt tiêu đề: lúc đó Windows để đường dẫn của
// VI: chương trình shell ở chỗ này, đứng sau một chữ như “Administrator” khi nó có quyền đó.
export const cleanTitle = (title: string) => title.replace(/^[◐◑◒◓✳⠀-⣿]\s*/, '').replace(/^(?:[^\\]+: )?[a-z]:\\.*\.exe$/i, '').trim();
// The tabs opened by what they show; the `path` of a Workers tab is the chat or terminal it is about (none for all), a Browser tab's its address, a People tab's its conversation. VI: Các tab mở theo nội dung; `path` của tab Workers là chat hay terminal mà nó nói về (không có thì là tất cả), của tab Trình duyệt là địa chỉ, của tab People là cuộc trò chuyện.
export type OpenedContent = Exclude<TabContent, 'terminal' | 'agent-session'>;

export type Tab = {
   id: string;
   worktreeId: string;
   contentType: TabContent;
   label: string;
   customLabel: string | null;
   // The agent started in this tab, shown before it reports anything. VI: Agent mở trong tab này.
   launchAgent?: AgentId;
   // A diff or file tab: the file, relative to the worktree, and whether the diff is of staged changes.
   // VI: Tab diff hoặc file: đường dẫn tương đối trong worktree, và diff có phải phần đã stage không.
   path?: string;
   staged?: boolean;
   // A diff of a commit: its hash, and the file's old name when the commit renamed it. VI: Diff của một commit: hash, và tên cũ của file khi commit đổi tên nó.
   commit?: string;
   from?: string;
   location?: { line: number; column?: number };
   // An agent-session tab: its chat, whose id is also the agent's own session id.
   // VI: Tab agent-session: cuộc chat của nó, id cũng là id phiên của chính agent.
   chatId?: string;
   // A terminal's Flowie task and how it stands (chat-tasks.ts); a chat's are read from its messages. VI: Task Flowie của terminal và nó đang ra sao (chat-tasks.ts); task của chat thì đọc từ tin nhắn.
   task?: ChatTask;
   // The automation whose run this chat is, while Flowie looks after its tab (ai-ui/runs.ts). VI: Automation mà chat này là một lần chạy, khi Flowie lo tab của nó (ai-ui/runs.ts).
   automation?: string;
   createdAt: number;
};

// What a terminal tab runs when its pty first starts. VI: Lệnh tab terminal chạy khi pty khởi động lần đầu.
export type PendingStartup = { command?: string; folder?: string; launchAgent?: AgentId };

export type AgentState = 'working' | 'blocked' | 'waiting' | 'done' | 'failed' | 'idle';

// One agent pane's state, by `${tabId}:${leafId}`. VI: Trạng thái một khung agent, theo `${tabId}:${leafId}`.
export type AgentStatus = {
   paneKey: string;
   tabId: string;
   worktreeId: string;
   agent?: AgentId;
   state: AgentState;
   title: string;
   // One line on what the agent is doing or asks for, e.g. "Run a command? npm test".
   // VI: Một dòng về việc agent đang làm hay đang hỏi, ví dụ "Run a command? npm test".
   detail?: string;
   // The terminal and the agent session it runs, from the daemon (terminal-agents.ts).
   // VI: Terminal và phiên agent nó đang chạy, do daemon cho biết (terminal-agents.ts).
   ptyId?: string;
   sessionId?: string;
   // The Flowie task its last message with one named; null: surely none, absent: not known, as after the daemon started again.
   // VI: Task Flowie mà tin nhắn gần nhất có nhắc task đã nêu; null: chắc chắn không có, vắng mặt: không biết, như sau khi daemon chạy lại.
   task?: string | null;
   // When the step running now started (ChatFeeds). VI: Lúc bước đang chạy bắt đầu (ChatFeeds).
   since?: number;
   stateStartedAt: number;
   updatedAt: number;
};

// One program in the Processes tab (processes.ts); `own` is Flowie itself, which is never stopped from there.
// VI: Một chương trình trong tab Processes (processes.ts); `own` là chính Flowie, không bao giờ bị dừng từ đó.
export type ProcessRow = {
   pid: number;
   ppid: number;
   name: string;
   detail: string;
   command: string;
   startedAt: string;
   // Percent of the whole computer, and bytes. VI: Phần trăm của cả máy, và byte.
   cpu: number;
   memory: number;
   own: boolean;
   ptyId?: string;
   chatId?: string;
   worktreeId?: string;
   agent?: AgentId;
   tokens?: number;
};
export type ProcessList = { rows: ProcessRow[]; totalMemory: number };

export type WorkspaceSession = {
   activeWorktreeId: string | null;
   tabsByWorktree: Record<string, Tab[]>;
   // The tab in front: that of the tile in front (tile-actions.ts). VI: Tab ở trước: tab của ô đang ở trước (tile-actions.ts).
   activeTabByWorktree: Record<string, string | null>;
   pendingStartupByTabId: Record<string, PendingStartup>;
   // The pty each terminal tab runs, to reattach after the interface reloads.
   // VI: Pty mà mỗi tab terminal đang chạy, để gắn lại sau khi giao diện tải lại.
   ptyIdByTabId: Record<string, string>;
   // The tabs each desk shows, its tiles in reading order, as tab ids, and the one in front: only for a phone, which reads them here also
   // while the window is closed. The window keeps its own layout (store.ts) and an older one leaves this out.
   // VI: Các tab mỗi bàn đang hiện, các ô theo thứ tự đọc, là id của tab, và ô ở trước: chỉ dành cho điện thoại, đọc ở đây cả khi cửa sổ đã đóng. Cửa
   // VI: sổ giữ bố cục riêng của nó (store.ts), và cửa sổ cũ hơn không ghi phần này.
   desks?: Record<string, { tiles: string[]; front: string; tabs?: string[] }>;
};

import type { UpdatePolicy } from '../update-policy';
import type { AgentsSettings } from './agent-settings';
import type { Kind } from './readable';

export type Settings = {
   workspaceDir: string;
   nestWorkspaces: boolean;
   branchPrefix: 'git-username' | 'custom' | 'none';
   branchPrefixCustom: string;
   defaultAgent: AgentId | null;
   // Which agents' plan usage the window shows, and as used or left.
   // VI: Cửa sổ hiện usage gói của agent nào, và hiện phần đã dùng hay còn lại.
   usage: { claude: boolean; codex: boolean; antigravity: boolean; show: 'used' | 'left' };
   // The orchestration settings: whether agents may start workers, how deep workers may nest, whether
   // a settled worker closes after two minutes, and whether the coordinator may answer its workers'
   // permission requests (kept for later).
   // VI: Cài đặt điều phối: agent có được mở worker không, worker lồng nhau sâu bao nhiêu, worker xong
   // VI: có tự đóng sau hai phút không, và agent điều phối có được trả lời xin quyền của worker không (lưu để sau).
   orchestration: {
      enabled: boolean;
      depth: number;
      autoClose: boolean;
      coordinatorApproves: boolean;
   };
   // Settings › Agents; missing in files from before it existed. VI: Settings › Agent; không có trong file từ trước khi có trang này.
   agents?: AgentsSettings;
   // Which notifications the computer shows, and the quiet hours ("HH:MM", empty for none).
   // VI: Máy tính hiện những thông báo nào, và giờ yên lặng ("HH:MM", rỗng nếu không có).
   notifications?: NoticeSettings;
   // How Flowie updates itself in the background (src/update-policy.ts); missing in files from before it existed.
   // VI: Cách Flowie tự cập nhật trong nền (src/update-policy.ts); không có trong file từ trước khi có cài đặt này.
   updates?: UpdatePolicy;
   // Each project's worktree folder once chosen with Folder per project, by repo id (workspaces.ts); not set from the UI.
   // VI: Thư mục worktree của mỗi dự án khi đã chọn với Thư mục theo dự án, theo id repo (workspaces.ts); UI không đặt nó.
   projectFolders?: Record<string, string>;
   // Whether the theme's effects (snow, rain, frosted composer) are drawn; missing counts as on (DTD-1795).
   // VI: Có vẽ hiệu ứng của theme (tuyết, mưa, khung nhập kính mờ) không; thiếu tính là bật (DTD-1795).
   effects?: boolean;
   // Which command results are shown as a list (readable.ts); a kind that is missing counts as on (DTD-2112).
   // VI: Loại kết quả lệnh nào được hiện thành danh sách (readable.ts); loại không có ở đây tính là bật (DTD-2112).
   readable?: Partial<Record<Kind, boolean>>;
   // The prompt of a terminal: Flowie's bar, one plain line, or the shell's own. Missing: Flowie's, except where the shell has a prompt the person made (DTD-2152).
   // VI: Dấu nhắc của terminal: thanh của Flowie, một dòng chữ gọn, hoặc của chính shell. Thiếu thì là của Flowie, trừ khi shell có dấu nhắc do người dùng tự làm (DTD-2152).
   prompt?: PromptStyle;
   // Hosts whose links open without asking, added from that question (main.ts); Settings › General only removes them.
   // VI: Các host có liên kết được mở không cần hỏi, thêm từ chính câu hỏi đó (main.ts); Settings › Chung chỉ bỏ đi được.
   linkHosts?: string[];
   // The Flowie server the person connected (flowie-link.ts), never its token; missing when there is none, and then the app
   // asks Flowie nothing. VI: Server Flowie người dùng đã kết nối (flowie-link.ts), không bao giờ có token; thiếu nghĩa là chưa
   // VI: kết nối, và khi đó app không hỏi Flowie gì.
   flowie?: FlowieConnection;
   // Chat between people (src/people.ts): its server, the workspace it opens, and whether the person is signed in; the session itself is
   // in the cookies of its partition. VI: Chat giữa người với người (src/people.ts): máy chủ, workspace được mở, và người dùng có đang đăng nhập không;
   // VI: bản thân phiên nằm trong cookie của partition riêng.
   people?: { address: string; workspace?: string; signedIn?: boolean };
};

export type PromptStyle = 'flowie' | 'plain' | 'mine';
// `person` is missing when the server does not say whose token it is. VI: Thiếu `person` khi server không cho biết token của ai.
export type FlowieConnection = {
   address: string;
   workspace: { id: string; name: string; slug: string };
   person?: { id: string; name: string };
};
// `teamId` is null for a project open to every team. VI: `teamId` là null với dự án mở cho mọi team.
export type FlowieProject = { id: string; name: string; identifier: string; teamId: string | null };
// A Flowie project's repository against a folder's: the same, another one, or none set. VI: Repository của dự án Flowie so với của thư mục: trùng, khác, hoặc chưa khai.
export type FlowieRepository = 'same' | 'other' | 'none';
// A task as the Tasks tile lists it. Days are `YYYY-MM-DD`; `startDate` and `targetDate` are undefined, not null, from a server
// that does not send them. VI: Một task như ô Tasks liệt kê. Ngày có dạng `YYYY-MM-DD`; `startDate` và `targetDate` là undefined,
// VI: không phải null, khi server không gửi chúng.
export type FlowieTask = {
   id: string;
   identifier: string;
   title: string;
   priority: 'NONE' | 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
   projectId: string | null;
   teamId: string;
   assigneeId: string | null;
   statusName: string;
   category: FlowieCategory;
   startDate?: string | null;
   targetDate?: string | null;
   dueDate: string | null;
   updatedAt: string;
   version: number;
   // A task may be in several of each. A server that does not send labels yet leaves them out. VI: Một task có thể thuộc nhiều cái mỗi loại. Server chưa gửi nhãn thì để trống.
   subProjects?: Named[];
   labels?: Named[];
};
export type Named = { id: string; name: string };
export type FlowieCategory = 'TRIAGE' | 'BACKLOG' | 'UNSTARTED' | 'STARTED' | 'COMPLETED' | 'CANCELED';
// The statuses in the team's own order, and who can be assigned. VI: Các trạng thái theo đúng thứ tự của team, và những ai được giao việc.
export type FlowieTeam = { statuses: { name: string; category: FlowieCategory; teamId?: string }[]; members: { id: string; name: string }[] };
export type FlowieComment = { id: string; author?: string; at: number; text: string; reply: boolean };
// What the token may change. VI: Token được thay đổi những gì.
export type FlowieRights = { move: boolean; comment: boolean; create: boolean };
export type NewFlowieTask = Pick<FlowieTask, 'title' | 'priority' | 'assigneeId' | 'dueDate' | 'teamId'> & { projectId: string; description: string };

// `off`: signed out, and nothing is connected (`ended`: the server ended the session; `wrong`: why the sign-in stopped). `signing`: the
// sign-in window is open. `failed`: the server was not reached since the app started. `stopped`: the sign-in led to `host`, which is not
// allowed. `empty`: the account is in no workspace. `online` is false while `open` waits for the connection to come back.
// VI: `off`: đã đăng xuất, không có kết nối nào (`ended`: máy chủ đã kết thúc phiên; `wrong`: vì sao việc đăng nhập dừng). `signing`: cửa sổ đăng
// VI: nhập đang mở. `failed`: chưa tới được máy chủ từ lúc mở app. `stopped`: việc đăng nhập dẫn tới `host`, nơi không được phép. `empty`: tài khoản
// VI: không thuộc workspace nào. `online` là false khi `open` đang chờ kết nối trở lại.
export type PeopleState = { stage: 'off' | 'signing' | 'opening' | 'open' | 'failed' | 'stopped' | 'empty'; address: string; online: boolean; host?: string; ended?: boolean; wrong?: { vi: string; en: string }; me?: { id: string; name: string; email?: string } };

export type NoticeSettings = {
   needs: boolean;
   done: boolean;
   failed: boolean;
   // A message in Chat between people. VI: Tin nhắn trong Chat giữa người với người.
   people: boolean;
   quietFrom: string;
   quietTo: string;
};

export type UsageAgent = 'claude' | 'codex' | 'antigravity';
// `minutes` is how long the window is, when known. VI: `minutes` là độ dài của cửa sổ, khi biết.
export type UsageWindow = { key: string; label: string; usedPercent: number; resetsAt?: number; minutes?: number };
// One agent's plan usage. `checkedAt` is when the numbers were read (0: never); `problem` says why the
// last read failed, while older numbers may still be shown.
// VI: Usage gói của một agent. `checkedAt` là lúc đọc số liệu (0: chưa đọc); `problem` cho biết vì sao lần
// VI: đọc gần nhất lỗi, trong khi số liệu cũ hơn vẫn có thể hiện.
export type ProviderUsage = {
   agent: UsageAgent;
   windows: UsageWindow[];
   plan?: string;
   problem?: 'not-signed-in' | 'expired' | 'network' | 'rate-limited' | 'unavailable';
   checkedAt: number;
};

export type PersistedState = {
   schemaVersion: 1;
   repos: Repo[];
   worktreeMeta: Record<string, WorktreeMeta>;
   worktreeLineageById: Record<string, WorktreeLineage>;
   retiredWorktreeNamesByRepo: Record<string, string[]>;
   settings: Settings;
   session: WorkspaceSession;
};

export type CreateWorktreeRequest = {
   repoId: string;
   name?: string;
   branch?: string;
   // 'new' makes a branch from the base; 'existing' checks out one that is there.
   // VI: 'new' tạo nhánh mới từ nhánh gốc; 'existing' mở nhánh đã có.
   branchMode?: 'new' | 'existing';
   baseRef?: string;
   // The commit a new branch starts at, when that is not the base its changes go to. VI: Commit mà nhánh mới bắt đầu, khi đó không phải nhánh gốc mà thay đổi sẽ về.
   start?: string;
   // Fetch the branch it starts from first, so it starts at the newest there is. VI: Fetch nhánh gốc trước, để nhánh mới bắt đầu từ bản mới nhất.
   fresh?: boolean;
   agent?: AgentId | null;
   prompt?: string;
   parentWorktreeId?: string;
};

export type RemoveCheck = {
   dirtyFiles: number;
   unpushedCommits: number;
   locked: boolean;
   children: string[];
   runningTerminals: number;
   isMainWorktree: boolean;
};

// Words in both languages; the interface shows the one the person reads.
// VI: Lời ở cả hai thứ tiếng; giao diện hiện thứ tiếng người dùng đọc.
export type Words = { vi: string; en: string };

// A file as its tab opens it (file-edit.ts); `large` is one the app does not show itself.
// VI: File như tab của nó mở (file-edit.ts); `large` là file app không tự hiện.
// Lines that hold the text searched for; `more` when there were more than are returned.
// VI: Các dòng chứa chữ cần tìm; `more` khi còn nhiều hơn số trả về.
export type FoundLines = { lines: { path: string; line: number; column: number; text: string }[]; more: boolean };

export type OpenedFile = { size: number } & (
   | { kind: 'text'; text: string; endings?: 'lf' | 'crlf' | 'mixed'; version: string; editable: boolean }
   | { kind: 'picture'; data: string }
   | { kind: 'pdf' }
   | { kind: 'large' }
);
// `conflict`: nothing was written, since the file on disk is now `version` ('' when it is gone).
// VI: `conflict`: không ghi gì, vì file trên đĩa giờ là `version` ('' khi file không còn).
export type SavedFile = { version: string; conflict?: boolean };

// What the Source Control panel shows. VI: Những gì panel Source Control hiện.
// A diff as it was read, and which one it is, so a part of it is only staged while it is still the same.
// VI: Một diff lúc đọc, và nó là bản nào, để chỉ stage một phần khi nó vẫn đúng là bản đó.
export type FileDiff = { text: string; version: string; mark: string; undo?: Undoable };
// What a file tab asks again and again: `mark` is the file and the index as they are, `diff` what changed between them.
// VI: Thứ tab file hỏi đi hỏi lại: `mark` là file và index lúc này, `diff` là những gì khác nhau giữa chúng.
export type FileLook = { mark: string; diff: string };
export type LinesAction = 'stage' | 'unstage' | 'discard';

export type CommitRef = { name: string; kind: 'head' | 'branch' | 'remote' | 'tag' };
export type Commit = { hash: string; parents: string[]; author: string; at: number; refs: CommitRef[]; subject: string };
export type Branches = { base: string; main: string; names: string[] };
export type History = { version: string; commits?: Commit[]; more?: boolean };
export type CommitDetails = {
   hash: string;
   parents: string[];
   author: string;
   email: string;
   at: number;
   message: string;
   files: { path: string; from?: string; status: string; added: number; removed: number }[];
};
// The last git operation that can still be undone (undo.ts). VI: Thao tác git gần nhất còn hoàn tác được (undo.ts).
export type Undoable = { kind: 'commit' | 'stage' | 'unstage' | 'discard' | 'pull'; what: string };

export type Change = {
   path: string;
   // A git status letter: M, A, D, R, C, U, or ? for a new file. VI: Chữ trạng thái của git.
   status: string;
   added: number;
   removed: number;
   // The lines of a new file, which git counts only once it is staged. VI: Số dòng của file mới, thứ mà git chỉ đếm sau khi stage.
   lines?: number;
   // Changes when the content does, for the Viewed mark. VI: Đổi khi nội dung đổi, cho dấu Đã xem.
   mark: string;
};

// A branch's pull request as the pane shows it (hosting.ts). VI: Pull request của nhánh như pane hiện (hosting.ts).
export type PullRequestView = {
   hosting: 'github' | 'azure' | 'none';
   pr?: {
      number: number;
      url: string;
      title: string;
      state: 'open' | 'draft' | 'merged' | 'closed';
      // The branch it goes into, its newest commit there, and whether it can be merged. VI: Nhánh đích, commit mới nhất của nó trên đó, và có merge được không.
      base?: string;
      head?: string;
      conflict?: boolean;
      reviews?: Review[];
      checks: { name: string; state: 'success' | 'failure' | 'pending' | 'skipped'; url?: string; rerun?: string; tookMs?: number }[];
   };
   problem?: string;
};
// Who was asked to review, and what they said last. VI: Ai được nhờ duyệt, và lần gần nhất họ nói gì.
export type Review = { who: string; state: 'approved' | 'changes' | 'waiting' };

// The pipelines of an Azure DevOps project and their newest runs (hosting.ts); `more` when older runs may be left.
// VI: Các pipeline của một project Azure DevOps và những lượt chạy mới nhất (hosting.ts); có `more` khi có thể còn lượt cũ hơn.
export type Pipelines = { all: { id: number; name: string }[]; runs: PipelineRun[]; more: boolean };
type RunState = 'success' | 'failure' | 'pending' | 'skipped';
// One run; `pr` when a pull request started it, `project` is what its steps are asked with on Azure DevOps.
// VI: Một lượt chạy; có `pr` khi do pull request khởi chạy, `project` dùng để hỏi các bước của nó trên Azure DevOps.
export type PipelineRun = { id: number; project: string; name: string; number: string; branch: string; pr?: string; state: RunState; at: number; tookMs?: number; url: string };
// A stage, job or step of a run, in the order they run; `since` while it runs, `log` once there is one to read, `ref` what
// its file calls it (Azure DevOps).
// VI: Một stage, job hoặc bước của lượt chạy, theo thứ tự chạy; có `since` trong lúc đang chạy, có `log` khi đã có log để đọc,
// VI: `ref` là tên của nó trong file (Azure DevOps).
export type PipelineStep = { id: string; name: string; kind: 'stage' | 'job' | 'step'; depth: number; state: RunState; tookMs?: number; since?: number; log?: number; ref?: string };
// A job or stage as its file names it, and the keys of those it waits for (workflow-plan.ts).
// VI: Một job hoặc stage như file khai báo, và khoá của những phần mà nó chờ (workflow-plan.ts).
export type PlannedJob = { kind: 'stage' | 'job'; key: string; name: string; needs: string[] };
// What the service says about one failed check: the places it names, and the end of its log (hosting.ts).
// VI: Dịch vụ nói gì về một check lỗi: các chỗ nó nêu, và phần cuối log của nó (hosting.ts).
export type CheckFailure = { places: { path: string; line?: number; text: string }[]; log: string };
// One open thread of review comments, or a comment on the pull request as a whole (no `path`).
// VI: Một chuỗi nhận xét review còn mở, hoặc nhận xét cho cả pull request (không có `path`).
export type ReviewNote = { id: string; who: string; text: string; path?: string; line?: number };

// What the bar of a terminal says about its worktree; `branch` is empty on a detached commit. VI: Những gì thanh của terminal nói về worktree của nó; `branch` trống khi đang ở một commit không có nhánh.
export type GitHead = { branch: string; ahead: number; behind: number; changed: number };
export type SourceStatus = {
   branch: string;
   base: string;
   ahead: number;
   behind: number;
   hasUpstream: boolean;
   staged: Change[];
   unstaged: Change[];
   branchAdded: number;
   branchRemoved: number;
   commits: { hash: string; subject: string }[];
   undo?: Undoable;
   merge?: MergeState;
};
// What git is in the middle of, and the files it could not put together (merge.ts). `other`: files in conflict with nothing in progress,
// as after `git stash pop`. `ours`/`theirs` of a file: whether that side still has it; `mark` changes with the file.
// VI: Git đang làm dở việc gì, và các file nó không tự ghép được (merge.ts). `other`: có file xung đột mà không việc nào dở, như sau
// VI: `git stash pop`. `ours`/`theirs` của một file: bên đó còn file hay không; `mark` đổi theo file.
export type MergeState = {
   kind: 'merge' | 'rebase' | 'cherry-pick' | 'revert' | 'other';
   ours: string;
   theirs: string;
   files: { path: string; ours: boolean; theirs: boolean; mark: string }[];
};
// One file in conflict: its places, or why only the whole file can be chosen. VI: Một file xung đột: các chỗ xung đột, hoặc lý do chỉ chọn được cả file.
export type ConflictView = {
   version: string;
   parts?: { line: number; ours: string; theirs: string }[];
   why?: 'gone' | 'binary' | 'link' | 'big' | 'marks' | 'module';
};
export type ConflictSide = 'ours' | 'theirs' | 'both' | 'done';

// Kept per chat: on disk, in the daemon and in the window. VI: Số bản ghi giữ cho mỗi chat: trên đĩa, trong daemon và trong cửa sổ.
export const MOST_RECORDS = 3000;

// A native chat with a coding agent: what the person and the
// agent said, the tools it ran with their results, the permissions it asked for, and each finished turn.
// VI: Chat native với coding agent: người dùng và agent nói gì,
// VI: tool agent đã chạy cùng kết quả, các lần xin quyền, và từng lượt đã xong.
export type ChatPermissionMode = 'default' | 'acceptEdits' | 'auto' | 'plan' | 'bypassPermissions';
// Reasoning effort as the agent names it: Claude's low…max, or what each Codex model lists.
// VI: Mức effort theo tên agent đặt: low…max của Claude, hoặc mức mà từng model Codex liệt kê.
export type ChatEffort = string;
export type ChatModel = { value: string; label: string; description?: string; efforts?: string[] };
// "Default" with the model it stands for, when known. VI: "Default" kèm model mà nó chỉ, khi đã biết.
export const defaultLabel = (model?: string) => (model ? `Default · ${model}` : 'Default');
// Where a worker's model and effort came from: the command, the chat that started it (its own, or a model of the same
// tier for another agent), or the agent's defaults.
// VI: Model và effort của worker lấy từ đâu: từ lệnh, từ chat mở nó (đúng model đó, hoặc model cùng bậc khi khác agent),
// VI: hay mặc định của agent.
type RunSource = 'chosen' | 'session' | 'tier' | 'default';
export type RunsFrom = { model: RunSource; effort: RunSource };
export type ChatStatus = 'idle' | 'starting' | 'working' | 'waiting' | 'failed';

// The tokens a turn used (DTD-1829): read anew, read from the prompt cache, written to it, and written by the agent.
// VI: Token một lượt đã dùng (DTD-1829): đọc mới, đọc từ prompt cache, ghi vào cache, và agent viết ra.
export type TokenUse = { input: number; cacheRead: number; cacheWrite: number; output: number };
export const tokensOf = (use: TokenUse) => use.input + use.cacheRead + use.cacheWrite + use.output;
// What many turns used together. Only some agents say what a turn costs, so `priced` counts the turns `costUsd` covers.
// VI: Nhiều lượt cộng lại đã dùng bao nhiêu. Chỉ vài agent báo chi phí, nên `priced` đếm số lượt mà `costUsd` bao gồm.
export type Spent = { turns: number; tokens: number; priced: number; costUsd: number };

export type ChatRecord =
   // `task`: the Flowie task it gives the agent, such as DTD-123. VI: `task`: task Flowie mà nó giao cho agent, như DTD-123.
   // `joined`: said while the agent worked, and taken into the turn that ran. VI: `joined`: nói lúc agent đang làm, và vào thẳng lượt đang chạy.
   | { kind: 'user'; id: string; text: string; at: number; attachments?: ChatAttachment[]; joined?: true; task?: string }
   | { kind: 'text'; id: string; text: string; parent?: string; done?: boolean }
   // A step's start and end, stamped by the chat (chat.ts), for "Thought for 2s" and a command's time.
   // VI: Lúc bắt đầu và kết thúc của một bước, do chat ghi (chat.ts), cho "Thought for 2s" và thời gian chạy lệnh.
   | { kind: 'thinking'; id: string; text: string; parent?: string; done?: boolean; startedAt?: number; endedAt?: number }
   | {
        kind: 'tool';
        id: string;
        name: string;
        input: Record<string, unknown>;
        parent?: string;
        result?: string;
        // What an edit did to the file, as the hunks of a unified diff: the numbers of its lines are the file's own.
        // VI: Lần sửa đã làm gì với file, dạng các hunk của unified diff: số dòng là số dòng thật của file.
        patch?: string;
        isError?: boolean;
        done?: boolean;
        startedAt?: number;
        endedAt?: number;
     }
   | {
        kind: 'approval';
        id: string;
        toolName: string;
        input: Record<string, unknown>;
        title?: string;
        description?: string;
        state: 'pending' | 'allowed' | 'denied' | 'cancelled';
        answer?: string;
        reason?: CancelReason;
        // What 'allow-session' lets this agent run without asking until its session ends: this very command, those like it, or any. Left out when that is not known.
        // VI: 'allow-session' cho agent này chạy gì mà không hỏi lại tới hết phiên của nó: đúng lệnh này, các lệnh tương tự, hay lệnh bất kỳ. Không có khi chưa biết chắc.
        lasts?: 'same' | 'like' | 'any';
     }
   | {
        kind: 'turn';
        id: string;
        ms: number;
        use?: TokenUse;
        // An estimate at API prices. VI: Ước tính theo giá API.
        costUsd?: number;
        isError: boolean;
        error?: string;
        // The person pressed Stop before it ended. VI: Người dùng đã bấm Stop trước khi nó kết thúc.
        stopped?: true;
        at: number;
     }
   // `ms`: the turn that this error ended had run so long. VI: `ms`: lượt bị lỗi này kết thúc đã chạy bao lâu.
   | { kind: 'notice'; id: string; text: string; tone: 'info' | 'error'; ms?: number }
   // The chat moved to another agent here; the pane draws a line across it.
   // VI: Chat chuyển sang agent khác tại đây; pane vẽ một vạch ngang ở chỗ đó.
   | { kind: 'switch'; id: string; from: AgentId; to: AgentId; at: number }
   // An orchestration card: a worker this agent started, an update a worker sent, or the task a
   // coordinator gave this agent.
   // VI: Thẻ điều phối: worker mà agent này đã mở, cập nhật worker gửi về, hoặc task mà agent điều
   // VI: phối giao cho agent này.
   | {
        kind: 'orchestration';
        id: string;
        event: 'started' | 'update' | 'task';
        worker: string;
        agent: AgentId;
        text: string;
        at: number;
        worktreeId?: string;
        chatId?: string;
        // What a started worker runs with; an older card has them only when they were chosen.
        // VI: Worker chạy bằng gì; thẻ cũ chỉ có khi chúng được chọn.
        model?: string;
        effort?: ChatEffort;
        from?: RunsFrom;
        // The workers it starts after, by name. VI: Tên các worker mà nó bắt đầu sau.
        waitsFor?: string[];
        // On a card from before 0.42.0: `worker` then names who wrote. VI: Trên thẻ từ trước 0.42.0: khi đó `worker` là tên người viết.
        mail?: string;
     }
   // A line that is no message: the automation that started this run (`automation`). Chats from before 0.42.0 hold other events, whose text is shown.
   // VI: Một dòng không phải tin nhắn: automation đã mở lượt này (`automation`). Chat từ trước 0.42.0 có các loại khác, được hiện bằng chữ của chúng.
   | {
        kind: 'note';
        id: string;
        event: string;
        text: string;
        at: number;
        // The chat went to another worktree here (`moved`); `text` says it in short for a phone that does not know this. `files` are
        // those that went along, 200 at most. VI: Chat sang worktree khác tại đây (`moved`); `text` nói ngắn gọn cho điện thoại chưa
        // VI: biết điều này. `files` là các file đi theo, tối đa 200.
        moved?: { from: string; to: string; keep: ChatMove['keep']; count: number; files?: string[]; back?: true };
     };

export type ChatState = {
   chatId: string;
   worktreeId: string;
   // Where the agent works when that is not the worktree's folder (automations.ts). VI: Nơi agent làm việc khi khác thư mục của worktree (automations.ts).
   folder?: string;
   agent: AgentId;
   status: ChatStatus;
   model: string;
   permissionMode: ChatPermissionMode;
   effort: ChatEffort;
   // The model the agent says its session runs while "Default" is picked: a project's own config can set another than
   // the one the list names. VI: Model agent báo phiên đang chạy khi chọn "Default": config riêng của dự án có thể đặt
   // VI: model khác với model danh sách nêu.
   runs?: string;
   // The model Claude Code named as its newest turn began, by its full id. Apart from `runs`, which also decides the tier of a worker and the label
   // of "Default". VI: Model mà Claude Code nêu khi lượt mới nhất bắt đầu, theo mã đầy đủ. Tách khỏi `runs`, vì `runs` còn quyết định bậc model của
   // VI: worker và nhãn của "Default".
   named?: string;
   turnStartedAt?: number;
   models: ChatModel[];
   // Another agent picked in the model menu, which takes over with the next message.
   // VI: Agent khác được chọn trong menu model, sẽ nhận việc từ tin nhắn tiếp theo.
   switchTo?: AgentId;
   // The other agents this chat can move to, with the models known for each.
   // VI: Các agent khác mà chat có thể chuyển sang, kèm model đã biết của từng agent.
   others: { agent: AgentId; models: ChatModel[] }[];
   // The agent's own session can be continued in a terminal. VI: Phiên của agent có thể tiếp tục trong terminal.
   canFork: boolean;
   commands: string[];
   // `quiet` items come from orchestration and show as cards, not in the queue.
   // VI: Mục `quiet` đến từ điều phối và hiện thành thẻ, không nằm trong hàng đợi.
   queued: { id: string; text: string; quiet?: boolean; attachments?: ChatAttachment[]; task?: string }[];
   // The Flowie tasks given to this chat, and how each stands (chat-tasks.ts). VI: Các task Flowie đã giao cho chat này, và từng task đang ra sao (chat-tasks.ts).
   tasks?: ChatTask[];
   // Background work the agent left running (a test run, a subagent), as Claude Code lists it; absent for
   // agents that do not say. Orchestration (orchestration.ts) treats a worker idle with work here as waiting.
   // VI: Việc nền agent để chạy (một lượt test, một subagent), theo danh sách Claude Code báo; không có với agent
   // VI: không báo. Điều phối (orchestration.ts) coi worker rảnh mà còn việc ở đây là đang chờ.
   background?: { id: string; description: string }[];
   // When Claude's prompt cache for this chat runs out, unless a message is sent before. VI: Lúc prompt cache của Claude cho chat này hết hạn, nếu không gửi tin trước đó.
   cacheUntil?: number;
   // What Claude Code guesses the person says next, offered in the empty message box until a turn starts.
   // VI: Điều Claude Code đoán người dùng sẽ nói tiếp, gợi ý trong ô nhập còn trống cho tới khi một lượt bắt đầu.
   suggestion?: string;
   // How many tokens the agent read at its last step, which is how full its context is; only Claude Code and Codex say. VI: Agent đã đọc bao nhiêu token ở bước gần nhất, tức ngữ cảnh đang đầy tới đâu; chỉ Claude Code và Codex cho biết.
   context?: number;
   // How many lines of each notes book (memory.ts) the agent was given last; missing when none. VI: Agent đã được đưa bao nhiêu dòng của mỗi sổ nhớ (memory.ts) ở lần gần nhất; không có thì bỏ trống.
   notes?: { soul: number; own: number };
   // What this chat's turns used together. VI: Các lượt của chat này cộng lại đã dùng bao nhiêu.
   spent?: Spent;
   // The worktree this chat goes to when its turn ends, and why it could not go there (chat-move.ts). `moving` while it goes: a
   // message sent meanwhile waits. VI: Worktree mà chat sẽ sang khi hết lượt, và vì sao chưa sang được (chat-move.ts). `moving` là
   // VI: đang chuyển: tin gửi lúc này sẽ chờ.
   next?: ChatMove;
   // `held`: a move is still being put back, and no message goes to the agent until it is. VI: `held`: lần chuyển còn đang được trả lại, và chưa
   // VI: tin nào tới agent cho tới khi xong.
   stuck?: { to: string; files?: MoveMisfit[]; made?: MadeBranch; said?: string; held?: true };
   moving?: true;
};

export type MadeBranch = { branch: string; at: string; from: string };
// What happens to the files that are not committed: they go along, are committed first, or all stay. `message` is the commit's.
// `seen` is every file the person was shown: what the chat writes after that, while its turn goes on, was left out by nobody.
// VI: Số phận các file chưa commit: đi theo, được commit trước, hoặc ở lại hết. `message` là tin của commit. `seen` là mọi file người dùng đã
// VI: được xem: thứ chat ghi sau đó, khi lượt còn chạy, chưa được ai bỏ chọn.
// `made`: the branch `to` was made for this move from the branch `from` ('' for none), at the commit `at`; what the turn still commits is
// brought to it. `now`: background work that still runs is not waited for.
// VI: `made`: nhánh ở `to` được tạo cho lần chuyển này từ nhánh `from` ('' nếu không có), tại commit `at`; những gì lượt còn commit thêm được
// VI: mang sang đó. `now`: không chờ việc nền còn chạy.
export type ChatMove = { to: string; keep: 'take' | 'commit' | 'leave'; files: string[]; seen?: string[]; message?: string; made?: MadeBranch; now?: true };
// Why a file cannot go: both sides changed the same place, it has changes there that are not committed, something else has its name there,
// it is no plain file, or it is over 64 MB.
// VI: Vì sao file không đi được: hai bên sửa cùng chỗ, ở đó file đang có thay đổi chưa commit, ở đó thứ khác giữ tên này, nó không phải file
// VI: thường, hoặc trên 64 MB.
export type MoveMisfit = { path: string; why: 'conflict' | 'dirty' | 'taken' | 'kind' | 'big' };
// `mine`: a tool of this chat wrote it, as far as its records say; `others` are the open chats of the same worktree that did.
// VI: `mine`: một công cụ của chat này đã ghi nó, theo những gì chat còn lưu; `others` là các chat đang mở ở cùng worktree đã ghi nó.
export type MoveFile = { path: string; status: string; was?: string; mine: boolean; others: string[] };
// `behind`: its turn is over, and only work it started still runs. VI: `behind`: lượt đã hết, chỉ còn việc nó mở đang chạy.
export type MoveLook = { files: MoveFile[]; busy: boolean; behind?: true; no?: { vi: string; en: string } };
// `waits`: it goes when the turn ends. `misfits`: nothing changed, on either side. VI: `waits`: sẽ sang khi hết lượt. `misfits`: chưa đổi gì ở cả hai bên.
export type MoveDone = { waits?: true; misfits?: MoveMisfit[] };

// `at`: since when it runs, or when its turn ended. VI: `at`: chạy từ lúc nào, hoặc lượt của nó kết thúc lúc nào.
export type ChatTask = { id: string; state: 'queued' | 'working' | 'asks' | 'done' | 'failed' | 'stopped'; at?: number };

export type ChatSnapshot = ChatState & { records: ChatRecord[] };
// Where an event or a snapshot stands in the order one daemon made them (`made` in daemon.ts); absent from a
// daemon older than this. VI: Vị trí của một sự kiện hay snapshot theo thứ tự một daemon tạo ra (`made` trong
// VI: daemon.ts); không có với daemon cũ hơn thay đổi này.
export type ChatOrder = { epoch: string; seq: number };
// A snapshot as the pane gets it. VI: Snapshot như pane nhận.
export type OpenedChat = ChatSnapshot & { order?: ChatOrder };

// A file sent with a chat message, kept by Flowie (attachments.ts). VI: File gửi kèm tin nhắn chat, Flowie giữ (attachments.ts).
export type ChatAttachment = { name: string; mime: string; path: string; size: number };

// Why a request ended without an answer: its chat was closed, Stop was pressed, its turn ended, the
// agent's process ended, Flowie restarted, or the agent withdrew it.
// VI: Vì sao một yêu cầu kết thúc mà không có câu trả lời: chat bị đóng, bấm Stop, lượt của nó kết thúc,
// VI: tiến trình agent kết thúc, Flowie khởi động lại, hoặc agent tự rút lại.
export type CancelReason = 'dismissed' | 'aborted' | 'turnEnded' | 'agentEnded' | 'restarted' | 'superseded';

export type ChatAnswer = {
   decision: 'allow' | 'allow-session' | 'deny';
   message?: string;
   answers?: Record<string, string>;
   // The project chosen on the card of a chat that is in none (flow-ask.ts). VI: Dự án được chọn trên thẻ của một chat không nằm trong dự án nào (flow-ask.ts).
   place?: string;
};

// Phones paired with this computer, as the pane shows them. VI: Điện thoại đã ghép đôi với máy này, như pane hiện.
export type MobileStatus = {
   enabled: boolean;
   // On, but the system's keychain did not let Flowie use its key. VI: Đang bật, nhưng kho khoá của hệ thống chưa cho Flowie dùng khoá.
   paused?: { vi: string; en: string };
   port: number;
   // Whether phones may push and merge; a daemon from before leaves it out. VI: Điện thoại có được push và merge không; daemon bản trước không gửi.
   push?: boolean;
   // Whether a phone may approve a deploy of a flow; left out likewise. VI: Điện thoại có được duyệt deploy của quy trình không; cũng có thể không có.
   deploy?: boolean;
   // Whether phones may stop a program, off until the person allows it. VI: Điện thoại có được dừng chương trình không, tắt cho tới khi người dùng cho phép.
   stop?: boolean;
   endpoints: { url: string; tailscale: boolean }[];
   devices: { id: string; name: string; pairedAt: number; lastSeen?: number; online: boolean }[];
};

// What the app window shows about a Flowie update: the download with its share, or the version ready to
// install (src/updates.ts).
// VI: Những gì cửa sổ app hiện về bản cập nhật Flowie: đang tải và đã được bao nhiêu, hoặc phiên bản đã sẵn sàng
// VI: cài (src/updates.ts).
// `available`: found in Check mode, not downloaded yet. VI: `available`: tìm thấy ở chế độ Check, chưa tải.
// `waits`: the restart waits for this many agents to finish. VI: `waits`: việc khởi động lại đang chờ chừng này agent làm xong.
export type UpdateStatus = { version?: string; percent?: number; ready?: boolean; available?: boolean; waits?: number };
// A diagram of a chat, drawn (src/diagram.ts). VI: Một sơ đồ của chat, đã vẽ (src/diagram.ts).
// The theme's colours for a diagram, each a plain #rrggbb since the page that draws it knows none of the app's variables. `still`:
// nothing in it moves. VI: Màu của theme cho sơ đồ, mỗi màu là #rrggbb vì trang vẽ không biết biến nào của app. `still`: không có gì chuyển động.
export const DIAGRAM_COLOURS = ['background', 'node', 'border', 'line', 'text', 'hot', 'start', 'added', 'working', 'question', 'removed'] as const;
export type DiagramLook = Record<(typeof DIAGRAM_COLOURS)[number], string> & { dark: boolean; still: boolean };
export type Diagram = { svg: string; width: number; height: number };
// Agents in the middle of a turn, and open terminals. VI: Agent đang giữa lượt, và terminal đang mở.
export type Running = { agents: number; terminals: number };
// An answer about updates for the person, in both languages; `restart` asks Restart or Later.
// VI: Câu trả lời về cập nhật cho người dùng, bằng hai ngôn ngữ; `restart` hỏi Khởi động lại hay Để sau.
export type UpdateNotice = {
   title: { vi: string; en: string };
   detail?: { vi: string; en: string };
   restart?: boolean;
   // What the restart would stop, when something runs. VI: Lần khởi động lại sẽ dừng những gì, khi có gì đang chạy.
   running?: Running;
};
