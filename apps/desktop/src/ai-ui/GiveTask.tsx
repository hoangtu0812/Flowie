// "Give a task to a flow" (DTD-2281): which task, through which flow, and where. From a chat, that chat becomes the lead.
// VI: "Giao task cho quy trình" (DTD-2281): task nào, theo quy trình nào, và làm ở đâu. Mở từ một chat thì chat đó làm trưởng nhóm.
import { SlidersHorizontal, Star, TriangleAlert, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { leadName, nameOf, type Flow } from '../ai/flow';
import { pmName } from './pm-room';
import { isCustom } from '../ai/custom-agent';
import { DESK, type AgentId, type ChatPermissionMode } from '../ai/types';
import { api, RequestFailed } from './api';
import { labelOf } from './branch-label';
import { usePlanned } from './chat/Start';
import { projectsOf } from './project-desks';
import type { Pm } from '../ai/flow-saved';
import { modesOf } from './chat/Composer';
import { addGitProject, gitProjects, setUpFlows, startRun, useDeskFor, useFlows, useRoom, type Giving } from './flows';
import { PickProject } from './PickProject';
import { AGENT_NAMES, isGit, useApp, useChats, useSay, useUsableAgents, usualPm, worktreeById } from './store';
import { useTabTitle } from './Tile';
import { Held, QueueList, useTurn } from './TeamQueue';
import { AgentLogo, Button, cn, Dialog, IconButton } from './ui';

// What each mode lets an agent do, from the narrowest on, as a step's access. VI: Mỗi chế độ cho agent làm tới đâu, từ hẹp nhất, theo mức quyền của bước.
const REACH = ['read', 'ask', 'edit', 'auto', 'full'];
const REACH_OF: Record<ChatPermissionMode, string> = { plan: 'read', default: 'ask', acceptEdits: 'edit', auto: 'auto', bypassPermissions: 'full' };

const FIELD = 'h-9 w-full min-w-0 rounded-[9px] border border-border bg-background px-2.5 outline-none focus-visible:border-ring disabled:opacity-50';
const TASK = /^\s*([A-Za-z][A-Za-z0-9]*(?:-[A-Za-z]+)*-\d+)\s*:?\s*/;
const close = () => useFlows.setState({ giving: undefined });
// Escape in the question over this dialog, which Flowie project a folder is, answers that question only. VI: Phím Escape ở câu hỏi nằm trên hộp thoại này, thư mục ứng với dự án Flowie nào, chỉ trả lời câu hỏi đó.
const dismiss = () => useApp.getState().linking || close();

export function GiveTask() {
   const giving = useFlows((state) => state.giving);
   return (
      <Dialog open={!!giving} onClose={dismiss} width="w-[620px]">
         {giving && <Form giving={giving} />}
      </Dialog>
   );
}

function Lead({ giving: { from } }: { giving: Giving }) {
   const say = useSay();
   const title = useTabTitle(from!);
   return <p className="m-0 text-[13px] text-muted-foreground">{say({ vi: `Chat “${title}” làm trưởng nhóm, trong worktree của nó.`, en: `The chat “${title}” leads it, in its own worktree.` })}</p>;
}

function Form({ giving }: { giving: Giving }) {
   const say = useSay();
   const lang = useApp((state) => state.lang);
   const known = useChats((chats) => (giving.from?.chatId ? chats[giving.from.chatId] : undefined));
   const leads = !!known && giving.from!.worktreeId !== DESK && isGit(giving.from!.worktreeId);
   const agents = useUsableAgents().filter(({ id, installed }) => installed && !isCustom(id));
   const [flows, setFlows] = useState<Flow[]>();
   const [way, setWay] = useState(0);
   // Filled in with the PM the project has, till another is chosen for this task. VI: Điền sẵn PM của dự án, cho tới khi chọn PM khác cho task này.
   const [saved, setSaved] = useState<Pm>();
   const [chosen, setChosen] = useState<Partial<Pm>>({});
   const pm = saved && agents.some(({ id }) => id === saved.agent) ? saved : usualPm();
   const agent = chosen.agent ?? pm.agent;
   const wanted = chosen.permission ?? pm.permission;
   const mode = wanted === 'auto' && agent !== 'claude' ? 'default' : wanted;
   const model = agent === pm.agent ? pm.model : undefined;
   const here = isGit(giving.place) ? worktreeById(giving.place) : undefined;
   const desks = useApp((state) => state.deskOfRepo);
   // The other repositories of its project can be chosen too. VI: Các repository khác cùng dự án cũng chọn được.
   const projects = here ? [here, ...gitProjects().filter(({ id, repoId }) => id !== here.id && desks[repoId] === desks[here.repoId])] : gitProjects();
   // The desk of a plain folder has no project of its own, so none is taken for the person: they choose. VI: Bàn của một thư mục thường không có dự án của nó, nên không chọn thay người dùng: họ tự chọn.
   const [where, setWhere] = useState((giving.place === DESK || here) && projects[0] ? `new:${projects[0].id}` : '');
   const [adding, setAdding] = useState(false);
   const [busy, setBusy] = useState(false);
   const [problem, setProblem] = useState('');
   const task = useRef<HTMLInputElement>(null);
   const room = useDeskFor(giving.place);
   const turn = useTurn(room);
   const waits = useRoom(room).queue.length;
   const ways = useRef<HTMLDivElement>(null);
   // The way the person chose, kept in the next project when it has one of that name. VI: Đường đi người dùng đã chọn, giữ lại ở dự án kế khi dự án đó có đường cùng tên.
   const picked = useRef<string>(undefined);
   // What was pressed is gone once a project is chosen, so the keys go to the task, after the question about its Flowie project if there is one.
   // VI: Chọn dự án xong thì nút vừa bấm biến mất, nên bàn phím về ô task, sau câu hỏi về dự án Flowie nếu có.
   const linking = useApp((state) => !!state.linking);
   const chose = useRef(false);
   useEffect(() => {
      if (!chose.current || linking) return;
      chose.current = false;
      task.current!.focus();
   }, [where, linking]);
   const fail = (cause: unknown) => {
      const { vi, en, detail } = cause instanceof RequestFailed ? cause.failure : ({ detail: String(cause) } as RequestFailed['failure']);
      setProblem((vi && say({ vi, en: en ?? vi })) || detail || '');
   };
   // The flows of the project the task goes to. VI: Các quy trình của dự án mà task sẽ vào.
   const place = leads ? giving.from!.worktreeId : where.replace(/^(new|in):/, '');
   const own = where.startsWith('new:');
   const listings = useApp((state) => state.listings);
   const main = labelOf(listings, place)?.main !== false;
   const nameOfBranch = labelOf(listings, place)?.branch ?? '';
   const base = usePlanned(place && !leads ? place.split('::')[0] : undefined)?.base ?? say({ vi: 'nhánh chính', en: 'main branch' });
   // A project of several repositories asks which one; a worktree given by a tile keeps its branch's name. VI: Dự án có nhiều repository thì hỏi repo nào; worktree do một ô đưa vào thì giữ tên nhánh của nó.
   const nameAt = (id: string) => {
      const project = projectsOf(listings).find(({ repos }) => repos.some(({ repo }) => id.startsWith(`${repo.id}::`)));
      const label = labelOf(listings, id);
      return [project?.name, label?.repo, label && !label.main && label.branch].filter(Boolean).join(' · ') || worktreeById(id)?.name;
   };
   const ready = !!flows?.length && !!place;
   useEffect(() => {
      let over = false;
      void (place ? api.flows.saved(place, lang) : api.flows.list(lang).then((flows) => ({ flows, pm: undefined }))).then(({ flows: found, pm }) => {
         if (over) return;
         setFlows(found);
         setSaved(pm);
         const same = found.findIndex(({ name }) => name === picked.current);
         setWay(same >= 0 ? same : Math.max(0, found.findIndex(({ main }) => main)));
      }, (cause) => over || fail(cause));
      return () => void (over = true);
   }, [lang, place]);
   const workIn = (id: string) => {
      chose.current = true;
      setProblem('');
      setWhere(`new:${id}`);
   };
   const add = async () => {
      if (adding) return;
      setAdding(true);
      setProblem('');
      try {
         const added = await addGitProject();
         if (added) workIn(added);
      } catch (cause) {
         fail(cause);
      } finally {
         setAdding(false);
      }
   };
   const submit = async () => {
      const typed = task.current!.value.trim();
      if (busy || !ready) return;
      if (!typed) return task.current!.focus();
      setBusy(true);
      setProblem('');
      const identifier = TASK.exec(typed)?.[1]?.toUpperCase();
      try {
         // Only its number was typed: its title is read from Flowie, or the number stands for it. VI: Chỉ gõ mã task: tên được đọc từ Flowie, không đọc được thì dùng chính mã đó.
         const title = typed.replace(TASK, '') || (await api.flowie.task(identifier!).then((facts) => facts.title, () => '')) || identifier!;
         const [, kind, place] = /^(new|in):(.+)$/.exec(where) ?? [];
         await startRun({ flow: flows[way], task: { identifier, title }, ...(leads ? { chatId: giving.from!.chatId } : { worktreeId: place, fresh: kind === 'new', agent, permissionMode: mode, ...(model && { model }) }) }, giving.place);
         giving.given?.();
         close();
      } catch (cause) {
         fail(cause);
         setBusy(false);
      }
   };
   const choose = (next: number) => {
      if (!flows?.[next]) return;
      picked.current = flows[next].name;
      setWay(next);
      ways.current?.querySelectorAll<HTMLElement>('[role=radio]')[next]?.focus();
   };
   const given = leads ? (known.state.permissionMode ?? 'default') : mode;
   const reach = REACH.indexOf(REACH_OF[given]);
   // These two run commands without asking, so an agent could deploy by itself in its shell. VI: Hai mức này chạy lệnh mà không hỏi, nên agent có thể tự deploy trong shell của nó.
   const unasked = given === 'auto' || given === 'bypassPermissions';
   const held = flows?.[way]?.steps.filter(({ kind, access }) => kind !== 'in' && access && REACH.indexOf(access) > reach).map((step) => say(nameOf(step))) ?? [];
   const alert = problem && <p role="alert" className="m-0 flex gap-1.5 text-[13px] text-destructive"><TriangleAlert className="mt-0.5 size-3.5 shrink-0" />{problem}</p>;
   return (
      <form
         data-give-task
         className="flex flex-col gap-3.5"
         onSubmit={(event) => {
            event.preventDefault();
            void submit();
         }}
      >
         <div className="flex items-start gap-2">
            <h2 className="m-0 min-w-0 flex-1 text-[17px] font-semibold">{say({ vi: 'Giao task cho quy trình', en: 'Give a task to a flow' })}</h2>
            <IconButton label={say({ vi: 'Đóng', en: 'Close' })} onClick={close}><X /></IconButton>
         </div>
         <label className="flex flex-col gap-1.5">
            Task
            <input ref={task} autoFocus={!giving.task} defaultValue={giving.words ?? (giving.task && `${giving.task.identifier}: ${giving.task.title}`)} placeholder={say({ vi: 'Mã task Flowie, hoặc việc cần làm', en: 'A Flowie task number, or what to do' })} className={FIELD} />
            <span className="text-xs text-muted-foreground">{say({ vi: 'Bạn cũng kéo được task từ ô Tasks vào ô Đội.', en: 'You can also drag a task from the Tasks tile onto the Team tile.' })}</span>
         </label>
         <div
            ref={ways}
            role="radiogroup"
            aria-label={say({ vi: 'Đường đi', en: 'The way' })}
            className="flex flex-col gap-2"
            onKeyDown={(event) => {
               const by = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
               if (!by) return;
               event.preventDefault();
               choose(way + by);
            }}
         >
            {flows?.map((flow, index) => (
               <button
                  key={index}
                  type="button"
                  role="radio"
                  aria-checked={index === way}
                  tabIndex={index === way ? 0 : -1}
                  onClick={() => choose(index)}
                  className={cn('block w-full rounded-[9px] px-3 py-2.5 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring', index === way ? 'shadow-[0_0_0_2px_var(--hot)]' : 'shadow-[0_0_0_1px_var(--border)] hover:bg-foreground/4')}
               >
                  <b className="flex items-center gap-1.5 font-medium">{flow.name}{flow.main && <Star aria-label={say({ vi: 'mặc định', en: 'default' })} className="size-3.5 text-muted-foreground" />}</b>
                  <span className="text-muted-foreground">{flow.use}</span>
               </button>
            ))}
         </div>
         {!!place && (
            <button type="button" className="-mt-1 inline-flex items-center gap-1.5 self-start text-[13px] text-muted-foreground hover:text-foreground" onClick={() => (close(), setUpFlows(place))}>
               <SlidersHorizontal className="size-3.5" />{say({ vi: 'Sửa quy trình của dự án', en: 'Edit the flows of this project' })}
            </button>
         )}
         {!place && (
            <section data-give-where aria-label={say({ vi: 'Làm ở đâu', en: 'Where' })} className="flex flex-col gap-1.5 rounded-[9px] p-3 shadow-[0_0_0_1px_var(--border)]">
               <b className="font-medium">{say({ vi: 'Làm ở đâu?', en: 'Where?' })}</b>
               <p className="m-0 text-[13px] text-muted-foreground">
                  {projects.length
                     ? say({ vi: 'Quy trình chạy trong một dự án Git, mà bàn này chưa có. Chọn một dự án trên máy này, hoặc thêm dự án.', en: 'A flow runs in a Git project, and this desk has none. Choose one on this computer, or add one.' })
                     : say({ vi: 'Quy trình chạy trong một dự án Git, mà ở đây chưa có dự án nào. Thêm một dự án trên máy này.', en: 'A flow runs in a Git project, and there is none here yet. Add one from this computer.' })}
               </p>
               <PickProject projects={projects} adding={adding} onPick={workIn} onAdd={() => void add()} />
               {alert}
            </section>
         )}
         {leads ? <Lead giving={giving} /> : (
            <div className={cn('grid grid-cols-1 gap-3', place ? 'sm:grid-cols-3' : 'sm:grid-cols-2')}>
               {!!place && (
                  <label className="flex min-w-0 flex-col gap-1.5">
                     {say({ vi: 'Dự án', en: 'Project' })}
                     <select value={place} disabled={adding} onChange={(event) => (event.target.value === 'add' ? void add() : setWhere(`new:${event.target.value}`))} className={FIELD}>
                        {projects.map(({ id }) => <option key={id} value={id}>{nameAt(id)}</option>)}
                        {!here && <option value="add">{say({ vi: 'Thêm dự án khác…', en: 'Add another project…' })}</option>}
                     </select>
                  </label>
               )}
               <label className="flex min-w-0 flex-col gap-1.5">
                  <span className="truncate">{say(pmName({ pm: { name: leadName(flows ?? []) } }))}</span>
                  <span className="relative">
                     <AgentLogo agent={agent} className="pointer-events-none absolute top-[11px] left-2.5 size-3.5" />
                     <select value={agent} onChange={(event) => setChosen({ ...chosen, agent: event.target.value as AgentId })} className={`${FIELD} pl-8`}>
                        {agents.map(({ id }) => <option key={id} value={id}>{[AGENT_NAMES[id], id === pm.agent && pm.model].filter(Boolean).join(' · ')}</option>)}
                     </select>
                  </span>
               </label>
               <label className="flex min-w-0 flex-col gap-1.5">
                  {say({ vi: 'Quyền', en: 'Access' })}
                  <select value={mode} onChange={(event) => setChosen({ ...chosen, permission: event.target.value as ChatPermissionMode })} className={FIELD}>
                     {(Object.keys(modesOf(agent)) as ChatPermissionMode[]).filter((one) => one !== 'plan' && (one !== 'auto' || agent === 'claude')).map((one) => <option key={one} value={one}>{modesOf(agent)[one].label}</option>)}
                  </select>
               </label>
            </div>
         )}
         {!leads && !!place && (
            <div role="radiogroup" aria-label={say({ vi: 'Làm ở đâu', en: 'Where' })} className="flex flex-col gap-[7px]" onKeyDown={(event) => {
               if (!event.key.startsWith('Arrow')) return;
               event.preventDefault();
               setWhere(`${own ? 'in' : 'new'}:${place}`);
               event.currentTarget.querySelector<HTMLElement>('[role=radio][tabindex="-1"]')?.focus();
            }}>
               <span aria-hidden>{say({ vi: 'Làm ở đâu', en: 'Where' })}</span>
               {([
                  ['new', { vi: 'Nhánh riêng', en: 'Own branch' }, { vi: `Flowie tạo một nhánh từ ${base} mới nhất, đặt tên theo task.`, en: `Flowie makes a branch from the newest ${base}, named after the task.` }],
                  ['in', main ? { vi: 'Nhánh chính', en: 'Main branch' } : { vi: `Nhánh ${nameOfBranch}`, en: `Branch ${nameOfBranch}` }, main ? { vi: 'Làm ngay trong thư mục chính, cùng chỗ với chat của bạn.', en: 'Works right in the main folder, beside your own chats.' } : { vi: 'Làm ngay trong worktree đang có của nhánh này.', en: 'Works right in the worktree this branch has.' }],
               ] as const).map(([kind, name, about]) => {
                  const on = where.startsWith(`${kind}:`);
                  return (
                     <button key={kind} type="button" role="radio" data-give-in={kind} aria-checked={on} tabIndex={on ? 0 : -1} onClick={() => setWhere(`${kind}:${place}`)} className={cn('flex w-full items-start gap-2.5 rounded-[9px] px-3 py-2 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring', on ? 'shadow-[0_0_0_2px_var(--hot)]' : 'shadow-[0_0_0_1px_var(--border)] hover:bg-foreground/4')}>
                        <span aria-hidden className={cn('mt-[3px] size-3.5 shrink-0 rounded-full border', on ? 'border-[4px] border-hot' : 'border-muted-foreground')} />
                        <span><b className="block font-medium">{say(name)}</b><span className="text-[12.5px] text-muted-foreground">{say(about)}</span></span>
                     </button>
                  );
               })}
            </div>
         )}
         <p className="m-0 text-xs text-muted-foreground">{turn.now ? say({ vi: 'Bấm Giao thì đội bắt đầu trong phòng của bàn này.', en: 'Press Give and the team starts in the room of this desk.' }) : turn.room ? say({ vi: 'Bàn này có task đang chờ, nên task xếp vào cuối hàng chờ.', en: 'This desk has tasks waiting, so the task goes to the end of the queue.' }) : say({ vi: 'Phòng của bàn này đang đủ việc, nên task xếp vào hàng chờ.', en: 'The room of this desk is busy, so the task waits in its queue.' })}{' '}{say({ vi: 'Không bot nào có nhiều quyền hơn PM. Deploy luôn chờ bạn bấm mới bắt đầu.', en: 'No bot has more access than the PM. A deploy never starts before you press.' })}{unasked && ` ${say({ vi: 'Nhưng với quyền này, agent vẫn có thể tự gõ lệnh deploy trong shell mà không hỏi bạn.', en: 'With this access, though, an agent could still type a deploy command in its shell without asking you.' })}`}{!!held.length && ` ${say({ vi: `Với quyền này, ${held.join(', ')} sẽ hỏi bạn nhiều hơn quy trình định.`, en: `With this access, ${held.join(', ')} will ask you more than the flow means them to.` })}`}</p>
         {!!waits && (
            <section data-give-queue aria-label={say({ vi: 'Hàng chờ', en: 'Queue' })} className="-mx-2 flex max-h-44 flex-col overflow-y-auto border-t border-border px-2 pt-2.5 text-[13px] [scrollbar-width:thin]">
               <h3 className="m-0 mb-1 flex text-xs font-semibold text-muted-foreground">{say({ vi: 'Hàng chờ', en: 'Queue' })}<span className="ml-auto">{waits}</span></h3>
               <Held desk={room} className="mb-1" />
               <QueueList desk={room} />
            </section>
         )}
         {!!place && alert}
         <div className="flex items-center justify-end gap-2">
            <Button onClick={close}>{say({ vi: 'Huỷ', en: 'Cancel' })}</Button>
            <Button primary type="submit" disabled={busy || adding || !ready}>{busy ? say({ vi: 'Đang giao…', en: 'Giving…' }) : turn.now ? say({ vi: 'Giao', en: 'Give' }) : say({ vi: 'Xếp hàng', en: 'Queue' })}</Button>
         </div>
      </form>
   );
}
