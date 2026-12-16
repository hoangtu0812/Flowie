import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { connect } from 'node:net';
import { join } from 'node:path';
import { app } from 'electron';
import { daemonFile, PROTOCOL, type DaemonFile } from './daemon';

export type Message = Record<string, unknown> & { type: string };
export type Kept = { id: string; info: unknown; running: boolean };
export type Link = {
   send: (message: Message) => void;
   terminals: Kept[];
   closed: Promise<void>;
};

const home = () => app.getPath('userData');

function readFile(): DaemonFile | undefined {
   try {
      return JSON.parse(readFileSync(daemonFile(home()), 'utf8'));
   } catch {
      return undefined;
   }
}

// Connects to the daemon named in daemon.json and says who it is; undefined when nobody answers.
// VI: Kết nối tới daemon ghi trong daemon.json và xưng danh; undefined khi không ai trả lời.
function tryLink(file: DaemonFile, heard: (message: Message) => void) {
   return new Promise<{ link: Link; version: string; protocol: number } | undefined>((resolve) => {
      const socket = connect(file.pipe);
      const give = (message: Message) => {
         if (!socket.destroyed) socket.write(`${JSON.stringify(message)}\n`);
      };
      let welcomed = false;
      let rest = '';
      const timer = setTimeout(() => socket.destroy(), 3000);
      const closed = new Promise<void>((done) => socket.on('close', () => done()));
      socket.setEncoding('utf8');
      socket.on('connect', () => give({ type: 'hello', token: file.token }));
      socket.on('error', () => socket.destroy());
      void closed.then(() => {
         clearTimeout(timer);
         if (!welcomed) resolve(undefined);
      });
      socket.on('data', (chunk: string) => {
         rest += chunk;
         let end: number;
         while ((end = rest.indexOf('\n')) >= 0) {
            const message = JSON.parse(rest.slice(0, end)) as Message;
            rest = rest.slice(end + 1);
            if (welcomed) heard(message);
            else if (message.type === 'welcome') {
               welcomed = true;
               clearTimeout(timer);
               resolve({
                  link: { send: give, terminals: message.terminals as Kept[], closed },
                  version: String(message.version),
                  protocol: Number(message.protocol),
               });
            }
         }
      });
   });
}

function startDaemon() {
   const flags = [`--flowie-daemon=${home()}`, `--user-data-dir=${join(home(), 'daemon')}`];
   // Detached, so that it outlives the app. VI: Tách riêng, để sống lâu hơn app.
   spawn(process.execPath, app.isPackaged ? flags : [app.getAppPath(), ...flags], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
   }).unref();
}

/**
 * The link to the session daemon. An existing one is used; `start` starts one when there is none.
 * A daemon of another version is replaced when nothing runs in it, and otherwise kept while it
 * speaks the same protocol, so an update never stops a running agent by itself.
 * VI: Kết nối tới daemon phiên. Có sẵn thì dùng; `start` mở daemon mới khi chưa có. Daemon khác phiên bản
 * VI: được thay khi không có gì chạy trong đó, còn không thì vẫn dùng nếu cùng giao thức, nên tự cập nhật
 * VI: không bao giờ tự dừng agent đang chạy.
 */
export async function linkDaemon(start: boolean, heard: (message: Message) => void) {
   const before = readFile();
   if (before) {
      const found = await tryLink(before, heard);
      if (found) {
         const busy = found.link.terminals.some(({ running }) => running);
         if (found.protocol === PROTOCOL && (busy || found.version === app.getVersion())) {
            return found.link;
         }
         found.link.send({ type: 'quit' });
         await found.link.closed;
         if (!start) return;
      }
   }
   if (!start) return;
   startDaemon();
   for (let turn = 0; turn < 150; turn += 1) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      const file = readFile();
      if (!file || file.pid === before?.pid) continue;
      const found = await tryLink(file, heard);
      if (found) return found.link;
   }
   throw new Error('The session daemon did not start.');
}
