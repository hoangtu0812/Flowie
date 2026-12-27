// A session daemon that only talks: FAKE_DAEMON names a JSON file with what to answer (`version`, `protocol`, `state`),
// and every message it hears goes to the `log` beside it. Calls: `burst` sends the given raw lines, `mute` stops
// answering anything, `answers` holds what a method gives back, `drop` closes the pipe, `quit` ends it after `leaveMs`.
// VI: Daemon phiên chỉ biết nói chuyện: FAKE_DAEMON là file JSON cho biết trả lời gì, và mọi tin nó nghe được ghi vào `log`
// VI: cạnh đó. Lời gọi: `burst` gửi nguyên các dòng cho trước, `mute` thôi trả lời mọi thứ, `answers` giữ câu trả lời của từng method, `drop` đóng pipe, `quit` kết thúc
// VI: sau `leaveMs`.
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';

const home = process.argv
   .find((arg) => arg.startsWith('--flowie-daemon='))
   .slice('--flowie-daemon='.length);
const as = JSON.parse(readFileSync(process.env.FAKE_DAEMON, 'utf8'));
const log = (line) =>
   appendFileSync(
      `${process.env.FAKE_DAEMON}.log`,
      `${JSON.stringify({ pid: process.pid, at: Date.now(), ...line })}\n`
   );
const pipe =
   process.platform === 'win32'
      ? `\\\\.\\pipe\\flowie-fake-${process.pid}`
      : join(home, `s${process.pid}`);
let mute = false;
log({ started: true });
// `ends`: the first starts, this many, end at once with code 7. VI: `ends`: chừng này lần mở đầu tiên kết thúc ngay với mã 7.
if (readFileSync(`${process.env.FAKE_DAEMON}.log`, 'utf8').split('"started"').length - 1 <= (as.ends ?? 0)) process.exit(7);
if (!as.lockless)
   writeFileSync(
      join(home, 'daemon.lock'),
      JSON.stringify({ pid: process.pid, at: Date.now(), nonce: String(process.pid) })
   );
const server = createServer((socket) => {
   let rest = '';
   const write = (message) => socket.write(`${JSON.stringify(message)}\n`);
   socket.setEncoding('utf8');
   socket.on('error', () => {});
   socket.on('data', (chunk) => {
      rest += chunk;
      for (let end; (end = rest.indexOf('\n')) >= 0;) {
         const message = JSON.parse(rest.slice(0, end));
         rest = rest.slice(end + 1);
         log({ method: message.method ?? message.type, args: message.args });
         if (mute) continue;
         // `strict`: as the real one, it lets nobody in without a key. VI: `strict`: như daemon thật, không khoá thì không cho vào.
         if (message.type === 'hello' && as.strict && !message.token) socket.destroy();
         else if (message.type === 'hello')
            write({ type: 'welcome', version: as.version, protocol: as.protocol, state: as.state });
         else if (message.method === 'burst') {
            for (const line of message.args) socket.write(`${line}\n`);
            write({ type: 'result', id: message.id, value: null });
         } else if (message.method === 'mute') mute = true;
         else if (message.method === 'drop') socket.destroy();
         else if (message.method === 'slow')
            setTimeout(
               () => write({ type: 'result', id: message.id, value: 'done' }),
               message.args[0]
            );
         else if (message.method === 'quit') {
            log({ quitting: true });
            setTimeout(() => (log({ ended: true }), process.exit(0)), as.leaveMs ?? 0);
         } else if (as.answers && message.method in as.answers)
            write({ type: 'result', id: message.id, value: as.answers[message.method] });
         else if (/^(chat|automations)\./.test(message.method))
            write({ type: 'result', id: message.id, value: null });
         else write({ type: 'error', id: message.id, error: { message: 'Unknown method.' } });
      }
   });
});
// `lateMs`: as on a busy computer, it takes this long before it listens. VI: `lateMs`: như trên máy bận, chừng này lâu nó mới nghe.
setTimeout(() => server.listen(pipe, () =>
   writeFileSync(
      join(home, 'daemon.json'),
      JSON.stringify({
         pid: process.pid,
         pipe,
         token: 't',
         version: as.version,
         protocol: as.protocol,
      })
   )
), as.lateMs ?? 0);
