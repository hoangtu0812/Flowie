// JSON-RPC over an agent's stdio, one JSON message per line, as `codex app-server` and ACP servers
// such as `agy acp` speak it: requests with ids and a timeout, notifications, and requests from the
// agent answered later. ACP marks each message with "jsonrpc": "2.0"; Codex's app-server leaves it out.
// VI: JSON-RPC qua stdio của agent, mỗi dòng một JSON, như `codex app-server` và các server ACP như
// VI: `agy acp` dùng: request có id và timeout, notification, và request từ agent được trả lời sau. ACP
// VI: gắn "jsonrpc": "2.0" vào mỗi tin; app-server của Codex thì không.
import type { ChildProcessWithoutNullStreams } from 'node:child_process';

// A line longer than this is not a message an agent would send. VI: Dòng dài hơn mức này không phải tin agent gửi.
const MOST_LINE = 64 * 1024 * 1024;
const REQUEST_TIMEOUT = 60_000;

type Json = Record<string, unknown>;

export class Connection {
   private nextId = 1;
   private buffer = '';
   private readonly waiting = new Map<
      number,
      { resolve: (value: Json) => void; reject: (error: Error) => void; timer: NodeJS.Timeout }
   >();
   stderr = '';

   constructor(
      private readonly child: ChildProcessWithoutNullStreams,
      private readonly onNotification: (method: string, params: Json) => void,
      private readonly onRequest: (id: number | string, method: string, params: Json) => void,
      private readonly marked = false
   ) {
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk: string) => this.read(chunk));
      child.stderr.setEncoding('utf8');
      child.stderr.on('data', (chunk: string) => {
         this.stderr = (this.stderr + chunk).slice(-4000);
      });
      child.stdin.on('error', () => {});
   }

   private read(chunk: string) {
      this.buffer += chunk;
      if (this.buffer.length > MOST_LINE) {
         this.buffer = '';
         return;
      }
      let end: number;
      while ((end = this.buffer.indexOf('\n')) >= 0) {
         const line = this.buffer.slice(0, end).trim();
         this.buffer = this.buffer.slice(end + 1);
         if (!line) continue;
         let message: Json;
         try {
            message = JSON.parse(line) as Json;
         } catch {
            continue;
         }
         // A line that parses to null, a number, a string or an array is no message; reading its fields would
         // throw inside the stream callback, out of every caller's catch, and take the daemon down.
         // VI: Dòng parse ra null, số, chuỗi hay mảng không phải tin nhắn; đọc trường của nó sẽ ném lỗi trong callback
         // VI: của stream, ngoài mọi catch của bên gọi, và làm sập daemon.
         if (!message || typeof message !== 'object' || Array.isArray(message)) continue;
         const id = message.id as number | string | undefined;
         if (typeof message.method === 'string') {
            const params = (message.params ?? {}) as Json;
            if (id !== undefined && id !== null) this.onRequest(id, message.method, params);
            else this.onNotification(message.method, params);
         } else if (typeof id === 'number' && this.waiting.has(id)) {
            const wait = this.waiting.get(id)!;
            this.waiting.delete(id);
            clearTimeout(wait.timer);
            const error = message.error as { message?: string; data?: unknown } | undefined;
            // ACP agents put the useful words in `data`. VI: Agent ACP đặt phần lời hữu ích trong `data`.
            const detail =
               typeof error?.data === 'string'
                  ? error.data
                  : typeof (error?.data as Json | undefined)?.message === 'string'
                    ? String((error!.data as Json).message)
                    : '';
            if (error)
               wait.reject(
                  new Error(
                     [error.message, detail].filter(Boolean).join(': ') ||
                        'The agent refused the request.'
                  )
               );
            else wait.resolve((message.result ?? {}) as Json);
         }
      }
   }

   private write(message: Json) {
      if (!this.child.stdin.writable) return;
      const marked = this.marked ? { jsonrpc: '2.0', ...message } : message;
      this.child.stdin.write(`${JSON.stringify(marked)}\n`);
   }

   // A turn lasts as long as the agent works, so its request is sent with no time limit (0).
   // VI: Một lượt kéo dài bằng thời gian agent làm, nên request của nó không giới hạn thời gian (0).
   request(method: string, params: Json, timeout = REQUEST_TIMEOUT) {
      const id = this.nextId++;
      return new Promise<Json>((resolve, reject) => {
         const timer = setTimeout(
            () => {
               this.waiting.delete(id);
               reject(new Error(`The agent did not answer ${method}.`));
            },
            timeout || 2 ** 31 - 1
         );
         this.waiting.set(id, { resolve, reject, timer });
         this.write({ id, method, params });
      });
   }

   notify(method: string, params?: Json) {
      this.write(params ? { method, params } : { method });
   }

   reply(id: number | string, result: Json) {
      this.write({ id, result });
   }

   refuse(id: number | string, message: string) {
      this.write({ id, error: { code: -32601, message } });
   }

   // Every request still waiting fails when the server is gone. VI: Mọi yêu cầu đang chờ đều lỗi khi server mất.
   dropAll(error: Error) {
      for (const [, wait] of this.waiting) {
         clearTimeout(wait.timer);
         wait.reject(error);
      }
      this.waiting.clear();
   }
}
