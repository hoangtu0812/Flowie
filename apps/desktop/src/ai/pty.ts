// Terminals for AI Workspace tabs, behind a small interface (createOrAttach, write,
// resize, kill): each runs in a process of its own (terminal.js). They live in the session daemon
// (daemon.ts), so they go on while the app is closed.
// VI: Terminal cho các tab của AI Workspace, sau một giao diện nhỏ (createOrAttach,
// VI: write, resize, kill): mỗi terminal chạy trong tiến trình riêng (terminal.js). Chúng sống trong daemon
// VI: phiên (daemon.ts), nên vẫn chạy khi app đã đóng.
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { utilityProcess, type UtilityProcess } from 'electron';
import { pathOfPerson, withFlowie } from './agents';
import { isThere, notThere, Problem } from './git';
import { ownEnv } from './node-path';
import { writeWhole } from './whole-file';
import { masked } from './caller-token';
import type { SessionRoot } from './processes';
import { BASHRC, ZSHENV } from './shell-marks';
import { PLAIN_MODES, withoutLineMarks } from './terminal-modes';
import type { AgentId } from './types';

// The longest a shell is given to exit by itself, and then a stopped terminal process to be gone.
// VI: Thời gian lâu nhất shell được tự thoát, rồi tiến trình terminal bị dừng được biến mất.
const STOP_MS = Number(process.env.FLOWIE_TERMINAL_STOP_MS) || 3000;

// What a reattaching screen is given back to draw. VI: Những gì màn hình gắn lại được trả về để vẽ.
const REPLAY = 400_000;
// The end of a terminal kept on disk, for when the daemon starts again, and how often it is written.
// VI: Phần cuối của terminal giữ trên đĩa, dành cho lúc daemon mở lại, và tần suất ghi.
const KEPT = 200_000;
const SAVE_EVERY = 2_000;
const KEEP_DAYS = 30;
const ID = /^[0-9a-f-]{36}$/i;
// A program asks to be told what is pasted (mode 2004), alone or among other modes, or takes that back.
// VI: Chương trình yêu cầu được báo phần nào là dán (mode 2004), một mình hay cùng các mode khác, hoặc rút lại yêu cầu đó.
const PASTE_MODE = /\x1b\[\?(?:\d+;)*2004(?:;\d+)*([hl])/g;

// What is kept of a terminal so it can come back after the daemon ended, as on a restart.
// VI: Những gì giữ lại của terminal để mở lại được sau khi daemon đã dừng, như khi khởi động lại máy.
export type KeptTerminal = {
   ptyId: string;
   worktreeId: string;
   paneKey: string;
   agent?: AgentId;
   sessionId?: string;
   replay: string;
   savedAt: number;
};

// How the daemon follows its terminals: their agents, and what they print. VI: Cách daemon theo dõi terminal: agent và những gì chúng in.
export type PtyWatch = {
   // `sessionId` is the session a terminal that came back resumes. VI: `sessionId` là phiên mà terminal quay lại đang resume.
   started?: (pty: { id: string; worktreeId: string; paneKey: string; agent?: AgentId; sessionId?: string }) => void;
   output?: (id: string, text: string) => void;
   typed?: (id: string, text: string) => void;
   ended?: (id: string) => void;
   // The agent session a terminal runs, kept with its history. VI: Phiên agent terminal đang chạy, giữ cùng lịch sử.
   sessionOf?: (id: string) => { agent?: AgentId; sessionId?: string } | undefined;
   // A command Flowie types, with the agent's hooks put in. `agent` is set when Flowie composed it to open that agent, and not
   // for a command the person runs. VI: Lệnh Flowie gõ, có chèn hook của agent. `agent` có khi Flowie soạn lệnh để mở agent đó,
   // VI: và không có khi đó là lệnh người dùng chạy.
   prepare?: (command: string, agent?: AgentId) => string;
   // More variables for a terminal that Flowie opens for an agent. VI: Biến thêm cho terminal mà Flowie mở cho một agent.
   envFor?: (agent: AgentId, worktreeId: string) => Record<string, string>;
   // The command that resumes a kept session. VI: Lệnh resume một phiên đã giữ.
   resume?: (agent?: AgentId, sessionId?: string) => string | undefined;
};

export type Size = { cols: number; rows: number };
// Output with the size it was made for: a program draws by row and column, so it reads right only at that size.
// VI: Output kèm cỡ mà nó được in cho: chương trình vẽ theo hàng và cột, nên chỉ đọc đúng ở cỡ đó.
export type Part = Size & { text: string };

type Pty = {
   id: string;
   worktreeId: string;
   paneKey: string;
   process: UtilityProcess;
   agent?: AgentId;
   replay: Part[];
   size: number;
   alive: boolean;
   // The size the output now comes in, and the one the window asked for. VI: Cỡ mà output đang được in, và cỡ cửa sổ đã xin.
   now: Size;
   own: Size;
   // The phones showing it at a size of theirs, by connection; the last to ask is the one that counts. VI: Các điện thoại đang hiện nó ở cỡ của mình, theo kết nối; máy xin sau cùng được dùng.
   lent: Map<string, Size & { name: string }>;
   // Its replay holds output made for a phone. VI: Replay của nó có output in cho điện thoại.
   wasLent: boolean;
   // Characters printed, and how many of them were read. VI: Số ký tự đã in, và bao nhiêu đã được đọc.
   sent: number;
   acked: number;
   // Its program asked for pastes to be marked; `end` is the last of its output, as that request may come in two pieces.
   // VI: Chương trình của nó yêu cầu đánh dấu phần dán; `end` là phần cuối của output, vì yêu cầu đó có thể tới thành hai mảnh.
   marksPaste: boolean;
   end: string;
};

// What a window gets for a terminal it opens; `lent` only while a phone shows it, and `parts` once one did, or where Windows printed for another
// size than the window has. VI: Cửa sổ nhận gì cho terminal nó mở; `lent` chỉ có khi điện thoại đang hiện nó, còn `parts` có khi từng có điện
// VI: thoại hiện nó, hoặc khi Windows đã in cho một cỡ khác cỡ của cửa sổ.
export type Spawned = { id: string; replay: string; parts?: Part[]; lent?: Size & { name: string }; sent?: number; reattached: boolean; restored?: boolean };

export type SpawnOptions = {
   ptyId?: string;
   worktreeId: string;
   cwd: string;
   paneKey: string;
   cols: number;
   rows: number;
   command?: string;
   agent?: AgentId;
};

const textOf = (pty: Pty) => pty.replay.map(({ text }) => text).join('');
// Neighbours of one size as one. VI: Các đoạn liền nhau cùng cỡ gộp làm một.
function partsOf(pty: Pty) {
   const parts: Part[] = [];
   for (const { text, cols, rows } of pty.replay) {
      const last = parts.at(-1);
      if (last?.cols === cols && last.rows === rows) last.text += text;
      else parts.push({ text, cols, rows });
   }
   return parts;
}
const isSize = (value: unknown, most = Infinity) => Number.isInteger(value) && (value as number) > 0 && (value as number) <= most;

export class Ptys {
   private readonly all = new Map<string, Pty>();
   private readonly saveTimers = new Map<string, NodeJS.Timeout>();
   // Where zsh and bash find Flowie's files; none, and the shell starts as it always did. VI: Nơi zsh và bash tìm file của Flowie; không có thì shell khởi động như thường.
   private zdotdir?: string;

   constructor(
      private readonly send: (channel: string, ...values: unknown[]) => void,
      private readonly changed: () => void,
      // Whether a screen shows the terminals; with none, output counts as read at once, so an agent
      // never waits for a screen that is not there.
      // VI: Có màn hình nào đang hiện terminal không; không có thì output coi như đã đọc ngay, để agent không
      // VI: phải chờ một màn hình không tồn tại.
      private readonly watched: () => boolean = () => true,
      // Flowie's own variables for the shell, such as the `flowie` CLI. VI: Biến riêng của Flowie cho shell, như CLI `flowie`.
      private readonly envOf: (
         ptyId: string,
         worktreeId: string
      ) => Record<string, string> = () => ({}),
      private readonly watch: PtyWatch = {},
      // Where terminals are kept on disk; none keeps nothing. VI: Nơi giữ terminal trên đĩa; không có thì không giữ.
      private readonly historyDir?: string
   ) {
      if (!historyDir) return;
      mkdirSync(historyDir, { recursive: true });
      // A terminal left for a month is not coming back. VI: Terminal bỏ cả tháng sẽ không quay lại nữa.
      for (const name of readdirSync(historyDir)) {
         const file = join(historyDir, name);
         if (Date.now() - statSync(file).mtimeMs > KEEP_DAYS * 86_400_000) rmSync(file, { force: true });
      }
      if (process.platform === 'win32') return;
      this.zdotdir = join(dirname(historyDir), 'zsh');
      mkdirSync(this.zdotdir, { recursive: true, mode: 0o700 });
      writeFileSync(join(this.zdotdir, '.zshenv'), ZSHENV);
      writeFileSync(join(this.zdotdir, 'bash'), BASHRC);
   }

   private keptFile(id: string) {
      return this.historyDir && ID.test(id) ? join(this.historyDir, `${id}.json`) : undefined;
   }

   private kept(id: string): KeptTerminal | undefined {
      const file = this.keptFile(id);
      if (!file) return undefined;
      try {
         const kept = JSON.parse(readFileSync(file, 'utf8')) as KeptTerminal;
         return typeof kept.replay === 'string' ? kept : undefined;
      } catch {
         return undefined;
      }
   }

   private save(pty: Pty) {
      clearTimeout(this.saveTimers.get(pty.id));
      this.saveTimers.delete(pty.id);
      const file = this.keptFile(pty.id);
      if (!file) return;
      const about = this.watch.sessionOf?.(pty.id);
      const kept: KeptTerminal = {
         ptyId: pty.id,
         worktreeId: pty.worktreeId,
         paneKey: pty.paneKey,
         agent: about?.agent ?? pty.agent,
         sessionId: about?.sessionId,
         replay: masked(textOf(pty)).slice(-KEPT),
         savedAt: Date.now(),
      };
      writeWhole(file, JSON.stringify(kept));
   }

   private saveSoon(pty: Pty) {
      if (!this.historyDir || this.saveTimers.has(pty.id)) return;
      this.saveTimers.set(
         pty.id,
         setTimeout(() => this.save(pty), SAVE_EVERY)
      );
   }

   // Writes one now, as its session became known while it may print nothing more. VI: Ghi ngay một terminal, khi vừa biết phiên của nó mà có thể nó không in gì thêm.
   keep(id: string) {
      const pty = this.all.get(id);
      if (pty) this.save(pty);
   }

   // Writes every terminal now, as the daemon leaves. VI: Ghi mọi terminal ngay, khi daemon rời đi.
   flush() {
      for (const id of [...this.saveTimers.keys()]) {
         const pty = this.all.get(id);
         if (pty) this.save(pty);
      }
   }

   // A pty that still runs is reattached and its recent output given back; otherwise a new shell
   // starts, and its startup command is typed once the shell has printed its first line.
   // VI: Pty còn chạy thì được gắn lại và trả lại phần output gần đây; không thì mở shell mới, và lệnh khởi
   // VI: động được gõ sau khi shell in ra dòng đầu tiên.
   async spawn(options: SpawnOptions) {
      const known = options.ptyId ? this.all.get(options.ptyId) : undefined;
      // `sent` tells the screen which output is in the replay already (TerminalPane.tsx). VI: `sent` cho màn hình biết output nào đã có trong replay (TerminalPane.tsx).
      if (known?.alive) {
         // What the screen before was still to read is in the replay, and nobody else will say it was read: the terminal would wait for ever.
         // VI: Phần màn hình trước chưa đọc xong đã có trong replay, và không còn ai báo là đã đọc: terminal sẽ chờ mãi.
         this.release(known);
         return {
            id: known.id,
            replay: withoutLineMarks(textOf(known)),
            ...((known.wasLent || (process.platform === 'win32' && known.replay.some(({ cols, rows }) => cols !== options.cols || rows !== options.rows))) && { parts: partsOf(known) }),
            ...(known.wasLent && { lent: this.lentTo(known) }),
            sent: known.sent,
            reattached: true,
         };
      }
      // A terminal from before the daemon ended comes back with its screen and its agent's session.
      // VI: Terminal từ trước khi daemon dừng quay lại cùng màn hình và phiên agent của nó.
      const kept = options.ptyId && !known ? this.kept(options.ptyId) : undefined;
      let command = options.command;
      let agent = options.agent;
      let restored = '';
      let sessionId: string | undefined;
      // Its folder is gone: what it showed can still be read, and no shell starts. The file stays for the next time.
      // VI: Thư mục đã mất: những gì nó từng hiện vẫn đọc được, và không shell nào được mở. File vẫn giữ cho lần sau.
      if (!(await isThere(options.cwd))) {
         if (kept?.worktreeId !== options.worktreeId) throw notThere();
         return { id: kept.ptyId, replay: `${withoutLineMarks(kept.replay)}\x1b7\x1b[?1049l${PLAIN_MODES}\x1b[0m\r\n\x1b[2m── ${notThere().message} ──\x1b[0m\x1b[?25l`, sent: 0, reattached: false };
      }
      if (kept && kept.worktreeId === options.worktreeId) {
         agent = kept.agent ?? agent;
         command = this.watch.resume?.(agent, kept.sessionId);
         // Known from the start: the app may close again before the agent is up to say it.
         // VI: Biết ngay từ đầu: app có thể đóng lại trước khi agent chạy lên để báo.
         if (command) sessionId = kept.sessionId;
         const when = new Date(kept.savedAt).toLocaleString();
         // The cursor is saved before the alternate screen is left, which puts it back where it was last saved.
         // VI: Lưu con trỏ trước khi rời màn hình phụ, vì lệnh rời đưa con trỏ về chỗ được lưu gần nhất.
         restored =
            `${withoutLineMarks(kept.replay)}\x1b7\x1b[?1049l${PLAIN_MODES}\x1b[0m\r\n\x1b[2m── Restored from ${when}` +
            `${command ? ` · resuming the ${kept.agent === 'codex' ? 'Codex' : 'Claude Code'} session` : ''} ──\x1b[0m\r\n`;
         // A Windows terminal starts by clearing the screen: what came back is moved up into the scrollback first.
         // VI: Terminal Windows bắt đầu bằng việc xoá màn hình: phần khôi phục được đẩy lên vùng cuộn trước.
         if (process.platform === 'win32') restored += '\r\n'.repeat(options.rows);
         rmSync(this.keptFile(kept.ptyId)!, { force: true });
      }
      if (command) command = this.watch.prepare?.(command, agent) ?? command;

      const PATH = await pathOfPerson();
      const id = randomUUID();
      const started = utilityProcess.fork(
         join(__dirname, '..', 'terminal.js'),
         [JSON.stringify({ cwd: options.cwd, cols: options.cols, rows: options.rows, zdotdir: this.zdotdir, sizes: true })],
         {
            serviceName: 'Flowie Terminal',
            env: withFlowie(
               {
                  ...ownEnv(),
                  ...(command && agent && this.watch.envFor?.(agent, options.worktreeId)),
                  PATH,
                  FLOWIE_WORKTREE_ID: options.worktreeId,
                  FLOWIE_PANE_KEY: options.paneKey,
                  FLOWIE_PTY_ID: id,
                  ...(this.historyDir && { FLOWIE_PROMPT: join(dirname(this.historyDir), 'shell-prompt') }),
               },
               this.envOf(id, options.worktreeId)
            ),
         }
      );
      const pty: Pty = {
         id,
         worktreeId: options.worktreeId,
         paneKey: options.paneKey,
         process: started,
         agent: options.agent ?? kept?.agent,
         replay: restored ? [{ text: restored, cols: options.cols, rows: options.rows }] : [],
         size: restored.length,
         alive: true,
         now: { cols: options.cols, rows: options.rows },
         own: { cols: options.cols, rows: options.rows },
         lent: new Map(),
         wasLent: false,
         sent: 0,
         acked: 0,
         marksPaste: false,
         end: '',
      };
      this.all.set(id, pty);
      this.watch.started?.({ id, worktreeId: pty.worktreeId, paneKey: pty.paneKey, agent: pty.agent, sessionId });
      let typed = !command;
      started.on('message', (said: string | Size) => {
         if (typeof said !== 'string') {
            pty.now = said;
            this.send('ai:pty:size', id, said.cols, said.rows, this.lentTo(pty)?.name);
            return;
         }
         const text = said;
         pty.replay.push({ text, ...pty.now });
         pty.size += text.length;
         while (pty.size > REPLAY && pty.replay.length > 1) pty.size -= pty.replay.shift()!.text.length;
         pty.sent += text.length;
         const asked = [...(pty.end + text).matchAll(PASTE_MODE)].at(-1);
         if (asked) pty.marksPaste = asked[1] === 'h';
         pty.end = (pty.end + text).slice(-24);
         this.send('ai:pty:data', id, text, pty.sent);
         this.watch.output?.(id, text);
         this.saveSoon(pty);
         if (!this.watched()) this.release(pty);
         if (!typed) {
            typed = true;
            started.postMessage(`${command}\r`);
         }
      });
      started.on('exit', (code) => {
         pty.alive = false;
         this.watch.ended?.(id);
         this.send('ai:pty:exit', id, code);
         this.changed();
      });
      this.changed();
      return { id, replay: restored, sent: 0, reattached: false, restored: !!restored };
   }

   write(id: string, data: unknown) {
      if (typeof data !== 'string') return;
      this.watch.typed?.(id, data);
      this.all.get(id)?.process.postMessage(data);
   }

   // Puts words where the person types, as a paste and without Enter. False: there is no such running terminal.
   // VI: Đặt chữ vào chỗ người dùng đang gõ, như một lần dán và không nhấn Enter. False: không có terminal đang chạy như vậy.
   paste(id: string, text: string) {
      const pty = this.all.get(id);
      if (!pty?.alive) return false;
      this.write(id, pty.marksPaste ? `\x1b[200~${text}\x1b[201~` : text);
      return true;
   }

   resize(id: string, cols: unknown, rows: unknown) {
      const pty = this.all.get(id);
      if (!pty || !isSize(cols) || !isSize(rows)) return;
      pty.own = { cols: cols as number, rows: rows as number };
      // While a phone shows it, the window's size waits. VI: Khi điện thoại đang hiện nó, cỡ của cửa sổ phải chờ.
      if (!pty.lent.size) this.fit(pty);
   }

   private lentTo = (pty: Pty) => [...pty.lent.values()].at(-1);
   private fit(pty: Pty) {
      const { cols, rows } = this.lentTo(pty) ?? pty.own;
      if (pty.alive) pty.process.postMessage({ cols, rows });
   }

   // A phone shows the terminal at its own size (DTD-2139). `by` is its connection, which gives the size back with no `size`, and
   // when it ends; the window's size, or that of the phone before, returns then. False: there is no such running terminal.
   // VI: Điện thoại hiện terminal ở cỡ của nó (DTD-2139). `by` là kết nối của nó; kết nối này trả lại cỡ khi gọi không có `size`, và
   // VI: khi nó kết thúc; lúc đó cỡ của cửa sổ, hoặc của điện thoại trước, quay lại. False: không có terminal đang chạy như vậy.
   lend(id: string, by: { id: string; name: string }, size?: { cols: unknown; rows: unknown }) {
      const pty = this.all.get(id);
      if (!pty?.alive) return false;
      if (!size) {
         if (pty.lent.delete(by.id)) this.fit(pty);
         return true;
      }
      const { cols, rows } = size;
      if (!isSize(cols, 500) || !isSize(rows, 300)) return false;
      pty.lent.delete(by.id);
      pty.lent.set(by.id, { name: by.name, cols: cols as number, rows: rows as number });
      pty.wasLent = true;
      this.fit(pty);
      return true;
   }

   // The person at the computer wants the terminal at its size again. VI: Người ngồi ở máy tính muốn terminal về cỡ của nó.
   takeBack(id: string) {
      const pty = this.all.get(id);
      if (!pty?.lent.size) return;
      pty.lent.clear();
      this.fit(pty);
   }

   // The screen read this many characters; the terminal may print more. VI: Màn hình đã đọc chừng này ký tự.
   read(id: string, count: unknown) {
      const pty = this.all.get(id);
      if (!pty || !Number.isSafeInteger(count) || (count as number) <= 0) return;
      const given = Math.min(count as number, pty.sent - pty.acked);
      pty.acked += given;
      if (pty.alive && given) pty.process.postMessage(given);
   }

   // Everything printed counts as read, as when the last screen goes away. VI: Mọi thứ đã in coi như đã đọc.
   release(only?: Pty) {
      for (const pty of only ? [only] : this.all.values()) {
         const given = pty.sent - pty.acked;
         pty.acked = pty.sent;
         if (pty.alive && given) pty.process.postMessage(given);
      }
   }

   // What a terminal printed lately, for a phone that opens it. `sized` gives it in parts, each with its size, and the size it has
   // now; a phone app up to 0.18.1 does not ask, and gets the text alone.
   // VI: Những gì terminal in gần đây, cho điện thoại mở nó. `sized` trả về từng đoạn kèm cỡ của đoạn đó, và cỡ hiện tại; app điện
   // VI: thoại tới bản 0.18.1 không xin, và chỉ nhận chữ.
   history(id: string, sized = false) {
      const pty = this.all.get(id);
      if (!sized) return { alive: !!pty?.alive, replay: pty ? textOf(pty) : '' };
      return { alive: !!pty?.alive, replay: '', parts: pty ? partsOf(pty) : [], ...(pty?.now ?? { cols: 80, rows: 24 }) };
   }

   isAlive = (id: string) => !!this.all.get(id)?.alive;
   rowsOf = (id: string) => this.all.get(id)?.now.rows ?? 24;

   // What a client needs to know about each terminal. VI: Điều client cần biết về từng terminal.
   // Every running terminal, for the Processes tab. VI: Mọi terminal đang chạy, cho tab Processes.
   roots(): SessionRoot[] {
      return [...this.all.values()].filter(({ alive }) => alive).map((pty) => ({ pid: pty.process.pid, ptyId: pty.id, worktreeId: pty.worktreeId, agent: pty.agent }));
   }

   list() {
      return [...this.all.values()].map(({ id, worktreeId, paneKey, alive }) => ({
         id,
         worktreeId,
         paneKey,
         alive,
      }));
   }

   // A tab that closes forgets its terminal on disk too; "Stop all and quit" keeps it to come back.
   // VI: Tab đóng thì quên cả terminal trên đĩa; "Dừng hết và thoát" giữ lại để mở lại được.
   // `gently` (a worktree about to be removed) asks the terminal to end its shell first and waits, at most
   // STOP_MS, for the shell to exit and let go of its folder; only then is the terminal process stopped. Every
   // wait is bounded: a terminal process that has not exited STOP_MS after it was stopped stays listed and
   // running, and this throws, so nothing waits forever and nothing is removed after a stop that did not happen.
   // VI: `gently` (worktree sắp bị xoá) nhờ terminal kết thúc shell trước và chờ, tối đa STOP_MS, cho shell thoát và buông
   // VI: thư mục của nó; chỉ khi đó tiến trình terminal mới bị dừng. Mọi lần chờ đều có giới hạn: tiến trình terminal chưa
   // VI: thoát sau STOP_MS kể từ khi bị dừng thì vẫn được liệt kê là đang chạy, và hàm này ném lỗi, để không gì chờ mãi và
   // VI: không gì bị xoá sau một lần dừng không thành.
   async kill(id: string, forget = true, gently = false) {
      const pty = this.all.get(id);
      if (pty && !forget) this.save(pty);
      if (pty?.alive) {
         // Neither the wait's timer nor its exit listener outlives this call. VI: Bộ đếm giờ và listener của lần chờ không sống lâu hơn lần gọi này.
         const waiting = new AbortController();
         const ended = once(pty.process, 'exit', { signal: waiting.signal }).then(
            () => true,
            () => false
         );
         const within = async () => {
            let timer: NodeJS.Timeout | undefined;
            const late = new Promise<false>((resolve) => (timer = setTimeout(() => resolve(false), STOP_MS)));
            return Promise.race([ended, late]).finally(() => clearTimeout(timer));
         };
         try {
            if (gently) pty.process.postMessage({ end: true });
            if (!(gently && (await within()))) {
               pty.process.kill();
               if (!(await within())) {
                  throw new Problem(
                     'Một terminal không dừng được; nó vẫn chạy và không có gì bị xoá.',
                     'A terminal did not stop; it is still running and nothing was removed.'
                  );
               }
            }
         } finally {
            waiting.abort();
         }
      }
      this.all.delete(id);
      clearTimeout(this.saveTimers.get(id));
      this.saveTimers.delete(id);
      const file = this.keptFile(id);
      if (forget && file) rmSync(file, { force: true });
   }

   // The terminal belongs to another worktree from now on, and is kept on disk as such. VI: Từ giờ terminal thuộc worktree khác, và được giữ trên đĩa như vậy.
   move(id: string, worktreeId: string) {
      const pty = this.all.get(id);
      if (!pty?.alive) return false;
      pty.worktreeId = worktreeId;
      this.save(pty);
      this.changed();
      return true;
   }

   running(worktreeId?: string) {
      return [...this.all.values()].filter(
         (pty) => pty.alive && (!worktreeId || pty.worktreeId === worktreeId)
      );
   }

   // Only the terminals of exactly this worktree; an empty id is refused before any terminal is touched.
   // VI: Chỉ terminal của đúng worktree này; id rỗng bị từ chối trước khi đụng tới terminal nào.
   async killWorktree(worktreeId: string) {
      if (typeof worktreeId !== 'string' || !worktreeId) {
         throw new Problem('Không có worktree này.', 'There is no such worktree.');
      }
      const mine = [...this.all.values()].filter((pty) => pty.alive && pty.worktreeId === worktreeId);
      await Promise.all(mine.map(({ id }) => this.kill(id, true, true)));
   }
}
