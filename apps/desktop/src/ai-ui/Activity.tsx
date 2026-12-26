// The Activity page, after Orca's inbox and prototype v3: filters for what needs you, what is done
// and what failed; "To do" (agents waiting on you) above "Earlier" (results); each row opens its
// agent's tab and is then read. "Mark all read" leaves the to-dos, which clear only when answered.
// VI: Trang Activity, theo inbox của Orca và prototype v3: lọc việc cần bạn, việc đã xong và việc lỗi; "To do"
// VI: (agent đang chờ bạn) ở trên "Earlier" (kết quả); bấm một dòng thì mở tab agent đó và đánh dấu đã đọc.
// VI: "Mark all read" không đụng tới to-do, vì chúng chỉ hết khi được trả lời.
import { useState } from 'react';
import { CUT } from '../ai/turn';
import type { AgentStatus } from '../ai/types';
import {
   clearResults,
   markAllRead,
   markTabRead,
   needsYou,
   nextWaiting,
   type InboxResult,
} from './inbox';
import { AGENT_NAMES, activateTab, detailIn, openActivity, selectWorktree, useApp, useSay, worktreeById } from './store';
import { AgentLogo, Button, cn, shortTimeAgo, StatusGlyph } from './ui';
import { showBot, useBots, useResults } from './bot-store';
import { useReports } from './workers';

type Filter = 'needs' | 'done' | 'failed' | 'all';

// Opens the agent waiting longest, the next one on each call, and Activity when none waits.
// VI: Mở agent đang chờ lâu nhất, mỗi lần gọi tới agent kế tiếp, và mở Activity khi không có agent nào chờ.
let visited = '';
export function openNextWaiting() {
   const next = nextWaiting(Object.values(useApp.getState().agentStatus), visited);
   if (!next) return openActivity();
   visited = next.paneKey;
   openAgent(next.worktreeId, next.tabId);
}

// Opens the agent's worktree and tab. VI: Mở worktree và tab của agent.
export function openAgent(worktreeId: string, tabId: string) {
   // A bot's chat opens on the bot's page. VI: Chat của bot mở trên trang của bot.
   if (worktreeId.startsWith('bot::')) {
      const bot = useBots.getState().bots.find(({ folder }) => `bot::${folder}` === worktreeId);
      if (bot) showBot(bot.id, tabId.replace(/^bot-tab-/, ''));
      markTabRead(tabId);
      return;
   }
   selectWorktree(worktreeId);
   activateTab(worktreeId, tabId);
   markTabRead(tabId);
}

// The worktree and its project, as the row's last line. VI: Worktree và dự án của nó, ở dòng cuối.
function placeOf(worktreeId: string) {
   if (worktreeId.startsWith('bot::')) {
      return useBots.getState().bots.find(({ folder }) => `bot::${folder}` === worktreeId)?.name ?? '';
   }
   const worktree = worktreeById(worktreeId);
   if (!worktree) return '';
   const listing = useApp.getState().listings.find(({ repo }) => repo.id === worktree.repoId);
   return [worktree.displayName || worktree.name, listing?.repo.displayName]
      .filter(Boolean)
      .join(' · ');
}

// What waits on the person: agents asking for an answer or a permission, and what bots ask or offer.
// VI: Những gì đang chờ người dùng: agent hỏi hay xin quyền, và điều bot hỏi hoặc đề xuất.
export function useTodos() {
   const statuses = useApp((state) => state.agentStatus);
   const bots = useBots((state) => state.bots);
   // Items a bot set to Needs you, as prototype v3's "Nunu · Waiting for your answer".
   // VI: Item mà bot đặt Needs you, như "Nunu · Waiting for your answer" của prototype v3.
   const botTodo = bots.flatMap((bot) => {
      const placeOf = (chatId?: string) => {
         const title = bot.chats.find((one) => one.chatId === chatId)?.title ?? 'Home';
         return title === 'Home' ? 'Home Chat' : title;
      };
      return [
         ...bot.offers
            .filter(({ status }) => status === 'open')
            .map(({ id, name, chatId, createdAt }) => ({ key: id, botId: bot.id, open: () => showBot(bot.id), offer: true, title: `${bot.name} · Offers a new bot`, detail: name, place: placeOf(chatId), at: createdAt })),
         ...bot.items
            .filter(({ status }) => status === 'needs_you')
            .map((item) => ({ key: `${bot.id}#${item.number}`, botId: bot.id, open: () => showBot(bot.id), offer: false, title: `${bot.name} · Waiting for your answer`, detail: item.ask ?? item.title, place: placeOf(item.chatId), at: item.updatedAt })),
      ];
   });
   const todo = Object.values(statuses)
      .filter(needsYou)
      .sort((a, b) => b.stateStartedAt - a.stateStartedAt);
   return { todo, botTodo };
}

export function ActivityPage() {
   const say = useSay();
   const [filter, setFilter] = useState<Filter>('all');
   const results = useResults();
   const { todo, botTodo } = useTodos();
   const reports = useReports();
   const waiting = todo.length + botTodo.length + reports.length;
   const earlier = results.filter(
      ({ kind }) => filter === 'all' || (filter !== 'needs' && kind === filter)
   );
   const showTodo = filter === 'all' || filter === 'needs';
   const chips: { key: Filter; label: string; glyph?: 'blocked' | 'done' | 'failed' }[] = [
      {
         key: 'needs',
         label: `Needs you${waiting ? ` ${waiting}` : ''}`,
         glyph: 'blocked',
      },
      { key: 'done', label: 'Done', glyph: 'done' },
      { key: 'failed', label: 'Failed', glyph: 'failed' },
      { key: 'all', label: 'All' },
   ];
   const empty = !(showTodo && waiting) && !earlier.length;
   return (
      <div className="absolute inset-0 flex flex-col" data-activity>
         <div className="flex h-9 shrink-0 items-center gap-2 border-b border-border px-3.5">
            <b className="font-semibold">Activity</b>
            <span className="flex-1" />
            <Button
               className="h-[26px]"
               disabled={!results.some(({ read }) => !read)}
               onClick={markAllRead}
            >
               Mark all read
            </Button>
            <Button className="h-[26px]" disabled={!results.length} onClick={clearResults}>
               Clear
            </Button>
         </div>
         <div className="min-h-0 flex-1 overflow-auto px-[26px] py-[18px]">
            <div className="mb-3 flex flex-wrap gap-1.5">
               {chips.map(({ key, label, glyph }) => (
                  <button
                     key={key}
                     type="button"
                     aria-pressed={filter === key}
                     onClick={() => setFilter(key)}
                     className={cn(
                        'inline-flex h-[26px] items-center gap-1.5 rounded-full border px-2.5 text-[13px]',
                        filter === key
                           ? 'border-transparent bg-pill-active text-foreground'
                           : 'border-border text-muted-foreground hover:bg-foreground/5'
                     )}
                  >
                     {glyph && <StatusGlyph state={glyph} />}
                     {label}
                  </button>
               ))}
            </div>
            {showTodo && !!waiting && (
               <>
                  <Heading>To do</Heading>
                  {botTodo.map(({ key, botId, offer, open, ...row }) => (
                     <Row key={key} {...row} unread onClick={open} />
                  ))}
                  {reports.map(({ worker, said, words, open }) => (
                     <Row key={worker.id} agent={worker.agent} title={worker.name} detail={words} place={placeOf(worker.worktreeId)} at={said.at} unread onClick={open} />
                  ))}
                  {todo.map((status) => (
                     <TodoRow key={status.paneKey} status={status} />
                  ))}
               </>
            )}
            {!!earlier.length && (
               <>
                  <Heading>Earlier</Heading>
                  {earlier.map((result) => (
                     <ResultRow key={result.id} result={result} />
                  ))}
               </>
            )}
            {empty && (
               <div className="mt-[14vh] flex flex-col items-center gap-1.5 text-center">
                  <span className="text-[15px] font-medium">
                     {say({ vi: 'Bạn đã xem hết', en: 'You’re all caught up' })}
                  </span>
               </div>
            )}
            <p className="mt-3.5 text-xs text-muted-foreground">
               {say({
                  vi: 'Agent đang chờ bạn và việc đã xong hiện ở đây. Agent đang chạy thì xem cạnh tab của nó trong danh sách.',
                  en: 'Agents waiting on you and finished work show here. Running agents show beside their tab in the list.',
               })}
            </p>
         </div>
      </div>
   );
}

const Heading = ({ children }: { children: string }) => (
   <div className="mt-1.5 mb-2 text-xs font-medium tracking-wide text-muted-foreground uppercase first:mt-0">
      {children}
   </div>
);

function Row({
   agent,
   title,
   detail,
   place,
   at,
   unread,
   onClick,
}: {
   agent?: InboxResult['agent'];
   title: string;
   detail?: string;
   place: string;
   at: number;
   unread: boolean;
   onClick: () => void;
}) {
   return (
      <button
         type="button"
         data-unread={unread}
         onClick={onClick}
         className={cn(
            'mb-2 flex w-full items-start gap-2.5 rounded-[10px] border px-3 py-2.5 text-left hover:bg-foreground/4',
            unread ? 'border-agent-question/45' : 'border-border'
         )}
      >
         <span className="mt-0.5">
            <AgentLogo agent={agent} />
         </span>
         <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate font-medium">{title}</span>
            {detail && (
               <span className="truncate text-xs text-muted-foreground">{detail}</span>
            )}
            {place && <span className="truncate text-xs text-muted-foreground">{place}</span>}
         </span>
         <span className="shrink-0 text-xs text-muted-foreground">{shortTimeAgo(at)}</span>
      </button>
   );
}

function TodoRow({ status }: { status: AgentStatus }) {
   const name = status.agent ? AGENT_NAMES[status.agent] : 'Agent';
   const asks = status.state === 'blocked' ? 'wants your approval' : 'is waiting for your answer';
   return (
      <Row
         agent={status.agent}
         title={`${name} · ${status.title ? `${status.title} ` : ''}${asks}`}
         detail={status.detail}
         place={placeOf(status.worktreeId)}
         at={status.stateStartedAt}
         unread
         onClick={() => openAgent(status.worktreeId, status.tabId)}
      />
   );
}

function ResultRow({ result }: { result: InboxResult }) {
   const say = useSay();
   const name = result.agent ? AGENT_NAMES[result.agent] : 'Agent';
   return (
      <Row
         agent={result.agent}
         title={
            result.kind === 'done'
               ? `${name} finished${result.title ? ` · ${result.title}` : ''}`
               : `${result.detail === CUT.en ? say({ vi: `${name} bị ngắt`, en: `${name} was interrupted` }) : `${name} · Last turn failed`}${result.title ? ` · ${result.title}` : ''}`
         }
         detail={detailIn(say, result.detail)}
         place={placeOf(result.worktreeId)}
         at={result.at}
         unread={!result.read}
         onClick={() => openAgent(result.worktreeId, result.tabId)}
      />
   );
}
