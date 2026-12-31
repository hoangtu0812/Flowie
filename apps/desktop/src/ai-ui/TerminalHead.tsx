// The bar of a terminal's tile (DTD-2151): what it runs and how that ended, where it stands, the branch there, what changed, and its size.
// VI: Thanh của ô terminal (DTD-2151): nó chạy gì và kết thúc ra sao, đang đứng ở đâu, nhánh ở đó, những gì đã đổi, và cỡ của nó.
import type { Terminal } from '@xterm/xterm';
import { Share2, SquareTerminal } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Tab } from '../ai/types';
import { openChange } from './Blocks';
import { BranchTag } from './ChatMove';
import { useShells } from './commands';
import { useStates } from './Desks';
import { useHead, worktreeOf } from './git-status';
import { deskOf, landing } from './desk-of';
import { openContentTab, placeOf, selectWorktree, showProblem, useApp, useSay } from './store';
import { shareOutput, useCanShare } from './share';
import { PaneBar, TabIcon, TileName, TypedMark, useTabName } from './Tile';
import { cn, IconButton, StatusGlyph } from './ui';

export function TerminalHead({ tab, visible, folder, screen }: { tab: Tab; visible: boolean; folder?: string; screen?: Terminal }) {
   const say = useSay();
   const name = useTabName(tab);
   const canShare = useCanShare();
   const state = useStates()(tab);
   const shell = useShells((shells) => shells[tab.id]);
   const turn = useApp((state) => state.agentStatus[`${tab.id}:main`]?.stateStartedAt);
   const together = useApp((state) => state.together?.place === deskOf(state, tab));
   const listings = useApp((state) => state.listings);
   // Where the shell stands; its desk's own folder until the shell has said it. VI: Nơi shell đang đứng; trước khi shell báo thì là thư mục của bàn.
   const worktree = folder ? worktreeOf(folder, listings) : listings.flatMap(({ worktrees }) => worktrees).find(({ id }) => id === tab.worktreeId);
   const path = folder ?? worktree?.path;
   const git = useHead(worktree?.id, visible, shell?.state === 'working' ? turn : (shell ?? turn));
   const branch = git ? git.branch : worktree?.branch;
   const label = branch || worktree?.head?.slice(0, 8);
   const changed = git?.changed ?? 0;
   const [size, setSize] = useState<{ cols: number; rows: number }>();
   useEffect(() => {
      if (!screen) return;
      const read = () => setSize({ cols: screen.cols, rows: screen.rows });
      read();
      const listening = screen.onResize(read);
      return () => listening.dispose();
   }, [screen]);
   // On the desk of the worktree it is about, which a `cd` can make another than this one. VI: Mở ở bàn của worktree mà nó nói tới; sau khi `cd` đó có thể là bàn khác.
   const there = (open: (id: string) => void) => () => {
      const desk = landing(useApp.getState(), worktree!.id);
      if (desk !== placeOf(useApp.getState())) selectWorktree(desk);
      open(worktree!.id);
   };
   const count = 'shrink-0 font-mono text-xs @max-[545px]/tile:hidden';
   return (
      <PaneBar named={false}>
         <span data-head-state={state ?? 'ready'} role="img" aria-label={state === 'working' ? say({ vi: 'Đang chạy', en: 'Running' }) : state === 'failed' ? say({ vi: 'Lỗi', en: 'Failed' }) : 'Terminal'} className="inline-flex shrink-0">
            {tab.launchAgent ? <TabIcon tab={tab} /> : state === 'working' || state === 'failed' ? <StatusGlyph state={state} /> : <SquareTerminal aria-hidden className="size-[15px] text-hot" strokeWidth={1.7} />}
         </span>
         {/* Short of room, the name gives way first, down to a few letters, and only then the folder and the branch. VI: Thiếu chỗ thì tên co lại trước, tới khi còn vài chữ, sau đó mới tới thư mục và nhánh. */}
         <div className="flex min-w-0 flex-1 items-center gap-2.5 overflow-clip text-[12.5px] whitespace-nowrap [overflow-clip-margin:4px]">
            <TileName tab={tab}>
               <strong title={name} className={cn('min-w-10 shrink-[1000000000] truncate text-[13px] font-medium text-foreground', !tab.launchAgent && 'font-mono')}>{name}</strong>
            </TileName>
            {path && (
               <span data-head-folder title={path} className="max-w-24 min-w-0 truncate @max-[350px]/tile:hidden">
                  <span className="sr-only">{say({ vi: 'Thư mục', en: 'Folder' })} </span>
                  {path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || path}
               </span>
            )}
            {label && worktree && <BranchTag tab={tab} worktreeId={worktree.id} branch={label} />}
            {!!changed && (
               <button type="button" data-head-changed aria-label={say({ vi: `${changed} file đã đổi. Mở Diff`, en: `${changed} changed ${changed === 1 ? 'file' : 'files'}. Open Diff` })} title={say({ vi: 'File đã đổi. Bấm để mở Diff', en: 'Changed files. Press to open Diff' })} onClick={there((id) => void openChange(id).catch(showProblem))} className={cn(count, 'rounded text-agent-working hover:underline focus-visible:outline-2 focus-visible:outline-ring')}>
                  ±{changed}
               </button>
            )}
            {!!git?.ahead && <span data-head-ahead role="img" aria-label={say({ vi: `${git.ahead} commit chưa đẩy`, en: `${git.ahead} to push` })} title={say({ vi: 'Commit chưa đẩy', en: 'Commits to push' })} className={cn(count, 'text-hot')}>↑{git.ahead}</span>}
            {!!git?.behind && <span data-head-behind role="img" aria-label={say({ vi: `${git.behind} commit chưa kéo`, en: `${git.behind} to pull` })} title={say({ vi: 'Commit chưa kéo', en: 'Commits to pull' })} className={cn(count, 'text-agent-question')}>↓{git.behind}</span>}
         </div>
         {together && <TypedMark id={tab.id} />}
         {canShare && !tab.launchAgent && (
            <span className="contents @max-[380px]/tile:hidden" onMouseDown={(event) => event.preventDefault()}>
               <IconButton label={say({ vi: 'Gửi kết quả cho đồng nghiệp…', en: 'Send this output to a colleague…' })} className="size-6" onClick={() => shareOutput(tab)}><Share2 /></IconButton>
            </span>
         )}
         {size && <span data-head-size role="img" aria-label={say({ vi: `${size.cols} cột, ${size.rows} dòng`, en: `${size.cols} columns, ${size.rows} rows` })} title={say({ vi: 'Cột × dòng', en: 'Columns × rows' })} className="shrink-0 font-mono text-xs @max-[640px]/tile:hidden">{size.cols}×{size.rows}</span>}
      </PaneBar>
   );
}
