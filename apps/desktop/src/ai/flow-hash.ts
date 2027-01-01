// What a plan's `hash` is made of (flow-plan.ts): all the person reads on its card and all that will run, with the keys in one order, so a
// plan that was saved and read again has the same. flow-pm.ts writes it; flow-runs.ts works it out anew before anything begins.
// VI: `hash` của một kế hoạch được tính từ đâu (flow-plan.ts): mọi thứ người dùng đọc trên thẻ và mọi thứ sẽ chạy, với các khoá theo một thứ tự,
// VI: nên kế hoạch đã lưu rồi đọc lại vẫn ra như cũ. flow-pm.ts ghi nó; flow-runs.ts tính lại trước khi bất cứ gì bắt đầu.
import { createHash } from 'node:crypto';
import type { Flow } from './flow';
import type { Plan } from './flow-plan';

const ordered = (_: string, value: unknown) =>
   value && typeof value === 'object' && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).toSorted(([one], [other]) => (one < other ? -1 : 1))) : value;

export const hashOf = ({ id, rev, task, goal, steps, files, after, todo, mind, newTask }: Omit<Plan, 'hash'>, flow: Flow) =>
   // The last three are not in a plan from before 0.61.0, and left out of its text then, so its hash stays. VI: Ba mục cuối không có trong kế hoạch từ trước 0.61.0, và khi đó không nằm trong chuỗi, nên hash của nó giữ nguyên.
   createHash('sha256').update(JSON.stringify({ id, rev, task, goal, steps, files, after, todo, mind, newTask, flow }, ordered)).digest('hex');
