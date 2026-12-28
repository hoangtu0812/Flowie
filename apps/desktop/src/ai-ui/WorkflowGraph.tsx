// The jobs of a workflow run as GitHub draws them (DTD-2136): each to the right of what it waits for. What runs moves; a press on a
// job leads to it in the list below.
// VI: Các job của một lượt chạy workflow, vẽ như GitHub (DTD-2136): mỗi job nằm bên phải thứ nó chờ. Job đang chạy thì chuyển động;
// VI: bấm vào một job thì tới chính nó trong danh sách bên dưới.
import type { PipelineStep } from '../ai/types';
import { took } from './chat/activity';
import { CheckGlyph } from './RightPanels';
import { useSay } from './store';
import { cn, Light, useTicking } from './ui';
import type { Graph, GraphNode, NodeState } from './workflow-graph';

const [WIDTH, HEIGHT, ACROSS, DOWN] = [188, 46, 52, 12];
const STATES: Record<NodeState, { vi: string; en: string }> = {
   success: { vi: 'đạt', en: 'passed' }, failure: { vi: 'lỗi', en: 'failed' }, pending: { vi: 'đang chạy', en: 'running' }, waiting: { vi: 'đang chờ', en: 'waiting' }, skipped: { vi: 'bỏ qua', en: 'skipped' },
};

// How long something has run, counting on by itself. VI: Đã chạy bao lâu, tự đếm tiếp.
export function Elapsed({ since }: { since: number }) {
   useTicking(true);
   return <span className="tabular-nums">{took(Date.now() - since)}</span>;
}

export function WorkflowGraph({ graph: { nodes, edges }, onOpen }: { graph: Graph; onOpen: (job: PipelineStep) => void }) {
   const say = useSay();
   const left = ({ column }: GraphNode) => column * (WIDTH + ACROSS);
   const top = ({ row }: GraphNode) => row * (HEIGHT + DOWN);
   const width = Math.max(...nodes.map(left)) + WIDTH;
   const height = Math.max(...nodes.map(top)) + HEIGHT;
   return (
      <div data-workflow-graph className="mb-2 shrink-0 overflow-x-auto rounded-lg border border-border bg-foreground/3 p-3">
         <div className="relative" style={{ width, height }}>
            <svg aria-hidden width={width} height={height} className="absolute inset-0" fill="none" strokeWidth="1.5">
               {edges.map(({ from, to }) => {
                  const [x1, y1, x2, y2] = [left(from) + WIDTH, top(from) + HEIGHT / 2, left(to), top(to) + HEIGHT / 2];
                  // It bends in the last gap, so a long one runs straight past the jobs between. VI: Đường cong ở khoảng trống cuối, nên đường dài chạy thẳng qua các job ở giữa.
                  const bend = x2 - ACROSS;
                  const line = `M${x1} ${y1}H${bend}C${bend + ACROSS / 2} ${y1} ${x2 - ACROSS / 2} ${y2} ${x2} ${y2}`;
                  return <path key={`${from.key} ${to.key}`} data-edge={`${from.key} ${to.key}`} d={line} className={to.state === 'pending' ? 'graph-flow stroke-agent-working' : 'stroke-foreground/25'} />;
               })}
            </svg>
            {nodes.map((node) => {
               const { key, name, state, jobs, ended } = node;
               const [job] = jobs;
               // The one worth reading first. VI: Job đáng đọc trước nhất.
               const first = jobs.find((one) => one.state === 'failure') ?? jobs.find(({ since }) => since) ?? job;
               return (
                  <button
                     key={key}
                     type="button"
                     data-job={key}
                     data-state={state}
                     disabled={!first}
                     title={name}
                     aria-label={`${name}: ${say(STATES[state])}${jobs.length > 1 ? `, ${ended}/${jobs.length}` : ''}`}
                     onClick={() => first && onOpen(first)}
                     style={{ left: left(node), top: top(node), width: WIDTH, height: HEIGHT }}
                     className={cn('absolute flex items-center gap-2 rounded-lg border border-border bg-card px-2.5 text-left text-xs enabled:hover:border-foreground/35 focus-visible:outline-2 focus-visible:outline-ring', state === 'pending' && 'task-working', (state === 'waiting' || state === 'skipped') && 'text-muted-foreground')}
                  >
                     {state === 'pending' && <Light />}
                     <CheckGlyph state={state} />
                     <span className="min-w-0 flex-1 truncate font-medium">{name}</span>
                     <span className="shrink-0 text-muted-foreground tabular-nums">
                        {jobs.length > 1 ? `${ended}/${jobs.length}` : job?.tookMs ? took(job.tookMs) : state === 'pending' && job?.since ? <Elapsed since={job.since} /> : ''}
                     </span>
                  </button>
               );
            })}
         </div>
      </div>
   );
}
