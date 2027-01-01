// Claude Code behind a native chat: one long-lived `claude` per chat,
// driven by the Agent SDK's query() with a queue of prompts.
// VI: Claude Code phía sau một chat native: mỗi chat một tiến trình
// VI: `claude` sống lâu, điều khiển bằng query() của Agent SDK với hàng đợi prompt.
import { randomUUID } from 'node:crypto';
import { base64Of, filesNote, isImage } from './attachments';
import type { ChatAttachment } from './types';
import type {
   HookCallback,
   ModelInfo,
   PermissionResult,
   PermissionUpdate,
   PreToolUseHookInput,
   Query,
   SDKMessage,
   SDKUserMessage,
} from '@anthropic-ai/claude-agent-sdk' with { 'resolution-mode': 'import' };
import { findClaude } from './agent-path';
import { pathOfPerson, withFlowie } from './agents';
import type { ChatChange, ChatRules, Engine, Room } from './chat';
import { NO_MERGE } from './flowie-command';
import { BROWSER_HINT, ORCHESTRATION_HINT, THEME_HINT, TODO_HINT } from './orchestration-guide';
import { patchText } from './diff';
import { Problem } from './git';
import { nodeOn } from './node-path';
import { refused } from './read-only';
import { isShell } from './shell-tool';
import { inWorktree, tokensOf, type ChatAnswer, type ChatModel, type ChatRecord, type TokenUse } from './types';

const MOST_RESULT = 20_000;
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];

// The models offered before the agent has said which it has. VI: Model đưa ra trước khi agent báo danh sách.
export const CLAUDE_MODELS: ChatModel[] = [
   { value: 'default', label: 'Default', efforts: EFFORTS },
   { value: 'opus', label: 'Opus', efforts: EFFORTS },
   { value: 'sonnet', label: 'Sonnet', efforts: EFFORTS },
   { value: 'haiku', label: 'Haiku', efforts: EFFORTS },
];

type Sdk = typeof import('@anthropic-ai/claude-agent-sdk', {
   with: { 'resolution-mode': 'import' },
});

// The SDK is an ES module and changes its environment on load, so it is loaded only when a chat starts.
// VI: SDK là ES module và đổi môi trường khi nạp, nên chỉ nạp khi một chat bắt đầu.
let sdk: Promise<Sdk> | undefined;
const loadSdk = () => (sdk ??= import('@anthropic-ai/claude-agent-sdk'));

// The prompts of one chat, handed to query() as they are sent. VI: Các prompt của một chat, đưa cho query().
class Inbox implements AsyncIterable<SDKUserMessage> {
   private readonly items: SDKUserMessage[] = [];
   private waiting?: (result: IteratorResult<SDKUserMessage>) => void;
   private ended = false;

   push(message: SDKUserMessage) {
      const waiting = this.waiting;
      this.waiting = undefined;
      if (waiting) waiting({ value: message, done: false });
      else this.items.push(message);
   }

   end() {
      this.ended = true;
      this.waiting?.({ value: undefined, done: true });
      this.waiting = undefined;
   }

   [Symbol.asyncIterator](): AsyncIterator<SDKUserMessage> {
      return {
         next: () => {
            const item = this.items.shift();
            if (item) return Promise.resolve({ value: item, done: false });
            if (this.ended) return Promise.resolve({ value: undefined, done: true });
            return new Promise((resolve) => (this.waiting = resolve));
         },
      };
   }
}

const modelsOf = (models: ModelInfo[]): ChatModel[] =>
   models.map(({ value, displayName, description }) => ({ value, label: displayName, description, efforts: EFFORTS }));

// A script runs with Node by its full path: by its name alone, Windows would look for it in the project first. The SDK starts what stands
// here as it is, though its type only has the names.
// VI: Script chạy bằng Node qua đường dẫn đầy đủ: nếu chỉ có tên, Windows sẽ tìm trong dự án trước. SDK mở đúng thứ ghi ở đây, dù kiểu
// VI: của nó chỉ có các tên.
const runner = (program: string, PATH?: string) => (/\.[cm]?js$/i.test(program) ? { executable: nodeOn(PATH) as 'node' } : {});

// The models Claude Code offers, read from a session that is started, asked and closed without a prompt, so
// a list with versions ("Opus 5.5") is there before any chat has run, as in the dialogs that start one.
// VI: Các model Claude Code đưa ra, đọc từ một phiên được mở, hỏi rồi đóng mà không gửi prompt nào, để có danh
// VI: sách kèm phiên bản ("Opus 5.5") trước khi chat nào chạy, như trong các hộp thoại mở chat.
// Its commands come from the same session and are kept here, so `/` offers them in a chat that has not run; the chat's own
// session then tells its project's too. VI: Lệnh của nó lấy từ cùng phiên đó và giữ ở đây, để `/` gợi ý được trong chat chưa chạy;
// VI: sau đó phiên riêng của chat cho biết thêm lệnh của dự án.
export let claudeCommands: string[] = [];
export async function listClaudeModels(cwd: string): Promise<ChatModel[]> {
   const { query } = await loadSdk();
   const [program, PATH] = await Promise.all([findClaude(), pathOfPerson()]);
   const env: NodeJS.ProcessEnv = { ...process.env, PATH };
   delete env.CLAUDECODE;
   delete env.ELECTRON_RUN_AS_NODE;
   const inbox = new Inbox();
   const probe = query({
      prompt: inbox,
      options: { cwd, env, pathToClaudeCodeExecutable: program, ...runner(program, PATH) },
   });
   try {
      claudeCommands = (await probe.supportedCommands().catch(() => [])).map(({ name }) => name);
      return modelsOf(await probe.supportedModels());
   } finally {
      inbox.end();
      probe.close();
   }
}

type Pending = {
   toolName: string;
   input: Record<string, unknown>;
   suggestions?: PermissionUpdate[];
   resolve: (result: PermissionResult) => void;
};

// How far the rules reach that `answer` keeps for the session; undefined when they let through more than commands of this tool, such as another mode or
// folder, as no words of the button say that. Without any suggestion `answer` allows the whole tool. A `*` in a rule stands for anything.
// VI: Các quy tắc mà `answer` giữ cho cả phiên rộng tới đâu; undefined khi chúng cho phép nhiều hơn các lệnh của công cụ này, như chế độ hay thư mục khác, vì
// VI: không chữ nào trên nút nói điều đó. Không có gợi ý nào thì `answer` cho phép cả công cụ. Dấu `*` trong quy tắc nghĩa là gì cũng được.
export function lastsOf(tool: string, command: unknown, suggestions: PermissionUpdate[] = []): 'same' | 'like' | 'any' | undefined {
   if (!suggestions.length) return 'any';
   const rules = suggestions.flatMap((one) => (one.type === 'addRules' && one.behavior === 'allow' ? one.rules : [undefined]));
   if (!rules.length || rules.some((rule) => rule?.toolName !== tool)) return undefined;
   if (rules.some((rule) => !rule?.ruleContent)) return 'any';
   return rules.every((rule) => rule?.ruleContent === command) && !String(command).includes('*') ? 'same' : 'like';
}

const textOf = (content: unknown): string =>
   typeof content === 'string'
      ? content
      : Array.isArray(content)
        ? content
             .map((block) =>
                block && typeof block === 'object' && 'text' in block ? String(block.text) : ''
             )
             .filter(Boolean)
             .join('\n')
        : '';

// Claude Code asks this before every tool, ahead of any rule of its own. VI: Claude Code hỏi hàm này trước mọi công cụ, trước mọi luật của chính nó.
export const holdTo = ({ allow, reader }: ChatRules): HookCallback => async (asked) => {
   const { tool_name, tool_input } = asked as PreToolUseHookInput;
   const may = (() => {
      try {
         return allow?.(tool_name, (tool_input ?? {}) as Record<string, unknown>) === true;
      } catch {
         return false;
      }
   })();
   return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: may ? 'allow' : 'deny', ...(!may && { permissionDecisionReason: refused(reader) }) } };
};

// Both rules of a step that may only read and belongs to a job; a refusal of either one counts. VI: Cả hai luật của một bước vừa chỉ được đọc vừa thuộc một việc; luật nào từ chối cũng có hiệu lực.
export const beforeTools = (rules: ChatRules): HookCallback[] => [
   ...(rules.readOnly ? [holdTo(rules)] : []),
   ...(rules.barred
      ? [(async (asked) => {
           const { tool_name, tool_input } = asked as PreToolUseHookInput;
           return rules.barred!(tool_name, (tool_input ?? {}) as Record<string, unknown>) ? { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: NO_MERGE } } : {};
        }) satisfies HookCallback]
      : []),
];

export class ClaudeEngine implements Engine {
   private query?: Query;
   private inbox?: Inbox;
   private readonly pending = new Map<string, Pending>();
   private cacheMs?: number;
   // A session from before its count was kept: what it had used by then is not known. VI: Phiên có từ trước khi bộ đếm được giữ: không biết nó đã dùng bao nhiêu.
   private uncounted = false;
   // Streamed blocks of the current message, by their index. VI: Khối đang chạy của tin nhắn, theo chỉ số.
   private readonly streaming = new Map<number, string>();
   private stderr = '';
   private closed = false;
   // Whether Claude Code still holds messages it would go on with after Stop. VI: Claude Code có còn giữ tin mà nó sẽ làm tiếp sau Stop không.
   private leftOver = false;

   constructor(private readonly room: Room) {}

   async send(text: string, id: string, attachments: ChatAttachment[] = []) {
      if (!this.query) await this.start();
      this.give(text, id, attachments);
   }

   // Claude Code takes it between two steps of the turn, and one that comes after the last step starts the next turn.
   // VI: Claude Code nhận tin giữa hai bước của lượt; tin tới sau bước cuối thì mở lượt kế tiếp.
   async join(text: string, id: string, attachments: ChatAttachment[] = []) {
      if (!this.query) return false;
      this.give(text, id, attachments, 'next');
      return true;
   }

   private give(text: string, id: string, attachments: ChatAttachment[], priority?: 'next') {
      const images = attachments.filter(isImage);
      const words = text + filesNote(attachments.filter((one) => !isImage(one)));
      const content = images.length
         ? [
              ...images.map((image) => ({
                 type: 'image' as const,
                 source: { type: 'base64' as const, media_type: image.mime, data: base64Of(image) },
              })),
              { type: 'text' as const, text: words || ' ' },
           ]
         : words;
      this.inbox?.push({
         type: 'user',
         uuid: id,
         session_id: this.room.session.id,
         parent_tool_use_id: null,
         message: { role: 'user', content },
         ...(priority ? { priority } : {}),
      } as SDKUserMessage);
   }

   private async start() {
      const { room } = this;
      const { query } = await loadSdk();
      const [cwd, program, PATH] = await Promise.all([room.cwd(), findClaude(), pathOfPerson()]);
      // Closed while starting (a worker stopped, its worktree removed): nothing may start after that.
      // VI: Bị đóng khi đang khởi động (worker bị dừng, worktree bị xoá): sau đó không được khởi động gì nữa.
      if (this.closed) throw new Error('Closed.');
      const env = withFlowie(
         { ...process.env, PATH, CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS: '1', CLAUDE_CODE_ENABLE_TODO_TOOLS: '1' },
         room.env()
      );
      // A Flowie started from inside Claude Code must not make the agent think it is nested.
      // VI: Flowie mở từ bên trong Claude Code không được khiến agent tưởng mình chạy lồng.
      delete env.CLAUDECODE;
      delete env.ELECTRON_RUN_AS_NODE;
      const inbox = new Inbox();
      const { session, state } = room;
      const rules = room.rules();
      const append = (rules.readOnly ? [refused(rules.reader), 'Read CLAUDE.md and AGENTS.md in this folder first, when they are there.'] : [env.FLOWIE_ORCHESTRATION === '1' ? ORCHESTRATION_HINT : '', THEME_HINT, TODO_HINT, inWorktree(room.state.worktreeId) ? BROWSER_HINT : ''])
         .concat(room.memory())
         .filter(Boolean)
         .join('\n\n');
      session.id ??= randomUUID();
      this.uncounted = session.started && !session.counted;
      this.leftOver = false;
      this.inbox = inbox;
      this.stderr = '';
      this.streaming.clear();
      // Background work belongs to one Claude Code process; a new one starts with none.
      // VI: Việc nền thuộc về một tiến trình Claude Code; tiến trình mới bắt đầu không có việc nào.
      state.background = undefined;
      const running = query({
         prompt: inbox,
         options: {
            cwd,
            env,
            pathToClaudeCodeExecutable: program,
            ...runner(program, PATH),
            includePartialMessages: true,
            // Made from the turn's own prompt cache, and left out where the person turned them off in Claude Code.
            // VI: Tạo từ chính prompt cache của lượt, và không có khi người dùng đã tắt trong Claude Code.
            promptSuggestions: !rules.worker,
            // The orchestration hint joins Claude Code's own prompt when Flowie allows workers.
            // VI: Gợi ý điều phối được nối vào prompt của Claude Code khi Flowie cho phép worker.
            systemPrompt: { type: 'preset', preset: 'claude_code', ...(append ? { append } : {}) },
            // The project's own settings are part of what such a step reads, so they decide nothing here.
            // VI: Cài đặt của chính dự án là một phần của thứ mà bước này đọc, nên chúng không quyết định gì ở đây.
            settingSources: rules.readOnly ? ['user'] : ['user', 'project', 'local'],
            ...(rules.noMcp || rules.readOnly ? { strictMcpConfig: true } : {}),
            ...(rules.readOnly ? { tools: ['Read', 'Grep', 'Glob', 'Bash'] } : {}),
            ...(rules.readOnly || rules.barred ? { hooks: { PreToolUse: [{ hooks: beforeTools(rules) }] } } : {}),
            permissionMode: rules.readOnly ? 'default' : state.permissionMode,
            // Lets the person switch to Full access later; the mode itself stays theirs to choose.
            // VI: Cho phép người dùng chuyển sang Full access sau; chế độ vẫn do họ chọn.
            allowDangerouslySkipPermissions: true,
            ...(state.model !== 'default' ? { model: state.model } : {}),
            ...(EFFORTS.includes(state.effort)
               ? { effort: state.effort as 'low' | 'medium' | 'high' | 'xhigh' | 'max' }
               : {}),
            // The session id is given on the first start and resumed after. VI: Id phiên đưa vào lần đầu, sau đó resume.
            // A copy is made of the other session, under this chat's own id. VI: Bản sao được tạo từ phiên kia, dưới id riêng của chat này.
            ...(session.started ? { resume: session.id } : { sessionId: session.id, ...(session.copies ? { resume: session.copies, forkSession: true } : {}) }),
            canUseTool: (toolName, input, options) =>
               new Promise<PermissionResult>((resolve) => {
                  const id = options.toolUseID || randomUUID();
                  this.pending.set(id, {
                     toolName,
                     input,
                     suggestions: options.suggestions,
                     resolve,
                  });
                  room.add({
                     kind: 'approval',
                     id,
                     toolName,
                     input,
                     title: options.title,
                     description: options.description ?? options.decisionReason,
                     state: 'pending',
                     ...(isShell(toolName) && { lasts: lastsOf(toolName, input.command, options.suggestions) }),
                  });
                  room.status('waiting');
                  options.signal.addEventListener('abort', () => {
                     resolve({ behavior: 'deny', message: 'Cancelled.' });
                     // An agent that died aborts its requests too, just before `read` sees the end and names that reason.
                     // VI: Agent chết cũng làm các yêu cầu bị huỷ, ngay trước khi `read` thấy kết thúc và ghi đúng lý do đó.
                     setImmediate(() => {
                        if (!this.pending.delete(id)) return;
                        room.cancel(id, 'superseded');
                        // Claude Code withdrew the request and goes on without it, so the chat no longer waits.
                        // VI: Claude Code rút lại yêu cầu và làm tiếp không cần nó, nên chat không còn chờ nữa.
                        if (this.query && !this.pending.size && room.state.status === 'waiting') room.status('working');
                     });
                  });
               }),
            stderr: (data) => {
               this.stderr = (this.stderr + data).slice(-4000);
            },
         },
      });
      this.query = running;
      void this.read(running);
   }

   private async read(query: Query) {
      const { room } = this;
      try {
         for await (const message of query) this.take(message);
         if (this.query === query && (room.state.status !== 'idle' || room.state.background?.length)) {
            room.failed(new Error(this.stderr.trim() || 'Claude Code stopped.'));
         }
      } catch (cause) {
         if (this.query === query) {
            const detail = this.stderr.trim();
            room.failed(detail ? new Error(`${(cause as Error).message}\n${detail}`) : cause);
         }
      } finally {
         if (this.query === query) {
            this.query = undefined;
            this.inbox = undefined;
            for (const [id, pending] of this.pending) {
               room.cancel(id, 'agentEnded');
               pending.resolve({ behavior: 'deny', message: 'Cancelled.' });
            }
            this.pending.clear();
         }
      }
   }

   private take(message: SDKMessage) {
      const { room } = this;
      const parent =
         'parent_tool_use_id' in message ? (message.parent_tool_use_id ?? undefined) : undefined;
      switch (message.type) {
         case 'system':
            if (message.subtype === 'init') {
               room.session.started = true;
               room.state.commands = message.slash_commands ?? [];
               room.state.named = message.model || undefined;
               void this.query?.supportedModels().then(
                  (models) =>
                     room.models(modelsOf(models)),
                  () => {}
               );
               room.save();
               room.publish();
            } else if (message.subtype === 'background_tasks_changed') {
               // The whole set of live background work, sent on every change: it replaces what was known. Work
               // that is not activity (a live-update watcher) is left out, as the SDK asks.
               // VI: Toàn bộ việc nền còn sống, gửi mỗi khi đổi: thay hẳn tập đã biết. Việc không tính là hoạt động
               // VI: (một watcher cập nhật trực tiếp) bị bỏ, như SDK yêu cầu.
               room.state.background = message.tasks
                  .filter(({ ambient }) => !ambient)
                  .map(({ task_id, description }) => ({ id: task_id, description }));
               room.publish();
            } else if (message.subtype === 'session_state_changed' && message.state === 'running') {
               this.resumed();
            } else if (message.subtype === 'task_progress' || message.subtype === 'task_updated') {
               // Background work reporting progress is alive, though no record shows it.
               // VI: Việc nền báo tiến độ là còn sống, dù không có bản ghi nào hiện ra.
               room.alive();
            }
            return;
         case 'stream_event': {
            const event = message.event;
            if (event.type === 'message_start') {
               this.streaming.clear();
            } else if (event.type === 'content_block_start') {
               const block = event.content_block;
               const id = `s:${message.uuid}:${event.index}`;
               if (block.type === 'text') {
                  room.add({ kind: 'text', id, text: block.text, parent });
               } else if (block.type === 'thinking') {
                  room.add({ kind: 'thinking', id, text: '', parent });
               } else {
                  return;
               }
               this.streaming.set(event.index, id);
            } else if (event.type === 'content_block_delta') {
               const id = this.streaming.get(event.index);
               const record = id ? room.find(id) : undefined;
               if (event.delta.type === 'text_delta' && record?.kind === 'text') {
                  record.text += event.delta.text;
                  room.changed(record);
               } else if (event.delta.type === 'thinking_delta' && record?.kind === 'thinking') {
                  record.text += event.delta.thinking;
                  room.changed(record);
               }
            }
            return;
         }
         case 'assistant':
            if (!parent) this.cached(message.message.usage?.cache_creation);
            if (!parent && message.message.usage) {
               const { input_tokens: fresh, cache_read_input_tokens: read, cache_creation_input_tokens: made } = message.message.usage;
               room.state.context = (fresh ?? 0) + (read ?? 0) + (made ?? 0) || room.state.context;
            }
            for (const block of message.message.content) {
               if (block.type === 'text' || block.type === 'thinking') {
                  const text = block.type === 'text' ? block.text : block.thinking;
                  // The streamed copy of this block becomes the final one. VI: Bản đang chạy thành bản cuối.
                  const streamed = room.records.find(
                     (one) => one.kind === block.type && one.id.startsWith('s:') && !one.done
                  ) as Extract<ChatRecord, { kind: 'text' | 'thinking' }> | undefined;
                  if (streamed) {
                     streamed.text = text;
                     streamed.done = true;
                     room.changed(streamed);
                  } else if (text) {
                     room.add({ kind: block.type, id: randomUUID(), text, parent, done: true });
                  }
               } else if (block.type === 'tool_use') {
                  const existing = room.find(block.id);
                  if (existing?.kind === 'tool') {
                     existing.input = block.input as Record<string, unknown>;
                     room.changed(existing);
                  } else {
                     room.add({
                        kind: 'tool',
                        id: block.id,
                        name: block.name,
                        input: (block.input ?? {}) as Record<string, unknown>,
                        parent,
                     });
                  }
               }
            }
            if (room.state.status === 'starting') room.status('working');
            // A subagent's frame (it has a parent tool) is background work going on, not the agent opening a turn.
            // VI: Frame của subagent (có tool cha) là việc nền đang chạy, không phải agent mở lượt.
            else if (!parent) this.resumed();
            return;
         case 'user': {
            const content = message.message.content;
            if (!Array.isArray(content)) return;
            for (const block of content) {
               if (block.type !== 'tool_result') continue;
               const tool = room.find(block.tool_use_id);
               if (tool?.kind !== 'tool') continue;
               tool.result = textOf(block.content).slice(0, MOST_RESULT);
               tool.isError = block.is_error === true;
               tool.done = true;
               tool.patch = patchText((message.tool_use_result as { structuredPatch?: unknown } | undefined)?.structuredPatch);
               room.changed(tool);
            }
            return;
         }
         case 'tool_progress':
            // A long tool's heartbeat: the agent is not stuck, though nothing new shows.
            // VI: Nhịp của một tool chạy lâu: agent không kẹt, dù không có gì mới hiện ra.
            room.alive();
            return;
         case 'result': {
            this.streaming.clear();
            room.state.cacheUntil = this.cacheMs && Date.now() + this.cacheMs;
            room.ended({
               ms: message.duration_ms,
               ...this.used(message),
               isError: message.is_error,
               // Signed out or out of usage, Claude Code refuses a turn under the name `success` and gives the reason as its result.
               // VI: Khi chưa đăng nhập hoặc hết lượt, Claude Code từ chối lượt dưới tên `success` và để lý do trong kết quả.
               error: (message.subtype !== 'success' ? message.errors?.join('\n') : message.is_error && message.result) || undefined,
            });
            if (this.leftOver) this.letGo();
            return;
         }
         case 'prompt_suggestion':
            // It comes after the result; one that comes after the next message was sent is out of date.
            // VI: Nó tới sau kết quả của lượt; tới sau khi tin kế tiếp đã gửi thì không còn đúng nữa.
            if (room.state.status !== 'idle') return;
            room.state.suggestion = message.suggestion.trim().slice(0, 500) || undefined;
            room.publish();
            return;
         default:
            return;
      }
   }

   // Claude Code counts the tokens and cost of a whole session, subagents included, so a turn is what the count grew
   // by. The count starts over after /clear or when a session ended without saving it; it then grew by less than the
   // main agent alone reports for the turn.
   // VI: Claude Code đếm token và chi phí của cả phiên, gồm cả subagent, nên một lượt là phần bộ đếm tăng thêm. Bộ đếm bắt
   // VI: đầu lại sau /clear hoặc khi phiên kết thúc mà chưa kịp lưu; khi đó nó tăng ít hơn số mà riêng agent chính báo cho lượt.
   private used(message: Extract<SDKMessage, { type: 'result' }>): { use?: TokenUse; costUsd?: number } {
      const { session } = this.room;
      const own: TokenUse = {
         input: message.usage?.input_tokens ?? 0,
         cacheRead: message.usage?.cache_read_input_tokens ?? 0,
         cacheWrite: message.usage?.cache_creation_input_tokens ?? 0,
         output: message.usage?.output_tokens ?? 0,
      };
      const count = { input: 0, cacheRead: 0, cacheWrite: 0, output: 0, costUsd: message.total_cost_usd ?? 0 };
      for (const model of Object.values(message.modelUsage ?? {})) {
         count.input += model.inputTokens;
         count.cacheRead += model.cacheReadInputTokens;
         count.cacheWrite += model.cacheCreationInputTokens;
         count.output += model.outputTokens;
      }
      // A turn that failed to start carries zeros. VI: Lượt không khởi động được mang toàn số 0.
      if (!tokensOf(count)) return {};
      const before = session.counted;
      session.counted = count;
      if (this.uncounted) {
         this.uncounted = false;
         return tokensOf(own) ? { use: own } : {};
      }
      if (!before || tokensOf(count) - tokensOf(before) < tokensOf(own)) {
         const { costUsd, ...use } = count;
         return { use, costUsd };
      }
      const use: TokenUse = {
         input: count.input - before.input,
         cacheRead: count.cacheRead - before.cacheRead,
         cacheWrite: count.cacheWrite - before.cacheWrite,
         output: count.output - before.output,
      };
      return tokensOf(use) ? { use, costUsd: count.costUsd - before.costUsd } : {};
   }

   // How long the prompt cache of this chat lasts after a turn: an hour or five minutes, whichever Claude Code asked for.
   // VI: Prompt cache của chat này còn bao lâu sau một lượt: một giờ hay năm phút, tùy Claude Code đã yêu cầu.
   private cached(made?: { ephemeral_1h_input_tokens?: number; ephemeral_5m_input_tokens?: number } | null) {
      if (made?.ephemeral_1h_input_tokens) this.cacheMs = 60 * 60_000;
      else if (made?.ephemeral_5m_input_tokens) this.cacheMs = 5 * 60_000;
   }

   // Claude Code opens a turn by itself when background work it left running ends. Without this the chat stays
   // idle through that turn, so nobody (the daemon's turn watch, orchestration) sees it start or end.
   // VI: Claude Code tự mở một lượt khi việc nền nó để chạy kết thúc. Thiếu bước này chat vẫn idle suốt lượt đó, nên
   // VI: không ai (bộ theo dõi lượt của daemon, điều phối) thấy lượt bắt đầu hay kết thúc.
   private resumed() {
      if (this.query && this.room.state.status === 'idle') this.room.status('working');
   }

   answer(approvalId: string, answer: ChatAnswer) {
      const { room } = this;
      const pending = this.pending.get(approvalId);
      if (!pending) {
         throw new Problem('Yêu cầu này đã hết hiệu lực.', 'This request is no longer open.');
      }
      this.pending.delete(approvalId);
      const note = answer.message?.trim().slice(0, 4000) || undefined;
      let result: PermissionResult;
      if (answer.decision === 'deny') {
         result = {
            behavior: 'deny',
            message:
               note ??
               (pending.toolName === 'ExitPlanMode'
                  ? 'The user wants to keep planning. Do not start yet.'
                  : 'The user denied this.'),
         };
      } else if (pending.toolName === 'ExitPlanMode') {
         // Approving a plan leaves plan mode, as Claude Code itself does. VI: Duyệt kế hoạch thì rời chế độ Plan.
         room.state.permissionMode = 'default';
         result = {
            behavior: 'allow',
            updatedInput: pending.input,
            updatedPermissions: [{ type: 'setMode', mode: 'default', destination: 'session' }],
         };
      } else if (pending.toolName === 'AskUserQuestion') {
         result = {
            behavior: 'allow',
            updatedInput: { ...pending.input, answers: answer.answers ?? {} },
         };
      } else {
         result = { behavior: 'allow', updatedInput: pending.input };
         if (answer.decision === 'allow-session') {
            // The rules the agent suggests, kept only for this session. VI: Quy tắc agent gợi ý, chỉ cho phiên này.
            const kept = (pending.suggestions ?? []).map(
               (one) => ({ ...one, destination: 'session' }) as PermissionUpdate
            );
            result.updatedPermissions = kept.length
               ? kept
               : [
                    {
                       type: 'addRules',
                       rules: [{ toolName: pending.toolName }],
                       behavior: 'allow',
                       destination: 'session',
                    },
                 ];
         }
      }
      room.settle(approvalId, answer.decision === 'deny' ? 'denied' : 'allowed', note);
      room.status('working');
      pending.resolve(result);
   }

   async stop() {
      for (const [id, pending] of this.pending) {
         this.room.cancel(id, 'aborted');
         pending.resolve({
            behavior: 'deny',
            message: 'The user stopped this turn.',
            interrupt: true,
         });
      }
      this.pending.clear();
      // Stopped means stopped: Claude Code also drops the messages it has not read yet. One too old to know `cancelQueued`,
      // which the SDK takes but does not declare, would go on with them by itself: it is let go, and the next message resumes
      // the session.
      // VI: Đã dừng là dừng hẳn: Claude Code cũng bỏ các tin nó chưa đọc. Bản cũ không biết `cancelQueued`, thứ SDK nhận nhưng
      // VI: không khai báo, sẽ tự làm tiếp với chúng: nó được cho dừng, và tin kế tiếp mở lại phiên.
      const interrupt = this.query?.interrupt as ((options: { cancelQueued: true }) => ReturnType<Query['interrupt']>) | undefined;
      const left = await interrupt?.call(this.query, { cancelQueued: true }).catch(() => undefined);
      this.leftOver = !!left?.still_queued?.length;
      // The turn's result can come before this answer. VI: Kết quả của lượt có thể tới trước câu trả lời này.
      if (this.leftOver && this.room.state.status === 'idle') this.letGo();
   }

   private letGo() {
      const { query, inbox } = this;
      this.query = undefined;
      this.inbox = undefined;
      this.leftOver = false;
      this.room.state.background = undefined;
      inbox?.end();
      query?.close();
      this.room.publish();
   }

   async configure(change: ChatChange) {
      const { query } = this;
      if (!query) return;
      if (change.model) await query.setModel(change.model === 'default' ? undefined : change.model);
      if (change.permissionMode) await query.setPermissionMode(change.permissionMode);
      if (change.effort && EFFORTS.includes(change.effort)) {
         await query.applyFlagSettings({
            effortLevel: change.effort as 'low' | 'medium' | 'high' | 'xhigh' | 'max',
         });
      }
   }

   close() {
      this.closed = true;
      const { query, inbox } = this;
      this.query = undefined;
      this.inbox = undefined;
      // Emptied first: closing the query withdraws its requests, which are not the agent's own doing.
      // VI: Dọn trước: đóng query sẽ rút các yêu cầu của nó, mà đó không phải do agent tự rút.
      const open = [...this.pending.values()];
      this.pending.clear();
      inbox?.end();
      query?.close();
      for (const pending of open) pending.resolve({ behavior: 'deny', message: 'Closed.' });
   }
}
