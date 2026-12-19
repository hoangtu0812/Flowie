// The app's side of the session daemon (daemon.ts): finds the running daemon through daemon.json, or
// starts one, says who it is with the token, then calls the daemon's methods and passes its events on
// to the pane. Terminals and chats look to the rest of the app as they did when they ran here.
// VI: Phía app của daemon phiên (daemon.ts): tìm daemon đang chạy qua daemon.json, hoặc mở daemon mới, xưng
// VI: danh bằng token, rồi gọi các method của daemon và chuyển sự kiện của nó tới pane. Với phần còn lại của
// VI: app, terminal và chat trông như khi chúng còn chạy ở đây.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { closeSync, openSync, readFileSync } from 'node:fs';
import { connect, type Socket } from 'node:net';
import { join } from 'node:path';
import { app, safeStorage } from 'electron';
import { writeWhole } from './ai/whole-file';
import type { ChatChange } from './ai/chat';
import { Problem } from './ai/git';
import type { SpawnOptions } from './ai/pty';
import type { AgentId, ChatAnswer, ChatAttachment, ChatOrder, ChatSnapshot, MobileStatus, AgentStatus, OpenedChat } from './ai/types';
import { daemonFile, PROTOCOL, type DaemonFile, type DaemonState } from './daemon';

type Message = Record<string, unknown> & { type: string };

// An event's order as the daemon wrote it, or undefined from a daemon that sends none.
// VI: Thứ tự của sự kiện như daemon ghi, hoặc undefined với daemon không gửi.
function orderOf(value: unknown): ChatOrder | undefined {
   const order = value as Partial<ChatOrder> | undefined;
   return typeof order?.epoch === 'string' && typeof order.seq === 'number' ? { epoch: order.epoch, seq: order.seq } : undefined;
}
type Waiting = { resolve: (value: unknown) => void; reject: (error: Error) => void };

const home = () => app.getPath('userData');

function readFile(): DaemonFile | undefined {
   try {
      return JSON.parse(readFileSync(daemonFile(home()), 'utf8')) as DaemonFile;
   } catch {
      return undefined;
   }
}

// The app's key to the daemon, kept sealed with safeStorage (DPAPI on Windows, the Keychain on macOS)
// outside daemon.json, which agents can read; plain, as "plain:<key>", only where sealing is missing.
// VI: Khoá của app với daemon, giữ dạng niêm bằng safeStorage (DPAPI trên Windows, Keychain trên macOS) ngoài
// VI: daemon.json, file agent đọc được; chỉ để dạng rõ "plain:<khoá>" ở nơi không niêm được.
const keyFile = () => join(home(), 'daemon-key');

function readKey() {
   try {
      const raw = readFileSync(keyFile());
      const text = raw.toString('utf8');
      return text.startsWith('plain:') ? text.slice(6) : safeStorage.decryptString(raw);
   } catch {
      return undefined;
   }
}

function newKey() {
   const key = randomBytes(32).toString('hex');
   writeWhole(
      keyFile(),
      safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(key) : `plain:${key}`
   );
   return key;
}

function startDaemon() {
   const flags = [`--flowie-daemon=${home()}`, `--user-data-dir=${join(home(), 'daemon')}`];
   // FLOWIE_DAEMON_LOG names a file for the daemon's stdout and stderr: the test runner sets it so a failed test
   // has the daemon's own output to read. Unset, as in every installed copy, the daemon prints nowhere.
   // VI: FLOWIE_DAEMON_LOG là file nhận stdout và stderr của daemon: bộ chạy test đặt nó để test hỏng có sẵn output
   // VI: của daemon mà đọc. Không đặt, như mọi bản đã cài, thì daemon không in ra đâu cả.
   const log = process.env.FLOWIE_DAEMON_LOG;
   const output = log ? openSync(log, 'a') : 'ignore';
   // Detached, so that it outlives the app; the key goes in the environment and the daemon drops it.
   // VI: Tách riêng để sống lâu hơn app; khoá đi qua biến môi trường và daemon xoá nó ngay.
   spawn(process.execPath, app.isPackaged ? flags : [app.getAppPath(), ...flags], {
      detached: true,
      stdio: ['ignore', output, output],
      windowsHide: true,
      env: { ...process.env, FLOWIE_DAEMON_KEY: newKey() },
   }).unref();
   // The daemon has its own copy of the file now. VI: Daemon đã có bản của riêng nó.
   if (typeof output === 'number') closeSync(output);
}

export class Daemon {
   private socket?: Socket;
   private linking?: Promise<void>;
   private stopped = false;
   private nextId = 1;
   private readonly waiting = new Map<number, Waiting>();
   state: DaemonState = { ptys: [], working: 0 };

   constructor(
      private readonly onEvent: (channel: string, values: unknown[], order?: ChatOrder) => void,
      private readonly onState: () => void,
      // Answers the daemon's questions about worktrees, which the app owns.
      // VI: Trả lời câu hỏi của daemon về worktree, thứ do app quản lý.
      private readonly onAsk: (method: string, args: unknown[]) => Promise<unknown> = () =>
         Promise.reject(new Error('Not answered here.'))
   ) {}

   // Says hello to the daemon in daemon.json; false when nobody answers or the token is refused.
   // VI: Chào daemon ghi trong daemon.json; false khi không ai trả lời hoặc token bị từ chối.
   private tryLink(file: DaemonFile) {
      return new Promise<{ version: string; protocol: number; state: DaemonState } | false>(
         (resolve) => {
            const socket = connect(file.pipe);
            let welcomed = false;
            let rest = '';
            const timer = setTimeout(() => socket.destroy(), 3000);
            socket.setEncoding('utf8');
            // A daemon from before the app had its own key knew one token for all.
            // VI: Daemon từ trước khi app có khoá riêng chỉ biết một token cho tất cả.
            const token = (file.protocol ?? 1) < 2 ? file.token : readKey();
            socket.on('connect', () =>
               socket.write(`${JSON.stringify({ type: 'hello', token: token ?? '', role: 'app' })}\n`)
            );
            socket.on('error', () => socket.destroy());
            socket.on('close', () => {
               clearTimeout(timer);
               if (!welcomed) return resolve(false);
               if (this.socket !== socket) return;
               // The daemon went away: what waited fails, and the next call links again.
               // VI: Daemon đã mất: việc đang chờ thì lỗi, và lần gọi sau sẽ kết nối lại.
               this.socket = undefined;
               this.linking = undefined;
               for (const [, wait] of this.waiting)
                  wait.reject(new Error('The session daemon stopped.'));
               this.waiting.clear();
               this.state = { ptys: [], working: 0 };
               this.onState();
            });
            socket.on('data', (chunk: string) => {
               rest += chunk;
               let end: number;
               while ((end = rest.indexOf('\n')) >= 0) {
                  const message = JSON.parse(rest.slice(0, end)) as Message;
                  rest = rest.slice(end + 1);
                  if (welcomed) this.heard(message);
                  else if (message.type === 'welcome') {
                     welcomed = true;
                     clearTimeout(timer);
                     this.socket = socket;
                     resolve({
                        version: String(message.version),
                        protocol: Number(message.protocol),
                        state: message.state as DaemonState,
                     });
                  }
               }
            });
         }
      );
   }

   private heard(message: Message) {
      if (message.type === 'event') {
         this.onEvent(String(message.channel), (message.values as unknown[]) ?? [], orderOf(message.order));
      } else if (message.type === 'state') {
         this.state = message.state as DaemonState;
         this.onState();
      } else if (message.type === 'ask') {
         const { id, method, args } = message;
         void this.onAsk(String(method), Array.isArray(args) ? args : []).then(
            (value) => this.answer({ type: 'answer', id, value: value ?? null }),
            (cause: unknown) =>
               this.answer({
                  type: 'answer',
                  id,
                  error:
                     cause instanceof Problem
                        ? { vi: cause.vi, en: cause.en }
                        : { message: String((cause as Error)?.message ?? cause) },
               })
         );
      } else if (message.type === 'result' || message.type === 'error') {
         const wait = this.waiting.get(Number(message.id));
         if (!wait) return;
         this.waiting.delete(Number(message.id));
         if (message.type === 'result') return wait.resolve(message.value);
         const error = (message.error ?? {}) as { vi?: string; en?: string; message?: string };
         wait.reject(
            error.vi && error.en
               ? new Problem(error.vi, error.en)
               : new Error(error.message || 'The session daemon refused.')
         );
      }
   }

   private async link() {
      const before = readFile();
      if (before) {
         const found = await this.tryLink(before);
         if (found) {
            const busy = found.state.ptys.some(({ alive }) => alive) || found.state.working > 0;
            // A daemon of another version is replaced when nothing runs in it; one with work is kept
            // while it speaks the same protocol, so an update never stops a running agent by itself.
            // VI: Daemon khác phiên bản được thay khi trong đó không có gì chạy; daemon đang có việc thì vẫn dùng
            // VI: nếu cùng giao thức, nên tự cập nhật không bao giờ tự dừng agent đang chạy.
            if (found.protocol === PROTOCOL && (busy || found.version === app.getVersion())) {
               this.state = found.state;
               this.onState();
               return;
            }
            const old = this.socket;
            void this.call('quit').catch(() => {});
            // Let go of the old daemon first, so its closing does not undo this link.
            // VI: Buông daemon cũ trước, để việc nó đóng không làm hỏng lần kết nối này.
            this.socket = undefined;
            old?.end();
            await new Promise((resolve) => setTimeout(resolve, 500));
         }
      }
      startDaemon();
      for (let turn = 0; turn < 150; turn += 1) {
         await new Promise((resolve) => setTimeout(resolve, 100));
         const file = readFile();
         if (!file || file.pid === before?.pid) continue;
         const found = await this.tryLink(file);
         if (found) {
            this.state = found.state;
            this.onState();
            return;
         }
      }
      throw new Problem('Không mở được daemon phiên.', 'The session daemon did not start.');
   }

   // Links once, and again after the daemon went away, but never after "Stop all and quit" (`quit`): a call the
   // pane still makes while the app closes would otherwise start a new daemon, which outlives the app.
   // VI: Kết nối một lần, và lại kết nối khi daemon đã mất, nhưng không bao giờ sau "Dừng hết và thoát" (`quit`): nếu
   // VI: không, lời gọi pane còn gửi trong lúc app đóng sẽ mở một daemon mới, sống lâu hơn app.
   ready() {
      if (this.stopped) return Promise.reject(new Problem('Daemon phiên đã dừng.', 'The session daemon was stopped.'));
      this.linking ??= this.link().catch((cause: unknown) => {
         this.linking = undefined;
         throw cause;
      });
      return this.linking;
   }

   async call<T = unknown>(method: string, ...args: unknown[]): Promise<T> {
      if (method !== 'quit') await this.ready();
      const socket = this.socket;
      if (!socket)
         throw new Problem('Daemon phiên không chạy.', 'The session daemon is not running.');
      const id = this.nextId++;
      return new Promise<T>((resolve, reject) => {
         this.waiting.set(id, { resolve: resolve as (value: unknown) => void, reject });
         socket.write(`${JSON.stringify({ type: 'call', id, method, args })}\n`);
      });
   }

   // A call whose answer nobody waits for, such as a key typed into a terminal.
   // VI: Lời gọi không ai chờ câu trả lời, như một phím gõ vào terminal.
   tell(method: string, ...args: unknown[]) {
      void this.call(method, ...args).catch(() => {});
   }

   private answer(message: object) {
      if (this.socket && !this.socket.destroyed) this.socket.write(`${JSON.stringify(message)}\n`);
   }

   running(worktreeId?: string) {
      return this.state.ptys.filter(
         (pty) => pty.alive && (!worktreeId || pty.worktreeId === worktreeId)
      );
   }

   // Stops every terminal and chat and the daemon itself. VI: Dừng mọi terminal, chat và chính daemon.
   async quit() {
      this.stopped = true;
      if (!this.socket) return;
      const socket = this.socket;
      const closed = new Promise<void>((resolve) => socket.once('close', () => resolve()));
      await this.call('quit').catch(() => {});
      await Promise.race([closed, new Promise((resolve) => setTimeout(resolve, 5000))]);
   }

   // The app leaves; the daemon goes on. VI: App rời đi; daemon vẫn chạy.
   // The pipe is closed at once: a half-closed pipe can hold Electron's exit while the daemon is busy.
   // VI: Đóng pipe ngay: pipe đóng một nửa có thể giữ Electron không thoát được khi daemon đang bận.
   disconnect() {
      const socket = this.socket;
      this.socket = undefined;
      socket?.destroy();
   }
}

// Reserves a worktree while git removes it (daemon.ts `worktree.reserve`), with the ticket of the `flowie worktree
// rm|prune` that asked, if any; `release` must follow. A daemon from before reservations only stops the
// worktree's sessions, as before, and is never trusted with the merged cleanup (`idleOnly`).
// VI: Giữ chỗ một worktree để xoá (`worktree.reserve` trong daemon.ts), kèm vé của lệnh `flowie worktree rm|prune` đã yêu cầu,
// VI: nếu có; sau đó phải `release`. Daemon từ trước khi có giữ chỗ chỉ dừng các phiên của worktree, như trước, và không bao
// VI: giờ được tin cho việc dọn worktree đã merge (`idleOnly`).
export async function reserveWorktree(daemon: Daemon, worktreeId: string, idleOnly: boolean, ticket?: string) {
   try {
      await daemon.call('worktree.reserve', worktreeId, ticket ?? null, idleOnly);
   } catch (error) {
      if (idleOnly || !/Unknown method/.test((error as Error).message)) throw error;
      await daemon.call('pty.killWorktree', worktreeId, ticket);
   }
}

// The terminals and chats as the pane's IPC handlers use them. VI: Terminal và chat như các handler IPC của pane dùng.
export function terminalsOf(daemon: Daemon) {
   return {
      spawn: (options: SpawnOptions) =>
         daemon.call<{ id: string; replay: string; reattached: boolean }>('pty.spawn', options),
      write: (id: string, data: unknown) => daemon.tell('pty.write', id, data),
      resize: (id: string, cols: unknown, rows: unknown) =>
         daemon.tell('pty.resize', id, cols, rows),
      read: (id: string, count: unknown) => daemon.tell('pty.read', id, count),
      kill: (id: string) => daemon.call('pty.kill', id),
      agents: () => daemon.call<AgentStatus[]>('pty.agents'),
      adopt: (ptyId: string, chatId: string) =>
         daemon.call<{ agent: AgentId; worktreeId: string }>('pty.adopt', ptyId, chatId),
      reserve: (worktreeId: string, idleOnly: boolean) => reserveWorktree(daemon, worktreeId, idleOnly),
      release: (worktreeId: string) => daemon.call('worktree.release', worktreeId).catch(() => {}),
      // The given worktrees a worker still runs in (daemon.ts `busyIn`). VI: Các worktree đã cho mà worker còn chạy trong đó.
      busy: (worktreeIds: string[]) => daemon.call<string[]>('worktree.busy', worktreeIds),
      running: (worktreeId?: string) => daemon.running(worktreeId),
   };
}

export function chatsOf(daemon: Daemon) {
   return {
      open: (chatId: string, worktreeId: string, agent: AgentId, folder?: string) =>
         daemon.call<OpenedChat>('chat.open', chatId, worktreeId, agent, folder),
      message: (chatId: string, text: string, attachments: ChatAttachment[] = []) =>
         daemon.call('chat.message', chatId, text, attachments),
      unqueue: (chatId: string, id: string, sendNow: boolean) =>
         daemon.call('chat.unqueue', chatId, id, sendNow),
      answer: (chatId: string, approvalId: string, answer: ChatAnswer) =>
         daemon.call('chat.answer', chatId, approvalId, answer),
      stop: (chatId: string) => daemon.call('chat.stop', chatId),
      configure: (chatId: string, change: ChatChange) =>
         daemon.call('chat.configure', chatId, change),
      adopt: (chatId: string, worktreeId: string, agent: AgentId, sessionId: string | undefined, records: unknown[], note: string) =>
         daemon.call<ChatSnapshot>('chat.adopt', chatId, worktreeId, agent, sessionId ?? null, records, note),
      forkCommand: (chatId: string) =>
         daemon.call<{ agent: AgentId; command: string }>('chat.forkCommand', chatId),
      close: (chatId: string) => daemon.call('chat.close', chatId),
      working: () => daemon.state.working,
   };
}

export type Terminals = ReturnType<typeof terminalsOf>;
export type PaneChats = ReturnType<typeof chatsOf>;

// Phone pairing as the pane uses it. VI: Ghép đôi điện thoại như pane dùng.
export function mobileOf(daemon: Daemon) {
   return {
      status: () => daemon.call<MobileStatus>('mobile.status'),
      enable: (on: boolean) => daemon.call<MobileStatus>('mobile.enable', on),
      offer: (tailscale?: boolean) =>
         daemon.call<{ url: string; qr: string; expires: number }>('mobile.offer', tailscale ?? null),
      revoke: (deviceId: string) => daemon.call<MobileStatus>('mobile.revoke', deviceId),
   };
}

export type PaneMobile = ReturnType<typeof mobileOf>;

// The bot and automation methods the pane may call. VI: Các method bot và automation pane được gọi.
export const BOT_METHODS = new Set([
   'bots.list',
   'bots.create',
   'bots.models',
   'bots.templates',
   'bots.importable',
   'bots.update',
   'bots.remove',
   'bots.newChat',
   'bots.closeChat',
   'bots.answer',
   'bots.setItemStatus',
   'bots.answerQuestions',
   'bots.comment',
   'bots.startSuggestion',
   'bots.dismissSuggestion',
   'bots.lookNow',
   'bots.tidyNow',
   'bots.undoMemory',
   'bots.readDoc',
   'bots.writeDoc',
   'automations.list',
   'automations.create',
   'automations.update',
   'automations.remove',
   'automations.run',
   // AI Workspace's themes, for Settings › Appearance. VI: Theme của AI Workspace, cho Settings › Giao diện.
   'themes.list',
   'themes.active',
   'themes.save',
   'themes.apply',
   'themes.reset',
   'themes.remove',
   // The workers the CLI started, for the sidebar under the chat that started them. VI: Các worker CLI đã mở, hiện ở sidebar dưới chat đã mở chúng.
   'orch.workers',
]);
export function botsOf(daemon: Daemon) {
   return {
      call: (method: string, args: unknown[]) => {
         if (!BOT_METHODS.has(method)) return Promise.reject(new Error('Unknown method.'));
         return daemon.call(method, ...args);
      },
   };
}
export type PaneBots = ReturnType<typeof botsOf>;
