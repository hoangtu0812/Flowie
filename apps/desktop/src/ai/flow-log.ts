// What happened in each run of a flow (DTD-2329), in order and only ever added to: the briefs, the reports, the questions and the
// person's answers, which the Team tile shows as a conversation. One file for each run, one entry on a line, each with a mark only
// Flowie can make (sealed.ts), so a line an agent writes there itself is never shown as something the person said or allowed.
// Nothing is decided by it: the rules read only the run (flow-runs.ts).
// VI: Những gì đã xảy ra trong mỗi lần chạy quy trình (DTD-2329), theo thứ tự và chỉ ghi thêm: đề bài, báo cáo, câu hỏi và câu trả lời của
// VI: người dùng, thứ mà ô Đội hiện thành cuộc trò chuyện. Mỗi lần chạy một file, mỗi mục một dòng, mỗi dòng có dấu chỉ Flowie tạo được
// VI: (sealed.ts), nên dòng do agent tự ghi vào đó không bao giờ hiện thành điều người dùng đã nói hay đã cho phép. Không gì được quyết
// VI: định dựa vào nó: các luật chỉ đọc lần chạy (flow-runs.ts).
import { appendFileSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { StepKind, Words } from './flow';
import type { Ask } from './flow-runs';
import { sealHolds, sealOf } from './sealed';
import type { AgentId } from './types';

// The files a step changed; `more` counts those left out of a long list. VI: Các file một bước đã đổi; `more` đếm số file bị bỏ bớt khi danh sách dài.
export type Changed = { files: { path: string; plus: number; minus: number }[]; more?: number };
export type FlowEntry = { n: number; at: number } & (
   | { kind: 'start'; flow: string; task: { identifier?: string; title: string }; steps: { id: string; kind: StepKind; name: Words; icon: string; agent?: AgentId }[]; agent?: AgentId }
   | { kind: 'brief'; step: string; text: string; round: number; agent?: AgentId }
   | { kind: 'report'; step: string; text?: string; verdict?: 'pass' | 'fail'; commit?: string; changed?: Changed }
   // The agent failed, ran out of usage, was passed over, has to do it again, or is back at work. VI: Agent bị lỗi, hết hạn mức, được bỏ qua, phải làm lại, hoặc đã làm việc trở lại.
   | { kind: 'broke' | 'limit' | 'skip' | 'redo' | 'again'; step: string; note?: Words }
   | { kind: 'back'; from: string[]; to: string[]; round: number }
   | { kind: 'ask'; ask: Ask }
   | { kind: 'answer'; ask: string; step: string; option: string; label?: Words; words?: string; commit?: string; by: string }
   | { kind: 'gone'; ask: string }
   // Words of the person, and of a bot; without `step` to or from the lead. `by`: the PM of the room said it, not the person. `to`: the bot asked the PM.
   // VI: Lời của người dùng, và của một bot; không có `step` thì là với trưởng nhóm. `by`: PM của phòng nói, không phải người dùng. `to`: bot hỏi PM.
   | { kind: 'say' | 'said'; step?: string; text: string; by?: 'pm'; to?: 'pm' }
   // Words for a bot that never began, as the task ended first. VI: Lời gửi một bot chưa hề bắt đầu, vì task kết thúc trước.
   | { kind: 'unsent'; step: string; text: string; by?: 'pm' }
   | { kind: 'end'; how: 'done' | 'stopped' }
);
export type Bare<T> = T extends unknown ? Omit<T, 'n' | 'at'> : never;
export type NewEntry = Bare<FlowEntry>;

// Another journal of the same kind has entries of its own: the room of a project's PM (flow-pm.ts). VI: Nhật ký khác cùng kiểu có các mục riêng: phòng PM của một dự án (flow-pm.ts).
export class FlowLogs<Entry extends { n: number; at: number } = FlowEntry> {
   private key = '';
   private readonly last = new Map<string, number>();

   constructor(
      private readonly folder: string,
      key: Promise<string>
   ) {
      key.then((known) => (this.key = known), () => {});
   }

   // A run's id is made by Flowie, but the window names it, so it never becomes another path. VI: Mã lần chạy do Flowie tạo, nhưng cửa sổ là nơi gửi nó tới, nên nó không bao giờ thành đường dẫn khác.
   private fileOf(runId: string) {
      if (!/^[\w-]{1,60}$/.test(runId)) throw new Error('Not a run.');
      return join(this.folder, `${runId}.log`);
   }

   // The entries after number `after`. A line without the right mark, for this run and in its order, is left out.
   // VI: Các mục sau số `after`. Dòng không mang đúng dấu, của đúng lần chạy này và đúng thứ tự, thì bị bỏ.
   // shortcut: reads the whole file each time; keep an offset once one run's log grows past a few megabytes.
   // VI: shortcut: mỗi lần đọc cả file; khi nhật ký của một lần chạy lớn hơn vài megabyte thì giữ vị trí đã đọc.
   read(runId: string, after = 0): Entry[] {
      if (!this.key) return [];
      let lines: string[];
      try {
         lines = readFileSync(this.fileOf(runId), 'utf8').split('\n');
      } catch (cause) {
         if ((cause as NodeJS.ErrnoException).code === 'ENOENT') return [];
         throw cause;
      }
      const entries: Entry[] = [];
      for (const line of lines) {
         const [seal, words] = [line.slice(0, 64), line.slice(65)];
         if (!words || !sealHolds(seal, this.key, `flow-log ${runId}`, words)) continue;
         const entry = JSON.parse(words) as Entry;
         if (entry.n > (entries.at(-1)?.n ?? 0)) entries.push(entry);
      }
      return entries.filter(({ n }) => n > after);
   }

   // A run goes on also when this cannot be written. Each entry begins its own line, so one cut off by a crash spoils no other.
   // VI: Không ghi được thì lần chạy vẫn đi tiếp. Mỗi mục tự mở dòng của nó, nên mục bị cắt ngang khi sập không làm hỏng mục nào khác.
   add(runId: string, entries: Bare<Entry>[], at = Date.now()) {
      if (!this.key || !entries.length) return;
      try {
         let n = this.last.get(runId) ?? this.read(runId).at(-1)?.n ?? 0;
         const lines = entries.map((entry) => {
            const words = JSON.stringify({ n: (n += 1), at, ...entry });
            return `\n${sealOf(this.key, `flow-log ${runId}`, words)} ${words}`;
         });
         mkdirSync(this.folder, { recursive: true });
         appendFileSync(this.fileOf(runId), lines.join(''), { mode: 0o600 });
         this.last.set(runId, n);
         return n;
      } catch (cause) {
         console.error('[daemon] flow log:', cause);
      }
   }

   drop(runId: string) {
      this.last.delete(runId);
      rmSync(this.fileOf(runId), { force: true });
   }
}
