// Records crashes on this computer (DTD-2043): errors of the window, the app and the session daemon go to crashes.log in
// the profile, one JSON line each. Nothing is sent anywhere; the person saves a copy from Settings › General.
// An error's message can quote what it failed on (a chat, a key, a path), so a line holds the kind of error, its code and
// where in Flowie's code it happened, and the message only when it is one of the engine's own, which quote only code.
// VI: Ghi lại các lần lỗi ngay trên máy này (DTD-2043): lỗi của cửa sổ, app và daemon phiên vào crashes.log trong profile, mỗi lỗi
// VI: một dòng JSON. Không gửi đi đâu; người dùng lưu một bản từ Settings › Chung.
// VI: Thông báo lỗi có thể trích thứ gây lỗi (chat, khoá, đường dẫn), nên mỗi dòng chỉ có loại lỗi, mã lỗi và chỗ xảy ra trong mã
// VI: của Flowie; thông báo chỉ giữ khi là câu của chính engine, loại chỉ trích mã nguồn.
import { appendFileSync, mkdirSync, readFileSync, renameSync, statSync } from 'node:fs';
import { join } from 'node:path';

export type CrashPart = 'window' | 'app' | 'sessions';

// Two files of this size at most: the one written to and the one before it. VI: Nhiều nhất hai file cỡ này: file đang ghi và file trước nó.
const MOST_BYTES = 256 * 1024;
// An error that repeats without end must not push the others out. VI: Lỗi lặp mãi không được đẩy các lỗi khác ra khỏi file.
const MOST_PER_RUN = 100;
const SAFE_MESSAGES = [
   /^Cannot (read|set) properties of (undefined|null)( \((reading|setting) '[A-Za-z_$][\w$]{0,40}'\))?$/,
   /^[A-Za-z_$][\w$.]{0,80} is not (a function|a constructor|defined|iterable)$/,
   /^Maximum call stack size exceeded$/,
   /^Assignment to constant variable\.$/,
   /^Invalid array length$/,
   /^Minified React error #\d+/,
];

let written = 0;
const file = (home: string) => join(home, 'crashes.log');

// The lines after the message, which the stack repeats and which may itself look like a frame. A frame's path keeps its last part.
// VI: Các dòng sau thông báo lỗi, thứ stack lặp lại và có thể trông giống một khung gọi. Đường dẫn trong khung chỉ giữ phần cuối.
function framesOf(stack: string, message: string) {
   const lines = stack.slice(Math.max(0, stack.indexOf(message)) + message.length).split('\n');
   return lines.slice(lines.findLastIndex((line) => line.trim() && !/^\s+at /.test(line)) + 1);
}

export function describeError(cause: unknown) {
   const { name, message, code, stack } = (cause && typeof cause === 'object' ? cause : {}) as Partial<Record<string, unknown>>;
   const safe = typeof message === 'string' && SAFE_MESSAGES.map((shape) => shape.exec(message)?.[0]).find(Boolean);
   return {
      name: typeof name === 'string' && /^\w{1,60}$/.test(name) ? name : 'Error',
      ...(safe && { message: safe }),
      ...(typeof code === 'string' && /^[A-Z][A-Z0-9_]{1,40}$/.test(code) && { code }),
      stack: framesOf(typeof stack === 'string' ? stack : '', typeof message === 'string' ? message : '')
         .map((line) => /^\s+at (?:(?:async |new )?([\w$.<>]{1,80}) (?:\[as [\w$.]{1,80}\] )?\()?(.*?)(:\d+:\d+)\)?$/.exec(line))
         .filter((frame) => !!frame)
         .slice(0, 15)
         .map(([, called, path, place]) => `${called ? `${called} ` : ''}${path.split(/[\\/]/).pop()!.slice(0, 80)}${place}`),
   };
}

export function recordCrash(home: string, part: CrashPart, version: string, what: { cause: unknown } | { gone: string }) {
   if (written >= MOST_PER_RUN) return;
   written += 1;
   const line = { at: new Date().toISOString(), version, part, ...('gone' in what ? what : describeError(what.cause)) };
   try {
      mkdirSync(home, { recursive: true });
      if ((statSync(file(home), { throwIfNoEntry: false })?.size ?? 0) > MOST_BYTES) renameSync(file(home), `${file(home)}.1`);
      appendFileSync(file(home), `${JSON.stringify(line)}\n`, { mode: 0o600 });
   } catch (cause) {
      console.error('[crash-log] not written:', cause);
   }
}

// The errors nobody caught in this process. The monitor only listens: Electron still does what it does with them.
// VI: Các lỗi không ai bắt trong tiến trình này. Monitor chỉ nghe: Electron vẫn xử lý chúng như trước.
export function watchErrors(home: string, part: CrashPart, version: string) {
   process.on('uncaughtExceptionMonitor', (cause) => recordCrash(home, part, version, { cause }));
   process.on('unhandledRejection', (cause) => {
      console.error('Unhandled rejection:', cause);
      recordCrash(home, part, version, { cause });
   });
}

export function readCrashes(home: string) {
   const read = (path: string) => {
      try {
         return readFileSync(path, 'utf8');
      } catch {
         return '';
      }
   };
   return `${read(`${file(home)}.1`)}${read(file(home))}`;
}
