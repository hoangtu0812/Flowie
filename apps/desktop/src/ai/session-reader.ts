// Asks the worker that reads agent session history (session-history-worker.ts). The window's process and the session daemon,
// which answers a phone also while the window is closed, each keep one; it starts with the first question.
// VI: Hỏi worker đọc lịch sử phiên agent (session-history-worker.ts). Tiến trình của cửa sổ và daemon phiên, nơi trả lời điện thoại
// VI: cả khi cửa sổ đã đóng, mỗi bên giữ một bộ đọc; nó khởi động ở câu hỏi đầu tiên.
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { Problem } from './git';
import type { HistorySession } from './session-history';
import type { ChatRecord } from './types';

export type Listed = HistorySession & { search: string };

const GONE = ['Không còn thấy phiên này.', 'This session is no longer there.'] as const;

export class SessionReader {
   private worker: Worker | undefined;
   private nextAsk = 1;
   private readonly waiting = new Map<number, { resolve: (value: unknown) => void; reject: (cause: Error) => void }>();
   private readonly known = new Map<string, HistorySession>();

   private ask<T>(kind: 'list' | 'transcript', key?: string) {
      if (!this.worker) {
         const worker = new Worker(join(__dirname, 'session-history-worker.js').replace(/app\.asar([\\/])/, 'app.asar.unpacked$1'));
         worker.on('message', ({ id, value, error }: { id: number; value?: unknown; error?: string }) => {
            const wait = this.waiting.get(id);
            this.waiting.delete(id);
            if (error) wait?.reject(new Error(error));
            else wait?.resolve(value);
         });
         worker.on('error', (cause) => {
            for (const [, wait] of this.waiting) wait.reject(cause as Error);
            this.waiting.clear();
            this.worker = undefined;
         });
         worker.unref();
         this.worker = worker;
      }
      const id = this.nextAsk++;
      return new Promise<T>((resolve, reject) => {
         this.waiting.set(id, { resolve: resolve as (value: unknown) => void, reject });
         this.worker!.postMessage({ id, kind, key });
      });
   }

   async list() {
      const sessions = await this.ask<Listed[]>('list');
      this.known.clear();
      for (const session of sessions) this.known.set(session.key, session);
      return sessions;
   }

   get listed() {
      return this.known.size > 0;
   }

   // Only a session of the last list has a key that opens it. VI: Chỉ phiên có trong danh sách gần nhất mới có khoá mở được nó.
   find(key: string) {
      const session = this.known.get(key);
      if (!session) throw new Problem(...GONE);
      return session;
   }

   // The file may have been deleted since the list, or be locked. The system's own words name its full path, which a phone must not get.
   // VI: File có thể đã bị xoá từ lúc liệt kê, hoặc đang bị khoá. Lời báo của hệ thống nêu cả đường dẫn, thứ mà điện thoại không được nhận.
   transcript = (key: string) =>
      this.ask<ChatRecord[]>('transcript', key).catch((cause: Error) => {
         throw /ENOENT/.test(cause.message) ? new Problem(...GONE) : new Problem('Không đọc được phiên này.', 'This session could not be read.');
      });
}
