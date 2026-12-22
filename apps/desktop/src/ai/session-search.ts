// Whether an agent's own session already holds a piece of mail, by the mail id Flowie writes at its end. Flowie
// notes a mail id in the chat's journal right before the agent gets it (chat.ts `deliver`); when Flowie stopped
// before the agent showed it took the message, only the agent's session can tell whether it did.
// VI: Phiên riêng của agent đã có một lá thư chưa, theo mã thư Flowie ghi ở cuối thư. Flowie ghi mã thư vào journal của
// VI: chat ngay trước khi agent nhận (`deliver` trong chat.ts); khi Flowie dừng trước lúc agent cho thấy đã nhận tin, chỉ
// VI: phiên của agent mới cho biết.
import { closeSync, openSync, readdirSync, readFileSync, readSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { AgentId } from './types';

// The message is the last thing the session got, so the end of a long file is enough. A database's pages are in no
// order, so it is read whole or, past this size, not at all.
// VI: Tin nhắn là thứ cuối cùng phiên nhận, nên chỉ cần đọc phần cuối của file dài. Trang của cơ sở dữ liệu không theo
// VI: thứ tự nào, nên file được đọc trọn, hoặc không đọc nếu quá cỡ này.
const MOST_BYTES = 64 * 1024 * 1024;
const homeOf = () => process.env.FLOWIE_HISTORY_HOME || homedir();

function tail(file: string) {
   const size = statSync(file).size;
   const buffer = Buffer.alloc(Math.min(size, MOST_BYTES));
   const handle = openSync(file, 'r');
   try {
      readSync(handle, buffer, 0, buffer.length, size - buffer.length);
   } finally {
      closeSync(handle);
   }
   return buffer.toString('utf8');
}

function claudeFile(sessionId: string) {
   const projects = join(homeOf(), '.claude', 'projects');
   for (const project of readdirSync(projects)) {
      const file = join(projects, project, `${sessionId}.jsonl`);
      if (statSync(file, { throwIfNoEntry: false })?.isFile()) return file;
   }
   return undefined;
}

function codexFile(threadId: string) {
   const sessions = join(homeOf(), '.codex', 'sessions');
   const name = readdirSync(sessions, { recursive: true, encoding: 'utf8' }).find((path) => path.endsWith(`${threadId}.jsonl`));
   return name ? join(sessions, name) : undefined;
}

// true: it is there; false: it is not; undefined: this agent's session cannot be read for sure.
// VI: true: đã có; false: không có; undefined: không đọc chắc được phiên của agent này.
export function sessionHolds(agent: AgentId, sessionId: string | undefined, mailId: string): boolean | undefined {
   if (!sessionId || !/^[\w-]{6,128}$/.test(sessionId)) return false;
   try {
      if (agent === 'claude') {
         const file = claudeFile(sessionId);
         // Claude Code also notes a message still waiting in its own queue, which a resumed session does not have.
         // VI: Claude Code cũng ghi tin còn chờ trong hàng đợi của chính nó, thứ mà phiên được resume không có.
         return !!file && tail(file).split('\n').some((line) => line.includes(mailId) && /"type":"user"/.test(line));
      }
      if (agent === 'codex') {
         const file = codexFile(sessionId);
         return !!file && tail(file).includes(mailId);
      }
      const database =
         agent === 'antigravity'
            ? join(homeOf(), '.gemini', 'antigravity-cli', 'conversations', `${sessionId}.db`)
            : join(homeOf(), '.local', 'share', 'opencode', 'opencode.db');
      const found = [database, `${database}-wal`].some((file) => {
         const size = statSync(file, { throwIfNoEntry: false })?.size ?? 0;
         return size > 0 && size <= MOST_BYTES && readFileSync(file).includes(mailId);
      });
      return found || undefined;
   } catch {
      return undefined;
   }
}
