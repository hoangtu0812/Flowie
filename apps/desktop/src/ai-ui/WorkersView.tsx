// The Workers tile (DTD-2123), after Tern's Agent Inspector: the workers a chat or terminal gave work to, one line each, or those
// of every one. A line opens in place on what the worker was asked, what it asks and what can be done with it. Everything is read
// from the daemon's records and the workers' own chats; nothing is kept here.
// VI: Ô Workers (DTD-2123), theo Agent Inspector của Tern: các worker mà một chat hay terminal đã giao việc, mỗi worker một dòng,
// VI: hoặc của tất cả. Bấm một dòng thì mở ra ngay tại chỗ: worker được giao gì, đang hỏi gì và làm được gì với nó. Mọi thứ đọc từ
// VI: bản ghi của daemon và chat của chính worker; ở đây không giữ gì.
import { ChevronRight, Network, Plus } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { Worker } from '../ai/orchestration';
import type { ChatRecord, Tab } from '../ai/types';
import { api } from './api';
import { ApprovalCard } from './chat/Approval';
import { took } from './chat/activity';
import { modelWords } from './chat/ChatPane';
import { effortLabel } from './chat/Composer';
import { needsYou } from './inbox';
import { PaneBar } from './Tile';
import { agentWord, detailIn, showProblem, showWorkerChat, useApp, useChats, useSay, worktreeById } from './store';
import { AgentLogo, Button, cn, IconButton, StatusGlyph, useTicking } from './ui';
import { coordinatorOf, ranFor, treeOf, waitsFor, type Under } from './worker-tree';
import { startWorker, useWorkers } from './workers';

const DAY = 24 * 60 * 60_000;
type Approval = Extract<ChatRecord, { kind: 'approval' }>;

export function WorkersView({ tab, visible }: { tab: Tab; visible: boolean }) {
   const say = useSay();
   const workers = useWorkers((state) => state.workers);
   const tabs = useApp((state) => state.tabsByWorktree);
   const ptys = useApp((state) => state.ptyIdByTabId);
   const statuses = useApp((state) => state.agentStatus);
   const [open, setOpen] = useState<string>();
   const [older, setOlder] = useState(false);
   const list = useRef<HTMLDivElement>(null);
   const all = Object.values(tabs).flat();
   const tabOf = (key: string) => all.find((one) => coordinatorOf(one, ptys) === key);
   const nameOf = (key: string) => {
      const from = tabOf(key);
      return from ? from.customLabel || statuses[`${from.id}:main`]?.title || from.label : workers.find(({ coordinator }) => coordinator === key)?.coordinatorName;
   };
   // One that is itself a worker's chat stands under that worker, not at the top. VI: Coordinator vốn là chat của một worker thì nằm dưới worker đó, không đứng trên cùng.
   const tops = tab.path ? [tab.path] : [...new Set(workers.map(({ coordinator }) => coordinator))].filter((key) => !workers.some(({ chatId }) => key === `chat:${chatId}`));
   const groups = tops.map((key) => ({ key, rows: treeOf(workers, key) })).filter(({ rows }) => rows.length);
   const isOld = ({ worker: { status, doneAt, startedAt } }: Under) => status !== 'running' && status !== 'settled' && (doneAt ?? startedAt) < Date.now() - DAY;
   const old = groups.flatMap(({ rows }) => rows).filter(isOld).length;
   const shown = groups.map(({ key, rows }) => ({ key, rows: older ? rows : rows.filter((row) => !isOld(row)) })).filter(({ rows }) => rows.length);
   const lines = shown.flatMap(({ rows }) => rows);
   const liveOf = ({ chatId }: Worker) => {
      const own = all.find((one) => one.chatId === chatId);
      return own && statuses[`${own.id}:main`];
   };
   const count = (of: (worker: Worker) => boolean) => lines.filter(({ worker }) => of(worker)).length;
   const asking = count((worker) => { const live = liveOf(worker); return !!live && needsYou(live); });
   const working = count((worker) => liveOf(worker)?.state === 'working');
   useTicking(visible && lines.some(({ worker }) => worker.status === 'running'));
   const from = tab.path ? tabOf(tab.path) : undefined;

   // Up and Down go from line to line. VI: Lên và Xuống đi từ dòng này sang dòng khác.
   const keys = (event: KeyboardEvent) => {
      const by = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
      const heads = [...list.current!.querySelectorAll<HTMLElement>('[data-worker-head]')];
      const at = heads.indexOf(event.target as HTMLElement);
      if (!by || at < 0) return;
      event.preventDefault();
      heads[Math.max(0, Math.min(heads.length - 1, at + by))]!.focus();
   };
   return (
      <div data-pane={tab.id} data-workers className="absolute inset-0 flex flex-col bg-background" style={{ visibility: visible ? 'visible' : 'hidden' }}>
         <PaneBar named={false}>
            <Network className="size-[17px] shrink-0 text-hot @max-[260px]/tile:hidden" />
            <strong className="shrink-0 text-sm font-medium text-foreground">Workers</strong>
            <span className="min-w-0 flex-1 truncate @max-[260px]/tile:hidden" data-workers-count>
               {[
                  tab.path && nameOf(tab.path),
                  !!asking && say({ vi: `${asking} cần bạn`, en: `${asking} need${asking === 1 ? 's' : ''} you` }),
                  !!working && say({ vi: `${working} đang làm`, en: `${working} working` }),
               ].filter(Boolean).join(' · ')}
            </span>
            {from && <IconButton label={say({ vi: 'Giao việc cho worker mới', en: 'Give work to a new worker' })} className="ml-auto size-6" onClick={() => startWorker(from)}><Plus /></IconButton>}
         </PaneBar>
         <div ref={list} onKeyDown={keys} className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto pb-3 text-[13px]">
            {shown.map(({ key, rows }) => (
               <section key={key} aria-label={nameOf(key)}>
                  {!tab.path && (
                     <div className="flex h-8 items-end gap-1 px-3.5 pb-1 text-xs text-muted-foreground">
                        <span className="min-w-0 truncate">{nameOf(key)}</span>
                        {tabOf(key) && <IconButton label={say({ vi: `Giao thêm việc từ ${nameOf(key)}`, en: `Give out more work from ${nameOf(key)}` })} className="-mb-1 size-6" onClick={() => startWorker(tabOf(key)!)}><Plus /></IconButton>}
                     </div>
                  )}
                  {rows.map((row) => (
                     <Row key={row.worker.id} {...row} visible={visible} open={open === row.worker.id} onToggle={() => setOpen(open === row.worker.id ? undefined : row.worker.id)} />
                  ))}
               </section>
            ))}
            {!!old && (
               <button type="button" aria-expanded={older} onClick={() => setOlder(!older)} className="flex h-9 w-full items-center gap-1.5 px-3.5 text-left text-muted-foreground hover:text-foreground">
                  <ChevronRight className={cn('size-3.5', older && 'rotate-90')} />
                  {say({ vi: `${old} worker đã kết thúc hơn một ngày trước`, en: `${old} that ended more than a day ago` })}
               </button>
            )}
            {!lines.length && !old && (
               <div className="flex flex-col items-start gap-3 px-4 pt-4 text-muted-foreground">
                  <p className="m-0">
                     {say({
                        vi: 'Chưa có worker nào. Agent trong chat tự giao việc khi bạn bảo nó chia việc, hoặc bạn tự giao. Worker làm trong worktree riêng và báo lại cho chat đã giao.',
                        en: 'No workers yet. The agent in a chat gives work out when you ask it to split a job, or you do it yourself. A worker has its own worktree and reports to the chat that started it.',
                     })}
                  </p>
                  {from && <Button className="h-auto min-h-8 py-1 text-left" onClick={() => startWorker(from)}><Plus className="size-4 shrink-0" />{say({ vi: 'Giao việc cho worker', en: 'Give work to a worker' })}</Button>}
               </div>
            )}
         </div>
      </div>
   );
}

function Row({ worker, depth, open, visible, onToggle }: Under & { open: boolean; visible: boolean; onToggle: () => void }) {
   const say = useSay();
   const workers = useWorkers((state) => state.workers);
   const chat = useChats((chats) => chats[worker.chatId]);
   const live = useApp((state) => {
      const own = Object.values(state.tabsByWorktree).flat().find(({ chatId }) => chatId === worker.chatId);
      return own && state.agentStatus[`${own.id}:main`];
   });
   const place = useApp(() => worktreeById(worker.worktreeId));
   const waits = waitsFor(worker, workers);
   const over = worker.status === 'ended' || worker.status === 'destroyed';
   const done = worker.summary !== undefined && !worker.again;
   const asks = !!live && needsYou(live);
   // What it does now goes before what it said earlier: a worker that is done may have been given more.
   // Done means it said so; a turn that only ended is a rest.
   // VI: Việc đang làm đứng trước lời đã báo: worker đã xong vẫn có thể được giao thêm việc. Xong nghĩa là nó đã báo xong; một lượt
   // VI: chỉ mới kết thúc là đang nghỉ.
   const state = waits.length ? 'inactive' : asks ? live.state : live?.state === 'working' ? 'working' : done ? 'done' : over || live?.state === 'done' ? 'inactive' : live?.state;
   const words = waits.length
      ? `${say({ vi: 'Chờ', en: 'Waits for' })} ${waits.join(', ')}`
      : asks
        ? `${say({ vi: 'Cần bạn', en: 'Needs you' })}${live.detail ? `: ${live.detail}` : ''}`
        : state === 'working'
          ? live!.detail || say({ vi: 'Đang làm', en: 'Working' })
          : state === 'done'
            ? worker.summary?.split('\n')[0]
            : worker.status === 'destroyed'
              ? say({ vi: 'Worktree đã xoá', en: 'Its worktree is gone' })
              : over
                ? say({ vi: 'Đã dừng khi chưa báo xong', en: 'Stopped before it said it was done' })
                : state === 'failed'
                  ? detailIn(say, live?.detail) || say({ vi: 'Lỗi', en: 'Failed' })
                  : say({ vi: 'Đang nghỉ, chưa báo xong', en: 'Idle, has not said it is done' });
   const ran = waits.length ? undefined : ranFor(worker, Date.now());
   const model = chat ? modelWords(chat.state) : [worker.model, worker.effort && effortLabel(worker.effort).toLowerCase()].filter(Boolean).join(' · ');
   const approval = chat?.state.status === 'waiting' ? chat.records.findLast((record): record is Approval => record.kind === 'approval' && record.state === 'pending') : undefined;
   // What it asks stands under its line without a press, and the card in the corner, which would lie over this tile, steps aside.
   // VI: Điều nó hỏi nằm ngay dưới dòng, không cần bấm, và thẻ ở góc, vốn sẽ che ô này, nhường chỗ.
   const answering = visible && !!approval;
   useEffect(() => {
      if (!answering) return;
      useWorkers.setState(({ answering }) => ({ answering: [...answering, worker.chatId] }));
      return () => useWorkers.setState(({ answering }) => ({ answering: answering.filter((id) => id !== worker.chatId) }));
   }, [answering]);
   const indent = { paddingLeft: 14 + depth * 18 };
   return (
      <div data-worker={worker.id} data-state={state} className={cn('border-b border-border', open && 'bg-foreground/3')}>
         <button type="button" data-worker-head aria-expanded={open} onClick={onToggle} style={indent} className="grid w-full gap-0.5 py-2 pr-3.5 text-left outline-none hover:bg-foreground/4 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring">
            <span className="flex min-w-0 items-center gap-2">
               <StatusGlyph state={state} />
               <AgentLogo agent={worker.agent} />
               <span className={cn('min-w-0 truncate font-medium', over && !done && 'text-muted-foreground')}>{worker.name}</span>
               <span className="min-w-0 shrink-[3] truncate text-xs text-muted-foreground @max-[330px]/tile:hidden">{agentWord(worker.agent)}{model && ` · ${model}`}</span>
               <span className="flex-1" />
               {place && place.name !== worker.name && <span className="max-w-[35%] shrink-0 truncate rounded bg-foreground/6 px-1.5 text-2xs text-muted-foreground @max-[420px]/tile:hidden">{place.displayName || place.name}</span>}
               {ran !== undefined && <span className={cn('shrink-0 text-2xs tabular-nums', state === 'working' ? 'text-agent-working' : 'text-muted-foreground')}>{took(ran)}</span>}
               <ChevronRight aria-hidden className={cn('size-3.5 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none', open && 'rotate-90')} />
            </span>
            <span className={cn('min-w-0 truncate pl-5 text-xs', asks ? 'text-[color-mix(in_oklab,var(--agent-question)_80%,var(--foreground))]' : state === 'failed' ? 'text-destructive' : 'text-muted-foreground', state === 'working' && live?.detail && 'font-mono')} data-worker-step>{words}</span>
         </button>
         {approval && (
            <div style={{ paddingLeft: indent.paddingLeft + 20 }} className="pt-1 pr-3.5 pb-3 text-[13px]">
               <div className="rounded-xl border border-agent-question/50 bg-agent-question/7 px-3 py-2.5">
                  <ApprovalCard key={approval.id} floating chatId={worker.chatId} approval={approval} root={place?.path} agentName={worker.name} />
               </div>
            </div>
         )}
         {open && (
            <div style={{ paddingLeft: indent.paddingLeft + 20 }} className="flex flex-col gap-2.5 pt-1 pr-3.5 pb-3" data-worker-more>
               {done && !!worker.summary && <Words title={say({ vi: 'Đã báo', en: 'Reported' })} text={worker.summary} />}
               <Words title={say({ vi: 'Việc được giao', en: 'Its task' })} text={worker.task} />
               {worker.status !== 'destroyed' && <Message worker={worker} />}
               <div className="flex flex-wrap gap-2">
                  {worker.status !== 'destroyed' && <Button className="h-7" onClick={() => void showWorkerChat(worker)}>{say({ vi: 'Mở chat', en: 'Open its chat' })}</Button>}
                  {!over && <Button className="h-7" onClick={() => void api.asCoordinator('worker.stop', { id: worker.id }, worker.coordinator).catch(showProblem)}>{say({ vi: 'Dừng', en: 'Stop' })}</Button>}
                  {worker.ownWorktree && place && !place.isMainWorktree && <Button className="h-7" onClick={() => useApp.setState({ removing: worker.worktreeId })}>{say({ vi: 'Xoá worktree…', en: 'Delete its worktree…' })}</Button>}
               </div>
            </div>
         )}
      </div>
   );
}

const Words = ({ title, text }: { title: string; text: string }) => (
   <div>
      <div className="text-xs text-muted-foreground">{title}</div>
      <div className="max-h-40 overflow-y-auto leading-[1.5] whitespace-pre-wrap select-text [overflow-wrap:anywhere] [scrollbar-width:thin]">{text}</div>
   </div>
);

// Goes the way its coordinator's own `flowie send` does, so a worker that ended is opened again and one that was done is at work again.
// VI: Đi đúng đường `flowie send` của coordinator, nên worker đã kết thúc được mở lại và worker đã xong được tính là làm tiếp.
function Message({ worker }: { worker: Worker }) {
   const say = useSay();
   const box = useRef<HTMLInputElement>(null);
   const [busy, setBusy] = useState(false);
   const hint = say({ vi: `Nhắn ${worker.name}`, en: `Message ${worker.name}` });
   const send = async () => {
      const text = box.current!.value.trim();
      if (!text || busy) return;
      setBusy(true);
      try {
         await api.asCoordinator('send', { to: worker.id, type: worker.summary === undefined ? 'status' : 'handoff', text }, worker.coordinator);
         // The line may have been folded, or more typed, while it went. VI: Trong lúc gửi, dòng có thể đã gập lại, hoặc đã có chữ mới.
         if (box.current?.value.trim() === text) box.current.value = '';
      } catch (cause) {
         showProblem(cause);
      } finally {
         setBusy(false);
      }
   };
   return (
      <form
         className="flex gap-2"
         onSubmit={(event) => {
            event.preventDefault();
            void send();
         }}
      >
         <input ref={box} aria-label={hint} placeholder={`${hint}…`} className="h-8 min-w-0 flex-1 rounded-lg border border-border bg-background px-2.5 outline-none placeholder:text-muted-foreground focus-visible:border-ring" />
         <Button type="submit" disabled={busy}>{say({ vi: 'Gửi', en: 'Send' })}</Button>
      </form>
   );
}
