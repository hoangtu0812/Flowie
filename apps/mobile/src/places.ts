// The rules the phone uses to read a computer's home, kept free of React Native so scripts/check-places.mjs can test them in
// Node: which desks the first screen shows and with which tiles, who works for whom, what a screen is called and what lies
// beside it, and whether a computer is too old.
// VI: Các quy tắc điện thoại dùng để đọc trang chính của máy, không phụ thuộc React Native để scripts/check-places.mjs kiểm thử
// VI: được bằng Node: màn đầu tiên hiện những bàn nào với những ô nào, ai làm việc cho ai, một màn tên gì và cạnh nó là gì, và
// VI: một máy có quá cũ không.
import { say } from './flows.ts';
import type { HomeView, NeedItem, OverviewTab, OverviewWorktree, PhoneAttachment, PhoneFolder, PhoneProject, PhoneRoom, PhoneSession, PhoneTaskColumn, ResultItem } from './protocol';
import type { Route, Tab } from './store';
import { many, t, w } from './words.ts';

// A live terminal whose agent the daemon follows shows that agent's state.
// VI: Terminal còn sống có agent được daemon theo dõi thì hiện trạng thái của agent.
const AGENT_STATUS: Record<string, string> = { blocked: 'waiting', working: 'working', failed: 'failed', done: 'done' };
export const withAgentState = (tab: OverviewTab): OverviewTab =>
   tab.kind === 'terminal' && tab.status === 'running' && tab.agentState && AGENT_STATUS[tab.agentState]
      ? { ...tab, status: AGENT_STATUS[tab.agentState] }
      : tab;

// The computer lists its shared desk (Developer mode) beside the worktrees under this id.
// VI: Máy tính liệt kê Bàn chung cạnh các worktree dưới id này.
export const DESK = 'desk';
// A worktree's id is its repository's, `::` and its folder. VI: Id của worktree gồm id của repository, `::` và thư mục của nó.
export const repoOf = (worktreeId: string) => worktreeId.split('::')[0];

// What an agent is doing, as its chat's last line says it. VI: Agent đang làm gì, như dòng cuối trong chat của nó cho biết.
export type Mood = 'idle' | 'thinking' | 'working' | 'waiting' | 'done' | 'failed';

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
// holds, for "Changed N files +x −y" under a turn: Claude's and Antigravity's Edit, MultiEdit and Write,
// and Codex's Patch (its changes carry a unified diff, or the whole text of an added or deleted file). A Write
// counts every line as added, since the old text is not in the record.
// VI: Các file mà một lệnh gọi tool đã xong thay đổi, kèm số dòng thêm và bớt, đọc từ dữ liệu chat đã có, cho dòng
// VI: "Changed N files +x −y" dưới một lượt: Edit, MultiEdit và Write của Claude và Antigravity, và Patch của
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

// A chat's state on its card: a chat that rests after a turn reads as that turn's end (done or
// failed), while a running, waiting or starting chat keeps its live state.
// VI: Trạng thái của chat trên thẻ của nó: chat đang nghỉ sau một lượt được đọc theo kết thúc của lượt đó (xong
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
         return [t('Reading'), t('Read'), base(str(input.file_path))];
      case 'Edit':
      case 'MultiEdit':
      case 'NotebookEdit':
         return [t('Editing'), t('Edited'), base(str(input.file_path ?? input.notebook_path))];
      case 'Write':
         return [t('Writing'), t('Wrote'), base(str(input.file_path))];
      case 'Bash':
      case 'PowerShell':
         return [t('Running'), t('Ran'), str(input.command)];
      case 'Grep':
         return [t('Searching'), t('Searched'), str(input.pattern)];
      case 'Glob':
         return [t('Listing'), t('Listed'), str(input.pattern)];
      case 'WebFetch':
         return [t('Fetching'), t('Fetched'), str(input.url)];
      case 'WebSearch':
         return [t('Searching the web for'), t('Searched the web for'), str(input.query)];
      case 'TodoWrite':
      case 'TaskCreate':
      case 'TaskUpdate':
         return [t('Updating the to-do list'), t('Updated the to-do list'), ''];
      case 'Patch':
         return [t('Editing'), t('Edited'), ''];
      case 'AskUserQuestion':
         return [t('Asking you'), t('Asked you'), ''];
      case 'ExitPlanMode':
         return [t('Proposing a plan'), t('Proposed a plan'), ''];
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
   Read: [w('read'), 'file'],
   Edit: [w('edited'), 'file'],
   MultiEdit: [w('edited'), 'file'],
   NotebookEdit: [w('edited'), 'file'],
   Write: [w('edited'), 'file'],
   Patch: [w('edited'), 'file'],
   Bash: [w('ran'), 'command'],
   PowerShell: [w('ran'), 'command'],
   WebFetch: [w('read'), 'web page'],
   Grep: [w('made'), 'search'],
   Glob: [w('made'), 'search'],
   WebSearch: [w('made'), 'search'],
};
export function stepsLabel(tools: { name: string; input: { [key: string]: unknown } }[]) {
   const groups = new Map<string, Set<string>>();
   tools.forEach(({ name, input }, index) => {
      const words = STEP_WORDS[name] ?? [w('used'), 'tool'];
      const key = words.join('|');
      // The same file touched twice is one file. VI: Cùng một file chạm hai lần chỉ là một file.
      const path = words[1] === 'file' ? str(input.file_path ?? input.notebook_path) : '';
      groups.set(key, (groups.get(key) ?? new Set()).add(path || `#${index}`));
   });
   const label = [...groups]
      .map(([key, those]) => {
         const [verb, thing] = key.split('|');
         return `${t(verb)} ${many(those.size, thing)}`;
      })
      .join(', ');
   return label.charAt(0).toUpperCase() + label.slice(1);
}

export const isEdit = (tool: string) => ['Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'Patch'].includes(tool);
// Tools whose question is written here; any other may bring its own title. VI: Các tool có câu hỏi viết sẵn ở đây; tool khác có thể mang tiêu đề riêng.
export const hasOwnTitle = (tool: string) => isCommand(tool) || tool === 'ExitPlanMode' || isEdit(tool);
// The question a permission asks, on its card and its sheet. VI: Câu hỏi của một yêu cầu cấp quyền, trên thẻ và trên bảng.
export function askTitle(tool: string, target: string) {
   if (isCommand(tool)) return t('Run this command?');
   if (tool === 'ExitPlanMode') return t('Start this plan?');
   if (isEdit(tool)) return t('Edit {0}?', base(target) || t('file'));
   return t('Use {0}?', tool);
}

// The card that asks in which project of the computer a flow runs (DTD-2359); nothing for a computer that sends no list
// (0.54.0 and older). VI: Thẻ hỏi quy trình chạy trong dự án nào của máy tính (DTD-2359); không có gì với máy tính không gửi danh sách
// VI: (từ 0.54.0 về trước).
export function flowChoice(input: { [key: string]: unknown }) {
   if (!Array.isArray(input.projects)) return undefined;
   const [task, title] = [str(input.task), str(input.title)];
   return { task, title, flow: str(input.flow), projects: input.projects as { id: string; name: string }[], unread: !title && /^[A-Z][A-Z0-9]{1,9}-\d{1,6}$/.test(task) };
}

// What a request asks, in one line of a list, and who asks: the chat's own name when the computer lists it.
// VI: Một yêu cầu hỏi gì, trên một dòng của danh sách, và ai hỏi: tên của chat khi máy tính có liệt kê nó.
export function needLine(need: NeedItem, view?: Pick<HomeView, 'worktrees' | 'running'>): { title: string; text: string } {
   if (need.kind === 'terminal') return { title: need.worktree, text: need.detail ? `Terminal · ${need.detail}` : t('Terminal agent needs approval') };
   if (need.kind === 'flow') return { title: need.task, text: say(need.detail) };
   const tab = view?.worktrees.flatMap(({ tabs }) => tabs).find(({ chatId }) => chatId === need.chatId);
   const title =
      (tab && tabTitle(tab)) ||
      view?.running?.find(({ chatId }) => chatId === need.chatId)?.title ||
      need.worktree;
   if (need.choose) return { title, text: t('Choose a project for the flow') };
   if (need.tool === 'AskUserQuestion') return { title, text: t('Has a question') };
   if (need.tool === 'ExitPlanMode') return { title, text: t('Review its plan') };
   if (isCommand(need.tool)) return { title, text: t('Run: {0}', need.detail) };
   if (isEdit(need.tool)) return { title, text: t('Edit {0}', base(need.detail)) };
   return { title, text: t('Use {0}', need.tool) };
}

// The requests to tell now, and those held back because their computer is in use: those are told once it is left, if they
// still wait then. VI: Các yêu cầu cần báo ngay, và những yêu cầu được giữ lại vì máy tính đang được dùng: chúng được báo khi
// VI: người dùng rời máy, nếu lúc đó vẫn còn chờ.
export function toTell(before: NeedItem[], after: NeedItem[], held: ReadonlySet<string>, inUse: boolean, needKey: (need: NeedItem) => string) {
   const known = new Set(before.map(needKey));
   const fresh = after.filter((need) => !known.has(needKey(need)) || held.has(needKey(need)));
   return inUse ? { tell: [], held: new Set(fresh.map(needKey)) } : { tell: fresh, held: new Set<string>() };
}

// Only a web or an email address opens from words an agent wrote, so they can never start another app, a call or
// a file. VI: Chỉ địa chỉ web hoặc email mở được từ chữ do agent viết, để chúng không bao giờ mở app khác, gọi điện
// VI: hay mở file.
export const safeLink = (link?: string) => (link && /^(https?:\/\/|mailto:)[^\s]+$/i.test(link) ? link : undefined);

// What a terminal's output shows as tappable: a web address, or a path to a file (with a folder, and `:line:column`
// or `:line-line` if printed). VI: Những gì trong output terminal chạm được: địa chỉ web, hoặc đường dẫn file (có thư mục, kèm
// VI: `:dòng:cột` hoặc `:dòng-dòng` nếu có in).
const WEB = /https?:\/\/[^\s<>"'`|]*[^\s<>"'`|.,;:!?)\]}]/.source;
const FOLDER = /(?:[\w.@-]+[\/\\])/.source;
const NAME = /[\w.@-]*\.[A-Za-z]\w{0,7}(?::\d+(?:[:-]\d+)?)?/.source;
export const TERM_LINK = new RegExp(`${WEB}|${/(?:[A-Za-z]:[\/\\]|\.{0,2}[\/\\])?/.source}${FOLDER}+${NAME}`);
// An address of the computer itself, which the phone cannot open. VI: Địa chỉ của chính máy tính, điện thoại không mở được.
export const isLocalAddress = (link: string) => /^https?:\/\/(localhost|127\.\d+\.\d+\.\d+|0\.0\.0\.0|\[::1?\])(?=[:\/?#]|$)/i.test(link);

// Nobody should allow what they cannot read whole. A request in a list or a notification is whole only for a command, whose
// words are all of it, and only below DETAIL, where the computer cuts them; an edit comes with just the file's name. Allow
// and Deny stand on a notification only then. VI: Không ai nên cho phép điều chưa đọc được trọn vẹn. Yêu cầu trong danh sách
// VI: hay thông báo chỉ trọn vẹn khi là một lệnh, vì chữ của nó là toàn bộ nội dung, và chỉ khi ngắn hơn DETAIL, mức máy tính
// VI: bắt đầu cắt bớt; yêu cầu sửa file chỉ kèm tên file. Chỉ khi đó Allow và Deny mới được đặt trên thông báo.
export const DETAIL = 400;
export const isCut = (detail: string) => detail.length >= DETAIL;
export const isWhole = (tool: string, detail: string) => isCommand(tool) && !!detail && !isCut(detail);
// A command short enough to be read whole on the first screen, so it may be allowed there. VI: Lệnh đủ ngắn để đọc trọn trên màn đầu tiên, nên được cho phép ngay tại đó.
export const canAnswerInList = (need: NeedItem) => need.kind === 'approval' && isWhole(need.tool, need.detail) && need.detail.length <= 120 && need.detail.split('\n').length <= 3;
export const canAnswerFromNotification = (need: NeedItem, locked: boolean) => need.kind === 'approval' && !locked && isWhole(need.tool, need.detail);

// The buttons of a question, which do nothing once the app is locked: a question stands over the lock screen, and whoever holds the phone could
// press them. VI: Các nút của một hộp thoại hỏi, không làm gì khi app đã khoá: hộp thoại đứng trên màn khoá, nên ai cầm máy cũng bấm được.
export const unlessLocked = <B extends { onPress?: () => void }>(buttons: B[], locked: () => boolean): B[] =>
   buttons.map((button) => ({ ...button, onPress: () => void (locked() || button.onPress?.()) }));

// All of what a permission request would do, in the parts the card shows: what is taken out, what is put in, and the rest.
// A tool with no form of its own shows its whole input. VI: Toàn bộ việc mà một yêu cầu cấp quyền sẽ làm, theo các phần thẻ
// VI: hiện: phần bị bỏ, phần thêm vào, và phần còn lại. Tool không có dạng riêng thì hiện toàn bộ input.
export type AskPart = { kind: 'plain' | 'add' | 'del'; text: string };
export function askParts(tool: string, input: { [key: string]: unknown }, description = ''): AskPart[] {
   const part = (kind: AskPart['kind'], text: unknown): AskPart[] => (typeof text === 'string' && text ? [{ kind, text }] : []);
   const swap = (edit: { old_string?: unknown; new_string?: unknown }) => [...part('del', edit.old_string), ...part('add', edit.new_string)];
   const path = part('plain', input.file_path ?? input.notebook_path);
   if (isCommand(tool)) return [...part('plain', input.command), ...part('plain', description)];
   if (tool === 'Edit') return [...path, ...swap(input)];
   if (tool === 'MultiEdit' && Array.isArray(input.edits)) return [...path, ...(input.edits as object[]).flatMap(swap)];
   if (tool === 'Write') return [...path, ...part('add', input.content)];
   if (tool === 'Patch' && Array.isArray(input.changes)) {
      return (input.changes as { path?: unknown; diff?: unknown }[]).flatMap((change) => [...part('plain', change.path), ...part('plain', change.diff)]);
   }
   const rest = Object.keys(input).length ? JSON.stringify(input, null, 2) : '';
   return [...part('plain', description), ...part('plain', rest)];
}

// The drafts worth keeping when the app closes: the newest ones that fit the phone's safe store together, each whole.
// Changing a draft puts it last, so the last ones are the newest.
// VI: Các bản nháp cần giữ khi app đóng: những bản mới nhất cùng vừa kho an toàn của máy, mỗi bản giữ trọn vẹn. Sửa một bản
// VI: nháp thì nó xuống cuối, nên các bản cuối là mới nhất.
const MOST_DRAFT_WORDS = 20_000;
export function draftsToKeep(drafts: Record<string, { text: string } | undefined>): Record<string, string> {
   const kept: [string, string][] = [];
   let room = MOST_DRAFT_WORDS;
   for (const [key, draft] of Object.entries(drafts).reverse()) {
      if (!draft?.text.trim() || draft.text.length > room) continue;
      room -= draft.text.length;
      kept.unshift([key, draft.text]);
   }
   return Object.fromEntries(kept);
}

// Where a panel comes to rest when the finger lets go of it. Places are parts of the screen's height: 0 is a tall panel in
// full, `rest` the same panel lowered (0 for one that has no lower stop), 1 off the screen. `speed` is the finger's, down
// being positive. A fast drag goes one stop that way; a slow one goes to the nearest, and well under the last stop it closes.
// VI: Bảng dừng ở đâu khi ngón tay thả ra. Vị trí là phần của chiều cao màn hình: 0 là bảng cao hiện đủ, `rest` là chính bảng
// VI: đó khi hạ xuống (0 với bảng không có nấc thấp), 1 là ngoài màn hình. `speed` là tốc độ ngón tay, xuống là dương. Kéo
// VI: nhanh thì đi một nấc theo hướng đó; kéo chậm thì về nấc gần nhất, và thấp hơn hẳn nấc cuối thì đóng.
export function settle(at: number, speed: number, rest: number, tall: boolean): 'tall' | 'low' | 'closed' {
   if (speed < -0.6) return 'tall';
   if (speed > 0.6) return tall && rest ? 'low' : 'closed';
   if (at > rest + 0.11) return 'closed';
   return at < rest / 2 ? 'tall' : 'low';
}

// The images in the link MainActivity makes of a share (plugins/with-shared-images.js), or undefined for another link.
// VI: Các ảnh trong link mà MainActivity tạo ra từ một lần chia sẻ (plugins/with-shared-images.js), hoặc undefined với link khác.
export function sharedImages(link: string) {
   if (!link.startsWith('flowie://share?')) return undefined;
   return [...link.matchAll(/[?&]uri=([^&]*)/g)].map(([, uri]) => decodeURIComponent(uri));
}

// Whether the phone can send a message again as it was: its images are on the computer and go by their reference, but a file
// of another kind can only be sent from the computer.
// VI: Điện thoại có gửi lại được nguyên vẹn một tin không: ảnh của tin nằm trên máy tính và được gửi bằng mã tham chiếu, còn
// VI: file loại khác thì chỉ gửi được từ máy tính.
export const canResend = ({ attachments = [] }: { attachments?: PhoneAttachment[] }) =>
   attachments.every(({ mime, ref }) => !!ref && /^image\/(png|jpeg|gif|webp)$/.test(mime));

// Something saved earlier, or undefined when it is missing, damaged or not of the kind expected: the app must still open.
// VI: Một thứ đã lưu trước đó, hoặc undefined khi không có, bị hỏng hay sai loại: app vẫn phải mở được.
export function parsed<T>(text: string | null | undefined, isList = false): T | undefined {
   try {
      const value: unknown = JSON.parse(text ?? '');
      return typeof value === 'object' && value !== null && Array.isArray(value) === isList ? (value as T) : undefined;
   } catch {
      return undefined;
   }
}

// ---- The desks and what is on them. VI: Các bàn và những gì trên đó.

// How urgent a state is, as a row draws it. VI: Mức cấp bách của một trạng thái, theo cách một dòng vẽ nó.
export type Group = 'waiting' | 'working' | 'failed' | 'done' | 'idle';
export const groupOf = (state: string): Group =>
   state === 'waiting' ? 'waiting' : ['working', 'thinking', 'starting'].includes(state) ? 'working' : state === 'failed' ? 'failed' : state === 'done' ? 'done' : 'idle';

// How long something has run, short enough for a row: "14s", "4m", "1h 3m".
// VI: Một việc đã chạy bao lâu, đủ ngắn cho một dòng: "14s", "4m", "1h 3m".
export function ranFor(ms: number) {
   const seconds = Math.max(0, Math.floor(ms / 1000));
   const minutes = Math.floor(seconds / 60);
   return minutes >= 60 ? t('{0}h {1}m', Math.floor(minutes / 60), minutes % 60) : minutes ? t('{0}m', minutes) : t('{0}s', seconds);
}

// What each chat of a computer last said, from the turns Activity keeps. VI: Câu cuối của từng chat trên một máy, từ các lượt Activity giữ.
export const lastWords = (earlier: ResultItem[] = []) => new Map([...earlier].reverse().map((result) => [result.chatId, result]));

// A place in words. A repository's own folder has its name. VI: Tên một nơi. Thư mục của chính repository thì trùng tên với nó.
export const placeName = (tree: OverviewWorktree) => (tree.id === DESK ? tree.name : [...new Set([tree.repo, tree.branch || tree.name])].filter(Boolean).join(' · '));

// One tab of the computer as the phone shows it, on a card or in a row: `route` is what a tap shows, `state` and `at` how it
// stands, `last` what a chat said last, `branch` and `pr` where it works on a desk that holds several branches. `crew` are the chats that work for it, each followed by those that work for that one, `depth`
// deeper; `of` is who gave a worker its work, `waitsFor` the workers it starts after, `running` whether it can still be stopped, and
// `startedAt` and `doneAt` how long it worked. `near` is another agent at work in the same folder while this one is.
// VI: Một tab của máy tính theo cách điện thoại hiện, trên thẻ hoặc trong một dòng: `route` là thứ hiện ra khi chạm, `state` và `at` là
// VI: tình trạng, `last` là câu cuối của chat, `branch` và `pr` là nơi nó làm việc, trên bàn chứa nhiều nhánh. `crew` là các chat đang làm việc cho nó, sau mỗi chat là các chat làm việc cho chính chat đó,
// VI: sâu hơn theo `depth`; `of` là ai giao việc cho worker, `waitsFor` là các worker mà nó bắt đầu sau, `running` là còn dừng được không,
// VI: còn `startedAt` và `doneAt` cho biết nó làm bao lâu. `near` là một agent khác đang làm trong cùng thư mục lúc agent này cũng đang làm.
export type Row = {
   key: string;
   kind: OverviewTab['kind'];
   route: Tab;
   title: string;
   place: string;
   state: string;
   at?: number;
   chatId?: string;
   agent?: string;
   last?: string;
   branch?: string;
   pr?: OverviewWorktree['pr'];
   tree?: string;
   tab?: OverviewTab;
   crew: Row[];
   of?: string;
   waitsFor?: string[];
   depth?: number;
   running?: boolean;
   startedAt?: number;
   doneAt?: number;
   near?: { chatId?: string; title: string };
};
// `cards` are the tiles of a desk in the computer's order, `more` its tabs that are not in a tile; `shown` is the desk on the
// computer's own screen and `front` the tile in front there. A desk is a project's when the computer has such desks, and then `repos` are
// its repositories; otherwise it is one worktree's, and `note` and `pr` tell which. `tiled`: the computer told the desk's tiles.
// VI: `cards` là các ô của bàn theo thứ tự trên máy tính, `more` là các tab không nằm trong ô; `shown` là bàn đang hiện trên màn hình
// VI: máy tính và `front` là ô đang ở trước tại đó. Bàn là của một dự án khi máy tính có bàn như vậy, và khi đó `repos` là các repository
// VI: của dự án; không thì bàn là của một worktree, và `note` với `pr` cho biết đó là worktree nào. `tiled`: máy tính đã báo các ô của bàn.
export type Desk = { id: string; name: string; note: string; pr?: OverviewWorktree['pr']; repos?: PhoneProject['repos']; shown: boolean; front?: string; tiled: boolean; cards: Row[]; more: Row[] };

// What a tab is called: its own name, else its agent's or its kind. Tabs of one place that would read the same are numbered, and
// a tab keeps its number when another one closes, so what is on screen never changes its name.
// VI: Tên của một tab: tên riêng, không có thì tên agent hoặc loại của nó. Các tab cùng một nơi mà đọc giống nhau thì được đánh số,
// VI: và tab giữ số của mình khi tab khác đóng, để thứ đang xem không bao giờ đổi tên.
const numbers = new Map<string, number>();
export function tabName({ tabs }: Pick<OverviewWorktree, 'tabs'>, tab: OverviewTab) {
   const nameOf = (one: OverviewTab) => (one.kind === 'terminal' ? one.label || t('Terminal') : one.kind === 'chat' ? (tabTitle(one) ?? AGENT_NAMES[one.agent ?? ''] ?? t('Chat')) : one.kind === 'git' ? t('Git') : one.label || t('Tab'));
   const name = nameOf(tab);
   const twins = tabs.filter((one) => (one.kind === 'terminal' ? one.ptyId : one.kind !== 'chat' || one.chatId) && nameOf(one) === name).map(({ id }) => `${id}:${name}`);
   const taken = new Set(twins.map((key) => numbers.get(key)));
   for (const key of twins) {
      if (numbers.has(key)) continue;
      let free = 1;
      while (taken.has(free)) free += 1;
      taken.add(free);
      numbers.set(key, free);
   }
   const number = numbers.get(`${tab.id}:${name}`) ?? 1;
   return number > 1 ? `${name} ${number}` : name;
}

// What a tab opens on the phone, or nothing for a terminal that never started. VI: Một tab mở ra gì trên điện thoại, hoặc không gì cả với terminal chưa từng chạy.
function routeOf(hostId: string, tree: OverviewWorktree, tab: OverviewTab): Tab | undefined {
   const at = { hostId, worktreeId: tree.id };
   if (tab.kind === 'chat') return tab.chatId ? { name: 'session', ...at, tabId: tab.chatId } : undefined;
   if (tab.kind === 'terminal') return tab.ptyId ? { name: 'terminal', hostId, ptyId: tab.ptyId, title: placeName(tree) } : undefined;
   if (tab.kind === 'git') return { name: 'changes', ...at };
   if (tab.kind === 'diff' && tab.path) return { name: 'diff', ...at, file: { path: tab.path, status: '', added: 0, removed: 0 }, staged: !!tab.staged, commit: tab.commit };
   if (tab.kind === 'file' && tab.path) return { name: 'file', ...at, path: tab.path };
   return { name: 'tile', ...at, tabId: tab.id };
}

// The open chat that gave a chat its work, followed up to the first of them, as the first screen shows them all under that one.
// VI: Chat đang mở đã giao việc cho một chat, lần lên tới chat đầu tiên, vì màn đầu tiên hiện tất cả dưới chat đó.
export function leadOf(view: HomeView | undefined, chatId?: string): { worktreeId: string; tabId: string } | undefined {
   const isOpen = (id: string) => view?.worktrees.find(({ tabs }) => tabs.some((tab) => tab.chatId === id));
   let lead: { worktreeId: string; tabId: string } | undefined;
   const seen = new Set([chatId]);
   for (let at = view?.workers?.[chatId ?? '']?.chatId; at && !seen.has(at); at = view?.workers?.[at]?.chatId) {
      seen.add(at);
      const tree = isOpen(at);
      if (!tree) break;
      lead = { worktreeId: tree.id, tabId: at };
   }
   return lead;
}

// Tabs that are in no tile: what waits or works first, itself or through its workers, then what ended a turn lately.
// VI: Các tab không nằm trong ô: thứ đang chờ hoặc đang làm việc đứng trước, tính cả worker của nó, rồi tới thứ vừa xong một lượt.
const RANK: Record<Group, number> = { waiting: 0, working: 1, failed: 2, done: 2, idle: 3 };
const stateOf = (row: Row) => [row, ...row.crew].map(({ state }) => groupOf(state)).sort((one, other) => RANK[one] - RANK[other])[0];
export const worksOf = (rows: Row[]) => rows.filter((row) => stateOf(row) === 'working').length;

// What each desk holds. Where the computer has a desk for each project, those are its desks: a tab belongs to the one that shows it, whatever
// project it works in, and one that no desk names yet stands on the desk of its repository, or else on the shared one, so none is ever lost. A
// computer from before that has a desk for each worktree.
// VI: Mỗi bàn chứa gì. Khi máy tính có bàn cho từng dự án thì đó là các bàn: tab thuộc về bàn đang hiện nó, dù nó làm việc ở dự án nào, và tab
// VI: chưa bàn nào nêu thì đứng ở bàn của repository chứa nó, không có thì ở Bàn chung, để không tab nào bị mất. Máy tính bản trước thì mỗi
// VI: worktree một bàn.
type Held = Omit<Desk, 'shown' | 'tiled' | 'cards' | 'more'> & { tiles?: string[]; tabs: [OverviewWorktree, OverviewTab][] };
function heldBy({ worktrees, projects }: Pick<HomeView, 'worktrees' | 'projects'>): Held[] {
   const shared = (): Held => ({ id: DESK, name: t('Shared desk'), note: '', tabs: [] });
   if (!projects) {
      return worktrees.map((tree) => ({ ...(tree.id === DESK ? shared() : { id: tree.id, name: tree.repo || tree.name, note: tree.branch || tree.name }), pr: tree.pr, front: tree.front, tiles: tree.tiles, tabs: tree.tabs.map((tab) => [tree, tab]) }));
   }
   const left = new Map(worktrees.flatMap((tree) => tree.tabs.map((tab): [string, [OverviewWorktree, OverviewTab]] => [tab.id, [tree, tab]])));
   const desks = projects.map(({ id, name, repos, tabs, tiles, front }): Held => {
      const own = tabs.flatMap((tab) => {
         const one = left.get(tab);
         left.delete(tab);
         return one ? [one] : [];
      });
      return { ...(id === DESK ? shared() : { id, name, note: '' }), repos, front, tiles, tabs: own };
   });
   if (!desks.some(({ id }) => id === DESK)) desks.unshift({ ...shared(), repos: [] });
   for (const one of left.values()) (desks.find(({ repos }) => repos?.some(({ id }) => id === repoOf(one[0].id))) ?? desks.find(({ id }) => id === DESK))!.tabs.push(one);
   return desks;
}

// Where a tab works, on a desk of a project: its branch, after its repository's name where the desk has several or the tab works in another
// project. VI: Tab làm việc ở đâu, trên bàn của một dự án: nhánh của nó, đứng sau tên repository khi bàn có nhiều repository hoặc tab làm việc ở dự
// VI: án khác.
export function branchWords(tree: OverviewWorktree, { id, repos }: Pick<Desk, 'id' | 'repos'>): string | undefined {
   if (!repos || (tree.id === DESK && id === DESK)) return undefined;
   if (tree.id === DESK) return t('Shared desk');
   const isOwn = repos.some((repo) => repo.id === repoOf(tree.id));
   return [(repos.length > 1 || !isOwn) && tree.repo, tree.gone ? t('folder gone') : tree.branch || tree.name].filter(Boolean).join(' · ');
}

// A PM that was written to, or has something under way or waiting for the person. VI: PM đã từng được nhắn, hoặc có việc đang làm hay đang chờ người dùng.
export const isUsed = ({ pm, plans, jobs }: Pick<PhoneRoom, 'pm' | 'plans' | 'jobs'>) => pm.state !== 'new' || !!plans.length || !!jobs.length;
const usesPm = ({ rooms }: HomeView, { id, repos }: Pick<Desk, 'id' | 'repos'>) => !!rooms?.some((room) => isUsed(room) && (room.desk === id || repos?.some((repo) => repo.id === repoOf(room.desk))));
// The project a PM's room belongs to, by name. VI: Tên dự án mà phòng PM thuộc về.
export const roomName = (view: HomeView | undefined, desk: string) =>
   view?.projects?.find(({ id, repos }) => id === desk || repos.some((repo) => repo.id === repoOf(desk)))?.name ?? view?.worktrees.find(({ id }) => id === desk)?.repo ?? '';

// The desks of one computer: the one on its screen first, then the shared desk, then the others in the computer's order, each only
// when something is open on it or its PM is in use. With nothing open anywhere there is still one, empty, so the first screen always has a place to
// start from. An older computer, which does not tell its tiles, shows every open tab as one.
// VI: Các bàn của một máy: bàn đang hiện trên màn hình của nó trước, rồi Bàn chung, rồi các bàn khác theo thứ tự của máy, mỗi bàn chỉ có mặt
// VI: khi có thứ đang mở hoặc PM của nó đang được dùng. Khi không có gì mở ở đâu cả thì vẫn có một bàn trống, để màn đầu tiên luôn có chỗ bắt đầu. Máy đời cũ, vốn
// VI: không báo các ô của mình, thì mỗi tab đang mở là một ô.
export function desksOf(hostId: string, view: HomeView, said: Map<string, ResultItem> = new Map()): Desk[] {
   const rows = new Map<string, Row[]>();
   const chats = new Map<string, Row>();
   const held = heldBy(view);
   for (const desk of held) {
      const together = { tabs: desk.tabs.map(([, tab]) => tab) };
      const own = desk.tabs.flatMap(([tree, tab]): Row[] => {
         const route = routeOf(hostId, tree, tab);
         if (!route) return [];
         const last = said.get(tab.chatId ?? '');
         const from = view.workers?.[tab.chatId ?? ''];
         const row: Row = {
            key: 'tab:' + tab.id,
            kind: tab.kind,
            route,
            title: tabName(together, tab),
            place: placeName(tree),
            branch: branchWords(tree, desk),
            pr: desk.repos && tree.pr,
            // The turns of workers are not among the results a computer sends; it says itself which are done.
            // VI: Lượt của worker không nằm trong các kết quả máy tính gửi; máy tính tự báo worker nào đã xong.
            state: tab.kind === 'chat' ? chatState(tab.status, last ?? (from?.done ? { failed: false } : undefined)) : withAgentState(tab).status,
            at: last?.at,
            chatId: tab.chatId,
            agent: tab.agent,
            last: tab.last ?? last?.text,
            tree: tree.id,
            tab,
            crew: [],
            of: from?.coordinator,
            waitsFor: from?.waitsFor,
            running: from?.running,
            startedAt: from?.startedAt,
            doneAt: from?.doneAt,
         };
         if (tab.chatId) chats.set(tab.chatId, row);
         return [row];
      });
      rows.set(desk.id, own);
   }
   // Two at work in one folder can write over each other. A worker and the one that gave it work are no surprise to each other. VI: Hai bên cùng làm trong một
   // VI: thư mục có thể ghi đè lên nhau. Worker và nơi giao việc cho nó thì không bất ngờ về nhau.
   if (view.projects) {
      const busy = [...rows.values()].flat().filter((row) => row.tree !== DESK && (row.chatId || row.agent) && ['working', 'waiting'].includes(groupOf(row.state)));
      const gave = (one: Row, other: Row) => !!one.chatId && view.workers?.[other.chatId ?? '']?.chatId === one.chatId;
      for (const row of busy) {
         const near = busy.find((other) => other !== row && other.tree === row.tree && !gave(row, other) && !gave(other, row));
         if (near) row.near = { chatId: near.chatId, title: near.title };
      }
   }
   const giver = (chatId?: string) => chats.get(view.workers?.[chatId ?? '']?.chatId ?? '');
   const under = (lead: Row, depth = 0): Row[] =>
      [...chats.values()]
         .filter((row) => row !== lead && giver(row.chatId) === lead)
         .sort((one, other) => (one.startedAt ?? 0) - (other.startedAt ?? 0))
         .flatMap((row) => [Object.assign(row, { depth }), ...under(row, depth + 1)]);
   for (const row of chats.values()) if (!giver(row.chatId)) row.crew = under(row);
   const crew = new Set([...chats.values()].flatMap((row) => row.crew));
   const shown = view.desks?.shown;
   const desk = ({ tiles: order = [], tabs: _, ...about }: Held): Desk => {
      const own = (rows.get(about.id) ?? []).filter((row) => !crew.has(row));
      const tiles = order.flatMap((tile) => own.find(({ tab }) => tab?.id === tile) ?? []);
      const cards = tiles.length ? tiles : own;
      return {
         ...about,
         shown: about.id === shown,
         tiled: !!tiles.length,
         cards,
         more: own.filter((row) => !cards.includes(row)).sort((one, other) => RANK[stateOf(one)] - RANK[stateOf(other)] || (other.at ?? 0) - (one.at ?? 0)),
      };
   };
   const every = held.map(desk);
   const all = every.filter((one) => one.cards.length || usesPm(view, one));
   // With nothing open anywhere, one empty desk stands for the place to begin. VI: Khi chưa mở gì ở đâu, một bàn trống là chỗ để bắt đầu.
   if (!all.length) all.push(every.find(({ shown: isShown }) => isShown) ?? desk({ id: DESK, name: t('Shared desk'), note: '', tabs: [], ...(view.projects && { repos: [] }) }));
   const first = ({ id, shown: isShown }: Desk) => (isShown ? 0 : id === DESK ? 1 : 2);
   return all.sort((one, other) => first(one) - first(other));
}

// Whether a computer runs Flowie Desktop before 0.42.0, which this app no longer reads: only those leave the automations out.
// VI: Máy tính có đang chạy Flowie Desktop trước 0.42.0 không, thứ app này không còn đọc: chỉ các bản đó không gửi lịch tự động.
export const isTooOld = ({ automations }: Partial<HomeView>) => !automations;

// Every open tab once, for a search and for lists of chats. VI: Mỗi tab đang mở một lần, cho tìm kiếm và cho các danh sách chat.
export const rowsOf = (desks: Desk[]) => desks.flatMap(({ cards, more }) => [...cards, ...more].flatMap((row) => [row, ...row.crew]));

// What the first screen shows of a desk: its tiles, and of the other tabs those that wait or work. At most `most` rows, the ones that wait or work
// first, and `rest` says how many more its page has. VI: Màn đầu tiên hiện gì của một bàn: các ô của nó, và trong các tab khác là những tab đang chờ
// VI: hoặc đang làm việc. Nhiều nhất `most` dòng, dòng đang chờ hoặc đang làm được ưu tiên, và `rest` cho biết trang của bàn còn bao nhiêu.
export function firstRows({ cards, more }: Pick<Desk, 'cards' | 'more'>, most = 8): { rows: Row[]; rest: number } {
   const all = [...cards, ...more.filter((row) => RANK[stateOf(row)] < 2)];
   const kept = new Set([...all].sort((one, other) => RANK[stateOf(one)] - RANK[stateOf(other)]).slice(0, most));
   return { rows: all.filter((row) => kept.has(row)), rest: cards.length + more.length - kept.size };
}

// The id of the desk a worktree belongs to, also when nothing is open there. VI: Id của bàn mà một worktree thuộc về, kể cả khi ở đó không mở gì.
export const deskAt = (view: Pick<HomeView, 'projects'> | undefined, worktreeId: string) => view?.projects?.find(({ repos }) => repos.some(({ id }) => id === repoOf(worktreeId)))?.id ?? worktreeId;

// The rows a desk's page lists: all of them, or for one branch those that work there, with a worker on its own when the chat it works for is
// on another branch. VI: Các dòng trên trang của một bàn: tất cả, hoặc với một nhánh thì là những dòng làm việc ở đó, worker đứng riêng khi chat mà nó
// VI: làm việc cho nằm ở nhánh khác.
export const pageRows = ({ cards, more }: Pick<Desk, 'cards' | 'more'>, branch?: string): Row[] =>
   [...cards, ...more].flatMap((row) => (!branch || row.tree === branch ? [row] : row.crew.filter(({ tree }) => tree === branch).map((worker) => ({ ...worker, depth: undefined }))));

// Where something is, for a request or a notice: the project, the branch and its pull request; nothing from a computer without desks by project,
// which names the folder itself. VI: Một thứ nằm ở đâu, cho một yêu cầu hay thông báo: dự án, nhánh và pull request của nhánh; không có gì với máy tính
// VI: chưa có bàn theo dự án, vốn tự nêu tên thư mục.
export type Where = { before: string; branch?: string; pr?: number };
export function whereAt(view: HomeView | undefined, worktreeId?: string): Where | undefined {
   const tree = view?.projects && view.worktrees.find(({ id }) => id === worktreeId);
   if (!tree) return undefined;
   if (tree.id === DESK) return { before: tree.name };
   const desk = view.projects!.find(({ id }) => id === deskAt(view, tree.id));
   return { before: desk?.name ?? tree.repo, branch: desk && branchWords(tree, desk), pr: tree.pr?.number };
}
export const whereOf = (view: HomeView | undefined, need: NeedItem) =>
   whereAt(view, need.kind === 'terminal' ? view?.worktrees.find(({ tabs }) => tabs.some(({ ptyId }) => ptyId === need.ptyId))?.id : need.worktreeId);
export const whereWords = (where: Where | undefined, otherwise: string) => (where ? [where.before, where.branch, where.pr && `#${where.pr}`].filter(Boolean).join(' · ') : otherwise);

// The branches of a project's desk, each a worktree, the ones with something on this desk first and then the ones used last; `count` are the
// tabs that work there. VI: Các nhánh của bàn một dự án, mỗi nhánh là một worktree, nhánh có thứ trên bàn này đứng trước rồi tới nhánh dùng gần đây;
// VI: `count` là số tab đang làm việc ở đó.
export function branchesOf(desk: Desk, view: Pick<HomeView, 'worktrees'>): { tree: OverviewWorktree; name: string; count: number }[] {
   const counts = new Map<string, number>();
   for (const { tree } of rowsOf([desk])) if (tree) counts.set(tree, (counts.get(tree) ?? 0) + 1);
   return view.worktrees
      .filter(({ id }) => id !== DESK && (counts.has(id) || desk.repos?.some((repo) => repo.id === repoOf(id))))
      .map((tree) => ({ tree, name: branchWords(tree, desk) ?? (tree.branch || tree.name), count: counts.get(tree.id) ?? 0 }))
      .sort((one, other) => Number(!!other.count) - Number(!!one.count) || (other.tree.at ?? 0) - (one.tree.at ?? 0));
}

// The chats of a desk that ended a day ago or more, which its page folds: not one in a tile, nor one with workers. One whose end is not known
// ended before what the computer still remembers. VI: Các chat của bàn đã xong từ một ngày trước trở lên, được gấp lại trên trang của bàn: không phải
// VI: chat trong ô, cũng không phải chat có worker. Chat không rõ xong lúc nào thì đã xong trước khoảng máy tính còn nhớ.
export const isOver = (row: Row, { cards, tiled }: Pick<Desk, 'cards' | 'tiled'>, now: number) =>
   !(tiled && cards.includes(row)) && row.kind === 'chat' && !row.crew.length && ['done', 'idle'].includes(groupOf(row.state)) && !!row.last && now - (row.at ?? row.tab?.ended ?? 0) > 86_400_000;

// Words an agent wrote, on one line of a row, without the marks of Markdown. VI: Chữ agent viết, trên một dòng, không kèm dấu của Markdown.
export const plainWords = (text = '') =>
   text
      .replace(/^```.*$/gm, '')
      .replace(/^\s*(#{1,6}|>|[-*+])\s+/gm, '')
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/(\*\*|__|`)/g, '')
      .replace(/\s+/g, ' ')
      .trim();

// What a row says of its tab: the request that waits for the person (`asks`), what it waits for itself, the step it is at, or what it said last.
// VI: Một dòng nói gì về tab của nó: yêu cầu đang chờ người dùng (`asks`), thứ mà chính nó đang chờ, bước đang làm, hoặc câu cuối đã nói.
export function sayOf(row: Row, view?: HomeView): { text: string; step?: string; asks?: boolean } {
   if (groupOf(row.state) === 'waiting') {
      const need = view?.needs.find((one) => (one.kind === 'approval' ? one.chatId === row.chatId : one.kind === 'terminal' && one.tabId === row.tab?.id));
      return { text: (need?.kind === 'terminal' && need.detail) || (need && needLine(need, view).text) || t('Needs you'), asks: true };
   }
   if (row.waitsFor?.length) return { text: t('Starts after: {0}', row.waitsFor.join(', ')) };
   return { text: plainWords(row.last), step: (groupOf(row.state) === 'working' && doingLine(view?.doing?.[row.chatId ?? ''])) || undefined };
}

// Chats at work that no tab shows. VI: Các chat đang làm việc mà không tab nào hiện.
export const runningOf = (hostId: string, view?: HomeView): Row[] =>
   (view?.running ?? []).map(({ chatId, worktreeId, place, title, agent, status, last }) => {
      const from = view?.workers?.[chatId];
      const where = worktreeId === DESK ? t('Shared desk') : place;
      return { key: 'chat:' + chatId, kind: 'chat', route: { name: 'session', hostId, worktreeId, tabId: chatId }, title: title || AGENT_NAMES[agent] || t('Chat'), place: where, state: status, chatId, agent, last, crew: [], of: from?.coordinator, waitsFor: from?.waitsFor };
   });

// Those of them with no request on the screen already, which stands under their name. VI: Các chat trong số đó chưa có yêu cầu nào trên màn hình, vì yêu cầu đã mang tên của chúng.
export const unasked = (running: Row[], needs: NeedItem[] = []) => running.filter((row) => !needs.some((need) => need.kind === 'approval' && need.chatId === row.chatId));

// A worktree goes by its branch, but the main checkout of a repository by the repository: "main" is in every one of them.
// VI: Worktree mang tên nhánh của nó, riêng thư mục chính của một repository thì mang tên repository: repository nào cũng có "main".
export function projectWords({ name, repo, branch }: OverviewWorktree): [title: string, about: string] {
   const own = branch || name;
   return repo && (name === repo || own === 'main' || own === 'master') ? [repo, own === repo ? '' : own] : [own, repo];
}

// The worktrees with nothing open, the ones used last first. VI: Các worktree không có gì đang mở, dùng gần đây nhất đứng trước.
export const unopened = (view: HomeView) =>
   view.worktrees.filter(({ id, tabs }) => id !== DESK && !tabs.some((tab) => (tab.kind === 'terminal' ? tab.ptyId : tab.kind !== 'chat' || tab.chatId))).sort((one, other) => (other.at ?? 0) - (one.at ?? 0));

// The projects with nothing open, each by the worktree in its own folder. A computer that has a desk for each worktree lists worktrees.
// VI: Các dự án không có gì đang mở, mỗi dự án đại diện bằng worktree ở thư mục chính. Máy tính có bàn cho từng worktree thì liệt kê worktree.
export function projectsOf(view: HomeView): OverviewWorktree[] {
   if (!view.projects) return unopened(view);
   const open = new Set(desksOf('', view).filter((one) => one.cards.length || usesPm(view, one)).map(({ id }) => id));
   const usedAt = (id: string) => Math.max(0, ...view.worktrees.filter((tree) => repoOf(tree.id) === repoOf(id)).map(({ at = 0 }) => at));
   return view.projects.flatMap(({ id }) => (open.has(id) ? [] : (view.worktrees.find((tree) => tree.id === id) ?? []))).sort((one, other) => usedAt(other.id) - usedAt(one.id));
}

// Where a session is open on the computer now, so it is shown there and not read as a past one. VI: Phiên đang mở ở đâu trên máy tính, để hiện tại đó chứ không đọc như phiên cũ.
export function sessionRoute(hostId: string, { open, place }: PhoneSession): Tab | undefined {
   if (open?.ptyId) return { name: 'terminal', hostId, ptyId: open.ptyId, title: place };
   return open?.chatId ? { name: 'session', hostId, worktreeId: open.worktreeId, tabId: open.chatId } : undefined;
}

// The open tab of the computer a screen shows. A chat with no id is its worktree's first.
// VI: Tab đang mở trên máy tính mà một màn đang hiện. Chat không có id là chat đầu tiên của worktree.
export function tabOf(route: Route, view?: HomeView): { tree: OverviewWorktree; tab: OverviewTab } | undefined {
   for (const tree of view?.worktrees ?? []) {
      // A chat goes by its own id: it may have moved to another worktree since the screen was opened. VI: Chat được tìm theo id của nó: có thể nó đã
      // VI: sang worktree khác kể từ khi mở màn này.
      if ('worktreeId' in route && route.worktreeId !== tree.id && !(route.name === 'session' && route.tabId)) continue;
      const tab = tree.tabs.find(({ id, kind, chatId, ptyId, path, staged, commit }) => {
         switch (route.name) {
            case 'session':
               return kind === 'chat' && (!route.tabId || chatId === route.tabId);
            case 'terminal':
               return ptyId === route.ptyId;
            case 'changes':
               return kind === 'git';
            case 'diff':
               return kind === 'diff' && path === route.file.path && !!staged === route.staged && commit === route.commit;
            case 'file':
               return kind === 'file' && path === route.path;
            case 'tile':
               return id === route.tabId;
            default:
               return false;
         }
      });
      if (tab) return { tree, tab };
   }
   return undefined;
}

// Where a screen stands: its row, the row it works for, and the tiles beside it, which are the other workers of that one or the tiles of its
// desk. A tab that is in no tile has none beside it. VI: Một màn đứng ở đâu: dòng của nó, dòng mà nó làm việc cho, và các ô bên cạnh, tức các worker
// VI: khác của dòng đó hoặc các ô trên bàn của nó. Tab không nằm trong ô nào thì không có gì bên cạnh.
export function spotOf(desks: Desk[], route: Route, view?: HomeView): { desk: Desk; row: Row; lead?: Row; among: Row[] } | undefined {
   const id = tabOf(route, view)?.tab.id;
   if (!id) return undefined;
   for (const desk of desks) {
      for (const card of [...desk.cards, ...desk.more]) {
         if (card.tab?.id === id) return { desk, row: card, among: desk.cards.includes(card) ? desk.cards : [] };
         const worker = card.crew.find(({ tab }) => tab?.id === id);
         if (worker) return { desk, row: worker, lead: card, among: card.crew };
      }
   }
   return undefined;
}

// What a computer said is wrong when the folder of a project was deleted: Git's own words, or those of the system. An older computer sends
// them as they are, and they tell a person nothing. VI: Những gì máy tính báo khi thư mục của một dự án đã bị xoá: lời của chính Git, hoặc của hệ
// VI: thống. Máy đời cũ gửi nguyên văn, và chúng không giúp gì cho người đọc.
export const isGone = (message: string) => /ENOENT|cannot change to|no such file or directory|no such worktree|không có worktree/i.test(message);
export const problemText = (cause: unknown, isFile = false) => {
   const message = (cause as Error)?.message ?? '';
   return !isGone(message) ? message : isFile ? t('This file is no longer on the computer.') : t('This project’s folder is no longer on the computer.');
};

// The notes the computer writes into a chat, in English, when a session goes on there or its task was read. They are known by how they begin, so
// another ending there is still translated. VI: Các ghi chú máy tính viết vào chat bằng tiếng Anh, khi một phiên được làm tiếp ở đó hoặc task của nó đã
// VI: được đọc. Chúng được nhận ra qua phần đầu, để khi máy tính đổi phần cuối thì vẫn dịch được.
export function noteWords(text: string) {
   const from = /^(?:A new chat with what was said in|Handed off from|Flowie added the brief of) (.+?)(?: with (\d+) likely files)?\.?$/.exec(text);
   if (text.startsWith('Resumed from the session history')) return t('Resumed from the session history.');
   if (text.startsWith('Continued from the terminal')) return t('Continued from the terminal.');
   if (text.startsWith('A copy of the session')) return t('A copy of the session. The session itself stays as it is.');
   const unread = /^Flowie could not read (.+), so its brief was not added\.$/.exec(text);
   if (unread) return t('Flowie could not read {0}, so its brief was not added.', unread[1]);
   if (!from) return text;
   if (text.startsWith('A new chat')) return t('A new chat with what was said in {0}.', from[1]);
   if (text.startsWith('Handed off')) return t('Handed off from {0}.', from[1]);
   return from[2] ? t('Flowie added the brief of {0} with {1} likely files.', from[1], from[2]) : t('Flowie added the brief of {0}.', from[1]);
}

// ---- Search and files. VI: Tìm kiếm và file.

// Every word typed is somewhere in the texts, in any case and with or without Vietnamese accents.
// VI: Mọi từ đã gõ đều có trong các đoạn chữ, không phân biệt hoa thường và có hay không có dấu tiếng Việt.
const folded = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase();
export function matches(query: string, ...texts: (string | undefined)[]) {
   const all = folded(texts.filter(Boolean).join(' '));
   return folded(query).split(/\s+/).every((word) => all.includes(word));
}

// Where a search looks for files: the desk on the computer's screen, else the first with a worktree, else the project used last. The shared
// desk has no files. shortcut: one place at a time; ask every open worktree when people miss the others.
// VI: Nơi tìm file: bàn đang hiện trên màn hình máy tính, không thì bàn đầu tiên có worktree, không nữa thì dự án dùng gần nhất. Bàn chung không
// VI: có file. shortcut: mỗi lần một nơi; hỏi mọi worktree đang mở khi người dùng cần tìm ở các nơi khác.
export function filePlace(view?: HomeView, desks: Desk[] = []): { id: string; name: string } | undefined {
   const id = desks.find(({ id }) => id !== DESK)?.id;
   const tree = view && (view.worktrees.find((one) => one.id === id) ?? projectsOf(view)[0]);
   return tree && { id: tree.id, name: placeName(tree) };
}

// A path a terminal printed, as the computer takes it: relative to the worktree, whose folder is the end of its id.
// VI: Đường dẫn terminal đã in, theo dạng máy tính nhận: tương đối với worktree, mà thư mục của nó là phần cuối của id.
const rootOf = (worktreeId: string) => worktreeId.slice(worktreeId.indexOf('::') + 2).replaceAll('\\', '/').replace(/\/$/, '') + '/';
export function underRoot(worktreeId: string, path: string) {
   const root = rootOf(worktreeId);
   const given = path.replaceAll('\\', '/');
   return given.toLowerCase().startsWith(root.toLowerCase()) ? given.slice(root.length) : path;
}

// The file and line that words such as `src/a.ts:42:7`, `a.ts:42-50` or `a.ts#L42` name; undefined for an address with a scheme (`mailto:`) and for
// a place in the same page (`#top`). Whether the file may be read is for the computer to say.
// VI: File và dòng mà những chữ như `src/a.ts:42:7`, `a.ts:42-50` hay `a.ts#L42` nêu; undefined với địa chỉ có scheme (`mailto:`) và với một chỗ
// VI: trong cùng trang (`#top`). File có được đọc hay không là do máy tính trả lời.
export function fileAt(worktreeId: string, link: string): { path: string; line?: number } | undefined {
   if (/^#|^[a-z][\w+.-]+:(?!\d+(?:[:-]\d+)?$)/i.test(link)) return undefined;
   const at = /(?::(\d+)(?:[:-]\d+)?|#L(\d+).*)$/.exec(link);
   const path = (at ? link.slice(0, at.index) : link).replaceAll('%20', ' ');
   return { path: underRoot(worktreeId, path), line: Number(at?.[1] ?? at?.[2]) || undefined };
}

// Words an agent wrote, cut where an address or a path starts and ends, by the rule of the terminal. Prose holds more that looks like a path, so
// one counts only when it is not part of a longer word (`~/a/b.ts`, `application/vnd.ms-excel`) or a range of Git (`main...HEAD`). A path under the
// worktree's own folder is known by that folder, which may have spaces. Without a worktree only addresses are cut out.
// VI: Chữ do agent viết, cắt tại chỗ một địa chỉ hay đường dẫn bắt đầu và kết thúc, theo quy tắc của terminal. Văn xuôi có nhiều chữ trông giống
// VI: đường dẫn hơn, nên chỉ tính khi nó không phải một phần của từ dài hơn (`~/a/b.ts`, `application/vnd.ms-excel`) hay một khoảng của Git
// VI: (`main...HEAD`). Đường dẫn trong thư mục của chính worktree được nhận ra nhờ thư mục đó, vốn có thể có dấu cách. Không có worktree thì chỉ
// VI: cắt ra các địa chỉ.
export function linkPieces(words: string, worktreeId?: string): { text: string; isLink: boolean }[] {
   // A word this long is data, such as base64, and the search takes the square of its length. VI: Từ dài đến mức này là dữ liệu, như base64, và thời gian tìm tăng theo bình phương độ dài.
   if (/\S{2000}/.test(words)) return [{ text: words, isLink: false }];
   const root = worktreeId && rootOf(worktreeId).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replaceAll('/', '[\\\\/]');
   const pieces: { text: string; isLink: boolean }[] = [];
   let from = 0;
   for (const { 0: text, index } of words.matchAll(new RegExp(root ? `${root}${FOLDER}*${NAME}|${TERM_LINK.source}` : WEB, 'gi'))) {
      const end = index + text.length;
      const isPart = /[\w\u00c0-\u1ef9~:/\\)\]}$%#]/.test(words.charAt(index - 1)) || /[\w\u00c0-\u1ef9/\\-]/.test(words.charAt(end)) || /[^/\\]\.\./.test(text);
      if (isPart && !/^https?:/i.test(text)) continue;
      if (index > from) pieces.push({ text: words.slice(from, index), isLink: false });
      pieces.push({ text, isLink: true });
      from = end;
   }
   if (from < words.length) pieces.push({ text: words.slice(from), isLink: false });
   return pieces;
}

// The lines of a file tree: each folder that is open is followed by what it holds. `held` has the folders the computer sent, or
// why it could not; `note` is a line that is not a file: a folder on its way, an empty one, one that was cut, or the problem.
// VI: Các dòng của cây file: mỗi thư mục đang mở được nối tiếp bằng nội dung của nó. `held` giữ các thư mục máy tính đã gửi, hoặc
// VI: lý do không gửi được; `note` là dòng không phải file: thư mục đang tải, thư mục trống, thư mục bị cắt bớt, hoặc lỗi.
export type TreeLine = { key: string; name: string; path: string; depth: number; folder?: boolean; open?: boolean; note?: 'loading' | 'empty' | 'more' | 'problem' };
export function treeLines(held: Record<string, PhoneFolder | string | undefined>, open: string[], path = '', depth = 0): TreeLine[] {
   const note = (kind: TreeLine['note'], name = '') => ({ key: `${kind}:${path}`, name, path, depth, note: kind });
   const folder = held[path];
   if (folder === undefined) return [note('loading')];
   if (typeof folder === 'string') return [note('problem', folder)];
   const lines = folder.entries.flatMap(({ name, folder: isFolder }): TreeLine[] => {
      const at = path ? `${path}/${name}` : name;
      const shown = !!isFolder && open.includes(at);
      return [{ key: at, name, path: at, depth, folder: isFolder, open: shown }, ...(shown ? treeLines(held, open, at, depth + 1) : [])];
   });
   return folder.more ? [...lines, note('more')] : lines.length ? lines : [note('empty')];
}

// What a screen is called and where it is, for its bar and for the Back button of the page over it. A tab the computer does
// not list yet, one just opened, goes by what its route knows.
// VI: Tên và nơi của một màn, cho thanh trên của nó và cho nút Back của trang nằm trên nó. Tab mà máy tính chưa liệt kê, vừa
// VI: mới mở, thì lấy theo những gì route của nó biết.
export function routeName(route: Route, view?: HomeView): { title: string; place: string } {
   const open = tabOf(route, view);
   // Numbered among the tabs of its desk, as its row is. VI: Được đánh số trong các tab của bàn chứa nó, như dòng của nó.
   const nameOf = ({ tree, tab }: NonNullable<typeof open>) => {
      const desk = view && heldBy(view).find(({ tabs }) => tabs.some(([, one]) => one === tab));
      return tabName(desk ? { tabs: desk.tabs.map(([, one]) => one) } : tree, tab);
   };
   const placeOf = (id: string) => {
      const tree = view?.worktrees.find((one) => one.id === id);
      return tree ? whereWords(whereAt(view, id), placeName(tree)) : '';
   };
   switch (route.name) {
      case 'home':
         return { title: 'Flowie AI', place: '' };
      case 'project':
      case 'new': {
         const name = (route.desk === DESK ? undefined : view?.projects?.find(({ id }) => id === route.desk)?.name) ?? t('Shared desk');
         return route.name === 'project' ? { title: name, place: '' } : { title: t('New chat'), place: name };
      }
      case 'room': {
         const room = view?.rooms?.find(({ desk }) => desk === route.desk);
         // Not pmName: Desktop's tests load this file, where the copy that holds it is not made. VI: Không dùng pmName: bài thử của Desktop nạp file này, mà ở đó bản sao chứa nó không được tạo.
         const title = `${room?.pm.name ? say(room.pm.name) : 'PM'} · ${roomName(view, route.desk)}`;
         if (!route.job) return { title, place: '' };
         const job = view?.rooms?.flatMap(({ jobs }) => jobs).find(({ id }) => id === route.job);
         return { title: job?.task.identifier ?? t('A job without a number'), place: title };
      }
      case 'session': {
         const loose = runningOf(route.hostId, view).find(({ chatId }) => chatId === route.tabId);
         return { title: (open && nameOf(open)) || loose?.title || t('Chat'), place: placeOf(open?.tree.id ?? route.worktreeId) || loose?.place || '' };
      }
      case 'terminal':
         return { title: open ? nameOf(open) : t('Terminal'), place: open ? placeOf(open.tree.id) : route.title };
      case 'sessions':
         return { title: t('Sessions'), place: t('In Flowie and outside it, on this computer') };
      case 'read':
         return { title: route.session.title, place: '' };
      case 'tile':
         return { title: open ? nameOf(open) : t('Tab'), place: placeOf(route.worktreeId) };
      case 'file':
         return { title: base(route.path), place: placeOf(route.worktreeId) };
      case 'changes':
         return { title: t('Git'), place: placeOf(route.worktreeId) };
      case 'tasks':
         return { title: t('Tasks'), place: '' };
      case 'task':
         return { title: route.task.id, place: view?.worktrees.find(({ id }) => id === route.worktreeId)?.repo ?? '' };
      case 'files':
         return { title: t('Files'), place: placeOf(route.worktreeId) };
      case 'run':
         return { title: `${route.run.name} ${route.run.number}`, place: placeOf(route.worktreeId) };
      case 'log':
         return { title: route.step.name, place: placeOf(route.worktreeId) };
      case 'commit':
         return { title: t('Commit'), place: route.hash.slice(0, 9) };
      case 'diff':
         return { title: base(route.file.path), place: open ? placeOf(open.tree.id) : '' };
      case 'usage':
         return { title: t('Usage'), place: '' };
      case 'flow':
         return { title: t('Flow'), place: placeOf(route.worktreeId) };
      case 'automations':
         return { title: t('Automations'), place: '' };
      case 'settings':
         return { title: t('Settings'), place: '' };
      case 'look':
         return { title: t('Appearance'), place: '' };
      case 'notices':
         return { title: route.title ?? t('Credits and licences'), place: '' };
      case 'people':
      case 'talk':
         return { title: t('Chat'), place: '' };
      case 'people-info':
         return { title: t('Details'), place: '' };
      case 'people-task':
         return { title: t('Create task'), place: '' };
      case 'people-find':
         return { title: t('Search in this chat'), place: '' };
      case 'people-new':
         return { title: route.to ? t('Add people') : t('New chat'), place: '' };
      case 'pair':
         return { title: t('Pair a computer'), place: '' };
   }
}

// The tokens a chat has used, and the cost the agent reports for them; `priced` counts the turns that had one.
// VI: Số token một chat đã dùng, và chi phí mà agent báo cho chúng; `priced` đếm những lượt có chi phí.
export type Spent = { tokens: number; priced: number; costUsd: number };
export function spentWords({ tokens, priced, costUsd }: Spent) {
   const short = tokens < 1000 ? String(tokens) : tokens < 999_500 ? `${Math.round(tokens / 1000)}K` : `${(tokens / 1e6).toFixed(1)}M`;
   return [t('This chat used {0} tokens', short), priced ? t('about ${0}', costUsd.toFixed(2)) : ''].filter(Boolean).join(' · ');
}

// One worktree stands for its project where a whole project is chosen: the desk on the computer's screen, else the one in the repository's own
// folder where the computer tells it, else the first listed. VI: Khi chọn cả một dự án thì một worktree đại diện cho nó: bàn đang hiện trên máy tính,
// VI: không thì worktree ở chính thư mục của repository khi máy tính cho biết, không nữa thì cái được liệt kê đầu tiên.
export function onePerProject(view?: Pick<HomeView, 'worktrees' | 'desks' | 'projects'>): OverviewWorktree[] {
   const mains = new Set(view?.projects?.flatMap(({ repos }) => repos.map(({ main }) => main)));
   const rank = ({ id }: OverviewWorktree) => (id === view?.desks?.shown ? 0 : mains.has(id) ? 1 : 2);
   const trees = (view?.worktrees ?? []).filter(({ id }) => id !== DESK).sort((one, other) => rank(one) - rank(other));
   return trees.filter((tree, index) => trees.findIndex((one) => repoOf(one.id) === repoOf(tree.id)) === index);
}

// The tasks a search and "Mine" leave, in their columns. VI: Các task còn lại sau khi tìm và lọc "Của tôi", vẫn theo cột.
export const taskColumns = (columns: PhoneTaskColumn[], words: string, mine: boolean): PhoneTaskColumn[] =>
   columns.map((column) => ({ ...column, tasks: column.tasks.filter((task) => (!mine || task.mine) && matches(words, task.id, task.title, ...(task.tags ?? []))) }));

// A task given to an agent goes by one line of the message, so it is still known after the app was closed, and the computer adds the task's
// brief to a message that has it. VI: Task giao cho agent được nhận ra nhờ một dòng trong tin nhắn, nên vẫn nhận ra sau khi đóng app, và máy tính kèm
// VI: bản tóm tắt task vào tin nhắn có dòng đó.
const GIVEN = /^(?:Do task|Thực hiện task) ([A-Z][A-Z0-9]{1,9}-\d{1,6})$/m;
export const taskIn = (text: string) => GIVEN.exec(text)?.[1];
export const taskDraft = (id: string, text = '') => [t('Do task {0}', id), text.replace(GIVEN, '').trim()].filter(Boolean).join('\n');
// What a chat's own branch is named by: its task, and the first line that says something else. VI: Nhánh riêng của chat được đặt tên theo: task của nó, và
// VI: dòng đầu tiên nói điều khác.
export const chatName = (text: string) => {
   const given = taskIn(text);
   const line = text.split('\n').map((one) => one.trim()).find((one) => one && !(given && taskIn(one) === given));
   return [given, line].filter(Boolean).join(' ').slice(0, 60);
};
// A branch named after its task, as the computer reads it back. VI: Nhánh đặt tên theo task, để máy tính đọc ngược lại được.
export const taskBranch = (id: string, title: string) => [id.toLowerCase(), wordsBranch(title)].filter(Boolean).join('-').slice(0, 60);
export const wordsBranch = (words: string) => folded(words).split(/[^a-z0-9]+/).filter(Boolean).slice(0, 5).join('-').slice(0, 60);
// What Git takes for the name of a branch; the computer looks again. VI: Tên nhánh mà Git chấp nhận; máy tính kiểm tra lại.
export const isBranchName = (name: string) => !!name && !/[\s~^:?*\\[]|\.\.|^[-/.]|[/.]$|\.lock$|@\{/.test(name);

// The line in a chat where it went on in another worktree (DTD-2403). VI: Dòng trong chat ở chỗ nó sang làm tiếp ở worktree khác (DTD-2403).
export const movedWords = (text: string, { keep, count, back }: { keep: string; count: number; back?: boolean }) =>
   [text, back ? t('taken back') : count && keep === 'take' ? t('brought {0}', many(count, 'file')) : count && keep === 'commit' ? t('committed {0}', many(count, 'file')) : ''].filter(Boolean).join(' · ');

// What the search box can do besides finding (DTD-2172). `words` also find it, in both languages. A commit, a push and a merge lead to
// their screen, which asks first. VI: Những việc ô tìm làm được ngoài việc tìm (DTD-2172). `words` cũng giúp tìm ra nó, bằng cả hai ngôn
// VI: ngữ. Commit, push và merge chỉ dẫn tới màn của chúng, nơi luôn hỏi trước.
export type Command = { key: string; label: string; about?: string; words: string; go: Route | 'new' | 'tree' };
export function commandsFor(query: string, hostId: string, view?: HomeView): Command[] {
   const places = view ? view.worktrees.filter(({ id }) => id !== DESK) : [];
   const all: Command[] = [
      { key: 'new', label: t('Open an agent or a terminal'), words: 'new open agent chat terminal mở mới', go: 'new' },
      ...(view?.git && places.length ? [{ key: 'tree', label: t('New worktree'), words: 'new worktree branch tạo mở nhánh mới', go: 'tree' as const }] : []),
      ...(view?.tasks ? onePerProject(view).map((tree): Command => ({ key: 'tasks:' + tree.id, label: t('Tasks'), about: tree.repo, words: 'tasks board flowie issue công việc', go: { name: 'tasks', hostId, worktreeId: tree.id } })) : []),
      ...(view?.flows ? onePerProject(view).map((tree): Command => ({ key: 'flow:' + tree.id, label: t('Flow'), about: tree.repo, words: 'flow workflow deploy approve quy trình duyệt giao task', go: { name: 'flow', hostId, worktreeId: tree.id } })) : []),
      { key: 'automations', label: t('Automations'), words: 'automations schedule lịch tự động', go: { name: 'automations', hostId } },
      { key: 'sessions', label: t('All sessions'), words: 'sessions phiên', go: { name: 'sessions', hostId } },
      { key: 'usage', label: t('Usage'), words: 'usage limit mức dùng hạn mức', go: { name: 'usage', hostId } },
      { key: 'look', label: t('Appearance'), words: 'theme appearance font giao diện chữ hiệu ứng', go: { name: 'look' } },
      { key: 'settings', label: t('Settings'), words: 'settings notifications cài đặt thông báo khoá', go: { name: 'settings' } },
      { key: 'notices', label: t('Credits and licences'), words: 'credits licences licenses open source notices ghi công giấy phép thư viện', go: { name: 'notices' } },
      { key: 'pair', label: t('Pair another computer'), words: 'pair computer ghép đôi máy tính', go: { name: 'pair' } },
      ...(view?.changes
         ? places.map((tree): Command => ({ key: 'git:' + tree.id, label: view.git ? t('Commit, push, pull request') : t('Git'), about: placeName(tree), words: `git commit push pull stage diff ${view.git ? 'pr pull request merge check' : ''}`, go: { name: 'changes', hostId, worktreeId: tree.id } }))
         : []),
   ];
   return all.filter(({ label, about, words }) => matches(query, label, about, words));
}

// A list with the rows that just left it, each behind the row it stood under; `left` says which of them still show.
// VI: Danh sách kèm các dòng vừa rời nó, mỗi dòng nằm sau dòng mà trước đó nó đứng dưới; `left` cho biết dòng nào còn hiện.
export function merge<T extends { key: string }>(before: T[], now: T[], left: (one: T) => T | undefined): T[] {
   const kept = new Set(now.map(({ key }) => key));
   const all = [...now];
   before.forEach((one, index) => {
      if (kept.has(one.key)) return;
      const stays = left(one);
      if (!stays) return;
      const above = before.slice(0, index).findLast(({ key }) => all.some((other) => other.key === key));
      all.splice(above ? all.findIndex(({ key }) => key === above.key) + 1 : 0, 0, stays);
   });
   return all;
}
