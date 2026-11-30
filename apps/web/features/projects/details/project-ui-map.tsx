'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
   LayoutGrid,
   Maximize2,
   MessageSquare,
   Minus,
   Play,
   Plus,
   RefreshCw,
   Route,
} from 'lucide-react';
import { useParams, useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { MarkdownPreview } from '@/components/common/markdown/markdown-preview';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
   DropdownMenu,
   DropdownMenuContent,
   DropdownMenuItem,
   DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { refreshUiMapInSandbox, sandboxEnabled, type SandboxAgent } from '@/lib/sandbox';
import { responseData } from '@/lib/http';
import { areas, connections, groups, tidy } from '@/lib/ui-map-layout';
import { cn } from '@/lib/utils';
import { authenticatedFetch, loadCurrentWorkspace } from '@/lib/workspaces';

const api = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1';

type Repository = { id: string; name: string; repositoryUrl: string };
type Proposal = {
   revisionId: string;
   links: string[];
   baseVersion: number;
   issueId: string | null;
   identifier: string | null;
   title: string | null;
};
type Screen = {
   id: string;
   key: string;
   name: string;
   links: string[];
   x: number;
   y: number;
   version: number;
   proposals: Proposal[];
   openComments?: number;
};
type Revision = {
   id: string;
   status: 'APPLIED' | 'PROPOSED';
   version: number | null;
   baseVersion: number;
   changeSummary: string;
   actorName: string | null;
   createdAt: string;
   issueIdentifier: string | null;
   issueTitle: string | null;
};
type ScreenComment = {
   id: string;
   parentId: string | null;
   revisionId: string | null;
   x: number | null;
   y: number | null;
   body: string;
   authorName: string | null;
   createdAt: string;
};

type FlowStep = {
   screen: string;
   action: string;
   role?: string;
   condition?: string;
   outcome?: string;
};
type Flow = {
   id: string;
   key: string;
   name: string;
   description: string;
   fdsRef: string;
   steps: FlowStep[];
   version: number;
   issueIdentifier: string | null;
};
/** A flow being played: which flow and which step is on show. VI: Luồng đang chạy và bước đang xem. */
type Playing = { flow: Flow; step: number };

type Spec = {
   purpose?: string;
   roles?: string[];
   data?: string[];
   states?: string[];
   rules?: { rule: string; where?: string; criterion?: string; fdsRef?: string }[];
};

export type Selection = { screenId: string; version?: number; revisionId?: string; kit?: number };

// Screens render at a device size and are scaled down into cards of a fixed width.
// VI: Màn hình được render theo kích thước thiết bị rồi thu nhỏ vào thẻ có chiều rộng cố định.
const DEVICES = {
   desktop: { label: 'Desktop', width: 1280, height: 800, card: 320 },
   mobile: { label: 'Mobile', width: 390, height: 844, card: 280 },
} as const;
type Device = keyof typeof DEVICES;
const HEADER = 40;
const cardHeight = (device: Device) =>
   Math.round((DEVICES[device].height * DEVICES[device].card) / DEVICES[device].width) + HEADER;

async function call<T>(path: string, init?: RequestInit): Promise<T> {
   const workspace = await loadCurrentWorkspace();
   const join = path.includes('?') ? '&' : '?';
   return responseData<T>(
      await authenticatedFetch(`${api}${path}${join}workspaceId=${workspace.id}`, {
         ...init,
         headers: init?.body ? { 'content-type': 'application/json' } : undefined,
      })
   );
}

export function previewUrl(workspaceId: string, selection: Selection) {
   const query = new URLSearchParams({ workspaceId });
   if (selection.revisionId) query.set('revisionId', selection.revisionId);
   else if (selection.version) query.set('version', String(selection.version));
   // Changes with the design kit, so frames reload when the kit's styles change.
   // VI: Đổi theo design kit, để khung tải lại khi style của kit đổi.
   if (selection.kit) query.set('kit', String(selection.kit));
   return `${api}/ui-map/screens/${selection.screenId}/preview?${query}`;
}

/**
 * The UI Map tab (DTD-1107): one canvas of HTML screens per project repository. Screens are
 * sandboxed iframes from the API preview route (same flags as HTML attachments, DTD-547); arrows
 * come from each screen's `data-goto` links. Drag the background to pan, the wheel to zoom, a card
 * header to move it; click a card to play the prototype and see its versions and task proposals.
 * VI: Tab UI Map (DTD-1107): mỗi repository của dự án một canvas màn hình HTML. Màn hình là iframe
 * VI: sandbox từ route preview của API (cùng cờ với tệp HTML đính kèm, DTD-547); mũi tên lấy từ
 * VI: liên kết `data-goto` của từng màn hình. Kéo nền để di chuyển, cuộn để phóng to, kéo tiêu đề
 * VI: thẻ để đổi vị trí; bấm vào thẻ để chạy thử prototype, xem version và đề xuất của task.
 */
export default function ProjectUiMap({ projectId }: { projectId: string }) {
   const [workspaceId, setWorkspaceId] = useState<string>();
   const [repositories, setRepositories] = useState<Repository[]>();
   const [repositoryId, setRepositoryId] = useState<string>();
   const [screens, setScreens] = useState<Screen[]>();
   const [device, setDevice] = useState<Device>('desktop');
   const [selection, setSelection] = useState<Selection | null>(null);
   const [kitVersion, setKitVersion] = useState(0);
   const [kitOpen, setKitOpen] = useState(false);
   const [flows, setFlows] = useState<Flow[]>([]);
   const [flowKey, setFlowKey] = useState<string | null>(null);
   const [playing, setPlaying] = useState<Playing | null>(null);
   const flow = flows.find((f) => f.key === flowKey);
   const [sandbox, setSandbox] = useState(false);
   const { orgId } = useParams<{ orgId: string }>();
   const router = useRouter();

   useEffect(() => {
      void sandboxEnabled().then(setSandbox);
   }, []);

   // Lays the cards out on a compact grid, one row per page group, and saves the positions.
   // VI: Xếp các thẻ thành lưới gọn, mỗi nhóm trang một hàng, và lưu vị trí.
   const tidyUp = async () => {
      if (!screens?.length) return;
      // Positions are shared, so rearranging replaces a layout someone (or an agent) chose.
      // VI: Vị trí dùng chung, nên xếp lại sẽ thay bố cục mà người khác (hoặc agent) đã chọn.
      if (
         !window.confirm(
            `Arrange all ${screens.length} screens by product area? This replaces their current positions for everyone.`
         )
      )
         return;
      const size = DEVICES[device];
      const grid = tidy(screens, size.card, cardHeight(device));
      setScreens((list) => list?.map((s) => ({ ...s, ...grid.get(s.id) })));
      try {
         for (const [id, position] of grid)
            await call(`/ui-map/screens/${id}/position`, {
               method: 'PATCH',
               body: JSON.stringify(position),
            });
      } catch (error) {
         toast.error((error as Error).message);
      }
   };

   // The agent reads the repository in the caller's sandbox and writes the kit and screens as them.
   // VI: Agent đọc repository trong sandbox của người gọi và ghi kit, màn hình thay họ.
   const updateFromCode = async (agent: SandboxAgent) => {
      if (!workspaceId || !repositoryId) return;
      const pending = toast.loading('Starting the sandbox…');
      try {
         const session = await refreshUiMapInSandbox(workspaceId, repositoryId, agent);
         toast.dismiss(pending);
         router.push(`/${orgId}/sandbox?session=${encodeURIComponent(session)}`);
      } catch (error) {
         toast.error((error as Error).message, { id: pending });
      }
   };

   useEffect(() => {
      let active = true;
      void loadCurrentWorkspace()
         .then(async (workspace) => {
            if (active) setWorkspaceId(workspace.id);
            const list = await call<Repository[]>(
               `/agent-runs/repositories?projectId=${encodeURIComponent(projectId)}`
            );
            if (!active) return;
            setRepositories(list);
            setRepositoryId((current) => current ?? list[0]?.id);
         })
         .catch((error: Error) => active && toast.error(error.message));
      return () => {
         active = false;
      };
   }, [projectId]);

   const reload = useCallback(async () => {
      if (!repositoryId) return;
      try {
         const canvas = await call<{ screens: Screen[]; kitVersion: number }>(
            `/ui-map/repositories/${repositoryId}/canvas`
         );
         setScreens(canvas.screens);
         setKitVersion(canvas.kitVersion);
         setFlows(await call<Flow[]>(`/ui-map/repositories/${repositoryId}/flows`));
      } catch (error) {
         toast.error((error as Error).message);
      }
   }, [repositoryId]);

   useEffect(() => {
      setScreens(undefined);
      setFlowKey(null);
      void reload();
   }, [reload]);

   // Playing a flow opens the player on each step's screen in turn.
   // VI: Chạy một luồng mở trình chạy thử lần lượt ở màn hình của từng bước.
   const playStep = (next: Playing | null) => {
      setPlaying(next);
      const target = next && screens?.find((s) => s.key === next.flow.steps[next.step]?.screen);
      if (next && !target) toast.message(`Step ${next.step + 1} has no screen on this canvas.`);
      setSelection(target ? { screenId: target.id } : null);
   };

   if (repositories === undefined)
      return <div className="p-6 text-sm text-muted-foreground">Loading…</div>;
   if (!repositories.length)
      return (
         <div className="p-6 text-sm text-muted-foreground">
            This project has no repository yet. Add one in Settings → Integrations; each repository
            gets its own UI Map.
         </div>
      );

   return (
      <div className="flex h-full min-h-0 flex-col">
         <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2">
            <div role="tablist" aria-label="Repository" className="flex gap-1">
               {repositories.map((repository) => (
                  <Button
                     key={repository.id}
                     role="tab"
                     aria-selected={repository.id === repositoryId}
                     size="sm"
                     variant={repository.id === repositoryId ? 'secondary' : 'ghost'}
                     onClick={() => setRepositoryId(repository.id)}
                     title={repository.repositoryUrl}
                  >
                     {repository.name}
                  </Button>
               ))}
            </div>
            {flows.length > 0 && (
               <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                     <Button size="sm" variant={flow ? 'secondary' : 'ghost'} className="ml-auto">
                        <Route className="size-4" aria-hidden />
                        {flow ? flow.name : `Flows (${flows.length})`}
                     </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                     {flows.map((item) => (
                        <DropdownMenuItem key={item.key} onSelect={() => setFlowKey(item.key)}>
                           {item.name}
                           <span className="ml-auto pl-3 text-xs text-muted-foreground">
                              {item.steps.length} steps
                           </span>
                        </DropdownMenuItem>
                     ))}
                     {flow && (
                        <DropdownMenuItem onSelect={() => setFlowKey(null)}>
                           Hide flow
                        </DropdownMenuItem>
                     )}
                  </DropdownMenuContent>
               </DropdownMenu>
            )}
            <Button
               size="sm"
               variant="ghost"
               className={flows.length ? undefined : 'ml-auto'}
               disabled={!screens?.length}
               title="Arrange the screens in one block per product area"
               onClick={() => void tidyUp()}
            >
               <LayoutGrid className="size-4" aria-hidden />
               Tidy up
            </Button>
            {sandbox && (
               <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                     <Button size="sm" variant="ghost">
                        <RefreshCw className="size-4" aria-hidden />
                        Update from code
                     </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                     <DropdownMenuItem onSelect={() => void updateFromCode('claude')}>
                        With Claude Code
                     </DropdownMenuItem>
                     <DropdownMenuItem onSelect={() => void updateFromCode('codex')}>
                        With Codex
                     </DropdownMenuItem>
                  </DropdownMenuContent>
               </DropdownMenu>
            )}
            <Button size="sm" variant="ghost" onClick={() => setKitOpen(true)}>
               Design kit {kitVersion > 0 && <Badge variant="outline">v{kitVersion}</Badge>}
            </Button>
            <div className="flex gap-1" role="group" aria-label="Screen size">
               {(Object.keys(DEVICES) as Device[]).map((key) => (
                  <Button
                     key={key}
                     size="sm"
                     variant={key === device ? 'secondary' : 'ghost'}
                     aria-pressed={key === device}
                     onClick={() => setDevice(key)}
                  >
                     {DEVICES[key].label}
                  </Button>
               ))}
            </div>
         </div>
         {flow && (
            <div
               role="region"
               aria-label="Flow"
               className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b bg-primary/5 px-4 py-2 text-sm"
            >
               <span className="font-medium">{flow.name}</span>
               {flow.description && (
                  <span className="text-muted-foreground">{flow.description}</span>
               )}
               {flow.fdsRef && <span className="text-xs text-muted-foreground">{flow.fdsRef}</span>}
               <Button size="sm" className="ml-auto" onClick={() => playStep({ flow, step: 0 })}>
                  <Play className="size-4" aria-hidden />
                  Play flow
               </Button>
            </div>
         )}
         {screens === undefined || !workspaceId ? (
            <div className="p-6 text-sm text-muted-foreground">Loading…</div>
         ) : !screens.length ? (
            <div className="p-6 text-sm text-muted-foreground">
               No screens yet. Use “Update from code” to let Claude Code or Codex build the screens
               and design kit from this repository, or ask an AI client to draw them over MCP; a
               task&apos;s prototype shows up here as a proposal.
            </div>
         ) : (
            <Canvas
               screens={screens}
               setScreens={setScreens}
               device={device}
               workspaceId={workspaceId}
               kitVersion={kitVersion}
               flow={flow}
               onOpen={(screenId) => {
                  setPlaying(null);
                  setSelection({ screenId });
               }}
            />
         )}
         {selection && screens && workspaceId && (
            <Player
               screens={screens}
               selection={selection}
               setSelection={setSelection}
               device={device}
               workspaceId={workspaceId}
               kitVersion={kitVersion}
               reload={reload}
               playing={playing}
               playStep={playStep}
            />
         )}
         {kitOpen && workspaceId && repositoryId && (
            <Dialog open onOpenChange={setKitOpen}>
               <DialogContent className="flex max-h-[92vh] flex-col sm:max-w-[min(96vw,1400px)]">
                  <DialogHeader>
                     <DialogTitle>Design kit</DialogTitle>
                  </DialogHeader>
                  {kitVersion > 0 ? (
                     <Tabs defaultValue="components" className="min-h-0">
                        <TabsList>
                           <TabsTrigger value="components">Components</TabsTrigger>
                           <TabsTrigger value="guidelines">Guidelines</TabsTrigger>
                        </TabsList>
                        <TabsContent value="components">
                           <iframe
                              sandbox="allow-scripts allow-modals"
                              src={`${api}/ui-map/repositories/${repositoryId}/kit/preview?workspaceId=${workspaceId}&kit=${kitVersion}`}
                              title="Design kit"
                              className="h-[70vh] w-full rounded-md border bg-white"
                           />
                        </TabsContent>
                        <TabsContent value="guidelines" className="max-h-[70vh] overflow-y-auto">
                           <KitGuidelines repositoryId={repositoryId} version={kitVersion} />
                        </TabsContent>
                     </Tabs>
                  ) : (
                     <p className="text-sm text-muted-foreground">
                        No design kit yet. Claude or Codex builds it from the source code with{' '}
                        <code>set_ui_kit</code>: the product&apos;s styles, a sample of each
                        component and the UX guidelines, which every screen then follows.
                     </p>
                  )}
               </DialogContent>
            </Dialog>
         )}
      </div>
   );
}

function Canvas({
   screens,
   setScreens,
   device,
   workspaceId,
   kitVersion,
   flow,
   onOpen,
}: {
   screens: Screen[];
   setScreens: (update: (screens: Screen[] | undefined) => Screen[] | undefined) => void;
   device: Device;
   workspaceId: string;
   kitVersion: number;
   flow?: Flow;
   onOpen: (screenId: string) => void;
}) {
   const size = DEVICES[device];
   const scale = size.card / size.width;
   const height = cardHeight(device);
   const [view, setView] = useState({ x: 40, y: 40, zoom: 1 });
   const drag = useRef<
      | { kind: 'pan'; startX: number; startY: number; x: number; y: number }
      | {
           kind: 'card';
           id: string;
           startX: number;
           startY: number;
           x: number;
           y: number;
           moved: boolean;
        }
      | null
   >(null);
   const [focus, setFocus] = useState<string | null>(null);

   const zoomBy = (factor: number) =>
      setView((v) => ({ ...v, zoom: Math.min(2, Math.max(0.2, v.zoom * factor)) }));

   const onPointerMove = (event: React.PointerEvent) => {
      const current = drag.current;
      if (!current) return;
      const dx = event.clientX - current.startX;
      const dy = event.clientY - current.startY;
      if (current.kind === 'pan') {
         setView((v) => ({ ...v, x: current.x + dx, y: current.y + dy }));
         return;
      }
      if (Math.abs(dx) + Math.abs(dy) > 3) current.moved = true;
      setScreens((list) =>
         list?.map((s) =>
            s.id === current.id
               ? { ...s, x: current.x + dx / view.zoom, y: current.y + dy / view.zoom }
               : s
         )
      );
   };

   const onPointerUp = () => {
      const current = drag.current;
      drag.current = null;
      if (current?.kind !== 'card') return;
      if (!current.moved) return onOpen(current.id);
      const moved = screens.find((s) => s.id === current.id);
      if (moved)
         void call(`/ui-map/screens/${moved.id}/position`, {
            method: 'PATCH',
            body: JSON.stringify({ x: Math.round(moved.x), y: Math.round(moved.y) }),
         }).catch((error: Error) => toast.error(error.message));
   };

   // A screen that exists only as a proposal draws the arrows of that proposal.
   // VI: Màn hình chỉ có trong đề xuất thì vẽ mũi tên của đề xuất đó.
   const cards = useMemo(
      () =>
         screens.map((s) => ({ ...s, links: s.version ? s.links : (s.proposals[0]?.links ?? []) })),
      [screens]
   );
   const lines = useMemo(() => connections(cards, size.card, height), [cards, size.card, height]);
   const frames = useMemo(() => groups(cards, size.card, height), [cards, size.card, height]);
   const areaFrames = useMemo(() => areas(cards, size.card, height), [cards, size.card, height]);
   // Lines stay faint so the cards read first; hovering a card brings its own lines forward.
   // VI: Đường để mờ để thẻ được đọc trước; rê chuột vào thẻ thì các đường của thẻ đó nổi lên.
   const lit = (line: { from: string; to: string }) => focus === line.from || focus === line.to;
   // A shown flow dims the other screens, numbers its steps and draws its path in order.
   // VI: Luồng đang hiện làm mờ các màn hình khác, đánh số các bước và vẽ đường theo thứ tự.
   const byKey = new Map(cards.map((card) => [card.key, card]));
   const stepsOf = new Map<string, number[]>();
   flow?.steps.forEach((step, index) => {
      const card = byKey.get(step.screen);
      if (card) stepsOf.set(card.id, [...(stepsOf.get(card.id) ?? []), index + 1]);
   });
   const flowPath = (flow?.steps ?? []).flatMap((step, index) => {
      const from = byKey.get(step.screen);
      const to = byKey.get(flow?.steps[index + 1]?.screen ?? '');
      if (!from || !to || from.id === to.id) return [];
      const [line] = connections(
         [
            { ...from, key: 'a', links: ['b'] },
            { ...to, key: 'b', links: [] },
         ],
         size.card,
         height
      );
      return line ? [{ id: `${index}`, d: line.d }] : [];
   });

   return (
      <div
         className="relative min-h-0 flex-1 cursor-grab touch-none overflow-hidden bg-muted/40 active:cursor-grabbing"
         onPointerDown={(event) => {
            if (event.target !== event.currentTarget) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            drag.current = {
               kind: 'pan',
               startX: event.clientX,
               startY: event.clientY,
               x: view.x,
               y: view.y,
            };
         }}
         onPointerMove={onPointerMove}
         onPointerUp={onPointerUp}
         onWheel={(event) => zoomBy(event.deltaY > 0 ? 0.9 : 1.1)}
      >
         <div
            className="pointer-events-none absolute left-0 top-0 origin-top-left"
            style={{ transform: `translate(${view.x}px,${view.y}px) scale(${view.zoom})` }}
         >
            {areaFrames.map((area) => (
               <div
                  key={`area-${area.name}`}
                  className="absolute rounded-2xl bg-muted/60"
                  style={{ left: area.x, top: area.y, width: area.width, height: area.height }}
               >
                  <span className="absolute left-4 top-2 text-sm font-semibold text-muted-foreground">
                     {area.name} · {area.ids.length}
                  </span>
               </div>
            ))}
            {frames.map((frame) => (
               <div
                  key={frame.prefix}
                  className="absolute rounded-xl border border-dashed border-border bg-background/40"
                  style={{ left: frame.x, top: frame.y, width: frame.width, height: frame.height }}
               >
                  <span className="absolute left-3 top-1.5 text-xs font-medium text-muted-foreground">
                     {frame.prefix} · {frame.ids.length} screens
                  </span>
               </div>
            ))}
            <svg
               className="absolute left-0 top-0 overflow-visible"
               width="1"
               height="1"
               aria-hidden
            >
               <defs>
                  <marker
                     id="ui-map-arrow"
                     viewBox="0 0 10 10"
                     refX="9"
                     refY="5"
                     markerWidth="8"
                     markerHeight="8"
                     orient="auto-start-reverse"
                  >
                     <path d="M0,0 L10,5 L0,10 z" className="fill-muted-foreground" />
                  </marker>
               </defs>
               {flowPath.map((line) => (
                  <path
                     key={`flow-${line.id}`}
                     d={line.d}
                     className="fill-none stroke-primary"
                     strokeWidth={3}
                     strokeDasharray="8 6"
                     markerEnd="url(#ui-map-arrow)"
                  />
               ))}
               {[...lines]
                  .sort((a, b) => Number(lit(a)) - Number(lit(b)))
                  .map((line) => (
                     <path
                        key={line.id}
                        d={line.d}
                        className={cn(
                           'fill-none',
                           lit(line)
                              ? 'stroke-primary opacity-100'
                              : focus
                                ? 'stroke-muted-foreground opacity-10'
                                : 'stroke-muted-foreground opacity-35'
                        )}
                        strokeWidth={lit(line) ? 2 : 1.25}
                        markerEnd="url(#ui-map-arrow)"
                        markerStart={line.both ? 'url(#ui-map-arrow)' : undefined}
                     />
                  ))}
            </svg>
            {screens.map((screen) => (
               <div
                  key={screen.id}
                  className={cn(
                     'pointer-events-auto absolute overflow-hidden rounded-lg border bg-background shadow-sm',
                     focus === screen.id && 'ring-2 ring-primary',
                     flow && !stepsOf.has(screen.id) && 'opacity-30',
                     flow && stepsOf.has(screen.id) && 'ring-2 ring-primary'
                  )}
                  style={{ left: screen.x, top: screen.y, width: size.card, height }}
                  onPointerEnter={() => setFocus(screen.id)}
                  onPointerLeave={() =>
                     setFocus((current) => (current === screen.id ? null : current))
                  }
               >
                  <button
                     type="button"
                     className="flex w-full cursor-move items-center gap-2 border-b px-2 text-left text-xs"
                     style={{ height: HEADER }}
                     title={`${screen.key} — drag to move, click to open`}
                     onPointerDown={(event) => {
                        event.stopPropagation();
                        event.currentTarget.setPointerCapture(event.pointerId);
                        drag.current = {
                           kind: 'card',
                           id: screen.id,
                           startX: event.clientX,
                           startY: event.clientY,
                           x: screen.x,
                           y: screen.y,
                           moved: false,
                        };
                     }}
                     onPointerMove={onPointerMove}
                     onPointerUp={onPointerUp}
                     onKeyDown={(event) => event.key === 'Enter' && onOpen(screen.id)}
                  >
                     {stepsOf.get(screen.id)?.map((number) => (
                        <span
                           key={number}
                           className="grid size-5 shrink-0 place-items-center rounded-full bg-primary text-[11px] text-primary-foreground"
                           aria-label={`Step ${number}`}
                        >
                           {number}
                        </span>
                     ))}
                     <span className="min-w-0 flex-1 truncate font-medium">{screen.name}</span>
                     {screen.version > 0 && (
                        <span className="shrink-0 text-muted-foreground">v{screen.version}</span>
                     )}
                     {screen.openComments ? (
                        <span
                           className="flex shrink-0 items-center gap-0.5 text-muted-foreground"
                           title={`${screen.openComments} open comments`}
                        >
                           <MessageSquare className="size-3" aria-hidden />
                           {screen.openComments}
                        </span>
                     ) : null}
                     {screen.proposals.length > 0 && (
                        <span
                           className="flex shrink-0 items-center gap-1 rounded-full bg-primary/10 px-1.5 py-0.5 text-[11px] text-primary"
                           title={`${screen.version === 0 ? 'New screen proposed by' : 'Changes proposed by'} ${screen.proposals.map((p) => p.identifier).join(', ')}`}
                        >
                           <span className="size-1.5 rounded-full bg-primary" aria-hidden />
                           {screen.version === 0 ? 'New · ' : ''}
                           {screen.proposals.map((p) => p.identifier ?? 'task').join(', ')}
                        </span>
                     )}
                  </button>
                  <iframe
                     // shortcut: one live iframe per screen; fine for a few dozen screens, switch
                     // to stored snapshots if canvases grow to hundreds.
                     sandbox="allow-scripts allow-modals"
                     src={previewUrl(workspaceId, {
                        kit: kitVersion,
                        screenId: screen.id,
                        revisionId: screen.version ? undefined : screen.proposals[0]?.revisionId,
                     })}
                     title={screen.name}
                     tabIndex={-1}
                     loading="lazy"
                     className="pointer-events-none origin-top-left border-0 bg-white"
                     style={{
                        width: size.width,
                        height: size.height,
                        transform: `scale(${scale})`,
                     }}
                  />
               </div>
            ))}
         </div>
         <div className="absolute bottom-3 right-3 flex gap-1 rounded-md border bg-background p-1 shadow-sm">
            <Button size="icon" variant="ghost" aria-label="Zoom out" onClick={() => zoomBy(0.8)}>
               <Minus className="size-4" />
            </Button>
            <Button
               size="icon"
               variant="ghost"
               aria-label="Reset view"
               onClick={() => setView({ x: 40, y: 40, zoom: 1 })}
            >
               <Maximize2 className="size-4" />
            </Button>
            <Button size="icon" variant="ghost" aria-label="Zoom in" onClick={() => zoomBy(1.25)}>
               <Plus className="size-4" />
            </Button>
         </div>
      </div>
   );
}

function Player({
   screens,
   selection,
   setSelection,
   device,
   workspaceId,
   kitVersion,
   reload,
   playing,
   playStep,
}: {
   screens: Screen[];
   selection: Selection;
   setSelection: (selection: Selection | null) => void;
   device: Device;
   workspaceId: string;
   kitVersion: number;
   reload: () => Promise<void>;
   playing: Playing | null;
   playStep: (next: Playing | null) => void;
}) {
   const frame = useRef<HTMLIFrameElement>(null);
   const [revisions, setRevisions] = useState<Revision[]>();
   const [spec, setSpec] = useState<Spec>();
   const [notes, setNotes] = useState<ScreenComment[]>([]);
   const [commenting, setCommenting] = useState(false);
   const [draft, setDraft] = useState<{ x: number; y: number } | null>(null);
   const [draftText, setDraftText] = useState('');
   const screen = screens.find((s) => s.id === selection.screenId);
   const size = DEVICES[device];
   // A proposal-only screen has no version to show, so it opens on its first proposal.
   // VI: Màn hình chỉ có đề xuất thì chưa có version để xem, nên mở đề xuất đầu tiên.
   const shown: Selection =
      screen && screen.version === 0 && !selection.revisionId && !selection.version
         ? { ...selection, revisionId: screen.proposals[0]?.revisionId }
         : selection;

   useEffect(() => {
      let active = true;
      setRevisions(undefined);
      void call<Revision[]>(`/ui-map/screens/${selection.screenId}/revisions`)
         .then((list) => active && setRevisions(list))
         .catch((error: Error) => toast.error(error.message));
      return () => {
         active = false;
      };
   }, [selection.screenId, screen?.version, screen?.proposals.length]);

   // The spec of the version or proposal on show, so a reviewer checks the screen against its rules.
   // VI: Spec của version hay đề xuất đang xem, để người duyệt đối chiếu màn hình với quy tắc.
   const specQuery = shown.revisionId
      ? `?revisionId=${shown.revisionId}`
      : shown.version
        ? `?version=${shown.version}`
        : '';
   useEffect(() => {
      let active = true;
      setSpec(undefined);
      void call<{ spec: Spec }>(`/ui-map/screens/${selection.screenId}${specQuery}`)
         .then((found) => active && setSpec(found.spec))
         .catch(() => active && setSpec({}));
      return () => {
         active = false;
      };
   }, [selection.screenId, specQuery, screen?.version]);

   // Open review threads on this screen; pins sit on the frame at their x/y percent.
   // VI: Các thread góp ý đang mở trên màn hình; ghim nằm trên khung theo x/y phần trăm.
   const loadNotes = useCallback(async () => {
      try {
         setNotes(await call<ScreenComment[]>(`/ui-map/screens/${selection.screenId}/comments`));
      } catch (error) {
         toast.error((error as Error).message);
      }
   }, [selection.screenId]);
   useEffect(() => {
      setDraft(null);
      void loadNotes();
   }, [loadNotes]);

   const postNote = async (body: string, extra: Record<string, unknown>) => {
      try {
         await call(`/ui-map/screens/${selection.screenId}/comments`, {
            method: 'POST',
            body: JSON.stringify({ body, revisionId: shown.revisionId, ...extra }),
         });
         setDraft(null);
         setDraftText('');
         await Promise.all([loadNotes(), reload()]);
      } catch (error) {
         toast.error((error as Error).message);
      }
   };
   const resolveNote = async (id: string) => {
      try {
         await call(`/ui-map/comments/${id}/resolve`, { method: 'POST' });
         await Promise.all([loadNotes(), reload()]);
      } catch (error) {
         toast.error((error as Error).message);
      }
   };
   const threads = notes.filter((note) => !note.parentId);

   useEffect(() => {
      const onMessage = (event: MessageEvent) => {
         if (event.source !== frame.current?.contentWindow) return;
         const key = (event.data as { flowieGoto?: unknown })?.flowieGoto;
         if (typeof key !== 'string') return;
         const target = screens.find((s) => s.key === key);
         if (target) setSelection({ screenId: target.id });
         else toast.message(`Screen ${key} is not on this canvas yet.`);
      };
      window.addEventListener('message', onMessage);
      return () => window.removeEventListener('message', onMessage);
   }, [screens, setSelection]);

   if (!screen) return null;

   const act = async (path: string, method: string, done: string) => {
      try {
         await call(path, { method });
         toast.success(done);
         await reload();
      } catch (error) {
         toast.error((error as Error).message);
      }
   };

   return (
      <Dialog
         open
         onOpenChange={(open) => {
            if (open) return;
            setSelection(null);
            if (playing) playStep(null);
         }}
      >
         <DialogContent className="flex max-h-[92vh] flex-col sm:max-w-[min(96vw,1500px)]">
            <DialogHeader>
               {playing && <FlowStepBar playing={playing} playStep={playStep} />}
               <DialogTitle className="truncate">
                  {screen.name}{' '}
                  <span className="font-normal text-muted-foreground">{screen.key}</span>
               </DialogTitle>
            </DialogHeader>
            <div className="flex min-h-0 flex-1 gap-4">
               <div className="min-h-0 min-w-0 flex-1 overflow-auto rounded-md border bg-white">
                  {shown.revisionId || shown.version || screen.version > 0 ? (
                     <div
                        className="relative mx-auto"
                        style={{ width: size.width, maxWidth: '100%' }}
                     >
                        <iframe
                           ref={frame}
                           key={previewUrl(workspaceId, { ...shown, kit: kitVersion })}
                           sandbox="allow-scripts allow-modals"
                           src={previewUrl(workspaceId, { ...shown, kit: kitVersion })}
                           title={screen.name}
                           className="block w-full border-0"
                           style={{ height: '75vh' }}
                        />
                        {/* Clicks land on this layer, not in the sandboxed page, while commenting.
                            VI: Khi đang góp ý, cú bấm rơi vào lớp này chứ không vào trang sandbox. */}
                        {commenting && (
                           <button
                              type="button"
                              aria-label="Place a comment"
                              className="absolute inset-0 cursor-crosshair bg-primary/5"
                              onClick={(event) => {
                                 const box = event.currentTarget.getBoundingClientRect();
                                 setDraft({
                                    x:
                                       Math.round(((event.clientX - box.left) / box.width) * 1000) /
                                       10,
                                    y:
                                       Math.round(((event.clientY - box.top) / box.height) * 1000) /
                                       10,
                                 });
                              }}
                           />
                        )}
                        {threads.map((note, index) =>
                           note.x === null || note.y === null ? null : (
                              <span
                                 key={note.id}
                                 title={note.body}
                                 className="pointer-events-none absolute grid size-6 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-amber-500 text-xs font-medium text-white shadow"
                                 style={{ left: `${note.x}%`, top: `${note.y}%` }}
                              >
                                 {index + 1}
                              </span>
                           )
                        )}
                        {draft && (
                           <form
                              className="absolute z-10 w-64 space-y-2 rounded-md border bg-background p-2 shadow-lg"
                              style={{
                                 left: `min(${draft.x}%, calc(100% - 16rem))`,
                                 top: `min(${draft.y}%, calc(100% - 8rem))`,
                              }}
                              onSubmit={(event) => {
                                 event.preventDefault();
                                 if (draftText.trim()) void postNote(draftText, draft);
                              }}
                           >
                              <textarea
                                 autoFocus
                                 aria-label="Comment"
                                 value={draftText}
                                 onChange={(event) => setDraftText(event.target.value)}
                                 className="h-20 w-full resize-none rounded border p-1 text-sm"
                              />
                              <div className="flex justify-end gap-1">
                                 <Button
                                    type="button"
                                    size="sm"
                                    variant="ghost"
                                    onClick={() => setDraft(null)}
                                 >
                                    Cancel
                                 </Button>
                                 <Button type="submit" size="sm" disabled={!draftText.trim()}>
                                    Post
                                 </Button>
                              </div>
                           </form>
                        )}
                     </div>
                  ) : null}
               </div>
               <aside
                  className="w-72 shrink-0 space-y-2 overflow-y-auto text-sm"
                  aria-label="Versions"
               >
                  <section aria-label="Comments" className="space-y-2">
                     <div className="flex items-center">
                        <span className="font-medium">Comments ({threads.length})</span>
                        <Button
                           size="sm"
                           variant={commenting ? 'secondary' : 'ghost'}
                           className="ml-auto"
                           aria-pressed={commenting}
                           onClick={() => {
                              setCommenting((on) => !on);
                              setDraft(null);
                           }}
                        >
                           <MessageSquare className="size-4" aria-hidden />
                           {commenting ? 'Done' : 'Comment'}
                        </Button>
                     </div>
                     {commenting && (
                        <p className="text-xs text-muted-foreground">
                           Click on the screen to pin a comment.
                        </p>
                     )}
                     {threads.map((note, index) => (
                        <div key={note.id} className="rounded-md border p-2 text-xs">
                           <div className="flex items-start gap-2">
                              {note.x !== null && (
                                 <span className="grid size-5 shrink-0 place-items-center rounded-full bg-amber-500 text-[11px] text-white">
                                    {index + 1}
                                 </span>
                              )}
                              <div className="min-w-0 flex-1">
                                 <p className="whitespace-pre-wrap">{note.body}</p>
                                 <p className="text-muted-foreground">
                                    {note.authorName ?? 'Unknown'}
                                 </p>
                              </div>
                              <Button
                                 size="sm"
                                 variant="ghost"
                                 className="h-6 px-2 text-xs"
                                 onClick={() => void resolveNote(note.id)}
                              >
                                 Resolve
                              </Button>
                           </div>
                           {notes
                              .filter((reply) => reply.parentId === note.id)
                              .map((reply) => (
                                 <div key={reply.id} className="mt-2 border-l-2 pl-2">
                                    <p className="whitespace-pre-wrap">{reply.body}</p>
                                    <p className="text-muted-foreground">
                                       {reply.authorName ?? 'Unknown'}
                                    </p>
                                 </div>
                              ))}
                        </div>
                     ))}
                  </section>
                  {spec && <SpecPanel spec={spec} />}
                  <div className="font-medium">Versions</div>
                  {revisions === undefined ? (
                     <div className="text-muted-foreground">Loading…</div>
                  ) : (
                     revisions.map((revision) => {
                        const active =
                           revision.id === shown.revisionId ||
                           (revision.version !== null &&
                              revision.version ===
                                 (shown.version ?? (shown.revisionId ? -1 : screen.version)));
                        return (
                           <div
                              key={revision.id}
                              className={`rounded-md border p-2 ${active ? 'border-primary bg-accent/50' : ''}`}
                           >
                              <button
                                 type="button"
                                 className="w-full text-left"
                                 onClick={() =>
                                    setSelection(
                                       revision.status === 'PROPOSED'
                                          ? { screenId: screen.id, revisionId: revision.id }
                                          : {
                                               screenId: screen.id,
                                               version: revision.version ?? undefined,
                                            }
                                    )
                                 }
                              >
                                 <div className="flex items-center gap-2">
                                    <Badge
                                       variant={
                                          revision.status === 'PROPOSED' ? 'default' : 'outline'
                                       }
                                    >
                                       {revision.status === 'PROPOSED'
                                          ? 'Proposal'
                                          : `v${revision.version}`}
                                    </Badge>
                                    {revision.issueIdentifier && (
                                       <span
                                          className="truncate text-xs"
                                          title={revision.issueTitle ?? ''}
                                       >
                                          {revision.issueIdentifier}
                                       </span>
                                    )}
                                 </div>
                                 {revision.changeSummary && (
                                    <div className="mt-1 text-xs">{revision.changeSummary}</div>
                                 )}
                                 <div className="mt-1 text-xs text-muted-foreground">
                                    {revision.actorName ?? 'Unknown'} ·{' '}
                                    {new Date(revision.createdAt).toLocaleString()}
                                 </div>
                              </button>
                              {revision.status === 'PROPOSED' ? (
                                 <div className="mt-2 flex gap-1">
                                    <Button
                                       size="sm"
                                       onClick={() =>
                                          void act(
                                             `/ui-map/revisions/${revision.id}/apply`,
                                             'POST',
                                             'Proposal applied.'
                                          ).then(() => setSelection({ screenId: screen.id }))
                                       }
                                    >
                                       Apply
                                    </Button>
                                    <Button
                                       size="sm"
                                       variant="ghost"
                                       onClick={() => {
                                          if (!window.confirm('Discard this proposal?')) return;
                                          void act(
                                             `/ui-map/revisions/${revision.id}`,
                                             'DELETE',
                                             'Proposal discarded.'
                                          ).then(() =>
                                             setSelection(
                                                screen.version > 0 ? { screenId: screen.id } : null
                                             )
                                          );
                                       }}
                                    >
                                       Discard
                                    </Button>
                                 </div>
                              ) : (
                                 revision.version !== screen.version && (
                                    <Button
                                       size="sm"
                                       variant="ghost"
                                       className="mt-2"
                                       onClick={() =>
                                          void act(
                                             `/ui-map/screens/${screen.id}/restore?version=${revision.version}`,
                                             'POST',
                                             `Version ${revision.version} restored.`
                                          ).then(() => setSelection({ screenId: screen.id }))
                                       }
                                    >
                                       Restore
                                    </Button>
                                 )
                              )}
                           </div>
                        );
                     })
                  )}
                  <Button
                     size="sm"
                     variant="ghost"
                     className="text-destructive"
                     onClick={() => {
                        if (!window.confirm(`Delete ${screen.name} with its whole history?`))
                           return;
                        void act(`/ui-map/screens/${screen.id}`, 'DELETE', 'Screen deleted.').then(
                           () => setSelection(null)
                        );
                     }}
                  >
                     Delete screen
                  </Button>
               </aside>
            </div>
         </DialogContent>
      </Dialog>
   );
}

function SpecPanel({ spec }: { spec: Spec }) {
   const lists: [string, string[] | undefined][] = [
      ['Roles', spec.roles],
      ['Data', spec.data],
      ['States', spec.states],
   ];
   if (!spec.purpose && !spec.rules?.length && !lists.some(([, items]) => items?.length))
      return (
         <section className="rounded-md border border-dashed p-2 text-xs text-muted-foreground">
            No spec yet: purpose, roles, data, states and business rules are written with the
            screen.
         </section>
      );
   return (
      <section aria-label="Spec" className="space-y-2 rounded-md border p-2 text-xs">
         <div className="text-sm font-medium">Spec</div>
         {spec.purpose && <p>{spec.purpose}</p>}
         {lists.map(([label, items]) =>
            items?.length ? (
               <div key={label}>
                  <div className="text-muted-foreground">{label}</div>
                  <div className="flex flex-wrap gap-1">
                     {items.map((item) => (
                        <Badge key={item} variant="outline" className="font-normal">
                           {item}
                        </Badge>
                     ))}
                  </div>
               </div>
            ) : null
         )}
         {spec.rules?.length ? (
            <div>
               <div className="text-muted-foreground">Rules</div>
               <ul className="list-disc space-y-1 pl-4">
                  {spec.rules.map((rule, index) => (
                     <li key={index}>
                        {rule.rule}
                        {rule.where && (
                           <span className="text-muted-foreground"> · {rule.where}</span>
                        )}
                        {(rule.fdsRef || rule.criterion) && (
                           <div className="text-muted-foreground">
                              {[rule.fdsRef, rule.criterion && `“${rule.criterion}”`]
                                 .filter(Boolean)
                                 .join(' · ')}
                           </div>
                        )}
                     </li>
                  ))}
               </ul>
            </div>
         ) : null}
      </section>
   );
}

function FlowStepBar({
   playing,
   playStep,
}: {
   playing: Playing;
   playStep: (next: Playing | null) => void;
}) {
   const { flow, step } = playing;
   const current = flow.steps[step];
   return (
      <div
         role="region"
         aria-label="Flow step"
         className="flex flex-wrap items-center gap-2 rounded-md bg-primary/5 p-2 text-sm"
      >
         <span className="font-medium">
            {flow.name} · Step {step + 1}/{flow.steps.length}
         </span>
         <span>{current.action}</span>
         {current.role && <Badge variant="outline">{current.role}</Badge>}
         {current.condition && (
            <span className="text-muted-foreground">If: {current.condition}</span>
         )}
         {current.outcome && <span className="text-muted-foreground">→ {current.outcome}</span>}
         <span className="ml-auto flex gap-1">
            <Button
               size="sm"
               variant="ghost"
               disabled={step === 0}
               onClick={() => playStep({ flow, step: step - 1 })}
            >
               Previous
            </Button>
            <Button
               size="sm"
               disabled={step === flow.steps.length - 1}
               onClick={() => playStep({ flow, step: step + 1 })}
            >
               Next step
            </Button>
         </span>
      </div>
   );
}

/** The kit's UX guidelines as Markdown. VI: Nguyên tắc UX của kit dạng Markdown. */
function KitGuidelines({ repositoryId, version }: { repositoryId: string; version: number }) {
   const [guidelines, setGuidelines] = useState<string>();
   useEffect(() => {
      let active = true;
      void call<{ guidelines: string }>(`/ui-map/repositories/${repositoryId}/kit`)
         .then((kit) => active && setGuidelines(kit.guidelines))
         .catch((error: Error) => toast.error(error.message));
      return () => {
         active = false;
      };
   }, [repositoryId, version]);
   if (guidelines === undefined) return <p className="text-sm text-muted-foreground">Loading…</p>;
   if (!guidelines.trim())
      return (
         <p className="text-sm text-muted-foreground">
            No guidelines yet: how the product uses pages and dialogs, words its messages, shows
            empty and error states and confirms dangerous actions. “Update from code” writes them.
         </p>
      );
   return <MarkdownPreview content={guidelines} />;
}
