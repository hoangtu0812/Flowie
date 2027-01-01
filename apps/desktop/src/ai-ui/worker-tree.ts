// Which workers stand under which chat or terminal, and what their records say about them.
// VI: Worker nào nằm dưới chat hay terminal nào, và bản ghi của chúng cho biết gì.
import type { Shown, Worker } from '../ai/orchestration';
import { SETUP, type AgentState, type Tab } from '../ai/types';

// The names of what this one still waits for: other workers (--after), and its worktree while that is prepared (`SETUP`). It has not started, so it is neither at work nor idle.
// VI: Tên những gì worker này còn chờ: các worker khác (--after), và worktree của nó khi đang được chuẩn bị (`SETUP`). Nó chưa bắt đầu, nên không phải đang làm cũng không phải rảnh.
export const waitsFor = ({ after, status, setup }: Worker, workers: Worker[]) =>
   status === 'running'
      ? [
           ...workers.filter(({ id, summary, again }) => after?.includes(id) && (summary === undefined || again)).map(({ name }) => name),
           ...(setup && setup !== 'done' ? [SETUP] : []),
        ]
      : [];

export const SETUP_WORDS = { vi: 'chuẩn bị worktree', en: SETUP };

// Of those, the ones that ended unfinished, a preparation that failed among them: they will never say they are done, so this one does not start by itself.
// VI: Trong số đó, những thứ đã kết thúc khi chưa xong, kể cả việc chuẩn bị bị lỗi: chúng sẽ không bao giờ báo xong, nên worker này không tự bắt đầu.
export const stuckOn = (worker: Worker, workers: Worker[]) =>
   waitsFor({ ...worker, setup: worker.setup === 'failed' ? 'failed' : undefined }, workers.filter(({ status }) => status === 'ended' || status === 'destroyed'));

// The one state of a worker, wherever it shows. What it does now goes before what it said earlier: a worker that is done may have
// been given more. Done means it said so; a turn that only ended is a rest.
// VI: Trạng thái duy nhất của một worker, dù hiện ở đâu. Việc đang làm đứng trước lời đã báo: worker đã xong vẫn có thể được giao
// VI: thêm việc. Xong nghĩa là nó đã báo xong; một lượt chỉ mới kết thúc là đang nghỉ.
export function workerState(worker: Shown, live: AgentState | undefined, workers: Worker[]): AgentState | 'inactive' | undefined {
   if (waitsFor(worker, workers).length) return 'inactive';
   if (live === 'blocked' || live === 'waiting' || live === 'working') return live;
   if (worker.said?.type === 'question') return 'waiting';
   if (worker.summary !== undefined && !worker.again) return 'done';
   return worker.status === 'ended' || worker.status === 'destroyed' || live === 'done' ? 'inactive' : live;
}

// What the worker wrote itself. The rest Flowie writes to an agent, with commands to run next, which its line says better.
// VI: Lời do chính worker viết. Phần còn lại là Flowie viết cho agent, kèm lệnh cần chạy tiếp, dòng của worker nói rõ hơn.
export const ownWords = ({ said }: Shown) => said?.own ?? (said && ['question', 'status', 'handoff', 'done'].includes(said.type) ? said.text : undefined);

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

export type Under = { worker: Shown; depth: number };
// The workers of a coordinator in the order they were started, each followed by those it started itself; one in `first`, or
// above one, comes before the others.
// VI: Các worker của một coordinator theo thứ tự được mở, sau mỗi worker là những worker chính nó đã mở; worker nằm trong `first`,
// VI: hoặc đứng trên một worker như vậy, thì lên trước.
export const treeOf = (workers: Shown[], coordinator: string, first: string[] = [], depth = 0): Under[] => {
   const asks = (rows: Under[]) => Number(rows.some(({ worker }) => first.includes(worker.id)));
   return workers
      .filter((worker) => worker.coordinator === coordinator)
      .sort((one, other) => one.startedAt - other.startedAt)
      .map((worker) => [{ worker, depth }, ...treeOf(workers, `chat:${worker.chatId}`, first, depth + 1)])
      .sort((one, other) => asks(other) - asks(one))
      .flat();
};

// The tabs of live workers that stand under the tab that started them, in the list on the left; when that one is closed, under the
// nearest above it that is open. With none open, a worker stays in its own worktree's place.
// VI: Tab của các worker còn sống nằm dưới tab đã mở chúng, trong danh sách bên trái; khi tab đó đã đóng thì nằm dưới tab gần nhất
// VI: phía trên còn mở. Không còn tab nào mở thì worker ở lại chỗ của worktree của nó.
export function nestedTabs(tabs: Tab[], workers: Worker[], ptys: Record<string, string | undefined>) {
   const byKey = new Map(tabs.flatMap((tab) => {
      const key = coordinatorOf(tab, ptys);
      return key ? [[key, tab] as const] : [];
   }));
   const under = new Map<string, { tab: Tab; worker: Worker }[]>();
   for (const worker of workers.toSorted((one, other) => one.startedAt - other.startedAt)) {
      const tab = byKey.get(`chat:${worker.chatId}`);
      let [parent, above]: [Tab | undefined, Worker | undefined] = [byKey.get(worker.coordinator), worker];
      while (!parent && (above = workers.find(({ chatId }) => above!.coordinator === `chat:${chatId}`))) parent = byKey.get(above.coordinator);
      if (parent && tab && (worker.status === 'running' || worker.status === 'settled')) under.set(parent.id, [...(under.get(parent.id) ?? []), { tab, worker }]);
   }
   return { under, nested: new Set([...under.values()].flat().map(({ tab }) => tab.id)) };
}

// The open tab at the top of those that gave a chat its work, whether the worker still runs or not.
// VI: Tab còn mở ở trên cùng trong những nơi đã giao việc cho một chat, dù worker còn chạy hay không.
export function leadOf(chatId: string, tabs: Tab[], workers: Worker[], ptys: Record<string, string | undefined>): Tab | undefined {
   let lead: Tab | undefined;
   for (let worker = workers.find((one) => one.chatId === chatId); worker; ) {
      const { coordinator } = worker;
      lead = tabs.find((tab) => coordinatorOf(tab, ptys) === coordinator) ?? lead;
      worker = workers.find((one) => coordinator === `chat:${one.chatId}`);
   }
   return lead;
}

// What a whole desk says of its chats: work that goes on counts before work that is over, or a tick would stand there in the middle of it.
// VI: Điều cả một bàn nói về các chat của nó: việc đang chạy đứng trước việc đã xong, nếu không thì giữa lúc đang làm lại hiện dấu xong.
const LOUDEST = ['waiting', 'failed', 'working', 'done'] as const;
export const loudest = (states: (string | undefined)[]) => LOUDEST.find((state) => states.includes(state));

// Whether a worker under this tab, however deep, waits for the person: where its own row is out of sight, the tab stands for it.
// VI: Có worker nào nằm dưới tab này, dù sâu bao nhiêu, đang chờ người dùng không: ở nơi không thấy dòng của nó thì tab này đại diện.
export const waitsUnder = (id: string, under: ReturnType<typeof nestedTabs>['under'], stateOf: (tab: Tab) => string | undefined): boolean =>
   !!under.get(id)?.some(({ tab }) => stateOf(tab) === 'waiting' || waitsUnder(tab.id, under, stateOf));
