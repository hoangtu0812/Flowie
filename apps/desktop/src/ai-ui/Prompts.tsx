// The prompt as Flowie draws it (DTD-2152). The shell prints an empty row, the last folder and `❯` (ai/shell-marks.ts), and the bar lies over
// the first two. The bar finds its rows by the colour of the folder's name, whose low bits hold the number of the prompt: Windows prints
// the screen again on other rows after a change of size, and what is in the cells goes with them. The text stays below, so it is what is
// copied, searched and seen on the phone.
// VI: Dấu nhắc do Flowie vẽ (DTD-2152). Shell in một hàng trống, tên thư mục cuối và `❯` (ai/shell-marks.ts), còn thanh nằm đè lên hai hàng đầu.
// VI: Thanh tìm hàng của mình qua màu chữ của tên thư mục, với các bit thấp giữ số thứ tự của dấu nhắc: Windows in lại màn hình ở hàng khác
// VI: sau khi đổi cỡ, và những gì nằm trong ô chữ thì đi theo. Chữ gốc vẫn ở dưới, nên đó là thứ được chép, được tìm và điện thoại nhìn thấy.
import type { IBufferLine, Terminal } from '@xterm/xterm';
import { Folder, GitBranch } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import type { PromptStyle, Tab } from '../ai/types';
import { took } from './chat/activity';
import { useShells, type Commands, type Prompt } from './commands';
import { useHead, worktreeOf } from './git-status';
import { useApp, useSay } from './store';
import { cn, useSteady } from './ui';

const HEIGHTS = { flowie: 24, plain: 20 };
// The colour that ai/shell-marks.ts gives the folder: 0x2090a0 and, in its low bits, the number. VI: Màu mà ai/shell-marks.ts đặt cho thư mục: 0x2090a0 cùng số thứ tự ở các bit thấp.
function numberIn(line?: IBufferLine) {
   const cell = line?.getCell(0);
   if (!cell?.isFgRGB()) return undefined;
   const colour = cell.getFgColor();
   return (colour & 0xf0f8f0) === 0x2090a0 ? ((colour >> 16) & 15) | (((colour >> 8) & 7) << 4) | ((colour & 15) << 7) : undefined;
}

type Seen = { cell: number; rows: { id: number; y: number }[] };
const same = (one: Seen, other: Seen) => JSON.stringify(one) === JSON.stringify(other);
export function Prompts({ tab, screen, commands }: { tab: Tab; screen: Terminal; commands: Commands }) {
   const shell = useShells((shells) => shells[tab.id]);
   // A shell that draws its own prompt has no rows of these. VI: Shell tự vẽ dấu nhắc của nó thì không có hàng nào như thế này.
   const style = useApp((state) => state.settings?.prompt) ?? 'flowie';
   const [seen, setSeen] = useSteady<Seen>({ cell: 0, rows: [] }, same);
   // Inside xterm's own screen, where a turn of the wheel still scrolls it. VI: Nằm trong chính màn hình của xterm, nơi lăn chuột vẫn cuộn được nó.
   const host = useMemo(() => Object.assign(document.createElement('div'), { className: 'pointer-events-none absolute inset-0 z-[7] overflow-hidden' }), []);
   useEffect(() => {
      if (style === 'mine') return;
      const area = screen.element!.querySelector<HTMLElement>('.xterm-screen')!;
      const lines = area.querySelector('.xterm-rows')!.children;
      area.append(host);
      const look = () => {
         const { viewportY } = screen.buffer.active;
         const rows: Seen['rows'] = [];
         for (let y = 0; y < screen.rows; y++) {
            const line = screen.buffer.active.getLine(viewportY + y);
            const id = numberIn(line);
            const mine = id !== undefined && commands.prompts.has(id);
            lines[y]?.classList.toggle('invisible', mine);
            if (mine && !line!.isWrapped) rows.push({ id, y });
         }
         const next = { cell: area.clientHeight / screen.rows, rows };
         setSeen(next);
      };
      const drawn = screen.onRender(look);
      look();
      return () => {
         drawn.dispose();
         host.remove();
         for (const line of lines) line.classList.remove('invisible');
         setSeen({ cell: 0, rows: [] });
      };
   }, [screen, commands, host, style]);
   if (style === 'mine') return null;
   return createPortal(
      seen.rows.map(({ id, y }) => {
         const prompt = commands.prompts.get(id);
         return prompt && <Bar key={`${id}:${y}`} prompt={prompt} state={prompt.state} style={style} news={shell} top={(y + 1) * seen.cell - HEIGHTS[style]} height={HEIGHTS[style]} />;
      }),
      host
   );
}

function Bar({ prompt: { folder, ran }, state, style, news, top, height }: { prompt: Prompt; state: Prompt['state']; style: PromptStyle; news: unknown; top: number; height: number }) {
   const listings = useApp((app) => app.listings);
   const waits = state === 'waits';
   const worktree = worktreeOf(folder, listings);
   const head = useHead(worktree?.id, waits, news);
   const parts = folder.split(/[\\/]/).filter(Boolean);
   // From the project's own folder on; elsewhere the last three. VI: Tính từ thư mục của dự án; ở nơi khác thì ba thư mục cuối.
   const from = worktree ? worktree.path.split(/[\\/]/).filter(Boolean).length - 1 : Math.max(0, parts.length - 3);
   const [clock, setClock] = useState(Date.now);
   useEffect(() => {
      if (!waits) return;
      const timer = setInterval(() => setClock(Date.now()), 5000);
      return () => clearInterval(timer);
   }, [waits]);
   const git = waits ? { branch: head?.branch ?? worktree?.branch, changed: head?.changed } : { branch: ran?.branch, changed: ran?.changed };
   return (
      <div className="absolute inset-x-0" style={{ top, height }}>
         <PromptLine style={style} state={state} folder={folder} parts={parts.length ? parts.slice(from) : [folder]} {...git} took={state === 'over' ? ran?.took : undefined} at={waits ? clock : ran?.since} />
      </div>
   );
}

type Line = { style: PromptStyle; state: Prompt['state']; folder?: string; parts: string[]; branch?: string; changed?: number; took?: number; at?: number };
// One prompt as it looks, also in Settings. VI: Hình dáng của một dấu nhắc, dùng cả trong Settings.
export function PromptLine({ style, state, folder, parts, branch, changed, took: ms, at }: Line) {
   const say = useSay();
   const lang = useApp((app) => app.lang);
   const count = !!changed && <span className="text-(--terminal-yellow)">±{changed}</span>;
   const line = cn('flex h-full items-center gap-[7px] font-mono text-xs whitespace-nowrap', state !== 'waits' && 'opacity-72');
   if (style === 'plain') {
      return (
         <div data-prompt={state} className={line}>
            <span data-prompt-folder title={folder} className="pointer-events-auto min-w-0 truncate text-(--terminal-cyan)">{parts.at(-1)}</span>
            {branch && <span data-prompt-branch title={branch} className="pointer-events-auto min-w-6 shrink-[1000000000] truncate text-(--terminal-green)">{branch}</span>}
            {count}
         </div>
      );
   }
   const tag = 'inline-flex h-[22px] items-center gap-1.5 rounded-[5px] px-2';
   const strong = 'bg-[color-mix(in_srgb,var(--c)_13%,transparent)] text-(--c)';
   const quiet = 'shrink-0 bg-[color-mix(in_srgb,var(--c)_7%,transparent)] text-muted-foreground [--c:var(--foreground)]';
   const rule = 'border-[color-mix(in_srgb,var(--foreground)_24%,transparent)]';
   const corner = 'mb-[-1px] h-[13px] w-[9px] shrink-0 self-end border-t';
   return (
      <div data-prompt={state} className={line}>
         <span className={cn(corner, 'mr-[-7px] rounded-tl-[4px] border-l', rule)} />
         <span data-prompt-folder title={folder} className={cn(tag, strong, 'pointer-events-auto min-w-0 [--c:var(--terminal-cyan)]')}>
            <Folder aria-hidden className="size-[13px] shrink-0" />
            <span className="truncate @max-[545px]/tile:hidden">{parts.join(' › ')}</span>
            <span className="hidden truncate @max-[545px]/tile:inline">{parts.at(-1)}</span>
         </span>
         {branch && (
            <span data-prompt-branch title={branch} className={cn(tag, strong, 'pointer-events-auto min-w-[72px] @max-[250px]/tile:min-w-10 shrink-[1000000000] overflow-hidden [--c:var(--terminal-green)]')}>
               <span className="text-muted-foreground">on</span>
               <GitBranch aria-hidden className="size-[13px] shrink-0" />
               <span className="truncate">{branch}</span>
               {count}
            </span>
         )}
         <span className={cn('min-w-2.5 flex-1 border-t', rule)} />
         {/* One too short to measure is a tenth of a second. VI: Lệnh quá ngắn để đo thì ghi một phần mười giây. */}
         {ms !== undefined && <span data-prompt-took className={cn(tag, quiet, '@max-[350px]/tile:hidden')}>{ms < 59_950 ? `${Math.max(0.1, ms / 1000).toLocaleString(lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s` : took(ms)}</span>}
         {state === 'runs' && (
            <span data-prompt-runs className={cn(tag, strong, 'shrink-0 [--c:var(--terminal-yellow)]')}>
               <span className="size-[9px] rounded-full border-2 border-current border-r-transparent motion-safe:animate-[spin_1s_linear_infinite]" />
               <span className="@max-[350px]/tile:sr-only">{say({ vi: 'đang chạy', en: 'running' })}</span>
            </span>
         )}
         {at !== undefined && <span data-prompt-time className={cn(tag, quiet, '@max-[450px]/tile:hidden')}>{new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</span>}
         <span className={cn(corner, 'ml-[-7px] rounded-tr-[4px] border-r', rule)} />
      </div>
   );
}
