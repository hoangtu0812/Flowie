// What the Tasks tile shows of the tasks it read, and where a bar of its chart stands (DTD-2132). Nothing here reads or draws.
// VI: Ô Tasks hiện gì từ các task đã đọc, và thanh trên biểu đồ nằm ở đâu (DTD-2132). Ở đây không đọc và không vẽ gì.
import type { FlowieTask, FlowieTeam, Named } from '../ai/types';

export type TaskView = 'board' | 'list' | 'gantt';
export type TaskZoom = 'week' | 'month' | 'quarter';
export type TaskPrefs = { view: TaskView; zoom: TaskZoom; mine: boolean; priority: FlowieTask['priority'] | ''; subProject?: Named; label?: Named; done: boolean };

const RANK: Record<FlowieTask['priority'], number> = { URGENT: 0, HIGH: 1, MEDIUM: 2, LOW: 3, NONE: 4 };
const isDone = ({ category }: Pick<FlowieTask, 'category'>) => category === 'COMPLETED' || category === 'CANCELED';

const has = (all: Named[] | undefined, one: Named | undefined) => !one || !!all?.some(({ id }) => id === one.id);

// The tasks the tile shows: what the filters leave, the most pressing first. VI: Các task mà ô hiện: phần bộ lọc để lại, việc gấp nhất trước.
export function shownTasks(tasks: FlowieTask[], { mine, priority, subProject, label, done }: Pick<TaskPrefs, 'mine' | 'priority' | 'subProject' | 'label' | 'done'>, words: string, me: string | undefined, plain: (text: string) => string) {
   const wanted = plain(words.trim());
   return tasks
      .filter((task) => (done || !isDone(task)) && (!mine || !me || task.assigneeId === me) && (!priority || task.priority === priority) && has(task.subProjects, subProject) && has(task.labels, label) && (!wanted || plain(`${task.identifier} ${task.title}`).includes(wanted)))
      .sort((one, other) => RANK[one.priority] - RANK[other.priority] || (one.dueDate ?? '9999').localeCompare(other.dueDate ?? '9999') || other.updatedAt.localeCompare(one.updatedAt));
}

// What a filter offers: what the tasks read have, by name, and always the one chosen, which no task may have any more.
// VI: Những gì một bộ lọc đưa ra: thứ các task đã đọc đang có, xếp theo tên, và luôn có cái đang chọn, dù có thể không task nào còn nó.
export function choicesOf(tasks: FlowieTask[], kind: 'subProjects' | 'labels', chosen: Named | undefined) {
   const found = new Map(chosen && [[chosen.id, chosen]]);
   for (const task of tasks) for (const one of task[kind] ?? []) found.set(one.id, one);
   return [...found.values()].sort((one, other) => one.name.localeCompare(other.name));
}

// Those tasks under their statuses, in the team's order. Two teams that name a status alike share its column.
// VI: Các task đó xếp theo trạng thái, đúng thứ tự của team. Hai team đặt tên trạng thái giống nhau thì dùng chung cột.
export function byStatus(tasks: FlowieTask[], { statuses }: FlowieTeam, done: boolean) {
   const columns = new Map<string, FlowieTask[]>();
   for (const status of statuses) if (done || !isDone(status)) columns.set(status.name, []);
   for (const task of tasks) columns.set(task.statusName, [...(columns.get(task.statusName) ?? []), task]);
   return [...columns].map(([name, own]) => ({ name, tasks: own }));
}

const DAY = 86_400_000;
export const dayNumber = (iso: string) => Math.round(Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) / DAY);
export const isoOf = (day: number) => new Date(day * DAY).toISOString().slice(0, 10);
export const todayIso = (now = new Date()) => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

// The days a task's bar covers, first and last; none without a start and either an expected end or a due day.
// VI: Các ngày mà thanh của task phủ, đầu và cuối; không có khi thiếu ngày bắt đầu, hoặc thiếu cả ngày dự kiến xong lẫn hạn.
export function spanOf({ startDate, targetDate, dueDate }: Pick<FlowieTask, 'startDate' | 'targetDate' | 'dueDate'>) {
   const end = targetDate ?? dueDate;
   if (!startDate || !end) return undefined;
   const from = dayNumber(startDate);
   return { from, to: Math.max(from, dayNumber(end)) };
}

// The days the chart reaches: every bar and today, at most a year each way. VI: Khoảng ngày của biểu đồ: mọi thanh và hôm nay, tối đa một năm về mỗi phía.
const YEAR = 366;
export function rangeOf(spans: { from: number; to: number }[], today: number) {
   return {
      from: Math.max(today - YEAR, spans.reduce((least, { from }) => Math.min(least, from - 3), today - 14)),
      to: Math.min(today + YEAR, spans.reduce((most, { to }) => Math.max(most, to + 7), today + 45)),
   };
}
// The days named above it: every other day, every Monday, or the first of every month. VI: Các ngày được ghi phía trên: cách một ngày, mỗi thứ Hai, hoặc mỗi đầu tháng.
export function ticksOf({ from, to }: { from: number; to: number }, zoom: TaskZoom, today: number) {
   const days = Array.from({ length: to - from + 1 }, (_, index) => from + index);
   return days.filter((day) => (zoom === 'week' ? (day - today) % 2 === 0 : zoom === 'month' ? new Date(day * DAY).getUTCDay() === 1 : new Date(day * DAY).getUTCDate() === 1));
}
