// Where each job of a workflow, or stage of an Azure pipeline, stands in its graph and how it goes, from the plan and what the run has so far.
// Nothing here reads or draws.
// VI: Mỗi job của workflow, hoặc stage của pipeline Azure, nằm ở đâu trên đồ thị và đang ra sao, tính từ kế hoạch và những gì lượt chạy đang có. Ở đây
// VI: không đọc và không vẽ gì.
import type { PipelineStep, PlannedJob } from '../ai/types';

export type NodeState = PipelineStep['state'] | 'waiting';
export type GraphNode = { key: string; name: string; column: number; row: number; state: NodeState; jobs: PipelineStep[]; ended: number };
export type Graph = { nodes: GraphNode[]; edges: { from: GraphNode; to: GraphNode }[] };

// What a job or step is doing: `pending` has begun, `waiting` has not. VI: Job hoặc bước đang làm gì: `pending` là đã bắt đầu, `waiting` là chưa.
export const stateOf = ({ state, since }: Pick<PipelineStep, 'state' | 'since'>): NodeState => (state === 'pending' && !since ? 'waiting' : state);

const plain = (text: string) => text.replace(/\$\{\{.*?\}\}/g, '').replace(/\([\s,/-]*\)/g, '').trim();
// A job's name as GitHub writes it: expressions are filled in, a matrix adds its values in brackets, a called workflow adds " / its job".
// A job that never began goes by the name in the file or by its key.
// VI: Tên job như GitHub ghi: biểu thức được điền giá trị, matrix thêm giá trị trong ngoặc, workflow được gọi thêm " / job của nó". Job
// VI: chưa hề chạy thì mang tên trong file hoặc khoá của nó.
const named = ({ key, name }: PlannedJob) => {
   const words = name.split(/\$\{\{.*?\}\}/).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.+');
   return new RegExp(`^(?:${words}|${key})(?: \\(.*\\))?(?: / .*)?$`, 's');
};

export function graphOf(plan: PlannedJob[], steps: PipelineStep[], going: boolean): Graph {
   const names = plan.map((job) => ({ job, name: named(job), said: plain(job.name).length }));
   const own = new Map<string, PipelineStep[]>(plan.map(({ key }) => [key, []]));
   for (const step of steps) {
      if (step.kind !== plan[0]?.kind) continue;
      if (step.ref !== undefined) {
         own.get(step.ref)?.push(step);
         continue;
      }
      // The one that says the most of the name: `${{ matrix.name }}` alone fits them all. VI: Chọn tên khớp nhiều chữ nhất: riêng `${{ matrix.name }}` thì khớp mọi job.
      const [best] = names.filter(({ name }) => name.test(step.name)).sort((one, other) => other.said - one.said);
      if (best) own.get(best.job.key)!.push(step);
   }
   const byKey = new Map(plan.map((job) => [job.key, job]));
   const columns = new Map<string, number>();
   // A file GitHub ran has no circle; one that has is not followed round. VI: File mà GitHub đã chạy thì không có vòng lặp; nếu có cũng không đi vòng theo.
   const columnOf = (key: string, path: string[] = []): number => {
      if (columns.has(key)) return columns.get(key)!;
      const column = Math.max(-1, ...byKey.get(key)!.needs.filter((need) => !path.includes(need)).map((need) => columnOf(need, [...path, key]))) + 1;
      columns.set(key, column);
      return column;
   };
   const filled: number[] = [];
   const nodes = plan.map(({ key, name }): GraphNode => {
      const column = columnOf(key);
      const row = (filled[column] = (filled[column] ?? -1) + 1);
      const jobs = own.get(key)!;
      const states = jobs.map(stateOf);
      const ended = states.filter((state) => state !== 'pending' && state !== 'waiting').length;
      const state: NodeState = !jobs.length ? (going ? 'waiting' : 'skipped')
         : states.includes('failure') ? 'failure'
         : states.includes('pending') || (ended && ended < jobs.length) ? 'pending'
         : states.includes('waiting') ? 'waiting'
         : states.every((one) => one === 'skipped') ? 'skipped' : 'success';
      return { key, name: jobs.length === 1 && !jobs[0]!.ref ? jobs[0]!.name : plain(name).replace(/[\s([,/-]+$/, '') || key, column, row, state, jobs, ended };
   });
   const at = new Map(nodes.map((node) => [node.key, node]));
   const before = (key: string, seen = new Set<string>()): Set<string> => {
      for (const need of byKey.get(key)!.needs) if (!seen.has(need)) before(need, seen.add(need));
      return seen;
   };
   // A wait that another one implies has no line, as on GitHub. VI: Quan hệ chờ đã suy ra được từ quan hệ khác thì không vẽ, như trên GitHub.
   const edges = plan.flatMap(({ key, needs }) =>
      needs.filter((need) => !needs.some((other) => other !== need && before(other).has(need))).map((need) => ({ from: at.get(need)!, to: at.get(key)! }))
   );
   return { nodes, edges };
}
