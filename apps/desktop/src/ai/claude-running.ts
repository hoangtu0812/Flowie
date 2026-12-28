// The Claude Code sessions running on this computer, from the record each one keeps while it runs
// (~/.claude/sessions/<pid>.json). It is how a `claude` the person typed is known: Flowie's hooks are only in the commands Flowie
// types. The record is Claude Code's own and may change with a version: one that does not read as expected counts as none.
// VI: Các phiên Claude Code đang chạy trên máy, theo bản ghi mà mỗi phiên giữ trong lúc chạy (~/.claude/sessions/<pid>.json). Đây là
// VI: cách biết một lệnh `claude` do người dùng tự gõ: hook của Flowie chỉ nằm trong lệnh Flowie gõ. Bản ghi là của riêng Claude Code
// VI: và có thể đổi theo phiên bản: bản nào không đọc được như mong đợi thì coi như không có.
import { readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { listProcesses, type Sessions } from './processes';

// `status` is what it says it does: `busy`, `waiting` for the person, or `idle`. VI: `status` là điều nó tự báo đang làm: `busy`, `waiting` là chờ người dùng, hoặc `idle`.
export type RunningClaude = { pid: number; sessionId: string; startedAt: number; status?: string };

// FLOWIE_HISTORY_HOME is the tests' home, as in session-history.ts. VI: FLOWIE_HISTORY_HOME là thư mục nhà của test, như trong session-history.ts.
const folder = () => {
   const home = process.env.FLOWIE_HISTORY_HOME;
   return join(home ? join(home, '.claude') : process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), 'sessions');
};

export function runningClaude(pid: number): RunningClaude | undefined {
   try {
      const { sessionId, startedAt, kind, status } = JSON.parse(readFileSync(join(folder(), `${pid}.json`), 'utf8'));
      if (typeof sessionId !== 'string' || typeof startedAt !== 'number' || (kind && kind !== 'interactive')) return undefined;
      return { pid, sessionId, startedAt, ...(typeof status === 'string' && { status }) };
   } catch {
      return undefined;
   }
}

// Every one with a record. VI: Mọi phiên có bản ghi.
function allRunning() {
   try {
      return readdirSync(folder()).flatMap((name) => runningClaude(Number(/^(\d+)\.json$/.exec(name)?.[1])) ?? []);
   } catch {
      return [];
   }
}

// Whether a session surely is at rest: its newest record says so, as a process that crashed leaves its own behind and the session may
// have been resumed since. Without a record that tells, the answer is no.
// VI: Một phiên có chắc chắn đang nghỉ không: bản ghi mới nhất của nó nói vậy, vì tiến trình bị sập để lại bản ghi của mình và phiên có thể
// VI: đã được nối lại sau đó. Không có bản ghi cho biết thì câu trả lời là không.
export const claudeRests = (sessionId?: string) =>
   allRunning()
      .filter((one) => one.sessionId === sessionId)
      .sort((a, b) => b.startedAt - a.startedAt)[0]?.status === 'idle';

// The one started in this terminal since then. The processes are listed only when a session began at that time, since
// listing them takes Windows a second or two. The first to start is the one typed; others may have been started by it.
// VI: Phiên được mở trong terminal này từ lúc đó. Chỉ liệt kê tiến trình khi có phiên bắt đầu vào lúc ấy, vì việc này mất của Windows
// VI: một hai giây. Phiên mở đầu tiên là phiên được gõ; các phiên khác có thể do chính nó mở.
export async function claudeIn(ptyId: string, since: number, sessions: Sessions) {
   const begun = allRunning()
      .filter(({ startedAt }) => startedAt >= since)
      .sort((a, b) => a.startedAt - b.startedAt);
   if (!begun.length) return undefined;
   const { rows } = await listProcesses(sessions);
   const here = new Set(rows.filter((row) => row.ptyId === ptyId).map(({ pid }) => pid));
   return begun.find(({ pid }) => here.has(pid));
}
