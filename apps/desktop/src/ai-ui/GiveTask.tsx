// "Give a task to a flow" (DTD-2281): which task, through which flow, and where. From a chat, that chat becomes the lead.
// VI: "Giao task cho quy trình" (DTD-2281): task nào, theo quy trình nào, và làm ở đâu. Mở từ một chat thì chat đó làm trưởng nhóm.
import { SlidersHorizontal, Star, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { nameOf, type Flow } from '../ai/flow';
import { isCustom } from '../ai/custom-agent';
import { DESK, type AgentId, type ChatPermissionMode } from '../ai/types';
import { api, RequestFailed } from './api';
import type { Pm } from '../ai/flow-saved';
import { modesOf } from './chat/Composer';
import { usualPm } from './flow-setup';
import { setUpFlows, startRun, useFlows, useRoom, type Giving } from './flows';
import { AGENT_NAMES, allWorktrees, isGit, useApp, useChats, useSay, useUsableAgents, worktreeById } from './store';
import { useTabTitle } from './Tile';
import { Held, QueueList, useTurn } from './TeamQueue';
import { AgentLogo, Button, cn, Dialog, IconButton } from './ui';

// What each mode lets an agent do, from the narrowest on, as a step's access. VI: Mỗi chế độ cho agent làm tới đâu, từ hẹp nhất, theo mức quyền của bước.
const REACH = ['read', 'ask', 'edit', 'auto', 'full'];
const REACH_OF: Record<ChatPermissionMode, string> = { plan: 'read', default: 'ask', acceptEdits: 'edit', auto: 'auto', bypassPermissions: 'full' };

const FIELD = 'h-9 w-full min-w-0 rounded-[9px] border border-border bg-background px-2.5 outline-none focus-visible:border-ring disabled:opacity-50';
const TASK = /^\s*([A-Za-z][A-Za-z0-9]*(?:-[A-Za-z]+)*-\d+)\s*:?\s*/;
const close = () => useFlows.setState({ giving: undefined });

export function GiveTask() {
   const giving = useFlows((state) => state.giving);
   return (
      <Dialog open={!!giving} onClose={close} width="w-[620px]">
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
   const leads = !!known && giving.from!.worktreeId !== DESK;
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
   const here = worktreeById(giving.place);
   const places = (here ? [here] : allWorktrees().filter(({ isMainWorktree }) => isMainWorktree)).filter(({ id }) => isGit(id)).flatMap(({ id, displayName, name }) => [
      { value: `new:${id}`, label: say({ vi: `Worktree mới, tách từ ${displayName || name}`, en: `A new worktree of ${displayName || name}` }) },
      { value: `in:${id}`, label: here ? say({ vi: `Ngay trong ${displayName || name}`, en: `Here in ${displayName || name}` }) : say({ vi: `Trong ${displayName || name}`, en: `In ${displayName || name}` }) },
   ]);
   const [where, setWhere] = useState(places[0]?.value ?? '');
   const [busy, setBusy] = useState(false);
   const [problem, setProblem] = useState('');
   const task = useRef<HTMLInputElement>(null);
   const turn = useTurn(giving.place);
   const waits = useRoom(giving.place).queue.length;
   const ways = useRef<HTMLDivElement>(null);
   const fail = (cause: unknown) => {
      const { vi, en, detail } = cause instanceof RequestFailed ? cause.failure : ({ detail: String(cause) } as RequestFailed['failure']);
      setProblem((vi && say({ vi, en: en ?? vi })) || detail || '');
   };
   // The flows of the project the task goes to. VI: Các quy trình của dự án mà task sẽ vào.
   const place = leads ? giving.from!.worktreeId : where.replace(/^(new|in):/, '');
   useEffect(() => {
      let over = false;
      void (place ? api.flows.saved(place, lang) : api.flows.list(lang).then((flows) => ({ flows, pm: undefined }))).then(({ flows: found, pm }) => {
         if (over) return;
         setFlows(found);
         setSaved(pm);
         setWay(Math.max(0, found.findIndex(({ main }) => main)));
      }, (cause) => over || fail(cause));
      return () => void (over = true);
   }, [lang, place]);
   const submit = async () => {
      const typed = task.current!.value.trim();
      if (busy || !flows) return;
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
      setWay(next);
      ways.current?.querySelectorAll<HTMLElement>('[role=radio]')[next]?.focus();
   };
   const given = leads ? (known.state.permissionMode ?? 'default') : mode;
   const reach = REACH.indexOf(REACH_OF[given]);
   // These two run commands without asking, so an agent could deploy by itself in its shell. VI: Hai mức này chạy lệnh mà không hỏi, nên agent có thể tự deploy trong shell của nó.
   const unasked = given === 'auto' || given === 'bypassPermissions';
   const held = flows?.[way]?.steps.filter(({ kind, access }) => kind !== 'in' && access && REACH.indexOf(access) > reach).map((step) => say(nameOf(step))) ?? [];
   const ready = !!flows?.length && (leads || !!places.length);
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
                  onClick={() => setWay(index)}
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
         {leads ? <Lead giving={giving} /> : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
               <label className="flex min-w-0 flex-col gap-1.5">
                  {say({ vi: 'Làm ở đâu', en: 'Where' })}
                  <select value={where} disabled={!places.length} onChange={(event) => setWhere(event.target.value)} className={FIELD}>
                     {places.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
                  </select>
               </label>
               <label className="flex min-w-0 flex-col gap-1.5">
                  {'PM'}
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
         <p className="m-0 text-xs text-muted-foreground">{turn.now ? say({ vi: 'Bấm Giao thì đội bắt đầu trong phòng của bàn này.', en: 'Press Give and the team starts in the room of this desk.' }) : turn.room ? say({ vi: 'Bàn này có task đang chờ, nên task xếp vào cuối hàng chờ.', en: 'This desk has tasks waiting, so the task goes to the end of the queue.' }) : say({ vi: 'Phòng của bàn này đang đủ việc, nên task xếp vào hàng chờ.', en: 'The room of this desk is busy, so the task waits in its queue.' })}{' '}{say({ vi: 'Không bot nào có nhiều quyền hơn PM. Deploy luôn chờ bạn bấm mới bắt đầu.', en: 'No bot has more access than the PM. A deploy never starts before you press.' })}{unasked && ` ${say({ vi: 'Nhưng với quyền này, agent vẫn có thể tự gõ lệnh deploy trong shell mà không hỏi bạn.', en: 'With this access, though, an agent could still type a deploy command in its shell without asking you.' })}`}{!!held.length && ` ${say({ vi: `Với quyền này, ${held.join(', ')} sẽ hỏi bạn nhiều hơn quy trình định.`, en: `With this access, ${held.join(', ')} will ask you more than the flow means them to.` })}`}</p>
         {!leads && !places.length && <p className="m-0 text-[13px] text-muted-foreground">{say({ vi: 'Quy trình chạy trong một dự án Git. Thêm dự án ở danh sách bên trái trước.', en: 'A flow runs in a Git project. Add one in the list on the left first.' })}</p>}
         {!!waits && (
            <section data-give-queue aria-label={say({ vi: 'Hàng chờ', en: 'Queue' })} className="-mx-2 flex max-h-44 flex-col overflow-y-auto border-t border-border px-2 pt-2.5 text-[13px] [scrollbar-width:thin]">
               <h3 className="m-0 mb-1 flex text-xs font-semibold text-muted-foreground">{say({ vi: 'Hàng chờ', en: 'Queue' })}<span className="ml-auto">{waits}</span></h3>
               <Held desk={giving.place} className="mb-1" />
               <QueueList desk={giving.place} />
            </section>
         )}
         {problem && <p role="alert" className="m-0 text-[13px] text-destructive">{problem}</p>}
         <div className="flex items-center justify-end gap-2">
            <Button onClick={close}>{say({ vi: 'Huỷ', en: 'Cancel' })}</Button>
            <Button primary type="submit" disabled={busy || !ready}>{busy ? say({ vi: 'Đang giao…', en: 'Giving…' }) : turn.now ? say({ vi: 'Giao', en: 'Give' }) : say({ vi: 'Xếp hàng', en: 'Queue' })}</Button>
         </div>
      </form>
   );
}
