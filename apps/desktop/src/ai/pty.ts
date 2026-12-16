// Terminals for AI Workspace tabs, behind the interface Orca's pty daemon offers (createOrAttach, write,
// resize, kill): each runs in a process of its own (terminal.js). For now they live with the app; the
// session daemon (DTD-1664) will take this same interface over.
// VI: Terminal cho các tab của AI Workspace, sau giao diện mà daemon pty của Orca cung cấp (createOrAttach,
// VI: write, resize, kill): mỗi terminal chạy trong tiến trình riêng (terminal.js). Hiện chúng sống cùng app;
// VI: daemon phiên (DTD-1664) sẽ nhận lại đúng giao diện này.
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { join } from 'node:path';
import { utilityProcess, type UtilityProcess } from 'electron';
import { pathOfPerson } from './agents';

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
      private readonly changed: () => void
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
            env: {
               ...process.env,
               PATH,
               FLOWIE_WORKTREE_ID: options.worktreeId,
               FLOWIE_PANE_KEY: options.paneKey,
            },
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
      };
      this.all.set(id, pty);
      let typed = !options.command;
      started.on('message', (text: string) => {
         pty.replay.push(text);
         pty.size += text.length;
         while (pty.size > REPLAY && pty.replay.length > 1) pty.size -= pty.replay.shift()!.length;
         this.send('ai:pty:data', id, text);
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
      if (Number.isSafeInteger(count)) this.all.get(id)?.process.postMessage(count);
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
