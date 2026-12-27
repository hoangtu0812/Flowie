// The pipelines in the Checks panel (DTD-2074), Azure Pipelines or GitHub Actions: every one of the project, their runs, and
// inside a run its stages, jobs and steps with the log of each. Only read, through the person's own `az` or `gh`.
// VI: Azure Pipelines trong panel Checks (DTD-2074): mọi pipeline của project, các lượt chạy, và trong mỗi lượt là các stage, job và
// VI: bước kèm log của từng bước; của Azure Pipelines hoặc GitHub Actions. Chỉ đọc, qua `az` hoặc `gh` của chính người dùng.
import { ArrowLeft, ChevronRight, ExternalLink } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { PipelineRun, Pipelines, PipelineStep, PlannedJob } from '../ai/types';
import { api } from './api';
import { took } from './chat/activity';
import { reasonOf } from './CodeView';
import { CheckGlyph } from './RightPanels';
import { useSay, worktreeById } from './store';
import { cn, IconButton, shortTimeAgo } from './ui';
import { graphOf, stateOf } from './workflow-graph';
import { Elapsed, WorkflowGraph } from './WorkflowGraph';

const PAGE = 25;
const row = 'flex min-h-[33px] w-full items-center gap-2 rounded-md border-b border-foreground/7 px-1 text-left hover:bg-foreground/5 disabled:hover:bg-transparent';
const whereOf = (run: PipelineRun) => (run.pr ? `PR ${run.pr}` : run.branch);

export function PipelineRuns({ worktreeId, asked, hosting }: { worktreeId: string; asked: number; hosting: 'github' | 'azure' }) {
   const say = useSay();
   const [found, setFound] = useState<Pipelines>();
   const [problem, setProblem] = useState('');
   const [only, setOnly] = useState<number>();
   const [top, setTop] = useState(PAGE);
   const [open, setOpen] = useState<PipelineRun>();
   const [busy, setBusy] = useState(false);
   const branch = worktreeById(worktreeId)?.branch;
   const going = !!found?.runs.some(({ state }) => state === 'pending');
   useEffect(() => {
      if (open) return;
      let here = true;
      const read = () =>
         api.git
            .pipelines(worktreeId, top, only)
            .then(
               (now) => here && (setFound(now), setProblem('')),
               (cause) => here && setProblem(reasonOf(cause))
            )
            .finally(() => here && setBusy(false));
      setBusy(true);
      void read();
      const timer = setInterval(() => void read(), going ? 15_000 : 60_000);
      return () => ((here = false), clearInterval(timer));
   }, [worktreeId, asked, top, only, open, going]);
   if (open) return <Run key={open.id} worktreeId={worktreeId} run={open} hosting={hosting} asked={asked} onBack={() => setOpen(undefined)} />;
   const pick = (id?: number) => (setOnly(id), setTop(PAGE));
   return (
      <section data-pipelines className="mt-2 flex flex-col">
         <b className="px-1 pb-1.5 font-medium">{hosting === 'github' ? 'GitHub Actions' : 'Azure Pipelines'}</b>
         {!!found?.all.length && (
            <div className="flex flex-wrap gap-1 px-1 pb-1.5" role="group" aria-label={say({ vi: 'Chọn pipeline', en: 'Choose a pipeline' })}>
               {[{ id: undefined, name: say({ vi: 'Tất cả', en: 'All' }) }, ...found.all].map(({ id, name }) => (
                  <button
                     key={id ?? 'all'}
                     type="button"
                     aria-pressed={only === id}
                     onClick={() => pick(id)}
                     className={cn('h-6 max-w-full truncate rounded-md px-2 text-xs', only === id ? 'bg-pill-active text-foreground' : 'text-muted-foreground hover:bg-foreground/6')}
                  >
                     {name}
                  </button>
               ))}
            </div>
         )}
         {problem && <span role="alert" className="px-1 whitespace-pre-wrap text-destructive">{problem}</span>}
         {!problem && !found && <span className="px-1 text-muted-foreground">…</span>}
         <div className={cn('flex flex-col transition-opacity', busy && found && 'opacity-60')}>
            {found?.runs.map((run) => (
               <button key={run.id} type="button" data-run={run.id} title={`${run.name} · ${run.number}`} onClick={() => setOpen(run)} className={row}>
                  <CheckGlyph state={run.state} />
                  <span className={cn('min-w-0 flex-1 truncate', run.branch === branch && 'font-semibold')}>{run.name}</span>
                  <span className="max-w-[40%] min-w-0 truncate text-muted-foreground">{whereOf(run)}</span>
                  <span className="min-w-14 shrink-0 text-right text-muted-foreground">{run.state === 'pending' ? say({ vi: 'đang chạy', en: 'running' }) : shortTimeAgo(run.at, Date.now())}</span>
               </button>
            ))}
            {found && !busy && !found.runs.length && <span className="px-1 text-muted-foreground">{say({ vi: 'Chưa có lượt chạy nào.', en: 'No runs yet.' })}</span>}
         </div>
         {found?.more && (
            <button type="button" disabled={busy} onClick={() => setTop(top + PAGE)} className="mt-2 h-7 self-start rounded-md border border-border px-2 text-xs font-medium hover:bg-foreground/8">
               {say({ vi: 'Tải thêm', en: 'Load more' })}
            </button>
         )}
      </section>
   );
}

function Run({ worktreeId, run, asked, hosting, onBack }: { worktreeId: string; run: PipelineRun; asked: number; hosting: 'github' | 'azure'; onBack: () => void }) {
   const say = useSay();
   const [steps, setSteps] = useState<PipelineStep[]>();
   const [plan, setPlan] = useState<PlannedJob[]>([]);
   const list = useRef<HTMLElement>(null);
   const [problem, setProblem] = useState('');
   const [open, setOpen] = useState<string>();
   const [unfolded, setUnfolded] = useState<Record<string, boolean>>({});
   const chosen = useRef(false);
   // A job is listed only once what it waits for has ended, so between two jobs none may be pending although the run goes on.
   // VI: Một job chỉ có trong danh sách khi thứ nó chờ đã xong, nên giữa hai job có thể không có gì đang chờ dù lượt vẫn chạy tiếp.
   const later = run.state === 'pending' && !!steps && graphOf(plan, steps, true).nodes.some(({ jobs }) => !jobs.length);
   const going = steps ? later || steps.some(({ state }) => state === 'pending') : run.state === 'pending';
   useEffect(() => {
      let here = true;
      const read = () =>
         api.git.pipelineSteps(worktreeId, run).then(
            (now) => {
               if (!here) return;
               setSteps(now);
               setProblem('');
               // What failed is what one came to read, until they choose. VI: Chỗ lỗi là thứ người ta vào để đọc, cho tới khi họ tự chọn.
               if (!chosen.current) setOpen(now.find(({ state, log }) => state === 'failure' && log)?.id);
            },
            (cause) => here && setProblem(reasonOf(cause))
         );
      void read();
      const timer = going ? setInterval(() => void read(), 10_000) : undefined;
      return () => ((here = false), clearInterval(timer));
   }, [worktreeId, run, asked, going]);
   // Without it the list below still says everything. VI: Không đọc được thì danh sách bên dưới vẫn đủ thông tin.
   // A run on Azure DevOps may have it only once it has steps. VI: Lượt chạy trên Azure DevOps có thể chỉ có nó khi đã có các bước.
   const begun = !!run.project && !!steps?.length;
   useEffect(() => {
      if (plan.length) return;
      let here = true;
      api.git.pipelinePlan(worktreeId, run).then((now) => here && setPlan(now), () => {});
      return () => void (here = false);
   }, [worktreeId, run, begun]);
   const toJob = ({ id, depth }: PipelineStep) => {
      chosen.current = true;
      // The job itself, or the jobs of a stage. VI: Chính job đó, hoặc các job của một stage.
      const rest = steps!.slice(steps!.findIndex((one) => one.id === id));
      const end = rest.findIndex((one, index) => index > 0 && one.depth <= depth);
      const jobs = rest.slice(0, end < 0 ? undefined : end).filter(({ kind }) => kind === 'job');
      setUnfolded((before) => ({ ...before, ...Object.fromEntries(jobs.map((one) => [one.id, true])) }));
      const rowOf = (wanted?: string) => [...list.current!.querySelectorAll<HTMLElement>('[data-step-id]')].find((one) => one.dataset.stepId === wanted);
      rowOf(id)?.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      rowOf(jobs[0]?.id)?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
   };
   // A run can have many jobs of many steps, so a job shows its steps when it is the only one, still runs or failed, or was pressed.
   // VI: Một lượt có thể có nhiều job với nhiều bước, nên job hiện các bước khi nó là job duy nhất, đang chạy, bị lỗi, hoặc đã được bấm.
   const alone = steps?.filter(({ kind }) => kind === 'job').length === 1;
   // A job can end well with a step that failed. VI: Job vẫn có thể đạt dù một bước bị lỗi.
   const withFailure = new Set<string>();
   let job: PipelineStep | undefined;
   for (const step of steps ?? []) {
      if (step.kind !== 'step') job = step;
      else if (job && step.state === 'failure') withFailure.add(job.id);
   }
   const isOpen = ({ id, state }: PipelineStep) => unfolded[id] ?? (alone || state === 'pending' || state === 'failure' || withFailure.has(id));
   job = undefined;
   const rows = steps?.flatMap((step, index) => {
      if (step.kind !== 'step') job = step.kind === 'job' ? step : undefined;
      if (step.kind === 'step' && job && !isOpen(job)) return [];
      return [{ step, folds: step.kind === 'job' && steps[index + 1]?.kind === 'step' }];
   });
   const host = hosting === 'github' ? 'GitHub' : 'Azure DevOps';
   return (
      <section ref={list} data-pipeline-run={run.id} className="mt-2 flex flex-col">
         <div className="flex items-center gap-1.5 pb-1.5">
            <IconButton label={say({ vi: 'Về danh sách lượt chạy', en: 'Back to the runs' })} className="size-6" onClick={onBack}>
               <ArrowLeft />
            </IconButton>
            <b className="min-w-0 truncate font-medium" title={run.name}>{run.name}</b>
            <span className="min-w-0 flex-1 truncate text-muted-foreground">{whereOf(run)} · {run.number}</span>
            <IconButton label={say({ vi: `Mở trên ${host}`, en: `Open on ${host}` })} className="size-6" onClick={() => api.app.openLink(run.url)}>
               <ExternalLink />
            </IconButton>
         </div>
         {problem && <span role="alert" className="px-1 whitespace-pre-wrap text-destructive">{problem}</span>}
         {!problem && !steps?.length && <span className="px-1 text-muted-foreground">{steps ? say({ vi: 'Lượt này chưa có bước nào.', en: 'This run has no steps yet.' }) : '…'}</span>}
         {steps && plan.length > 1 && <WorkflowGraph graph={graphOf(plan, steps, going)} onOpen={toJob} />}
         {rows?.map(({ step, folds }) => (
            <div key={step.id} data-step={step.kind} data-step-id={step.id}>
               <button
                  type="button"
                  disabled={!step.log && !folds}
                  aria-expanded={folds ? isOpen(step) : step.log ? open === step.id : undefined}
                  title={step.kind === 'step' && !step.log && step.state === 'pending' ? (hosting === 'github' ? say({ vi: 'Có log khi cả job chạy xong', en: 'The log is here once its whole job ends' }) : say({ vi: 'Có log khi bước này chạy xong', en: 'The log is here once this step ends' })) : step.name}
                  onClick={() => (folds ? setUnfolded({ ...unfolded, [step.id]: !isOpen(step) }) : ((chosen.current = true), setOpen(open === step.id ? undefined : step.id)))}
                  style={{ paddingLeft: 4 + step.depth * 16 }}
                  className={cn(row, step.kind !== 'step' && 'font-medium')}
               >
                  <CheckGlyph state={stateOf(step)} />
                  <span className={cn('min-w-0 flex-1 truncate', step.state === 'skipped' && 'text-muted-foreground')}>{step.name}</span>
                  <span className="shrink-0 font-normal text-muted-foreground">{step.tookMs ? took(step.tookMs) : step.state === 'skipped' ? say({ vi: 'bỏ qua', en: 'skipped' }) : step.since ? <Elapsed since={step.since} /> : step.state === 'pending' && step.kind === 'job' ? say({ vi: 'đang chờ', en: 'waiting' }) : ''}</span>
                  <ChevronRight className={cn('size-3.5 shrink-0 text-muted-foreground transition-transform', !step.log && !folds && 'invisible', (folds ? isOpen(step) : open === step.id) && 'rotate-90')} />
               </button>
               {open === step.id && step.log && <Log worktreeId={worktreeId} run={run} log={step.log} name={step.name} />}
            </div>
         ))}
      </section>
   );
}

function Log({ worktreeId, run, log, name }: { worktreeId: string; run: PipelineRun; log: number; name: string }) {
   const say = useSay();
   const box = useRef<HTMLPreElement>(null);
   const [read, setRead] = useState<{ lines: string[]; cut: boolean }>();
   const [problem, setProblem] = useState('');
   useEffect(() => {
      let here = true;
      api.git.pipelineLog(worktreeId, run, log, name).then((now) => here && setRead(now), (cause) => here && setProblem(reasonOf(cause)));
      return () => void (here = false);
   }, [worktreeId, run, log, name]);
   // At its last error, or its end. VI: Tại lỗi cuối cùng, không có thì ở cuối log.
   useEffect(() => {
      const one = box.current;
      if (!one || !read) return;
      const error = [...one.querySelectorAll<HTMLElement>('[data-error]')].at(-1);
      one.scrollTop = error ? error.offsetTop - one.clientHeight / 2 : one.scrollHeight;
   }, [read]);
   if (problem) return <p role="alert" className="m-0 px-2 py-1.5 whitespace-pre-wrap text-destructive">{problem}</p>;
   if (!read) return <p className="m-0 px-2 py-1.5 text-muted-foreground">{say({ vi: 'Đang đọc log…', en: 'Reading the log…' })}</p>;
   return (
      <>
         {read.cut && <p className="m-0 px-2 pt-1.5 text-xs text-muted-foreground">{say({ vi: `Log dài, đang hiện ${read.lines.length} dòng cuối.`, en: `A long log: these are its last ${read.lines.length} lines.` })}</p>}
         <pre
            ref={box}
            data-pipeline-log
            data-find
            tabIndex={0}
            aria-label={say({ vi: `Log của ${name}`, en: `Log of ${name}` })}
            className="relative my-1.5 max-h-[min(60vh,560px)] overflow-auto rounded-md border border-border bg-foreground/3 p-2 font-mono text-xs leading-[1.55] whitespace-pre-wrap [overflow-wrap:anywhere] select-text"
         >
            {read.lines.map((line, index) => {
               const [, mark, rest] = /^##\[(\w+)\](.*)$/.exec(line) ?? [];
               return (
                  <div key={index} data-error={mark === 'error' || undefined} className={cn('min-h-[1.55em]', mark === 'error' ? 'text-destructive' : mark === 'warning' ? 'text-agent-question' : mark && 'font-semibold')}>
                     {mark ? rest : line}
                  </div>
               );
            })}
         </pre>
      </>
   );
}
