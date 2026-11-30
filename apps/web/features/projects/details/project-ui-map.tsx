'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LayoutGrid, Maximize2, Minus, Plus, RefreshCw } from 'lucide-react';
import { useParams, useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
   DropdownMenu,
   DropdownMenuContent,
   DropdownMenuItem,
   DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { refreshUiMapInSandbox, sandboxEnabled, type SandboxAgent } from '@/lib/sandbox';
import { responseData } from '@/lib/http';
import { connections, groups, tidy } from '@/lib/ui-map-layout';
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
      } catch (error) {
         toast.error((error as Error).message);
      }
   }, [repositoryId]);

   useEffect(() => {
      setScreens(undefined);
      void reload();
   }, [reload]);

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
            <Button
               size="sm"
               variant="ghost"
               className="ml-auto"
               disabled={!screens?.length}
               title="Arrange the screens on a grid, one row per page"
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
               onOpen={(screenId) => setSelection({ screenId })}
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
            />
         )}
         {kitOpen && workspaceId && repositoryId && (
            <Dialog open onOpenChange={setKitOpen}>
               <DialogContent className="flex max-h-[92vh] flex-col sm:max-w-[min(96vw,1400px)]">
                  <DialogHeader>
                     <DialogTitle>Design kit</DialogTitle>
                  </DialogHeader>
                  {kitVersion > 0 ? (
                     <iframe
                        sandbox="allow-scripts allow-modals"
                        src={`${api}/ui-map/repositories/${repositoryId}/kit/preview?workspaceId=${workspaceId}&kit=${kitVersion}`}
                        title="Design kit"
                        className="h-[75vh] w-full rounded-md border bg-white"
                     />
                  ) : (
                     <p className="text-sm text-muted-foreground">
                        No design kit yet. Claude or Codex builds it from the source code with{' '}
                        <code>set_ui_kit</code>: the product&apos;s styles and a sample of each
                        component, which every screen then uses.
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
   onOpen,
}: {
   screens: Screen[];
   setScreens: (update: (screens: Screen[] | undefined) => Screen[] | undefined) => void;
   device: Device;
   workspaceId: string;
   kitVersion: number;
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
   // Lines stay faint so the cards read first; hovering a card brings its own lines forward.
   // VI: Đường để mờ để thẻ được đọc trước; rê chuột vào thẻ thì các đường của thẻ đó nổi lên.
   const lit = (line: { from: string; to: string }) => focus === line.from || focus === line.to;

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
                     focus === screen.id && 'ring-2 ring-primary'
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
                     <span className="min-w-0 flex-1 truncate font-medium">{screen.name}</span>
                     {screen.version > 0 && (
                        <span className="shrink-0 text-muted-foreground">v{screen.version}</span>
                     )}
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
}: {
   screens: Screen[];
   selection: Selection;
   setSelection: (selection: Selection | null) => void;
   device: Device;
   workspaceId: string;
   kitVersion: number;
   reload: () => Promise<void>;
}) {
   const frame = useRef<HTMLIFrameElement>(null);
   const [revisions, setRevisions] = useState<Revision[]>();
   const [spec, setSpec] = useState<Spec>();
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
      <Dialog open onOpenChange={(open) => !open && setSelection(null)}>
         <DialogContent className="flex max-h-[92vh] flex-col sm:max-w-[min(96vw,1500px)]">
            <DialogHeader>
               <DialogTitle className="truncate">
                  {screen.name}{' '}
                  <span className="font-normal text-muted-foreground">{screen.key}</span>
               </DialogTitle>
            </DialogHeader>
            <div className="flex min-h-0 flex-1 gap-4">
               <div className="min-h-0 min-w-0 flex-1 overflow-auto rounded-md border bg-white">
                  {shown.revisionId || shown.version || screen.version > 0 ? (
                     <iframe
                        ref={frame}
                        key={previewUrl(workspaceId, { ...shown, kit: kitVersion })}
                        sandbox="allow-scripts allow-modals"
                        src={previewUrl(workspaceId, { ...shown, kit: kitVersion })}
                        title={screen.name}
                        className="mx-auto block border-0"
                        style={{ width: size.width, height: '75vh', maxWidth: '100%' }}
                     />
                  ) : null}
               </div>
               <aside
                  className="w-72 shrink-0 space-y-2 overflow-y-auto text-sm"
                  aria-label="Versions"
               >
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
