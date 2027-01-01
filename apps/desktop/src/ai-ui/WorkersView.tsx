// The Workers tile (DTD-2123), after Tern's Agent Inspector: the workers a chat or terminal gave work to, one line each, or those
// of every one. A line opens in place on what the worker was asked, what it asks and what can be done with it. Everything is read
// from the daemon's records and the workers' own chats; nothing is kept here.
// VI: Ô Workers (DTD-2123), theo Agent Inspector của Tern: các worker mà một chat hay terminal đã giao việc, mỗi worker một dòng,
// VI: hoặc của tất cả. Bấm một dòng thì mở ra ngay tại chỗ: worker được giao gì, đang hỏi gì và làm được gì với nó. Mọi thứ đọc từ
// VI: bản ghi của daemon và chat của chính worker; ở đây không giữ gì.
import { ChevronRight, Network, Plus } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { Worker } from '../ai/orchestration';
import { SETUP, type ChatRecord, type Tab } from '../ai/types';
import { api } from './api';
import { ApprovalCard, askWords } from './chat/Approval';
import { took } from './chat/activity';
import { modelName, modelWords, useOffered } from './chat/ChatPane';
import { effortLabel } from './chat/Composer';
import { PaneBar, tabTitle } from './Tile';
import { agentWord, detailIn, showProblem, useApp, useChats, useSay, worktreeById } from './store';
import { AgentLogo, Button, cn, IconButton, StatusGlyph, useTicking } from './ui';
import { coordinatorOf, ownWords, ranFor, SETUP_WORDS, stuckOn, treeOf, waitsFor, workerState, type Under } from './worker-tree';
import { refreshWorkers, showWorkerChat, startWorker, useWorkers } from './workers';

const DAY = 24 * 60 * 60_000;
type Approval = Extract<ChatRecord, { kind: 'approval' }>;
const needs = (state: ReturnType<typeof workerState>) => state === 'blocked' || state === 'waiting';
// What is typed to a worker and not sent yet, by worker: it outlives its line folding and the tile closing.
// VI: Phần đang gõ cho một worker mà chưa gửi, theo worker: còn nguyên khi dòng gập lại hay ô đóng.
const unsent = new Map<string, string>();

export function WorkersView({ tab, visible }: { tab: Tab; visible: boolean }) {
   const say = useSay();
   const workers = useWorkers((state) => state.workers);
   const names = useWorkers((state) => state.names);
   const show = useWorkers((state) => state.show);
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
      return from ? tabTitle(from, statuses[`${from.id}:main`]) : (names[key] ?? workers.find(({ coordinator }) => coordinator === key)?.coordinatorName);
   };
   // One that is itself a worker's chat stands under that worker, not at the top. VI: Coordinator vốn là chat của một worker thì nằm dưới worker đó, không đứng trên cùng.
   const tops = tab.path ? [tab.path] : [...new Set(workers.map(({ coordinator }) => coordinator))].filter((key) => !workers.some(({ chatId }) => key === `chat:${chatId}`));
   const liveOf = ({ chatId }: Worker) => {
      const own = all.find((one) => one.chatId === chatId);
      return own && statuses[`${own.id}:main`]?.state;
   };
   // Those that need the person come first. While the pointer is on the lines, or on the corner card that came up over them, or
   // something is typed in one, they stay where they are, so nothing slides away under a click.
   // VI: Worker cần người dùng lên trước. Khi con trỏ đang ở trên các dòng, hay trên thẻ ở góc vừa hiện đè lên chúng, hoặc đang gõ
   // VI: trong một dòng, chúng đứng yên, để không gì trượt mất dưới cú bấm.
   // When what the pointer is on goes away, as the card does once it is answered, `:hover` holds nowhere until the browser has looked again, and
   // then `pointerover` comes. Until it does, the lines stay too. What fades out is on the page once more, in `.leaving` (motion.ts).
   // VI: Khi thứ nằm dưới con trỏ biến mất, như thẻ sau khi được trả lời, `:hover` không đúng ở đâu cả cho tới khi trình duyệt xem lại, rồi
   // VI: `pointerover` mới tới. Trước lúc đó các dòng cũng đứng yên. Thứ đang mờ dần thì lại nằm trên trang, trong `.leaving` (motion.ts).
   const pointed = useRef<Element | undefined>(undefined);
   useEffect(() => {
      const over = ({ target }: Event) => void (pointed.current = target as Element);
      const away = () => void (pointed.current = undefined);
      addEventListener('pointerover', over, true);
      document.documentElement.addEventListener('pointerleave', away);
      return () => {
         removeEventListener('pointerover', over, true);
         document.documentElement.removeEventListener('pointerleave', away);
      };
   }, []);
   const first = useRef<string[]>([]);
   const [, redraw] = useState(0);
   const gone = !!pointed.current && (!pointed.current.isConnected || !!pointed.current.closest('.leaving'));
   if (!gone && !list.current?.matches(':hover') && !document.querySelector('[data-reply-card]:hover') && !(document.activeElement instanceof HTMLInputElement && list.current?.contains(document.activeElement))) {
      first.current = workers.filter((worker) => needs(workerState(worker, liveOf(worker), workers))).map(({ id }) => id);
   }
   const asksIn = ({ rows }: { rows: Under[] }) => Number(rows.some(({ worker }) => first.current.includes(worker.id)));
   const groups = tops.map((key) => ({ key, rows: treeOf(workers, key, first.current) })).filter(({ rows }) => rows.length).sort((one, other) => asksIn(other) - asksIn(one));
   const isOld = ({ worker: { status, doneAt, startedAt } }: Under) => status !== 'running' && status !== 'settled' && (doneAt ?? startedAt) < Date.now() - DAY;
   const old = groups.flatMap(({ rows }) => rows).filter(isOld).length;
   const shown = groups.map(({ key, rows }) => ({ key, rows: older ? rows : rows.filter((row) => !isOld(row)) })).filter(({ rows }) => rows.length);
   const lines = shown.flatMap(({ rows }) => rows);
   const states = lines.map(({ worker }) => workerState(worker, liveOf(worker), workers));
   const asking = states.filter(needs).length;
   const working = states.filter((state) => state === 'working').length;
   useTicking(visible && lines.some(({ worker }) => worker.status === 'running'));
   // The line asked for from elsewhere, as from Needs you. VI: Dòng được yêu cầu mở từ nơi khác, như từ Cần bạn.
   useEffect(() => {
      if (!visible || !show || !lines.some(({ worker }) => worker.id === show)) return;
      setOpen(show);
      useWorkers.setState({ show: undefined });
      requestAnimationFrame(() => list.current?.querySelector(`[data-worker="${show}"]`)?.scrollIntoView({ block: 'nearest' }));
   });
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
            <Network className="size-[17px] shrink-0 text-hot @max-[220px]/tile:hidden" />
            {/* A narrow tile has room for one of the two, and whose workers these are tells two tiles apart.
                VI: Ô hẹp chỉ đủ chỗ cho một trong hai, và tên bên giao việc mới phân biệt được hai ô. */}
            <strong className={cn('shrink-0 text-sm font-medium text-foreground', tab.path && nameOf(tab.path) && '@max-[300px]/tile:sr-only')}>Workers</strong>
            <span className="min-w-0 flex-1 truncate @max-[300px]/tile:text-foreground" data-workers-count>
               {[
                  tab.path && nameOf(tab.path),
                  !!asking && say({ vi: `${asking} cần bạn`, en: `${asking} need${asking === 1 ? 's' : ''} you` }),
                  !!working && say({ vi: `${working} đang làm`, en: `${working} working` }),
               ].filter(Boolean).join(' · ')}
            </span>
            {from && <IconButton label={say({ vi: 'Giao việc cho worker mới', en: 'Give work to a new worker' })} className="ml-auto size-6" onClick={() => startWorker(from)}><Plus /></IconButton>}
         </PaneBar>
         <div ref={list} data-workers-list onKeyDown={keys} onPointerLeave={() => redraw((count) => count + 1)} className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto pb-3 text-[13px]">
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
                        vi: `Chưa có worker nào. Agent trong chat tự giao việc khi bạn bảo nó chia việc${from ? ', hoặc bạn tự giao' : ''}. Worker làm trong worktree riêng và báo lại cho chat đã giao.`,
                        en: `No workers yet. The agent in a chat gives work out when you ask it to split a job${from ? ', or you do it yourself' : ''}. A worker has its own worktree and reports to the chat that started it.`,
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
   const stuck = stuckOn(worker, workers);
   const over = worker.status === 'ended' || worker.status === 'destroyed';
   const done = worker.summary !== undefined && !worker.again;
   const state = workerState(worker, live?.state, workers);
   const asks = needs(state);
   const approval = chat?.state.status === 'waiting' ? chat.records.findLast((record): record is Approval => record.kind === 'approval' && record.state === 'pending') : undefined;
   // What it told a terminal with no agent stays in its open line once it counts as read. VI: Điều nó báo cho terminal không có agent vẫn còn trong dòng đang mở sau khi đã tính là đọc.
   const told = useRef(worker.said);
   if (worker.said || !open) told.current = worker.said;
   const said = told.current;
   const asked = approval ? say(askWords(approval, place?.path)) : live && needs(live.state) ? live.detail : said?.text.split('\n')[0];
   const words = stuck.includes(SETUP)
      ? say({ vi: 'Chưa bắt đầu: chưa chuẩn bị xong worktree', en: 'Not started: its worktree could not be prepared' })
      : stuck.length
      ? say({ vi: `${stuck.join(', ')} đã dừng khi chưa xong, nên worker này sẽ không tự bắt đầu`, en: `${stuck.join(', ')} stopped unfinished, so this one will not start by itself` })
      : waits.length
        ? `${say({ vi: 'Chờ', en: 'Waits for' })} ${waits.map((one) => (one === SETUP ? say(SETUP_WORDS) : one)).join(', ')}`
        : asks
          ? `${say({ vi: 'Cần bạn', en: 'Needs you' })}${asked ? `: ${asked}` : ''}`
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
   const offered = useOffered(worker.agent);
   const model = chat ? modelWords(chat.state) : [worker.model && modelName(worker.model, offered), worker.effort && effortLabel(worker.effort).toLowerCase()].filter(Boolean).join(' · ');
   // What it asks stands under its line without a press. The card in the corner, which would lie over this tile, steps aside only
   // while the first answer to it is really in sight.
   // VI: Điều nó hỏi nằm ngay dưới dòng, không cần bấm. Thẻ ở góc, vốn sẽ che ô này, chỉ nhường chỗ khi nút trả lời đầu tiên của
   // VI: yêu cầu thật sự đang được thấy.
   const request = useRef<HTMLDivElement>(null);
   useLayoutEffect(() => {
      const button = visible ? request.current?.querySelector('button') : undefined;
      const list = button?.closest('[data-workers-list]');
      if (!button || !list) return;
      // One entry for each tile that shows it, so a second tile takes back only its own. VI: Mỗi ô đang hiện nó giữ một mục, để ô thứ hai chỉ rút mục của chính mình.
      let shown = false;
      const say = (seen: boolean) => {
         if (seen === shown) return;
         shown = seen;
         useWorkers.setState(({ answering }) => ({ answering: seen ? [...answering, worker.chatId] : answering.toSpliced(answering.indexOf(worker.chatId), 1) }));
      };
      const look = () => {
         const [at, box] = [button.getBoundingClientRect(), list.getBoundingClientRect()];
         say(at.top >= box.top && at.bottom <= box.bottom);
      };
      look();
      const watch = new IntersectionObserver(look, { root: list, threshold: [0, 0.5, 1] });
      watch.observe(button);
      return () => {
         watch.disconnect();
         say(false);
      };
   }, [visible, approval?.id]);
   // A report is read once its line is open; a question once it is answered. VI: Báo cáo tính là đã đọc khi dòng của nó mở; câu hỏi thì khi đã được trả lời.
   const seen = () => void api.asCoordinator('worker.seen', { id: worker.id }, worker.coordinator).then(refreshWorkers, () => {});
   useEffect(() => {
      if (open && visible && worker.said && (over || worker.said.type !== 'question')) seen();
   }, [open, visible, worker.said?.at]);
   // The workers it gave work to that are still at it. VI: Các worker nó đã giao việc mà vẫn đang làm.
   const under = treeOf(workers, `chat:${worker.chatId}`).map(({ worker }) => worker).filter(({ status }) => status === 'running');
   const [asking, setAsking] = useState(false);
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
            <div ref={request} style={{ paddingLeft: indent.paddingLeft + 20 }} className="pt-1 pr-3.5 pb-3 text-[13px]">
               <div className="rounded-xl border border-agent-question/50 bg-agent-question/7 px-3 py-2.5">
                  <ApprovalCard key={approval.id} floating chatId={worker.chatId} approval={approval} root={place?.path} agentName={worker.name} />
               </div>
            </div>
         )}
         {!!stuck.length && (
            <div style={{ paddingLeft: indent.paddingLeft + 20 }} className="pr-3.5 pb-3">
               <Button className="h-7" onClick={() => void api.asCoordinator('send', { to: worker.id, type: 'status', text: `Start now, without waiting for ${stuck.join(', ')}.` }, worker.coordinator).catch(showProblem)}>{say({ vi: 'Bắt đầu ngay', en: 'Start it now' })}</Button>
               {stuck.includes(SETUP) && <Button className="ml-2 h-7" onClick={() => void api.worktrees.prepareAgain(worker.worktreeId).catch(showProblem)}>{say({ vi: 'Chuẩn bị lại', en: 'Set up again' })}</Button>}
            </div>
         )}
         {open && (
            <div style={{ paddingLeft: indent.paddingLeft + 20 }} className="flex flex-col gap-2.5 pt-1 pr-3.5 pb-3" data-worker-more>
               {done && !!worker.summary && <Words title={say({ vi: 'Đã báo', en: 'Reported' })} text={worker.summary} />}
               {!!said && said.type !== 'done' && !!ownWords({ ...worker, said }) && <Words title={said.type === 'question' ? say({ vi: 'Hỏi bạn', en: 'Asks you' }) : said.own ? say({ vi: 'Lời cuối của nó', en: 'Its last words' }) : say({ vi: 'Tin mới', en: 'News' })} text={ownWords({ ...worker, said })!} />}
               {said?.type === 'stalled' && state === 'working' && <Words title={say({ vi: 'Tin mới', en: 'News' })} text={say({ vi: 'Lâu rồi chưa có gì mới. Nó có thể đang chạy một lệnh dài, hoặc bị kẹt.', en: 'Nothing new for a while. It may be running a long command, or be stuck.' })} />}
               <Words title={say({ vi: 'Việc được giao', en: 'Its task' })} text={worker.task} />
               {worker.status !== 'destroyed' && <Message worker={worker} onSent={() => worker.said && seen()} />}
               {asking ? (
                  <StopAll worker={worker} under={under} onDone={() => setAsking(false)} />
               ) : (
                  <div className="flex flex-wrap gap-2">
                     {worker.status !== 'destroyed' && <Button className="h-7" onClick={() => void showWorkerChat(worker)}>{say({ vi: 'Mở chat', en: 'Open its chat' })}</Button>}
                     {!over && <Button className="h-7" onClick={() => (under.length ? setAsking(true) : void stop([worker]))}>{say({ vi: 'Dừng', en: 'Stop' })}</Button>}
                     {worker.ownWorktree && place && !place.isMainWorktree && <Button className="h-7" onClick={() => useApp.setState({ removing: worker.worktreeId })}>{say({ vi: 'Xoá worktree…', en: 'Delete its worktree…' })}</Button>}
                  </div>
               )}
            </div>
         )}
      </div>
   );
}

// Each as the one that started it, the parent first: a child that stops then wakes nobody. VI: Mỗi worker được dừng với tư cách nơi đã mở nó, worker cha trước: worker con dừng sau đó không đánh thức ai.
const stop = async (workers: Worker[]) => {
   for (const { id, coordinator } of workers) await api.asCoordinator('worker.stop', { id }, coordinator).catch(showProblem);
};

function StopAll({ worker, under, onDone }: { worker: Worker; under: Worker[]; onDone: () => void }) {
   const say = useSay();
   const names = under.map(({ name }) => name).join(', ');
   const answer = (label: string, act?: Worker[], first = false) => <Button className="h-auto min-h-7 py-0.5 text-left" autoFocus={first} onClick={() => (onDone(), act && void stop(act))}>{label}</Button>;
   return (
      <div role="group" data-stop-all aria-label={say({ vi: `Dừng ${worker.name}`, en: `Stop ${worker.name}` })} className="flex flex-col gap-2">
         <p className="m-0 [overflow-wrap:anywhere]">
            {say({
               vi: `${worker.name} đã giao việc cho ${under.length} worker vẫn đang làm: ${names}. Dừng cả chúng?`,
               en: `${worker.name} gave work to ${under.length === 1 ? 'a worker that is' : `${under.length} workers that are`} still running: ${names}. Stop ${under.length === 1 ? 'that one' : 'them'} too?`,
            })}
         </p>
         <div className="flex flex-wrap gap-2">
            {answer(say({ vi: 'Dừng tất cả', en: 'Stop all' }), [worker, ...under])}
            {answer(say({ vi: `Chỉ dừng ${worker.name}`, en: `Stop only ${worker.name}` }), [worker])}
            {answer(say({ vi: 'Không dừng', en: 'Keep running' }), undefined, true)}
         </div>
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
function Message({ worker, onSent }: { worker: Worker; onSent: () => void }) {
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
         if (unsent.get(worker.id)?.trim() === text) {
            unsent.delete(worker.id);
            if (box.current) box.current.value = '';
         }
         onSent();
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
         <input ref={box} defaultValue={unsent.get(worker.id)} onInput={(event) => unsent.set(worker.id, event.currentTarget.value)} aria-label={hint} placeholder={`${hint}…`} className="h-8 min-w-0 flex-1 rounded-lg border border-border bg-background px-2.5 outline-none placeholder:text-muted-foreground focus-visible:border-ring" />
         <Button type="submit" disabled={busy}>{say({ vi: 'Gửi', en: 'Send' })}</Button>
      </form>
   );
}
