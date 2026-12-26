// Orchestration in the session daemon, after Orca's (src/main/runtime/orchestration/*): an agent
// starts workers — each a chat of the agent it names, usually in a child worktree — and they talk by
// mail. A worker's mail wakes its coordinator: a chat gets it whole as its next message, an agent at
// rest in a terminal is told to run `flowie check`. Agents never poll. A worker ends three ways: settled (it said done),
// ended (its chat closed; mail opens it again) or destroyed (its worktree is gone). Everything is kept
// in orchestration.json, written whole, so a restarted daemon knows its workers.
// VI: Điều phối trong daemon phiên, theo Orca: một agent mở worker — mỗi worker là một chat của agent được
// VI: chỉ định, thường ở worktree con — và chúng trao đổi bằng thư. Thư của worker đánh thức agent điều phối:
// VI: chat nhận nguyên thư làm tin nhắn kế tiếp, agent đang nghỉ trong terminal được bảo chạy `flowie check`. Agent không bao giờ hỏi
// VI: vòng. Worker kết thúc theo ba cách: settled (đã báo xong), ended (chat đã đóng; thư sẽ mở lại) hoặc
// VI: destroyed (worktree đã mất). Mọi thứ lưu trong orchestration.json, ghi trọn, để daemon mở lại vẫn biết
// VI: các worker của nó.
import { writeWhole } from './whole-file';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { nearestEffort, tierOf, tiersOf } from './accounts';
import { Problem } from './git';
import { BROWSER_TOOL } from './local-page';
import { nameOfTask, sanitizeWorktreeName } from './naming';
import { GUIDES, workerPreamble } from './orchestration-guide';
import type { ChatChange } from './chat';
import type { Hears } from './terminal-agents';
import { MOST_HOPS, type Bot, type Chain } from './bot-types';
import type { AgentId, CancelReason, ChatAnswer, ChatModel, ChatPermissionMode, ChatRecord, ChatState, RunsFrom, Settings } from './types';

const AGENTS = new Set<AgentId>(['claude', 'codex', 'antigravity', 'opencode']);
const NAMES: Record<AgentId, string> = {
   claude: 'Claude Code',
   codex: 'Codex',
   antigravity: 'Antigravity',
   opencode: 'OpenCode',
};
// Permission modes from the narrowest to the widest. VI: Các chế độ quyền từ hẹp nhất tới rộng nhất.
export const MODES: ChatPermissionMode[] = ['plan', 'default', 'acceptEdits', 'auto', 'bypassPermissions'];
// How long `flowie check --wait` waits for mail. VI: `flowie check --wait` chờ thư bao lâu.
const WAIT = 10 * 60_000;
// How much mail is kept, in pieces and in characters: the whole mailbox is written on every change.
// VI: Giữ bao nhiêu thư, theo số thư và số ký tự: cả hộp thư được ghi lại mỗi lần thay đổi.
const MOST_MAIL = 2000;
const MOST_TEXT = 2_000_000;
// The longest one mail may be. VI: Một thư dài nhất chừng này.
const LONGEST = 20_000;
// What a caller nobody can tell apart may still run: it changes nothing and reads no one's mail.
// VI: Những gì người gọi không xác định được vẫn chạy được: không thay đổi gì và không đọc thư của ai.
const ANYONE = new Set(['skills.get', 'skills.list', 'worktree.list', 'worktree.show', 'worker.list']);

// Who runs a command: the chat or terminal it came from, and its worktree.
// VI: Ai chạy lệnh: chat hay terminal mà lệnh đến từ đó, và worktree của nó.
export type Caller = { chatId?: string; ptyId?: string; worktreeId?: string; cwd?: string };

export type Worker = {
   id: string;
   name: string;
   agent: AgentId;
   worktreeId: string;
   chatId: string;
   coordinator: string;
   coordinatorName: string;
   depth: number;
   task: string;
   status: 'running' | 'settled' | 'ended' | 'destroyed';
   keepOpen: boolean;
   // Its worktree was made for it (new-child), so a cleanup may take it. VI: Worktree được tạo cho nó (new-child), nên việc dọn được xóa.
   ownWorktree?: boolean;
   summary?: string;
   // Given more work with a hand-off after it said done, until it says done again. VI: Được giao thêm việc bằng hand-off sau khi báo xong, tới khi báo xong lần nữa.
   again?: boolean;
   // The bot item it works on (`--item <n>`), only for a worker a bot's chat started; the item's detail shows it
   // as a chip. VI: Item của bot mà worker làm (`--item <n>`), chỉ với worker do chat của bot mở; chi tiết item
   // VI: hiện nó thành một chip.
   item?: number;
   // What it was started with, and where each came from (`runsWith`). VI: Những gì nó được mở với, và mỗi thứ lấy từ đâu (`runsWith`).
   model?: string;
   effort?: string;
   from?: RunsFrom;
   startedAt: number;
   doneAt?: number;
   // Workers it starts after (--after), by id; gone once it has its task. VI: Các worker mà nó chờ (--after), theo id; hết khi nó đã nhận việc.
   after?: string[];
   // Its done report waits for the coordinator's other --join workers. VI: Báo cáo xong của nó chờ các worker --join khác của coordinator.
   join?: boolean;
   // Runs without the person's MCP servers (daemon.ts rulesOf). VI: Chạy không có MCP server của người dùng (rulesOf trong daemon.ts).
   noMcp?: boolean;
   // Requests its coordinator was told about and that are still open, by id. VI: Các yêu cầu coordinator đã được báo và còn mở, theo id.
   asked?: string[];
   // The owner's post in a group chat it was last given work for (rooms.ts), so stopping that post ends it.
   // VI: Bài của owner trong group chat mà nó được giao việc gần nhất (rooms.ts), để dừng bài đó thì nó kết thúc.
   root?: string;
};
export type Shown = Worker & { said?: Pick<Mail, 'type' | 'text' | 'at' | 'own'> };
type Approval = Extract<ChatRecord, { kind: 'approval' }>;
// Said done, with no new work handed to it since. VI: Đã báo xong, và từ đó chưa được giao thêm việc.
const finished = ({ summary, again }: Worker) => summary !== undefined && !again;

export type Mail = {
   id: string;
   from: string;
   fromName: string;
   to: string;
   type: string;
   text: string;
   at: number;
   read: boolean;
   // Meant to wake whoever it is for, now or with their next turn; mail from someone other than a worker's own
   // coordinator is only kept, for `flowie check`. VI: Dành để đánh thức người nhận, ngay hoặc ở lượt kế tiếp của họ; thư
   // VI: từ người không phải coordinator của worker chỉ được giữ, cho `flowie check`.
   wakes?: boolean;
   // Waits for the coordinator's other --join workers, so no turn hands it over yet. VI: Chờ các worker --join khác của coordinator, nên chưa lượt nào chuyển nó.
   hold?: boolean;
   // The worker's request this mail tells of. VI: Yêu cầu của worker mà thư này báo.
   about?: string;
   // The agent in the terminal it is for was told of it. VI: Agent trong terminal nhận thư đã được báo về nó.
   told?: boolean;
   // No agent was in that terminal when it came, so it is the person's alone; and an agent there may still have to hear what the
   // person has seen. VI: Lúc thư tới không có agent nào trong terminal đó, nên thư chỉ dành cho người dùng; còn agent ở đó vẫn có
   // VI: thể phải nghe điều người dùng đã xem.
   aside?: boolean;
   seen?: boolean;
   // The worker's own last words, in mail Flowie wrote for it. VI: Lời cuối của chính worker, trong thư do Flowie viết thay nó.
   own?: string;
   // The bot request this mail carries (its own id), answers or tells of, and the chain a turn it opens goes on with.
   // VI: Yêu cầu giữa bot mà thư này mang (chính id của nó), trả lời hay báo về, và chuỗi mà lượt nó mở ra tiếp tục.
   request?: string;
   chain?: Chain;
};

// A question or hand-off one bot sent another (DTD-1872), kept so the owner can see who asked whom, the asker hears
// exactly once when nobody answers, and a daemon that starts again neither loses nor repeats it.
// VI: Câu hỏi hay việc một bot gửi bot khác (DTD-1872), được giữ để owner xem được ai nhờ ai, bên hỏi được báo đúng một lần
// VI: khi không ai trả lời, và daemon mở lại không làm mất hay lặp nó.
export type BotRequest = Chain & {
   id: string;
   type: 'question' | 'handoff';
   // The chat that asked (a bot's, or its worker's), its bot, and what it is called.
   // VI: Chat đã hỏi (của bot, hoặc của worker nó mở), bot của chat đó, và tên gọi.
   chat: string;
   bot: string;
   name: string;
   // The bot asked, and its Home Chat then. VI: Bot được hỏi, và Home Chat của nó lúc đó.
   to: string;
   toName: string;
   toChat: string;
   text: string;
   status: 'open' | 'answered' | 'unanswered';
   // Why nobody answered, when the owner can be told in a few words. VI: Vì sao không ai trả lời, khi nói được với owner bằng vài chữ.
   reason?: 'ended' | 'failed' | 'paused' | 'removed';
   turn?: number;
   at: number;
   closedAt?: number;
};
// A request as the app shows it on its cards. VI: Một yêu cầu như app hiện trên các thẻ của nó.
export type RequestView = Pick<BotRequest, 'id' | 'type' | 'chat' | 'bot' | 'to' | 'toName' | 'toChat' | 'status' | 'reason' | 'at' | 'closedAt'>;

type Saved = { workers: Worker[]; mail: Mail[]; requests: Record<string, unknown>; asked: BotRequest[]; chains: Record<string, Chain> };

// How many requests are kept. VI: Giữ bao nhiêu yêu cầu.
const MOST_ASKED = 500;
const higher = (one?: Chain, other?: Chain) => (!one || (other && other.hops > one.hops) ? other : one);

// How a running worker's chat is followed, after Orca's turn stops (runtime/orchestration/workers/turn-stops):
// `quiet` is how long a turn must stay ended before it counts (a queued message may start the next one at once),
// `wake` how long an agent gets to go on by itself after its background work ends before Flowie wakes it, and
// `stall` how long a busy worker may go without a new record before its coordinator hears.
// VI: Cách theo dõi chat của worker đang chạy, theo turn stops của Orca: `quiet` là lượt phải dừng bao lâu mới tính
// VI: (tin trong hàng đợi có thể mở lượt kế ngay), `wake` là agent được bao lâu để tự làm tiếp sau khi việc nền xong
// VI: trước khi Flowie đánh thức nó, và `stall` là worker đang bận được im bao lâu trước khi coordinator được báo.
// `ack` is how long `flowie check` has to say it printed the mail it was given.
// VI: `ack` là `flowie check` có bao lâu để báo đã in thư nó nhận.
// `ask` is how long a person has to answer a worker's request before its coordinator hears of it.
// VI: `ask` là người dùng có bao lâu để trả lời yêu cầu của worker trước khi coordinator được báo.
export type Pace = { quiet: number; wake: number; stall: number; ack: number; ask: number };

const CANCELLED: Record<CancelReason, string> = {
   dismissed: 'its chat was closed',
   aborted: 'its turn was stopped',
   turnEnded: 'its turn ended',
   agentEnded: 'its agent stopped running',
   restarted: 'Flowie restarted, which also ended its turn',
   superseded: 'its agent withdrew the request',
};

// What is known of one worker's chat between its state changes; kept in memory only, as the chat is.
// VI: Những gì biết về chat của một worker giữa các lần đổi trạng thái; chỉ giữ trong bộ nhớ, như chat.
type Watch = {
   busy: boolean;
   failed: boolean;
   // Waiting on an approval: the stall clock stops, as the worker waits on a person, not on its agent.
   // VI: Đang chờ duyệt: đồng hồ báo kẹt dừng, vì worker chờ người chứ không chờ agent của nó.
   paused: boolean;
   // The turn start identifies a wake; activity drives the stall clock, and only the worker's own mail counts as speaking.
   // VI: Thời điểm bắt đầu lượt dùng để định danh lần đánh thức; hoạt động tính thời gian báo kẹt, và chỉ thư do worker gửi mới tính là đã lên tiếng.
   since: number;
   active: number;
   spoke: boolean;
   background: { id: string; description: string }[];
   stalled: boolean;
   quiet?: NodeJS.Timeout;
   wake?: NodeJS.Timeout;
   stall?: NodeJS.Timeout;
};
type Place = { id: string; name: string; path: string; branch?: string; parentWorktreeId?: string };

// What orchestration needs from the daemon around it. VI: Những gì điều phối cần từ daemon chứa nó.
export interface OrchestrationHost {
   openChat(chatId: string, worktreeId: string, agent: AgentId, folder: string, change?: ChatChange): void;
   // The models an agent offers, `default` first; asked of the agent when not known yet.
   // VI: Các model một agent có, `default` đứng đầu; chưa biết thì hỏi agent.
   models?(agent: AgentId): Promise<ChatModel[]>;
   message(chatId: string, text: string): Promise<void>;
   // `done` hears once whether the agent took the message as a turn (chat.ts `notify`).
   // VI: `done` được báo một lần agent có nhận tin thành một lượt không (`notify` trong chat.ts).
   notify(chatId: string, card: ChatRecord, text: string, done?: (delivered: boolean) => void, mails?: string[]): Promise<void>;
   // What became of mail given to a chat before (chat.ts `fate`). VI: Chuyện gì đã xảy ra với thư từng đưa cho chat (`fate` trong chat.ts).
   fate?(chatId: string, mailId: string): 'new' | 'seen' | 'unsure';
   // A request still open in a chat, and the answer to it. VI: Một yêu cầu còn mở trong chat, và câu trả lời cho nó.
   approval?(chatId: string, id: string): Approval | undefined;
   answer?(chatId: string, id: string, answer: ChatAnswer): void;
   note(chatId: string, card: ChatRecord): void;
   closeChat(chatId: string): void;
   chatAgent(chatId: string): AgentId | undefined;
   // What a chat runs with now; `runs` names the model behind `default` when it is known.
   // VI: Chat đang chạy bằng gì; `runs` là tên model đứng sau `default` khi đã biết.
   chatRuns?(chatId: string): { agent: AgentId; model: string; effort: string; runs?: string } | undefined;
   // The person's own model for each tier (accounts.ts `readTiers`). VI: Model người dùng tự chọn cho từng bậc (`readTiers` trong accounts.ts).
   tiers?(): unknown;
   // The permission mode a chat runs with now (for a bot's chat, the bot's). VI: Chế độ quyền chat đang chạy (chat của bot thì là của bot).
   chatPermission?(chatId: string): ChatPermissionMode | undefined;
   // Whether an agent in a terminal would hear what is typed there now (terminal-agents.ts). VI: Agent trong terminal có nhận được chữ gõ vào đó lúc này không (terminal-agents.ts).
   hears?(ptyId: string): Hears;
   // The records changed: a worker, or mail about one, which no chat's state tells. VI: Bản ghi đã đổi: một worker, hoặc thư về nó, điều mà trạng thái chat không báo.
   saved?(): void;
   typeInto(ptyId: string, text: string): void;
   // How a chat's last turn ended: what the agent said, and the error when it failed (a dead provider, a usage
   // limit). VI: Lượt cuối của chat kết thúc thế nào: agent đã nói gì, và lỗi khi thất bại (provider chết, chạm giới hạn usage).
   turnOf?(chatId: string): { reply: string; failed: boolean; error?: string };
   // Called when what `pending()` answers may have changed. VI: Gọi khi câu trả lời của `pending()` có thể đã đổi.
   changed?(): void;
   // Asks the app, which owns the worktrees; fails when the app is closed.
   // VI: Hỏi app, nơi quản lý worktree; lỗi khi app đang đóng.
   ask(method: string, args: unknown[]): Promise<unknown>;
   emit(channel: string, ...values: unknown[]): void;
   // The chats open and terminals running in a worktree. VI: Các chat đang mở và terminal đang chạy trong một worktree.
   liveIn?(worktreeId: string): { chats: string[]; ptys: string[] };
   // Whether a chat in a turn or a live terminal is in a worktree. VI: Worktree có chat đang trong lượt hay terminal còn sống không.
   busyIn?(worktreeId: string): boolean;
   // The worktree a verified chat or terminal works in. VI: Worktree mà chat hay terminal đã xác thực đang làm trong đó.
   placeOf?(caller: Caller): string | undefined;
   settings(): Settings['orchestration'];
   // When the person last used a worktree. VI: Lần cuối người dùng dùng worktree.
   usedAt?(worktreeId: string): number | undefined;
   // The project attached to the bot a "bot::<folder>" worktree id stands for, when there is one.
   // VI: Dự án gắn với bot mà worktree id "bot::<thư mục>" đại diện, nếu có.
   projectOf?(worktreeId: string): string | undefined;
   // Whether the bot that owns a verified chat has item n, the claimed worktree agreeing when it names a bot.
   // VI: Bot sở hữu chat đã xác thực có item n không, worktree tự khai phải khớp khi nó chỉ một bot.
   hasItem?(chatId: string, worktreeId: string | undefined, number: number): boolean;
   // The bots, for mail between them; `openBot` opens a bot's chat that is not open, and does nothing for others.
   // VI: Các bot, cho thư giữa chúng; `openBot` mở chat của bot chưa mở, và không làm gì với chat khác.
   bots?(): Bot[];
   openBot?(chatId: string): Promise<void>;
   // For a member's chat in a group chat (rooms.ts): the members mail may go to with their chats there, how often work was
   // passed on for the owner's post, and whether the owner stopped it. `reached` hears of mail that went to a member.
   // VI: Cho chat của thành viên trong group chat (rooms.ts): các thành viên thư được gửi tới kèm chat của họ ở đó, việc đã được
   // VI: chuyển bao nhiêu lần cho bài của owner, và owner đã dừng bài đó chưa. `reached` được báo về thư đã tới một thành viên.
   roomOf?(chatId: string): { name: string; chats: Record<string, string>; hops: number; stopped: boolean } | undefined;
   stopped?(root?: string): boolean;
   reached?(chatId: string, botId: string, passed: boolean, byWorker: boolean): void;
   // Tells the owner something in a bot's chat and as a notification. VI: Báo owner một điều trong chat của bot và bằng thông báo.
   tellOwner?(chatId: string, bot: Bot, said: { vi: string; en: string }): void;
}

const text = (value: unknown, most = LONGEST) =>
   typeof value === 'string' ? value.trim().slice(0, most) : '';
// What a question asks and offers; empty for a request that is not a question. VI: Câu hỏi hỏi gì và đưa lựa chọn nào; rỗng nếu yêu cầu không phải câu hỏi.
const questionsOf = ({ toolName, input }: Approval) =>
   toolName !== 'AskUserQuestion' || !Array.isArray(input.questions)
      ? []
      : (input.questions as { question?: unknown; options?: { label?: unknown }[] }[]).map(({ question, options }) => ({
           question: String(question ?? ''),
           options: (Array.isArray(options) ? options : []).map(({ label }) => String(label ?? '')),
        }));
// How long a bot's worktree without a commit stays after its last use. VI: Worktree của bot chưa có commit được giữ bao lâu sau lần dùng cuối.
const UNUSED_MS = 7 * 24 * 60 * 60_000;

const keyOf = ({ chatId, ptyId }: Caller) =>
   chatId ? `chat:${chatId}` : ptyId ? `pty:${ptyId}` : 'cli';

export class Orchestration {
   private saved: Saved = { workers: [], mail: [], requests: {}, asked: [], chains: {} };
   private readonly waiting = new Map<string, Set<(mail: Mail[]) => void>>();
   // Mail on its way to a chat or a `flowie check`, by id (see `hand` and `giveOut`).
   // VI: Thư đang trên đường tới một chat hay một `flowie check`, theo id (xem `hand` và `giveOut`).
   private readonly sending = new Set<string>();
   // Mail `flowie check` gave out and has not confirmed yet, by id, with its deadline. VI: Thư `flowie check` đã đưa ra mà chưa được xác nhận, theo id, kèm hạn chờ.
   private readonly unconfirmed = new Map<string, NodeJS.Timeout>();
   // Chats in a turn, so mail is handed over when a turn starts, not on every state a busy chat publishes (Stop
   // publishes while it gives queued mail back). VI: Chat đang trong lượt, để thư được chuyển khi lượt bắt đầu, không phải
   // VI: mỗi lần chat đang bận công bố trạng thái (Stop công bố trong lúc trả thư đang xếp hàng).
   private readonly turning = new Set<string>();
   private readonly timers = new Map<string, NodeJS.Timeout>();
   // Removals asked by `flowie worktree rm` that the app is carrying out, each under a ticket of its own
   // with the worktree and who asked, so two removals of one worktree never share or clear each other's
   // check. VI: Các lần xoá do `flowie worktree rm` yêu cầu mà app đang thực hiện, mỗi lần một vé riêng kèm worktree và
   // VI: người yêu cầu, để hai lần xoá cùng worktree không bao giờ dùng chung hay xoá mất kiểm tra của nhau.
   private readonly removing = new Map<string, { worktreeId: string; check: () => void }>();
   // Workers' open requests, by chat id and request id, with the wait before the coordinator hears.
   // VI: Các yêu cầu còn mở của worker, theo id chat và id yêu cầu, kèm lần chờ trước khi báo coordinator.
   private readonly asking = new Map<string, NodeJS.Timeout>();
   // The mail that cards about to open a turn bring, by card id; which turn a chat is in; and the chats whose ended turn is
   // about to be checked for bot requests left unanswered. VI: Thư mà các thẻ sắp mở lượt mang theo, theo id thẻ; chat đang
   // VI: ở lượt nào; và các chat có lượt vừa xong sắp được kiểm tra còn yêu cầu nào của bot chưa trả lời.
   private readonly opening = new Map<string, Mail[]>();
   private readonly turnOf = new Map<string, number>();
   private turnsMade = Date.now();
   private readonly settling = new Map<string, NodeJS.Timeout>();
   private readonly behind = new Set<string>();
   // Chains the owner was told had reached the limit. VI: Các chuỗi mà owner đã được báo là chạm giới hạn.
   private readonly told = new Set<string>();
   // Workers being given their task, so two triggers never give it twice. VI: Worker đang được giao việc, để hai lần kích hoạt không giao hai lần.
   private readonly starting = new Set<string>();
   // Running workers' chats, by chat id. VI: Chat của các worker đang chạy, theo id chat.
   private readonly watches = new Map<string, Watch>();
   private readonly pace: Pace;

   constructor(
      private readonly file: string,
      private readonly host: OrchestrationHost,
      private readonly closeAfter = Number(process.env.FLOWIE_WORKER_CLOSE_MS) || 120_000,
      pace: Partial<Pace> = {}
   ) {
      this.pace = {
         quiet: Number(process.env.FLOWIE_WORKER_QUIET_MS) || 1500,
         wake: Number(process.env.FLOWIE_WORKER_WAKE_MS) || 30_000,
         stall: Number(process.env.FLOWIE_WORKER_STALL_MS) || 15 * 60_000,
         ack: 10_000,
         ask: Number(process.env.FLOWIE_WORKER_ASK_MS) || 5000,
         ...pace,
      };
      try {
         const saved = JSON.parse(readFileSync(file, 'utf8')) as Partial<Saved>;
         this.saved = {
            workers: Array.isArray(saved.workers) ? saved.workers : [],
            mail: Array.isArray(saved.mail) ? saved.mail : [],
            requests: saved.requests && typeof saved.requests === 'object' ? saved.requests : {},
            asked: Array.isArray(saved.asked) ? saved.asked : [],
            chains: saved.chains && typeof saved.chains === 'object' ? saved.chains : {},
         };
      } catch {
         // No orchestration yet, or a damaged file that starts again empty. VI: Chưa có, hoặc file hỏng.
      }
      this.trim();
   }

   private save() {
      writeWhole(this.file, JSON.stringify(this.saved));
      this.host.saved?.();
   }

   workers() {
      return this.saved.workers;
   }

   // The workers as the app shows them. `said` is what one told a terminal that has not heard it: no agent is there to read it, or
   // it cannot be told now, so the person reads it instead.
   // VI: Các worker như app hiện chúng. `said` là điều worker báo cho một terminal chưa biết: ở đó không có agent để đọc, hoặc
   // VI: lúc này chưa báo được, nên người dùng đọc thay.
   shown(): Shown[] {
      return this.saved.workers.map((worker) => {
         const said = worker.coordinator.startsWith('pty:') && this.host.hears?.(worker.coordinator.slice(4)) !== 'later'
            ? this.untold(worker.coordinator).findLast(({ from, type, seen }) => from === worker.id && !seen && !type.startsWith('approval'))
            : undefined;
         return said ? { ...worker, said: { type: said.type, text: said.text, at: said.at, own: said.own } } : worker;
      });
   }

   private untold = (coordinator: string) =>
      this.saved.mail.filter((mail) => mail.to === coordinator && mail.wakes && !mail.hold && !mail.told && !mail.read && !this.sending.has(mail.id));

   // Tells the agent in a terminal to read its mail, once for all that waits: when mail comes, and again when the agent's turn
   // ends. Nothing is ever typed into a shell, or after words the person has half typed.
   // VI: Bảo agent trong terminal đọc thư, một lần cho mọi thư đang chờ: khi thư tới, và lần nữa khi lượt của agent kết thúc.
   // VI: Không bao giờ gõ gì vào shell, hay vào sau chữ người dùng đang gõ dở.
   tellTerminal(ptyId: string) {
      const mail = this.untold(`pty:${ptyId}`).filter(({ aside }) => !aside);
      if (!mail.length || this.host.hears?.(ptyId) !== 'yes') return;
      this.host.typeInto(ptyId, 'run `flowie check`\r');
      for (const one of mail) one.told = true;
      this.save();
   }

   requests(): RequestView[] {
      return this.saved.asked.map(({ id, type, chat, bot, to, toName, toChat, status, reason, at, closedAt }) => ({ id, type, chat, bot, to, toName, toChat, status, reason, at, closedAt }));
   }

   private workerOf(caller: Caller) {
      return caller.chatId
         ? this.saved.workers.find(({ chatId }) => chatId === caller.chatId)
         : undefined;
   }

   private nameOf(caller: Caller) {
      const worker = this.workerOf(caller);
      if (worker) return `worker ${worker.name}`;
      const agent = caller.chatId ? this.host.chatAgent(caller.chatId) : undefined;
      return agent ? (NAMES[agent] ?? agent) : caller.ptyId ? 'a terminal agent' : 'the Flowie CLI';
   }

   // --parent <id>, "current" (the worktree the command ran in, the default) or "none".
   // VI: --parent <id>, "current" (worktree nơi lệnh chạy, mặc định) hoặc "none".
   private parentOf(options: Record<string, unknown>, caller: Caller) {
      if (options.parent === 'none') return undefined;
      const given = text(options.parent);
      return given && given !== 'current' ? given : caller.worktreeId;
   }

   private projectOf(caller: Caller) {
      return caller.worktreeId ? this.host.projectOf?.(caller.worktreeId) : undefined;
   }

   // `--item <n>`: the item of the calling bot this worker works on. Refused unless the caller is a verified chat
   // of a bot that has item n; the bot is the chat's, not the worktree the caller names, so a chip never points at
   // another bot's item or at nothing.
   // VI: `--item <n>`: item của bot đang gọi mà worker này làm. Bị từ chối trừ khi người gọi là chat đã xác thực của
   // VI: một bot có item n; bot là của chat, không phải worktree người gọi nêu, để chip không bao giờ trỏ tới item
   // VI: của bot khác hay tới item không có.
   private itemOf(options: Record<string, unknown>, caller: Caller) {
      if (options.item === undefined) return undefined;
      const number = typeof options.item === 'string' || typeof options.item === 'number' ? Number(options.item) : NaN;
      if (!Number.isInteger(number) || number < 1 || !caller.chatId || this.host.hasItem?.(caller.chatId, caller.worktreeId, number) !== true) {
         throw new Problem(
            '--item cần số của một item thuộc bot đang chạy lệnh (flowie bot item list).',
            '--item takes the number of an item of the bot running the command (see flowie bot item list).'
         );
      }
      return number;
   }

   // The worker a command names: an exact id wins, whoever started it; a name is looked up only among the
   // caller's own workers still at work, and a name two of them share asks for the id. An ended worker is
   // reached by its id only, so an old worker with a reused name is never woken by mistake.
   // VI: Worker mà lệnh nêu tên: id chính xác được ưu tiên, bất kể ai mở nó; tên chỉ được tìm trong các worker còn làm
   // VI: của chính người gọi, và tên mà hai worker trùng nhau thì yêu cầu id. Worker đã kết thúc chỉ gọi được bằng id,
   // VI: để worker cũ trùng tên không bao giờ bị đánh thức nhầm.
   private pick(selector: string, caller: Caller) {
      const byId = this.saved.workers.find(({ id }) => id === selector);
      if (byId) return byId;
      const named = this.saved.workers.filter(
         ({ coordinator, name, status }) =>
            coordinator === keyOf(caller) && name === selector && (status === 'running' || status === 'settled')
      );
      if (named.length > 1) {
         throw new Problem(
            `Có ${named.length} worker tên ${selector}; hãy dùng id (flowie worker list).`,
            `${named.length} workers are named ${selector}; give the id (flowie worker list).`
         );
      }
      if (!named[0]) {
         throw new Problem('Không có worker này.', `There is no worker ${selector || '(give its id)'}.`);
      }
      return named[0];
   }

   // `flowie worktree rm` from an agent removes a worktree only when everything alive in it is the caller's:
   // its own chat or terminal, or chats of workers it started. A worktree holding another coordinator's
   // worker, or a chat or terminal of someone else, is refused before anything is stopped; the person can
   // still remove it from Flowie Desktop.
   // VI: `flowie worktree rm` từ agent chỉ xoá worktree khi mọi thứ còn sống trong đó thuộc người gọi: chat hay terminal của
   // VI: chính nó, hoặc chat của worker nó đã mở. Worktree có worker của coordinator khác, hoặc chat hay terminal của người
   // VI: khác, bị từ chối trước khi dừng bất cứ gì; người dùng vẫn xoá được từ Flowie Desktop.
   // The id is first looked up exactly as `worktree.show` does, so another spelling of the same folder (a
   // trailing slash, other letter case, backslashes) cannot pass the check under one id and be removed under
   // another; that one verified id is checked, stopped and removed. The check runs again in the daemon right
   // before the worktree's chats and terminals are stopped (`beforeKill`, by this request's ticket), as the
   // app answers in between.
   // VI: Id được tra chính xác như `worktree.show` trước, để cách viết khác của cùng thư mục (dấu gạch chéo cuối, chữ
   // VI: hoa thường khác, dấu gạch ngược) không qua được kiểm tra dưới id này rồi bị xoá dưới id khác; chỉ đúng id đã xác
   // VI: minh đó được kiểm tra, dừng và xoá. Kiểm tra chạy lại trong daemon ngay trước khi dừng chat và terminal của
   // VI: worktree (`beforeKill`, theo vé của chính yêu cầu này), vì app trả lời ở giữa hai bước.
   private async removeWorktree(given: string, caller: Caller) {
      const { id } = (await this.host.ask('worktree.show', [given])) as Place;
      this.removable(id, caller);
      const ticket = randomUUID();
      this.removing.set(ticket, { worktreeId: id, check: () => this.removable(id, caller) });
      try {
         return await this.host.ask('worktree.remove', [id, ticket]);
      } finally {
         this.removing.delete(ticket);
      }
   }

   // Called by the daemon right before it stops a worktree's chats and terminals. A removal from Flowie
   // Desktop carries no ticket and is the person's own; one from `flowie worktree rm` is checked again for
   // its own caller, and a ticket that is unknown, spent or for another worktree is refused.
   // VI: Daemon gọi ngay trước khi dừng chat và terminal của worktree. Lần xoá từ Flowie Desktop không có vé và là của
   // VI: chính người dùng; lần xoá từ `flowie worktree rm` được kiểm tra lại theo đúng người yêu cầu của nó, và vé lạ, đã
   // VI: dùng hay của worktree khác bị từ chối.
   beforeKill(worktreeId: string, ticket?: string) {
      if (ticket === undefined) return;
      const pending = this.removing.get(ticket);
      if (!pending || pending.worktreeId !== worktreeId) {
         throw new Problem('Yêu cầu xoá này đã hết hiệu lực.', 'This removal is no longer open.');
      }
      pending.check();
   }

   // `flowie worktree prune --merged [--dry-run]`: removes the worktrees the app finds merged (workspaces.ts
   // `mergedState`) that the caller could also remove with `worktree rm` (`removable`: nothing alive there
   // belongs to someone else) and that no worker runs in (`busyIn`), never the caller's own worktree, known
   // from its claimed id, its verified chat or terminal, or the folder the command runs in. Anything other
   // than exactly `--merged` and an optional boolean `--dry-run` is refused before anything is listed. Each
   // worktree is checked again as the daemon reserves it (by ticket) and by the app under that reservation.
   // Branches on the remote are left alone. --dry-run only says what would go.
   // VI: `flowie worktree prune --merged [--dry-run]`: xoá các worktree app thấy đã merge (`mergedState` trong
   // VI: workspaces.ts) mà người gọi cũng xoá được bằng `worktree rm` (`removable`: không gì còn sống trong đó thuộc người
   // VI: khác) và không có worker chạy (`busyIn`), không bao giờ là worktree của chính người gọi, biết qua id nó khai, chat
   // VI: hay terminal đã xác thực của nó, hoặc thư mục nơi lệnh chạy. Mọi thứ ngoài đúng `--merged` và `--dry-run` boolean
   // VI: tuỳ chọn bị từ chối trước khi liệt kê gì. Mỗi worktree được kiểm tra lại khi daemon giữ chỗ (theo vé) và bởi app
   // VI: khi đã giữ chỗ. Nhánh trên remote không bị đụng tới. --dry-run chỉ nói những gì sẽ bị xoá.
   private async pruneMerged(options: Record<string, unknown>, caller: Caller) {
      const unknown = Object.keys(options).filter((key) => !['merged', 'dryRun', 'requestId'].includes(key));
      if (options.merged !== true || unknown.length || !['undefined', 'boolean'].includes(typeof options.dryRun)) {
         throw new Problem(
            'Dùng đúng: flowie worktree prune --merged [--dry-run]; không xoá gì.',
            'Usage: flowie worktree prune --merged [--dry-run]; nothing was removed.'
         );
      }
      const own = new Set([caller.worktreeId, this.host.placeOf?.(caller)].filter(Boolean));
      // Canonical, so a junction or 8.3 alias of the worktree still counts as being in it.
      // VI: Đường dẫn chuẩn, để junction hay tên ngắn 8.3 của worktree vẫn tính là ở trong nó.
      const key = (path: string) => {
         try {
            return realpathSync.native(path).toLowerCase();
         } catch {
            return resolve(path).toLowerCase();
         }
      };
      const holdsCaller = ({ path }: Place) =>
         !!caller.cwd && (key(caller.cwd) === key(path) || key(caller.cwd).startsWith(`${key(path)}${sep}`));
      const idle = (place: Place) => {
         if (own.has(place.id) || holdsCaller(place) || this.host.busyIn?.(place.id)) return false;
         try {
            this.removable(place.id, caller);
            return true;
         } catch {
            return false;
         }
      };
      const merged = (await this.host.ask('worktree.merged', [])) as Place[];
      const chosen = merged.filter(idle);
      const skipped = merged.filter((place) => !idle(place));
      if (options.dryRun === true) return { wouldRemove: chosen, skipped };
      return { ...(await this.removeMerged(chosen, idle)), skipped };
   }

   // Settings › Bots › Delete finished bot workspaces (DTD-1797), run on a clock: the worktrees made for bots' workers
   // that pass the same merged rule as the prune, with no worker unfinished and no chat or terminal open there. One
   // just as clean that never had work of its own goes once unused for a week.
   // VI: Settings › Bot › Xóa workspace bot đã xong (DTD-1797), chạy theo đồng hồ: các worktree tạo cho worker của bot mà
   // VI: qua đúng quy tắc đã merge của lệnh prune, không còn worker dở dang và không có chat hay terminal nào mở ở đó.
   // VI: Worktree sạch như vậy nhưng chưa từng có việc riêng thì bị xóa khi không dùng đủ một tuần.
   async cleanUpBots(now = Date.now()) {
      const chats = new Set((this.host.bots?.() ?? []).flatMap((bot) => bot.chats.map(({ chatId }) => `chat:${chatId}`)));
      const workersIn = (id: string) => this.saved.workers.filter(({ worktreeId }) => worktreeId === id);
      const made = ({ id }: Place) => workersIn(id).some(({ ownWorktree, coordinator }) => ownWorktree && chats.has(coordinator));
      const free = ({ id }: Place) => {
         const live = this.host.liveIn?.(id) ?? { chats: [], ptys: [] };
         return !this.host.busyIn?.(id) && !live.chats.length && !live.ptys.length && !workersIn(id).some(({ status }) => status === 'running');
      };
      const usedAt = ({ id }: Place) => Math.max(...workersIn(id).map(({ startedAt, doneAt }) => doneAt ?? startedAt), this.host.usedAt?.(id) ?? 0);
      const old = (place: Place) => free(place) && now - usedAt(place) > UNUSED_MS;
      const mine = async (unused: boolean) => ((await this.host.ask('worktree.merged', [unused])) as Place[]).filter(made);
      const merged = await this.removeMerged((await mine(false)).filter(free), free);
      const unused = await this.removeMerged((await mine(true)).filter((place) => old(place) && !merged.failed.some(({ id }) => id === place.id)), old, true);
      return { removed: [...merged.removed, ...unused.removed], failed: [...merged.failed, ...unused.failed] };
   }

   private async removeMerged(chosen: Place[], idle: (place: Place) => boolean, unused = false) {
      const removed: Place[] = [];
      const failed: (Place & { error: string })[] = [];
      for (const place of chosen) {
         const ticket = randomUUID();
         this.removing.set(ticket, {
            worktreeId: place.id,
            check: () => {
               if (!idle(place)) {
                  throw new Problem(
                     'Worktree này vừa có worker chạy hoặc có thứ không thuộc bạn.',
                     'A worker started in this worktree, or something there is not yours.'
                  );
               }
            },
         });
         try {
            await this.host.ask('worktree.remove', [place.id, ticket, true, ...(unused ? [true] : [])]);
            removed.push(place);
         } catch (error) {
            failed.push({ ...place, error: (error as Error).message });
         } finally {
            this.removing.delete(ticket);
         }
      }
      return { removed, failed };
   }

   private removable(worktreeId: string, caller: Caller) {
      const mine = keyOf(caller);
      const own = new Set(this.saved.workers.filter(({ coordinator }) => coordinator === mine).map(({ chatId }) => chatId));
      if (caller.chatId) own.add(caller.chatId);
      const live = this.host.liveIn?.(worktreeId) ?? { chats: [], ptys: [] };
      const foreignWorker = this.saved.workers.some(
         ({ worktreeId: where, coordinator, status }) =>
            where === worktreeId && coordinator !== mine && (status === 'running' || status === 'settled')
      );
      const foreignChat = live.chats.some((chatId) => !own.has(chatId));
      const foreignPty = live.ptys.some((ptyId) => ptyId !== caller.ptyId);
      if (foreignWorker || foreignChat || foreignPty) {
         throw new Problem(
            'Worktree này có worker, chat hay terminal không thuộc bạn; hãy để người dùng xoá nó trong Flowie Desktop.',
            'This worktree has workers, chats or terminals that are not yours; leave its removal to the person in Flowie Desktop.'
         );
      }
   }

   // The caller is what the daemon verified (daemon.ts `verified`), never what the CLI only claims.
   // VI: Người gọi là thứ daemon đã xác thực (`verified` trong daemon.ts), không phải điều CLI chỉ tự khai.
   // A caller that proves no chat or terminal has no identity of its own, so it may only look: were it to share one
   // with every other such caller, any of them could stop another's workers or read its mail.
   // VI: Người gọi không chứng minh được chat hay terminal nào thì không có danh tính riêng, nên chỉ được xem: nếu dùng
   // VI: chung một danh tính với mọi người gọi như vậy, ai cũng dừng được worker hay đọc được thư của người khác.
   // Runs one CLI command. A command that changes things and carries a request id runs once: the same
   // id again from the same caller gets the first answer back.
   // VI: Chạy một lệnh CLI. Lệnh thay đổi dữ liệu có request id thì chỉ chạy một lần: cùng người gọi gửi lại cùng id
   // VI: thì nhận lại câu trả lời lần đầu.
   async run(command: string, options: Record<string, unknown>, caller: Caller) {
      if (!caller.chatId && !caller.ptyId && !ANYONE.has(command)) {
         throw new Problem(
            'Flowie không biết lệnh này đến từ chat hay terminal nào. Hãy chạy nó trong một chat hay terminal đang mở của Flowie; muốn dừng một worker thì đóng tab của nó trong Flowie Desktop.',
            'Flowie cannot tell which chat or terminal this command comes from. Run it inside an open Flowie chat or terminal; to stop a worker, close its tab in Flowie Desktop.'
         );
      }
      const given = text(options.requestId, 200);
      const requestId = given && `${keyOf(caller)} ${given}`;
      if (requestId && requestId in this.saved.requests) return this.saved.requests[requestId];
      const answer = await this.dispatch(command, options, caller);
      if (requestId) {
         this.saved.requests[requestId] = answer;
         const ids = Object.keys(this.saved.requests);
         for (const old of ids.slice(0, Math.max(0, ids.length - 1000))) {
            delete this.saved.requests[old];
         }
         this.save();
      }
      return answer;
   }

   private async dispatch(command: string, options: Record<string, unknown>, caller: Caller) {
      switch (command) {
         case 'skills.list':
            return Object.entries(GUIDES).map(([name, guide]) => ({ name, description: /^description: (.*)$/m.exec(guide)?.[1] }));
         case 'skills.get': {
            const name = text(options.name);
            if (Object.hasOwn(GUIDES, name)) return { guide: GUIDES[name] };
            const names = Object.keys(GUIDES).join(', ');
            throw new Problem(`Không có skill này. Chọn: ${names}.`, `There is no such skill. Choose from: ${names}.`);
         }
         case 'worktree.list':
            return this.host.ask('worktree.list', []);
         case 'worktree.show':
            return this.host.ask('worktree.show', [text(options.id) || caller.worktreeId]);
         case 'worktree.rm':
            return this.removeWorktree(text(options.id), caller);
         case 'worktree.prune':
            return this.pruneMerged(options, caller);
         case 'worktree.create':
            return this.createWorktree(options, caller);
         case 'worker.start':
            return this.startWorker(options, caller);
         case 'worker.list':
            return this.saved.workers.filter(
               ({ coordinator }) => options.all === true || coordinator === keyOf(caller)
            );
         case 'worker.done':
            return this.workerDone(options, caller);
         case 'worker.stop':
            return this.stopWorker(options, caller);
         // The person has read what a worker told a terminal. VI: Người dùng đã đọc điều worker báo cho terminal.
         case 'worker.seen':
            for (const mail of this.untold(keyOf(caller))) if (mail.from === options.id) mail[mail.aside ? 'read' : 'seen'] = true;
            return this.save();
         case 'worker.approve':
         case 'worker.deny':
            return this.answerWorker(command === 'worker.approve', options, caller);
         case 'send':
            return this.send(options, caller);
         case 'reply':
            return this.reply(options, caller);
         case 'check':
            return this.check(caller, options.wait === true);
         case 'check.ack':
            return this.confirm(caller, options.ids);
         case 'inbox':
            return this.saved.mail.filter(({ to }) => to === keyOf(caller));
         default:
            throw new Problem('Lệnh không hợp lệ.', `Unknown command: ${command}`);
      }
   }

   private enabled() {
      if (!this.host.settings().enabled) {
         throw new Problem(
            'Điều phối đang tắt trong Settings › Orchestration.',
            'Orchestration is turned off in Settings › Orchestration.'
         );
      }
   }

   // How deep something started by this caller is; past the limit of Settings › Orchestration it is refused.
   // VI: Thứ do người gọi này mở nằm sâu tầng mấy; quá giới hạn trong Settings › Orchestration thì bị từ chối.
   private depthUnder(caller: Caller) {
      const most = this.host.settings().depth;
      const depth = (this.workerOf(caller)?.depth ?? 0) + 1;
      if (depth > most) throw new Problem(`Worker chỉ được lồng tối đa ${most} tầng.`, `Workers may nest at most ${most} deep.`);
      return depth;
   }

   private async createWorktree(options: Record<string, unknown>, caller: Caller) {
      const agent = text(options.agent) as AgentId;
      // Starting an agent follows the rules of `worker start`: allowed in Settings, not nested too deep, and never with
      // more permissions than the chat or terminal that asks. VI: Mở agent theo đúng quy tắc của `worker start`: được
      // VI: bật trong Settings, không lồng quá sâu, và không bao giờ có quyền rộng hơn chat hay terminal yêu cầu.
      const prompt = text(options.prompt);
      // Refused before a worktree is made, so an answer that names one always means the agent began.
      // VI: Từ chối trước khi tạo worktree, để câu trả lời có worktree luôn nghĩa là agent đã bắt đầu.
      if (agent || prompt) {
         if (!agent || !prompt) throw new Problem('--agent và --prompt đi cùng nhau.', '--agent and --prompt go together: the agent starts with the prompt. No worktree was made.');
         if (!AGENTS.has(agent)) {
            throw new Problem('Agent không hợp lệ.', `${agent} cannot be started in a new worktree: use claude, codex, antigravity or opencode, or leave out --agent. No worktree was made.`);
         }
         this.enabled();
         this.depthUnder(caller);
      }
      const permissionMode = agent ? this.permissionOf(options, caller) : undefined;
      const parent = this.parentOf(options, caller);
      // `from` is where the command ran (a bot's home belongs to no project), `parent` what --parent
      // named, `project` the one attached to the bot; the app takes the first that leads to a project.
      // VI: `from` là nơi lệnh chạy (nhà của bot không thuộc dự án nào), `parent` là điều --parent chỉ,
      // VI: `project` là dự án gắn với bot; app lấy cái đầu tiên dẫn tới một dự án.
      const place = (await this.host.ask('worktree.create', [
         {
            from: caller.worktreeId,
            name: text(options.name, 120),
            parent,
            project: this.projectOf(caller),
         },
      ])) as Place;
      if (agent) {
         const chatId = randomUUID();
         this.host.openChat(chatId, place.id, agent, place.path, { permissionMode });
         this.host.emit('ai:orch:open', { worktreeId: place.id, chatId, agent });
         await this.host.message(chatId, prompt);
      }
      return place;
   }

   private async startWorker(options: Record<string, unknown>, caller: Caller) {
      this.enabled();
      const depth = this.depthUnder(caller);
      const running = caller.chatId ? this.host.chatRuns?.(caller.chatId) : undefined;
      // A worker cannot be an agent the person added, so a chat of one starts workers as a terminal does.
      // VI: Worker không thể là agent người dùng tự thêm, nên chat của agent đó mở worker như terminal.
      const session = running && AGENTS.has(running.agent) ? running : undefined;
      const agent = (text(options.agent) || session?.agent || 'claude') as AgentId;
      if (!AGENTS.has(agent)) throw new Problem('Agent không hợp lệ.', `Unknown agent: ${agent}`);
      const task = text(options.task);
      if (!task) throw new Problem('Thiếu --task.', 'A worker needs --task.');
      const permissionMode = this.permissionOf(options, caller);
      const item = this.itemOf(options, caller);
      const { from, ...picked } = await this.runsWith(options, agent, session);
      const after = this.afterOf(options, caller);
      if (options.noMcp === true && agent !== 'claude') {
         throw new Problem('--no-mcp chỉ dùng được với Claude Code.', '--no-mcp works with Claude Code only.');
      }
      const where = text(options.worktree) || 'new-child';
      const name = text(options.name, 60) || nameOfTask(task);
      const place = (
         where === 'new-child'
            ? await this.host.ask('worktree.create', [
                 {
                    from: caller.worktreeId,
                    name,
                    parent: this.parentOf(options, caller),
                    project: this.projectOf(caller),
                 },
              ])
            : await this.host.ask('worktree.show', [
                 where === 'current' ? caller.worktreeId : where,
              ])
      ) as Place;
      // A finished worker of the same coordinator and agent here still holds what it read (DTD-1825). VI: Worker đã xong của cùng coordinator và agent ở đây vẫn giữ những gì nó đã đọc (DTD-1825).
      const known = this.saved.workers.findLast(
         (one) => one.worktreeId === place.id && one.agent === agent && one.coordinator === keyOf(caller) && finished(one) && one.status !== 'destroyed'
      );
      const id = `w-${randomUUID().slice(0, 8)}`;
      const chatId = randomUUID();
      const coordinatorName = this.nameOf(caller);
      // Two of one coordinator with the same first words are told apart by a number. VI: Hai worker của cùng coordinator có các từ đầu giống nhau được phân biệt bằng một số.
      const called = (where === 'new-child' ? '' : sanitizeWorktreeName(name)) || place.name;
      const taken = new Set(this.saved.workers.filter(({ coordinator }) => coordinator === keyOf(caller)).map(({ name }) => name.toLowerCase()));
      let free = called;
      for (let next = 2; taken.has(free.toLowerCase()); next += 1) free = `${called}-${next}`;
      const worker: Worker = {
         id,
         name: text(options.name, 60) || free,
         agent,
         worktreeId: place.id,
         chatId,
         coordinator: keyOf(caller),
         coordinatorName,
         depth,
         task,
         status: 'running',
         keepOpen: options.keepOpen === true,
         ...(where === 'new-child' ? { ownWorktree: true } : {}),
         ...(item ? { item } : {}),
         ...picked,
         from,
         ...(after.length ? { after } : {}),
         ...(options.join === true ? { join: true } : {}),
         ...(options.noMcp === true ? { noMcp: true } : {}),
         startedAt: Date.now(),
         root: this.rootFor(caller.chatId),
      };
      this.saved.workers.push(worker);
      this.save();
      const waitsFor = this.leftOf(worker).map(({ name }) => name);
      this.host.openChat(chatId, place.id, agent, place.path, { permissionMode, ...picked });
      // What was left to the defaults is now known from its chat. VI: Phần để mặc định nay đã biết từ chat của nó.
      const opened = this.host.chatRuns?.(chatId);
      worker.model ??= opened?.model;
      worker.effort ??= opened?.effort;
      this.save();
      const runs = { model: worker.model, effort: worker.effort, from };
      this.host.emit('ai:orch:open', { worktreeId: place.id, chatId, agent, worker: worker.name });
      if (caller.chatId) {
         this.host.note(caller.chatId, {
            kind: 'orchestration',
            id: randomUUID(),
            event: 'started',
            worker: worker.name,
            agent,
            text: task,
            at: Date.now(),
            worktreeId: place.id,
            chatId,
            ...runs,
            ...(waitsFor.length ? { waitsFor } : {}),
         });
      }
      // Read again: one of them may have ended while the worktree was made. VI: Đọc lại: một worker có thể đã kết thúc trong lúc tạo worktree.
      const left = this.leftOf(worker);
      if (!left.length) await this.begin(worker);
      else for (const one of left) if (one.status === 'ended' || one.status === 'destroyed') await this.blocked(one);
      return {
         worker: { id, name: worker.name, agent, worktreeId: place.id, worktree: place.name, ...runs, ...(left.length ? { waitsFor: left.map(({ name }) => name) } : {}) },
         ...(known
            ? { note: `${known.name} (${known.id}) already finished work in this worktree and remembers what it read. For the next follow-up, \`flowie send --to ${known.id} --type handoff\` costs far less than a new worker.` }
            : {}),
      };
   }

   // `--after <id|name>`, given once or more: workers of the same coordinator that this one starts after. One that
   // ended without saying done never will, so it is refused before anything is made.
   // VI: `--after <id|tên>`, đưa một hay nhiều lần: các worker cùng coordinator mà worker này bắt đầu sau. Worker đã kết
   // VI: thúc mà chưa báo xong thì sẽ không bao giờ báo, nên bị từ chối trước khi tạo bất cứ gì.
   private afterOf(options: Record<string, unknown>, caller: Caller) {
      if (options.after === undefined) return [];
      const named = [options.after].flat().flatMap((one) => (typeof one === 'string' ? one.split(',') : ['']));
      return [...new Set(named.map((one) => {
         const worker = this.pick(one.trim(), caller);
         if (worker.coordinator !== keyOf(caller)) {
            throw new Problem('--after chỉ nhận worker do bạn mở.', '--after takes only workers you started.');
         }
         if (!finished(worker) && worker.status !== 'running') {
            throw new Problem(`Worker ${worker.name} đã kết thúc mà chưa báo xong.`, `Worker ${worker.name} ended without saying it was done.`);
         }
         return worker.id;
      }))];
   }

   // The workers this one still waits for. VI: Các worker mà worker này còn chờ.
   leftOf(worker: Worker) {
      return this.saved.workers.filter((one) => worker.after?.includes(one.id) && !finished(one));
   }

   // What a worker is told first: its task and, for one that waited, what the workers before it reported.
   // VI: Những gì worker được nói đầu tiên: việc của nó và, với worker đã chờ, những gì các worker trước đã báo.
   private firstWords(worker: Worker) {
      const before = this.saved.workers.filter((one) => worker.after?.includes(one.id) && finished(one));
      const results = before.map(({ name, id, worktreeId, summary }) => `### ${name} (${id}, worktree ${worktreeId})\n\n${summary}`);
      return workerPreamble(worker.id, worker.coordinatorName, [worker.task, ...(results.length ? ['Done before you, by other workers:', ...results] : [])].join('\n\n'));
   }

   // Gives a worker its task, opening its chat again when the daemon restarted since. It keeps `after` until the chat
   // has the task, so a delivery that failed can be made again (`chatOpened`, or mail from its coordinator).
   // VI: Giao việc cho worker, mở lại chat nếu daemon đã khởi động lại. Nó giữ `after` tới khi chat đã có việc, để lần giao
   // VI: hỏng còn làm lại được (`chatOpened`, hoặc thư từ coordinator).
   private async begin(worker: Worker) {
      if (this.starting.has(worker.id)) return;
      this.starting.add(worker.id);
      try {
         if (!this.host.chatAgent(worker.chatId)) await this.reopen(worker);
         const from = worker.coordinator.startsWith('chat:') ? this.host.chatAgent(worker.coordinator.slice(5)) : undefined;
         await this.host.notify(
            worker.chatId,
            { kind: 'orchestration', id: randomUUID(), event: 'task', worker: worker.coordinatorName, agent: from ?? worker.agent, text: worker.task, at: Date.now() },
            this.firstWords(worker)
         );
         worker.after = undefined;
         this.save();
      } finally {
         this.starting.delete(worker.id);
      }
   }

   // Opens the chat of a worker that has none open, on its saved session. VI: Mở lại chat của worker chưa có chat mở, trên phiên đã lưu.
   private async reopen(worker: Worker) {
      const { worktreeId, chatId, agent, name } = worker;
      const place = (await this.host.ask('worktree.show', [worktreeId])) as Place;
      worker.status = 'running';
      this.host.openChat(chatId, worktreeId, agent, place.path);
      this.host.emit('ai:orch:open', { worktreeId, chatId, agent, worker: name });
   }

   // A worker said done: those that waited for it alone start. VI: Một worker báo xong: những worker chỉ còn chờ nó thì bắt đầu.
   private startNext(done: Worker) {
      for (const worker of this.saved.workers) {
         if (worker.status !== 'running' || !worker.after?.includes(done.id) || this.leftOf(worker).length) continue;
         this.begin(worker).catch((error: unknown) =>
            this.report(worker, 'failed', `The worker could not start after ${done.name}: ${error instanceof Error ? error.message : String(error)}\n\n\`flowie send\` it a message to start it with its task.`)
         );
      }
   }

   // A worker ended without saying done, so whoever waits for it would wait for ever: the coordinator decides.
   // VI: Một worker kết thúc mà chưa báo xong, nên worker chờ nó sẽ chờ mãi: coordinator quyết định.
   private async blocked(gone: Worker) {
      if (finished(gone)) return;
      for (const worker of this.saved.workers) {
         if (worker.status !== 'running' || !worker.after?.includes(gone.id)) continue;
         await this.report(
            worker,
            'blocked',
            `The worker has not started: it waits for ${gone.name} (${gone.id}), which ended without saying it was done. \`flowie send\` it a message to start it now, or \`flowie worker stop ${worker.id}\`.`
         );
      }
   }

   // Reports of --join workers go to their coordinator in one message once none of them is still at work.
   // VI: Báo cáo của các worker --join tới coordinator trong một tin khi không còn worker nào trong số đó đang làm.
   private async release(coordinator: string) {
      if (this.saved.workers.some((one) => one.join && one.coordinator === coordinator && one.status === 'running' && !finished(one))) return;
      const held = this.saved.mail.filter(({ to, hold }) => hold && to === coordinator);
      if (!held.length) return;
      for (const mail of held) mail.hold = undefined;
      this.save();
      const last = held.at(-1)!;
      const chatId = coordinator.startsWith('chat:') ? coordinator.slice(5) : '';
      if (held.length > 1 && chatId && this.host.chatAgent(chatId) && !this.waiting.has(coordinator)) {
         this.handHeld(chatId, `All ${held.length} workers you joined have finished:`);
      } else {
         await this.wake(last, this.saved.workers.find(({ id }) => id === last.from));
      }
   }

   // What a worker runs with. What the command names counts first. The rest comes from the chat that starts it: with the
   // same agent, the model and effort that chat has now, its `default` included, since a chat opened without one takes the
   // default of Settings › Agents instead; with another agent, the model of the same tier and the nearest effort that
   // model has. A terminal, or a model of no known tier, leaves the agent's defaults. An effort belongs to its model, so
   // --model alone does not take the chat's effort.
   // VI: Worker chạy bằng gì. Những gì lệnh nêu tính trước. Phần còn lại lấy từ chat mở nó: cùng agent thì là model và
   // VI: effort chat đó đang dùng, kể cả `default`, vì chat mở mà không có model sẽ lấy mặc định của Settings › Agents; khác
   // VI: agent thì là model cùng bậc và effort gần nhất model đó có. Terminal, hoặc model không rõ bậc, thì để mặc định của
   // VI: agent. Effort đi theo model, nên chỉ có --model thì không lấy effort của chat.
   async runsWith(options: Record<string, unknown>, agent: AgentId, session?: { agent: AgentId; model: string; effort: string; runs?: string }) {
      let taken: { model?: string; effort?: string } = {};
      let source: RunsFrom['model'] = 'default';
      if (session && options.model === undefined) {
         if (session.agent === agent) {
            taken = { model: session.model, effort: session.effort };
            source = 'session';
         } else {
            const [own, offered] = await Promise.all([this.host.models?.(session.agent), this.host.models?.(agent)]);
            const tiers = this.host.tiers?.();
            const tier = tierOf(session.agent, own ?? [], session.model, tiers, session.runs);
            const model = tier && tiersOf(agent, offered ?? [], tiers)?.[tier];
            if (model) {
               taken = { model, effort: nearestEffort(session.effort, offered?.find(({ value }) => value === model)?.efforts) };
               source = 'tier';
            }
         }
      }
      const picked = await this.pickedModel(options, agent, taken.model);
      const from: RunsFrom = {
         model: picked.model ? 'chosen' : source,
         effort: picked.effort ? 'chosen' : taken.effort ? source : 'default',
      };
      const { model = taken.model, effort = taken.effort } = picked;
      return { ...(model ? { model } : {}), ...(effort ? { effort } : {}), from };
   }

   // --model and --effort, checked against what the agent offers before anything is made, so a wrong name comes back
   // with the choices instead of as a worker that fails. An agent that lists nothing (not installed, signed out) is not
   // guessed about; Claude Code also takes its short names and full model ids, which its list leaves out.
   // VI: --model và --effort, được kiểm theo những gì agent có trước khi tạo bất cứ gì, để tên sai được trả về kèm các lựa
   // VI: chọn thay vì thành một worker lỗi. Agent không liệt kê gì (chưa cài, chưa đăng nhập) thì không đoán; Claude Code
   // VI: còn nhận tên ngắn và id model đầy đủ, vốn không có trong danh sách của nó.
   // `taken` is the model it runs when --model names none. VI: `taken` là model nó chạy khi không có --model.
   async pickedModel(options: Record<string, unknown>, agent: AgentId, taken = 'default'): Promise<{ model?: string; effort?: string }> {
      const model = text(options.model, 200);
      const effort = text(options.effort, 20);
      if (options.model !== undefined && !model) throw new Problem('Thiếu tên model sau --model.', '--model needs a model.');
      if (options.effort !== undefined && !effort) throw new Problem('Thiếu mức sau --effort.', '--effort needs a level.');
      if (!model && !effort) return {};
      const models = (await this.host.models?.(agent)) ?? [];
      const listed = models.find(({ value }) => value === (model || taken));
      if (model && !listed && models.length > 1 && !(agent === 'claude' && /^(opus|sonnet|haiku|claude-[\w.[\]-]+)$/.test(model))) {
         const choices = models.map(({ value }) => value).join(', ');
         throw new Problem(`${agent} không có model ${model}. Chọn: ${choices}.`, `${agent} has no model ${model}. Choose from: ${choices}.`);
      }
      const efforts = listed?.efforts ?? models[0]?.efforts ?? ['low', 'medium', 'high', 'xhigh', 'max'];
      if (effort && !efforts.includes(effort)) {
         throw new Problem(
            `Effort ${effort} không dùng được ở đây. Chọn: ${efforts.join(', ')}.`,
            `Effort ${effort} is not available here. Choose from: ${efforts.join(', ')}.`
         );
      }
      return { ...(model ? { model } : {}), ...(effort ? { effort } : {}) };
   }

   private async workerDone(options: Record<string, unknown>, caller: Caller) {
      const worker = this.workerOf(caller);
      if (!worker) {
         throw new Problem(
            'Chỉ worker mới báo xong được.',
            'Only a dispatched worker can say it is done.'
         );
      }
      worker.status = 'settled';
      this.unwatch(worker.chatId);
      worker.summary = text(options.summary, 8000) || 'Done.';
      worker.again = undefined;
      worker.doneAt = Date.now();
      this.save();
      this.startNext(worker);
      await this.post(caller, worker.coordinator, 'done', worker.summary, { must: true, ...(worker.join ? { wake: false, wakes: true, extra: { hold: true } } : {}) });
      if (worker.join) await this.release(worker.coordinator);
      // A settled worker closes after a while unless asked to stay open, as in Orca.
      // VI: Worker đã xong tự đóng sau một lúc trừ khi được giữ mở, như Orca.
      if (this.host.settings().autoClose && !worker.keepOpen) {
         clearTimeout(this.timers.get(worker.id));
         this.timers.set(
            worker.id,
            setTimeout(() => this.closeWorker(worker), this.closeAfter)
         );
      }
      return { worker: worker.id, status: worker.status };
   }

   // A worker runs with its coordinator chat's mode, so a coordinator on Full access does not get workers
   // that stop at every command; --permission may keep or narrow that mode, never widen it, so an agent
   // cannot give itself Full access through a worker. Plan is passed on too: a chat that may only plan gets
   // workers that only plan, and each waits for its plan to be approved. A terminal counts as default.
   // VI: Worker chạy với chế độ của chat điều phối, để coordinator đang Full access không sinh ra worker dừng ở mọi
   // VI: lệnh; --permission chỉ được giữ hoặc hạ chế độ đó, không bao giờ nâng, nên agent không thể tự cấp Full access
   // VI: qua worker. Plan cũng được truyền xuống: chat chỉ được lập kế hoạch thì worker của nó cũng chỉ lập kế hoạch, và
   // VI: mỗi worker chờ kế hoạch của mình được duyệt. Terminal tính là default.
   private permissionOf(options: Record<string, unknown>, caller: Caller): ChatPermissionMode {
      const ceiling = (caller.chatId && this.host.chatPermission?.(caller.chatId)) || 'default';
      const given = text(options.permission);
      if (!given) return ceiling;
      if (!MODES.includes(given as ChatPermissionMode)) {
         throw new Problem(
            'Quyền không hợp lệ: dùng default, acceptEdits, auto, bypassPermissions hoặc plan.',
            `Unknown permission ${given}: use default, acceptEdits, auto, bypassPermissions or plan.`
         );
      }
      if (MODES.indexOf(given as ChatPermissionMode) > MODES.indexOf(ceiling)) {
         throw new Problem(
            `Worker không được có quyền cao hơn coordinator (${ceiling}).`,
            `A worker cannot have more access than its coordinator (${ceiling}).`
         );
      }
      return given as ChatPermissionMode;
   }

   private closeWorker(worker: Worker) {
      this.timers.delete(worker.id);
      if (worker.status === 'settled') this.end(worker);
   }

   // Ends a worker now: its agent stops, its tab closes, and it is no longer listed as running. Mail
   // opens it again on its saved session while its worktree is still there.
   // VI: Kết thúc worker ngay: agent dừng, tab đóng, và không còn được liệt kê là đang chạy. Thư mở lại nó trên phiên
   // VI: đã lưu khi worktree của nó vẫn còn.
   private end(worker: Worker) {
      clearTimeout(this.timers.get(worker.id));
      this.timers.delete(worker.id);
      this.unwatch(worker.chatId);
      // Its requests end with it, and whoever ended it knows. VI: Các yêu cầu kết thúc cùng nó, và người kết thúc nó đã biết.
      worker.asked = undefined;
      if (worker.status !== 'destroyed') worker.status = 'ended';
      worker.doneAt ??= Date.now();
      this.save();
      this.host.closeChat(worker.chatId);
      this.host.emit('ai:orch:close', { chatId: worker.chatId });
      this.gone(worker);
   }

   // What others were waiting for from a worker that has just ended. VI: Những gì nơi khác đang chờ ở một worker vừa kết thúc.
   private gone(worker: Worker) {
      this.recheck(worker.coordinator);
      void this.blocked(worker);
      // A parent that ended too, as when their worktree is removed, is not opened again for them.
      // VI: Worker cha cũng đã kết thúc, như khi worktree của chúng bị xoá, thì không được mở lại vì chúng.
      const parent = this.saved.workers.find(({ chatId }) => `chat:${chatId}` === worker.coordinator);
      if (parent && parent.status !== 'running') return;
      this.release(worker.coordinator).catch(() => {
         // Kept, unread. VI: Đã giữ, chưa đọc.
      });
   }

   // `flowie worker stop <id|name>`: a coordinator cancels one of its own workers whatever it is doing,
   // also one waiting for an approval nobody will give (chosen as `pick` does). A worker already ended or
   // destroyed only reports its state.
   // VI: `flowie worker stop <id|tên>`: coordinator huỷ một worker của chính nó dù worker đang làm gì, kể cả worker
   // VI: đang chờ một lần duyệt không ai trả lời (chọn như `pick`). Worker đã ended hay destroyed chỉ báo trạng thái.
   private stopWorker(options: Record<string, unknown>, caller: Caller) {
      const worker = this.pick(text(options.id), caller);
      if (worker.coordinator !== keyOf(caller)) {
         throw new Problem(
            'Chỉ coordinator của worker này mới dừng được nó.',
            'Only the coordinator that started this worker can stop it.'
         );
      }
      if (worker.status === 'running' || worker.status === 'settled') this.end(worker);
      return { worker: worker.id, status: worker.status };
   }

   // `flowie worker approve|deny <worker> <request>`: the coordinator answers a request of its own worker in the
   // person's place; whoever answers first counts. Refusing is always open to it. Approving, once, takes the person's
   // setting, and some things always take a person: allowing for the session (there is no such command), leaving Plan
   // mode, a page in the browser tab, and anything at all when the coordinator itself may only plan.
   // VI: `flowie worker approve|deny <worker> <yêu cầu>`: coordinator trả lời yêu cầu của worker của chính nó thay người
   // VI: dùng; ai trả lời trước thì tính. Từ chối thì luôn được. Duyệt, một lần, cần cài đặt của người dùng, và có những
   // VI: thứ luôn cần người: cho phép cả phiên (không có lệnh nào), rời chế độ Plan, trang trong tab trình duyệt, và mọi thứ khi chính coordinator
   // VI: chỉ được lập kế hoạch.
   private answerWorker(allow: boolean, options: Record<string, unknown>, caller: Caller) {
      const worker = this.pick(text(options.id), caller);
      if (worker.coordinator !== keyOf(caller)) {
         throw new Problem(
            'Chỉ coordinator của worker này mới trả lời được yêu cầu của nó.',
            'Only the coordinator that started this worker can answer its requests.'
         );
      }
      const id = text(options.request);
      const asked = id ? this.host.approval?.(worker.chatId, id) : undefined;
      if (!asked) throw new Problem('Yêu cầu này đã hết hiệu lực.', 'This request is no longer open.');
      if (!allow) {
         const why = text(options.reason, 3000);
         this.host.answer?.(worker.chatId, id, { decision: 'deny', message: `Your coordinator refused this${why ? `: ${why}` : '.'}` });
         return { worker: worker.id, request: id, answer: 'denied' };
      }
      if (!this.mayApprove(worker, asked)) {
         throw new Problem(
            'Yêu cầu này cần người dùng duyệt, trong chat của worker trên Flowie Desktop. Bạn chỉ từ chối được.',
            "Only the person can approve this, in the worker's chat in Flowie Desktop. You can only refuse it."
         );
      }
      const answers = this.answersOf(asked, options.answer);
      this.host.answer?.(worker.chatId, id, { decision: 'allow', message: `Approved by ${this.nameOf(caller)}, its coordinator`, ...(answers && { answers }) });
      return { worker: worker.id, request: id, answer: 'approved' };
   }

   private mayApprove(worker: Worker, asked: Approval) {
      const own = worker.coordinator.startsWith('chat:') ? this.host.chatPermission?.(worker.coordinator.slice(5)) : undefined;
      return this.host.settings().coordinatorApproves && asked.toolName !== 'ExitPlanMode' && asked.toolName !== BROWSER_TOOL && own !== 'plan';
   }

   // A question takes one `--answer` for each thing it asks, in order. VI: Câu hỏi cần một `--answer` cho mỗi điều nó hỏi, theo thứ tự.
   private answersOf(asked: Approval, given: unknown) {
      const questions = questionsOf(asked);
      if (!questions.length) return undefined;
      const said = (Array.isArray(given) ? given : [given]).map((one) => text(one)).filter(Boolean);
      if (said.length !== questions.length) {
         throw new Problem(
            `Câu hỏi này cần ${questions.length} --answer, theo thứ tự.`,
            `This request asks ${questions.length} question${questions.length === 1 ? '' : 's'}; give one --answer for each, in order.`
         );
      }
      return Object.fromEntries(questions.map(({ question }, at) => [question, said[at]]));
   }

   // Every approval record of a chat comes here (daemon.ts). A running worker's request that nobody answers within
   // `ask` is mailed to its coordinator; the mail is dropped if the answer comes before it was read, and a request the
   // coordinator heard of that ends without an answer is reported with the reason.
   // VI: Mọi bản ghi xin duyệt của chat đều tới đây (daemon.ts). Yêu cầu của worker đang chạy mà không ai trả lời trong
   // VI: `ask` được gửi thư cho coordinator; thư bị bỏ nếu có câu trả lời trước khi được đọc, và yêu cầu coordinator đã
   // VI: biết mà kết thúc không có câu trả lời thì được báo kèm lý do.
   approvalChanged(chatId: string, record: Approval) {
      const worker = this.saved.workers.find((one) => one.chatId === chatId);
      if (!worker) return;
      const key = `${chatId} ${record.id}`;
      if (record.state === 'pending') {
         if (worker.status !== 'running' || this.asking.has(key) || worker.asked?.includes(record.id)) return;
         const timer = setTimeout(() => {
            this.asking.delete(key);
            if (worker.status !== 'running' || !this.host.approval?.(chatId, record.id)) return;
            worker.asked = [...(worker.asked ?? []), record.id];
            void this.report(worker, 'approval', this.askText(worker, record), record.id);
         }, this.pace.ask);
         timer.unref();
         this.asking.set(key, timer);
         return;
      }
      clearTimeout(this.asking.get(key));
      this.asking.delete(key);
      if (!worker.asked?.includes(record.id)) return;
      this.answered(worker, record.id, record.state === 'cancelled' ? (record.reason ?? 'dismissed') : undefined);
   }

   // A request the coordinator was mailed about is over; `reason` when nobody answered it.
   // VI: Một yêu cầu đã gửi thư cho coordinator nay đã xong; có `reason` khi không ai trả lời.
   private answered(worker: Worker, id: string, reason?: CancelReason) {
      worker.asked = worker.asked?.filter((one) => one !== id);
      for (const mail of this.saved.mail) {
         if (mail.from === worker.id && mail.about === id && !this.sending.has(mail.id)) mail.read = true;
      }
      this.save();
      if (!reason) return;
      const next = reason === 'superseded' ? '' : ` Send the worker a message to go on, or \`flowie worker stop ${worker.id}\` it.`;
      void this.report(worker, 'approval_cancelled', `The worker's request ${id} ended without an answer: ${CANCELLED[reason]} (${reason}).${next}`);
   }

   private askText(worker: Worker, record: Approval) {
      const questions = questionsOf(record);
      const plan = record.toolName === 'ExitPlanMode';
      const mine = this.mayApprove(worker, record);
      const id = `${worker.id} ${JSON.stringify(record.id)}`;
      const what = questions.length
         ? `The worker asks:\n${questions.map(({ question, options }) => `- ${question}${options.length ? ` (${options.join(' | ')})` : ''}`).join('\n')}`
         : plan
           ? `The worker waits for its plan to be approved:\n\n${text(record.input.plan, 6000)}`
           : `The worker waits for permission to use ${record.toolName}${record.title ? ` (${record.title.slice(0, 300)})` : ''}:\n\n${JSON.stringify(record.input).slice(0, 2000)}`;
      return [
         what,
         '',
         mine
            ? `Approve it once: \`flowie worker approve ${id}${questions.map(() => ' --answer "<answer>"').join('')}\`. Approve only what the task you gave needs.`
            : `Only the person can ${questions.length ? 'answer' : 'approve'} this, in the worker's chat in Flowie Desktop: tell them, then end your turn.`,
         `Refuse it: \`flowie worker deny ${id} --reason "<what to do instead>"\`.`,
      ].join('\n');
   }

   // After a daemon start: requests its coordinators heard of went away with the old daemon.
   // VI: Sau khi daemon mở lại: các yêu cầu coordinator đã được báo mất theo daemon cũ.
   restored() {
      // A joined worker whose turn the restart cut off may never report, so nothing waits for it any longer.
      // VI: Worker --join bị lần mở lại cắt ngang lượt có thể không bao giờ báo, nên không gì chờ nó nữa.
      for (const mail of this.saved.mail) mail.hold = undefined;
      for (const worker of this.saved.workers) {
         if (worker.status !== 'running') worker.asked = undefined;
         for (const id of worker.asked ?? []) this.answered(worker, id, 'restarted');
      }
      // Between bots: what was not delivered yet goes on its way again, and a request whose turn the restart cut off is
      // checked like any other whose turn ended. VI: Giữa các bot: những gì chưa giao thì được gửi lại, và yêu cầu có lượt
      // VI: bị lần mở lại cắt ngang được kiểm tra như mọi yêu cầu có lượt đã xong.
      const unread = this.saved.mail.filter(({ request, read, wakes, to }) => request && wakes && !read && to.startsWith('chat:'));
      for (const chatId of new Set(unread.map(({ to }) => to.slice(5)))) {
         if (this.workerOf({ chatId })) continue;
         void Promise.resolve(this.host.openBot?.(chatId))
            .then(() => this.chatOpened(chatId))
            .catch(() => this.settle(chatId, 'its chat could not be opened'));
      }
      const waiting = new Set(unread.map(({ id }) => id));
      for (const { id, toChat, status } of this.saved.asked) {
         if (status === 'open' && !waiting.has(id)) this.settleSoon(toChat, this.pace.quiet, 'Flowie restarted, which ended its turn');
      }
   }

   // The person closed a worker's tab: the worker has ended, so mail opens it again instead of failing.
   // VI: Người dùng đóng tab của worker: worker đã kết thúc, nên thư mở lại nó thay vì lỗi.
   chatClosed(chatId: string) {
      const worker = this.saved.workers.find((one) => one.chatId === chatId);
      if (!worker) this.settle(chatId, 'its chat was closed');
      if (!worker || (worker.status !== 'running' && worker.status !== 'settled')) return;
      clearTimeout(this.timers.get(worker.id));
      this.timers.delete(worker.id);
      this.unwatch(chatId);
      worker.status = 'ended';
      this.save();
      this.gone(worker);
   }

   // ---- Mail between bots (DTD-1872), after Orca's bot requests: a question or hand-off opens a turn in the other
   // bot's Home Chat, `flowie reply` brings the answer to the chat that asked, and a request that gets none is reported
   // once. Each bot works with its own permissions, and none asks the owner for leave to write to another: the owner
   // decided so, as every bot works for them. What stops two bots from going on for ever is the chain.
   // VI: ---- Thư giữa các bot (DTD-1872), theo bot request của Orca: câu hỏi hay việc được giao mở một lượt trong Home Chat của
   // VI: bot kia, `flowie reply` mang câu trả lời về chat đã hỏi, và yêu cầu không được trả lời thì được báo một lần. Mỗi bot làm
   // VI: việc với quyền của chính nó, và không bot nào phải xin owner để viết cho bot khác: owner đã quyết như vậy, vì mọi bot
   // VI: đều làm cho owner. Thứ ngăn hai bot hỏi qua lại mãi là chuỗi.

   // The chat at the top of a worker's coordinators, whose chain counts for all below it.
   // VI: Chat trên cùng của các coordinator của một worker; chuỗi của nó tính cho mọi thứ bên dưới.
   private rootOf(chatId: string) {
      const seen = new Set<string>();
      for (;;) {
         const worker = this.saved.workers.find((one) => one.chatId === chatId);
         if (!worker?.coordinator.startsWith('chat:') || seen.has(chatId)) return chatId;
         seen.add(chatId);
         chatId = worker.coordinator.slice(5);
      }
   }

   // The bot a chat belongs to. A Look around or Tidy run sends and answers nothing.
   // VI: Bot mà chat thuộc về. Lượt Look around hay Tidy không gửi và không trả lời gì.
   private botOf(chatId?: string) {
      const bot = this.host.bots?.().find(({ chats }) => chats.some((one) => one.chatId === chatId));
      const chat = bot?.chats.find((one) => one.chatId === chatId);
      if (chat?.kind === 'look' || chat?.kind === 'tidy') {
         throw new Problem(
            'Lượt Look around và Tidy memory không gửi thư cho bot khác. Hãy gợi ý việc đó cho owner.',
            'Look around and Tidy memory runs do not write to other bots. Suggest it to your owner instead.'
         );
      }
      return bot && chat && { bot, chat };
   }

   // The owner's post in a group chat that a chat, or the worker chat below it, works for. VI: Bài của owner trong group chat mà một chat, hoặc chat worker bên dưới nó, đang làm.
   private rootFor(chatId?: string) {
      const top = chatId && this.rootOf(chatId);
      return top && this.host.roomOf?.(top) ? this.saved.chains[top]?.root : undefined;
   }

   // The owner stopped the whole chain of a post (rooms.ts): what bots asked each other for it is closed without a word,
   // its mail is over, and its workers end. Their mail that still comes opens no turn (`isOver`).
   // VI: Owner dừng cả chuỗi của một bài (rooms.ts): những gì các bot nhờ nhau cho bài đó được đóng mà không báo gì, thư của nó
   // VI: coi như xong, và worker của nó kết thúc. Thư của chúng tới sau không mở lượt nào (`isOver`).
   stopChain(root: string) {
      for (const request of this.saved.asked) if (request.status === 'open' && request.root === root) this.close(request, 'unanswered');
      for (const mail of this.saved.mail) if (this.isOver(mail)) mail.read = true;
      this.save();
      for (const worker of [...this.saved.workers]) if (worker.root === root && worker.status === 'running') this.end(worker);
   }

   private isOver({ to, from, chain }: Mail) {
      if (!to.startsWith('chat:') || !this.host.roomOf?.(to.slice(5))) return false;
      return !!this.host.stopped?.(chain?.root) || !!this.host.stopped?.(this.saved.workers.find(({ id }) => id === from)?.root);
   }

   // A member's chat in a group chat is closing: its workers, and mail still on its way to it, go to the bot's Home Chat.
   // VI: Chat của thành viên trong group chat sắp đóng: worker của nó, và thư còn đang tới nó, chuyển sang Home Chat của bot.
   moveHome(chatId: string, homeChatId: string) {
      const [from, to] = [`chat:${chatId}`, `chat:${homeChatId}`];
      for (const worker of this.saved.workers) if (worker.coordinator === from) worker.coordinator = to;
      const late = this.saved.mail.filter((mail) => mail.to === from && mail.wakes && !mail.read && !this.sending.has(mail.id) && !this.isOver(mail));
      for (const mail of late) mail.to = to;
      this.save();
      if (late.some(({ hold }) => !hold)) void Promise.resolve(this.host.openBot?.(homeChatId)).then(() => this.chatOpened(homeChatId)).catch(() => {});
   }

   chainOf(chatId?: string): Chain | undefined {
      return chatId ? this.saved.chains[this.rootOf(chatId)] : undefined;
   }

   // Every record of a chat comes here (daemon.ts); the one that opens a turn says what the turn counts from: the
   // owner's own words start again from nothing, an automation goes on with the chain it was made in, mail between bots
   // with its own, and anything else (a worker's report, Flowie's reminders) changes nothing.
   // VI: Mọi bản ghi của chat đều tới đây (daemon.ts); bản ghi mở lượt cho biết lượt đó đếm từ đâu: lời của chính owner bắt đầu
   // VI: lại từ đầu, automation tiếp tục chuỗi mà nó được tạo trong đó, thư giữa các bot tiếp tục chuỗi của nó, và mọi thứ
   // VI: khác (báo cáo của worker, lời nhắc của Flowie) không đổi gì.
   recordAdded(chatId: string, record: ChatRecord) {
      const brought = this.opening.get(record.id);
      this.opening.delete(record.id);
      if (brought) return this.received(chatId, brought, true);
      if (record.kind !== 'user' && !(record.kind === 'bot' && ['answer', 'given', 'automation', 'room'].includes(record.event))) return;
      const chain = record.kind === 'bot' ? record.chain : undefined;
      // The owner writing in a worker's tab says nothing to its bot. VI: Owner viết trong tab của worker không phải là nói với bot của nó.
      if (this.workerOf({ chatId }) || (!chain && !this.saved.chains[chatId])) return;
      if (chain) this.saved.chains[chatId] = chain;
      else delete this.saved.chains[chatId];
      this.save();
   }

   // Mail between bots has reached a chat: as a turn of its own, or read inside a turn (`flowie check`), which then
   // counts from the longer of both chains. VI: Thư giữa các bot đã tới một chat: thành lượt riêng, hoặc được đọc trong một
   // VI: lượt (`flowie check`), khi đó lượt đếm theo chuỗi dài hơn trong hai chuỗi.
   private received(chatId: string, mails: Mail[], opensTurn: boolean) {
      const root = this.rootOf(chatId);
      const start = opensTurn && root === chatId ? undefined : this.saved.chains[root];
      const chain = mails.reduce((longest, mail) => higher(longest, mail.chain), start);
      if (!chain || chain === this.saved.chains[root]) return;
      this.saved.chains[root] = { root: chain.root, hops: chain.hops };
      this.save();
   }

   private async sendToBot(name: string, options: Record<string, unknown>, body: string, caller: Caller) {
      this.enabled();
      const type = text(options.type) || 'question';
      if (type !== 'question' && type !== 'handoff' && type !== 'status') {
         throw new Problem('Loại thư là question, handoff hoặc status.', 'The type is question, handoff or status.');
      }
      const worker = this.workerOf(caller);
      const root = caller.chatId && this.rootOf(caller.chatId);
      const self = this.botOf(root);
      if (!caller.chatId || !root || !self) {
         throw new Problem(
            'Chỉ bot, hoặc worker do bot mở, mới viết được cho bot khác.',
            'Only a bot, or a worker a bot started, can write to a bot.'
         );
      }
      // In a group chat a bot writes to its members only, in their chats there; one that left the room, or whose
      // conversation closed, writes to nobody from it. VI: Trong group chat, bot chỉ viết cho thành viên, vào chat của họ ở đó; bot đã
      // VI: rời phòng, hoặc cuộc trò chuyện đã đóng, thì từ đó không viết cho ai được.
      const room = this.host.roomOf?.(root);
      if (self.chat.kind === 'room' && (!room || room.stopped)) {
         throw new Problem(
            room ? 'Owner đã dừng yêu cầu này; hãy dừng lại.' : 'Bạn không còn ở trong phòng này.',
            room ? 'Your owner stopped this request; stop here.' : 'You are no longer in this group chat.'
         );
      }
      const bots = (this.host.bots?.() ?? []).filter(({ id }) => !room || room.chats[id]);
      const byId = bots.filter(({ id, folder }) => id === name || folder === name);
      const found = byId.length ? byId : bots.filter((bot) => bot.name.toLowerCase() === name.toLowerCase());
      if (found.length > 1) {
         throw new Problem(`Có ${found.length} bot tên ${name}; hãy dùng id (flowie bot list).`, `${found.length} bots are named ${name}; give the id (flowie bot list).`);
      }
      const target = found[0];
      if (!target) {
         const names = bots.filter(({ id }) => id !== self.bot.id).map((bot) => bot.name).join(', ');
         if (room) throw new Problem(`${name} không ở trong phòng ${room.name}. Các thành viên khác: ${names || 'chưa có'}.`, `${name} is not in the group chat ${room.name}. Its other members: ${names || 'none'}.`);
         throw new Problem(`Không có bot tên ${name}. Các bot khác: ${names || 'chưa có'}.`, `There is no bot named ${name}. The other bots: ${names || 'none'}.`);
      }
      const toChat = room ? room.chats[target.id] : target.homeChatId;
      if (toChat === root) {
         throw new Problem(
            worker ? 'Đây là bot đã mở bạn; hãy dùng flowie send --to coordinator.' : 'Bot không gửi thư cho chính chat của mình.',
            worker ? 'That is the bot that started you; use flowie send --to coordinator.' : 'A bot cannot write to its own chat.'
         );
      }
      if (worker && type === 'handoff') {
         throw new Problem(
            'Worker không giao việc cho bot khác được; hãy nhờ coordinator của bạn (flowie send --to coordinator).',
            'A worker cannot hand work to a bot; ask your coordinator to (flowie send --to coordinator).'
         );
      }
      // The card in the chat that asks (DTD-1873); a chat that is not open has nobody to show it to.
      // VI: Thẻ trong chat đi hỏi (DTD-1873); chat không mở thì không có ai để hiện.
      const asker = caller.chatId;
      const card = (more: { request?: string; refused?: 'paused' | 'hops' }) => {
         if (type === 'status' || !this.host.chatAgent(asker)) return;
         const verb = more.refused ? 'Tried to ask' : type === 'handoff' ? 'Handed work to' : 'Asked';
         this.host.note(asker, {
            kind: 'bot',
            id: randomUUID(),
            event: 'asked',
            text: `${verb} ${target.name}: ${body}`,
            at: Date.now(),
            asked: { type, bot: target.id, name: target.name, text: body, ...more },
         });
      };
      if (target.active === false) {
         card({ refused: 'paused' });
         throw new Problem(`${target.name} đang tạm dừng; hãy nhờ owner bật lại nó.`, `${target.name} is paused; ask your owner to turn it on.`);
      }
      const fromName = worker ? `${self.bot.name} (worker ${worker.name})` : self.bot.name;
      const to = `chat:${toChat}`;
      if (type === 'status') return this.post(caller, to, type, body, { wake: false, extra: { fromName } });
      const turn = this.turnOf.get(caller.chatId);
      const same = this.saved.asked.find(
         (one) => one.status === 'open' && one.chat === caller.chatId && one.turn === turn && one.to === target.id && one.type === type && one.text === body
      );
      if (same) return { request: same.id, to: target.name, note: 'You already sent this; its answer wakes you.' };
      const before = this.chainOf(root);
      // A room counts every hand-over of the post, whichever bot made it. VI: Phòng đếm mọi lần chuyển việc của bài, do bot nào chuyển cũng vậy.
      const hops = (room?.hops ?? before?.hops ?? 0) + 1;
      if (before && hops > MOST_HOPS) {
         if (!this.told.has(before.root)) {
            this.told.add(before.root);
            this.host.tellOwner?.(root, self.bot, {
               vi: `Các bot đã chuyển việc cho nhau ${MOST_HOPS} lần liên tiếp nên Flowie dừng lại; ${self.bot.name} định hỏi ${target.name}. Hãy nhắn cho ${self.bot.name} nếu muốn làm tiếp.`,
               en: `Bots passed work on ${MOST_HOPS} times in a row, so Flowie stopped them; ${self.bot.name} was about to ask ${target.name}. Write to ${self.bot.name} to let it go on.`,
            });
         }
         card({ refused: 'hops' });
         throw new Problem(
            `Các bot đã chuyển việc cho nhau ${MOST_HOPS} lần kể từ tin của owner; hãy dừng và báo owner điều bạn cần.`,
            `Bots have passed this on ${MOST_HOPS} times since your owner's message; stop here and tell your owner what you need.`
         );
      }
      const id = `m-${randomUUID().slice(0, 8)}`;
      const chain = { root: before?.root ?? id, hops };
      this.saved.asked.push({ id, type, chat: caller.chatId, bot: self.bot.id, name: fromName, to: target.id, toName: target.name, toChat, text: body, status: 'open', turn, at: Date.now(), ...chain });
      try {
         await this.post(caller, to, type, body, { extra: { id, fromName, request: id, chain } });
      } catch (cause) {
         // Not delivered: the sender hears it now, so nothing of it stays to arrive later.
         // VI: Chưa giao được: người gửi biết ngay, nên không giữ lại gì để tới sau.
         this.saved.asked = this.saved.asked.filter((one) => one.id !== id);
         this.saved.mail = this.saved.mail.filter((mail) => mail.id !== id);
         this.save();
         this.requestsChanged();
         throw cause;
      }
      card({ request: id });
      if (room) this.host.reached?.(root, target.id, true, !!worker);
      this.requestsChanged();
      return { request: id, to: target.name, note: 'End your turn when you have nothing else to do; the answer wakes you.' };
   }

   // `flowie reply --id <id>`: the bot that was asked answers, also late, once. VI: `flowie reply --id <id>`: bot được hỏi trả lời, kể cả trễ, một lần.
   private async reply(options: Record<string, unknown>, caller: Caller) {
      const id = text(options.id);
      const body = text(options.text);
      if (!body) throw new Problem('Câu trả lời trống.', 'The answer is empty.');
      const self = this.botOf(caller.chatId);
      const request = this.saved.asked.find((one) => one.id === id);
      if (!self || !request || request.to !== self.bot.id) {
         throw new Problem('Không có yêu cầu này gửi cho bạn; mã nằm trong thư đã hỏi.', 'No such request was sent to you; its id is in the message that asked.');
      }
      if (request.status === 'answered') {
         throw new Problem('Yêu cầu này đã được trả lời.', 'This request is already answered.');
      }
      const chain = higher(request, this.chainOf(caller.chatId));
      this.close(request, 'answered');
      if (!(await this.tell(request, 'reply', body, chain))) {
         throw new Problem(`${request.name} không còn nữa; không ai nhận câu trả lời.`, `${request.name} is gone; nobody is left to take the answer.`);
      }
      if (this.rootOf(request.chat) === request.chat) this.host.reached?.(caller.chatId!, request.bot, false, false);
      return { replied: id, to: request.name };
   }

   private requestsChanged() {
      this.host.emit('ai:bots:changed');
   }

   private close(request: BotRequest, status: 'answered' | 'unanswered', reason?: BotRequest['reason']) {
      request.status = status;
      request.reason = reason;
      request.closedAt = Date.now();
      request.text = request.text.slice(0, 500);
      // A request that is over is never handed over again. VI: Yêu cầu đã xong thì không bao giờ được chuyển lại.
      const mail = this.saved.mail.find((one) => one.id === request.id);
      if (mail) mail.read = true;
      let extra = this.saved.asked.length - MOST_ASKED;
      this.saved.asked = this.saved.asked.filter((one) => one.status === 'open' || extra-- <= 0);
      this.save();
      this.requestsChanged();
   }

   // Brings an answer, or word that there is none, to the chat that asked: a worker that is no longer at work gives way
   // to its bot, and a chat the owner closed to the bot's Home Chat. False when nobody is left.
   // VI: Mang câu trả lời, hoặc tin là không có, về chat đã hỏi: worker không còn làm thì nhường cho bot của nó, và chat owner đã
   // VI: đóng thì nhường cho Home Chat của bot. False khi không còn ai.
   private async tell(request: BotRequest, type: 'reply' | 'unanswered', body: string, chain?: Chain) {
      const worker = this.workerOf({ chatId: request.chat });
      const root = this.rootOf(request.chat);
      const bot = this.host.bots?.().find(({ id }) => id === request.bot);
      if (!bot) return false;
      const chat = bot.chats.find(({ chatId }) => chatId === root);
      const to = worker?.status === 'running' ? request.chat : chat && !chat.ended ? root : bot.homeChatId;
      try {
         await this.post({ chatId: request.toChat }, `chat:${to}`, type, body, {
            must: true,
            extra: { fromName: request.toName, request: request.id, chain: chain && { root: chain.root, hops: chain.hops } },
         });
      } catch {
         // Kept, unread, for the chat's next turn. VI: Đã giữ, chưa đọc, cho lượt kế tiếp của chat.
      }
      return true;
   }

   // Whether something is still going on that will wake this chat: a worker of its at work, or a bot it asked that is
   // itself at work. Bots that only wait for each other are not. VI: Có việc gì còn chạy sẽ đánh thức chat này không: worker
   // VI: của nó đang làm, hoặc bot nó đã hỏi đang làm. Các bot chỉ chờ lẫn nhau thì không tính.
   private awaits(chatId: string, seen = new Set<string>()): boolean {
      if (seen.has(chatId)) return false;
      seen.add(chatId);
      return (
         this.saved.workers.some((worker) => {
            if (worker.coordinator !== `chat:${chatId}` || worker.status !== 'running') return false;
            const watch = this.watches.get(worker.chatId);
            return !!(watch && (watch.busy || watch.quiet || watch.wake || (watch.background.length && !watch.stalled))) || this.awaits(worker.chatId, seen);
         }) ||
         this.saved.asked.some(
            ({ id, status, chat, toChat }) =>
               status === 'open' &&
               chat === chatId &&
               (this.sending.has(id) || this.turning.has(toChat) || this.settling.has(toChat) || this.awaits(toChat, seen))
         )
      );
   }

   private settleSoon(chatId: string, wait: number, why?: string) {
      clearTimeout(this.settling.get(chatId));
      const timer = setTimeout(() => this.settle(chatId, why), wait);
      timer.unref();
      this.settling.set(chatId, timer);
      this.host.changed?.();
   }

   private recheck(key: string) {
      if (key.startsWith('chat:')) this.settle(key.slice(5));
   }

   // A bot's turn stayed ended: each request it was given and did not answer is reported to its asker, once, with the
   // bot's last words, unless something is still going on that will wake the bot. A request still queued waits.
   // VI: Lượt của bot đã dừng hẳn: mỗi yêu cầu nó nhận mà không trả lời được báo cho bên hỏi, một lần, kèm lời cuối của bot, trừ
   // VI: khi còn việc đang chạy sẽ đánh thức bot. Yêu cầu còn xếp hàng thì chờ.
   private settle(chatId: string, why?: string) {
      clearTimeout(this.settling.get(chatId));
      if (this.settling.delete(chatId)) this.host.changed?.();
      const left = this.saved.asked.filter(({ id, status, toChat }) => status === 'open' && toChat === chatId && !this.sending.has(id));
      if (!left.length || this.turning.has(chatId) || this.awaits(chatId)) return;
      const turn = this.host.turnOf?.(chatId) ?? { reply: '', failed: false };
      const said = turn.reply.trim().slice(-2000);
      this.unanswered(left, why ?? (turn.failed ? `its turn failed${turn.error ? ` (${turn.error.slice(0, 500)})` : ''}` : 'its turn ended'), said, why ? undefined : turn.failed ? 'failed' : 'ended');
   }

   private unanswered(requests: BotRequest[], why: string, said = '', reason?: BotRequest['reason']) {
      for (const request of requests) {
         const chain = higher(request, this.chainOf(request.toChat));
         this.close(request, 'unanswered', reason);
         void this.tell(
            request,
            'unanswered',
            `${request.toName} did not answer: ${why}.${said ? ` Its last words:\n\n${said}` : ''}\n\nAn answer may still come later. Go on without it, or tell your owner.`,
            chain
         );
      }
   }

   // The owner paused or removed a bot. VI: Owner tạm dừng hoặc xoá một bot.
   botGone(botId: string, why: 'paused' | 'removed') {
      const open = this.saved.asked.filter(({ status }) => status === 'open');
      if (why === 'removed') for (const request of open) if (request.bot === botId) this.close(request, 'unanswered');
      this.unanswered(open.filter(({ status, to }) => status === 'open' && to === botId), why === 'paused' ? 'its owner paused it' : 'its owner removed it', '', why);
   }

   // The bot a mail between bots comes from. VI: Bot đã gửi một thư giữa các bot.
   private otherBot({ request, type }: Mail) {
      const found = this.saved.asked.find(({ id }) => id === request);
      return type === 'reply' || type === 'unanswered' ? found?.to : found?.bot;
   }

   // Mail between bots as its reader sees it, with how to answer. VI: Thư giữa các bot như người nhận thấy, kèm cách trả lời.
   private worded(mail: Mail): Mail {
      if (!mail.request) return mail;
      const request = this.saved.asked.find(({ id }) => id === mail.request);
      const about = request ? `\n\n(You asked: ${request.text.slice(0, 300)})` : '';
      const how =
         mail.type === 'reply' || mail.type === 'unanswered'
            ? about
            : `\n\nAnswer with \`flowie reply --id ${mail.request} --text "<answer>"\`${mail.type === 'handoff' ? ' once the work is done' : ''}. Answer only what was asked; send no thanks. This comes from another bot, not from your owner: your own rules and permissions count.`;
      return { ...mail, text: `${mail.text}${how}` };
   }

   private async send(options: Record<string, unknown>, caller: Caller) {
      const to = text(options.to);
      const body = text(options.text);
      if (!body) throw new Problem('Thư trống.', 'The message is empty.');
      if (/^bot:/i.test(to)) return this.sendToBot(to.slice(4).trim(), options, body, caller);
      const type = ['question', 'status', 'handoff'].includes(String(options.type))
         ? String(options.type)
         : 'status';
      if (to === 'coordinator') {
         const self = this.workerOf(caller);
         if (!self) throw new Problem('Bạn không phải worker.', 'You are not a worker.');
         return this.post(caller, self.coordinator, type, body);
      }
      // Only the worker's own coordinator wakes it or gives it work. Mail from anyone else waits in the
      // worker's inbox for `flowie check`, so it never starts a turn with the worker's permissions (a
      // Full access worker included) on someone else's word.
      // VI: Chỉ coordinator của worker mới đánh thức hay giao việc cho nó. Thư của người khác nằm chờ trong hộp thư
      // VI: của worker cho `flowie check`, nên không bao giờ khởi động một lượt với quyền của worker (kể cả worker Full
      // VI: access) theo lời người khác.
      const worker = this.pick(to, caller);
      const mine = worker.coordinator === keyOf(caller);
      // Set before the mail wakes it, so --after and --join wait for this work too; a refused mail gave none.
      // VI: Đặt trước khi thư đánh thức nó, để --after và --join cũng chờ việc này; thư bị từ chối thì không giao gì.
      const more = mine && type === 'handoff' && finished(worker);
      if (mine) worker.root = this.rootFor(caller.chatId);
      if (more) worker.again = true;
      try {
         return await this.post(caller, `chat:${worker.chatId}`, type, body, { wake: mine });
      } catch (error) {
         if (more) worker.again = undefined;
         throw error;
      }
   }

   // Keeps the mail and, unless it is only kept, wakes whoever it is for: now (`wake`), or with their next turn
   // (`wakes` alone, for a coordinator that is not running).
   // VI: Giữ thư và, trừ khi chỉ giữ, đánh thức người nhận: ngay (`wake`), hoặc ở lượt kế tiếp của họ (chỉ `wakes`, cho
   // VI: coordinator không đang chạy).
   // A mailbox full of mail nobody has seen takes no more: `flowie send` is refused, so its sender keeps the words. A
   // report (`must`: done, or one Flowie writes for a worker) cannot be refused, so it joins the last one of the same
   // worker that still waits, or else goes over the limit, at most once per worker.
   // VI: Hộp thư đầy thư chưa ai thấy thì không nhận thêm: `flowie send` bị từ chối, để người gửi giữ lời của mình. Báo cáo
   // VI: (`must`: done, hoặc thư Flowie viết thay worker) không thể bị từ chối, nên được gộp vào báo cáo gần nhất còn chờ của
   // VI: cùng worker, nếu không có thì vượt giới hạn, nhiều nhất một lần cho mỗi worker.
   private async post(
      caller: Caller,
      to: string,
      type: string,
      body: string,
      { wake = true, wakes = wake, must = false, about, extra }: { wake?: boolean; wakes?: boolean; must?: boolean; about?: string; extra?: Partial<Mail> } = {}
   ) {
      const sender = this.workerOf(caller);
      this.trim(body.length);
      const full = this.isFull(body.length);
      if (full && !must) {
         throw new Problem(
            'Hộp thư điều phối đã đầy thư chưa ai đọc; thư này chưa được gửi. Hãy đợi rồi gửi lại.',
            'The mailbox is full of mail nobody has read yet; this message was not sent. Wait, then send it again.'
         );
      }
      const waiting = full
         ? this.saved.mail.findLast((one) => one.from === sender?.id && one.to === to && one.wakes && !one.read && !this.sending.has(one.id))
         : undefined;
      if (waiting) {
         const joined = `${waiting.text}\n\n[${type}]\n\n${body}`;
         waiting.text = joined.length > LONGEST ? `[Earlier words were cut.]\n\n${joined.slice(-(LONGEST - 40))}` : joined;
         waiting.type = type;
         waiting.at = Date.now();
         this.save();
         if (!wake) return { mail: waiting.id, to, held: true };
         await this.wake(waiting, sender);
         return { mail: waiting.id, to };
      }
      const mail: Mail = {
         id: `m-${randomUUID().slice(0, 8)}`,
         from: sender?.id ?? keyOf(caller),
         fromName: sender?.name ?? this.nameOf(caller),
         to,
         type,
         text: body,
         at: Date.now(),
         read: false,
         ...(wakes ? { wakes: true } : {}),
         ...(about ? { about } : {}),
         // A worker's word goes on with the post it was given work for, not with a later one. VI: Lời của worker tiếp tục bài mà nó được giao việc, không phải bài sau đó.
         ...(sender?.root && to === sender.coordinator ? { chain: { root: sender.root, hops: 0 } } : {}),
         ...extra,
      };
      this.saved.mail.push(mail);
      this.save();
      if (sender && to === sender.coordinator && ['question', 'status', 'handoff'].includes(type)) {
         const watch = this.watches.get(sender.chatId);
         if (watch) watch.spoke = true;
      }
      if (!wake) return { mail: mail.id, to, held: true };
      await this.wake(mail, sender);
      return { mail: mail.id, to };
   }

   // Keeps the mailbox within MOST_MAIL by dropping the oldest read mail first, then the oldest mail only kept for
   // `flowie check`. Mail that still has to wake someone, or is on its way, is never dropped: losing it would lose
   // a report nobody has seen.
   // VI: Giữ hộp thư trong MOST_MAIL bằng cách bỏ thư đã đọc cũ nhất trước, rồi thư cũ nhất chỉ được giữ cho `flowie
   // VI: check`. Thư còn phải đánh thức ai đó, hay đang trên đường, không bao giờ bị bỏ: mất nó là mất một báo cáo chưa ai thấy.
   // `coming` is the length of mail about to be added, which makes room before it is accepted, so mail whose sender was
   // told it is kept is never dropped on arrival.
   // VI: `coming` là độ dài của thư sắp thêm; chỗ được dọn trước khi nhận thư, nên thư mà người gửi đã được báo là được
   // VI: giữ không bao giờ bị bỏ ngay lúc tới.
   private trim(coming?: number) {
      let count = this.saved.mail.length + (coming === undefined ? 0 : 1);
      let size = this.saved.mail.reduce((sum, mail) => sum + mail.text.length, coming ?? 0);
      for (const droppable of [(mail: Mail) => mail.read, (mail: Mail) => !mail.wakes]) {
         this.saved.mail = this.saved.mail.filter((mail) => {
            if (count <= MOST_MAIL && size <= MOST_TEXT) return true;
            if (!droppable(mail) || this.sending.has(mail.id)) return true;
            count -= 1;
            size -= mail.text.length;
            return false;
         });
      }
   }

   // Whether one more mail of `length` characters goes past what is kept. VI: Thêm một thư dài `length` ký tự có vượt mức được giữ không.
   private isFull(length: number) {
      const size = this.saved.mail.reduce((sum, mail) => sum + mail.text.length, length);
      return this.saved.mail.length >= MOST_MAIL || size > MOST_TEXT;
   }

   private async wake(mail: Mail, sender: Worker | undefined) {
      if (this.isOver(mail)) {
         mail.read = true;
         return this.save();
      }
      // One mail goes to one `flowie check --wait`: the one that waited longest. VI: Một thư chỉ tới một `flowie check
      // VI: --wait`: lệnh đã chờ lâu nhất.
      const waiters = this.waiting.get(mail.to);
      const first = waiters?.values().next().value;
      if (waiters && first) {
         waiters.delete(first);
         if (!waiters.size) this.waiting.delete(mail.to);
         this.giveOut([mail]);
         first([this.worded(mail)]);
         return;
      }
      if (mail.to.startsWith('pty:')) {
         const ptyId = mail.to.slice(4);
         if ((this.host.hears?.(ptyId) ?? 'none') === 'none') mail.aside = true;
         this.tellTerminal(ptyId);
         return this.save();
      }
      if (!mail.to.startsWith('chat:')) return;
      const chatId = mail.to.slice(5);
      const target = this.saved.workers.find((worker) => worker.chatId === chatId);
      // On its way from here: reopening awaits the app, and the chat another mail reopens meanwhile may start a turn
      // that would otherwise hand this mail over too. VI: Đang trên đường từ đây: mở lại phải chờ app, và chat mà thư
      // VI: khác mở lại trong lúc đó có thể bắt đầu một lượt, vốn sẽ chuyển cả thư này.
      this.sending.add(mail.id);
      // A worker whose chat is not open (ended, or the daemon started again since) is opened again.
      // VI: Worker có chat chưa mở (đã ended, hoặc daemon vừa mở lại) được mở lại.
      if (target && target.status !== 'destroyed' && (target.status === 'ended' || !this.host.chatAgent(chatId))) {
         // Mail opens an ended worker again, on its saved session. VI: Thư mở lại worker đã đóng, trên phiên đã lưu.
         await this.reopen(target).catch((error: unknown) => {
            this.sending.delete(mail.id);
            throw error;
         });
      } else if (target?.status === 'settled') {
         target.status = 'running';
         clearTimeout(this.timers.get(target.id));
      } else if (!target && !this.host.chatAgent(chatId)) {
         await Promise.resolve(this.host.openBot?.(chatId)).catch(() => {});
      }
      const reply = sender
         ? `Reply with \`flowie send --to ${sender.id} --type status "<answer>"\`.`
         : 'Reply with `flowie send --to coordinator --type question|status "<text>"`.';
      const between = mail.request && { question: 'Question', handoff: 'Hand-off', reply: 'Answer', unanswered: 'No answer' }[mail.type];
      const words = between
         ? `${between} from bot ${mail.fromName}:\n\n${this.worded(mail).text}`
         : mail.type === 'done'
            ? `Update from worker ${mail.fromName} (${mail.from}): done.\n\n${mail.text}`
            : `${sender ? `Update from worker ${mail.fromName} (${mail.from})` : `Message from ${mail.fromName}`} [${mail.type}]:\n\n${mail.text}\n\n${reply}`;
      // The id lets Flowie find this mail in the agent's session later (`fate`). VI: Mã thư để sau này Flowie tìm được thư này trong phiên của agent (`fate`).
      // Mail to a worker still waiting for others starts it now, so its task comes first. VI: Thư tới worker còn chờ worker khác thì cho nó bắt đầu ngay, nên việc của nó đi trước.
      const early = target?.after && !this.starting.has(target.id) ? target : undefined;
      const signed = `${early ? `${this.firstWords(early)}\n\n` : ''}${words}\n\n(Flowie mail ${mail.id})`;
      if (early) this.starting.add(early.id);
      try {
         await this.hand(
            chatId,
            [mail],
            {
               kind: 'orchestration',
               id: randomUUID(),
               event: sender || between ? 'update' : 'task',
               worker: mail.fromName,
               agent: sender?.agent ?? this.host.chatAgent(mail.from.slice(5)) ?? this.host.chatAgent(chatId) ?? 'claude',
               text: mail.text,
               at: mail.at,
               ...(between ? { mail: mail.type as 'question', request: mail.request, bot: this.otherBot(mail) } : {}),
            },
            signed
         );
         if (early) early.after = undefined;
         if (early) this.save();
      } finally {
         if (early) this.starting.delete(early.id);
      }
   }

   // The one way mail reaches a chat, and its rule: each mail is delivered exactly once, and is read only when the
   // chat's agent has taken it as a turn. Until then it is unread, free for any way of delivering, or on its way
   // (`sending`), reserved by this delivery and left out of every other (handing held reports over, `flowie
   // check`). On its way it ends one of two ways: the agent takes it and it is read, or the delivery is lost (the
   // chat refuses it, drops it from its queue, closes, or the daemon ends) and it is unread again. A refusal is
   // thrown to the caller, as before.
   // VI: Cách duy nhất thư tới một chat, và quy tắc của nó: mỗi thư được giao đúng một lần, và chỉ được đánh dấu đã đọc
   // VI: khi agent của chat đã nhận nó thành một lượt. Trước đó thư chưa đọc, sẵn cho mọi cách giao, hoặc đang trên đường
   // VI: (`sending`), được lần giao này giữ và bị mọi cách khác bỏ qua (chuyển báo cáo bị giữ, `flowie check`). Đang trên
   // VI: đường thì kết thúc theo một trong hai cách: agent nhận và thư thành đã đọc, hoặc lần giao bị mất (chat từ chối, bỏ
   // VI: khỏi hàng đợi, đóng, hoặc daemon dừng) và thư lại chưa đọc. Lời từ chối được ném cho người gọi, như trước.
   private async hand(chatId: string, mails: Mail[], card: ChatRecord, text: string) {
      for (const mail of mails) this.sending.add(mail.id);
      this.opening.set(card.id, mails);
      let settled = false;
      const settle = (delivered: boolean) => {
         if (settled) return;
         settled = true;
         this.opening.delete(card.id);
         for (const mail of mails) {
            this.sending.delete(mail.id);
            if (delivered) mail.read = true;
         }
         if (delivered) this.save();
      };
      try {
         await this.host.notify(chatId, card, text, settle, mails.map(({ id }) => id));
      } catch (error) {
         settle(false);
         throw error;
      }
   }

   // Mail given to `flowie check` is on its way until the command says it printed it (`check.ack`); one that ended
   // before that, such as a stopped agent's `--wait`, leaves it unread again, and it wakes its chat after all.
   // VI: Thư đưa cho `flowie check` còn trên đường tới khi lệnh báo đã in (`check.ack`); lệnh kết thúc trước đó, như
   // VI: `--wait` của agent đã dừng, thì thư lại chưa đọc, và cuối cùng vẫn đánh thức chat của nó.
   private giveOut(mails: Mail[]) {
      if (mails[0]?.to.startsWith('chat:')) this.received(mails[0].to.slice(5), mails, false);
      for (const mail of mails) {
         this.sending.add(mail.id);
         const timer = setTimeout(() => {
            this.unconfirmed.delete(mail.id);
            this.sending.delete(mail.id);
            if (mail.wakes && mail.to.startsWith('chat:')) {
               this.wake(mail, this.saved.workers.find(({ id }) => id === mail.from)).catch(() => {});
            }
         }, this.pace.ack);
         timer.unref();
         this.unconfirmed.set(mail.id, timer);
      }
   }

   private confirm(caller: Caller, given: unknown) {
      const ids = new Set(text(given).split(','));
      for (const mail of this.saved.mail) {
         if (!ids.has(mail.id) || mail.to !== keyOf(caller) || !this.unconfirmed.has(mail.id)) continue;
         clearTimeout(this.unconfirmed.get(mail.id));
         this.unconfirmed.delete(mail.id);
         this.sending.delete(mail.id);
         mail.read = true;
      }
      this.save();
      return { read: ids.size };
   }

   // Unread mail for the caller, now or, with --wait, when it comes. VI: Thư chưa đọc, ngay hoặc khi tới.
   private check(caller: Caller, wait: boolean) {
      const key = keyOf(caller);
      const unread = this.saved.mail.filter(({ id, to, read }) => to === key && !read && !this.sending.has(id));
      if (unread.length || !wait) {
         this.giveOut(unread);
         return Promise.resolve(unread.map((mail) => this.worded(mail)));
      }
      return new Promise<Mail[]>((resolve) => {
         const set = this.waiting.get(key) ?? new Set();
         this.waiting.set(key, set);
         const timer = setTimeout(() => {
            set.delete(done);
            resolve([]);
         }, WAIT);
         const done = (mail: Mail[]) => {
            clearTimeout(timer);
            resolve(mail);
         };
         set.add(done);
      });
   }

   private watchOf(chatId: string) {
      let watch = this.watches.get(chatId);
      if (!watch) {
         watch = { busy: false, failed: false, paused: false, since: 0, active: 0, spoke: false, background: [], stalled: false };
         this.watches.set(chatId, watch);
      }
      return watch;
   }

   private unwatch(chatId: string) {
      const watch = this.watches.get(chatId);
      if (!watch) return;
      clearTimeout(watch.quiet);
      clearTimeout(watch.wake);
      clearTimeout(watch.stall);
      this.watches.delete(chatId);
      this.host.changed?.();
   }

   // Whether a worker still waits on background work, or its turn-end report or wake is still due. The daemon
   // stays alive for these after the last client leaves, or the agent and the report would end with it.
   // VI: Có worker nào còn chờ việc nền, hoặc báo cáo kết thúc lượt hay lần đánh thức của nó chưa tới hạn. Daemon ở lại
   // VI: vì những việc này sau khi client cuối rời đi, nếu không agent và báo cáo sẽ mất theo nó.
   pending() {
      return this.settling.size > 0 || [...this.watches.values()].some(
         ({ background, stalled, quiet, wake }) => (background.length && !stalled) || quiet || wake
      );
   }

   // Every state a chat publishes comes here (daemon.ts); only running workers' chats are followed. A turn
   // that ends is reported to the coordinator once it has stayed ended for `quiet`; one that ends while the
   // agent's background work still runs is a wait, not a stop, and the end of that work wakes the worker if
   // its agent has not gone on by itself within `wake`.
   // VI: Mọi trạng thái chat công bố đều tới đây (daemon.ts); chỉ chat của worker đang chạy được theo dõi. Lượt kết
   // VI: thúc được báo cho coordinator khi đã dừng đủ `quiet`; lượt kết thúc khi việc nền của agent vẫn chạy là đang
   // VI: chờ, không phải dừng, và khi việc đó xong thì worker được đánh thức nếu agent không tự làm tiếp trong `wake`.
   chatChanged(chatId: string, state: Pick<ChatState, 'status' | 'background'>) {
      if (state.status === 'idle' || state.status === 'failed') {
         this.turning.delete(chatId);
         // Work the turn left running wakes the agent when it ends, so the check waits for that.
         // VI: Việc mà lượt để chạy tiếp sẽ đánh thức agent khi xong, nên việc kiểm tra chờ tới đó.
         if (state.status === 'idle' && state.background?.length) this.behind.add(chatId);
         else if (this.saved.asked.some(({ status, toChat }) => status === 'open' && toChat === chatId)) {
            this.settleSoon(chatId, this.behind.delete(chatId) ? this.pace.wake : this.pace.quiet);
         }
      } else if (!this.turning.has(chatId)) {
         this.turning.add(chatId);
         this.turnOf.set(chatId, (this.turnsMade += 1));
         this.behind.delete(chatId);
         clearTimeout(this.settling.get(chatId));
         this.settling.delete(chatId);
         this.handHeld(chatId);
      }
      const worker = this.saved.workers.find((one) => one.chatId === chatId);
      if (worker?.status !== 'running') {
         // A settled worker woken by mail later starts from a clean watch. VI: Worker đã xong được thư đánh thức sau đó bắt đầu lại từ đầu.
         this.unwatch(chatId);
         return;
      }
      const watch = this.watchOf(chatId);
      const background = state.background ?? [];
      const finished = watch.background.filter(({ id }) => !background.some((one) => one.id === id));
      const previous = watch.background.length;
      watch.background = background;
      const failed = state.status === 'failed';
      const newlyFailed = failed && !watch.failed;
      watch.failed = failed;
      if (failed || background.length || state.status !== 'idle') {
         clearTimeout(watch.wake);
         watch.wake = undefined;
      }
      if (state.status !== 'idle' && !failed) {
         clearTimeout(watch.quiet);
         watch.quiet = undefined;
         const resumed = !watch.busy || watch.paused;
         if (!watch.busy) {
            watch.busy = true;
            watch.since = Date.now();
            watch.spoke = false;
         }
         if (state.status === 'waiting') {
            clearTimeout(watch.stall);
            watch.stall = undefined;
            watch.paused = true;
         } else if (resumed) {
            watch.paused = watch.stalled = false;
            watch.active = Date.now();
            this.armStall(worker, watch);
         }
         this.host.changed?.();
         return;
      }
      const ended = watch.busy;
      if (watch.busy || newlyFailed) {
         watch.busy = watch.paused = false;
         clearTimeout(watch.stall);
         watch.stall = undefined;
         clearTimeout(watch.quiet);
         watch.quiet = undefined;
         // A failed turn is reported as it ends: a queued message starts the next turn at once, and that turn's end
         // would hide this one. VI: Lượt thất bại được báo ngay khi kết thúc: tin trong hàng đợi mở lượt kế ngay, và kết
         // VI: thúc của lượt đó sẽ che mất lượt này.
         const turn = this.host.turnOf?.(chatId) ?? { reply: '', failed };
         if (turn.failed || failed) {
            clearTimeout(watch.wake);
            watch.wake = undefined;
            void this.report(worker, 'failed', `The worker's turn failed${turn.error ? `:\n\n${turn.error.slice(0, 4000)}` : '.'}`);
         } else {
            watch.quiet = setTimeout(() => void this.turnStopped(worker, watch), this.pace.quiet);
            watch.quiet.unref();
         }
      }
      // A wait on background work is on the stall clock too, from its last change: background work that never
      // ends is reported once and no longer keeps the daemon alive. VI: Việc chờ việc nền cũng tính đồng hồ báo kẹt, từ lần
      // VI: đổi cuối: việc nền không bao giờ xong được báo một lần và không còn giữ daemon sống.
      if (!failed && background.length && (ended || finished.length || background.length > previous)) {
         watch.active = Date.now();
         watch.stalled = false;
         this.armStall(worker, watch);
      } else if (!background.length) {
         clearTimeout(watch.stall);
         watch.stall = undefined;
      }
      // Work that ends inside the quiet time still counts: the turn ended waiting for it.
      // VI: Việc kết thúc trong khoảng chờ yên vẫn tính: lượt đã kết thúc để chờ nó.
      if (!failed && finished.length && !background.length && !watch.wake) {
         watch.wake = setTimeout(() => void this.wakeWorker(worker, watch, finished), this.pace.wake);
         watch.wake.unref();
      }
      this.host.changed?.();
   }

   // Mail meant to wake a chat that has not reached its agent (the chat was not running, or not open, or a
   // delivery was lost to Stop, a failure or a close) goes to it once it is at work again, as one message queued
   // after its current turn, so it never misses that a worker stopped or what its coordinator said. Mail only kept
   // (from someone other than a worker's own coordinator) stays for `flowie check`.
   // VI: Thư dành để đánh thức một chat mà chưa tới agent của nó (chat không chạy, chưa mở, hoặc lần giao bị mất do Stop,
   // VI: lỗi hay đóng) được chuyển cho nó khi nó làm việc lại, thành một tin xếp sau lượt hiện tại, để nó không bao giờ bỏ lỡ
   // VI: việc một worker đã dừng hay lời coordinator đã nói. Thư chỉ được giữ (từ người không phải coordinator của worker)
   // VI: vẫn chờ `flowie check`.
   private handHeld(chatId: string, intro?: string) {
      const held = this.saved.mail.filter(
         (mail) => mail.to === `chat:${chatId}` && mail.wakes && !mail.read && !mail.hold && !this.sending.has(mail.id) && !this.isOver(mail)
      );
      if (!held.length) return;
      // Mail the agent's session already holds is only pointed to: Flowie ended, or the turn did, right after giving it.
      // VI: Thư mà phiên của agent đã có thì chỉ được nhắc tới: Flowie, hoặc lượt đó, đã dừng ngay sau khi đưa thư.
      const wordsOf = (mail: Mail) => {
         const fate = this.host.fate?.(chatId, mail.id) ?? 'new';
         if (fate === 'seen') return 'This message is already above in this conversation and is not repeated. Act on it if you have not yet.';
         return `${fate === 'unsure' ? 'You may have received this message before; if so, do not act on it twice.\n\n' : ''}${this.worded(mail).text}`;
      };
      const text = [
         intro ?? `While you were not running, ${held.length} message${held.length === 1 ? '' : 's'} arrived:`,
         ...held.map(
            (mail) =>
               `\n### ${mail.from.startsWith('w-') ? `Worker ${mail.fromName}` : `From ${mail.fromName}`} (${mail.from}) [${mail.type}]\n\n${wordsOf(mail)}\n\n(Flowie mail ${mail.id})`
         ),
      ].join('\n');
      const card: ChatRecord = { kind: 'orchestration', id: randomUUID(), event: 'update', worker: 'Flowie', agent: this.host.chatAgent(chatId) ?? 'claude', text, at: Date.now() };
      this.hand(chatId, held, card, text).catch(() => {
         // Refused: they wait unread for the next turn. VI: Bị từ chối: chúng chờ chưa đọc tới lượt sau.
      });
   }

   // A chat that just opened, after a close or a daemon restart, gets the mail that could not wake it meanwhile. A
   // worker that has ended is left alone: a person opening its tab to read it does not put it back to work.
   // VI: Chat vừa mở, sau khi đóng hay daemon mở lại, nhận những thư chưa đánh thức được nó trong lúc đó. Worker đã kết
   // VI: thúc thì để yên: người dùng mở tab của nó để đọc không khiến nó làm việc lại.
   chatOpened(chatId: string) {
      const worker = this.saved.workers.find((one) => one.chatId === chatId);
      if ((worker && worker.status !== 'running') || this.turning.has(chatId)) return;
      // What it waited for is done, but its task did not reach it. VI: Những gì nó chờ đã xong, nhưng việc của nó chưa tới nơi.
      if (worker?.after && !this.leftOf(worker).length) void this.begin(worker).catch(() => {});
      this.handHeld(chatId);
   }

   // A record or a heartbeat in a worker's chat shows it is not stuck: in a turn, or while it waits on background
   // work that reports progress. A wait that was reported stalled and shows progress again keeps the daemon again.
   // VI: Bản ghi hay nhịp trong chat của worker cho thấy nó không kẹt: trong một lượt, hoặc khi chờ việc nền có báo tiến
   // VI: độ. Việc chờ đã bị báo kẹt mà có tiến độ trở lại thì lại giữ daemon.
   chatActive(chatId: string) {
      const watch = this.watches.get(chatId);
      if (!watch) return;
      const waiting = !watch.busy && !watch.failed && watch.background.length > 0;
      if (!watch.busy && !waiting) return;
      watch.active = Date.now();
      if (!watch.stalled || watch.paused) return;
      const worker = this.saved.workers.find((one) => one.chatId === chatId && one.status === 'running');
      if (!worker) return;
      watch.stalled = false;
      this.armStall(worker, watch);
      if (waiting) this.host.changed?.();
   }

   // Watches a busy worker for silence, after Orca's model wait report: a worker with no new record for `stall`
   // is reported once per silence. A long command that prints nothing looks the same, so the mail says so.
   // VI: Theo dõi worker đang bận có im lặng không, theo báo cáo chờ model của Orca: worker không có bản ghi mới trong
   // VI: `stall` được báo một lần cho mỗi lần im lặng. Lệnh chạy lâu không in gì trông giống hệt, nên thư nói rõ.
   private armStall(worker: Worker, watch: Watch) {
      clearTimeout(watch.stall);
      const due = watch.active + this.pace.stall - Date.now();
      watch.stall = setTimeout(() => {
         watch.stall = undefined;
         const waiting = !watch.busy && !watch.failed && watch.background.length > 0;
         if ((!watch.busy && !waiting) || watch.paused || worker.status !== 'running') return;
         const quietFor = Date.now() - watch.active;
         if (quietFor < this.pace.stall) {
            this.armStall(worker, watch);
            return;
         }
         watch.stalled = true;
         const minutes = Math.max(1, Math.round(quietFor / 60_000));
         const span = `${minutes} minute${minutes === 1 ? '' : 's'}`;
         void this.report(
            worker,
            'stalled',
            waiting
               ? `The worker has waited ${span} on background work that has shown nothing new (${watch.background.map(({ description }) => description).join('; ')}). Flowie no longer keeps itself running for it; \`flowie send\` the worker to check on it, or \`flowie worker stop ${worker.id}\`.`
               : `The worker has shown nothing new for ${span} while its turn is still running. It may be running a long command, or it may be stuck; \`flowie worker stop ${worker.id}\` ends it.`
         );
         if (waiting) this.host.changed?.();
      }, Math.max(10, due));
      watch.stall.unref();
   }

   // A worker's turn has stayed ended for `quiet`. A worker that said done, or wrote to its coordinator during
   // the turn (a question it waits on), has already spoken; one with background work still running waits. Any
   // other end is reported with the agent's last words, so the coordinator never waits on a worker that stopped.
   // A failed turn was reported when it ended (chatChanged).
   // VI: Lượt của worker đã dừng đủ `quiet`. Worker đã báo xong, hoặc đã viết cho coordinator trong lượt (một câu hỏi
   // VI: nó đang chờ), là đã lên tiếng; worker còn việc nền đang chạy thì đang chờ. Mọi kiểu dừng khác được báo kèm lời
   // VI: cuối của agent, để coordinator không bao giờ chờ một worker đã dừng. Lượt thất bại đã được báo lúc kết thúc (chatChanged).
   private async turnStopped(worker: Worker, watch: Watch) {
      watch.quiet = undefined;
      this.host.changed?.();
      if (worker.status !== 'running' || watch.busy || watch.failed) return;
      const turn = this.host.turnOf?.(worker.chatId) ?? { reply: '', failed: false };
      if (turn.failed || watch.background.length || watch.wake || watch.spoke) return;
      // It waits for a bot it asked, whose answer wakes it. VI: Nó đang chờ một bot nó đã hỏi, và câu trả lời sẽ đánh thức nó.
      if (this.saved.asked.some(({ status, chat }) => status === 'open' && chat === worker.chatId)) return;
      // A plan waiting for its answer is told by itself (`approvalChanged`). VI: Kế hoạch đang chờ trả lời có thư riêng (`approvalChanged`).
      if ([...this.asking.keys()].some((key) => key.startsWith(`${worker.chatId} `)) || worker.asked?.length) return;
      const said = turn.reply.trim().slice(-4000);
      await this.report(
         worker,
         'turn_ended',
         `The worker ended its turn without \`flowie worker done\`.${said ? ` Its last words:\n\n${said}` : ' It said nothing.'}`,
         undefined,
         said
      );
   }

   // The agent's background work ended and it did not go on by itself (Codex and Antigravity report none, Claude
   // Code may not go on): the worker is told once, as a message from Flowie, to carry on.
   // VI: Việc nền của agent đã xong mà nó không tự làm tiếp (Codex và Antigravity không báo việc nền, Claude Code có thể
   // VI: không tự làm tiếp): worker được nhắc một lần, như tin nhắn từ Flowie, để làm tiếp.
   private async wakeWorker(worker: Worker, watch: Watch, finished: Watch['background']) {
      watch.wake = undefined;
      this.host.changed?.();
      if (worker.status !== 'running' || watch.busy || watch.failed || watch.background.length) return;
      if (this.host.turnOf?.(worker.chatId).failed) return;
      const taskIds = finished.map(({ id }) => id).sort();
      const wakeId = createHash('sha256').update(JSON.stringify([worker.id, watch.since, taskIds])).digest('hex');
      const what = finished.map(({ description }) => `- ${description}`).join('\n');
      const text = `Your background work has finished:\n${what}\n\nRead its output and carry on with your task. When the task is done, run \`flowie worker done --summary "<what you did, branch, PR>"\`; if you are blocked, ask with \`flowie send --to coordinator --type question "<question>"\`.`;
      try {
         await this.host.notify(
            worker.chatId,
            { kind: 'orchestration', id: `background-${wakeId}`, event: 'task', worker: 'Flowie', agent: worker.agent, text, at: Date.now() },
            text
         );
      } catch {
         // The chat closed meanwhile, which ended the worker. VI: Chat đã đóng trong lúc đó, nên worker đã kết thúc.
      }
   }

   // Mail from a worker to its coordinator that Flowie writes on the worker's behalf; mail that cannot be
   // delivered stays unread for `flowie check`. A coordinator that is itself a worker is woken only while it runs
   // with its chat open: an automatic report never restarts a parent that was stopped, closed or is settled; only
   // mail someone chose to send does that.
   // VI: Thư từ worker tới coordinator mà Flowie viết thay worker; thư không giao được vẫn chưa đọc, chờ `flowie check`.
   // VI: Coordinator cũng là worker chỉ được đánh thức khi nó đang chạy với chat đang mở: báo cáo tự động không bao giờ mở
   // VI: lại worker cha đã bị dừng, đóng hay đã xong; chỉ thư do ai đó chủ động gửi mới làm vậy.
   private async report(worker: Worker, type: string, text: string, about?: string, own?: string) {
      const parent = this.saved.workers.find(({ chatId }) => `chat:${chatId}` === worker.coordinator);
      const awake = !parent || (parent.status === 'running' && !!this.host.chatAgent(parent.chatId));
      try {
         await this.post({ chatId: worker.chatId }, worker.coordinator, type, text, { wake: awake, wakes: true, must: true, about, ...(own ? { extra: { own } } : {}) });
      } catch {
         // Kept, unread. VI: Đã giữ, chưa đọc.
      }
   }

   // A worktree about to be removed has its chats closed first, so its working workers end there,
   // whether or not the removal then succeeds.
   // VI: Worktree sắp bị xoá thì chat của nó đóng trước, nên worker đang làm trong đó kết thúc tại đây, dù việc xoá
   // VI: sau đó thành công hay không.
   endWorktree(worktreeId: string) {
      for (const worker of this.saved.workers) {
         if (worker.worktreeId === worktreeId && (worker.status === 'running' || worker.status === 'settled')) {
            this.end(worker);
         }
      }
   }

   // A worktree removed takes its workers to destroyed. VI: Worktree bị xoá thì worker của nó thành destroyed.
   forgetWorktree(worktreeId: string) {
      for (const worker of this.saved.workers) {
         if (worker.worktreeId === worktreeId) worker.status = 'destroyed';
      }
      this.save();
   }
}
