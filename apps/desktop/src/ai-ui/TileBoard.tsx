// The tiles of one worktree (DTD-2021), after the approved mockup: tiles placed from the split tree, seams to
// drag, a tile taken by its bar and dropped elsewhere, a glowing outline that slides to the tile in front, and tiles that spring to a new place instead of jumping.
// VI: Các ô của một worktree (DTD-2021), theo mockup đã duyệt: ô đặt theo cây chia khung, đường ranh để kéo,
// VI: ô cầm bằng thanh của nó rồi thả ở chỗ khác, viền sáng trượt tới ô đang chọn, và ô bật tới chỗ mới thay vì nhảy.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { Tab } from '../ai/types';
import { focusTile, moveTile, resizeTiles, room, stopTogether } from './tile-actions';
import { FindBox } from './Find';
import { markTabRead, needsYou, useInbox } from './inbox';
import { move } from './motion';
import { PaneSlot } from './Panes';
import { Blocks } from './Blocks';
import { cornered, TWO, useApp, useSay } from './store';
import { TileButtons, TypedMark, useTabTitle } from './Tile';
import { dropAt, isEmpty, leaves, placed, type Rect } from './tiles';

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
      // Drawn before the screen is, so no frame shows the old tiles at the new place. VI: Vẽ xong trước khi màn hình được vẽ, để không khung hình nào hiện các ô cũ ở chỗ mới.
      const observer = new ResizeObserver(() => flushSync(measure));
      observer.observe(board.current!);
      return () => observer.disconnect();
   }, []);
   const box = { left: 0, top: 0, ...size };
   if (visible && size.width) room.box = box;
   // A window made narrow shows one tile only. VI: Cửa sổ bị thu hẹp chỉ hiện một ô.
   useEffect(() => stopTogether(), [size.width]);
   // A window too narrow for two tiles shows the one in front. VI: Cửa sổ quá hẹp cho hai ô thì chỉ hiện ô ở trước.
   const alone = tiles && (tiles.zoom || size.width < TWO);
   const { tiles: rects, seams } = !tiles || !size.width ? { tiles: new Map<string, Rect>(), seams: [] } : alone ? { tiles: new Map([[tiles.active, box]]), seams: [] } : placed(tiles.root, box);
   const front = tiles && rects.get(tiles.active);
   // The elements keep their order while tiles change places: moving one in the page would lose its focus and scroll places.
   // VI: Các phần tử giữ thứ tự khi ô đổi chỗ: dời một phần tử trong trang sẽ mất focus và vị trí cuộn của nó.
   const order = useRef<string[]>([]);
   order.current = order.current.filter((id) => rects.has(id));
   [...rects.keys()].forEach((id, index, all) => {
      if (!order.current.includes(id)) order.current.splice(index ? order.current.indexOf(all[index - 1]!) + 1 : 0, 0, id);
   });

   // Every tile is laid out in its new place at once and only its picture travels, so a terminal is resized one time.
   // VI: Mỗi ô được đặt ngay vào chỗ mới và chỉ hình của nó di chuyển, nên terminal chỉ đổi cỡ một lần.
   // The same when a column beside the tiles comes or goes: the whole board shifts, and they travel from where they stood in the
   // window, as long as the desks above do (TopBar). VI: Khi cột bên cạnh hiện hay ẩn cũng vậy: cả bảng dời đi, và các ô trượt từ chỗ
   // VI: cũ của chúng trong cửa sổ, lâu bằng các bàn phía trên (TopBar).
   const last = useRef({ rects, size, visible: false, left: 0, window: 0 });
   useLayoutEffect(() => {
      const before = last.current;
      const resized = before.size.width !== size.width || before.size.height !== size.height;
      // Kept until the new size is known: a column that goes is drawn first, with the tiles as they were.
      // VI: Giữ tới khi biết kích thước mới: việc ẩn cột được vẽ trước, khi các ô vẫn như cũ.
      const left = resized ? board.current!.getBoundingClientRect().left : before.left;
      last.current = { rects, size, visible, left, window: innerWidth };
      if (!visible || dragging || !size.width) return;
      const beside = resized && before.window === innerWidth && before.size.height === size.height;
      if (resized && before.size.width && !beside) return;
      const shift = beside ? before.left - left : 0;
      const time = beside ? 400 : 520;
      const [was, is] = [before.rects.get(tiles?.active ?? ''), rects.get(tiles?.active ?? '')];
      if (beside && was && is) move(board.current!.querySelector('[data-tile-ring]'), [{ transform: `translate(${was.left + shift}px, ${was.top}px)` }, { transform: `translate(${is.left}px, ${is.top}px)` }], time);
      let added = 0;
      for (const [id, now] of rects) {
         const element = board.current!.querySelector(`[data-tile="${id}"]`);
         const old = before.visible ? before.rects.get(id) : undefined;
         if (!old) {
            move(element, [{ opacity: 0, transform: 'translateY(14px) scale(0.94)' }, { opacity: 1, transform: 'none' }], 520, { delay: added++ * 50 });
         } else if (shift || old.left !== now.left || old.top !== now.top || old.width !== now.width || old.height !== now.height) {
            const cut = `inset(0 ${Math.max(0, now.width - old.width)}px ${Math.max(0, now.height - old.height)}px 0 round 12px)`;
            move(element, [{ transform: `translate(${old.left + shift - now.left}px, ${old.top - now.top}px)`, clipPath: cut }, { transform: 'none', clipPath: 'inset(0 0 0 0 round 12px)' }], time);
         }
      }
      for (const [id, old] of before.visible ? before.rects : []) {
         if (rects.has(id)) continue;
         // The tile that left fades from where it was. VI: Ô vừa rời đi mờ dần tại chỗ cũ.
         const ghost = document.createElement('div');
         ghost.className = 'tile pointer-events-none absolute';
         Object.assign(ghost.style, Object.fromEntries(Object.entries(style(old)).map(([key, value]) => [key, `${value}px`])));
         // One put on the shelf goes down to its place there. VI: Ô được cất vào khay thì bay xuống chỗ của nó ở đó.
         const chip = document.querySelector(`[data-shelved="${id}"]`)?.getBoundingClientRect();
         const base = board.current!.getBoundingClientRect();
         const gone = chip ? `translate(${chip.left - base.left - old.left}px, ${chip.top - base.top - old.top}px) scale(${chip.width / old.width}, ${chip.height / old.height})` : 'scale(0.94)';
         if (chip) Object.assign(ghost.style, { transformOrigin: 'top left', zIndex: 9 });
         const fading = move(ghost, [{ opacity: 1, transform: 'none' }, { opacity: chip ? 0.4 : 0, transform: gone }], chip ? 300 : 200, { easing: chip ? 'cubic-bezier(0.3, 0, 0.2, 1)' : 'ease-in', fill: 'forwards' });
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

   // A tile taken by its bar: a label follows the pointer and the place it would take is marked; Escape puts it back.
   // VI: Ô được cầm bằng thanh của nó: một nhãn đi theo con trỏ và chỗ nó sẽ chiếm được đánh dấu; Escape thì trả về.
   const [held, setHeld] = useState<{ id: string; part?: Rect }>();
   const label = useRef<HTMLDivElement>(null);
   const take = (event: PointerEvent) => {
      const target = event.target as Element;
      if (event.button || rects.size < 2 || !target.closest('[data-tile-bar], [data-tile-grip]') || target.closest('button, input, textarea, a, [role=menu]')) return;
      const id = target.closest<HTMLElement>('[data-tile]')!.dataset.tile!;
      const base = board.current!.getBoundingClientRect();
      const [startX, startY] = [event.clientX, event.clientY];
      let drop: { to: string } & ReturnType<typeof dropAt> | undefined;
      let moving = false;
      const moved = (at: PointerEvent) => {
         if (!moving && Math.hypot(at.clientX - startX, at.clientY - startY) < 6) return;
         if (!moving) document.body.classList.add('moving');
         moving = true;
         const [x, y] = [at.clientX - base.left, at.clientY - base.top];
         const over = [...rects].find(([to, { left, top, width, height }]) => to !== id && x >= left && y >= top && x <= left + width && y <= top + height);
         const next = over && { to: over[0], ...dropAt(over[1], x, y) };
         if (!label.current || next?.to !== drop?.to || next?.side !== drop?.side) flushSync(() => setHeld({ id, part: next?.part }));
         drop = next;
         label.current!.style.transform = `translate(${x + 12}px, ${y + 12}px)`;
      };
      const done = (dropped?: typeof drop) => {
         stop.abort();
         document.body.classList.remove('moving');
         setHeld(undefined);
         if (dropped) moveTile(worktreeId, id, dropped.to, dropped.side);
      };
      const stop = new AbortController();
      const { signal } = stop;
      addEventListener('pointermove', moved, { signal });
      addEventListener('pointerup', () => done(drop), { signal });
      for (const name of ['pointercancel', 'blur'] as const) addEventListener(name, () => done(), { signal });
      addEventListener('keydown', (key) => {
         if (key.key !== 'Escape' || !moving) return;
         key.preventDefault();
         key.stopPropagation();
         done();
      }, { signal, capture: true });
   };
   // Heard on the element itself: a pane is a portal, whose React events go to where it was made (Panes.tsx) and not here.
   // VI: Nghe ngay trên phần tử: pane là portal, sự kiện React của nó đi về nơi tạo ra nó (Panes.tsx) chứ không tới đây.
   const taking = useRef(take);
   taking.current = take;
   useEffect(() => {
      const on = (event: PointerEvent) => taking.current(event);
      const element = board.current!;
      element.addEventListener('pointerdown', on);
      return () => element.removeEventListener('pointerdown', on);
   }, []);
   // The tile the pointer is in shows its buttons. Not `:hover`: when a menu or dialog closes under the pointer, Chromium takes that from
   // everything around it, until the pointer has left the tile and come back.
   // VI: Ô có con trỏ thì hiện các nút của nó. Không dùng `:hover`: khi một menu hay hộp thoại đóng ngay dưới con trỏ, Chromium bỏ trạng
   // VI: thái đó khỏi mọi thứ bao quanh, cho tới khi con trỏ rời ô rồi quay lại.
   const [pointed, setPointed] = useState<string>();
   useEffect(() => {
      if (!visible) return;
      // At once: the buttons move those beside them, and a press can follow right after. VI: Ngay lập tức: các nút này đẩy những nút bên cạnh, và cú bấm có thể tới liền sau đó.
      const over = ({ target }: Event) => flushSync(() => setPointed((target as Element).closest<HTMLElement>('[data-tile]')?.dataset.tile));
      const gone = () => setPointed(undefined);
      // Moving counts too: a page told by mistake that the pointer left hears no `pointerover` until it meets another element, and
      // the buttons would stay away under a moving pointer.
      // VI: Di chuyển cũng tính: khi trang bị báo nhầm là con trỏ đã rời đi, nó không nhận `pointerover` cho tới khi con trỏ gặp phần tử
      // VI: khác, và các nút sẽ không hiện dù con trỏ đang di chuyển.
      for (const name of ['pointerover', 'pointermove']) addEventListener(name, over);
      document.documentElement.addEventListener('pointerleave', gone);
      return () => {
         for (const name of ['pointerover', 'pointermove']) removeEventListener(name, over);
         document.documentElement.removeEventListener('pointerleave', gone);
      };
   }, [visible]);
   const only = !!tiles && leaves(tiles.root).length === 1;
   const heldTab = held && tabs?.find(({ id }) => id === held.id);
   return (
      <div ref={board} data-tiles className="absolute inset-0" style={{ visibility: visible ? 'visible' : 'hidden' }}>
         {order.current.map((id) => (
            <Tile key={id} id={id} worktreeId={worktreeId} tab={tabs?.find((tab) => tab.id === id)} rect={rects.get(id)!} visible={visible} front={id === tiles?.active} only={only} held={held?.id === id} pointed={pointed === id} />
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
         {front && !only && <div aria-hidden data-tile-ring data-dragging={dragging || undefined} className="tile-ring pointer-events-none absolute top-0 left-0" style={{ transform: `translate(${front.left}px, ${front.top}px)`, width: front.width, height: front.height }} />}
         {held?.part && <div aria-hidden data-drop className="pointer-events-none absolute z-[8] rounded-xl bg-hot/16 shadow-[inset_0_0_0_2px_var(--hot)] transition-all duration-120 motion-reduce:transition-none" style={style(held.part)} />}
         {held && (
            <div ref={label} aria-hidden className="pointer-events-none absolute top-0 left-0 z-40 rounded-lg border border-border bg-popover px-3 py-2 text-[13px] font-medium shadow-floating">
               {heldTab ? <Name tab={heldTab} /> : say({ vi: 'Ô trống', en: 'Empty tile' })}
            </div>
         )}
      </div>
   );
}

function Tile({ id, worktreeId, tab, rect, visible, front, only, held, pointed }: { id: string; worktreeId: string; tab?: Tab; rect: Rect; visible: boolean; front: boolean; only: boolean; held: boolean; pointed: boolean }) {
   const say = useSay();
   const finding = useApp((state) => state.finding?.tabId === id);
   // The corner has its pane now (Corner.tsx). VI: Góc đang giữ pane của nó (Corner.tsx).
   const away = useApp((state) => cornered(state)?.id === id);
   const unseen = useInbox((inbox) => visible && inbox.results.some(({ tabId, read }) => tabId === id && !read));
   // A chat's own card glows; a terminal has none, so its tile does. VI: Chat có thẻ hỏi riêng để phát sáng; terminal thì không, nên cả ô phát sáng.
   const asks = useApp((state) => tab?.contentType === 'terminal' && !!state.agentStatus[`${id}:main`] && needsYou(state.agentStatus[`${id}:main`]!));
   const together = useApp((state) => state.together?.place === worktreeId);
   const typed = useApp((state) => state.together?.ids.includes(id));
   useEffect(() => {
      if (unseen) markTabRead(id);
   }, [id, unseen]);
   return (
      <section
         data-tile={id}
         data-tab-kind={tab?.contentType}
         data-front={front || undefined}
         data-ask={asks || undefined}
         data-typed={typed || undefined}
         data-held={held || undefined}
         data-pointed={pointed || undefined}
         className="tile group/tile absolute"
         style={style(rect)}
         onPointerDown={() => !front && focusTile(worktreeId, id)}
      >
         {/* The tile's name for a screen reader. VI: Tên ô cho trình đọc màn hình. */}
         {tab && <h2 className="sr-only"><Name tab={tab} /></h2>}
         {tab && !away && <PaneSlot id={id} />}
         {tab?.contentType === 'terminal' && (
            <div className="absolute top-2 right-2 z-20 flex items-center gap-1.5">
               <div className="rounded-md bg-background opacity-0 transition-opacity group-data-pointed/tile:opacity-100 focus-within:opacity-100">
                  <TileButtons worktreeId={worktreeId} id={id} grip={!only} />
               </div>
               {together && <TypedMark id={id} />}
            </div>
         )}
         {isEmpty(id) && (
            <>
               {!only && (
                  <div className="absolute top-2 right-2 z-10">
                     <TileButtons worktreeId={worktreeId} id={id} grip />
                  </div>
               )}
               <Blocks worktreeId={worktreeId} tile={id} alone={only} />
            </>
         )}
         {visible && finding && <FindBox />}
         {!tab && !isEmpty(id) && <p className="p-4 text-muted-foreground">{say({ vi: 'Tab này đã đóng.', en: 'This tab is closed.' })}</p>}
      </section>
   );
}

const Name = ({ tab }: { tab: Tab }) => <>{useTabTitle(tab)}</>;
