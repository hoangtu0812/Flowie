// The results of commands that read as a table (ai/readable.ts), each drawn on the rows it has been given in place of its text (DTD-2153,
// folds.ts). The text is kept whole: one press shows it, and it is what gets copied and searched. The words come from programs, so they are
// only ever drawn as plain text; the one thing that can be pressed besides is the place of an error, and only a file of a project opens.
// VI: Kết quả của các lệnh đọc được thành bảng (ai/readable.ts), mỗi bảng vẽ trên các hàng đã nhận thay cho chữ của nó (DTD-2153, folds.ts).
// VI: Chữ gốc được giữ nguyên: bấm một lần là hiện, và là thứ được chép, được tìm. Lời ở đây do chương trình in ra nên chỉ vẽ thành chữ
// VI: thường; ngoài ra chỉ bấm được vị trí của lỗi, và chỉ mở được file của một dự án.
import type { Terminal } from '@xterm/xterm';
import { File, Folder } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { Tab } from '../ai/types';
import { HEAD, LEFT, MOST, ROW, type Kind, type Place, type Row, type Tone, type Words } from '../ai/readable';
import { completed } from '../ai/readable-more';
import { showRaw, type Command, type Commands, type Result } from './commands';
import { faceOf, initials } from './GitView';
import { come } from './motion';
import { inWorktree } from './result-extras';
import { openContentTab, useApp, useSay } from './store';
import { cn } from './ui';

export function useReadable() {
   const off = useApp((state) => state.settings?.readable);
   return (kind: Kind) => off?.[kind] !== false;
}

const TONES: Record<Tone, string> = { good: 'text-added', bad: 'text-removed', warn: 'text-agent-working', dim: 'text-muted-foreground', info: 'text-hot' };
const BARS: Record<Tone, string> = { good: '--added', bad: '--removed', warn: '--agent-working', dim: '--muted-foreground', info: '--hot' };
type Seen = { y: number; cell: number; busy?: number; results: Result[] };
const NONE: Seen = { y: 0, cell: 0, results: [] };
const same = (one: Seen, other: Seen) =>
   one.results.length === other.results.length && one.busy === other.busy && ((!one.results.length && one.busy === undefined) || (one.y === other.y && one.cell === other.cell)) &&
   one.results.every((result, index) => (['command', 'read', 'as', 'top', 'rows', 'extras'] as const).every((key) => result[key] === other.results[index]![key]));

export function Results({ tab, screen, commands }: { tab: Tab; screen: Terminal; commands: Commands }) {
   const say = useSay();
   const [seen, setSeen] = useState(NONE);
   // Inside xterm's own screen, where a turn of the wheel still scrolls it. VI: Nằm trong chính màn hình của xterm, nơi lăn chuột vẫn cuộn được nó.
   const host = useMemo(() => Object.assign(document.createElement('div'), { className: 'pointer-events-none absolute inset-0 z-[8] overflow-hidden' }), []);
   useEffect(() => {
      const area = screen.element!.querySelector<HTMLElement>('.xterm-screen')!;
      area.append(host);
      // xterm takes a press for the start of its own selection. VI: xterm coi cú bấm là bắt đầu bôi chọn của nó.
      const mine = (event: Event) => event.stopPropagation();
      host.addEventListener('mousedown', mine);
      // A selection that runs over a table copies its text. VI: Vùng bôi chọn đi qua một bảng thì chép chữ gốc của nó.
      const copy = (event: ClipboardEvent) => {
         const text = screen.hasSelection() ? commands.selected() : undefined;
         if (text === undefined) return;
         event.clipboardData?.setData('text/plain', text);
         event.preventDefault();
         event.stopPropagation();
      };
      screen.element!.addEventListener('copy', copy, true);
      const look = () => {
         const results = commands.results();
         const busy = commands.busy();
         const next = results.length || busy !== undefined ? { y: screen.buffer.active.viewportY, cell: area.clientHeight / screen.rows, busy, results } : NONE;
         setSeen((before) => (same(before, next) ? before : next));
      };
      const drawn = screen.onRender(look);
      look();
      return () => {
         drawn.dispose();
         host.removeEventListener('mousedown', mine);
         screen.element?.removeEventListener('copy', copy, true);
         host.remove();
      };
   }, [screen, commands, host]);
   const { y, cell, busy, results } = seen;
   // The tile is glass, so nothing can cover the text while it is back for a new size: it is cut out there.
   // VI: Ô là kính nên không gì che được chữ gốc trong lúc nó quay lại vì đổi cỡ: chỗ đó bị cắt bỏ.
   const cuts = results.filter(({ as }) => as === 'over').toSorted((one, other) => one.top - other.top).map(({ top, rows }) => {
      const [from, to] = [top - y, top + rows - y].map((row) => `${row * cell}px`);
      return `#000 ${from}, transparent ${from} ${to}, #000 ${to}`;
   });
   const mask = cuts.length ? `linear-gradient(${cuts.join(', ')})` : '';
   useLayoutEffect(() => {
      const text = screen.element!.querySelectorAll<HTMLElement>('.xterm-rows, .xterm-selection');
      for (const one of text) one.style.mask = mask;
      return () => {
         for (const one of text) one.style.mask = '';
      };
   }, [screen, mask]);
   const change = (command: Command, raw: boolean) => {
      showRaw(command, raw);
      screen.focus();
   };
   return createPortal(
      <>
         {results.map((result) => {
            const { command, read, as, top, rows } = result;
            const place = { top: (top - y) * cell, height: rows * cell };
            if (as === 'raw') {
               return (
                  <button key={`${command.at.id} raw`} type="button" data-table onClick={() => change(command, false)} className="pointer-events-auto absolute left-0 cursor-pointer font-mono text-[12.5px] text-muted-foreground underline underline-offset-[3px] hover:text-foreground" style={{ top: place.top + (rows - 1) * cell, lineHeight: `${cell}px` }}>
                     {say({ vi: 'Hiện dạng bảng', en: 'Show as a table' })}
                  </button>
               );
            }
            return (
               <Table key={command.at.id} result={result} style={place} onMouseUp={() => getSelection()?.isCollapsed && screen.focus()}>
                  <button type="button" data-raw onClick={() => change(command, true)} className="ml-auto h-[22px] shrink-0 cursor-pointer rounded-md px-2 text-xs opacity-80 hover:bg-foreground/8 hover:text-foreground hover:opacity-100">
                     {say({ vi: 'Chữ gốc', en: 'Raw text' })}
                  </button>
               </Table>
            );
         })}
         {busy !== undefined && (
            <span data-result-busy role="status" aria-label={say({ vi: 'đang chạy', en: 'running' })} className="absolute left-2.5 flex items-center" style={{ top: (busy - y) * cell, height: cell }}>
               <span className="chat-beat"><i /><i /><i /></span>
            </span>
         )}
      </>,
      host
   );
}

// The parts are as high as heightOf (ai/readable.ts) says: the rows of the screen were counted from it. VI: Các phần cao đúng như heightOf (ai/readable.ts) nói: số hàng trên màn hình được tính từ đó.
function Table({ result: { command, read: printed, extras }, style, onMouseUp, children }: { result: Result; style: { top: number; height: number }; onMouseUp: () => void; children: ReactNode }) {
   const say = useSay();
   const box = useRef<HTMLDivElement>(null);
   // Only as the command ends, not each time it scrolls into sight. VI: Chỉ lúc lệnh vừa xong, không phải mỗi lần cuộn tới.
   useLayoutEffect(() => void (command.over && performance.now() - command.over < 1000 && come(box.current, 6)), [command]);
   const read = completed(printed, extras);
   const lines = read.rows.slice(0, MOST).map((row, index) => <Line key={index} row={row} folder={command.folder} dim={read.kind === 'files' && row.icon === 'file'} />);
   return (
      <div data-result={read.kind} className="pointer-events-auto absolute inset-x-0 cursor-default overflow-hidden font-sans text-[13px] select-text" style={style} onMouseUp={onMouseUp}>
         <div ref={box} className="ml-2.5 border-l-2 border-[color-mix(in_srgb,var(--c)_70%,transparent)] pl-[11px]" style={{ '--c': `var(${BARS[read.tone]})`, marginTop: 2 } as object}>
            <header className="flex items-center gap-2.5 whitespace-nowrap text-muted-foreground" style={{ height: HEAD }}>
               {read.sums.map(([words, tone], index) =>
                  index ? <span key={index} className={cn('min-w-0 shrink truncate @max-[450px]/tile:hidden', tone && TONES[tone])}>{say(words)}</span> : <b key={index} className="truncate font-medium text-foreground" title={say(words)}>{say(words)}</b>
               )}
               {children}
            </header>
            {read.meter && (
               <div aria-hidden data-meter className="mt-[5px] mb-[7px] flex h-[5px] gap-0.5 overflow-hidden rounded-[5px] [&_i]:rounded-[5px]">
                  {!!read.meter[0] && <i className="bg-added" style={{ flex: read.meter[0] }} />}
                  {!!read.meter[1] && <i className="min-w-[9px] bg-removed" style={{ flex: read.meter[1] }} />}
               </div>
            )}
            {read.grid ? <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-x-3.5">{lines}</div> : lines}
            {read.rows.length > MOST && <div className="flex items-center text-muted-foreground" style={{ height: ROW }}>{say({ vi: `Còn ${read.rows.length - MOST} dòng nữa trong chữ gốc`, en: `${read.rows.length - MOST} more in the raw text` })}</div>}
         </div>
      </div>
   );
}

const MONO = 'shrink-0 font-mono text-xs';
function Line({ row: { mark, tone, icon, hash, who, dir, text, side, plus, minus, end, endTone, place, at, box }, folder, dim }: { row: Row; folder?: string; dim: boolean }) {
   const say = useSay();
   const right = (mono: ReactNode, className = 'text-muted-foreground') => <span className={cn(MONO, className)}>{mono}</span>;
   const all = (plus ?? 0) + (minus ?? 0);
   // Five squares by the share of each; one that is there at all gets a square. VI: Năm ô chia theo tỉ lệ; bên nào có thì được ít nhất một ô.
   const green = plus && minus ? Math.min(4, Math.max(1, Math.round((5 * plus) / all))) : plus ? 5 : 0;
   return (
      <>
         <div data-row className={cn('-mx-2 flex items-center gap-2.5 rounded-md px-2 whitespace-nowrap hover:bg-foreground/5', dim && 'text-muted-foreground')} style={{ height: ROW }}>
            {mark && <span className={cn('w-[15px] shrink-0 text-center font-mono text-xs font-medium', tone && TONES[tone])}>{mark}</span>}
            {icon && (icon === 'folder' ? <Folder aria-hidden className="size-[15px] shrink-0 text-hot" strokeWidth={1.7} /> : <File aria-hidden className="size-[15px] shrink-0" strokeWidth={1.7} />)}
            {hash && <span className={cn(MONO, 'text-(--terminal-yellow)')}>{hash}</span>}
            {who && <span title={who} className="grid size-[19px] shrink-0 place-items-center rounded-full text-[8.5px] font-semibold text-white" style={{ background: faceOf(who) }}>{initials(who)}</span>}
            <span className="min-w-0 truncate" title={`${dir ?? ''}${text}${side ? ` ${say(side)}` : ''}`}>
               {dir && <span className="text-muted-foreground">{dir}</span>}
               {text}
               {side && <span className="text-muted-foreground"> {say(side)}</span>}
            </span>
            <span className="ml-auto flex shrink-0 items-center gap-2.5">
               {all > 0 && (
                  <>
                     <span aria-hidden data-share={green} className="inline-flex gap-0.5">
                        {[0, 1, 2, 3, 4].map((index) => <i key={index} className={cn('size-[7px] rounded-[2px]', index < green ? 'bg-added' : 'bg-removed')} />)}
                     </span>
                     {right([plus && `+${plus}`, minus && `−${minus}`].filter(Boolean).join(' '), 'min-w-[58px] text-right text-muted-foreground')}
                  </>
               )}
               {end && right(say(end), TONES[endTone ?? 'dim'])}
               {place && <At place={place} folder={folder} />}
               {!!at && right(say(ago(at)))}
            </span>
         </div>
         {box && (
            <div data-failure className="mt-0.5 mb-[7px] ml-[25px] rounded-[7px] bg-[color-mix(in_srgb,var(--removed)_9%,transparent)] px-[11px] py-[7px] font-mono text-xs leading-[19px] [&>div]:h-[19px] [&>div]:overflow-hidden [&>div]:text-ellipsis [&>div]:whitespace-pre">
               {box.expected !== undefined && (
                  <div title={`${box.expected} / ${box.received}`}>
                     <span className="text-muted-foreground">{say({ vi: 'chờ', en: 'expected' })} </span>
                     <span className="text-(--terminal-green)">{box.expected}</span>
                     <span className="text-muted-foreground">{'  '}{say({ vi: 'nhận', en: 'received' })} </span>
                     <span className="text-(--terminal-red)">{box.received}</span>
                  </div>
               )}
               {box.lines.map((line, index) => <div key={index} title={line}>{line}</div>)}
               {box.place && <div><At place={box.place} folder={folder} /></div>}
            </div>
         )}
      </>
   );
}

// Where an error is. A file of a project here opens at that line; any other is only said. VI: Vị trí của lỗi. File thuộc một dự án ở đây thì mở ra đúng dòng đó; file khác thì chỉ ghi lại.
function At({ place: { file, line, column }, folder }: { place: Place; folder?: string }) {
   const say = useSay();
   const known = folder ? inWorktree(folder, file) : undefined;
   const words = (
      <>
         <span className="text-muted-foreground">{file.replace(/^.*[\\/]/, '')}:</span>
         <span className="text-(--terminal-blue)">{[line, column].filter(Boolean).join(':')}</span>
      </>
   );
   if (!known) return <span className={MONO} title={file}>{words}</span>;
   return (
      <button type="button" data-place title={say({ vi: `Mở ${known.path} ở dòng ${line}`, en: `Open ${known.path} at line ${line}` })} className={cn(MONO, 'cursor-pointer hover:underline')} onClick={() => openContentTab(known.worktree.id, { contentType: 'file', path: known.path, line, column })}>
         {words}
      </button>
   );
}

const DAY = 86_400_000;
export function ago(at: number): Words {
   const minutes = Math.floor((Date.now() - at) / 60_000);
   if (minutes < 1) return { vi: 'vừa xong', en: 'now' };
   if (minutes < 60) return { vi: `${minutes} phút`, en: `${minutes} min` };
   if (minutes < 24 * 60) return { vi: `${Math.floor(minutes / 60)} giờ`, en: `${Math.floor(minutes / 60)} h` };
   const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / DAY);
   return days < 2 ? { vi: 'hôm qua', en: 'yesterday' } : { vi: `${days} ngày`, en: `${days} days` };
}
