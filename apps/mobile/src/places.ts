// The rules the phone's lists use to read a computer's home, kept free of React Native so
// scripts/check-places.mjs can test them in Node: a terminal's agent state, what the drawer lists, what each screen is
// called, what waits in a bot, and where a chat opens.
// VI: Các quy tắc mà danh sách trên điện thoại dùng để đọc trang chính của máy, không phụ thuộc React Native
// VI: để scripts/check-places.mjs kiểm thử được bằng Node: trạng thái agent của terminal, ngăn kéo liệt kê gì, mỗi màn tên
// VI: gì, việc chờ trong bot, và chat mở ở đâu.
import type { BotSummary, HomeView, NeedItem, OverviewTab, OverviewWorktree, PhoneAttachment, PhoneFolder, PhoneRoom, ResultItem } from './protocol';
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

// What a bot is doing; an older desktop sends counts only, and a newer one may know a mood this app does not.
// VI: Bot đang làm gì; desktop cũ hơn chỉ gửi các số đếm, còn desktop mới hơn có thể có trạng thái mà app này chưa biết.
export type Mood = NonNullable<BotSummary['mood']>;
const KNOWN: Mood[] = ['idle', 'thinking', 'working', 'waiting', 'done', 'failed'];
export const isMood = (state?: string): state is Mood => KNOWN.includes(state as Mood);
export function botMood(bot: BotSummary): Mood {
   if (isMood(bot.mood)) return bot.mood;
   if (bot.needsYou || bot.waiting) return 'waiting';
   return bot.working ? 'working' : 'idle';
}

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

// A worktree chat's state in the drawer: a chat that rests after a turn reads as that turn's end (done or
// failed), while a running, waiting or starting chat keeps its live state.
// VI: Trạng thái chat của worktree trong ngăn kéo: chat đang nghỉ sau một lượt được đọc theo kết thúc của lượt đó (xong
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

const isEdit = (tool: string) => ['Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'Patch'].includes(tool);
// Tools whose question is written here; any other may bring its own title. VI: Các tool có câu hỏi viết sẵn ở đây; tool khác có thể mang tiêu đề riêng.
export const hasOwnTitle = (tool: string) => isCommand(tool) || tool === 'ExitPlanMode' || isEdit(tool);
// The question a permission asks, on its card and its sheet. VI: Câu hỏi của một yêu cầu cấp quyền, trên thẻ và trên bảng.
export function askTitle(tool: string, target: string) {
   if (isCommand(tool)) return t('Run this command?');
   if (tool === 'ExitPlanMode') return t('Start this plan?');
   if (isEdit(tool)) return t('Edit {0}?', base(target) || t('file'));
   return t('Use {0}?', tool);
}

// What a request asks, in one line of a list, and who asks: the chat's own name when the computer lists it.
// VI: Một yêu cầu hỏi gì, trên một dòng của danh sách, và ai hỏi: tên của chat khi máy tính có liệt kê nó.
export function needLine(need: NeedItem, view?: Pick<HomeView, 'worktrees' | 'bots'>): { title: string; text: string } {
   if (need.kind === 'bot') return { title: need.bot, text: need.ask };
   if (need.kind === 'terminal') return { title: need.worktree, text: need.detail ? `Terminal · ${need.detail}` : t('Terminal agent needs approval') };
   const tab = view?.worktrees.flatMap(({ tabs }) => tabs).find(({ chatId }) => chatId === need.chatId);
   const title =
      (tab && tabTitle(tab)) ||
      view?.bots.flatMap(({ sessions }) => sessions ?? []).find(({ chatId }) => chatId === need.chatId)?.title ||
      need.worktree;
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

// Only a web or an email address opens from words an agent or a bot wrote, so they can never start another app, a call or
// a file. VI: Chỉ địa chỉ web hoặc email mở được từ chữ do agent hay bot viết, để chúng không bao giờ mở app khác, gọi điện
// VI: hay mở file.
export const safeLink = (link?: string) => (link && /^(https?:\/\/|mailto:)[^\s]+$/i.test(link) ? link : undefined);

// What a terminal's output shows as tappable: a web address, or a path to a file (with a folder, and `:line:column`
// if printed). VI: Những gì trong output terminal chạm được: địa chỉ web, hoặc đường dẫn file (có thư mục, kèm
// VI: `:dòng:cột` nếu có in).
export const TERM_LINK = /https?:\/\/[^\s<>"'`|]*[^\s<>"'`|.,;:!?)\]}]|(?:[A-Za-z]:\\|\.{0,2}[\/\\])?(?:[\w.@-]+[\/\\])+[\w.@-]*\.[A-Za-z]\w{0,7}(?::\d+(?::\d+)?)?/;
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
export const canAnswerFromNotification = (need: NeedItem, locked: boolean) => need.kind === 'approval' && !locked && isWhole(need.tool, need.detail);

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
// of another kind and a mention of a bot can only be sent from the computer.
// VI: Điện thoại có gửi lại được nguyên vẹn một tin không: ảnh của tin nằm trên máy tính và được gửi bằng mã tham chiếu, còn
// VI: file loại khác và lời nhắc bot thì chỉ gửi được từ máy tính.
export const canResend = ({ attachments = [], bots = [] }: { attachments?: PhoneAttachment[]; bots?: unknown[] }) =>
   !bots.length && attachments.every(({ mime, ref }) => !!ref && /^image\/(png|jpeg|gif|webp)$/.test(mime));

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

// ---- Group chats. VI: Group chat.

export const newestTalk = (room: PhoneRoom) => [...room.talks].sort((a, b) => b.at - a.at)[0];

// The room a member's own chat belongs to. VI: Phòng mà chat riêng của một thành viên thuộc về.
export function roomOf(rooms: PhoneRoom[] | undefined, chatId?: string) {
   for (const room of rooms ?? []) {
      const talk = room.talks.find(({ chats }) => Object.values(chats).includes(chatId ?? ''));
      if (talk) return { room, talk };
   }
   return undefined;
}

// A room's line, as Desktop's sidebar: who waits for the person, who works, else the last post.
// VI: Dòng của phòng, như sidebar Desktop: ai chờ người dùng, ai đang làm, không thì bài cuối.
export function roomText(room: PhoneRoom, bots: { id: string; name: string }[]): { text: string; state: 'waiting' | 'working' | 'idle' } {
   const busy = room.talks.flatMap((talk) => talk.busy);
   const names = (list: typeof busy) => [...new Set(list.map(({ botId }) => bots.find(({ id }) => id === botId)?.name ?? '?'))].join(', ');
   const asking = busy.filter(({ waiting }) => waiting);
   if (asking.length) return { text: t('{0} needs your approval', names(asking)), state: 'waiting' };
   if (busy.length) return { text: t('{0} working', names(busy)), state: 'working' };
   const last = newestTalk(room)?.last;
   return { text: last ? `${last.name ?? t('You')}: ${last.text}` : t('Nothing yet'), state: 'idle' };
}

// The `@` name being typed at the caret; a name may have spaces. VI: Tên sau `@` đang gõ tại con trỏ; tên có thể có dấu cách.
export function mentionAt(text: string, caret: number): { word: string; start: number } | undefined {
   const word = /(?:^|\s)@([^@\n]{0,60})$/.exec(text.slice(0, caret))?.[1];
   return word === undefined ? undefined : { word, start: caret - word.length - 1 };
}

// ---- The drawer and the names of the screens. VI: Ngăn kéo và tên của các màn.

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

export const placeName = (tree: OverviewWorktree) => (tree.id === DESK ? tree.name : `${tree.repo} · ${tree.branch || tree.name}`);

// One row of the drawer: `route` is what a tap shows, `state` and `at` how it stands, `chatId` whose step and running time
// belong to it. Only a tab of the computer (`tree` and `tab`) can be closed from the phone.
// VI: Một dòng của ngăn kéo: `route` là thứ hiện ra khi chạm, `state` và `at` là tình trạng, `chatId` là chat có bước đang
// VI: chạy và thời gian chạy của dòng. Chỉ tab của máy tính (`tree` và `tab`) đóng được từ điện thoại.
export type DrawerRow = {
   key: string;
   route: Tab;
   title: string;
   state: string;
   at?: number;
   chatId?: string;
   agent?: string;
   bot?: BotSummary;
   room?: PhoneRoom;
   // What a chat said last. VI: Câu cuối của chat.
   last?: string;
   under?: boolean;
   tree?: string;
   tab?: OverviewTab;
};
export type DrawerSection = { key: string; title: string; note?: string; rows: DrawerRow[] };

// What a tab is called: its own name, else its agent's or its kind. Tabs of one place that would read the same are numbered, and
// a tab keeps its number when another one closes, so what is on screen never changes its name.
// VI: Tên của một tab: tên riêng, không có thì tên agent hoặc loại của nó. Các tab cùng một nơi mà đọc giống nhau thì được đánh số,
// VI: và tab giữ số của mình khi tab khác đóng, để thứ đang xem không bao giờ đổi tên.
const numbers = new Map<string, number>();
export function tabName({ tabs }: Pick<OverviewWorktree, 'tabs'>, tab: OverviewTab) {
   const nameOf = (one: OverviewTab) => (one.kind === 'terminal' ? one.label || t('Terminal') : (tabTitle(one) ?? AGENT_NAMES[one.agent ?? ''] ?? t('Chat')));
   const name = nameOf(tab);
   const twins = tabs.filter((one) => (one.kind === 'terminal' ? one.ptyId : one.chatId) && nameOf(one) === name).map(({ id }) => `${id}:${name}`);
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

// What the drawer lists of one computer, in the computer's own order: its bots with their chats, its group chats, the shared
// desk, and each worktree with its open tabs and its Git. A chat that is a tab somewhere is listed there only.
// VI: Những gì ngăn kéo liệt kê của một máy, theo đúng thứ tự trên máy: các bot kèm chat của chúng, group chat, Bàn chung, và
// VI: từng worktree kèm các tab đang mở và Git của nó. Chat đã là một tab ở đâu thì chỉ được liệt kê ở đó.
export function drawerSections(hostId: string, view: HomeView, said: Map<string, ResultItem>): DrawerSection[] {
   const tabbed = new Set(view.worktrees.flatMap(({ tabs }) => tabs.map(({ chatId }) => chatId)));
   const bots = view.bots.flatMap((bot): DrawerRow[] => [
      { key: 'bot:' + bot.id, route: { name: 'bot', hostId, botId: bot.id }, title: bot.name, state: botMood(bot), at: bot.lastActivityAt, chatId: bot.homeChatId, bot },
      ...(bot.sessions ?? [])
         .filter(({ chatId }) => !tabbed.has(chatId))
         .map(({ chatId, worktreeId, title, state, at, agent }) => ({
            key: 'chat:' + chatId,
            route: { name: 'session' as const, hostId, worktreeId, tabId: chatId },
            title: title || t('Chat'),
            state,
            at,
            chatId,
            agent,
            last: said.get(chatId)?.text,
            under: true,
         })),
   ]);
   const rooms = (view.rooms ?? []).map((room): DrawerRow => {
      const talk = room.talks.find(({ busy }) => busy.length);
      return { key: 'room:' + room.id, route: { name: 'room', hostId, roomId: room.id }, title: room.name, state: roomText(room, view.bots).state, at: newestTalk(room)?.at, chatId: talk?.chats[talk.busy[0].botId], room };
   });
   const treeRows = (tree: OverviewWorktree): DrawerRow[] => [
      ...tree.tabs.flatMap((tab): DrawerRow[] => {
         const row = { key: 'tab:' + tab.id, title: tabName(tree, tab), tree: tree.id, tab, agent: tab.agent };
         if (tab.kind === 'terminal') {
            if (!tab.ptyId) return [];
            return [{ ...row, route: { name: 'terminal', hostId, ptyId: tab.ptyId, title: placeName(tree) }, state: withAgentState(tab).status }];
         }
         if (!tab.chatId) return [];
         const last = said.get(tab.chatId);
         return [{ ...row, route: { name: 'session', hostId, worktreeId: tree.id, tabId: tab.chatId }, state: chatState(tab.status, last), at: last?.at, chatId: tab.chatId, last: last?.text }];
      }),
      // An older desktop cannot show changes. VI: Desktop cũ không cho xem thay đổi.
      ...(tree.id !== DESK && view.changes ? [{ key: 'git:' + tree.id, route: { name: 'changes' as const, hostId, worktreeId: tree.id }, title: t('Git'), state: '' }] : []),
   ];
   return [
      { key: 'bots', title: t('Bots'), rows: bots },
      { key: 'rooms', title: t('Group chats'), rows: rooms },
      ...[...view.worktrees]
         .sort((a, b) => Number(b.id === DESK) - Number(a.id === DESK))
         .map((tree) => ({ key: tree.id, title: placeName(tree), note: tree.pr && `PR ${tree.pr.number}${tree.pr.state === 'open' ? '' : ` ${tree.pr.state}`}`, rows: treeRows(tree) })),
   ].filter(({ rows }) => rows.length);
}

// The open tab of the computer a screen shows, which can be closed from it. A chat with no id is its worktree's first.
// VI: Tab đang mở trên máy tính mà một màn đang hiện, đóng được ngay từ màn đó. Chat không có id là chat đầu tiên của worktree.
export function tabOf(route: Route, view?: HomeView): { tree: OverviewWorktree; tab: OverviewTab } | undefined {
   for (const tree of view?.worktrees ?? []) {
      const tab = tree.tabs.find(({ kind, chatId, ptyId }) =>
         route.name === 'session' ? route.worktreeId === tree.id && kind === 'chat' && (!route.tabId || chatId === route.tabId) : route.name === 'terminal' && ptyId === route.ptyId
      );
      if (tab) return { tree, tab };
   }
   return undefined;
}

// Whether a row of the drawer is what a route shows. VI: Một dòng của ngăn kéo có phải là thứ một route đang hiện không.
export function isRowOf({ route: row, tab }: DrawerRow, route: Route, view?: HomeView) {
   if (tab) return tab.id === tabOf(route, view)?.tab.id;
   if (row.name !== route.name) return false;
   if (row.name === 'bot') return 'botId' in route && row.botId === route.botId;
   if (row.name === 'room') return 'roomId' in route && row.roomId === route.roomId;
   return 'worktreeId' in row && 'worktreeId' in route && row.worktreeId === route.worktreeId && (row.name !== 'session' || (route.name === 'session' && row.tabId === route.tabId));
}

// Whether the computer still has what a tab shows. VI: Máy tính có còn thứ mà một tab đang hiện không.
export function isThere(route: Route, view: HomeView) {
   if (route.name === 'changes' || route.name === 'files') return view.worktrees.some(({ id }) => id === route.worktreeId) || view.bots.some(({ folder }) => 'bot::' + folder === route.worktreeId);
   return route.name === 'start' || drawerSections('', view, new Map()).some(({ rows }) => rows.some((row) => isRowOf(row, route, view)));
}

// ---- Search and files. VI: Tìm kiếm và file.

// Every word typed is somewhere in the texts, in any case and with or without Vietnamese accents.
// VI: Mọi từ đã gõ đều có trong các đoạn chữ, không phân biệt hoa thường và có hay không có dấu tiếng Việt.
const folded = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase();
export function matches(query: string, ...texts: (string | undefined)[]) {
   const all = folded(texts.filter(Boolean).join(' '));
   return folded(query).split(/\s+/).every((word) => all.includes(word));
}

// The rows of the drawer a search finds, each with the section it is in. VI: Các dòng của ngăn kéo mà lần tìm thấy, kèm mục chứa nó.
export const foundRows = (sections: DrawerSection[], query: string) =>
   sections.flatMap(({ title, rows }) => rows.filter((row) => matches(query, row.title, title, AGENT_NAMES[row.agent ?? ''])).map((row) => ({ row: { ...row, under: false }, place: title })));

// Where a search looks for files: the worktree or the bot's home on screen, else the computer's first worktree. The shared
// desk and a group chat have no files. shortcut: one place at a time; ask every open worktree when people miss the others.
// VI: Nơi tìm file: worktree hoặc nhà của bot đang xem, không có thì worktree đầu tiên của máy. Bàn chung và group chat không có
// VI: file. shortcut: mỗi lần một nơi; hỏi mọi worktree đang mở khi người dùng cần tìm ở các nơi khác.
export function filePlace(route: Route, view?: HomeView): { id: string; name: string } | undefined {
   const trees = (view?.worktrees ?? []).filter(({ id }) => id !== DESK);
   const here = tabOf(route, view)?.tree.id ?? ('worktreeId' in route ? route.worktreeId : undefined);
   const bot = view?.bots.find(({ id, folder }) => ('botId' in route ? id === route.botId : here === 'bot::' + folder));
   if (bot) return { id: 'bot::' + bot.folder, name: bot.name };
   const tree = trees.find(({ id }) => id === here) ?? trees[0];
   return tree && { id: tree.id, name: placeName(tree) };
}

// A path a terminal printed, as the computer takes it: relative to the worktree, whose folder is the end of its id.
// VI: Đường dẫn terminal đã in, theo dạng máy tính nhận: tương đối với worktree, mà thư mục của nó là phần cuối của id.
export function underRoot(worktreeId: string, path: string) {
   const root = worktreeId.slice(worktreeId.indexOf('::') + 2).replaceAll('\\', '/').replace(/\/$/, '') + '/';
   const given = path.replaceAll('\\', '/');
   return given.toLowerCase().startsWith(root.toLowerCase()) ? given.slice(root.length) : path;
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
   const placeOf = (id: string) => {
      const tree = view?.worktrees.find((one) => one.id === id);
      return tree ? placeName(tree) : '';
   };
   switch (route.name) {
      case 'session': {
         const session = view?.bots.flatMap(({ sessions }) => sessions ?? []).find(({ chatId }) => chatId === route.tabId);
         const owner = view?.bots.find(({ folder }) => route.worktreeId === 'bot::' + folder);
         return { title: (open && tabName(open.tree, open.tab)) || session?.title || AGENT_NAMES[session?.agent ?? owner?.agent ?? ''] || t('Chat'), place: placeOf(route.worktreeId) || owner?.name || '' };
      }
      case 'terminal':
         return { title: open ? tabName(open.tree, open.tab) : t('Terminal'), place: open ? placeName(open.tree) : route.title };
      case 'botPage':
         return { title: t('Items, chats and files'), place: '' };
      case 'bot':
         return { title: view?.bots.find(({ id }) => id === route.botId)?.name ?? t('Bot'), place: '' };
      case 'room':
         return { title: view?.rooms?.find(({ id }) => id === route.roomId)?.name ?? t('Group chat'), place: '' };
      case 'changes':
         return { title: t('Git'), place: placeOf(route.worktreeId) };
      case 'files':
         return { title: t('Files'), place: placeOf(route.worktreeId) };
      case 'commit':
         return { title: t('Commit'), place: route.hash.slice(0, 9) };
      case 'diff':
         return { title: base(route.file.path), place: '' };
      case 'usage':
         return { title: t('Usage'), place: '' };
      case 'settings':
         return { title: t('Settings'), place: '' };
      case 'pair':
         return { title: t('Pair a computer'), place: '' };
      case 'start':
         return { title: 'Flowie AI', place: '' };
   }
}
