// The session daemon: Flowie started again with --flowie-daemon=<userData>, without a window. It keeps
// the terminals, and the agents in them, running while the app is closed, and remembers what they
// printed so the app can show it again when it comes back. Each terminal still runs in a process of its
// own (terminal.js), so one that crashes takes down neither the daemon nor another terminal.
// VI: Daemon phiên: chính Flowie được mở lại với --flowie-daemon=<userData>, không có cửa sổ. Nó giữ cho
// VI: các terminal, và agent trong đó, tiếp tục chạy khi app đã đóng, và nhớ những gì chúng in ra để app
// VI: hiện lại khi mở lại. Mỗi terminal vẫn chạy trong tiến trình riêng (terminal.js), nên một terminal
// VI: hỏng không kéo theo daemon hay terminal khác.
//
// Clients speak NDJSON over a named pipe (Windows) or a Unix socket (macOS), never over the network.
// The first line must be {"type":"hello","token":…} with the token in daemon.json, a file only the
// person can read; anything else closes the connection. The pipe's name is random too, so another
// account on the computer cannot open it first and take the token.
// VI: Client nói chuyện bằng NDJSON qua named pipe (Windows) hoặc Unix socket (macOS), không bao giờ qua
// VI: mạng. Dòng đầu tiên phải là {"type":"hello","token":…} với token trong daemon.json, file chỉ người
// VI: dùng đọc được; gửi gì khác là bị cắt kết nối. Tên pipe cũng ngẫu nhiên, nên tài khoản khác trên máy
// VI: không thể mở trước để lấy token.
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { chmodSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Socket } from 'node:net';
import { join } from 'node:path';
import { app, utilityProcess, type UtilityProcess } from 'electron';

export const PROTOCOL = 1;
// What a terminal printed is kept up to this many characters; older output is let go.
// VI: Những gì terminal in ra được giữ tới chừng này ký tự; phần cũ hơn bị bỏ.
const HISTORY = 1_000_000;
// Left with nothing running and nobody connected, the daemon waits this long before it ends.
// VI: Khi không còn gì chạy và không ai kết nối, daemon chờ chừng này rồi mới thoát.
const LINGER = 5_000;

export type DaemonFile = {
   pid: number;
   pipe: string;
   token: string;
   version: string;
   protocol: number;
};
export const daemonFile = (home: string) => join(home, 'daemon.json');

type Kept = {
   id: string;
   info: unknown;
   process: UtilityProcess;
   running: boolean;
   stopping?: boolean;
   history: string[];
   size: number;
   // Characters received from the terminal, and how many of them it was told were read.
   // VI: Số ký tự nhận từ terminal, và bao nhiêu trong số đó đã báo lại là đã đọc.
   sent: number;
   acked: number;
};
// `read` holds, for each terminal the client shows, how far its screen has read.
// VI: `read` giữ, với mỗi terminal client đang hiện, màn hình của nó đã đọc tới đâu.
type Client = { socket: Socket; ok: boolean; read: Map<string, number> };

const isId = (value: unknown): value is string =>
   typeof value === 'string' && /^[\w-]{1,64}$/.test(value);
const isSize = (value: unknown): value is number =>
   Number.isInteger(value) && (value as number) > 0 && (value as number) <= 2000;

export function runDaemon(home: string) {
   const kept = new Map<string, Kept>();
   const clients = new Set<Client>();
   const token = randomBytes(32).toString('hex');
   const windows = process.platform === 'win32';
   const pipe = windows
      ? `\\\\.\\pipe\\flowie-${randomBytes(16).toString('hex')}`
      : join(home, 'daemon.sock');
   let leaving: NodeJS.Timeout | undefined;

   app.disableHardwareAcceleration();
   app.dock?.hide();
   // No window is ever opened, so nothing ends the daemon but itself.
   // VI: Daemon không mở cửa sổ nào, nên chỉ chính nó mới tự kết thúc.
   app.on('window-all-closed', () => {});

   const write = (client: Client, message: object) => {
      if (!client.socket.destroyed) client.socket.write(`${JSON.stringify(message)}\n`);
   };
   const everyone = (message: object) => {
      for (const client of clients) if (client.ok) write(client, message);
   };
   const describe = ({ id, info, running }: Kept) => ({ id, info, running });

   // The terminal may print on as far as the slowest screen showing it has read; with no screen at
   // all it never waits, so an agent goes on while the app is closed.
   // VI: Terminal được in tiếp tới mức màn hình chậm nhất đang hiện nó đã đọc; không có màn hình nào thì
   // VI: nó không phải chờ, nên agent vẫn chạy khi app đã đóng.
   function settle(terminal: Kept) {
      const reads = [...clients]
         .map(({ read }) => read.get(terminal.id))
         .filter((read) => read !== undefined);
      const done = reads.length ? Math.min(...reads) : terminal.sent;
      if (done > terminal.acked && terminal.running) {
         terminal.process.postMessage(done - terminal.acked);
      }
      terminal.acked = Math.max(terminal.acked, done);
   }

   function remember(terminal: Kept, text: string) {
      terminal.history.push(text);
      terminal.size += text.length;
      while (terminal.size > HISTORY && terminal.history.length > 1) {
         terminal.size -= terminal.history.shift()!.length;
      }
   }

   function open(client: Client, { id, cwd, cols, rows, info }: Record<string, unknown>) {
      if (!isId(id) || kept.has(id) || typeof cwd !== 'string' || !existsSync(cwd)) {
         return write(client, { type: 'refused', id });
      }
      const started = utilityProcess.fork(
         join(__dirname, 'terminal.js'),
         [
            JSON.stringify({
               cwd,
               cols: isSize(cols) ? cols : 80,
               rows: isSize(rows) ? rows : 24,
            }),
         ],
         { serviceName: 'Flowie Terminal' }
      );
      const terminal: Kept = {
         id,
         info,
         process: started,
         running: true,
         history: [],
         size: 0,
         sent: 0,
         acked: 0,
      };
      kept.set(id, terminal);
      client.read.set(id, 0);
      started.on('message', (text: string) => {
         terminal.sent += text.length;
         remember(terminal, text);
         for (const each of clients) {
            if (each.read.has(id)) write(each, { type: 'output', id, data: text });
         }
         settle(terminal);
      });
      started.on('exit', (code) => {
         terminal.running = false;
         if (terminal.stopping) forget(id);
         else everyone({ type: 'exited', id, code });
         stayOrLeave();
      });
      everyone({ type: 'added', ...describe(terminal) });
      stayOrLeave();
   }

   function forget(id: string) {
      kept.delete(id);
      for (const client of clients) client.read.delete(id);
      everyone({ type: 'removed', id });
   }

   // A terminal that still runs is stopped first; one that ended is only forgotten.
   // VI: Terminal còn chạy thì bị dừng trước; terminal đã kết thúc thì chỉ bị quên.
   function stop(id: string) {
      const terminal = kept.get(id);
      if (!terminal) return everyone({ type: 'removed', id });
      if (!terminal.running) return forget(id);
      terminal.stopping = true;
      terminal.process.kill();
   }

   function quit() {
      for (const terminal of kept.values()) if (terminal.running) terminal.process.kill();
      everyone({ type: 'bye' });
      for (const client of clients) client.socket.end();
      leave();
   }

   function heard(client: Client, message: Record<string, unknown>) {
      const { type, id } = message;
      if (!client.ok) {
         const given = Buffer.from(typeof message.token === 'string' ? message.token : '');
         const wanted = Buffer.from(token);
         if (
            type !== 'hello' ||
            given.length !== wanted.length ||
            !timingSafeEqual(given, wanted)
         ) {
            return client.socket.destroy();
         }
         client.ok = true;
         clearTimeout(leaving);
         return write(client, {
            type: 'welcome',
            version: app.getVersion(),
            protocol: PROTOCOL,
            terminals: [...kept.values()].map(describe),
         });
      }
      if (type === 'open') return open(client, message);
      if (type === 'quit') return quit();
      const terminal = isId(id) ? kept.get(id) : undefined;
      if (!terminal) {
         if (type === 'stop' && isId(id)) everyone({ type: 'removed', id });
         return;
      }
      if (type === 'input' && typeof message.data === 'string' && terminal.running) {
         terminal.process.postMessage(message.data);
      } else if (type === 'resize' && isSize(message.cols) && isSize(message.rows)) {
         if (terminal.running)
            terminal.process.postMessage({ cols: message.cols, rows: message.rows });
      } else if (type === 'read' && Number.isSafeInteger(message.count)) {
         const read = client.read.get(terminal.id);
         if (read === undefined) return;
         const count = Math.max(0, message.count as number);
         client.read.set(terminal.id, Math.min(read + count, terminal.sent));
         settle(terminal);
      } else if (type === 'attach') {
         client.read.set(terminal.id, terminal.sent);
         write(client, {
            type: 'history',
            id: terminal.id,
            data: terminal.history.join(''),
            running: terminal.running,
         });
      } else if (type === 'detach') {
         client.read.delete(terminal.id);
         settle(terminal);
      } else if (type === 'stop') stop(terminal.id);
   }

   function stayOrLeave() {
      clearTimeout(leaving);
      const running = [...kept.values()].some((terminal) => terminal.running);
      if (!running && ![...clients].some(({ ok }) => ok)) leaving = setTimeout(leave, LINGER);
   }

   function leave() {
      try {
         const file = JSON.parse(readFileSync(daemonFile(home), 'utf8')) as DaemonFile;
         if (file.pid === process.pid) rmSync(daemonFile(home), { force: true });
      } catch {
         // Another daemon may have taken its place. VI: Có thể daemon khác đã thế chỗ.
      }
      setTimeout(() => app.exit(0), 200);
   }

   const server = createServer((socket) => {
      const client: Client = { socket, ok: false, read: new Map() };
      clients.add(client);
      let rest = '';
      socket.setEncoding('utf8');
      socket.on('data', (chunk: string) => {
         rest += chunk;
         // A stranger that never ends a line is not let to fill the memory.
         // VI: Kết nối lạ gửi mãi không xuống dòng thì không được làm đầy bộ nhớ.
         if (!client.ok && rest.length > 4096) return socket.destroy();
         let end: number;
         while ((end = rest.indexOf('\n')) >= 0) {
            const line = rest.slice(0, end);
            rest = rest.slice(end + 1);
            try {
               const message = JSON.parse(line);
               if (message && typeof message === 'object') heard(client, message);
               else socket.destroy();
            } catch {
               socket.destroy();
            }
            if (socket.destroyed) return;
         }
      });
      socket.on('error', () => socket.destroy());
      socket.on('close', () => {
         clients.delete(client);
         for (const terminal of kept.values()) settle(terminal);
         stayOrLeave();
      });
   });

   void app.whenReady().then(() => {
      if (!windows) rmSync(pipe, { force: true });
      server.listen(pipe, () => {
         if (!windows) chmodSync(pipe, 0o600);
         const file: DaemonFile = {
            pid: process.pid,
            pipe,
            token,
            version: app.getVersion(),
            protocol: PROTOCOL,
         };
         writeFileSync(daemonFile(home), JSON.stringify(file), { mode: 0o600 });
         stayOrLeave();
      });
   });
}
