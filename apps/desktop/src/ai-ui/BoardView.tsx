// The Board tab (DTD-2021): one bot's items in columns, each card sliding to its new column when the bot moves it. A card opens
// the item on the bot's page, where it is answered.
// VI: Tab Board (DTD-2021): các item của một bot theo cột, mỗi thẻ trượt sang cột mới khi bot chuyển nó. Bấm thẻ mở item trên
// VI: trang của bot, nơi trả lời nó.
import { Check, CircleHelp, Clock } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import type { BotItem, ItemStatus } from '../ai/bot-types';
import type { Tab } from '../ai/types';
import { waitingOn } from './bot-items';
import { showItem, useBots } from './bot-store';
import { glide } from './motion';
import { useSay } from './store';
import { PaneBar } from './Tile';
import { cn, shortTimeAgo } from './ui';

const MOST_DONE = 20;
const COLUMNS: { name: string; statuses: ItemStatus[] }[] = [
   { name: 'Todo', statuses: ['planned'] },
   { name: 'Doing', statuses: ['needs_you', 'working', 'waiting'] },
   { name: 'Done', statuses: ['done', 'canceled'] },
];

export function BoardView({ tab, visible }: { tab: Tab; visible: boolean }) {
   const say = useSay();
   const bot = useBots((state) => state.bots.find(({ id }) => id === tab.path));
   const [list, setList] = useState(false);
   const columns = COLUMNS.map(({ name, statuses }) => ({
      name,
      items: (bot?.items ?? [])
         .filter(({ status }) => statuses.includes(status))
         .sort((a, b) => statuses.indexOf(a.status) - statuses.indexOf(b.status) || b.updatedAt - a.updatedAt),
   }));
   const [todo, doing, done] = columns.map(({ items }) => items.length);
   const board = useRef<HTMLDivElement>(null);
   const places = useRef(new Map<string, { x: number; y: number }>());
   const order = columns.map(({ items }) => items.map(({ number }) => number).join()).join('|') + list;
   useLayoutEffect(() => {
      if (visible && board.current) places.current = glide(board.current, places.current);
   }, [order, visible]);
   const card = (item: BotItem) => <Card key={item.number} item={item} plain={list} />;
   return (
      <div data-pane={tab.id} data-board className="@container absolute inset-0 flex flex-col bg-background" style={{ visibility: visible ? 'visible' : 'hidden' }}>
         <PaneBar>
            <span className="flex-1 text-right font-mono whitespace-nowrap @max-xs:sr-only">{todo! + doing!} open · {done} done</span>
            <span className="inline-flex shrink-0 overflow-hidden rounded-md border border-border">
               {(['Board', 'List'] as const).map((name) => (
                  <button key={name} type="button" aria-pressed={list === (name === 'List')} onClick={() => setList(name === 'List')} className={cn('h-6 px-2.5', list === (name === 'List') ? 'bg-foreground/12 text-foreground' : 'hover:bg-foreground/6')}>
                     {name}
                  </button>
               ))}
            </span>
         </PaneBar>
         {!bot ? (
            <p className="px-4 text-[13px] text-muted-foreground">{say({ vi: 'Bot này không còn nữa.', en: 'This bot is gone.' })}</p>
         ) : (
            <div ref={board} className={cn('relative min-h-0 flex-1 overflow-auto p-2', list ? 'flex flex-col gap-3' : 'grid grid-cols-1 items-start gap-2 @sm:grid-cols-3')}>
               {columns.map(({ name, items }) => (
                  <section key={name} aria-label={name} data-column={name} className="flex min-w-0 flex-col gap-1.5 rounded-xl bg-foreground/4 p-1.5">
                     <h3 className="mx-2 my-1 flex items-center gap-2 text-[14px] font-semibold">
                        {name} <span className="font-normal text-muted-foreground">{items.length}</span>
                        {name === 'Done' && !!items.length && <Check className="size-3.5 text-agent-done" />}
                     </h3>
                     {(name === 'Done' ? items.slice(0, MOST_DONE) : items).map(card)}
                  </section>
               ))}
            </div>
         )}
      </div>
   );
}

function Card({ item, plain }: { item: BotItem; plain: boolean }) {
   const say = useSay();
   const closed = item.status === 'done' || item.status === 'canceled';
   const waits = item.status === 'waiting' ? waitingOn(item.note) : '';
   return (
      <button
         type="button"
         data-flip={item.number}
         data-card={item.number}
         data-status={item.status}
         data-ask={item.status === 'needs_you' || undefined}
         onClick={() => showItem(item)}
         className={cn('flex w-full gap-2 rounded-xl border border-border bg-card p-2 text-left transition-colors hover:border-hot', plain && 'items-center')}
      >
         <span aria-hidden className={cn('mt-0.5 grid size-[18px] shrink-0 place-items-center rounded-full border-2', closed ? 'border-hot bg-hot text-background' : 'border-muted-foreground/50')}>
            {item.status === 'done' && <Check className="size-3" strokeWidth={3} />}
         </span>
         <span className={cn('flex min-w-0 flex-1 gap-1.5', plain ? 'items-center' : 'flex-col')}>
            <span className={cn('min-w-0 flex-1 text-[13.5px] leading-[1.4]', plain ? 'truncate' : 'line-clamp-2', closed && 'text-muted-foreground')}>{item.title}</span>
            <span className="flex shrink-0 flex-wrap items-center gap-1 text-xs text-muted-foreground [&>span]:inline-flex [&>span]:items-center [&>span]:gap-1 [&>span]:rounded-full [&>span]:bg-foreground/7 [&>span]:px-2 [&>span]:leading-[20px] [&>span]:whitespace-nowrap">
               <span className="font-mono">#{item.number}</span>
               {item.status === 'needs_you' && <span className="text-agent-question"><CircleHelp className="size-3" />{say({ vi: 'Cần bạn', en: 'Needs you' })}</span>}
               {waits && <span className="max-w-full min-w-0"><Clock className="size-3 shrink-0" /><span className="truncate">{waits}</span></span>}
               <span>{shortTimeAgo(item.closedAt ?? item.updatedAt)}</span>
            </span>
         </span>
      </button>
   );
}
