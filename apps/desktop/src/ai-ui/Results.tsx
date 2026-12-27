// The results of commands that read as a list (ai/readable.ts), drawn over the rows of their own text (DTD-2112). The text itself is
// never changed: it is under the list, one press away, and is what gets copied and searched. The words come from programs, so they are
// only ever drawn as plain text: nothing here is a link or runs anything.
// VI: Kết quả của các lệnh đọc được thành danh sách (ai/readable.ts), vẽ đè lên đúng các hàng chữ của nó (DTD-2112). Chữ gốc không bao giờ bị
// VI: đổi: nó nằm dưới danh sách, bấm một lần là thấy, và là thứ được chép, được tìm. Lời ở đây do chương trình in ra, nên chỉ vẽ thành
// VI: chữ thường: không có gì là liên kết hay chạy lệnh.
import type { Terminal } from '@xterm/xterm';
import { Check, Copy } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Tab } from '../ai/types';
import { showRaw, useRaw, type Command, type Commands, type Result } from './commands';
import { MOST, type Kind, type Layout, type Row } from '../ai/readable';
import { showProblem, useApp, useSay } from './store';
import { cn, IconButton, shortTimeAgo } from './ui';

export function useReadable() {
   const off = useApp((state) => state.settings?.readable);
   return (kind: Kind) => off?.[kind] !== false;
}

const TONES = { good: 'text-agent-done', bad: 'text-destructive', warn: 'text-agent-question', dim: 'text-muted-foreground' };
type Seen = { y: number; cell: number; results: Result[] };
const NONE: Seen = { y: 0, cell: 0, results: [] };
const same = (one: Seen, other: Seen) =>
   one.results.length === other.results.length && (!one.results.length || (one.y === other.y && one.cell === other.cell)) &&
   one.results.every((result, index) => (['command', 'read', 'top', 'rows'] as const).every((key) => result[key] === other.results[index]![key]));

export function Results({ tab, screen, commands }: { tab: Tab; screen: Terminal; commands: Commands }) {
   const say = useSay();
   const readable = useReadable();
   const raw = useRaw();
   // A search marks the text itself. VI: Tìm chữ thì đánh dấu trên chính chữ gốc.
   const searching = useApp((state) => state.finding?.tabId === tab.id);
   const [seen, setSeen] = useState(NONE);
   const [copied, setCopied] = useState<Command>();
   // Inside xterm's own screen, where a turn of the wheel still scrolls it. VI: Nằm trong chính màn hình của xterm, nơi lăn chuột vẫn cuộn được nó.
   const host = useMemo(() => Object.assign(document.createElement('div'), { className: 'pointer-events-none absolute inset-0 z-[8] overflow-hidden' }), []);
   useEffect(() => {
      const area = screen.element!.querySelector<HTMLElement>('.xterm-screen')!;
      area.append(host);
      // xterm takes a press for the start of its own selection. VI: xterm coi cú bấm là bắt đầu bôi chọn của nó.
      const mine = (event: Event) => event.stopPropagation();
      host.addEventListener('mousedown', mine);
      const look = () => {
         const results = commands.results();
         const next = results.length ? { y: screen.buffer.active.viewportY, cell: area.clientHeight / screen.rows, results } : NONE;
         setSeen((before) => (same(before, next) ? before : next));
      };
      const drawn = screen.onRender(look);
      look();
      return () => {
         drawn.dispose();
         host.removeEventListener('mousedown', mine);
         host.remove();
      };
   }, [screen, commands, host]);
   const { y, cell } = seen;
   const shown = searching ? [] : seen.results.filter(({ command, read }) => readable(read.kind) && !raw[command.at.id]);
   // The tile is glass, so nothing can cover the text under a list: it is cut out there, and steps back where it stays in sight above.
   // VI: Ô là kính nên không gì che được phần chữ dưới danh sách: phần đó bị cắt bỏ, và phần còn thấy phía trên thì lùi về sau.
   const cuts = shown.toSorted((one, other) => one.top - other.top).map(({ top, rows, above }) => {
      const [from, at, to] = [top - above - y, top - y, top + rows - y].map((row) => `${row * cell}px`);
      return `#000 ${from}, rgb(0 0 0 / 0.45) ${from} ${at}, transparent ${at} ${to}, #000 ${to}`;
   });
   const mask = cuts.length ? `linear-gradient(${cuts.join(', ')})` : '';
   useLayoutEffect(() => {
      const text = screen.element!.querySelectorAll<HTMLElement>('.xterm-rows, .xterm-selection');
      for (const one of text) one.style.mask = mask;
      return () => {
         for (const one of text) one.style.mask = '';
      };
   }, [screen, mask]);
   if (searching) return null;
   return createPortal(
      shown.map(({ command, read, layout, top, rows }) => {
         const { height } = layout;
         // The rows breathe where the text had more room. VI: Các hàng giãn ra khi chữ gốc có nhiều chỗ hơn.
         const line = Math.max(cell, Math.min(23, Math.floor((rows * cell) / height)));
         return (
            <div key={command.at.id} data-result={read.kind} className="pointer-events-auto absolute inset-x-0 cursor-default font-sans text-[13px] select-text" onMouseUp={() => getSelection()?.isCollapsed && screen.focus()} style={{ top: (top - y) * cell, height: rows * cell }}>
               <div className="max-h-full overflow-hidden border-l-2 border-foreground/12 pl-3" style={{ lineHeight: `${line}px` }}>
                  <div className="flex items-center gap-2.5 whitespace-nowrap" style={{ height: line }}>
                     <span className="min-w-0 flex-1 truncate" title={read.sums.map(([words]) => say(words)).join(' · ')}>
                        {read.sums.map(([words, tone], index) => <span key={index} className={cn('mr-2.5', tone ? TONES[tone] : 'font-medium', index < 2 && 'font-medium')}>{say(words)}</span>)}
                     </span>
                     <IconButton label={say({ vi: 'Chép chữ gốc', en: 'Copy the raw text' })} className="size-[18px] shrink-0 [&_svg]:size-3.5" onClick={() => void navigator.clipboard.writeText(commands.output(command)).then(() => setCopied(command), showProblem)}>
                        {copied === command ? <Check /> : <Copy />}
                     </IconButton>
                     <button
                        type="button"
                        data-raw
                        onClick={() => {
                           showRaw(command, true);
                           screen.focus();
                        }}
                        className="shrink-0 rounded-[5px] border border-border px-1.5 text-xs leading-4 text-muted-foreground hover:bg-foreground/6 hover:text-foreground"
                     >
                        {say({ vi: 'Chữ gốc', en: 'Raw text' })}
                     </button>
                  </div>
                  {read.rows.slice(0, MOST).map((row, index) => <Line key={index} row={row} layout={layout} height={line} />)}
                  {read.rows.length > MOST && <div className="text-muted-foreground">{say({ vi: `Còn ${read.rows.length - MOST} dòng nữa trong chữ gốc`, en: `${read.rows.length - MOST} more in the raw text` })}</div>}
               </div>
            </div>
         );
      }),
      host
   );
}

function Line({ row: { mark, tone, text, side, under, at, details = [] }, layout: { two, details: most }, height }: { row: Row; layout: Layout; height: number }) {
   const say = useSay();
   const more = [side && say(side), under, at && shortTimeAgo(at)].filter(Boolean).join(' · ');
   const below = two && (!!under || most > 0);
   return (
      <div className={cn('flex gap-2 whitespace-nowrap', below && 'flex-wrap gap-y-0')}>
         {mark && <span className={cn('w-3.5 shrink-0 text-center font-medium', tone && TONES[tone])} style={{ height }}>{mark}</span>}
         <span className={cn('truncate', below ? 'min-w-0 flex-1' : 'min-w-0 shrink')} title={text}>{text}</span>
         {more && <span className={cn('truncate text-xs text-muted-foreground', below ? cn('basis-full', mark && 'pl-[22px]') : 'min-w-0 shrink-[3]')} style={{ lineHeight: `${height}px` }} title={more}>{more}</span>}
         {details.slice(0, most).map((line, index) => <span key={index} className={cn('basis-full truncate font-mono text-xs whitespace-pre text-muted-foreground', mark && 'pl-[22px]')} style={{ lineHeight: `${height}px` }}>{line}</span>)}
      </div>
   );
}
