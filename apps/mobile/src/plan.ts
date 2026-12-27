// The to-do list an agent keeps, worked out from its chat as Desktop does (apps/desktop/src/ai-ui/chat/activity.ts, `planOf`): the two
// must say the same. VI: Danh sách việc agent đang giữ, tính từ chat như Desktop (`planOf` trong apps/desktop/src/ai-ui/chat/activity.ts):
// VI: hai bên phải cho cùng kết quả.
type Said = { kind: string; name?: string; input?: { [key: string]: unknown }; result?: string; parent?: string; isError?: boolean };

export type Step = { text: string; status: 'done' | 'now' | 'todo' };
const STEP: Record<string, Step['status']> = { completed: 'done', in_progress: 'now', inProgress: 'now' };
const stepOf = (text: unknown, status: unknown): Step => ({ text: String(text ?? ''), status: STEP[String(status)] ?? 'todo' });

// The to-do list the agent keeps, as it stands now (DTD-1820): Claude Code changes one task at a time or, in older
// versions, writes the whole list; the other agents send the whole plan. A finished list goes with the next message,
// an unfinished one once a later turn ends well without touching it, and any list when another agent takes over.
// VI: Danh sách việc agent đang giữ, đúng như lúc này (DTD-1820): Claude Code đổi từng việc một, hoặc ở bản cũ thì ghi cả
// VI: danh sách; các agent khác gửi cả kế hoạch. Danh sách đã xong mất khi có tin nhắn kế tiếp, danh sách còn dở mất khi một
// VI: lượt sau kết thúc tốt mà không đụng tới nó, và danh sách nào cũng mất khi agent khác tiếp quản.
export function planOf(records: Said[]): Step[] {
   let steps = new Map<string, Step>();
   let touched = false;
   for (const record of records) {
      if (record.kind === 'switch') steps = new Map();
      else if (record.kind === 'user') {
         if ([...steps.values()].every(({ status }) => status === 'done')) steps = new Map();
      } else if (record.kind === 'turn') {
         if (!touched && !record.isError) steps = new Map();
         touched = false;
      }
      if (record.kind !== 'tool' || !record.name || !record.input || record.parent || record.isError) continue;
      const { name, input } = record;
      const whole = name === 'TodoWrite' ? input.todos : name === 'UpdatePlan' ? input.plan : undefined;
      if (Array.isArray(whole)) {
         steps = new Map(whole.map((one, index) => [String(index), stepOf(one?.content ?? one?.step, one?.status)]));
      } else if (name === 'TaskCreate') {
         // Its number is only in the answer: "Task #3 created successfully: …". VI: Số của nó chỉ có trong câu trả lời.
         const id = /#(\w+)/.exec(record.result ?? '')?.[1];
         if (id) steps.set(id, stepOf(input.subject, 'pending'));
      } else if (name === 'TaskUpdate') {
         const id = String(input.taskId);
         const step = steps.get(id);
         if (input.status === 'deleted') steps.delete(id);
         else if (step) steps.set(id, { text: input.subject ? String(input.subject) : step.text, status: input.status ? stepOf('', input.status).status : step.status });
      } else continue;
      touched = true;
   }
   return [...steps.values()].filter(({ text }) => text);
}
