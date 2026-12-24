// What bots are, shared by the daemon (bots.ts) and the pane, with nothing that needs Node.
// VI: Bot là gì, dùng chung cho daemon (bots.ts) và pane, không có gì cần Node.
import type { Schedule } from './schedule';
import type { ChatPermissionMode, ChatState } from './types';

// The agents a bot can run, as in chat.ts. VI: Các agent bot có thể chạy, như trong chat.ts.
type ChatAgent = 'claude' | 'codex' | 'antigravity';

// Settings › Bots (DTD-1797): off hides the bots and stops what they do by themselves, keeping everything; ask before
// a bot's agent changes; hold what the person sends a working bot until its turn ends, or let it read that at its next
// step; and remove the worktrees made for a bot's workers once their work is merged.
// VI: Settings › Bot (DTD-1797): tắt thì ẩn các bot và dừng những việc chúng tự làm, giữ nguyên mọi thứ; hỏi trước khi đổi
// VI: agent của bot; giữ tin người dùng gửi cho bot đang làm tới hết lượt, hay để bot đọc ở bước kế tiếp; và xóa các
// VI: worktree tạo cho worker của bot khi việc đã merge.
export type BotsSettings = { enabled: boolean; askAgent: boolean; queue: boolean; cleanup: boolean };
export const BOTS_DEFAULTS: BotsSettings = { enabled: true, askAgent: true, queue: true, cleanup: false };

// How far a request between bots has come from the owner's message: the first request, and how many times bots passed
// work on since. Counted by Flowie, never told by an agent.
// VI: Một yêu cầu giữa các bot đã đi bao xa kể từ tin của owner: yêu cầu đầu tiên, và các bot đã chuyển việc bao nhiêu lần.
// VI: Do Flowie đếm, không bao giờ lấy từ lời của agent.
export type Chain = { root: string; hops: number };

export type LookEvery = 'every-4h' | 'every-2h' | 'twice-daily' | 'mornings';
export type BotChatKind = 'home' | 'chat' | 'automation' | 'look' | 'tidy';
export type BotChat = { chatId: string; title: string; kind: BotChatKind; createdAt: number; ended?: boolean };
export type Bot = {
   id: string;
   name: string;
   folder: string;
   agent: ChatAgent;
   permissionMode?: ChatPermissionMode;
   // The model and effort its chats run with; none is the chat default. VI: Model và effort các chat của nó dùng; không có là mặc định của chat.
   model?: string;
   effort?: string;
   // Its picture: a mascot on a color, or its own image (avatar.png in its home).
   // VI: Ảnh của nó: một mascot trên nền màu, hoặc ảnh riêng (avatar.png trong thư mục nhà).
   picture?: BotPicture;
   project?: string;
   homeChatId: string;
   chats: BotChat[];
   createdAt: number;
   homeTurns: number;
   itemsStaleDays: number;
   // Off pauses everything the bot does by itself (Look around, memory upkeep, automations, the check on waiting
   // items); the owner can still chat with it and start any of them by hand. None is on, for bots saved before.
   // VI: Tắt thì dừng mọi việc bot tự làm (Look around, dọn trí nhớ, automation, kiểm item đang chờ); chủ vẫn chat và
   // VI: tự bấm chạy từng việc được. Không có là bật, cho bot lưu từ trước.
   active?: boolean;
   look: {
      on: boolean;
      every: LookEvery;
      weekdaysOnly: boolean;
      focus: string;
      lastRunAt?: number;
      running?: string;
      failures: number;
   };
   tidy: { on: boolean; at: string; lastRunAt?: number; checkedAt?: number; running?: string; failures: number; lastError?: string };
};

export type ItemStatus = 'planned' | 'working' | 'waiting' | 'needs_you' | 'done' | 'canceled';
export const OPEN_STATUSES: ItemStatus[] = ['planned', 'working', 'waiting', 'needs_you'];
// One question of a Needs you item, as plain text with up to six options (the recommended one counted from 1). The
// owner's answer or skip is kept here while other questions of the same item are still open.
// VI: Một câu hỏi của item Cần bạn, dạng chữ thường với tối đa sáu lựa chọn (lựa chọn gợi ý đếm từ 1). Câu trả lời hay
// VI: lượt bỏ qua của chủ được giữ ở đây khi các câu khác của cùng item còn đang mở.
export type ItemQuestion = { text: string; options?: string[]; recommended?: number; answer?: string; skipped?: boolean };
// `bot` is who wrote it, once the item has moved to another bot. VI: `bot` là bot đã viết, khi item đã chuyển sang bot khác.
export type ItemComment = { at: number; by: 'bot' | 'owner'; text: string; bot?: { id: string; name: string }; given?: { from: string; to: string; note?: string } };
export type ItemPlace = { botId: string; name: string; number: number };
export type BotItem = {
   botId: string;
   number: number;
   title: string;
   description?: string;
   doneMeans?: string;
   status: ItemStatus;
   ask?: string;
   options?: string[];
   recommended?: number;
   // Every question while the item needs its owner; ask, options and recommended repeat the first open one, for the
   // phone and readers that know only one question.
   // VI: Mọi câu hỏi khi item cần chủ; ask, options và recommended lặp lại câu đang mở đầu tiên, cho điện thoại và nơi
   // VI: đọc chỉ biết một câu hỏi.
   questions?: ItemQuestion[];
   // When the questions were asked or last changed: the version the app sends back with an answer, so an answer to
   // questions since replaced is refused. VI: Lúc câu hỏi được hỏi hay đổi lần cuối: phiên bản app gửi kèm câu trả lời,
   // VI: để câu trả lời cho bộ câu đã bị thay bị từ chối.
   askedAt?: number;
   note?: string;
   // `given` is the owner giving the item to another bot. VI: `given` là lúc chủ giao item cho bot khác.
   comments: ItemComment[];
   chatId?: string;
   // Given by the owner from another bot, or to one (DTD-1873): numbers count per bot, so the item goes on under the
   // other bot's next number and this one stays behind, closed, pointing at it.
   // VI: Được chủ giao từ bot khác, hoặc cho bot khác (DTD-1873): số đếm riêng theo bot, nên item tiếp tục dưới số kế tiếp
   // VI: của bot kia, còn item này ở lại, đã đóng, và trỏ tới nó.
   from?: ItemPlace;
   to?: ItemPlace;
   createdAt: number;
   updatedAt: number;
   closedAt?: number;
};
export type Suggestion = {
   id: string;
   botId: string;
   title: string;
   why: string;
   ask: string;
   link?: string;
   status: 'open' | 'started' | 'dismissed' | 'replaced';
   runChatId: string;
   createdAt: number;
};
// A new bot another bot proposed (DTD-1814). Only the owner makes it, from its card. VI: Bot mới do bot khác đề xuất (DTD-1814). Chỉ chủ tạo nó, từ thẻ.
export type BotOffer = {
   id: string;
   botId: string;
   // The chat that is told what the owner chose. VI: Chat được báo chủ đã chọn gì.
   chatId: string;
   status: 'open' | 'created' | 'dismissed';
   name: string;
   purpose: string;
   does: string;
   doesNot: string;
   handsOver?: string;
   agent: ChatAgent;
   model?: string;
   effort?: string;
   permissionMode: 'default' | 'bypassPermissions';
   project?: string;
   picture: BotPicture;
   createdAt: number;
   decidedAt?: number;
   madeBotId?: string;
};
// Its SOUL.md, also what the New bot dialog shows to edit. VI: SOUL.md của nó, cũng là phần hộp New bot hiện để sửa.
export const identityOf = ({ purpose, does, doesNot, handsOver }: BotOffer) =>
   [purpose, `## What I do\n\n${does}`, `## What I do not do\n\n${doesNot}`, ...(handsOver ? [`## Who I hand over to\n\n${handsOver}`] : [])].join('\n\n');
export type AutomationRun = {
   id: string;
   at: number;
   trigger: 'scheduled' | 'manual';
   chatId?: string;
   status: 'started' | 'failed' | 'missed';
   error?: string;
};
export type Automation = {
   id: string;
   botId: string;
   name: string;
   prompt: string;
   schedule: Schedule;
   runsIn: 'new' | 'home';
   enabled: boolean;
   nextRunAt?: number;
   lastRunAt?: number;
   createdAt: number;
   // Made in a turn another bot's request opened: its runs go on with that chain, so waiting a minute is no way around
   // the limit. VI: Được tạo trong lượt do yêu cầu của bot khác mở: các lần chạy tiếp tục chuỗi đó, để chờ một phút không
   // VI: phải là cách né giới hạn.
   chain?: Chain;
   runs: AutomationRun[];
};


// A bot as the app lists it: its record and what is derived for the sidebar and its Home column.
// VI: Bot như app liệt kê: bản ghi cùng những gì suy ra cho sidebar và cột Home.
export type BotPicture = { mascot: number; color: string; image?: boolean };
export const MASCOTS = 8;

// What a bot says as its whole final message to stay silent. A message that is only this is never shown,
// summarised or notified; one that merely contains it is an ordinary message.
// VI: Câu bot nói làm toàn bộ tin cuối để im lặng. Tin chỉ có đúng câu này không bao giờ được hiện, tóm tắt hay
// VI: thông báo; tin chỉ có chứa nó là tin bình thường.
export const QUIET = '[quiet]';
export const isQuiet = (text: string) => text.trim() === QUIET;

// A chat whose turn has ended while work it started (a subagent, a test run) still runs: it is not done yet.
// VI: Chat đã hết lượt mà việc nó mở (subagent, lượt test) còn chạy: nó chưa xong.
export const runsBehind = (state?: Pick<ChatState, 'status' | 'background'>) =>
   state?.status === 'idle' && !!state.background?.length;

export type BotView = Bot & {
   home: string;
   // The bot's own image as a data URL, when it has one. VI: Ảnh riêng của bot dạng data URL, nếu có.
   pictureUrl?: string;
   // The first line of its SOUL.md, for lists that offer bots. VI: Dòng đầu trong SOUL.md, cho các danh sách gợi ý bot.
   about: string;
   working: number;
   waiting: number;
   needsYou: number;
   lastText: string;
   lastActivityAt: number;
   items: (BotItem & { stale: boolean })[];
   suggestions: Suggestion[];
   offers: BotOffer[];
   automations: (Automation & { describe: { vi: string; en: string } })[];
   lookNextAt?: number;
   memoryChanges: {
      id: string;
      at: number;
      by: string;
      added: string[];
      removed: string[];
      undoable: boolean;
      edit?: { file: string; added: number; removed: number };
   }[];
};
export type AutomationView = Automation & { botName: string; describe: { vi: string; en: string } };

// The repo a bot's saved project names, for the daemon (worktree.create) and the pane alike. A path matches first:
// either slash and a trailing slash are ignored, letter case only on Windows (`windows`), where the file system
// ignores it; elsewhere /src/App and /src/app are two folders. Otherwise the value is an older bot's project name
// (the Home column once saved names): exactly one repo with that spelling, else exactly one ignoring case. A name
// two repos share is 'ambiguous' and resolves to nothing until the owner picks one; no match is undefined.
// VI: Repo mà project đã lưu của bot chỉ tới, dùng chung cho daemon (worktree.create) và pane. Đường dẫn khớp trước:
// VI: bỏ qua loại dấu gạch và gạch cuối, chỉ bỏ qua hoa thường trên Windows (`windows`), nơi hệ thống file bỏ qua nó;
// VI: chỗ khác /src/App và /src/app là hai thư mục. Nếu không, giá trị là tên dự án của bot cũ (cột Home từng lưu
// VI: tên): đúng một repo cùng cách viết, nếu không thì đúng một repo khi bỏ qua hoa thường. Tên mà hai repo cùng
// VI: có là 'ambiguous' và không trỏ tới repo nào đến khi chủ bot chọn; không khớp là undefined.
export function boundRepo<Repo extends { displayName: string; path: string }>(
   repos: Repo[],
   project: string | undefined,
   windows: boolean
): Repo | 'ambiguous' | undefined {
   const saved = project?.trim();
   if (!saved) return undefined;
   const key = (path: string) => path.trim().replaceAll('\\', '/').replace(/\/+$/, '');
   const byPath =
      repos.find(({ path }) => key(path) === key(saved)) ??
      (windows ? repos.find(({ path }) => key(path).toLowerCase() === key(saved).toLowerCase()) : undefined);
   if (byPath) return byPath;
   const exact = repos.filter(({ displayName }) => displayName.trim() === saved);
   const named = exact.length ? exact : repos.filter(({ displayName }) => displayName.trim().toLowerCase() === saved.toLowerCase());
   return named.length > 1 ? 'ambiguous' : named[0];
}
