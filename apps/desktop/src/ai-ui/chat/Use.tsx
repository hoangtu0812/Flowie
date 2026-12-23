// What a turn used, in one small line under it (DTD-1829); a click shows the parts, and what the whole chat and its
// worktree used. VI: Một lượt đã dùng bao nhiêu, trên một dòng nhỏ bên dưới (DTD-1829); bấm để xem từng phần, và cả chat
// VI: cùng worktree của nó đã dùng bao nhiêu.
import { useState } from 'react';
import type { ChatRecord, Spent } from '../../ai/types';
import { api } from '../api';
import { useApp, useChats, useSay } from '../store';
import { cn, Popover } from '../ui';
import { money, short } from './activity';

type End = Extract<ChatRecord, { kind: 'turn' }>;

export function TurnUse({ end, chatId, bot }: { end: End; chatId: string; bot: boolean }) {
   const say = useSay();
   const lang = useApp((state) => state.lang);
   const spent = useChats((chats) => chats[chatId]?.state.spent);
   const [open, setOpen] = useState<'up' | 'down'>();
   const [around, setAround] = useState<Spent & { chats: number }>();
   const { use, costUsd } = end;
   if (!use) return null;
   const read = use.input + use.cacheRead + use.cacheWrite;
   const show = (above: number) => {
      // Not from a daemon older than this; the row is then left out. VI: Daemon cũ hơn không có; khi đó bỏ dòng này.
      api.chat.spent(chatId).then(setAround, () => setAround(undefined));
      setOpen(above > 330 ? 'up' : 'down');
   };
   const parts: [string, string][] = [
      [say({ vi: 'Đọc mới', en: 'New input' }), short(use.input, lang)],
      [say({ vi: 'Đọc từ cache', en: 'Read from cache' }), short(use.cacheRead, lang)],
   ];
   if (use.cacheWrite) parts.push([say({ vi: 'Ghi vào cache', en: 'Written to cache' }), short(use.cacheWrite, lang)]);
   parts.push([say({ vi: 'Ra', en: 'Output' }), short(use.output, lang)]);
   if (costUsd !== undefined) parts.push([say({ vi: 'Chi phí ước tính', en: 'Estimated cost' }), money(costUsd, lang)]);
   const total = (one: Spent) => (one.priced ? `${short(one.tokens, lang)} · ${money(one.costUsd, lang)}` : short(one.tokens, lang));
   const totals: [string, string][] = [];
   if (spent) totals.push([say({ vi: `Cả chat (${spent.turns} lượt)`, en: `This chat (turns: ${spent.turns})` }), total(spent)]);
   if (around && around.chats > 1) {
      totals.push([
         bot
            ? say({ vi: `Cả bot (${around.chats} chat)`, en: `This bot (chats: ${around.chats})` })
            : say({ vi: `Cả worktree (${around.chats} chat)`, en: `This worktree (chats: ${around.chats})` }),
         total(around),
      ]);
   }
   const wide = around ?? spent;
   const line = [
      say({ vi: `${short(read, lang)} vào`, en: `${short(read, lang)} in` }),
      use.cacheRead ? `${Math.floor((use.cacheRead / read) * 100)}% cache` : '',
      say({ vi: `${short(use.output, lang)} ra`, en: `${short(use.output, lang)} out` }),
      costUsd === undefined ? '' : `~${money(costUsd, lang)}`,
   ];
   const table = (rows: [string, string][]) => (
      <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-0.5">
         {rows.map(([name, value]) => (
            <div key={name} className="contents">
               <dt className="text-muted-foreground">{name}</dt>
               <dd className="text-right tabular-nums">{value}</dd>
            </div>
         ))}
      </dl>
   );
   return (
      <span className="relative" data-turn-use>
         <button
            type="button"
            aria-expanded={!!open}
            onClick={(event) => (open ? setOpen(undefined) : show(event.currentTarget.getBoundingClientRect().top))}
            className="rounded-md px-1.5 py-1 tabular-nums hover:bg-foreground/6 hover:text-foreground"
         >
            {line.filter(Boolean).join(' · ')}
         </button>
         <Popover open={!!open} onClose={() => setOpen(undefined)} className={cn('left-0 w-[300px] p-3', open === 'up' ? 'bottom-7' : 'top-7')}>
            <div className="flex flex-col gap-2 text-[12.5px] leading-normal text-foreground" data-turn-use-detail>
               <b className="text-xs font-semibold">{say({ vi: 'Lượt này', en: 'This turn' })}</b>
               {table(parts)}
               <div className="border-t border-border" />
               {table(totals)}
               <p className="text-2xs text-muted-foreground">
                  {costUsd !== undefined || wide?.priced
                     ? say({ vi: 'Ước tính theo giá API, không phải hóa đơn của gói.', en: 'Estimated at API prices, not what your plan bills.' })
                     : say({ vi: 'Agent này không báo chi phí.', en: 'This agent does not report a cost.' })}
                  {!!wide?.priced && wide.priced < wide.turns && (
                     <>
                        {' '}
                        {say({
                           vi: `Số tiền chỉ gồm ${wide.priced}/${wide.turns} lượt; các lượt còn lại không báo chi phí.`,
                           en: `The cost covers only ${wide.priced} of ${wide.turns} turns; the others report none.`,
                        })}
                     </>
                  )}
               </p>
            </div>
         </Popover>
      </span>
   );
}
