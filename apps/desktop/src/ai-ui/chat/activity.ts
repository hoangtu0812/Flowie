// What an agent is doing and has done, in the words Orca's chat uses: consecutive steps fold into "Ran 4
// commands · 1 failed" ("Running 2 commands" while one runs), worker updates into "3 updates", and the
// step running now, with how long, becomes the line the sidebar, the "N running" list and Activity show.
// VI: Agent đang làm gì và đã làm gì, theo cách chat của Orca diễn đạt: các bước liên tiếp gộp thành "Ran 4 commands ·
// VI: 1 failed" ("Running 2 commands" khi còn lệnh đang chạy), cập nhật của worker gộp thành "3 updates", và bước đang chạy
// VI: cùng thời gian của nó thành dòng mà sidebar, danh sách "N running" và Activity hiện.
import type { ChatRecord } from '../../ai/types';

type Tool = Extract<ChatRecord, { kind: 'tool' }>;
export type WorkItem =
   | { kind: 'one'; record: ChatRecord }
   | { kind: 'steps'; records: ChatRecord[] }
   | { kind: 'updates'; records: ChatRecord[] };

// Tools that run a command, by each agent's name for them. VI: Tool chạy lệnh, theo tên mỗi agent đặt.
export const isCommand = (name: string) => /^(Bash|PowerShell|shell|local_shell|exec_command|run_command)$/i.test(name);

const topLevel = (record: ChatRecord) => !('parent' in record && record.parent);
const isStep = (record: ChatRecord) => topLevel(record) && (record.kind === 'tool' || record.kind === 'thinking');
// A started worker keeps its own card, with its live state, and a task given to a worker stays in view as
// what it was asked to do, an offered bot waits on its card, and what bots ask each other shows where it stands; only workers' updates and bot notes fold together.
// VI: Worker vừa mở giữ thẻ riêng, kèm trạng thái trực tiếp, và task giao cho worker luôn hiện như việc nó được giao, bot được đề xuất chờ trên thẻ của nó, và việc các bot nhờ nhau hiện đang tới đâu; chỉ
// VI: cập nhật của worker và ghi chú của bot được gộp lại với nhau.
const isUpdate = (record: ChatRecord) => (record.kind === 'orchestration' && record.event === 'update' && !record.mail) || (record.kind === 'bot' && !['offer', 'asked', 'given'].includes(record.event));

// Records grouped as Orca shows a turn: runs of two or more tool steps, and of two or more updates.
// VI: Bản ghi gom như Orca hiện một lượt: chuỗi từ hai bước tool trở lên, và từ hai cập nhật trở lên.
export function groupWork(records: ChatRecord[]): WorkItem[] {
   const items: WorkItem[] = [];
   let at = 0;
   while (at < records.length) {
      const record = records[at];
      const run = (keep: (one: ChatRecord) => boolean) => {
         let end = at;
         // Nested steps (a subagent's) travel with the run they sit in. VI: Bước lồng (của subagent) đi cùng chuỗi chứa nó.
         while (end < records.length && (keep(records[end]) || (end > at && !topLevel(records[end])))) end += 1;
         return records.slice(at, end);
      };
      if (isStep(record)) {
         const steps = run(isStep);
         if (steps.filter((one) => one.kind === 'tool' && topLevel(one)).length >= 2) {
            items.push({ kind: 'steps', records: steps });
            at += steps.length;
            continue;
         }
      } else if (isUpdate(record)) {
         const updates = run(isUpdate);
         if (updates.length >= 2) {
            items.push({ kind: 'updates', records: updates });
            at += updates.length;
            continue;
         }
      }
      items.push({ kind: 'one', record });
      at += 1;
   }
   return items;
}

// "Ran 4 commands, used 2 tools · 1 failed", or "Running 2 commands" with the one running now.
// VI: "Ran 4 commands, used 2 tools · 1 failed", hoặc "Running 2 commands" kèm lệnh đang chạy.
export function stepsSummary(records: ChatRecord[]) {
   const tools = records.filter((one): one is Tool => one.kind === 'tool' && topLevel(one));
   const commands = tools.filter((one) => isCommand(one.name)).length;
   const others = tools.length - commands;
   const failed = tools.filter((one) => one.done && one.isError).length;
   const running = tools.find((one) => !one.done);
   const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;
   const parts = [commands ? plural(commands, 'command') : '', others ? `${commands ? 'used ' : ''}${plural(others, 'tool')}` : '']
      .filter(Boolean)
      .join(', ');
   return {
      label: `${running ? (commands ? 'Running' : 'Using') : commands ? 'Ran' : 'Used'} ${parts}`,
      failed,
      running,
   };
}

// The step running now in a chat, for the sidebar and "N running": what, and since when.
// VI: Bước đang chạy trong một chat, cho sidebar và "N running": làm gì, từ lúc nào.
export function runningStep(records: ChatRecord[]): Tool | undefined {
   for (let at = records.length - 1; at >= 0; at -= 1) {
      const record = records[at];
      if (record.kind === 'user' || record.kind === 'turn') return undefined;
      if (record.kind === 'tool' && !record.done) return record;
   }
   return undefined;
}

// A chat's name for the sidebar: the coordinator's task for a worker, else the first request.
// VI: Tên chat cho sidebar: task của coordinator với worker, không thì yêu cầu đầu tiên.
export function firstAsk(records: ChatRecord[]) {
   for (const record of records) {
      if (record.kind === 'user' && record.text.trim()) return record.text;
      if (record.kind === 'orchestration' && record.event === 'task') return record.text;
   }
   return '';
}

// "4s", "1m 12s", as Orca writes how long something took. VI: "4s", "1m 12s", như Orca ghi thời gian một việc.
export function took(ms: number) {
   const seconds = Math.max(0, Math.round(ms / 1000));
   return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}
