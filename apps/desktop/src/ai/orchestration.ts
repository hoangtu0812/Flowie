// Orchestration in the session daemon, after Orca's (src/main/runtime/orchestration/*): an agent
// starts workers — each a chat of the agent it names, usually in a child worktree — and they talk by
// mail. A worker's mail wakes its coordinator: a chat gets it whole as its next message, a terminal is
// told to run `flowie check`. Agents never poll. A worker ends three ways: settled (it said done),
// ended (its chat closed; mail opens it again) or destroyed (its worktree is gone). Everything is kept
// in orchestration.json, written whole, so a restarted daemon knows its workers.
// VI: Điều phối trong daemon phiên, theo Orca: một agent mở worker — mỗi worker là một chat của agent được
// VI: chỉ định, thường ở worktree con — và chúng trao đổi bằng thư. Thư của worker đánh thức agent điều phối:
// VI: chat nhận nguyên thư làm tin nhắn kế tiếp, terminal được bảo chạy `flowie check`. Agent không bao giờ hỏi
// VI: vòng. Worker kết thúc theo ba cách: settled (đã báo xong), ended (chat đã đóng; thư sẽ mở lại) hoặc
// VI: destroyed (worktree đã mất). Mọi thứ lưu trong orchestration.json, ghi trọn, để daemon mở lại vẫn biết
// VI: các worker của nó.
import { writeWhole } from './whole-file';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Problem } from './git';
import { ORCHESTRATION_GUIDE, workerPreamble } from './orchestration-guide';
import type { AgentId, ChatPermissionMode, ChatRecord, Settings } from './types';

const AGENTS = new Set<AgentId>(['claude', 'codex', 'antigravity']);
const NAMES: Record<AgentId, string> = {
   claude: 'Claude Code',
   codex: 'Codex',
   antigravity: 'Antigravity',
};
const MODES = new Set<ChatPermissionMode>(['default', 'acceptEdits', 'plan', 'bypassPermissions']);
// How long `flowie check --wait` waits for mail. VI: `flowie check --wait` chờ thư bao lâu.
const WAIT = 10 * 60_000;

// Who runs a command: the chat or terminal it came from, and its worktree.
// VI: Ai chạy lệnh: chat hay terminal mà lệnh đến từ đó, và worktree của nó.
export type Caller = { chatId?: string; ptyId?: string; worktreeId?: string };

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
   summary?: string;
   startedAt: number;
   doneAt?: number;
};

export type Mail = {
   id: string;
   from: string;
   fromName: string;
   to: string;
   type: string;
   text: string;
   at: number;
   read: boolean;
};

type Saved = { workers: Worker[]; mail: Mail[]; requests: Record<string, unknown> };
type Place = { id: string; name: string; path: string; branch?: string; parentWorktreeId?: string };

// What orchestration needs from the daemon around it. VI: Những gì điều phối cần từ daemon chứa nó.
export interface OrchestrationHost {
   openChat(chatId: string, worktreeId: string, agent: AgentId, folder: string, permissionMode?: ChatPermissionMode): void;
   message(chatId: string, text: string): Promise<void>;
   notify(chatId: string, card: ChatRecord, text: string): Promise<void>;
   note(chatId: string, card: ChatRecord): void;
   closeChat(chatId: string): void;
   chatAgent(chatId: string): AgentId | undefined;
   // The permission mode a chat runs with now (for a bot's chat, the bot's). VI: Chế độ quyền chat đang chạy (chat của bot thì là của bot).
   chatPermission?(chatId: string): ChatPermissionMode | undefined;
   typeInto(ptyId: string, text: string): void;
   // Asks the app, which owns the worktrees; fails when the app is closed.
   // VI: Hỏi app, nơi quản lý worktree; lỗi khi app đang đóng.
   ask(method: string, args: unknown[]): Promise<unknown>;
   emit(channel: string, ...values: unknown[]): void;
   settings(): Settings['orchestration'];
   // The project attached to the bot a "bot::<folder>" worktree id stands for, when there is one.
   // VI: Dự án gắn với bot mà worktree id "bot::<thư mục>" đại diện, nếu có.
   projectOf?(worktreeId: string): string | undefined;
}

const text = (value: unknown, most = 20_000) =>
   typeof value === 'string' ? value.trim().slice(0, most) : '';
const keyOf = ({ chatId, ptyId }: Caller) =>
   chatId ? `chat:${chatId}` : ptyId ? `pty:${ptyId}` : 'cli';

export class Orchestration {
   private saved: Saved = { workers: [], mail: [], requests: {} };
   private readonly waiting = new Map<string, Set<(mail: Mail[]) => void>>();
   private readonly timers = new Map<string, NodeJS.Timeout>();

   constructor(
      private readonly file: string,
      private readonly host: OrchestrationHost,
      private readonly closeAfter = Number(process.env.FLOWIE_WORKER_CLOSE_MS) || 120_000
   ) {
      try {
         const saved = JSON.parse(readFileSync(file, 'utf8')) as Partial<Saved>;
         this.saved = {
            workers: Array.isArray(saved.workers) ? saved.workers : [],
            mail: Array.isArray(saved.mail) ? saved.mail.slice(-2000) : [],
            requests: saved.requests && typeof saved.requests === 'object' ? saved.requests : {},
         };
      } catch {
         // No orchestration yet, or a damaged file that starts again empty. VI: Chưa có, hoặc file hỏng.
      }
   }

   private save() {
      writeWhole(this.file, JSON.stringify(this.saved));
   }

   workers() {
      return this.saved.workers;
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
      return agent ? NAMES[agent] : caller.ptyId ? 'a terminal agent' : 'the Flowie CLI';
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

   private find(selector: string) {
      return this.saved.workers.find(({ id, name }) => id === selector || name === selector);
   }

   // Runs one CLI command. A command that changes things and carries a request id runs once: the same
   // id again gets the first answer back.
   // VI: Chạy một lệnh CLI. Lệnh thay đổi dữ liệu có request id thì chỉ chạy một lần: gửi lại cùng id thì
   // VI: nhận lại câu trả lời lần đầu.
   async run(command: string, options: Record<string, unknown>, caller: Caller) {
      const requestId = text(options.requestId, 200);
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
         case 'skills.get':
            if (text(options.name) !== 'orchestration') {
               throw new Problem('Không có skill này.', 'There is no such skill.');
            }
            return { guide: ORCHESTRATION_GUIDE };
         case 'worktree.list':
            return this.host.ask('worktree.list', []);
         case 'worktree.show':
            return this.host.ask('worktree.show', [text(options.id) || caller.worktreeId]);
         case 'worktree.rm':
            return this.host.ask('worktree.remove', [text(options.id)]);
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
            return this.stopWorker(options);
         case 'send':
            return this.send(options, caller);
         case 'check':
            return this.check(caller, options.wait === true);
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

   private async createWorktree(options: Record<string, unknown>, caller: Caller) {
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
      const agent = text(options.agent) as AgentId;
      const prompt = text(options.prompt);
      if (agent && AGENTS.has(agent) && prompt) {
         const chatId = randomUUID();
         this.host.openChat(chatId, place.id, agent, place.path);
         this.host.emit('ai:orch:open', { worktreeId: place.id, chatId, agent });
         await this.host.message(chatId, prompt);
      }
      return place;
   }

   private async startWorker(options: Record<string, unknown>, caller: Caller) {
      this.enabled();
      const settings = this.host.settings();
      const self = this.workerOf(caller);
      const depth = (self?.depth ?? 0) + 1;
      if (depth > settings.depth) {
         throw new Problem(
            `Worker chỉ được lồng tối đa ${settings.depth} tầng.`,
            `Workers may nest at most ${settings.depth} deep.`
         );
      }
      const agent = (text(options.agent) || 'claude') as AgentId;
      if (!AGENTS.has(agent)) throw new Problem('Agent không hợp lệ.', `Unknown agent: ${agent}`);
      const task = text(options.task);
      if (!task) throw new Problem('Thiếu --task.', 'A worker needs --task.');
      const where = text(options.worktree) || 'new-child';
      const name = text(options.name, 60) || task.split(/\s+/).slice(0, 4).join(' ');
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
      const id = `w-${randomUUID().slice(0, 8)}`;
      const chatId = randomUUID();
      const permissionMode = this.permissionOf(options, caller);
      const coordinatorName = this.nameOf(caller);
      const worker: Worker = {
         id,
         name: text(options.name, 60) || place.name,
         agent,
         worktreeId: place.id,
         chatId,
         coordinator: keyOf(caller),
         coordinatorName,
         depth,
         task,
         status: 'running',
         keepOpen: options.keepOpen === true,
         startedAt: Date.now(),
      };
      this.saved.workers.push(worker);
      this.save();
      this.host.openChat(chatId, place.id, agent, place.path, permissionMode);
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
         });
      }
      await this.host.notify(
         chatId,
         {
            kind: 'orchestration',
            id: randomUUID(),
            event: 'task',
            worker: coordinatorName,
            agent: (caller.chatId && this.host.chatAgent(caller.chatId)) || agent,
            text: task,
            at: Date.now(),
         },
         workerPreamble(id, coordinatorName, task)
      );
      return {
         worker: { id, name: worker.name, agent, worktreeId: place.id, worktree: place.name },
      };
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
      worker.summary = text(options.summary, 8000) || 'Done.';
      worker.doneAt = Date.now();
      this.save();
      await this.post(caller, worker.coordinator, 'done', worker.summary);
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

   // A worker runs with --permission, else with its coordinator chat's mode, so a coordinator on Full
   // access does not get workers that stop at every command. Plan is not passed on: a worker in plan mode
   // would wait for someone to approve its plan before doing the task. A terminal coordinator has no mode
   // Flowie knows, so its workers ask as a new chat does.
   // VI: Worker chạy với --permission, nếu không thì với chế độ của chat điều phối, để coordinator đang Full access
   // VI: không sinh ra worker dừng ở mọi lệnh. Plan không được truyền xuống: worker ở chế độ plan sẽ chờ người duyệt
   // VI: kế hoạch trước khi làm việc. Coordinator trong terminal không có chế độ Flowie biết, nên worker của nó hỏi
   // VI: quyền như một chat mới.
   private permissionOf(options: Record<string, unknown>, caller: Caller) {
      const given = text(options.permission);
      if (given) {
         if (!MODES.has(given as ChatPermissionMode)) {
            throw new Problem(
               'Quyền không hợp lệ: dùng default, acceptEdits, bypassPermissions hoặc plan.',
               `Unknown permission ${given}: use default, acceptEdits, bypassPermissions or plan.`
            );
         }
         return given as ChatPermissionMode;
      }
      const inherited = caller.chatId ? this.host.chatPermission?.(caller.chatId) : undefined;
      return inherited && inherited !== 'plan' ? inherited : undefined;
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
      if (worker.status !== 'destroyed') worker.status = 'ended';
      worker.doneAt ??= Date.now();
      this.save();
      this.host.closeChat(worker.chatId);
      this.host.emit('ai:orch:close', { chatId: worker.chatId });
   }

   // `flowie worker stop <id|name>`: a coordinator cancels a worker whatever it is doing, also one
   // waiting for an approval nobody will give.
   // VI: `flowie worker stop <id|tên>`: coordinator huỷ một worker dù nó đang làm gì, kể cả worker đang chờ một lần
   // VI: duyệt không ai trả lời.
   private stopWorker(options: Record<string, unknown>) {
      const selector = text(options.id);
      const worker = selector ? this.find(selector) : undefined;
      if (!worker) {
         throw new Problem('Không có worker này.', `There is no worker ${selector || '(give its id)'}.`);
      }
      this.end(worker);
      return { worker: worker.id, status: worker.status };
   }

   private async send(options: Record<string, unknown>, caller: Caller) {
      const to = text(options.to);
      const body = text(options.text);
      if (!body) throw new Problem('Thư trống.', 'The message is empty.');
      const type = ['question', 'status', 'handoff'].includes(String(options.type))
         ? String(options.type)
         : 'status';
      if (to === 'coordinator') {
         const self = this.workerOf(caller);
         if (!self) throw new Problem('Bạn không phải worker.', 'You are not a worker.');
         return this.post(caller, self.coordinator, type, body);
      }
      const worker = this.find(to);
      if (!worker) throw new Problem('Không có worker này.', `There is no worker ${to}.`);
      return this.post(caller, `chat:${worker.chatId}`, type, body);
   }

   // Keeps the mail and wakes whoever it is for. VI: Giữ thư và đánh thức người nhận.
   private async post(caller: Caller, to: string, type: string, body: string) {
      const sender = this.workerOf(caller);
      const mail: Mail = {
         id: `m-${randomUUID().slice(0, 8)}`,
         from: sender?.id ?? keyOf(caller),
         fromName: sender?.name ?? this.nameOf(caller),
         to,
         type,
         text: body,
         at: Date.now(),
         read: false,
      };
      this.saved.mail.push(mail);
      this.saved.mail = this.saved.mail.slice(-2000);
      this.save();
      await this.wake(mail, sender);
      return { mail: mail.id, to };
   }

   private async wake(mail: Mail, sender: Worker | undefined) {
      const waiters = this.waiting.get(mail.to);
      if (waiters?.size) {
         this.waiting.delete(mail.to);
         mail.read = true;
         this.save();
         for (const resolve of waiters) resolve([mail]);
         return;
      }
      if (mail.to.startsWith('pty:')) {
         // A terminal agent is told to read its mail. VI: Agent trong terminal được bảo đọc thư.
         this.host.typeInto(mail.to.slice(4), 'run `flowie check`\r');
         return;
      }
      if (!mail.to.startsWith('chat:')) return;
      const chatId = mail.to.slice(5);
      const target = this.saved.workers.find((worker) => worker.chatId === chatId);
      if (target && target.status === 'ended') {
         // Mail opens an ended worker again, on its saved session. VI: Thư mở lại worker đã đóng, trên phiên đã lưu.
         const place = (await this.host.ask('worktree.show', [target.worktreeId])) as Place;
         target.status = 'running';
         this.host.openChat(chatId, target.worktreeId, target.agent, place.path);
         this.host.emit('ai:orch:open', {
            worktreeId: target.worktreeId,
            chatId,
            agent: target.agent,
            worker: target.name,
         });
      } else if (target?.status === 'settled') {
         target.status = 'running';
         clearTimeout(this.timers.get(target.id));
      }
      mail.read = true;
      this.save();
      const reply = sender
         ? `Reply with \`flowie send --to ${sender.id} --type status "<answer>"\`.`
         : 'Reply with `flowie send --to coordinator --type question|status "<text>"`.';
      const words =
         mail.type === 'done'
            ? `Update from worker ${mail.fromName} (${mail.from}): done.\n\n${mail.text}`
            : `${sender ? `Update from worker ${mail.fromName} (${mail.from})` : `Message from ${mail.fromName}`} [${mail.type}]:\n\n${mail.text}\n\n${reply}`;
      await this.host.notify(
         chatId,
         {
            kind: 'orchestration',
            id: randomUUID(),
            event: sender ? 'update' : 'task',
            worker: mail.fromName,
            agent: sender?.agent ?? this.host.chatAgent(chatId) ?? 'claude',
            text: mail.text,
            at: mail.at,
         },
         words
      );
   }

   // Unread mail for the caller, now or, with --wait, when it comes. VI: Thư chưa đọc, ngay hoặc khi tới.
   private check(caller: Caller, wait: boolean) {
      const key = keyOf(caller);
      const unread = this.saved.mail.filter(({ to, read }) => to === key && !read);
      if (unread.length || !wait) {
         for (const mail of unread) mail.read = true;
         if (unread.length) this.save();
         return Promise.resolve(unread);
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
