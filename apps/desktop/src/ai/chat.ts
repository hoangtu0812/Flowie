// Native chats with coding agents: what the agent streams becomes
// records the pane draws, a tool that needs permission waits for the person's answer, and a message sent
// while the agent works waits in a queue. Each agent runs behind an engine (chat-claude.ts drives Claude
// Code through the Agent SDK, chat-codex.ts drives `codex app-server`); this file keeps what they share:
// the journal on disk, the queue, Stop, and moving a chat from one agent to another.
// VI: Chat native với coding agent: những gì agent gửi về thành bản ghi
// VI: để pane vẽ, tool cần quyền thì chờ người dùng trả lời, và tin nhắn gửi lúc agent đang làm thì xếp hàng.
// VI: Mỗi agent chạy sau một engine (chat-claude.ts điều khiển Claude Code qua Agent SDK, chat-codex.ts điều
// VI: khiển `codex app-server`); file này giữ phần dùng chung: journal trên đĩa, hàng đợi, Stop, và việc
// VI: chuyển một chat từ agent này sang agent khác.
import { countsOf, DROPPED, markOf } from './memory';
import { hasRecords, setAside, writeWhole } from './whole-file';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { open as openToRead, readdir, readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { NO_MERGE } from './flowie-command';
import { CLAUDE_MODELS, claudeCommands, ClaudeEngine, listClaudeModels } from './chat-claude';
import { AntigravityEngine, listAntigravityModels } from './chat-antigravity';
import { CodexEngine, listCodexModels } from './chat-codex';
import { modeFor, MODES, wider } from './agent-settings';
import { customDialect } from './chat-acp';
import { listOpenCodeModels, OpenCodeEngine } from './chat-opencode';
import { CHAT_AGENTS, defaultEffort, isChatAgent, isCustom, type CustomAgent } from './custom-agent';
import { masked } from './caller-token';
import { Problem } from './git';
import { carryOver } from './handoff';
import { refused, type Reader } from './read-only';
import { sessionHolds } from './session-search';
import type {
   AgentId,
   CancelReason,
   ChatAnswer,
   ChatAttachment,
   ChatEffort,
   ChatModel,
   ChatPermissionMode,
   ChatRecord,
   ChatSnapshot,
   ChatState,
   ChatStatus,
   Spent,
   TokenUse,
} from './types';
import type { SessionRoot } from './processes';
import { currentPlace, currentRecord, folderOfOld } from './old-bots';
import { CUT } from './turn';
import { tasksIn } from './chat-tasks';
import { MOST_RECORDS, tokensOf, type ChatTask } from './types';

const NOTHING: Spent = { turns: 0, tokens: 0, priced: 0, costUsd: 0 };
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// The agents a chat can run. VI: Các agent mà một chat có thể chạy.
export type ChatAgent = AgentId;

// The models each agent last listed, shared by every chat so the switch menu can offer them.
// VI: Model mỗi agent liệt kê gần nhất, dùng chung cho mọi chat để menu chuyển agent đưa ra được.
const JUST_DEFAULT: ChatModel[] = [{ value: 'default', label: 'Default' }];
const known = new Map<ChatAgent, ChatModel[]>([
   ['claude', CLAUDE_MODELS],
   ['codex', [{ value: 'default', label: 'Default' }]],
   ['antigravity', [{ value: 'default', label: 'Default' }]],
   ['opencode', [{ value: 'default', label: 'Default' }]],
]);

// Whether a list is the one shown before the agent has listed its own: Claude's fixed list without versions,
// or only "Default".
// VI: Danh sách có phải bản tạm trước khi agent tự liệt kê không: danh sách cố định không phiên bản của Claude,
// VI: hoặc chỉ có "Default".
const isPlaceholder = (agent: ChatAgent, models: ChatModel[]) =>
   agent === 'claude' ? models === CLAUDE_MODELS : models.length < 2;

export type ChatChange = {
   model?: string;
   permissionMode?: ChatPermissionMode;
   effort?: ChatEffort;
   agent?: AgentId;
};

// What goes after a first message (DTD-1823): the text the agent reads and the note the chat shows.
// VI: Phần đi sau tin nhắn đầu (DTD-1823): văn bản agent đọc và dòng ghi chú chat hiện ra.
export type ChatBrief = { text: string; note: string };
// How long a message that gives a task waits for its brief, and one that only names something like a task, before it goes
// without. VI: Tin giao một task chờ tóm tắt bao lâu, và tin chỉ nhắc thứ giống mã task chờ bao lâu, trước khi gửi không có nó.
const BRIEF_WAIT = 15_000;
const NAMED_WAIT = 3_000;

// What the daemon adds to how a chat runs. VI: Những gì daemon thêm vào cách một chat chạy.
export type ChatRules = {
   // Requests allowed without asking, beside what the chat's own mode allows; anything else goes its usual way.
   // VI: Các yêu cầu được cho phép mà không hỏi, ngoài những gì chế độ của chat cho phép; mọi thứ khác đi như thường.
   // `never` refuses at once, as an edit from a chat that may only read. VI: `never` từ chối ngay, như yêu cầu sửa file từ chat chỉ được đọc.
   // `merge` refuses a merge, which is the person's button (DTD-2430). VI: `merge` từ chối lần gộp, vốn là nút của người dùng (DTD-2430).
   allow?: (toolName: string, input: Record<string, unknown>) => boolean | 'never' | 'merge';
   // Asked before every command, those the chat's mode or the person's own rules let run too. VI: Được hỏi trước mọi lệnh, cả những lệnh mà chế độ của chat hay luật riêng của người dùng cho chạy.
   barred?: (toolName: string, input: Record<string, unknown>) => boolean;
   // Its agent is held to reading: `allow` then answers for every tool, and nothing else runs (read-only.ts).
   // VI: Agent của nó bị giữ ở mức chỉ đọc: khi đó `allow` trả lời cho mọi công cụ, và không gì khác được chạy (read-only.ts).
   readOnly?: boolean;
   // Whose `flowie` commands it then has, a worker's when not said. VI: Khi đó nó có các lệnh `flowie` của ai, không nói thì là của worker.
   reader?: Reader;
   // Whether a path is a file the person attached, which it may read wherever it lies. VI: Đường dẫn có phải file người dùng đã đính kèm không; file đó nằm đâu cũng được đọc.
   given?: (path: unknown) => boolean;
   // The person's MCP servers stay out, which spares their share of every request (DTD-1827). VI: Bỏ MCP server của người dùng, đỡ phần token của chúng trong mọi yêu cầu (DTD-1827).
   noMcp?: boolean;
   // A worker's chat: its coordinator writes the next message, so guessing one for the person is wasted.
   // VI: Chat của worker: agent điều phối viết tin tiếp theo, nên đoán giúp người dùng là phí.
   worker?: boolean;
};

export type TurnEnd = { ms: number; isError: boolean; error?: string; use?: TokenUse; costUsd?: number };
// The running count an agent keeps for its whole session. VI: Bộ đếm cộng dồn agent giữ cho cả phiên.
// `forgets`: the agent cannot open the session again once it has stopped, so the chat brings the conversation to a new one.
// VI: `forgets`: agent đã dừng thì không mở lại được phiên, nên chat mang cuộc trò chuyện sang phiên mới.
// `copies`: until it has started, the session this one begins as a copy of, which stays as it is.
// VI: `copies`: khi chưa bắt đầu, đây là phiên mà phiên này sẽ sao chép lúc khởi đầu; phiên đó giữ nguyên.
// `told`: which version of the person's notes it was given last (memory.ts).
// VI: `told`: bản nào của sổ nhớ mà nó được đưa gần nhất (memory.ts).
export type Session = { id?: string; started: boolean; copies?: string; forgets?: boolean; told?: string; counted?: TokenUse & { costUsd: number } };

// What an engine may do to its chat. VI: Những gì một engine được làm với chat của nó.
export interface Room {
   readonly state: ChatState;
   readonly records: ChatRecord[];
   // The agent's own session: its id, and whether the agent has written it so it can be resumed.
   // VI: Phiên riêng của agent: id của nó, và agent đã ghi phiên chưa để có thể resume.
   readonly session: Session;
   cwd(): Promise<string>;
   // Variables the agent's process gets, such as the Flowie CLI. VI: Biến môi trường tiến trình agent nhận, như CLI Flowie.
   env(): Record<string, string>;
   rules(): ChatRules;
   // The person's notes as they were when this agent was opened, for its own instructions. VI: Sổ nhớ của người dùng như lúc agent này được mở, để đặt vào chỉ dẫn của nó.
   memory(): string;
   add(record: ChatRecord): void;
   changed(record: ChatRecord): void;
   find(id: string): ChatRecord | undefined;
   status(status: ChatStatus): void;
   models(models: ChatModel[]): void;
   save(): void;
   publish(): void;
   ended(end: TurnEnd): void;
   failed(cause: unknown): void;
   settle(id: string, state: 'allowed' | 'denied', answer?: string): void;
   // A request that ends without an answer, and why. VI: Yêu cầu kết thúc mà không có câu trả lời, và vì sao.
   cancel(id: string, reason: CancelReason): void;
   // The agent shows it is still at work without a new record (a tool's progress). VI: Agent cho thấy vẫn đang làm mà không có bản ghi mới (tiến độ của tool).
   alive(): void;
   // A message from the person that the engine sends on their behalf, as after approving a plan.
   // VI: Tin nhắn của người dùng mà engine gửi thay họ, như sau khi duyệt kế hoạch.
   say(text: string): void;
}

// One running agent behind a chat. VI: Một agent đang chạy phía sau chat.
export interface Engine {
   // Starts the agent when it is not running, then sends the message. VI: Mở agent nếu chưa chạy rồi gửi tin.
   send(text: string, id: string, attachments?: ChatAttachment[]): Promise<void>;
   // Gives a message to the turn that runs. False when the agent did not take it; an agent that cannot has no `join`.
   // VI: Đưa một tin vào lượt đang chạy. False khi agent không nhận; agent không làm được việc này thì không có `join`.
   join?(text: string, id: string, attachments?: ChatAttachment[]): Promise<boolean>;
   answer(approvalId: string, answer: ChatAnswer): void;
   stop(): Promise<void>;
   configure(change: ChatChange): Promise<void>;
   close(): void;
   // Its process, when the engine starts it itself (processes.ts). VI: Tiến trình của nó, khi engine tự mở (processes.ts).
   readonly pid?: number;
}

// The commands known before the chat's own session tells them. VI: Các lệnh đã biết trước khi phiên riêng của chat cho biết.
const commandsOf = (agent: ChatAgent) => (agent === 'claude' ? claudeCommands : []);

const resting = ({ state }: Chat) => state.status === 'idle' || state.status === 'failed';
// A chat on its way to another worktree takes no message until it is there, also while the move waits for background work to end.
// VI: Chat đang sang worktree khác chưa nhận tin cho tới khi đã sang, kể cả lúc lần chuyển còn chờ việc nền kết thúc.
const takes = (chat: Chat) => resting(chat) && !chat.state.next && !chat.state.moving && !chat.state.stuck?.held;
// How long an agent gets to go on by itself once its background work ended, as in orchestration.ts. VI: Agent có bao lâu để tự làm tiếp khi việc nền đã xong, như trong orchestration.ts.
const WAKE = Number(process.env.FLOWIE_WORKER_WAKE_MS) || 30_000;
// What Claude Code, Codex and the agents over ACP say of a session they do not have. VI: Lời Claude Code, Codex và các agent qua ACP nói về phiên mà chúng không có.
const NO_SESSION = /No conversation found|no rollout found|\b(session|thread|conversation)\b[^\n]{0,80}\bnot found|unknown session/i;
// The person ended the last turn. VI: Người dùng đã dừng lượt gần nhất.
const stoppedLast = ({ records }: Chat) => {
   const end = records.findLast(({ kind }) => kind === 'turn');
   return end?.kind === 'turn' && !!end.stopped;
};

type Chat = {
   state: ChatState;
   records: ChatRecord[];
   session: Session;
   engine?: Engine;
   memory?: string;
   room: Room;
   stopTimer?: NodeJS.Timeout;
   // Until a move that waits goes, with nothing left running. VI: Tới lúc lần chuyển đang chờ được thực hiện, khi không còn gì chạy.
   moveTimer?: NodeJS.Timeout;
   // The message whose brief is being read: the agent does not have it yet, so Stop, a close or a failure takes it back.
   // VI: Tin đang chờ đọc tóm tắt: agent chưa nhận nó, nên Stop, đóng chat hay lỗi sẽ thu lại tin đó.
   preparing?: string;
   // After Stop the queue waits for the person instead of going on. VI: Sau Stop hàng đợi chờ người dùng.
   holdQueue?: boolean;
   // The next message carries the conversation so far to a new agent. VI: Tin tiếp theo mang cuộc trò chuyện sang agent mới.
   carry?: boolean;
   // Who waits to hear whether the agent took the message this turn opened with (see `notify`).
   // VI: Ai chờ biết agent có nhận tin nhắn mà lượt này mở ra không (xem `notify`).
   taking?: (delivered: boolean) => void;
   // The orchestration mail given to the agent, by mail id, newest last (see `fate`). VI: Thư điều phối đã đưa cho agent, theo mã thư, mới nhất ở cuối (xem `fate`).
   sent: string[];
   // The folders its agent worked in before, the latest last, and the words that tell the agent it is in another one now. They wait for
   // the first message it takes there, on disk too: without them agents went on writing in the folder they knew (DTD-2402).
   // VI: Các thư mục agent của chat từng làm, mới nhất ở cuối, và câu báo cho agent biết nay nó ở thư mục khác. Câu đó chờ tin đầu tiên
   // VI: agent nhận ở nơi mới, cả trên đĩa: thiếu nó agent vẫn ghi vào thư mục cũ (DTD-2402).
   left: string[];
   owes?: string;
   telling?: boolean;
   // The person wrote here themselves (see `wrote`). VI: Chính người dùng đã viết ở đây (xem `wrote`).
   persons?: true;
};
// How many mail ids a journal keeps. VI: Journal giữ bao nhiêu mã thư.
const MOST_SENT = 200;


type Saved = Pick<
   ChatState,
   'chatId' | 'worktreeId' | 'folder' | 'agent' | 'model' | 'runs' | 'permissionMode' | 'effort'
> & {
   sessionId?: string;
   started: boolean;
   copies?: string;
   forgets?: boolean;
   told?: string;
   counted?: Session['counted'];
   notes?: ChatState['notes'];
   spent?: Spent;
   carry?: boolean;
   // Messages still waiting, with the card one shows as. VI: Các tin còn đang chờ, kèm thẻ mà tin đó hiện ra.
   queued?: (ChatState['queued'][number] & { card?: ChatRecord })[];
   sent?: string[];
   // When the turn that ran as this was written began. VI: Lúc lượt đang chạy khi ghi file này bắt đầu.
   turnStartedAt?: number;
   left?: string[];
   owes?: string;
   persons?: true;
   next?: ChatState['next'];
   // Why the last move did not go. One still being put back is not kept here: chat-move.ts has its own journal of it.
   // VI: Vì sao lần chuyển gần nhất không đi được. Lần chuyển còn đang trả lại không ghi ở đây: chat-move.ts có nhật ký riêng của nó.
   stuck?: ChatState['stuck'];
   records: ChatRecord[];
};

const missing = (cause: unknown) => (cause as NodeJS.ErrnoException)?.code === 'ENOENT';
// A journal that cannot be understood is kept under another name before this chat writes its own, and the chat says where.
// One that cannot be read now (another program holds it) is no such file: the chat then does not open, and can be tried again.
// VI: Journal không hiểu được thì được giữ dưới tên khác trước khi chat này ghi journal của nó, và chat cho biết ở đâu. File lúc này
// VI: chưa đọc được (chương trình khác đang giữ) thì không phải như vậy: chat khi đó không mở, và có thể thử lại.
function savedIn(file: string): { saved: Partial<Saved>; lost?: ChatRecord } {
   try {
      return { saved: (JSON.parse(readFileSync(file, 'utf8')) ?? {}) as Partial<Saved> };
   } catch (cause) {
      if (missing(cause)) return { saved: {} };
      if (!(cause instanceof SyntaxError)) throw cause;
      const aside = setAside(file);
      return { saved: {}, lost: { kind: 'notice', id: randomUUID(), tone: 'error', text: `Flowie không đọc được những gì đã lưu của chat này. File còn nguyên ở ${aside}\nFlowie could not read what was saved of this chat. The file is kept at ${aside}` } };
   }
}
export class Chats {
   private readonly all = new Map<string, Chat>();
   private readonly saveTimers = new Map<string, NodeJS.Timeout>();
   private readonly sendTimers = new Map<string, NodeJS.Timeout>();
   // Flowie's own requests still open, by id. VI: Các yêu cầu của chính Flowie còn mở, theo id.
   private readonly own = new Map<string, (answer?: ChatAnswer) => void>();
   // Chats whose newest request the rules are answering, which nobody waits for. VI: Các chat có yêu cầu mới nhất đang được luật trả lời, không ai phải chờ.
   private readonly deciding = new Set<string>();
   private readonly cards = new Map<string, ChatRecord>();
   // Who waits to hear whether a queued message from orchestration reached the agent, by queue item id.
   // VI: Ai chờ biết tin từ điều phối đang xếp hàng có tới được agent không, theo id mục trong hàng đợi.
   private readonly outcomes = new Map<string, { done: (delivered: boolean) => void; mails: string[] }>();
   private readonly asking = new Map<ChatAgent, Promise<boolean>>();
   // Called when a turn ends in a chat that is to move then (chat-move.ts); `on` when its queue goes on afterwards.
   // VI: Được gọi khi hết lượt ở một chat sẽ chuyển lúc đó (chat-move.ts); `on` khi hàng chờ của nó làm tiếp sau đó.
   atRest?: (chatId: string, on: boolean) => void;
   // A move of this chat the app has yet to put back. VI: Lần chuyển của chat này mà app chưa trả lại xong.
   heldBy?: (chatId: string) => ChatState['stuck'];

   constructor(
      private readonly folder: string,
      private readonly send: (channel: string, ...values: unknown[]) => void,
      private readonly cwdOf: (worktreeId: string) => Promise<string>,
      private readonly envOf: (state: ChatState) => Record<string, string> = () => ({}),
      private readonly rulesOf: (state: ChatState) => ChatRules = () => ({}),
      // The brief of the Flowie task the first message names, if any (DTD-1823). VI: Tóm tắt task Flowie mà tin đầu nhắc tới (DTD-1823).
      private readonly briefOf?: (state: ChatState, text: string, task?: string) => Promise<ChatBrief | undefined>,
      // What a new chat starts with (Settings › Agents, DTD-1796); a chat that was saved keeps its own.
      // VI: Chat mới bắt đầu với gì (Settings › Agent, DTD-1796); chat đã lưu giữ lựa chọn của nó.
      private readonly startOf: (agent: ChatAgent) => { model?: string; effort?: string; permissionMode?: ChatPermissionMode } = () => ({}),
      // The agents the person added, as they are now. VI: Các agent người dùng tự thêm, như hiện tại.
      private readonly customs: () => CustomAgent[] = () => [],
      // What goes to the agent with a message of the person's, and is not shown. VI: Phần gửi cho agent kèm một tin của người dùng, và không hiện ra.
      private readonly hintOf: (state: ChatState, text: string) => string | undefined = () => undefined,
      // The person's notes for a chat's project, read when its agent is opened. VI: Sổ nhớ của người dùng cho dự án của chat, đọc khi agent của nó được mở.
      private readonly memoryOf: (state: ChatState) => string = () => ''
   ) {
      mkdirSync(folder, { recursive: true });
   }

   private added(id: ChatAgent) {
      const agent = this.customs().find((one) => one.id === id);
      if (agent) return agent;
      throw new Problem(
         'Agent của chat này không còn trong Settings › Agents. Thêm lại, hoặc chuyển chat sang agent khác.',
         'This chat’s agent is no longer in Settings › Agents. Add it again, or move the chat to another agent.'
      );
   }

   // Where a chat stands and which agent it runs, by its journal, open or not.
   // VI: Chat đứng ở đâu và chạy agent nào, theo journal của nó, dù đang mở hay không.
   keptAt(chatId: string) {
      try {
         const { worktreeId, agent } = JSON.parse(readFileSync(this.file(chatId), 'utf8')) as Partial<Saved>;
         return typeof worktreeId === 'string' && isChatAgent(agent) ? { worktreeId: currentPlace(worktreeId), agent } : undefined;
      } catch {
         return undefined;
      }
   }

   // A chat id names a file, so only a UUID is accepted. VI: Id chat thành tên file nên chỉ nhận UUID.
   private file(chatId: string) {
      if (!ID.test(chatId))
         throw new Problem('Mã chat không hợp lệ.', 'This chat id is not valid.');
      return join(this.folder, `${chatId}.json`);
   }

   private chat(chatId: string) {
      const chat = this.all.get(chatId);
      if (!chat) throw new Problem('Cuộc chat này chưa mở.', 'This chat is not open.');
      return chat;
   }

   // Opens a chat from its journal, or starts an empty one with the agent its tab asked for. Nothing
   // runs until the first message.
   // VI: Mở chat từ journal, hoặc tạo chat trống với agent mà tab yêu cầu. Chưa chạy gì cho tới tin nhắn đầu.
   // `folder` is where a new chat works when that is not its worktree's folder. VI: `folder` là nơi chat mới làm việc khi khác thư mục của worktree.
   open(chatId: string, worktreeId: string, agent: ChatAgent = 'claude', folder?: string): ChatSnapshot {
      let chat = this.all.get(chatId);
      if (!chat) {
         const file = this.file(chatId);
         const { saved, lost } = savedIn(file);
         const runs = isChatAgent(saved.agent) ? saved.agent : agent;
         // One of a version before 0.42.0 may stand on no desk of today: it opens where it is asked for, and works in its own folder (old-bots.ts).
         // VI: Chat của bản trước 0.42.0 có thể đứng ở nơi nay không còn: nó mở ở nơi được yêu cầu, và làm việc trong thư mục riêng của nó (old-bots.ts).
         const old = folderOfOld(saved.worktreeId);
         const records = Array.isArray(saved.records) ? saved.records.map(currentRecord) : lost ? [lost] : [];
         const start = Array.isArray(saved.records) ? {} : this.startOf(runs);
         chat = {
            state: {
               chatId,
               worktreeId: old ? currentPlace(worktreeId) : (saved.worktreeId ?? currentPlace(worktreeId)),
               folder: saved.folder ?? (old ?? (Array.isArray(saved.records) ? undefined : folder)),
               agent: runs,
               status: 'idle',
               model: typeof saved.model === 'string' ? saved.model : (start.model ?? 'default'),
               runs: typeof saved.runs === 'string' ? saved.runs : undefined,
               permissionMode:
                  saved.permissionMode && MODES.includes(saved.permissionMode)
                     ? saved.permissionMode
                     : (start.permissionMode ?? 'default'),
               effort: typeof saved.effort === 'string' ? saved.effort : (start.effort ?? defaultEffort(runs)),
               models: known.get(runs) ?? JUST_DEFAULT,
               others: [],
               canFork: false,
               commands: commandsOf(runs),
               queued: [],
               notes: saved.notes,
               spent: saved.spent,
               next: saved.next,
               stuck: saved.stuck,
            },
            records,
            // A journal from before agents could change used the chat id as Claude's session id.
            // VI: Journal từ trước khi đổi được agent dùng id chat làm id phiên Claude.
            session: {
               id:
                  typeof saved.sessionId === 'string'
                     ? saved.sessionId
                     : runs === 'claude'
                       ? chatId
                       : undefined,
               started: saved.started === true,
               copies: typeof saved.copies === 'string' ? saved.copies : undefined,
               forgets: saved.forgets === true || undefined,
               told: typeof saved.told === 'string' ? saved.told : undefined,
               counted: saved.counted,
            },
            carry: saved.carry === true,
            sent: Array.isArray(saved.sent) ? saved.sent : [],
            left: Array.isArray(saved.left) ? saved.left : [],
            owes: typeof saved.owes === 'string' ? saved.owes : undefined,
            persons: saved.persons === true || undefined,
         } as Omit<Chat, 'room'> as Chat;
         // What was still queued when the chat closed or the daemon ended waits again, as after Stop.
         // VI: Những gì còn xếp hàng khi chat đóng hay daemon dừng lại tiếp tục chờ, như sau Stop.
         for (const { card, ...item } of Array.isArray(saved.queued) ? saved.queued : []) {
            chat.state.queued.push(item);
            if (card) this.cards.set(item.id, currentRecord(card));
         }
         chat.room = this.roomOf(chat);
         // An answer lost with the app cannot come any more, and neither can the rest of a reply cut short: left open,
         // the next reply would be written over it.
         // VI: Câu trả lời mất theo app sẽ không tới nữa, phần còn lại của câu trả lời bị ngắt cũng vậy: nếu để mở, câu
         // VI: trả lời kế tiếp sẽ ghi đè lên nó.
         for (const record of chat.records) {
            if (record.kind === 'approval' && record.state === 'pending') {
               record.state = 'cancelled';
               record.reason = 'restarted';
            } else if (record.kind === 'text' || record.kind === 'thinking' || record.kind === 'tool') {
               if (record.kind === 'tool' && !record.done) record.isError = true;
               record.done = true;
            }
         }
         // A turn that ran when the file was last written never ended: without its end it would read as one that did.
         // VI: Lượt đang chạy khi file được ghi lần cuối thì chưa hề kết thúc: thiếu phần kết, nó sẽ bị đọc như lượt đã xong.
         if (typeof saved.turnStartedAt === 'number') {
            const at = Math.round(statSync(file).mtimeMs);
            records.push({ kind: 'turn', id: randomUUID(), ms: Math.max(0, at - saved.turnStartedAt), isError: true, error: CUT.en, at });
         }
         this.all.set(chatId, chat);
         const held = this.heldBy?.(chatId);
         if (held) this.hold(chatId, held);
         // The app ended before the turn did. VI: App đã tắt trước khi hết lượt.
         if (chat.state.next) queueMicrotask(() => this.atRest?.(chatId, false));
      }
      this.refresh(chat);
      void this.askModels('claude', async () => homedir());
      void this.askModels('codex', async () => homedir());
      void this.askModels('antigravity', async () => homedir());
      void this.askModels('opencode', async () => homedir());
      return { ...chat.state, records: chat.records };
   }

   // Claude Code, Codex, Antigravity and OpenCode are asked for their models while their list is still the placeholder
   // (Claude's fixed list without versions, or only "Default"), so a chat that has not run yet already offers
   // "Opus 5.5" and not only "Opus", and Antigravity's Gemini and Claude models and not only "Default". One ask per
   // agent is in flight at a time; its list goes to every chat of that agent still on the placeholder and to every
   // chat's switch menu. A failed or empty answer keeps the placeholder and the next ask tries again. Claude Code,
   // Antigravity and OpenCode are asked in the home folder, so no project's own hooks or settings run for them.
   // VI: Claude Code, Codex, Antigravity và OpenCode được hỏi danh sách model khi danh sách vẫn là bản tạm (danh sách cố định
   // VI: không phiên bản của Claude, hoặc chỉ có "Default"), để chat chưa chạy cũng đã đưa ra "Opus 5.5" chứ không chỉ
   // VI: "Opus", và các model Gemini, Claude của Antigravity chứ không chỉ "Default". Mỗi agent chỉ có một lời hỏi
   // VI: đang chạy; danh sách trả về được gán cho mọi chat của agent đó còn dùng bản tạm, và cho menu chuyển agent của
   // VI: mọi chat. Trả lời lỗi hoặc rỗng thì giữ bản tạm, lần hỏi sau thử lại. Claude Code, Antigravity
   // VI: và OpenCode được hỏi trong thư mục nhà, để không chạy hook hay cài đặt riêng của dự án nào.
   private askModels(agent: ChatAgent, cwd: () => Promise<string>): Promise<boolean> {
      // An added agent lists its models in its first session. VI: Agent tự thêm liệt kê model trong phiên đầu tiên.
      if (isCustom(agent) || !isPlaceholder(agent, known.get(agent) ?? [])) return Promise.resolve(true);
      let asked = this.asking.get(agent);
      if (!asked) {
         const list = {
            claude: listClaudeModels,
            codex: listCodexModels,
            antigravity: listAntigravityModels,
            opencode: listOpenCodeModels,
         }[agent];
         asked = cwd()
            .then(list)
            .then((models) => {
               if (models.length < 2) return false;
               for (const one of this.all.values()) {
                  if (one.state.agent === agent && isPlaceholder(agent, one.state.models)) one.state.models = models;
                  if (one.state.agent === agent && !one.state.commands.length) one.state.commands = commandsOf(agent);
               }
               known.set(agent, models);
               for (const one of this.all.values()) this.publish(one);
               return true;
            })
            .catch(() => false)
            .then((found) => {
               if (!found) this.asking.delete(agent);
               return found;
            });
         this.asking.set(agent, asked);
      }
      return asked;
   }

   private roomOf(chat: Chat): Room {
      return {
         state: chat.state,
         records: chat.records,
         session: chat.session,
         cwd: async () => chat.state.folder ?? this.cwdOf(chat.state.worktreeId),
         env: () => this.envOf(chat.state),
         rules: () => this.rulesOf(chat.state),
         memory: () => chat.memory ?? '',
         // The agent's own record shows it took the message its turn opened with; a notice (an error the provider
         // reported, a setting it refused) does not. VI: Bản ghi của chính agent cho thấy nó đã nhận tin nhắn mà lượt mở ra;
         // VI: một thông báo (lỗi provider báo, cài đặt bị từ chối) thì không.
         // A subagent's record (it has a parent tool) may belong to background work of an earlier turn, so it shows
         // nothing about this one. VI: Bản ghi của subagent (có tool cha) có thể thuộc việc nền của lượt trước, nên không
         // VI: cho biết gì về lượt này.
         add: (record) => {
            if (record.kind !== 'notice' && !('parent' in record && record.parent)) this.took(chat, true);
            this.add(chat, record);
         },
         changed: (record) => this.changed(chat, record),
         find: (id) => chat.records.find((one) => one.id === id),
         status: (status) => {
            if (status === 'waiting' && this.deciding.has(chat.state.chatId)) return;
            chat.state.status = status;
            // A turn the agent opened by itself (after its background work ended) has no deliver() to time it.
            // VI: Lượt agent tự mở (sau khi việc nền xong) không qua deliver() nên được bấm giờ ở đây.
            if (status !== 'idle' && status !== 'failed') chat.state.turnStartedAt ??= Date.now();
            // A question is on disk before anyone sees it: a daemon that ends before the timer would leave no trace of what was asked.
            // VI: Câu hỏi có trên đĩa trước khi ai nhìn thấy nó: daemon chết trước khi hết giờ chờ sẽ không để lại dấu vết gì của điều đã hỏi.
            if (status === 'waiting') {
               try {
                  this.flush(chat);
               } catch {
                  this.save(chat);
               }
            }
            this.publish(chat);
         },
         models: (models) => {
            if (!models.length) return;
            known.set(chat.state.agent as ChatAgent, models);
            chat.state.models = models;
            this.publish(chat);
         },
         save: () => this.save(chat),
         publish: () => this.publish(chat),
         // A turn the agent opened by itself may end while a message still waits for its brief, or after Stop took that message
         // back; that is not the message's end, and the queue does not go on from it.
         // shortcut: one that outlasts the brief still counts as the message's end; tell the turns apart by id if that is ever seen.
         // VI: Lượt agent tự mở có thể kết thúc khi một tin còn chờ tóm tắt, hoặc sau khi Stop đã thu lại tin đó; đó không phải là
         // VI: kết thúc của tin này, và hàng đợi không chạy tiếp từ đó.
         ended: (end) => (chat.preparing || resting(chat) ? this.finish(chat, !end.isError) : this.ended(chat, end)),
         failed: (cause) => this.fail(chat, cause),
         settle: (id, state, answer) => this.settle(chat, id, state, answer),
         cancel: (id, reason) => this.settle(chat, id, 'cancelled', undefined, reason),
         say: (text) => void this.message(chat.state.chatId, text),
         alive: () => this.send('ai:chat:alive', chat.state.chatId),
      };
   }

   // The models to choose from before any chat exists (the dialogs that start one), the same lists a chat's model menu
   // shows. With no agent, every agent's list as known now, at once, so a slow agent never holds the others back.
   // With an agent (anything else from the pane is read as no agent), that agent is asked as askModels does in the
   // home folder and its list comes back when the ask ends, at most a minute later: agy alone may take 40 seconds.
   // VI: Các model để chọn trước khi có chat nào (các hộp thoại mở chat), cùng danh sách mà menu model của chat hiện.
   // VI: Không có agent thì trả ngay danh sách đang biết của mọi agent, để agent chậm không giữ chân agent khác. Có
   // VI: agent (giá trị khác từ pane coi như không có) thì hỏi agent đó như askModels trong thư mục nhà và trả danh
   // VI: sách khi việc hỏi xong, chậm nhất sau một phút: riêng agy có thể mất 40 giây.
   async models(agent?: unknown) {
      const entry = (id: ChatAgent) => ({ agent: id, models: known.get(id) ?? [], effort: defaultEffort(id) });
      if (!isChatAgent(agent)) return CHAT_AGENTS.map(entry);
      let timer: NodeJS.Timeout | undefined;
      await Promise.race([
         this.askModels(agent, async () => homedir()),
         new Promise((resolve) => (timer = setTimeout(resolve, 60_000))),
      ]);
      clearTimeout(timer);
      return [entry(agent)];
   }

   // "Continue in chat": a session that ran in a terminal becomes this chat's, started, so the first
   // message resumes it; what was said comes along when it is known. An existing chat is never written over.
   // VI: "Continue in chat": phiên đã chạy trong terminal trở thành phiên của chat này, coi như đã bắt đầu, nên tin
   // VI: nhắn đầu tiên resume nó; những gì đã nói được mang theo khi biết. Chat đã có thì không bao giờ bị ghi đè.
   // `copy`: the session may still be open elsewhere, so the chat gets a copy of it and neither writes the other's (Claude Code only).
   // VI: `copy`: phiên có thể vẫn đang mở ở nơi khác, nên chat nhận một bản sao và không bên nào ghi vào phiên của bên kia (chỉ Claude Code).
   adopt(chatId: string, worktreeId: string, agent: ChatAgent, sessionId: string | undefined, records: ChatRecord[], note = 'Continued from the terminal.', copy = false, folder?: string) {
      const file = this.file(chatId);
      if (this.all.has(chatId) || hasRecords(file)) {
         throw new Problem('Cuộc chat này đã có.', 'This chat already exists.');
      }
      const { lost } = savedIn(file);
      const saved: Saved = {
         chatId,
         worktreeId,
         folder,
         agent,
         model: 'default',
         permissionMode: 'default',
         effort: defaultEffort(agent),
         // Without a session the conversation so far goes to the agent with the first message (a hand-off).
         // VI: Không có phiên thì cuộc trò chuyện tới giờ được gửi cho agent cùng tin nhắn đầu tiên (hand-off).
         sessionId: copy ? randomUUID() : sessionId,
         started: !!sessionId && !copy,
         copies: copy ? sessionId : undefined,
         carry: !sessionId,
         records: [...records, { kind: 'notice', id: randomUUID(), text: note, tone: 'info' }, ...(lost ? [lost] : [])],
      };
      writeWhole(file, JSON.stringify(saved));
      return this.open(chatId, worktreeId, agent);
   }

   // A message sent while the agent works waits in the queue and goes after the turn. With `now` it joins the
   // turn that runs, where the agent can take it; otherwise it waits like the others.
   // VI: Tin nhắn gửi lúc agent đang làm nằm trong hàng đợi và được gửi sau lượt hiện tại. Có `now` thì tin vào
   // VI: thẳng lượt đang chạy, khi agent nhận được; không thì chờ như các tin khác.
   // `task`: the Flowie task this gives the agent. It always has a turn of its own, whose end is how the task is told to stand.
   // VI: `task`: task Flowie mà tin này giao cho agent. Nó luôn có lượt riêng, vì lượt đó kết thúc ra sao cho biết task đang thế nào.
   async message(chatId: string, text: string, attachments: ChatAttachment[] = [], now = false, task?: string) {
      const chat = this.chat(chatId);
      if (!text.trim() && !attachments.length) return;
      const rested = takes(chat);
      if (now && !task && (await this.join(chat, text, attachments))) return;
      if (takes(chat) && (rested || !stoppedLast(chat))) {
         await this.deliver(chat, text, undefined, attachments, undefined, undefined, task);
      } else {
         chat.state.queued.push({ id: randomUUID(), text, ...(attachments.length ? { attachments } : {}), ...(task && { task }) });
         this.publish(chat);
         this.save(chat);
      }
   }

   // Reads the person's notes for the agent about to open, which keeps them until it ends. Claude and Codex take them among their own
   // instructions (chat-claude.ts, chat-codex.ts), but a session that goes on may keep the instructions it began with, and ACP has no
   // place for any: there the message brings them, when the session was not given this version yet.
   // VI: Đọc sổ nhớ cho agent sắp mở, và agent giữ bản đó tới khi kết thúc. Claude và Codex nhận sổ trong chỉ dẫn của chúng (chat-claude.ts,
   // VI: chat-codex.ts), nhưng phiên tiếp nối có thể giữ chỉ dẫn từ lúc bắt đầu, còn ACP không có chỗ cho chỉ dẫn: khi đó tin nhắn mang sổ theo,
   // VI: nếu phiên chưa được đưa bản này.
   private remembered(chat: Chat, prompt: string) {
      const { session, state } = chat;
      const words = (chat.memory = this.memoryOf(state));
      const goesOn = !!session.copies || (session.started && !!session.id);
      if (!goesOn && (state.agent === 'claude' || state.agent === 'codex')) return prompt;
      const before = goesOn ? (session.told ?? '') : '';
      return markOf(words) === before ? prompt : `${prompt}\n\n${words || DROPPED}`;
   }

   private hinted(chat: Chat, text: string, prompt = text) {
      const hint = this.hintOf(chat.state, text);
      return hint ? `${prompt}\n\n${hint}` : prompt;
   }

   // Whether the running turn took the message, which then stands in the chat. Not while the turn is being stopped, nor when
   // another agent takes over with the next message, as that message is for the other one.
   // VI: Lượt đang chạy có nhận tin không; nhận thì tin hiện trong chat. Không áp dụng khi lượt đang bị dừng, hay khi agent khác
   // VI: tiếp quản từ tin kế tiếp, vì tin đó dành cho agent kia.
   private async join(chat: Chat, text: string, attachments: ChatAttachment[] = []) {
      if (resting(chat) || chat.state.switchTo || chat.holdQueue || chat.preparing || !chat.engine?.join) return false;
      const id = randomUUID();
      const taken = await chat.engine.join(this.hinted(chat, text), id, attachments).catch(() => false);
      if (taken) this.add(chat, { kind: 'user', id, text, at: Date.now(), joined: true, ...(attachments.length ? { attachments } : {}) });
      return taken;
   }

   // A message from orchestration: shown as its card instead of a bubble, and queued like any other
   // while the agent works. `done` hears once whether the agent took it. Taken means the turn it opened shows the
   // agent's own work: the agent's first record of that turn, or the turn ending cleanly; a prompt handed to the
   // agent's process is not enough, as the process may never start. Not taken means it never will be: the turn
   // failed or ended in an error before the agent showed anything, or the message left the queue undelivered
   // (Stop, the chat failing, closing or the daemon ending; see `release`). A message with
   // `done` belongs to its sender, which keeps it on disk and sends it again, so only the others are saved with the
   // queue. `mails` are the ids of the mail it carries, noted in the journal before the agent gets it (`fate`).
   // VI: Tin nhắn từ điều phối: hiện thành thẻ thay cho bong bóng, và xếp hàng như tin khác khi agent đang làm. `done`
   // VI: được báo một lần agent có nhận tin không. Đã nhận là lượt nó mở ra có việc của chính agent: bản ghi đầu tiên của
   // VI: agent trong lượt đó, hoặc lượt kết thúc không lỗi; chỉ đưa prompt cho tiến trình agent thì chưa đủ, vì tiến trình
   // VI: có thể không bao giờ chạy. Không nhận là sẽ không bao giờ nhận: lượt thất bại hay kết thúc lỗi trước khi agent
   // VI: hiện gì, hoặc tin rời hàng đợi mà chưa giao (Stop, chat thất bại, đóng hay daemon dừng; xem `release`). Tin có
   // VI: `done` thuộc về người gửi, nơi giữ nó trên đĩa và gửi lại, nên chỉ các tin khác được lưu cùng hàng đợi. `mails`
   // VI: là mã các thư nó mang, được ghi vào journal trước khi agent nhận (`fate`).
   async notify(chatId: string, card: ChatRecord, text: string, done?: (delivered: boolean) => void, mails: string[] = [], attachments: ChatAttachment[] = [], task?: string) {
      const chat = this.chat(chatId);
      if (takes(chat)) {
         await this.deliver(chat, text, card, attachments, done, mails, task);
      } else {
         const id = randomUUID();
         this.cards.set(id, card);
         if (done) this.outcomes.set(id, { done, mails });
         chat.state.queued.push({ id, text, quiet: true, ...(attachments.length ? { attachments } : {}), ...(task && { task }) });
         this.publish(chat);
         this.save(chat);
      }
   }

   // Ends the wait of a queued message's sender. VI: Kết thúc việc chờ của người gửi một tin đang xếp hàng.
   private outcome(id: string, delivered: boolean) {
      const waiting = this.outcomes.get(id);
      this.outcomes.delete(id);
      this.cards.delete(id);
      waiting?.done(delivered);
   }

   // Ends the wait of the message the current turn opened with. VI: Kết thúc việc chờ của tin nhắn mà lượt hiện tại mở ra.
   private took(chat: Chat, delivered: boolean) {
      const done = chat.taking;
      chat.taking = undefined;
      if (delivered && chat.telling) {
         chat.owes = undefined;
         this.save(chat);
      }
      chat.telling = false;
      done?.(delivered);
   }

   // Gives orchestration's queued messages back to their sender when this queue will not deliver them (Stop, the
   // chat failing or going away). Everything else, such as the person's own drafts, stays queued, on disk too.
   // VI: Trả các tin của điều phối đang xếp hàng về cho người gửi khi hàng đợi này sẽ không giao chúng (Stop, chat thất
   // VI: bại hay mất đi). Mọi tin khác, như bản nháp của người dùng, vẫn xếp hàng, cả trên đĩa.
   private release(chat: Chat) {
      const kept = chat.state.queued.filter(({ id }) => !this.outcomes.has(id));
      const released = chat.state.queued.filter((item) => !kept.includes(item));
      if (!released.length) return;
      chat.state.queued = kept;
      for (const { id } of released) this.outcome(id, false);
   }

   // A card that only shows, such as "Started worker". VI: Thẻ chỉ để hiện, như "Started worker".
   note(chatId: string, card: ChatRecord) {
      this.add(this.chat(chatId), card);
   }

   // A chat's records, from memory when it is open, else from its journal. VI: Bản ghi của chat, từ bộ nhớ khi đang mở, nếu không thì từ journal.
   recordsOf(chatId: string): ChatRecord[] {
      const open = this.all.get(chatId);
      if (open) return open.records;
      try {
         const saved = JSON.parse(readFileSync(this.file(chatId), 'utf8')) as Saved;
         return Array.isArray(saved.records) ? saved.records : [];
      } catch {
         return [];
      }
   }

   // The live state of an open chat. VI: Trạng thái hiện tại của một chat đang mở.
   // The person sends a message here, from the app or a phone. It is kept, as the chat itself does not tell it from one that Flowie or an agent sent:
   // an agent can open a chat with words of its own, and an automation does. A chat that was given its work by another agent stays that one's.
   // VI: Người dùng gửi tin ở đây, từ app hoặc điện thoại. Điều này được giữ lại, vì bản thân chat không phân biệt được với tin do Flowie hay agent gửi: agent
   // VI: mở được chat bằng lời của chính nó, và automation cũng vậy. Chat được agent khác giao việc thì vẫn là của agent đó.
   wrote(chatId: string) {
      const chat = this.all.get(chatId);
      if (!chat || chat.persons || chat.records.some((record) => record.kind === 'orchestration' && record.event === 'task')) return;
      chat.persons = true;
      this.save(chat);
   }
   isPersons = (chatId: string) => this.all.get(chatId)?.persons === true;

   stateOf(chatId: string) {
      return this.all.get(chatId)?.state;
   }

   // Every chat with a running agent, for the Processes tab. VI: Mọi chat có agent đang chạy, cho tab Processes.
   roots(): SessionRoot[] {
      return [...this.all.values()]
         .filter(({ engine }) => engine)
         .map(({ state, session, engine }) => ({ pid: engine!.pid, session: session.id, chatId: state.chatId, worktreeId: state.worktreeId, agent: state.agent, tokens: state.spent?.tokens }));
   }

   // What became of mail this chat was given before: `new`, its agent never got it; `seen`, the agent's session holds
   // it; `unsure`, it was given and the session cannot be read to tell.
   // VI: Chuyện gì đã xảy ra với thư từng đưa cho chat này: `new`, agent chưa từng nhận; `seen`, phiên của agent đang có
   // VI: nó; `unsure`, đã đưa nhưng không đọc được phiên để biết chắc.
   fate(chatId: string, mailId: string): 'new' | 'seen' | 'unsure' {
      const chat = this.all.get(chatId);
      if (!chat?.sent.includes(mailId)) return 'new';
      const holds = sessionHolds(chat.state.agent, chat.session.id, mailId);
      return holds === undefined ? 'unsure' : holds ? 'seen' : 'new';
   }

   // The Flowie tasks of chats that may not be open, those from their journals. VI: Task Flowie của các chat có thể chưa mở, khi đó đọc từ journal.
   tasksOf(chatIds: string[]): Record<string, ChatTask[]> {
      return Object.fromEntries(
         chatIds.flatMap((chatId) => {
            const open = this.all.get(chatId);
            if (open) return open.state.tasks ? [[chatId, open.state.tasks]] : [];
            try {
               const text = readFileSync(this.file(chatId), 'utf8');
               // Most chats have none, and a long journal is slow to read as JSON. VI: Hầu hết chat không có task nào, và journal dài thì đọc JSON chậm.
               if (!text.includes('"task":"')) return [];
               const { records = [], queued = [] } = JSON.parse(text) as Partial<Saved>;
               const tasks = tasksIn(records, { queued, status: 'idle' });
               return tasks ? [[chatId, tasks]] : [];
            } catch {
               return [];
            }
         })
      );
   }

   // Takes a task off this chat: what was said stays, a message that still waits for its turn goes. A turn that runs goes on.
   // VI: Gỡ một task khỏi chat này: những gì đã nói vẫn còn, tin còn chờ tới lượt thì bỏ đi. Lượt đang chạy vẫn chạy tiếp.
   dropTask(chatId: string, task: string) {
      const chat = this.chat(chatId);
      for (const record of chat.records) if (record.kind === 'user' && record.task === task) delete record.task;
      chat.state.queued = chat.state.queued.filter((item) => item.task !== task);
      this.publish(chat);
      this.save(chat);
   }

   agentOf(chatId: string) {
      return this.all.get(chatId)?.state.agent;
   }

   // Drops a queued message, or sends it now: as the next turn when the agent is free, else into the turn that runs; one the
   // agent does not take keeps its place at the front. A message from orchestration that is sent now keeps its card and its
   // sender's wait; while the agent works it already goes first when the turn ends, so asking to send it now changes nothing.
   // Answers whether the message was still waiting.
   // VI: Bỏ tin nhắn đợi, hoặc gửi ngay: thành lượt kế tiếp khi agent rảnh, không thì vào lượt đang chạy; tin mà agent không
   // VI: nhận thì đứng đầu hàng đợi. Tin từ điều phối được gửi ngay vẫn giữ thẻ và việc chờ của người gửi; khi agent đang làm,
   // VI: nó vốn đã đi đầu lúc lượt kết thúc, nên yêu cầu gửi ngay không đổi gì. Trả lời tin đó có còn đang chờ không.
   async unqueue(chatId: string, id: string, sendNow = false) {
      const chat = this.chat(chatId);
      const item = chat.state.queued.find((one) => one.id === id);
      const free = takes(chat);
      if (!item || (sendNow && item.quiet && !free)) {
         this.publish(chat);
         return !!item;
      }
      chat.state.queued = chat.state.queued.filter((one) => one.id !== id);
      this.publish(chat);
      this.save(chat);
      if (!sendNow) {
         this.outcome(id, false);
         return true;
      }
      const card = this.cards.get(id);
      const waiting = this.outcomes.get(id);
      this.cards.delete(id);
      this.outcomes.delete(id);
      if (free) await this.deliver(chat, item.text, card, item.attachments, waiting?.done, waiting?.mails, item.task);
      else if (item.task || !(await this.join(chat, item.text, item.attachments))) {
         // The turn may have ended while the agent was asked; when it was stopped, nothing starts by itself.
         // VI: Lượt có thể đã kết thúc trong lúc hỏi agent; nếu do bấm dừng thì không gì tự chạy.
         if (takes(chat) && !stoppedLast(chat)) await this.deliver(chat, item.text, undefined, item.attachments, undefined, undefined, item.task);
         else {
            chat.state.queued.unshift(item);
            this.publish(chat);
            this.save(chat);
         }
      }
      return true;
   }

   private async deliver(
      chat: Chat,
      text: string,
      card?: ChatRecord,
      attachments: ChatAttachment[] = [],
      done?: (delivered: boolean) => void,
      mails: string[] = [],
      task?: string
   ) {
      // A turn that never showed whether it took its message has not. VI: Lượt chưa từng cho thấy đã nhận tin là chưa nhận.
      this.took(chat, false);
      if (chat.state.switchTo) this.switchAgent(chat);
      if (chat.session.forgets && !(chat.engine && chat.session.id)) {
         chat.session.id = undefined;
         chat.session.started = false;
         chat.carry = chat.records.some((record) => record.kind === 'user');
      }
      const id = randomUUID();
      this.add(
         chat,
         card ?? { kind: 'user', id, text, at: Date.now(), ...(attachments.length ? { attachments } : {}), ...(task && { task }) }
      );
      chat.state.status = chat.engine ? 'working' : 'starting';
      chat.state.turnStartedAt = Date.now();
      chat.taking = done;
      this.publish(chat);
      // The first message to a new agent brings the conversation so far, since that agent has seen none of it.
      // VI: Tin nhắn đầu tiên tới agent mới mang theo cuộc trò chuyện trước đó, vì agent đó chưa thấy gì.
      let prompt = chat.carry ? carryOver(chat.records.slice(0, -1), text) : text;
      // A new chat's first message brings the brief of the task it names, when Flowie can read it in time.
      // VI: Tin đầu của chat mới mang theo tóm tắt task nó nhắc tới, khi Flowie đọc được kịp lúc.
      // A message that gives a task brings its brief at any time, and says so when it could not be read.
      // VI: Tin giao một task mang theo tóm tắt của nó ở bất cứ lúc nào, và nói ra khi không đọc được.
      if (this.briefOf && (task || (!chat.carry && !chat.session.started && chat.records.filter(({ kind }) => kind === 'user').length === 1))) {
         chat.preparing = id;
         const brief = await Promise.race([
            this.briefOf(chat.state, text, task).catch(() => undefined),
            new Promise<undefined>((resolve) => setTimeout(resolve, task ? BRIEF_WAIT : NAMED_WAIT)),
         ]);
         if (chat.preparing !== id) return;
         chat.preparing = undefined;
         if (brief) prompt = `${prompt}\n\n${brief.text}`;
         const note = brief?.note ?? (task && `Flowie could not read ${task}, so its brief was not added.`);
         if (note) {
            this.add(chat, { kind: 'notice', id: randomUUID(), text: note, tone: 'info' });
            this.publish(chat);
         }
      }
      if (!card) prompt = this.hinted(chat, text, prompt);
      if (!chat.engine || !chat.session.id) prompt = this.remembered(chat, prompt);
      // A command of the agent's own has to stand first. VI: Lệnh riêng của agent phải đứng đầu.
      if (chat.owes) prompt = text.trimStart().startsWith('/') ? `${prompt}\n\n${chat.owes}` : `${chat.owes}\n\n${prompt}`;
      chat.telling = !!chat.owes;
      try {
         chat.engine ??=
            isCustom(chat.state.agent)
               ? new AntigravityEngine(chat.room, customDialect(this.added(chat.state.agent)))
               : chat.state.agent === 'codex'
               ? new CodexEngine(chat.room)
               : chat.state.agent === 'antigravity'
                 ? new AntigravityEngine(chat.room)
                 : chat.state.agent === 'opencode'
                   ? new OpenCodeEngine(chat.room)
                   : new ClaudeEngine(chat.room);
         // On disk before the agent can have it, so a daemon that dies now knows to look for it (`fate`).
         // VI: Ghi xuống đĩa trước khi agent có thể nhận, để daemon chết lúc này vẫn biết mà tìm (`fate`).
         if (mails.length) {
            chat.sent = [...chat.sent.filter((one) => !mails.includes(one)), ...mails].slice(-MOST_SENT);
            this.flush(chat);
         }
         await chat.engine.send(prompt, id, attachments);
         const told = markOf(chat.memory ?? '');
         // A chat closed meanwhile may have had its journal deleted, and is not written again. VI: Chat bị đóng trong lúc đó có thể đã bị xoá journal, nên không được ghi lại.
         if (this.all.get(chat.state.chatId) === chat && (chat.carry || chat.session.told !== told)) {
            chat.carry = false;
            chat.session.told = told;
            chat.state.notes = countsOf(chat.memory ?? '');
            this.publish(chat);
            this.save(chat);
         }
      } catch (cause) {
         // A chat closed while its agent was starting has nothing to report the failure to.
         // VI: Chat bị đóng khi agent đang khởi động thì không còn nơi để báo lỗi.
         if (this.all.get(chat.state.chatId) === chat) this.fail(chat, cause);
         else this.took(chat, false);
      }
   }

   // The next message opens a session of its own and brings the conversation so far. VI: Tin tiếp theo mở một phiên riêng và mang theo cuộc trò chuyện tới lúc này.
   private freshSession(chat: Chat) {
      chat.session.id = undefined;
      chat.session.started = false;
      chat.session.copies = undefined;
      chat.session.forgets = undefined;
      chat.session.counted = undefined;
      chat.carry = chat.records.some((record) => record.kind === 'user');
   }

   // ---- Another worktree (chat-move.ts). VI: Worktree khác (chat-move.ts).

   free = (chatId: string) => takes(this.chat(chatId));

   // Sets or drops the move that waits for the turn to end, and what stopped the last one. A chat whose files are not back yet stays held
   // whoever calls this. VI: Đặt hoặc bỏ lần chuyển chờ hết lượt, và điều đã cản lần trước. Chat chưa được trả lại đủ file thì vẫn bị giữ, ai gọi
   // VI: hàm này cũng vậy.
   planMove(chatId: string, next?: ChatState['next'], stuck?: ChatState['stuck']) {
      const chat = this.chat(chatId);
      chat.state.next = next;
      chat.state.stuck = stuck ?? this.heldBy?.(chatId);
      this.flush(chat);
      this.publish(chat);
   }

   // What waited for a move that is called off goes to the agent where it is, as it would have after the turn.
   // VI: Tin đã chờ một lần chuyển nay bị huỷ thì tới agent ở chỗ hiện tại, như sau khi hết lượt.
   goAhead(chatId: string) {
      const chat = this.chat(chatId);
      if (takes(chat) && !stoppedLast(chat)) this.goOn(chat);
   }

   // The chat takes no message until `planMove` clears this; the words stand in the chat once. VI: Chat chưa nhận tin cho tới khi `planMove` bỏ điều này; lời báo hiện một lần trong chat.
   hold(chatId: string, stuck: NonNullable<ChatState['stuck']>) {
      const chat = this.chat(chatId);
      chat.state.stuck = stuck;
      if (stuck.said && !chat.records.some((record) => record.kind === 'notice' && record.text === stuck.said)) this.tell(chatId, stuck.said, 'error');
      this.publish(chat);
   }

   // Holds the chat's messages back while `work` moves it. `on`: its queue goes on afterwards, as it does after a turn; so do messages
   // that came meanwhile, when none waited before. A move that did not happen leaves the queue waiting: it was meant for the other place.
   // VI: Giữ tin của chat lại trong lúc `work` chuyển nó. `on`: xong thì hàng chờ làm tiếp như sau một lượt; tin tới trong lúc đó cũng vậy, nếu
   // VI: trước đó không có tin nào chờ. Lần chuyển không thành thì hàng chờ vẫn chờ: các tin đó dành cho nơi kia.
   async whileMoving(chatId: string, work: () => Promise<boolean>, on: boolean) {
      const chat = this.chat(chatId);
      const waited = chat.state.queued.length > 0;
      chat.state.moving = true;
      this.publish(chat);
      let went = false;
      try {
         went = await work();
      } finally {
         chat.state.moving = undefined;
         if (this.all.get(chatId) === chat) {
            this.publish(chat);
            if (went && (on || !waited) && resting(chat)) this.goOn(chat);
         }
      }
   }

   // The chat works in `worktreeId` from its next message on: its agent ends here and opens the same session there. On disk before this
   // returns; when that fails the chat stays where it was.
   // VI: Từ tin tiếp theo chat làm ở `worktreeId`: agent của nó kết thúc ở đây và mở lại đúng phiên đó ở nơi kia. Đã nằm trên đĩa khi hàm này
   // VI: trả về; ghi không được thì chat ở nguyên chỗ cũ.
   place(chatId: string, worktreeId: string, moved: { left: string[]; owes?: string; note: ChatRecord }) {
      const chat = this.chat(chatId);
      const { state } = chat;
      const before = { worktreeId: state.worktreeId, folder: state.folder, next: state.next, stuck: state.stuck };
      const told = { left: chat.left, owes: chat.owes };
      chat.engine?.close();
      chat.engine = undefined;
      this.cancelAll(chat, 'superseded');
      state.background = undefined;
      state.cacheUntil = undefined;
      Object.assign(state, { worktreeId, folder: undefined, next: undefined, stuck: undefined });
      Object.assign(chat, { left: moved.left, owes: moved.owes });
      try {
         this.flush(chat, true);
      } catch (cause) {
         Object.assign(state, before);
         Object.assign(chat, told);
         throw cause;
      }
      this.add(chat, moved.note);
      this.publish(chat);
   }

   // Where the agent worked and what it is still to be told. VI: Agent đã làm ở đâu và còn phải được báo điều gì.
   toldOf(chatId: string) {
      const { left, owes, records } = this.chat(chatId);
      return { left, owes, spoke: records.some(({ kind }) => kind === 'user' || kind === 'orchestration') };
   }

   // A line of Flowie's own in the chat. VI: Một dòng của chính Flowie trong chat.
   tell(chatId: string, text: string, tone: 'info' | 'error' = 'info') {
      const chat = this.chat(chatId);
      this.add(chat, { kind: 'notice', id: randomUUID(), text, tone });
      this.publish(chat);
   }

   // The agent picked in the model menu takes over: the old one ends, a divider marks the place, and
   // the new agent starts a session of its own.
   // VI: Agent được chọn trong menu model nhận việc: agent cũ dừng, một vạch đánh dấu chỗ chuyển, và agent mới
   // VI: mở phiên riêng của nó.
   private switchAgent(chat: Chat) {
      const { state } = chat;
      const from = state.agent;
      const to = state.switchTo as ChatAgent;
      state.switchTo = undefined;
      chat.engine?.close();
      chat.engine = undefined;
      this.cancelAll(chat, 'superseded');
      state.agent = to;
      state.background = undefined;
      state.models = known.get(to) ?? JUST_DEFAULT;
      state.runs = undefined;
      state.named = undefined;
      state.commands = commandsOf(to);
      this.freshSession(chat);
      this.add(chat, { kind: 'switch', id: randomUUID(), from, to, at: Date.now() });
   }

   // A turn has ended: unfinished words are closed, the time is recorded, and the queue goes on unless
   // the person pressed Stop.
   // VI: Một lượt đã xong: chữ còn dở được đóng lại, thời gian được ghi, và hàng đợi tiếp tục trừ khi người
   // VI: dùng đã bấm Stop.
   private ended(chat: Chat, end: TurnEnd) {
      clearTimeout(chat.stopTimer);
      chat.preparing = undefined;
      this.finish(chat, !end.isError);
      // A turn that ends cleanly took its message even if the agent said nothing; one that ends in an error before
      // the agent showed anything (a usage limit, Stop) did not. VI: Lượt kết thúc không lỗi là đã nhận tin dù agent không
      // VI: nói gì; lượt kết thúc lỗi trước khi agent hiện gì (chạm giới hạn usage, Stop) là chưa nhận.
      this.took(chat, !end.isError);
      this.lostSession(chat, end.error ?? '');
      this.add(chat, { kind: 'turn', id: randomUUID(), ...end, ...(chat.holdQueue ? { stopped: true as const } : {}), at: Date.now() });
      if (end.use) {
         const { turns, tokens, priced, costUsd } = chat.state.spent ?? NOTHING;
         chat.state.spent = {
            turns: turns + 1,
            tokens: tokens + tokensOf(end.use),
            priced: priced + (end.costUsd === undefined ? 0 : 1),
            costUsd: costUsd + (end.costUsd ?? 0),
         };
      }
      chat.state.status = 'idle';
      chat.state.turnStartedAt = undefined;
      this.publish(chat);
      // Written now: a daemon that ends before the timer would leave this turn as one that never ended.
      // VI: Ghi ngay: daemon chết trước khi hết giờ chờ sẽ để lại lượt này như chưa hề kết thúc.
      try {
         this.flush(chat);
      } catch {
         this.save(chat);
      }
      const on = !chat.holdQueue;
      if (!on) this.stopped(chat);
      if (chat.state.next && this.atRest) this.atRest(chat.state.chatId, on);
      else if (on) this.goOn(chat);
   }

   private goOn(chat: Chat) {
      const next = chat.state.queued.shift();
      if (next) {
         this.publish(chat);
         const card = this.cards.get(next.id);
         const waiting = this.outcomes.get(next.id);
         this.cards.delete(next.id);
         this.outcomes.delete(next.id);
         void this.deliver(chat, next.text, card, next.attachments, waiting?.done, waiting?.mails, next.task);
      }
   }

   // A request of Flowie's own, asked in the chat like the agent's while its turn runs; undefined when nobody answered.
   // VI: Yêu cầu của chính Flowie, hỏi trong chat như yêu cầu của agent khi lượt đang chạy; undefined khi không ai trả lời.
   askPerson(chatId: string, request: { toolName: string; input: Record<string, unknown>; title: string }) {
      const chat = this.chat(chatId);
      return new Promise<ChatAnswer | undefined>((resolve) => {
         if (chat.state.status === 'idle' || chat.state.status === 'failed') return resolve(undefined);
         const id = `flowie-${randomUUID()}`;
         this.own.set(id, resolve);
         this.add(chat, { kind: 'approval', id, ...request, state: 'pending' });
         chat.room.status('waiting');
      });
   }

   // The person's answer to a permission request. VI: Câu trả lời của người dùng cho một lần xin quyền.
   answer(chatId: string, approvalId: string, answer: ChatAnswer) {
      const chat = this.chat(chatId);
      const own = this.own.get(approvalId);
      if (own && chat.records.some((one) => one.id === approvalId)) {
         this.own.delete(approvalId);
         this.settle(chat, approvalId, answer.decision === 'deny' ? 'denied' : 'allowed', answer.message?.trim().slice(0, 4000) || undefined);
         const open = chat.records.some((one) => one.kind === 'approval' && one.state === 'pending');
         if (chat.state.status === 'waiting' && !open) chat.room.status('working');
         return own(answer);
      }
      if (!chat.engine) {
         throw new Problem('Yêu cầu này đã hết hiệu lực.', 'This request is no longer open.');
      }
      chat.engine.answer(approvalId, answer);
   }

   private settle(
      chat: Chat,
      id: string,
      state: 'allowed' | 'denied' | 'cancelled',
      answer?: string,
      reason?: CancelReason
   ) {
      // The latest one: an agent that restarted counts its requests from the start again.
      // VI: Cái mới nhất: agent mở lại sẽ đánh số yêu cầu lại từ đầu.
      const record = chat.records.findLast((one) => one.id === id && one.kind === 'approval');
      if (record?.kind !== 'approval') return;
      record.state = state;
      record.answer = answer;
      record.reason = reason;
      this.changed(chat, record);
      this.own.get(id)?.(undefined);
      this.own.delete(id);
   }

   // Ends every request still open in a chat that can no longer take an answer. VI: Kết thúc mọi yêu cầu còn mở trong một chat không còn nhận câu trả lời được.
   private cancelAll(chat: Chat, reason: CancelReason) {
      for (const record of chat.records) {
         if (record.kind === 'approval' && record.state === 'pending') this.settle(chat, record.id, 'cancelled', undefined, reason);
      }
   }

   // Stop ends the turn at once; what the person queued stays for them to send or drop, and orchestration's
   // messages go back to their sender, which hands them over with the chat's next turn.
   // VI: Stop dừng lượt ngay; tin người dùng xếp hàng vẫn giữ để họ gửi hoặc bỏ, còn tin của điều phối trở về người gửi,
   // VI: nơi sẽ chuyển lại chúng cùng lượt kế tiếp của chat.
   async stop(chatId: string) {
      const chat = this.chat(chatId);
      // No turn to stop, as when it has just ended: only background work can still run, and the next turn is not touched.
      // VI: Không có lượt để dừng, như khi nó vừa kết thúc: chỉ việc nền còn có thể chạy, và lượt kế tiếp không bị đụng tới.
      if (resting(chat)) return chat.engine?.stop().catch(() => {});
      chat.holdQueue = true;
      this.release(chat);
      this.publish(chat);
      if (chat.preparing) {
         // An agent that has not started learns with the next message what this one said. VI: Agent chưa khởi động sẽ biết tin này nói gì qua tin kế tiếp.
         chat.carry ||= !chat.session.started;
         this.ended(chat, { ms: Date.now() - (chat.state.turnStartedAt ?? Date.now()), isError: true });
         return chat.engine?.stop().catch(() => {});
      }
      await chat.engine?.stop().catch(() => {});
      // The agent answers an interrupt by ending the turn; if it does not, the turn ends here.
      // VI: Agent trả lời lệnh dừng bằng cách kết thúc lượt; nếu không, lượt kết thúc tại đây.
      clearTimeout(chat.stopTimer);
      // An agent that ignored the interrupt is let go, so nothing late from that turn reaches the chat, and the
      // message the turn opened with counts as not taken. VI: Agent bỏ qua lệnh dừng thì bị cho dừng hẳn, để không gì
      // VI: trễ của lượt đó tới chat, và tin nhắn mở lượt đó tính là chưa nhận.
      chat.stopTimer = setTimeout(() => {
         if (chat.state.status === 'idle') return;
         chat.engine?.close();
         chat.engine = undefined;
         this.cancelAll(chat, 'aborted');
         this.ended(chat, { ms: Date.now() - (chat.state.turnStartedAt ?? Date.now()), isError: true });
      }, 3000);
   }

   // A stopped turn has settled, by the interrupt or the fallback: the queue goes on with the next turn again,
   // and orchestration's messages that came while it was stopping go back to their sender like those Stop gave
   // back, to be handed over when the next turn starts.
   // VI: Lượt bị dừng đã kết thúc, do lệnh dừng hay do fallback: hàng đợi lại chạy từ lượt sau, và tin của điều phối tới
   // VI: trong lúc đang dừng được trả về người gửi như những tin Stop đã trả, để chuyển lại khi lượt sau bắt đầu.
   private stopped(chat: Chat) {
      chat.holdQueue = false;
      this.release(chat);
      this.publish(chat);
   }

   // Changes the model, effort or permission mode, which the running agent takes at once; or picks
   // another agent, which takes over with the next message.
   // VI: Đổi model, effort hay chế độ quyền, agent đang chạy nhận ngay; hoặc chọn agent khác, agent đó nhận
   // VI: việc từ tin nhắn tiếp theo.
   async configure(chatId: string, change: ChatChange) {
      const chat = this.chat(chatId);
      const { state } = chat;
      // Another model or agent reads the conversation anew. VI: Model hay agent khác đọc lại cuộc trò chuyện từ đầu.
      if (change.agent !== undefined || (change.model && change.model !== state.model)) state.cacheUntil = undefined;
      if (change.agent !== undefined && isChatAgent(change.agent)) {
         const target = change.agent;
         if (target === state.agent) {
            state.switchTo = undefined;
         } else if (!chat.records.length) {
            // Nothing has been said, so the chat simply becomes the other agent's.
            // VI: Chưa nói gì nên chat chỉ đơn giản thành của agent kia.
            chat.engine?.close();
            chat.engine = undefined;
            state.agent = target;
            state.switchTo = undefined;
            state.models = known.get(target) ?? JUST_DEFAULT;
            state.commands = commandsOf(target);
            state.runs = undefined;
            state.named = undefined;
            chat.session.id = undefined;
            chat.session.started = false;
            chat.session.copies = undefined;
            chat.session.forgets = undefined;
            chat.session.counted = undefined;
         } else {
            state.switchTo = target;
         }
         state.permissionMode = modeFor(target, state.permissionMode);
         state.model = change.model?.slice(0, 200) || 'default';
         const efforts = known.get(target)?.find(({ value }) => value === state.model)?.efforts;
         if (efforts && !efforts.includes(state.effort)) state.effort = defaultEffort(target);
         if (target === state.agent && !state.switchTo)
            await chat.engine?.configure({ model: state.model });
      } else {
         const live: ChatChange = {};
         if (typeof change.model === 'string' && change.model) {
            state.model = live.model = change.model.slice(0, 200);
         }
         if (change.permissionMode && MODES.includes(change.permissionMode)) {
            state.permissionMode = live.permissionMode = change.permissionMode;
         }
         if (typeof change.effort === 'string' && /^[a-z]{1,20}$/.test(change.effort)) {
            state.effort = live.effort = change.effort;
         }
         // A model picked while a switch waits belongs to the next agent. VI: Model chọn khi đang chờ chuyển thuộc về agent kế.
         if (!state.switchTo) await chat.engine?.configure(live);
      }
      this.save(chat);
      this.publish(chat);
   }

   // Takes a chat that runs with more than `mode` down to it, as the chat that gave it work was (orchestration.ts). One that is not open
   // has it changed in its journal, as mail opens it again with the mode kept there. An agent that refuses Auto, which not every model
   // has, asks instead.
   // VI: Hạ chat đang có quyền rộng hơn `mode` xuống mức đó, vì chat giao việc cho nó vừa bị hạ (orchestration.ts). Chat không đang mở thì
   // VI: được sửa trong journal, vì thư mở lại nó với chế độ được giữ ở đó. Agent từ chối Auto, thứ không phải model nào cũng có, thì
   // VI: hỏi trước.
   async lower(chatId: string, mode: ChatPermissionMode): Promise<void> {
      const state = this.all.get(chatId)?.state;
      if (state) {
         const to = modeFor(state.switchTo ?? state.agent, mode);
         if (!wider(state.permissionMode, to)) return;
         return this.configure(chatId, { permissionMode: to }).catch((cause) => {
            if (to !== 'auto') throw cause;
            return this.configure(chatId, { permissionMode: 'default' });
         });
      }
      const file = this.file(chatId);
      const saved = JSON.parse(await readFile(file, 'utf8')) as Saved;
      // Opened while it was read. VI: Được mở trong lúc đang đọc.
      if (this.all.has(chatId)) return this.lower(chatId, mode);
      const permissionMode = modeFor(saved.agent ?? 'claude', mode);
      if (saved.permissionMode && wider(saved.permissionMode, permissionMode)) writeWhole(file, JSON.stringify({ ...saved, permissionMode }));
   }

   // The command a terminal runs to continue this chat's session on its own, for "Continue in
   // terminal": a fork, so the chat and the terminal never write the same session. agy and OpenCode 2 cannot
   // fork, so their chat lets go of the conversation and the terminal continues it.
   // VI: Lệnh terminal chạy để tiếp tục phiên của chat này, dùng cho "Continue in terminal": một bản fork,
   // VI: để chat và terminal không bao giờ cùng ghi một phiên. agy và OpenCode 2 không fork được, nên chat của
   // VI: chúng buông cuộc trò chuyện và terminal tiếp tục nó.
   forkCommand(chatId: string): { agent: ChatAgent; command: string } {
      const chat = this.chat(chatId);
      const { id, started } = chat.session;
      // The terminal would open in the desk's folder, where the agent does not find this session.
      // VI: Terminal sẽ mở ở thư mục của bàn, nơi agent không tìm thấy phiên này.
      if (chat.state.folder) throw new Problem('Chat này chạy trong một thư mục riêng nên chỉ tiếp tục được ở đây.', 'This chat works in a folder of its own, so it goes on only here.');
      // OpenCode names its sessions `ses_…`. VI: OpenCode đặt tên phiên dạng `ses_…`.
      if (!id || !started || !(ID.test(id) || /^ses_[A-Za-z0-9]+$/.test(id))) {
         throw new Problem(
            'Phiên này chưa có gì để tiếp tục. Gửi một tin nhắn trước.',
            'This session has nothing to continue yet. Send a message first.'
         );
      }
      const agent = chat.state.agent as ChatAgent;
      if (agent === 'antigravity' || agent === 'opencode') {
         const name = agent === 'antigravity' ? 'Antigravity' : 'OpenCode';
         if (chat.state.status !== 'idle' && chat.state.status !== 'failed') {
            throw new Problem(
               `Đợi ${name} làm xong lượt này rồi mới tiếp tục trong terminal.`,
               `Wait for ${name} to finish this turn before continuing in a terminal.`
            );
         }
         chat.engine?.close();
         chat.engine = undefined;
         return { agent, command: agent === 'antigravity' ? `agy --conversation ${id}` : `opencode --session ${id}` };
      }
      return {
         agent,
         command: agent === 'codex' ? `codex fork ${id}` : `claude --resume ${id} --fork-session`,
      };
   }

   // A closed tab ends its agent; the journal stays so history can show it later. A chat closed mid-turn
   // (its worktree removed, its worker stopped) can no longer take an answer or go on, so its requests
   // are cancelled and it rests; otherwise every screen that still follows it (a worker row, Activity, the
   // phone) would show it waiting for an approval nobody can give.
   // VI: Đóng tab thì dừng agent của nó; journal vẫn giữ để lịch sử hiện lại sau này. Chat bị đóng giữa lượt (worktree bị
   // VI: xoá, worker bị dừng) không nhận câu trả lời hay làm tiếp được nữa, nên các yêu cầu của nó bị huỷ và nó nghỉ;
   // VI: nếu không, mọi màn hình còn theo dõi nó (dòng worker, Activity, điện thoại) sẽ hiện nó chờ một lần duyệt không
   // VI: ai trả lời được.
   close(chatId: string) {
      const chat = this.all.get(chatId);
      if (!chat) return;
      chat.preparing = undefined;
      chat.engine?.close();
      chat.engine = undefined;
      this.cancelAll(chat, 'dismissed');
      if (chat.state.status !== 'idle' && chat.state.status !== 'failed') {
         chat.state.status = 'idle';
         chat.state.turnStartedAt = undefined;
         this.publish(chat);
      }
      this.took(chat, false);
      this.release(chat);
      this.flush(chat);
      for (const { id } of chat.state.queued) this.cards.delete(id);
      this.all.delete(chatId);
      this.send('ai:chat:closed', chatId);
   }

   // A worktree about to be removed has its chats closed first: an agent working in the folder
   // would keep it from being deleted.
   // VI: Worktree sắp bị xoá thì đóng chat của nó trước: agent đang làm trong thư mục sẽ khiến không xoá được.
   closeWorktree(worktreeId: string) {
      for (const chat of [...this.all.values()]) {
         if (chat.state.worktreeId === worktreeId) this.close(chat.state.chatId);
      }
   }

   // What every chat of this chat's worktree used, open or saved (DTD-1829). VI: Mọi chat của worktree chứa chat này đã dùng bao nhiêu, đang mở hay đã lưu (DTD-1829).
   async spentIn(chatId: string): Promise<Spent & { chats: number }> {
      const { worktreeId } = this.chat(chatId).state;
      const all = [...this.all.values()].filter(({ state }) => state.worktreeId === worktreeId).map(({ state }) => state.spent);
      for (const name of await readdir(this.folder)) {
         if (!name.endsWith('.json') || this.all.has(name.slice(0, -5))) continue;
         try {
            const saved = JSON.parse(await readFile(join(this.folder, name), 'utf8')) as Saved;
            if (saved.worktreeId === worktreeId) all.push(saved.spent);
         } catch {
            // Unreadable or just removed: not counted. VI: Không đọc được hoặc vừa bị xoá: không tính.
         }
      }
      const sum = { ...NOTHING, chats: 0 };
      for (const spent of all) {
         if (!spent) continue;
         sum.chats += 1;
         sum.turns += spent.turns;
         sum.tokens += spent.tokens;
         sum.priced += spent.priced;
         sum.costUsd += spent.costUsd;
      }
      return sum;
   }

   // Deletes the saved chats of a worktree that is gone, and names them (Settings › Agents, DTD-1796).
   // VI: Xóa các chat đã lưu của một worktree không còn, và trả về tên chúng (Settings › Agent, DTD-1796).
   forgetWorktree(worktreeId: string) {
      this.closeWorktree(worktreeId);
      return readdirSync(this.folder).flatMap((name) => {
         const chatId = name.replace(/\.json$/, '');
         if (!ID.test(chatId)) return [];
         try {
            if ((JSON.parse(readFileSync(join(this.folder, name), 'utf8')) as Saved).worktreeId !== worktreeId) return [];
            rmSync(join(this.folder, name), { force: true });
            return [chatId];
         } catch {
            // Unreadable, so not known to be this worktree's: kept. VI: Không đọc được nên không biết có phải của worktree này: giữ lại.
            return [];
         }
      });
   }

   // The saved chat of each agent session, by the session's id, so one closed in Flowie comes back as the chat it was. Only the start of
   // each journal is read: `flush` writes these fields before the records, and a journal can be megabytes.
   // VI: Chat đã lưu của từng phiên agent, theo id phiên, để phiên đã đóng trong Flowie trở lại đúng là chat cũ. Chỉ đọc phần đầu mỗi
   // VI: journal: `flush` ghi các trường này trước các bản ghi, và một journal có thể nặng hàng megabyte.
   async bySession() {
      const found = new Map<string, { chatId: string; worktreeId: string; agent: ChatAgent; at: number }>();
      const buffer = Buffer.alloc(4096);
      for (const name of await readdir(this.folder)) {
         const chatId = name.replace(/\.json$/, '');
         if (!ID.test(chatId)) continue;
         const file = await openToRead(join(this.folder, name)).catch(() => undefined);
         if (!file) continue;
         const { bytesRead } = await file.read(buffer, 0, buffer.length, 0).catch(() => ({ bytesRead: 0 }));
         const at = await file.stat().then(({ mtimeMs }) => mtimeMs, () => 0);
         await file.close();
         const head = buffer.toString('utf8', 0, bytesRead);
         const field = (key: string) => {
            const value = new RegExp(`"${key}":("(?:[^"\\\\]|\\\\.)*")`).exec(head)?.[1];
            return value && (JSON.parse(value) as string);
         };
         const [sessionId, worktreeId, agent] = [field('sessionId'), field('worktreeId'), field('agent')];
         if (sessionId && worktreeId && isChatAgent(agent)) found.set(sessionId, { chatId, worktreeId: currentPlace(worktreeId), agent, at });
      }
      return found;
   }

   // Chats in the middle of a turn, which quitting would cut off. VI: Chat đang giữa lượt, thoát sẽ cắt ngang.
   // The chats open in memory. VI: Các chat đang mở trong bộ nhớ.
   openIds() {
      return [...this.all.keys()];
   }

   working() {
      return [...this.all.values()].filter(
         ({ state }) => state.status !== 'idle' && state.status !== 'failed'
      ).length;
   }

   closeAll() {
      for (const chat of this.all.values()) {
         chat.engine?.close();
         chat.engine = undefined;
         this.took(chat, false);
         this.release(chat);
         try {
            this.flush(chat);
         } catch (cause) {
            // The other chats' agents still have to stop. VI: Agent của các chat khác vẫn phải được dừng.
            console.error('[chat] not saved:', cause);
         }
      }
   }

   // Closes what the agent left unfinished, so the next reply is not written over it.
   // VI: Đóng những gì agent để dở, để câu trả lời kế tiếp không ghi đè lên nó.
   private finish(chat: Chat, clean = false) {
      for (const record of chat.records) {
         if (record.kind === 'approval' && this.own.has(record.id)) this.settle(chat, record.id, 'cancelled', undefined, 'turnEnded');
         if (
            (record.kind === 'text' || record.kind === 'thinking' || record.kind === 'tool') &&
            !record.done
         ) {
            record.done = true;
            // A step cut off did not do what it says; its late result, if any, puts that right. VI: Bước bị ngắt chưa làm điều nó ghi; kết quả tới trễ, nếu có, sẽ sửa lại.
            if (record.kind === 'tool' && !clean) record.isError = true;
            this.changed(chat, record);
         }
      }
   }

   // An agent that moved to another worktree may not find its session there, as once the old worktree is deleted. Never an empty chat
   // without a word: the next message opens a new session that is told what was said here.
   // VI: Agent chuyển sang worktree khác có thể không tìm thấy phiên của nó ở đó, như khi worktree cũ đã bị xoá. Không bao giờ âm thầm thành
   // VI: chat trống: tin tiếp theo mở phiên mới, và phiên đó được kể lại những gì đã nói ở đây.
   private lostSession(chat: Chat, said: string) {
      if (!chat.left.length || !chat.session.started || !NO_SESSION.test(said)) return;
      this.freshSession(chat);
      this.add(chat, { kind: 'notice', id: randomUUID(), tone: 'info', text: 'Agent không mở lại được phiên cũ ở worktree này. Hãy gửi lại tin vừa rồi: agent sẽ mở phiên mới, kèm phần tóm lược cuộc trò chuyện.\nThe agent could not open its earlier session in this worktree. Send your message again: it starts a new session that is told what was said here.' });
   }

   private fail(chat: Chat, cause: unknown) {
      chat.preparing = undefined;
      this.finish(chat);
      const message =
         cause instanceof Problem
            ? `${cause.vi}\n${cause.en}`
            : (cause as Error)?.message || String(cause);
      this.add(chat, {
         kind: 'notice',
         id: randomUUID(),
         text: message.slice(0, 4000),
         tone: 'error',
         ...(chat.state.turnStartedAt ? { ms: Date.now() - chat.state.turnStartedAt } : {}),
      });
      this.lostSession(chat, String((cause as Error)?.message ?? cause));
      chat.state.status = 'failed';
      chat.state.background = undefined;
      chat.state.turnStartedAt = undefined;
      chat.engine?.close();
      chat.engine = undefined;
      this.cancelAll(chat, 'agentEnded');
      this.took(chat, false);
      this.release(chat);
      this.publish(chat);
      this.save(chat);
      if (chat.state.next) this.atRest?.(chat.state.chatId, false);
   }

   // A step's clock: when it starts and when it is done, whatever the engine.
   // VI: Đồng hồ của một bước: khi bắt đầu và khi xong, bất kể engine nào.
   private stamp(record: ChatRecord) {
      if (record.kind !== 'tool' && record.kind !== 'thinking') return;
      record.startedAt ??= Date.now();
      if (record.done) record.endedAt ??= Date.now();
   }

   private add(chat: Chat, record: ChatRecord) {
      this.stamp(record);
      chat.records.push(record);
      if (chat.records.length > MOST_RECORDS) {
         chat.records.splice(0, chat.records.length - MOST_RECORDS);
      }
      this.save(chat);
      let decided = false;
      // A request the chat's rules decide is answered at once, whatever the engine.
      // VI: Yêu cầu mà luật của chat quyết định thì được trả lời ngay, bất kể engine nào.
      // Flowie's own always wait for the person. VI: Yêu cầu của chính Flowie luôn chờ người dùng.
      if (record.kind === 'approval' && record.state === 'pending' && !this.own.has(record.id)) {
         const { allow, reader } = this.rulesOf(chat.state);
         const ruled = allow?.(record.toolName, record.input) ?? false;
         decided = ruled !== false;
         if (decided) {
            this.deciding.add(chat.state.chatId);
            setImmediate(() => {
               this.deciding.delete(chat.state.chatId);
               try {
                  this.answer(chat.state.chatId, record.id, ruled === 'merge' ? { decision: 'deny', message: NO_MERGE } : ruled === 'never' ? { decision: 'deny', message: refused(reader) } : { decision: 'allow' });
               } catch {
                  // The request ended meanwhile. VI: Yêu cầu đã kết thúc trong lúc đó.
               }
            });
         }
      }
      // A decided one is shown with its answer, so its card does not flash. VI: Yêu cầu đã có quyết định chỉ hiện cùng câu trả lời, để thẻ của nó không nháy lên.
      if (!decided) this.send('ai:chat:record', chat.state.chatId, record);
   }

   // Streaming text changes many times a second; the pane is told at most every 50 ms per record.
   // VI: Chữ đang chạy đổi nhiều lần mỗi giây; pane chỉ được báo tối đa 50 ms một lần cho mỗi bản ghi.
   private changed(chat: Chat, record: ChatRecord) {
      this.stamp(record);
      // Claude's permission request shares its tool call's id: by id alone one update would swallow the other.
      // VI: Yêu cầu cấp quyền của Claude dùng chung id với lệnh gọi tool: chỉ theo id thì cập nhật này nuốt cập nhật kia.
      const key = `${chat.state.chatId}:${record.kind}:${record.id}`;
      if (!this.sendTimers.has(key)) {
         this.sendTimers.set(
            key,
            setTimeout(() => {
               this.sendTimers.delete(key);
               this.send('ai:chat:record', chat.state.chatId, record);
            }, 50)
         );
      }
      this.save(chat);
   }

   // What the state derives from the session and from the other agents. VI: Phần trạng thái suy ra từ phiên và agent khác.
   private refresh(chat: Chat) {
      const { state, session } = chat;
      state.canFork = !isCustom(state.agent) && session.started && !!session.id;
      const others: ChatAgent[] = [...CHAT_AGENTS, ...(isCustom(state.switchTo) ? [state.switchTo] : [])];
      state.others = others.filter((agent) => agent !== state.agent).map((agent) => ({
         agent,
         models: known.get(agent) ?? JUST_DEFAULT,
      }));
      state.tasks = tasksIn(chat.records, state);
   }

   private publish(chat: Chat) {
      this.refresh(chat);
      if (chat.state.status !== 'idle') chat.state.suggestion = undefined;
      this.send('ai:chat:state', chat.state.chatId, chat.state);
      this.goesSoon(chat);
   }

   // A move that waited for background work goes once that has ended and the agent opened no turn of its own about it.
   // VI: Lần chuyển chờ việc nền sẽ đi khi việc đó đã xong và agent không tự mở lượt nào về nó.
   private goesSoon(chat: Chat) {
      const { next, moving, background } = chat.state;
      if (!next || moving || background?.length || !resting(chat)) {
         clearTimeout(chat.moveTimer);
         chat.moveTimer = undefined;
         return;
      }
      chat.moveTimer ??= setTimeout(() => {
         chat.moveTimer = undefined;
         if (this.all.get(chat.state.chatId) === chat) this.atRest?.(chat.state.chatId, !stoppedLast(chat));
      }, WAKE);
      chat.moveTimer.unref();
   }

   private save(chat: Chat) {
      const { chatId } = chat.state;
      if (this.saveTimers.has(chatId)) return;
      this.saveTimers.set(
         chatId,
         setTimeout(() => this.flush(chat), 500)
      );
   }

   // Written whole through a temporary file, so a crash never leaves half a journal.
   // VI: Ghi trọn qua file tạm nên app sập không để lại journal dở dang.
   private flush(chat: Chat, sure = false) {
      const { chatId, worktreeId, folder, agent, model, runs, permissionMode, effort } = chat.state;
      clearTimeout(this.saveTimers.get(chatId));
      this.saveTimers.delete(chatId);
      const saved: Saved = {
         chatId,
         worktreeId,
         folder,
         agent,
         model,
         runs,
         permissionMode,
         effort,
         sessionId: chat.session.id,
         started: chat.session.started,
         copies: chat.session.started ? undefined : chat.session.copies,
         forgets: chat.session.forgets,
         told: chat.session.told,
         counted: chat.session.counted,
         notes: chat.state.notes,
         spent: chat.state.spent,
         carry: chat.carry,
         queued: chat.state.queued
            .filter(({ id }) => !this.outcomes.has(id))
            .map((item) => ({ ...item, card: this.cards.get(item.id) })),
         sent: chat.sent,
         turnStartedAt: chat.state.turnStartedAt,
         left: chat.left.length ? chat.left : undefined,
         owes: chat.owes,
         persons: chat.persons,
         next: chat.state.next,
         stuck: chat.state.stuck?.held ? undefined : chat.state.stuck,
         records: chat.records,
      };
      const file = this.file(chatId);
      writeWhole(file, masked(JSON.stringify(saved)), { flush: sure });
   }
}
