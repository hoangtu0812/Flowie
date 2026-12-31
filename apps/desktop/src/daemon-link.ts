// The app's side of the session daemon (daemon.ts): finds the running daemon through daemon.json, or
// starts one, says who it is with the token, then calls the daemon's methods and passes its events on
// to the pane. Terminals and chats look to the rest of the app as they did when they ran here.
// VI: Phía app của daemon phiên (daemon.ts): tìm daemon đang chạy qua daemon.json, hoặc mở daemon mới, xưng
// VI: danh bằng token, rồi gọi các method của daemon và chuyển sự kiện của nó tới pane. Với phần còn lại của
// VI: app, terminal và chat trông như khi chúng còn chạy ở đây.
import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { closeSync, openSync, readFileSync } from 'node:fs';
import { connect, type Socket } from 'node:net';
import { join } from 'node:path';
import { app, safeStorage } from 'electron';
import { writeWhole } from './ai/whole-file';
import type { ChatChange } from './ai/chat';
import { Problem } from './ai/git';
import type { BrowserAccess } from './ai/local-page';
import { currentEvent, currentRecord, keepsAutomations, OLD_METHODS, oldTalk } from './ai/old-bots';
import type { Spawned, SpawnOptions } from './ai/pty';
import type { Sessions } from './ai/processes';
import type { AgentId, ChatAnswer, ChatAttachment, ChatMove, ChatOrder, ChatSnapshot, ChatTask, MobileStatus, MoveDone, MoveLook, AgentStatus, OpenedChat, Spent } from './ai/types';
import { recordCrash } from './crash-log';
import { daemonFile, gone, holderOf, PROTOCOL, type DaemonFile, type DaemonState } from './daemon-file';

type Message = Record<string, unknown> & { type: string };

// An event's order as the daemon wrote it, or undefined from a daemon that sends none.
// VI: Thứ tự của sự kiện như daemon ghi, hoặc undefined với daemon không gửi.
function orderOf(value: unknown): ChatOrder | undefined {
   const order = value as Partial<ChatOrder> | undefined;
   return typeof order?.epoch === 'string' && typeof order.seq === 'number' ? { epoch: order.epoch, seq: order.seq } : undefined;
}
// The port a debugger may enter by, when the app was started with one: a page there would control the app, so the daemon keeps phones from it.
// With 0 the system picks the port, and Chromium writes it to a file of the profile.
// VI: Cổng mà trình gỡ lỗi vào được, khi app được mở kèm cổng đó: ai vào được là điều khiển được app, nên daemon không cho điện thoại tới. Giá trị 0
// VI: là để hệ thống chọn cổng, và Chromium ghi số đó vào một file của profile.
function debugPort() {
   if (!app.commandLine.hasSwitch('remote-debugging-port')) return undefined;
   const given = Number(app.commandLine.getSwitchValue('remote-debugging-port'));
   if (given) return given;
   try {
      return Number(readFileSync(join(home(), 'DevToolsActivePort'), 'utf8').split('\n')[0]) || undefined;
   } catch {
      return undefined;
   }
}

type Waiting = { resolve: (value: unknown) => void; reject: (error: Error) => void };

const home = () => app.getPath('userData');
// While a call waits and the daemon has said nothing for this long, it is asked for a sign of life; without one, it
// counts as gone. A long call to a daemon that lives is left to finish.
// VI: Khi có lời gọi đang chờ mà daemon im lặng chừng này, nó được hỏi xem còn sống không; không thấy gì thì coi như đã mất.
// VI: Lời gọi dài tới daemon còn sống thì được chờ tới khi xong.
const SILENT = Number(process.env.FLOWIE_DAEMON_SILENT_MS) || 30_000;

// How long a new daemon may take to say where it listens. One whose process still runs gets four times that: a busy
// computer can need longer, and giving up would leave the chat that asked for it closed.
// VI: Daemon mới được bao lâu để báo nơi nó nghe. Tiến trình còn chạy thì được gấp bốn: máy bận có thể cần lâu hơn, mà bỏ
// VI: cuộc thì chat đã cần nó sẽ không mở được.
const START = Number(process.env.FLOWIE_DAEMON_START_MS) || 15_000;
// One whose process ended first is started again, this many starts in all, with a pause for what stopped it to pass. That is
// safe: only one daemon gets the profile (`claim`), and an ended one holds nothing.
// VI: Daemon có tiến trình kết thúc trước đó thì được mở lại, tổng cộng chừng này lần, có nghỉ một chút để nguyên nhân qua đi.
// VI: Việc này an toàn: chỉ một daemon giữ được profile (`claim`), và daemon đã kết thúc không giữ gì.
const STARTS = 3;
const START_AGAIN = 1000;
// A daemon that ends again this soon after it was started again is not started at once. VI: Daemon lại kết thúc sớm hơn mức này sau khi được mở lại thì không được mở ngay.
const AGAIN = Number(process.env.FLOWIE_DAEMON_AGAIN_MS) || 60_000;
// Windows' own codes are known by their hexadecimal form, as 0xC0000142. VI: Mã của Windows được biết theo dạng thập lục phân, như 0xC0000142.
const codeOf = ({ exitCode, signalCode }: ChildProcess) => signalCode ?? (Number(exitCode) > 0xffff ? `0x${exitCode!.toString(16).toUpperCase()}` : String(exitCode));

function readFile(): DaemonFile | undefined {
   try {
      return JSON.parse(readFileSync(daemonFile(home()), 'utf8')) as DaemonFile;
   } catch {
      return undefined;
   }
}

// The app's key to the daemon, kept sealed with safeStorage (DPAPI on Windows, the Keychain on macOS)
// outside daemon.json, which agents can read. Only an older version wrote it plain, as "plain:<key>".
// Always the async calls: on macOS the Keychain may first ask the person, and the others hold the whole
// app, window included, until the answer (DTD-1881).
// VI: Khoá của app với daemon, giữ dạng niêm bằng safeStorage (DPAPI trên Windows, Keychain trên macOS) ngoài
// VI: daemon.json, file agent đọc được. Chỉ bản cũ mới ghi dạng rõ "plain:<khoá>". Luôn dùng các hàm async: trên macOS,
// VI: Keychain có thể hỏi người dùng trước, và các hàm kia giữ cả app, kể cả cửa sổ, tới khi có câu trả lời (DTD-1881).
const keyFile = () => join(home(), 'daemon-key');
// The Keychain answers at once unless it asks the person. VI: Keychain trả lời ngay, trừ khi nó đang hỏi người dùng.
const ASKING = 1000;

function startDaemon(key: string) {
   const flags = [`--flowie-daemon=${home()}`, `--user-data-dir=${join(home(), 'daemon')}`];
   // FLOWIE_DAEMON_LOG names a file for the daemon's stdout and stderr: the test runner sets it so a failed test
   // has the daemon's own output to read. Unset, as in every installed copy, the daemon prints nowhere.
   // VI: FLOWIE_DAEMON_LOG là file nhận stdout và stderr của daemon: bộ chạy test đặt nó để test hỏng có sẵn output
   // VI: của daemon mà đọc. Không đặt, như mọi bản đã cài, thì daemon không in ra đâu cả.
   const log = process.env.FLOWIE_DAEMON_LOG;
   const output = log ? openSync(log, 'a') : 'ignore';
   // Detached, so that it outlives the app; the key goes in the environment and the daemon drops it.
   // VI: Tách riêng để sống lâu hơn app; khoá đi qua biến môi trường và daemon xoá nó ngay.
   const started = spawn(process.execPath, app.isPackaged ? flags : [app.getAppPath(), ...flags], {
      detached: true,
      stdio: ['ignore', output, output],
      windowsHide: true,
      env: { ...process.env, FLOWIE_DAEMON_KEY: key },
   });
   started.unref();
   // A process that could not be made at all has an exit code below zero, which `find` reads. VI: Tiến trình không tạo được thì có exit code âm, `find` đọc nó.
   started.on('error', (cause) => console.error('[daemon-link] not started:', cause));
   // The daemon has its own copy of the file now. VI: Daemon đã có bản của riêng nó.
   if (typeof output === 'number') closeSync(output);
   return started;
}

export class Daemon {
   private socket?: Socket;
   private linking?: Promise<void>;
   private stopped = false;
   private nextId = 1;
   private readonly waiting = new Map<number, Waiting>();
   private linked = false;
   // The chats this app has open, as it opened them. VI: Các chat app này đang mở, đúng như lúc nó mở.
   private readonly chats = new Map<unknown, unknown[]>();
   // The last event heard, to see that one is missing. VI: Sự kiện nghe được cuối cùng, để thấy khi thiếu một cái.
   private last?: ChatOrder;
   private heardAt = 0;
   private askedAt?: number;
   private pulse?: NodeJS.Timeout;
   // The process this app is linked to, and the one it lost while something ran in it.
   // VI: Tiến trình app đang kết nối, và tiến trình đã mất khi trong đó còn thứ đang chạy.
   private pid?: number;
   private lost?: number;
   private triedAt = 0;
   private postponed = false;
   // The key of the daemon this app started or linked to. VI: Khoá của daemon mà app này đã mở hoặc đã kết nối.
   private key?: string;
   // The key could not be read, so the daemon that runs cannot be reached. VI: Không đọc được khoá nên không tới được daemon đang chạy.
   private refused = false;
   // The key is not on disk (yet), so the next start of the app could not reach this daemon.
   // VI: Khoá chưa có trên đĩa, nên lần mở app sau sẽ không tới được daemon này.
   unsaved = false;
   state: DaemonState = { ptys: [], working: 0 };

   constructor(
      private readonly onEvent: (channel: string, values: unknown[], order?: ChatOrder) => void,
      // Answers the daemon's questions about worktrees, which the app owns.
      // VI: Trả lời câu hỏi của daemon về worktree, thứ do app quản lý.
      private readonly onAsk: (method: string, args: unknown[]) => Promise<unknown> = () =>
         Promise.reject(new Error('Not answered here.')),
      private readonly onKeychain: (state: 'asking' | 'refused' | 'done') => void = () => {}
   ) {}

   private async keychain<T>(work: Promise<T>) {
      const slow = setTimeout(() => this.onKeychain('asking'), ASKING);
      try {
         const value = await work;
         this.onKeychain('done');
         return value;
      } catch (cause) {
         this.onKeychain('refused');
         throw cause;
      } finally {
         clearTimeout(slow);
      }
   }

   private async readKey() {
      if (this.key) return this.key;
      this.refused = false;
      try {
         const raw = readFileSync(keyFile());
         const text = raw.toString('utf8');
         const key = text.startsWith('plain:')
            ? text.slice(6)
            : (await this.keychain(safeStorage.decryptStringAsync(raw))).result;
         // A late answer does not replace the key of a daemon started meanwhile. VI: Câu trả lời muộn không thay khoá của daemon mở trong lúc chờ.
         this.key ??= key;
      } catch (cause) {
         this.refused = !this.key && (cause as NodeJS.ErrnoException).code !== 'ENOENT';
      }
      return this.key;
   }

   // The daemon gets its key at once; sealing it waits for nobody. A key the person does not let Flowie seal
   // stays in memory and is never written plain, where agents could read it.
   // VI: Daemon nhận khoá ngay; việc niêm không bắt ai chờ. Khoá mà người dùng không cho niêm thì chỉ ở trong bộ nhớ, không
   // VI: bao giờ ghi dạng rõ vì agent đọc được.
   private start() {
      const key = randomBytes(32).toString('hex');
      this.key = key;
      this.refused = false;
      this.unsaved = true;
      const started = startDaemon(key);
      void this.keychain(safeStorage.encryptStringAsync(key))
         .then((sealed) => {
            if (this.key !== key) return;
            writeWhole(keyFile(), sealed);
            this.unsaved = false;
         })
         .catch((cause: unknown) => console.error('[daemon-link] key not kept:', cause));
      return started;
   }

   // Says hello to the daemon in daemon.json; false when nobody answers or the token is refused.
   // VI: Chào daemon ghi trong daemon.json; false khi không ai trả lời hoặc token bị từ chối.
   private tryLink(file: DaemonFile) {
      return new Promise<{ version: string; protocol: number; state: DaemonState } | false>(
         (resolve) => {
            const socket = connect(file.pipe);
            let welcomed = false;
            let rest = '';
            let timer = setTimeout(() => socket.destroy(), 3000);
            socket.setEncoding('utf8');
            // A daemon from before the app had its own key knew one token for all.
            // VI: Daemon từ trước khi app có khoá riêng chỉ biết một token cho tất cả.
            // The key is read only for a daemon that is there, and the person may take their time to allow it.
            // VI: Khoá chỉ được đọc khi có daemon ở đó, và người dùng có thể mất một lúc mới cho phép.
            socket.on('connect', async () => {
               clearTimeout(timer);
               const token = (file.protocol ?? 1) < 2 ? file.token : await this.readKey();
               if (socket.destroyed) return;
               timer = setTimeout(() => socket.destroy(), 3000);
               socket.write(`${JSON.stringify({ type: 'hello', token: token ?? '', role: 'app', debugPort: debugPort() })}\n`);
            });
            socket.on('error', () => socket.destroy());
            socket.on('close', () => {
               clearTimeout(timer);
               if (!welcomed) return resolve(false);
               if (this.socket !== socket) return;
               // The daemon went away: what waited fails, and it is linked to again at once.
               // VI: Daemon đã mất: việc đang chờ thì lỗi, và kết nối lại ngay.
               if (!this.stopped) recordCrash(home(), 'sessions', app.getVersion(), { gone: 'connection closed' });
               this.socket = undefined;
               this.linking = undefined;
               clearInterval(this.pulse);
               this.pulse = undefined;
               for (const [, wait] of this.waiting)
                  wait.reject(new Error('The session daemon stopped.'));
               this.waiting.clear();
               if (this.running().length || this.state.working) this.lost = this.pid;
               this.state = { ptys: [], working: 0 };
               this.linkAgain();
            });
            socket.on('data', (chunk: string) => {
               this.heardAt = Date.now();
               this.askedAt = undefined;
               rest += chunk;
               let end: number;
               while ((end = rest.indexOf('\n')) >= 0) {
                  const line = rest.slice(0, end);
                  rest = rest.slice(end + 1);
                  let message: Message;
                  try {
                     message = JSON.parse(line) as Message;
                  } catch {
                     // What it said is lost; the gap in the order shows if it was an event. VI: Mất câu đó; nếu là sự kiện thì chỗ thiếu trong thứ tự sẽ cho thấy.
                     continue;
                  }
                  if (welcomed) this.heard(message);
                  else if (message.type === 'welcome') {
                     welcomed = true;
                     clearTimeout(timer);
                     this.socket = socket;
                     this.pid = file.pid;
                     this.last = undefined;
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
         const order = orderOf(message.order);
         const missed = !!order && !!this.last && order.seq !== this.last.seq + 1;
         if (order) this.last = order;
         this.onEvent(currentEvent(String(message.channel)), ((message.values as unknown[]) ?? []).map(currentRecord), order);
         if (missed) this.resync();
      } else if (message.type === 'resync') {
         this.last = undefined;
         this.resync();
      } else if (message.type === 'state') {
         this.state = message.state as DaemonState;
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

   // Events were missed: the pane reads what it shows again; `relinked` after another link, perhaps to another daemon.
   // VI: Có sự kiện bị lỡ: pane đọc lại những gì nó đang hiện; `relinked` khi đã kết nối lại, có thể tới daemon khác.
   private resync(relinked = false) {
      this.onEvent('ai:resync', [relinked]);
   }

   // Waiting for the next call would leave the window showing work that is over, for as long as nothing is pressed. When it ends
   // again within a minute the window is told at once, and it is started when the minute is over or with the next call; if that one
   // ends as soon, only with the next call, so a daemon that cannot stay up is not started for ever.
   // VI: Nếu chờ lời gọi kế tiếp thì cửa sổ vẫn hiện việc đã chết, chừng nào chưa ai bấm gì. Daemon lại chết trong vòng một phút thì cửa
   // VI: sổ được báo ngay, và daemon được mở khi hết phút đó hoặc khi có lời gọi kế tiếp; nếu lần đó cũng chết sớm như vậy thì chỉ còn
   // VI: chờ lời gọi kế tiếp, để daemon không sống nổi không bị mở lại mãi.
   private linkAgain(postponed = false) {
      if (this.stopped || this.linking) return;
      const wait = this.triedAt + AGAIN - Date.now();
      if (wait > 0) {
         const more = !this.postponed;
         this.postponed = true;
         if (more) setTimeout(() => this.linkAgain(true), wait).unref();
         void this.tellLost(more);
         return;
      }
      this.postponed = postponed;
      this.triedAt = Date.now();
      void this.ready().catch((cause: unknown) => {
         if (this.lost === undefined || this.stopped) return;
         const { vi, en } = cause instanceof Problem ? cause : { vi: String(cause), en: String(cause) };
         this.onEvent('ai:sessions-gone', [{ vi, en }]);
      });
   }

   // Only once the process is gone: a link that broke by itself leaves everything running.
   // VI: Chỉ báo khi tiến trình đã mất hẳn: kết nối tự đứt thì mọi thứ vẫn còn chạy.
   private async tellLost(more: boolean) {
      const { lost } = this;
      if (lost === undefined || !(await gone(lost)) || this.linking || this.stopped) return;
      this.onEvent('ai:sessions-gone', [
         more
            ? { vi: 'Chúng dừng hai lần trong một phút. Flowie sẽ mở phiên mới trong vòng một phút, hoặc ngay khi bạn làm gì đó.', en: 'They stopped twice within a minute. Flowie opens new ones within a minute, or as soon as you do something.' }
            : { vi: 'Chúng liên tục tự dừng. Flowie sẽ mở phiên mới khi bạn làm gì đó.', en: 'They keep stopping. Flowie opens new ones as soon as you do something.' },
      ]);
   }

   private async link() {
      const again = this.linked;
      await this.find();
      this.linked = true;
      if (!again) return;
      // Another process has none of what ran in the one before; the same one, linked to again, still has it all. Told before any chat
      // is open in it, whose first state, at rest, would read as the end of a turn that was cut off.
      // VI: Tiến trình khác không có gì của tiến trình trước; còn vẫn tiến trình đó, chỉ kết nối lại, thì vẫn giữ đủ. Báo trước khi mở chat
      // VI: nào trong đó, vì trạng thái đầu tiên của chat là đang nghỉ và sẽ bị đọc như lượt bị ngắt đã xong.
      if (this.lost !== undefined && this.lost !== this.pid) this.onEvent('ai:sessions-gone', []);
      this.lost = undefined;
      // Opened first, so a message on its way to one finds it. VI: Mở lại trước, để tin nhắn đang chờ gửi tới chat thấy nó.
      await Promise.all([...this.chats.values()].map((args) => this.request('chat.open', args).catch(() => {})));
      this.resync(true);
   }

   private async find() {
      // One left by a link that was refused below. VI: Kết nối còn lại từ lần bị từ chối ở dưới.
      this.disconnect();
      let quitting: number | undefined;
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
               return;
            }
            if (busy) {
               // Kept, so "Stop all and quit" still reaches it. VI: Giữ kết nối, để "Dừng hết và thoát" vẫn tới được nó.
               this.state = found.state;
               throw new Problem(
                  'Phiên bản Flowie khác còn đang chạy terminal hoặc agent. Đợi chúng xong rồi thử lại, hoặc thoát Flowie và chọn dừng hết.',
                  'Another version of Flowie still runs terminals or agents. Wait for them and try again, or quit Flowie and choose to stop them all.'
               );
            }
            const old = this.socket;
            void this.call('quit').catch(() => {});
            // Let go of the old daemon first, so its closing does not undo this link.
            // VI: Buông daemon cũ trước, để việc nó đóng không làm hỏng lần kết nối này.
            this.socket = undefined;
            old?.end();
            quitting = before.pid;
         }
      }
      // The old daemon must be gone before a new one reads the profile. One too busy to say hello gets another chance.
      // VI: Daemon cũ phải mất hẳn trước khi daemon mới đọc profile. Daemon bận tới mức chưa kịp chào được thử thêm lần nữa.
      const holder = (await holderOf(home())) ?? quitting;
      if (holder && !(await gone(holder))) {
         const file = readFile();
         const found = file && (await this.tryLink(file));
         if (found && found.protocol === PROTOCOL) {
            this.state = found.state;
            return;
         }
         if (this.refused) {
            throw new Problem(
               'Hệ thống chưa cho Flowie đọc khoá của mình (Flowie Safe Storage) nên chưa nối lại được với các phiên đang chạy. Thoát Flowie rồi mở lại và chọn cho phép.',
               'The system did not let Flowie read its key (Flowie Safe Storage), so it cannot reach the sessions that still run. Quit Flowie, open it again and choose to allow it.'
            );
         }
         throw new Problem(
            `Daemon phiên cũ (tiến trình ${holder}) còn chạy nhưng không trả lời. Đợi một chút rồi thử lại; nếu vẫn vậy, hãy kết thúc tiến trình đó hoặc khởi động lại máy.`,
            `The old session daemon (process ${holder}) still runs but does not answer. Wait a moment and try again; if it stays so, end that process or restart the computer.`
         );
      }
      let started = this.start();
      let starts = 1;
      const since = Date.now();
      while (Date.now() - since < 4 * START) {
         await new Promise((resolve) => setTimeout(resolve, 100));
         // Read before the file, so a daemon that wrote it and then ended is still tried. VI: Đọc trước file, để daemon đã ghi file rồi mới kết thúc vẫn được thử.
         const ended = started.exitCode !== null || started.signalCode !== null;
         const file = readFile();
         const found = file && file.pid !== before?.pid && (await this.tryLink(file));
         if (found) {
            this.state = found.state;
            return;
         }
         if (!ended) continue;
         const code = codeOf(started);
         console.error(`[daemon-link] the daemon ended before it answered, code ${code}, start ${starts} of ${STARTS}`);
         recordCrash(home(), 'sessions', app.getVersion(), { gone: `ended before it answered, code ${code}` });
         if (starts === STARTS) {
            throw new Problem(
               `Không mở được daemon phiên. Tiến trình của nó tự kết thúc ${STARTS} lần (mã ${code}).`,
               `The session daemon did not start. Its process ended by itself ${STARTS} times (code ${code}).`
            );
         }
         await new Promise((resolve) => setTimeout(resolve, START_AGAIN));
         if (this.stopped) throw new Problem('Daemon phiên đã dừng.', 'The session daemon was stopped.');
         // With the same key, which may be sealed already. VI: Dùng lại khoá cũ, có thể đã được niêm.
         started = startDaemon(this.key!);
         starts += 1;
      }
      throw new Problem(
         `Không mở được daemon phiên. Tiến trình của nó còn chạy nhưng chưa trả lời sau ${(4 * START) / 1000} giây.`,
         `The session daemon did not start. Its process runs but has not answered after ${(4 * START) / 1000} seconds.`
      );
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
      const value = await this.request<T>(method, args);
      if (method === 'chat.open') this.chats.set(args[0], args);
      if (method === 'chat.close') this.chats.delete(args[0]);
      return value;
   }

   private async request<T>(method: string, args: unknown[]): Promise<T> {
      const socket = this.socket;
      if (!socket)
         throw new Problem('Daemon phiên không chạy.', 'The session daemon is not running.');
      const id = this.nextId++;
      return new Promise<T>((resolve, reject) => {
         this.waiting.set(id, { resolve: resolve as (value: unknown) => void, reject });
         socket.write(`${JSON.stringify({ type: 'call', id, method, args })}\n`);
         if (this.pulse) return;
         this.heardAt = Date.now();
         this.pulse = setInterval(() => this.listen(), SILENT / 6);
         this.pulse.unref();
      });
   }

   // Every daemon answers a call it does not know, so that is the sign of life asked for.
   // VI: Daemon nào cũng trả lời lời gọi nó không biết, nên đó là dấu hiệu sống được hỏi.
   private listen() {
      if (!this.waiting.size) {
         clearInterval(this.pulse);
         this.pulse = undefined;
      } else if (this.askedAt) {
         if (Date.now() - this.askedAt > SILENT / 3) this.socket?.destroy();
      } else if (Date.now() - this.heardAt > SILENT) {
         this.askedAt = Date.now();
         this.socket?.write(`${JSON.stringify({ type: 'call', id: 0, method: 'ping', args: [] })}\n`);
      }
   }

   // A call whose answer nobody waits for, such as a key typed into a terminal.
   // VI: Lời gọi không ai chờ câu trả lời, như một phím gõ vào terminal.
   tell(method: string, ...args: unknown[]) {
      void this.call(method, ...args).catch(() => {});
   }

   private answer(message: object) {
      if (this.socket && !this.socket.destroyed) this.socket.write(`${JSON.stringify(message)}\n`);
   }

   // An older daemon keeps its running agents and terminals, and serves them as before. What it would save wrongly, since it reads
   // the same files another way, is refused here and works once a daemon of this version has taken its place.
   // VI: Daemon cũ giữ các agent và terminal đang chạy, và phục vụ chúng như trước. Việc nào nó sẽ lưu sai, vì nó đọc cùng những
   // VI: file đó theo cách khác, thì bị từ chối ở đây, và làm được khi daemon của phiên bản này đã thay nó.
   // `kept` says what is not lost by it. VI: `kept` cho biết điều gì không bị mất.
   async keepsAutomations(kept = { vi: '', en: '' }) {
      await this.ready();
      if (keepsAutomations(this.state)) return;
      throw new Problem(
         'Agent hoặc terminal của bản Flowie trước vẫn đang chạy. Khi chúng đã xong thì thoát Flowie, hoặc chọn dừng hết khi thoát, rồi mở lại để dùng phần này.' + kept.vi,
         'Agents or terminals of the previous Flowie version still run. Quit Flowie once they have ended, or choose to stop them as you quit, then open it again to use this.' + kept.en
      );
   }

   // Agents in the middle of a turn, for an update that waits for them. While the link is down nobody knows, so one is
   // assumed. VI: Các agent đang giữa lượt, cho bản cập nhật chờ chúng. Khi mất kết nối thì không ai biết, nên coi như còn một.
   inTurn() {
      if (!this.socket) return 1;
      const { working, inTerminals = 0, askingInTerminals = 0 } = this.state;
      return working + inTerminals + askingInTerminals;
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
         daemon.call<Spawned>('pty.spawn', options),
      write: (id: string, data: unknown) => daemon.tell('pty.write', id, data),
      resize: (id: string, cols: unknown, rows: unknown) =>
         daemon.tell('pty.resize', id, cols, rows),
      takeBack: (id: string) => daemon.tell('pty.takeBack', id),
      read: (id: string, count: unknown) => daemon.tell('pty.read', id, count),
      kill: (id: string) => daemon.call('pty.kill', id),
      move: (id: string, worktreeId: string) => daemon.call('pty.move', id, worktreeId),
      agents: () => daemon.call<AgentStatus[]>('pty.agents'),
      dropTask: (id: string) => daemon.call('pty.dropTask', id),
      processes: () => daemon.call<Sessions>('sessions.processes'),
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
      open: async (chatId: string, worktreeId: string, agent: AgentId, folder?: string) => {
         if (oldTalk(home(), chatId)) await daemon.keepsAutomations({ vi: ' Group chat này không mất gì.', en: ' Nothing in this group chat is lost.' });
         const opened = await daemon.call<OpenedChat>('chat.open', chatId, worktreeId, agent, folder);
         return { ...opened, records: opened.records.map(currentRecord) };
      },
      message: (chatId: string, text: string, attachments: ChatAttachment[] = [], now = false, task?: string) =>
         daemon.call('chat.message', chatId, text, attachments, [], now, task),
      tasks: (chatIds: string[]) => daemon.call<Record<string, ChatTask[]>>('chat.tasks', chatIds),
      moveLook: (chatId: string) => daemon.call<MoveLook>('chat.moveLook', chatId),
      move: (chatId: string, move: ChatMove, now: boolean) => daemon.call<MoveDone>('chat.move', chatId, move, now),
      moveCancel: (chatId: string) => daemon.call<void>('chat.moveCancel', chatId),
      moveUndo: (chatId: string) => daemon.call<void>('chat.moveUndo', chatId),
      moveRetry: (chatId: string) => daemon.call<void>('chat.moveRetry', chatId),
      dropTask: (chatId: string, worktreeId: string, agent: AgentId, task: string) => daemon.call<void>('chat.dropTask', chatId, worktreeId, agent, task),
      unqueue: (chatId: string, id: string, sendNow: boolean) =>
         daemon.call<boolean | undefined>('chat.unqueue', chatId, id, sendNow),
      answer: (chatId: string, approvalId: string, answer: ChatAnswer) =>
         daemon.call('chat.answer', chatId, approvalId, answer),
      stop: (chatId: string) => daemon.call('chat.stop', chatId),
      browserAccess: () => daemon.call<BrowserAccess[]>('browser.access'),
      stopBrowser: (chatId: string) => daemon.call('browser.stop', chatId),
      configure: (chatId: string, change: ChatChange) =>
         daemon.call('chat.configure', chatId, change),
      adopt: (chatId: string, worktreeId: string, agent: AgentId, sessionId: string | undefined, records: unknown[], note: string) =>
         daemon.call<ChatSnapshot>('chat.adopt', chatId, worktreeId, agent, sessionId ?? null, records, note),
      forkCommand: (chatId: string) =>
         daemon.call<{ agent: AgentId; command: string }>('chat.forkCommand', chatId),
      spentIn: (chatId: string) => daemon.call<Spent & { chats: number }>('chat.spentIn', chatId),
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
      allowPush: (on: boolean) => daemon.call<MobileStatus>('mobile.allowPush', on),
      allowDeploy: (on: boolean) => daemon.call<MobileStatus>('mobile.allowDeploy', on),
      allowStop: (on: boolean) => daemon.call<MobileStatus>('mobile.allowStop', on),
      allowPages: (on: boolean) => daemon.call<MobileStatus>('mobile.allowPages', on),
      forbidPage: (deviceId: string, port: number) => daemon.call<MobileStatus>('mobile.forbidPage', deviceId, port),
   };
}

export type PaneMobile = ReturnType<typeof mobileOf>;

// The daemon's own methods the pane may call, beside chats, terminals and phones. VI: Các method riêng của daemon mà pane được gọi, ngoài chat, terminal và điện thoại.
const PANE_METHODS = new Set([
   'agents.models',
   'automations.list',
   'automations.damaged',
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
   // The person gives a worker out, messages it or stops it, as the chat it belongs to. VI: Người dùng giao việc cho worker, nhắn hay dừng nó, với tư cách chat mà nó thuộc về.
   'orch.person',
   // Runs of flows (DTD-2281). VI: Các lần chạy quy trình (DTD-2281).
   'flow.list',
   'flow.saved',
   'flow.save',
   'flow.build',
   'flow.stopBuild',
   'flow.runs',
   'flow.start',
   'flow.answer',
   'flow.stop',
   // Words for a bot that has not begun. VI: Lời gửi một bot chưa bắt đầu.
   'flow.tell',
   'flow.untell',
   'flow.forget',
   // The rooms of desks: the tasks that wait, how many run at once, and what was said (DTD-2329). VI: Phòng của các bàn: task đang chờ, số task chạy cùng lúc, và những gì đã nói (DTD-2329).
   'flow.rooms',
   'flow.log',
   'flow.give',
   'flow.next',
   'flow.unqueue',
   'flow.most',
]);
export function callsOf(daemon: Daemon) {
   return {
      call: async (method: string, args: unknown[]) => {
         // Asked before the form opens: whether an automation can be made or changed now. VI: Được hỏi trước khi mở form: lúc này có tạo hay sửa được automation không.
         if (method === 'automations.editable') return daemon.keepsAutomations();
         if (!PANE_METHODS.has(method)) throw new Error('Unknown method.');
         // On or off means the same to both versions. VI: Bật hay tắt thì hai phiên bản hiểu như nhau.
         const onlyOnOff = method === 'automations.update' && Object.keys((args[1] ?? {}) as object).join() === 'enabled';
         if (method === 'automations.create' || (method === 'automations.update' && !onlyOnOff)) await daemon.keepsAutomations();
         // A daemon still at work from before an update knows some by another name. VI: Daemon còn chạy việc từ trước bản cập nhật biết vài method bằng tên khác.
         return daemon.call(method, ...args).catch((cause: Error) => {
            if (!(method in OLD_METHODS) || !/Unknown method/.test(cause.message)) throw cause;
            return daemon.call(OLD_METHODS[method], ...args);
         });
      },
   };
}
export type PaneCalls = ReturnType<typeof callsOf>;
