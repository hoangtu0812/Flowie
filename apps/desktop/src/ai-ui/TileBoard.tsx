// The tiles of one worktree in Developer mode (DTD-2021), after the approved mockup: tiles placed from the split tree, seams to
// drag, a glowing outline that slides to the tile in front, and tiles that spring to a new place instead of jumping.
// VI: Các ô của một worktree trong Developer mode (DTD-2021), theo mockup đã duyệt: ô đặt theo cây chia khung, đường ranh để kéo,
// VI: viền sáng trượt tới ô đang chọn, và ô bật tới chỗ mới thay vì nhảy.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Tab } from '../ai/types';
import { focusTile, resizeTiles, room } from './developer';
import { FindBox } from './Find';
import { markTabRead, needsYou, useInbox } from './inbox';
import { move } from './motion';
import { PaneSlot } from './Panes';
import { Blocks } from './Blocks';
import { useApp, useSay } from './store';
import { TileButtons, useTabTitle } from './Tile';
import { isEmpty, placed, type Rect } from './tiles';

const NARROW = 760;
const style = ({ left, top, width, height }: Rect) => ({ left, top, width, height });

export function TileBoard({ worktreeId, visible }: { worktreeId: string; visible: boolean }) {
   const say = useSay();
   const tiles = useApp((state) => state.tiles[worktreeId]);
   const tabs = useApp((state) => state.tabsByWorktree[worktreeId]);
   const board = useRef<HTMLDivElement>(null);
   // Starts from the last measure, so the panes go straight to their tiles and take the colours and the size there.
   // VI: Bắt đầu từ lần đo trước, để pane vào thẳng ô của mình và lấy màu cùng kích thước tại đó.
   const [size, setSize] = useState({ width: room.box.width, height: room.box.height });
   const [dragging, setDragging] = useState(false);
   useLayoutEffect(() => {
      const measure = () =>
         setSize((now) => {
            const { clientWidth: width, clientHeight: height } = board.current!;
            return now.width === width && now.height === height ? now : { width, height };
         });
      measure();
      const observer = new ResizeObserver(measure);
      observer.observe(board.current!);
      return () => observer.disconnect();
   }, []);
   const box = { left: 0, top: 0, ...size };
   if (visible && size.width) room.box = box;
   // A window too narrow for two tiles shows the one in front. VI: Cửa sổ quá hẹp cho hai ô thì chỉ hiện ô ở trước.
   const alone = tiles && (tiles.zoom || size.width < NARROW);
   const { tiles: rects, seams } = !tiles || !size.width ? { tiles: new Map<string, Rect>(), seams: [] } : alone ? { tiles: new Map([[tiles.active, box]]), seams: [] } : placed(tiles.root, box);
   const front = tiles && rects.get(tiles.active);

   // Every tile is laid out in its new place at once and only its picture travels, so a terminal is resized one time.
   // VI: Mỗi ô được đặt ngay vào chỗ mới và chỉ hình của nó di chuyển, nên terminal chỉ đổi cỡ một lần.
   const last = useRef({ rects, size, visible: false });
   useLayoutEffect(() => {
      const before = last.current;
      last.current = { rects, size, visible };
      if (!visible || dragging || !size.width) return;
      const resized = before.size.width !== size.width || before.size.height !== size.height;
      if (resized && before.size.width) return;
      let added = 0;
      for (const [id, now] of rects) {
         const element = board.current!.querySelector(`[data-tile="${id}"]`);
         const old = before.visible ? before.rects.get(id) : undefined;
         if (!old) {
            move(element, [{ opacity: 0, transform: 'translateY(14px) scale(0.94)' }, { opacity: 1, transform: 'none' }], 520, { delay: added++ * 50 });
         } else if (old.left !== now.left || old.top !== now.top || old.width !== now.width || old.height !== now.height) {
            const cut = `inset(0 ${Math.max(0, now.width - old.width)}px ${Math.max(0, now.height - old.height)}px 0 round 12px)`;
            move(element, [{ transform: `translate(${old.left - now.left}px, ${old.top - now.top}px)`, clipPath: cut }, { transform: 'none', clipPath: 'inset(0 0 0 0 round 12px)' }], 520);
         }
      }
      for (const [id, old] of before.visible ? before.rects : []) {
         if (rects.has(id)) continue;
         // The tile that left fades from where it was. VI: Ô vừa rời đi mờ dần tại chỗ cũ.
         const ghost = document.createElement('div');
         ghost.className = 'tile pointer-events-none absolute';
         Object.assign(ghost.style, Object.fromEntries(Object.entries(style(old)).map(([key, value]) => [key, `${value}px`])));
         const fading = move(ghost, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(0.94)' }], 200, { easing: 'ease-in', fill: 'forwards' });
         if (!fading) continue;
         board.current!.prepend(ghost);
         fading.onfinish = () => ghost.remove();
      }
   });

   const drag = (event: React.PointerEvent, path: string, row: boolean, around: Rect) => {
      const base = board.current!.getBoundingClientRect();
      const moved = (at: PointerEvent) =>
         resizeTiles(worktreeId, path, row ? (at.clientX - base.left - around.left) / around.width : (at.clientY - base.top - around.top) / around.height);
      const up = () => {
         removeEventListener('pointermove', moved);
         removeEventListener('pointerup', up);
         setDragging(false);
      };
      setDragging(true);
      addEventListener('pointermove', moved);
      addEventListener('pointerup', up);
      event.preventDefault();
   };
   return (
      <div ref={board} data-tiles className="absolute inset-0" style={{ visibility: visible ? 'visible' : 'hidden' }}>
         {[...rects].map(([id, rect]) => (
            <Tile key={id} id={id} worktreeId={worktreeId} tab={tabs?.find((tab) => tab.id === id)} rect={rect} visible={visible} front={id === tiles?.active} />
         ))}
         {seams.map(({ path, direction, around, at }) => {
            const row = direction === 'horizontal';
            const now = row ? (at.left - around.left) / around.width : (at.top - around.top) / around.height;
            return (
               <div
                  key={path}
                  role="separator"
                  tabIndex={0}
                  aria-orientation={row ? 'vertical' : 'horizontal'}
                  aria-label={say({ vi: 'Đổi cỡ ô', en: 'Resize tiles' })}
                  aria-valuenow={Math.round(now * 100)}
                  onPointerDown={(event) => drag(event, path, row, around)}
                  onKeyDown={(event) => {
                     const by = { ArrowLeft: -0.03, ArrowUp: -0.03, ArrowRight: 0.03, ArrowDown: 0.03 }[event.key];
                     if (!by) return;
                     event.preventDefault();
                     resizeTiles(worktreeId, path, now + by);
                  }}
                  style={style(at)}
                  className={`absolute z-10 rounded-full outline-none hover:bg-hot/40 focus-visible:bg-hot ${row ? 'cursor-col-resize' : 'cursor-row-resize'}`}
               />
            );
         })}
         {front && <div aria-hidden data-tile-ring data-dragging={dragging || undefined} className="tile-ring pointer-events-none absolute top-0 left-0" style={{ transform: `translate(${front.left}px, ${front.top}px)`, width: front.width, height: front.height }} />}
         {!tiles && visible && (
            <div className="tile absolute inset-0">
               <Blocks worktreeId={worktreeId} />
            </div>
         )}
      </div>
   );
}

function Tile({ id, worktreeId, tab, rect, visible, front }: { id: string; worktreeId: string; tab?: Tab; rect: Rect; visible: boolean; front: boolean }) {
   const say = useSay();
   const finding = useApp((state) => state.finding?.tabId === id);
   const unseen = useInbox((inbox) => visible && inbox.results.some(({ tabId, read }) => tabId === id && !read));
   // A chat's own card glows; a terminal has none, so its tile does. VI: Chat có thẻ hỏi riêng để phát sáng; terminal thì không, nên cả ô phát sáng.
   const asks = useApp((state) => tab?.contentType === 'terminal' && !!state.agentStatus[`${id}:main`] && needsYou(state.agentStatus[`${id}:main`]!));
   useEffect(() => {
      if (unseen) markTabRead(id);
   }, [id, unseen]);
   return (
      <section
         data-tile={id}
         data-tab-kind={tab?.contentType}
         data-front={front || undefined}
         data-ask={asks || undefined}
         className="tile group/tile absolute"
         style={style(rect)}
         onPointerDown={() => !front && focusTile(worktreeId, id)}
      >
         {tab ? <TileName tab={tab} /> : null}
         {tab && <PaneSlot id={id} />}
         {tab?.contentType === 'terminal' && (
            <div className="absolute top-2 right-2 z-20 rounded-md bg-background opacity-0 transition-opacity group-hover/tile:opacity-100 focus-within:opacity-100">
               <TileButtons worktreeId={worktreeId} id={id} />
            </div>
         )}
         {isEmpty(id) && (
            <>
               <div className="absolute top-2 right-2 z-10">
                  <TileButtons worktreeId={worktreeId} id={id} />
               </div>
               <Blocks worktreeId={worktreeId} tile={id} />
            </>
         )}
         {visible && finding && <FindBox />}
         {!tab && !isEmpty(id) && <p className="p-4 text-muted-foreground">{say({ vi: 'Tab này đã đóng.', en: 'This tab is closed.' })}</p>}
      </section>
   );
}

// The tile's name for a screen reader. VI: Tên ô cho trình đọc màn hình.
const TileName = ({ tab }: { tab: Tab }) => <h2 className="sr-only">{useTabTitle(tab)}</h2>;
