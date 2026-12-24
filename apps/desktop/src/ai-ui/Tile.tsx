// What a tab looks like as a tile of Developer mode (DTD-2021): its icon and title, and the bar at its top, which in
// Workspace is only the pane's own toolbar.
// VI: Một tab trông thế nào khi là ô của Developer mode (DTD-2021): icon và tiêu đề, và thanh trên cùng, thứ mà ở Workspace chỉ
// VI: là thanh công cụ của chính pane.
import { Activity, FileCode2, FileDiff, GitBranch, Globe, Kanban, ListChecks, Maximize2, Minimize2, SquareTerminal, X } from 'lucide-react';
import { createContext, useContext, type ReactNode } from 'react';
import { agentsOf } from '../ai/agent-settings';
import type { Tab, TabContent } from '../ai/types';
import { closeTile, focusTile, zoomTile } from './developer';
import { useApp, useSay } from './store';
import { cleanTitle } from './TerminalPane';
import { AgentLogo, cn, IconButton } from './ui';

const ICONS: Record<Exclude<TabContent, 'agent-session'>, typeof X> = {
   terminal: SquareTerminal, diff: FileDiff, file: FileCode2, git: GitBranch, checks: ListChecks, processes: Activity, board: Kanban, browser: Globe,
};
export function TabIcon({ tab, className = 'size-[15px]' }: { tab: Tab; className?: string }) {
   const Icon = tab.contentType === 'agent-session' ? undefined : ICONS[tab.contentType];
   return !Icon || tab.launchAgent ? <AgentLogo agent={tab.launchAgent} className={className} /> : <Icon className={cn(className, 'shrink-0')} />;
}

export function useTabTitle(tab: Tab) {
   const status = useApp((state) => state.agentStatus[`${tab.id}:main`]);
   const named = useApp((state) => agentsOf(state.settings).nameTabs);
   return tab.customLabel || (named && status && cleanTitle(status.title)) || tab.label;
}

// The tab whose tile a pane is drawn in; none in Workspace. VI: Tab có ô mà pane đang được vẽ trong đó; ở Workspace thì không có.
export const InTile = createContext<Tab | undefined>(undefined);

export function TileButtons({ worktreeId, id }: { worktreeId: string; id: string }) {
   const say = useSay();
   const zoomed = useApp((state) => state.tiles[worktreeId]?.zoom);
   return (
      <span data-tile-buttons className="flex shrink-0 items-center">
         <IconButton
            label={zoomed ? say({ vi: 'Thu lại', en: 'Leave zoom' }) : say({ vi: 'Phóng to ô', en: 'Zoom tile' })}
            className="size-6"
            onClick={() => {
               focusTile(worktreeId, id);
               zoomTile();
            }}
         >
            {zoomed ? <Minimize2 /> : <Maximize2 />}
         </IconButton>
         <IconButton label={say({ vi: 'Đóng ô', en: 'Close tile' })} className="size-6" onClick={() => closeTile(worktreeId, id)}>
            <X />
         </IconButton>
      </span>
   );
}

// `named` is false for a pane whose own bar already names it. VI: `named` là false cho pane mà thanh của nó đã có tên.
export function PaneBar({ children, className, named = true }: { children?: ReactNode; className?: string; named?: boolean }) {
   const tab = useContext(InTile);
   return tab ? (
      <div data-tile-bar className="@container flex min-h-[46px] shrink-0 flex-wrap items-center gap-2 border-b border-border py-1 pr-2 pl-3.5 text-xs text-muted-foreground">
         {named && <TileTitle tab={tab} />}
         {children}
         <TileButtons worktreeId={tab.worktreeId} id={tab.id} />
      </div>
   ) : (
      <div className={cn('flex min-h-8 shrink-0 flex-wrap items-center gap-2 border-b border-border px-3 py-0.5 text-xs text-muted-foreground', className)}>{children}</div>
   );
}

function TileTitle({ tab }: { tab: Tab }) {
   return (
      <>
         <TabIcon tab={tab} className="size-[17px] text-hot" />
         <strong className="max-w-[60%] min-w-0 truncate text-[14.5px] font-medium text-foreground">{useTabTitle(tab)}</strong>
      </>
   );
}
