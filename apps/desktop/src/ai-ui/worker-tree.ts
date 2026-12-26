// Which workers stand under which chat or terminal, and what their records say about them.
// VI: Worker nào nằm dưới chat hay terminal nào, và bản ghi của chúng cho biết gì.
import type { Worker } from '../ai/orchestration';
import type { Tab } from '../ai/types';

export const workersUnder = (workers: Worker[], chatId: string) =>
   workers.filter(
      ({ coordinator, status }) =>
         coordinator === `chat:${chatId}` && (status === 'running' || status === 'settled')
   );

// The names of the workers this one still waits for (--after): it has not started, so it is neither at work nor idle.
// VI: Tên các worker mà worker này còn chờ (--after): nó chưa bắt đầu, nên không phải đang làm cũng không phải rảnh.
export const waitsFor = ({ after, status }: Worker, workers: Worker[]) =>
   status === 'running' && after
      ? workers.filter(({ id, summary, again }) => after.includes(id) && (summary === undefined || again)).map(({ name }) => name)
      : [];

// How long a worker ran: a running worker counts to now, even with a doneAt left from an earlier finish (mail wakes a
// settled or ended worker without clearing it); a stopped one counts to doneAt, and one stopped without doneAt has no known
// end, so no time.
// VI: Worker đã chạy bao lâu: worker đang chạy tính tới hiện tại, kể cả khi còn doneAt từ lần xong trước (thư đánh thức worker
// VI: đã xong hay đã kết thúc mà không xoá nó); worker đã dừng tính tới doneAt, và worker dừng mà không có doneAt thì không biết
// VI: lúc kết thúc, nên không có thời gian.
export const ranFor = ({ status, startedAt, doneAt }: Pick<Worker, 'status' | 'startedAt' | 'doneAt'>, now: number) =>
   status === 'running' ? now - startedAt : doneAt === undefined ? undefined : doneAt - startedAt;

// Who a tab is to the daemon when it gives work out; undefined for one that cannot.
// VI: Với daemon, một tab là ai khi giao việc; undefined khi tab đó không giao việc được.
export const coordinatorOf = ({ id, contentType, chatId }: Pick<Tab, 'id' | 'contentType' | 'chatId'>, ptys: Record<string, string | undefined>) =>
   contentType === 'agent-session' && chatId ? `chat:${chatId}` : contentType === 'terminal' && ptys[id] ? `pty:${ptys[id]}` : undefined;

export type Under = { worker: Worker; depth: number };
// The workers of a coordinator in the order they were started, each followed by those it started itself.
// VI: Các worker của một coordinator theo thứ tự được mở, sau mỗi worker là những worker chính nó đã mở.
export const treeOf = (workers: Worker[], coordinator: string, depth = 0): Under[] =>
   workers
      .filter((worker) => worker.coordinator === coordinator)
      .sort((one, other) => one.startedAt - other.startedAt)
      .flatMap((worker) => [{ worker, depth }, ...treeOf(workers, `chat:${worker.chatId}`, depth + 1)]);

// The tabs of live workers that stand under the tab that started them, in the list on the left. A worker whose coordinator has
// no tab open stays in its own worktree's place. VI: Tab của các worker còn sống nằm dưới tab đã mở chúng, trong danh sách bên
// VI: trái. Worker mà coordinator không có tab nào đang mở thì ở lại chỗ của worktree của nó.
export function nestedTabs(tabs: Tab[], workers: Worker[], ptys: Record<string, string | undefined>) {
   const byKey = new Map(tabs.flatMap((tab) => {
      const key = coordinatorOf(tab, ptys);
      return key ? [[key, tab] as const] : [];
   }));
   const under = new Map<string, { tab: Tab; worker: Worker }[]>();
   for (const worker of workers.toSorted((one, other) => one.startedAt - other.startedAt)) {
      const [parent, tab] = [byKey.get(worker.coordinator), byKey.get(`chat:${worker.chatId}`)];
      if (parent && tab && (worker.status === 'running' || worker.status === 'settled')) under.set(parent.id, [...(under.get(parent.id) ?? []), { tab, worker }]);
   }
   return { under, nested: new Set([...under.values()].flat().map(({ tab }) => tab.id)) };
}
