// Native chats with Claude Code, after Orca's structured Claude sessions
// (src/main/claude/claude-stream-json-connection.ts and structured/*): one long-lived `claude` per chat,
// driven by the Agent SDK's query() with a queue of prompts. What the agent streams becomes records the
// pane draws; a tool that needs permission waits for the person's answer.
// VI: Chat native với Claude Code, theo phiên Claude có cấu trúc của Orca: mỗi chat một tiến trình `claude`
// VI: sống lâu, điều khiển bằng query() của Agent SDK với hàng đợi prompt. Những gì agent gửi về thành bản
// VI: ghi để pane vẽ; tool cần quyền thì chờ người dùng trả lời.
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type {
   PermissionResult,
   PermissionUpdate,
   Query,
   SDKMessage,
   SDKUserMessage,
} from '@anthropic-ai/claude-agent-sdk' with { 'resolution-mode': 'import' };
import { pathOfPerson } from './agents';
import { findClaude } from './claude-path';
import { Problem } from './git';
import type {
   ChatAnswer,
   ChatEffort,
   ChatPermissionMode,
   ChatRecord,
   ChatSnapshot,
   ChatState,
} from './types';

// Kept per chat on disk and in memory. VI: Giới hạn lưu cho mỗi chat trên đĩa và trong bộ nhớ.
const MOST_RECORDS = 3000;
const MOST_RESULT = 20_000;
const MODES = new Set<ChatPermissionMode>(['default', 'acceptEdits', 'plan', 'bypassPermissions']);
const EFFORTS = new Set<ChatEffort>(['low', 'medium', 'high', 'xhigh', 'max']);
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// The models offered before the agent has said which it has. VI: Model đưa ra trước khi agent báo danh sách.
const MODELS = [
   { value: 'default', label: 'Default' },
   { value: 'opus', label: 'Opus' },
   { value: 'sonnet', label: 'Sonnet' },
   { value: 'haiku', label: 'Haiku' },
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

type Pending = {
   toolName: string;
   input: Record<string, unknown>;
   suggestions?: PermissionUpdate[];
   resolve: (result: PermissionResult) => void;
};

type Chat = {
   state: ChatState;
   records: ChatRecord[];
   // The agent has written its transcript, so the next start resumes it. VI: Agent đã ghi transcript.
   started: boolean;
   query?: Query;
   inbox?: Inbox;
   pending: Map<string, Pending>;
   // Streamed blocks of the current message, by their index. VI: Khối đang chạy của tin nhắn, theo chỉ số.
   streaming: Map<number, string>;
   stderr: string;
   stopTimer?: NodeJS.Timeout;
   // After Stop the queue waits for the person instead of going on. VI: Sau Stop hàng đợi chờ người dùng.
   holdQueue?: boolean;
};

type Saved = Pick<ChatState, 'chatId' | 'worktreeId' | 'model' | 'permissionMode' | 'effort'> & {
   started: boolean;
   records: ChatRecord[];
};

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

export class Chats {
   private readonly all = new Map<string, Chat>();
   private readonly saveTimers = new Map<string, NodeJS.Timeout>();
   private readonly sendTimers = new Map<string, NodeJS.Timeout>();

   constructor(
      private readonly folder: string,
      private readonly send: (channel: string, ...values: unknown[]) => void,
      private readonly cwdOf: (worktreeId: string) => Promise<string>
   ) {
      mkdirSync(folder, { recursive: true });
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

   // Opens a chat from its journal, or starts an empty one. Nothing runs until the first message.
   // VI: Mở chat từ journal, hoặc tạo chat trống. Chưa chạy gì cho tới tin nhắn đầu tiên.
   open(chatId: string, worktreeId: string): ChatSnapshot {
      let chat = this.all.get(chatId);
      if (!chat) {
         const file = this.file(chatId);
         let saved: Partial<Saved> = {};
         try {
            saved = JSON.parse(readFileSync(file, 'utf8')) as Saved;
         } catch {
            // A new chat, or a damaged journal that starts again empty. VI: Chat mới, hoặc journal hỏng.
         }
         chat = {
            state: {
               chatId,
               worktreeId: saved.worktreeId ?? worktreeId,
               agent: 'claude',
               status: 'idle',
               model: typeof saved.model === 'string' ? saved.model : 'default',
               permissionMode:
                  saved.permissionMode && MODES.has(saved.permissionMode)
                     ? saved.permissionMode
                     : 'default',
               effort: saved.effort && EFFORTS.has(saved.effort) ? saved.effort : 'high',
               models: MODELS,
               commands: [],
               queued: [],
            },
            records: Array.isArray(saved.records) ? saved.records : [],
            started: saved.started === true,
            pending: new Map(),
            streaming: new Map(),
            stderr: '',
         };
         // An answer lost with the app cannot come any more. VI: Câu trả lời mất theo app sẽ không tới nữa.
         for (const record of chat.records) {
            if (record.kind === 'approval' && record.state === 'pending')
               record.state = 'cancelled';
         }
         this.all.set(chatId, chat);
      }
      return { ...chat.state, records: chat.records };
   }

   // A message sent while the agent works waits in the queue, as in Orca, and goes after the turn.
   // VI: Tin nhắn gửi lúc agent đang làm nằm trong hàng đợi, như Orca, và được gửi sau lượt hiện tại.
   async message(chatId: string, text: string) {
      const chat = this.chat(chatId);
      if (!text.trim()) return;
      if (chat.state.status === 'idle' || chat.state.status === 'failed') {
         await this.deliver(chat, text);
      } else {
         chat.state.queued.push({ id: randomUUID(), text });
         this.publish(chat);
      }
   }

   // Drops a queued message, or sends it now when the agent is free. VI: Bỏ tin nhắn đợi, hoặc gửi ngay khi rảnh.
   async unqueue(chatId: string, id: string, sendNow = false) {
      const chat = this.chat(chatId);
      const item = chat.state.queued.find((one) => one.id === id);
      chat.state.queued = chat.state.queued.filter((one) => one.id !== id);
      this.publish(chat);
      if (item && sendNow) await this.message(chatId, item.text);
   }

   private async deliver(chat: Chat, text: string) {
      const id = randomUUID();
      this.add(chat, { kind: 'user', id, text, at: Date.now() });
      chat.state.status = chat.query ? 'working' : 'starting';
      chat.state.turnStartedAt = Date.now();
      this.publish(chat);
      try {
         if (!chat.query) await this.start(chat);
      } catch (cause) {
         this.fail(chat, cause);
         return;
      }
      chat.inbox?.push({
         type: 'user',
         uuid: id,
         session_id: chat.state.chatId,
         parent_tool_use_id: null,
         message: { role: 'user', content: text },
      } as SDKUserMessage);
   }

   private async start(chat: Chat) {
      const { query } = await loadSdk();
      const [cwd, program, PATH] = await Promise.all([
         this.cwdOf(chat.state.worktreeId),
         findClaude(),
         pathOfPerson(),
      ]);
      const env: Record<string, string | undefined> = {
         ...process.env,
         PATH,
         CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS: '1',
      };
      // A Flowie started from inside Claude Code must not make the agent think it is nested.
      // VI: Flowie mở từ bên trong Claude Code không được khiến agent tưởng mình chạy lồng.
      delete env.CLAUDECODE;
      delete env.ELECTRON_RUN_AS_NODE;
      const inbox = new Inbox();
      const { chatId } = chat.state;
      chat.inbox = inbox;
      chat.stderr = '';
      chat.streaming.clear();
      const running = query({
         prompt: inbox,
         options: {
            cwd,
            env,
            pathToClaudeCodeExecutable: program,
            ...(/\.[cm]?js$/i.test(program) ? { executable: 'node' as const } : {}),
            includePartialMessages: true,
            systemPrompt: { type: 'preset', preset: 'claude_code' },
            settingSources: ['user', 'project', 'local'],
            permissionMode: chat.state.permissionMode,
            // Lets the person switch to Full access later; the mode itself stays theirs to choose.
            // VI: Cho phép người dùng chuyển sang Full access sau; chế độ vẫn do họ chọn.
            allowDangerouslySkipPermissions: true,
            ...(chat.state.model !== 'default' ? { model: chat.state.model } : {}),
            effort: chat.state.effort,
            // The chat id is the agent's session id: given on the first start, resumed after.
            // VI: Id chat là id phiên của agent: đưa vào lần đầu, các lần sau thì resume.
            ...(chat.started ? { resume: chatId } : { sessionId: chatId }),
            canUseTool: (toolName, input, options) =>
               new Promise<PermissionResult>((resolve) => {
                  const id = options.toolUseID || randomUUID();
                  chat.pending.set(id, {
                     toolName,
                     input,
                     suggestions: options.suggestions,
                     resolve,
                  });
                  this.add(chat, {
                     kind: 'approval',
                     id,
                     toolName,
                     input,
                     title: options.title,
                     description: options.description ?? options.decisionReason,
                     state: 'pending',
                  });
                  chat.state.status = 'waiting';
                  this.publish(chat);
                  options.signal.addEventListener('abort', () => {
                     if (!chat.pending.delete(id)) return;
                     this.settleApproval(chat, id, 'cancelled');
                     resolve({ behavior: 'deny', message: 'Cancelled.' });
                  });
               }),
            stderr: (data) => {
               chat.stderr = (chat.stderr + data).slice(-4000);
            },
         },
      });
      chat.query = running;
      void this.read(chat, running);
   }

   private async read(chat: Chat, query: Query) {
      try {
         for await (const message of query) this.take(chat, message);
         if (chat.query === query && chat.state.status !== 'idle') {
            this.fail(chat, new Error(chat.stderr.trim() || 'Claude Code stopped.'));
         }
      } catch (cause) {
         if (chat.query === query) {
            const detail = chat.stderr.trim();
            this.fail(chat, detail ? new Error(`${(cause as Error).message}\n${detail}`) : cause);
         }
      } finally {
         if (chat.query === query) {
            chat.query = undefined;
            chat.inbox = undefined;
            for (const [id, pending] of chat.pending) {
               this.settleApproval(chat, id, 'cancelled');
               pending.resolve({ behavior: 'deny', message: 'Cancelled.' });
            }
            chat.pending.clear();
         }
      }
   }

   private take(chat: Chat, message: SDKMessage) {
      const parent =
         'parent_tool_use_id' in message ? (message.parent_tool_use_id ?? undefined) : undefined;
      switch (message.type) {
         case 'system':
            if (message.subtype === 'init') {
               chat.started = true;
               chat.state.commands = message.slash_commands ?? [];
               void chat.query?.supportedModels().then(
                  (models) => {
                     if (!models.length) return;
                     chat.state.models = models.map(({ value, displayName, description }) => ({
                        value,
                        label: displayName,
                        description,
                     }));
                     this.publish(chat);
                  },
                  () => {}
               );
               this.save(chat);
               this.publish(chat);
            }
            return;
         case 'stream_event': {
            const event = message.event;
            if (event.type === 'message_start') {
               chat.streaming.clear();
            } else if (event.type === 'content_block_start') {
               const block = event.content_block;
               const id = `s:${message.uuid}:${event.index}`;
               if (block.type === 'text') {
                  this.add(chat, { kind: 'text', id, text: block.text, parent });
               } else if (block.type === 'thinking') {
                  this.add(chat, { kind: 'thinking', id, text: '', parent });
               } else {
                  return;
               }
               chat.streaming.set(event.index, id);
            } else if (event.type === 'content_block_delta') {
               const id = chat.streaming.get(event.index);
               const record = id ? chat.records.find((one) => one.id === id) : undefined;
               if (event.delta.type === 'text_delta' && record?.kind === 'text') {
                  record.text += event.delta.text;
                  this.changed(chat, record);
               } else if (event.delta.type === 'thinking_delta' && record?.kind === 'thinking') {
                  record.text += event.delta.thinking;
                  this.changed(chat, record);
               }
            }
            return;
         }
         case 'assistant':
            for (const block of message.message.content) {
               if (block.type === 'text' || block.type === 'thinking') {
                  const text = block.type === 'text' ? block.text : block.thinking;
                  // The streamed copy of this block becomes the final one. VI: Bản đang chạy thành bản cuối.
                  const streamed = chat.records.find(
                     (one) => one.kind === block.type && one.id.startsWith('s:') && !one.done
                  ) as Extract<ChatRecord, { kind: 'text' | 'thinking' }> | undefined;
                  if (streamed) {
                     streamed.text = text;
                     streamed.done = true;
                     this.changed(chat, streamed);
                  } else if (text) {
                     this.add(chat, {
                        kind: block.type,
                        id: randomUUID(),
                        text,
                        parent,
                        done: true,
                     });
                  }
               } else if (block.type === 'tool_use') {
                  const existing = chat.records.find((one) => one.id === block.id);
                  if (existing?.kind === 'tool') {
                     existing.input = block.input as Record<string, unknown>;
                     this.changed(chat, existing);
                  } else {
                     this.add(chat, {
                        kind: 'tool',
                        id: block.id,
                        name: block.name,
                        input: (block.input ?? {}) as Record<string, unknown>,
                        parent,
                     });
                  }
               }
            }
            if (chat.state.status === 'starting') {
               chat.state.status = 'working';
               this.publish(chat);
            }
            return;
         case 'user': {
            const content = message.message.content;
            if (!Array.isArray(content)) return;
            for (const block of content) {
               if (block.type !== 'tool_result') continue;
               const tool = chat.records.find((one) => one.id === block.tool_use_id);
               if (tool?.kind !== 'tool') continue;
               tool.result = textOf(block.content).slice(0, MOST_RESULT);
               tool.isError = block.is_error === true;
               tool.done = true;
               this.changed(chat, tool);
            }
            return;
         }
         case 'result': {
            clearTimeout(chat.stopTimer);
            for (const record of chat.records) {
               if ((record.kind === 'text' || record.kind === 'thinking') && !record.done) {
                  record.done = true;
                  this.changed(chat, record);
               }
            }
            const failed = message.subtype !== 'success';
            this.add(chat, {
               kind: 'turn',
               id: randomUUID(),
               ms: message.duration_ms,
               costUsd: message.total_cost_usd,
               isError: message.is_error,
               error: failed ? message.errors?.join('\n') || undefined : undefined,
               at: Date.now(),
            });
            chat.streaming.clear();
            chat.state.status = 'idle';
            chat.state.turnStartedAt = undefined;
            this.publish(chat);
            this.save(chat);
            const next = chat.holdQueue ? undefined : chat.state.queued.shift();
            chat.holdQueue = false;
            if (next) {
               this.publish(chat);
               void this.deliver(chat, next.text);
            }
            return;
         }
         default:
            return;
      }
   }

   // The person's answer to a permission request. VI: Câu trả lời của người dùng cho một lần xin quyền.
   answer(chatId: string, approvalId: string, answer: ChatAnswer) {
      const chat = this.chat(chatId);
      const pending = chat.pending.get(approvalId);
      if (!pending) {
         throw new Problem('Yêu cầu này đã hết hiệu lực.', 'This request is no longer open.');
      }
      chat.pending.delete(approvalId);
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
         chat.state.permissionMode = 'default';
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
      this.settleApproval(
         chat,
         approvalId,
         answer.decision === 'deny' ? 'denied' : 'allowed',
         note
      );
      chat.state.status = 'working';
      this.publish(chat);
      pending.resolve(result);
   }

   private settleApproval(
      chat: Chat,
      id: string,
      state: 'allowed' | 'denied' | 'cancelled',
      answer?: string
   ) {
      const record = chat.records.find((one) => one.id === id && one.kind === 'approval');
      if (record?.kind !== 'approval') return;
      record.state = state;
      record.answer = answer;
      this.changed(chat, record);
   }

   // Stop ends the turn at once; what is queued stays for the person to send or drop.
   // VI: Stop dừng lượt ngay; tin nhắn trong hàng đợi vẫn giữ để người dùng gửi hoặc bỏ.
   async stop(chatId: string) {
      const chat = this.chat(chatId);
      chat.holdQueue = true;
      for (const [id, pending] of chat.pending) {
         this.settleApproval(chat, id, 'cancelled');
         pending.resolve({
            behavior: 'deny',
            message: 'The user stopped this turn.',
            interrupt: true,
         });
      }
      chat.pending.clear();
      await chat.query?.interrupt().catch(() => {});
      // The agent answers an interrupt with a result; if it does not, the turn ends here.
      // VI: Agent trả lời lệnh dừng bằng một result; nếu không, lượt kết thúc tại đây.
      clearTimeout(chat.stopTimer);
      chat.stopTimer = setTimeout(() => {
         if (chat.state.status === 'idle') return;
         chat.state.status = 'idle';
         chat.state.turnStartedAt = undefined;
         this.publish(chat);
      }, 3000);
   }

   async configure(
      chatId: string,
      change: { model?: string; permissionMode?: ChatPermissionMode; effort?: ChatEffort }
   ) {
      const chat = this.chat(chatId);
      const { query } = chat;
      if (typeof change.model === 'string' && change.model) {
         chat.state.model = change.model.slice(0, 200);
         await query?.setModel(chat.state.model === 'default' ? undefined : chat.state.model);
      }
      if (change.permissionMode && MODES.has(change.permissionMode)) {
         chat.state.permissionMode = change.permissionMode;
         await query?.setPermissionMode(change.permissionMode);
      }
      if (change.effort && EFFORTS.has(change.effort)) {
         chat.state.effort = change.effort;
         await query?.applyFlagSettings({ effortLevel: change.effort });
      }
      this.save(chat);
      this.publish(chat);
   }

   // A closed tab ends its agent; the journal stays so history can show it later.
   // VI: Đóng tab thì dừng agent của nó; journal vẫn giữ để lịch sử hiện lại sau này.
   close(chatId: string) {
      const chat = this.all.get(chatId);
      if (!chat) return;
      this.end(chat);
      this.flush(chat);
      this.all.delete(chatId);
   }

   private end(chat: Chat) {
      const { query, inbox } = chat;
      chat.query = undefined;
      chat.inbox = undefined;
      inbox?.end();
      query?.close();
      for (const [, pending] of chat.pending) {
         pending.resolve({ behavior: 'deny', message: 'Closed.' });
      }
      chat.pending.clear();
   }

   // Chats in the middle of a turn, which quitting would cut off. VI: Chat đang giữa lượt, thoát sẽ cắt ngang.
   working() {
      return [...this.all.values()].filter(
         ({ state }) => state.status !== 'idle' && state.status !== 'failed'
      ).length;
   }

   closeAll() {
      for (const chat of this.all.values()) {
         this.end(chat);
         this.flush(chat);
      }
   }

   private fail(chat: Chat, cause: unknown) {
      const message =
         cause instanceof Problem
            ? `${cause.vi}\n${cause.en}`
            : (cause as Error)?.message || String(cause);
      this.add(chat, {
         kind: 'notice',
         id: randomUUID(),
         text: message.slice(0, 4000),
         tone: 'error',
      });
      chat.state.status = 'failed';
      chat.state.turnStartedAt = undefined;
      this.end(chat);
      this.publish(chat);
      this.save(chat);
   }

   private add(chat: Chat, record: ChatRecord) {
      chat.records.push(record);
      if (chat.records.length > MOST_RECORDS) {
         chat.records.splice(0, chat.records.length - MOST_RECORDS);
      }
      this.send('ai:chat:record', chat.state.chatId, record);
      this.save(chat);
   }

   // Streaming text changes many times a second; the pane is told at most every 50 ms per record.
   // VI: Chữ đang chạy đổi nhiều lần mỗi giây; pane chỉ được báo tối đa 50 ms một lần cho mỗi bản ghi.
   private changed(chat: Chat, record: ChatRecord) {
      const key = `${chat.state.chatId}:${record.id}`;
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

   private publish(chat: Chat) {
      this.send('ai:chat:state', chat.state.chatId, chat.state);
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
   private flush(chat: Chat) {
      const { chatId, worktreeId, model, permissionMode, effort } = chat.state;
      clearTimeout(this.saveTimers.get(chatId));
      this.saveTimers.delete(chatId);
      const saved: Saved = {
         chatId,
         worktreeId,
         model,
         permissionMode,
         effort,
         started: chat.started,
         records: chat.records,
      };
      const file = this.file(chatId);
      writeFileSync(`${file}.tmp`, JSON.stringify(saved));
      renameSync(`${file}.tmp`, file);
   }
}
