// Terminals for AI Workspace tabs, behind the interface Orca's pty daemon offers (createOrAttach, write,
// resize, kill): each runs in a process of its own (terminal.js). They live in the session daemon
// (daemon.ts), so they go on while the app is closed.
// VI: Terminal cho các tab của AI Workspace, sau giao diện mà daemon pty của Orca cung cấp (createOrAttach,
// VI: write, resize, kill): mỗi terminal chạy trong tiến trình riêng (terminal.js). Chúng sống trong daemon
// VI: phiên (daemon.ts), nên vẫn chạy khi app đã đóng.
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { join } from 'node:path';
import { utilityProcess, type UtilityProcess } from 'electron';
import { pathOfPerson, withFlowie } from './agents';

// What a reattaching screen is given back to draw. VI: Những gì màn hình gắn lại được trả về để vẽ.
const REPLAY = 400_000;

type Pty = {
   id: string;
   worktreeId: string;
   paneKey: string;
   process: UtilityProcess;
   replay: string[];
   size: number;
   alive: boolean;
   // Characters printed, and how many of them were read. VI: Số ký tự đã in, và bao nhiêu đã được đọc.
   sent: number;
   acked: number;
};

export type SpawnOptions = {
   ptyId?: string;
   worktreeId: string;
   cwd: string;
   paneKey: string;
   cols: number;
   rows: number;
   command?: string;
};

export class Ptys {
   private readonly all = new Map<string, Pty>();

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
      ) => Record<string, string> = () => ({})
   ) {}

   // A pty that still runs is reattached and its recent output given back; otherwise a new shell
   // starts, and its startup command is typed once the shell has printed its first line.
   // VI: Pty còn chạy thì được gắn lại và trả lại phần output gần đây; không thì mở shell mới, và lệnh khởi
   // VI: động được gõ sau khi shell in ra dòng đầu tiên.
   async spawn(options: SpawnOptions) {
      const known = options.ptyId ? this.all.get(options.ptyId) : undefined;
      if (known?.alive) return { id: known.id, replay: known.replay.join(''), reattached: true };

      const PATH = await pathOfPerson();
      const id = randomUUID();
      const started = utilityProcess.fork(
         join(__dirname, '..', 'terminal.js'),
         [JSON.stringify({ cwd: options.cwd, cols: options.cols, rows: options.rows })],
         {
            serviceName: 'Flowie Terminal',
            env: withFlowie(
               {
                  ...process.env,
                  PATH,
                  FLOWIE_WORKTREE_ID: options.worktreeId,
                  FLOWIE_PANE_KEY: options.paneKey,
                  FLOWIE_PTY_ID: id,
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
         replay: [],
         size: 0,
         alive: true,
         sent: 0,
         acked: 0,
      };
      this.all.set(id, pty);
      let typed = !options.command;
      started.on('message', (text: string) => {
         pty.replay.push(text);
         pty.size += text.length;
         while (pty.size > REPLAY && pty.replay.length > 1) pty.size -= pty.replay.shift()!.length;
         pty.sent += text.length;
         this.send('ai:pty:data', id, text);
         if (!this.watched()) this.release(pty);
         if (!typed) {
            typed = true;
            started.postMessage(`${options.command}\r`);
         }
      });
      started.on('exit', (code) => {
         pty.alive = false;
         this.send('ai:pty:exit', id, code);
         this.changed();
      });
      this.changed();
      return { id, replay: '', reattached: false };
   }

   write(id: string, data: unknown) {
      if (typeof data === 'string') this.all.get(id)?.process.postMessage(data);
   }

   resize(id: string, cols: unknown, rows: unknown) {
      const fine = (value: unknown) => Number.isInteger(value) && (value as number) > 0;
      if (fine(cols) && fine(rows)) this.all.get(id)?.process.postMessage({ cols, rows });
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

   // What a terminal printed lately, for a phone that opens it. VI: Những gì terminal in gần đây, cho điện thoại mở nó.
   history(id: string) {
      const pty = this.all.get(id);
      return pty ? { alive: pty.alive, replay: pty.replay.join('') } : { alive: false, replay: '' };
   }

   // What a client needs to know about each terminal. VI: Điều client cần biết về từng terminal.
   list() {
      return [...this.all.values()].map(({ id, worktreeId, paneKey, alive }) => ({
         id,
         worktreeId,
         paneKey,
         alive,
      }));
   }

   async kill(id: string) {
      const pty = this.all.get(id);
      this.all.delete(id);
      if (!pty?.alive) return;
      const ended = once(pty.process, 'exit');
      pty.process.kill();
      await ended;
   }

   running(worktreeId?: string) {
      return [...this.all.values()].filter(
         (pty) => pty.alive && (!worktreeId || pty.worktreeId === worktreeId)
      );
   }

   async killWorktree(worktreeId: string) {
      await Promise.all(this.running(worktreeId).map(({ id }) => this.kill(id)));
   }
}
