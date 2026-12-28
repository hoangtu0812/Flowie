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
import { come, move, still, TIMES } from './motion';
import { copyOf, PaneSlot } from './Panes';
import { Blocks } from './Blocks';
import { tabsByDesk } from './desk-of';
import { cornered, twoIn, useApp, useSay } from './store';
import { TileButtons, useTabTitle } from './Tile';
import { Light } from './ui';
import { dropAt, GAPS, isEmpty, leaves, placed, type Rect } from './tiles';

const style = ({ left, top, width, height }: Rect) => ({ left, top, width, height });
const chipOf = (id: string) => document.querySelector(`[data-shelved="${id}"]`)?.getBoundingClientRect();
// How far a tile's shadow reaches, in pixels. VI: Bóng của ô lan xa bao nhiêu, tính bằng pixel.
const SHADOW = 60;
// What puts the lists in a copy where they were scrolled to, once it is on the page. VI: Đưa các danh sách trong bản sao về đúng chỗ đang cuộn, khi nó đã ở trên trang.
const putBack = new WeakMap<HTMLElement, () => void>();

export function TileBoard({ worktreeId, visible }: { worktreeId: string; visible: boolean }) {
   const say = useSay();
   const tiles = useApp((state) => state.tiles[worktreeId]);
   const tabs = useApp((state) => tabsByDesk(state)[worktreeId]);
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
   const layout = useApp((state) => state.layout);
   if (visible && size.width) Object.assign(room, { box, gap: GAPS[layout] });
   // A window made narrow shows one tile only. VI: Cửa sổ bị thu hẹp chỉ hiện một ô.
   useEffect(() => stopTogether(), [size.width]);
   // A window too narrow for two tiles shows the one in front. VI: Cửa sổ quá hẹp cho hai ô thì chỉ hiện ô ở trước.
   const alone = tiles && (tiles.zoom || size.width < twoIn({ layout }));
   const { tiles: rects, seams } = !tiles || !size.width ? { tiles: new Map<string, Rect>(), seams: [] } : alone ? { tiles: new Map([[tiles.active, box]]), seams: [] } : placed(tiles.root, box, GAPS[layout]);
   const front = tiles && rects.get(tiles.active);
   // The elements keep their order while tiles change places: moving one in the page would lose its focus and scroll places.
   // VI: Các phần tử giữ thứ tự khi ô đổi chỗ: dời một phần tử trong trang sẽ mất focus và vị trí cuộn của nó.
   const order = useRef<string[]>([]);
   order.current = order.current.filter((id) => rects.has(id));
   [...rects.keys()].forEach((id, index, all) => {
      if (!order.current.includes(id)) order.current.splice(index ? order.current.indexOf(all[index - 1]!) + 1 : 0, 0, id);
   });

   // The places on the shelf that tabs left for a tile, read while they are still on the page. VI: Chỗ trên khay mà các tab vừa rời để vào ô, đọc khi chúng còn trên trang.
   const chips = useRef(new Map<string, DOMRect>());
   const pictures = useRef(new Map<string, HTMLElement>());
   const last = useRef({ rects, size, visible: false, left: 0, top: 0, around: '', alone, layout });
   if (visible && last.current.visible) {
      for (const id of rects.keys()) {
         const chip = last.current.rects.has(id) ? undefined : chipOf(id);
         if (chip) chips.current.set(id, chip);
      }
   }

   // Every tile is laid out in its new place at once and only its picture travels, so a terminal is resized one time.
   // VI: Mỗi ô được đặt ngay vào chỗ mới và chỉ hình của nó di chuyển, nên terminal chỉ đổi cỡ một lần.
   // The same when a column beside the tiles comes or goes: the whole board shifts, and they travel from where they stood in the
   // window, as long as the desks above do (TopBar). VI: Khi cột bên cạnh hiện hay ẩn cũng vậy: cả bảng dời đi, và các ô trượt từ chỗ
   // VI: cũ của chúng trong cửa sổ, lâu bằng các bàn phía trên (TopBar).
   useLayoutEffect(() => {
      // The first chip of the shelf takes room from the tiles: laid out again before anything moves. VI: Tab đầu tiên của khay lấy bớt chỗ của các ô: xếp lại trước khi có gì chuyển động.
      const { clientWidth: width, clientHeight: height } = board.current!;
      if (visible && size.width && (width !== size.width || height !== size.height)) return setSize({ width, height });
      const before = last.current;
      const [grown, drawn] = [new Map(chips.current), new Map(pictures.current)];
      chips.current.clear();
      pictures.current.clear();
      const resized = before.size.width !== size.width || before.size.height !== size.height;
      const around = `${innerWidth} ${innerHeight}`;
      // Kept until the new size is known: a column that goes is drawn first, with the tiles as they were.
      // VI: Giữ tới khi biết kích thước mới: việc ẩn cột được vẽ trước, khi các ô vẫn như cũ.
      // Another look of the window moves the whole board, both ways. VI: Đổi kiểu của cửa sổ thì cả bảng dời đi, theo cả hai chiều.
      const restyled = before.layout !== layout;
      const { left, top } = resized || restyled || !before.visible ? board.current!.getBoundingClientRect() : before;
      last.current = { rects, size, visible, left, top, around, alone, layout };
      const ring = board.current!.querySelector<HTMLElement>('[data-tile-ring]');
      if (ring) ring.style.transitionDelay = '';
      if (!visible || dragging || !size.width) return;
      if (resized && before.size.width && before.around !== around) return;
      const beside = !restyled && resized && before.around === around && before.size.width !== size.width;
      const shift = beside || restyled ? before.left - left : 0;
      const drop = restyled ? before.top - top : 0;
      // A tile zoomed over the others, or back among them: they stay as they are under it. VI: Ô được phóng to đè lên các ô khác, hoặc thu lại: các ô kia vẫn nằm yên bên dưới.
      const covers = before.visible && before.alone !== alone;

      // First the tile that goes, then the others take its room. VI: Ô rời đi trước, rồi các ô khác mới lấy chỗ của nó.
      let wait = 0;
      for (const [id, old] of before.visible ? before.rects : []) {
         if (rects.has(id) || still()) continue;
         const ghost = drawn.get(id) ?? Object.assign(document.createElement('div'), { className: 'tile absolute' });
         Object.assign(ghost.style, Object.fromEntries(Object.entries(style(old)).map(([key, value]) => [key, `${value}px`])));
         Object.assign(ghost, { inert: true, ariaHidden: 'true' });
         ghost.dataset.ghost = '';
         board.current!.prepend(ghost);
         putBack.get(ghost)?.();
         const chip = chipOf(id);
         const base = board.current!.getBoundingClientRect();
         let leaving;
         if (chip) {
            const there = `translate(${chip.left - base.left - old.left}px, ${chip.top - base.top - old.top}px) scale(${chip.width / old.width}, ${chip.height / old.height})`;
            ghost.style.zIndex = '9';
            leaving = move(ghost, [{ transformOrigin: '0 0', transform: 'none', opacity: 1 }, { transformOrigin: '0 0', transform: there, opacity: 0.2 }], TIMES.shelve, { easing: 'cubic-bezier(0.4, 0, 0.2, 1)', fill: 'forwards' });
            wait = TIMES.shelve;
         } else if (covers && tiles && leaves(tiles.root).includes(id)) leaving = move(ghost, [{ opacity: 1 }, { opacity: 1 }], TIMES.slide);
         else {
            leaving = move(ghost, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(0.95)' }], TIMES.go, { easing: 'ease-in', fill: 'forwards' });
            wait ||= TIMES.go;
         }
         leaving!.onfinish = () => ghost.remove();
      }

      if (ring) ring.style.transitionDelay = `${wait}ms`;
      const [was, is] = [before.rects.get(tiles?.active ?? ''), rects.get(tiles?.active ?? '')];
      if (beside && was && is) move(ring, [{ transform: `translate(${was.left + shift}px, ${was.top}px)` }, { transform: `translate(${is.left}px, ${is.top}px)` }], 400);
      if (restyled && was && is) move(ring, [{ transform: `translate(${was.left + shift}px, ${was.top + drop}px)`, width: `${was.width}px`, height: `${was.height}px` }, { transform: `translate(${is.left}px, ${is.top}px)`, width: `${is.width}px`, height: `${is.height}px` }], TIMES.slide);
      let added = 0;
      const corner = layout === 'joined' ? 0 : 12;
      for (const [id, now] of rects) {
         const element = board.current!.querySelector(`[data-tile="${id}"]`);
         const old = before.visible ? before.rects.get(id) : undefined;
         const chip = grown.get(id);
         if (!old && chip) {
            const base = board.current!.getBoundingClientRect();
            const from = `translate(${chip.left - base.left - now.left}px, ${chip.top - base.top - now.top}px) scale(${chip.width / now.width}, ${chip.height / now.height})`;
            move(element, [{ transformOrigin: '0 0', transform: from, opacity: 0.3, zIndex: 9 }, { transformOrigin: '0 0', transform: 'none', opacity: 1, zIndex: 9 }], TIMES.unshelve);
         } else if (!old) {
            if (!covers) come(element, 10, added++ * 50);
         } else if (shift || drop || old.left !== now.left || old.top !== now.top || old.width !== now.width || old.height !== now.height) {
            // Cut only where it grows, so its shadow is there all the way. VI: Chỉ cắt ở phía nó to ra, để bóng của nó luôn hiện suốt đường đi.
            const cut = (one: number) => `${one > 0 ? one : -SHADOW}px`;
            const clipPath = `inset(-${SHADOW}px ${cut(now.width - old.width)} ${cut(now.height - old.height)} -${SHADOW}px round ${corner}px)`;
            move(element, [{ transform: `translate(${old.left + shift - now.left}px, ${old.top + drop - now.top}px)`, clipPath }, { transform: 'none', clipPath: `inset(-${SHADOW}px round ${corner}px)` }], beside ? 400 : TIMES.slide, { delay: wait });
         }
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
      // Where a bar moves the window (the Dock look) the system takes the pointer from the page, which is told that it left: the tile it
      // is still over keeps its buttons, or they would be gone on the way to them.
      // VI: Ở chỗ thanh của ô dời được cửa sổ (kiểu Dock), hệ điều hành lấy con trỏ khỏi trang và trang được báo là nó đã rời đi: ô mà con
      // VI: trỏ vẫn đang ở trên thì giữ các nút, nếu không chúng sẽ biến mất trên đường tới đó.
      const gone = ({ clientX, clientY }: PointerEvent) => setPointed(document.elementFromPoint(clientX, clientY)?.closest<HTMLElement>('[data-tile]')?.dataset.tile);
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
   // Which edges of the board a tile lies at: in the Dock look the top ones carry the window's buttons and move it (styles.css).
   // VI: Ô nằm ở những cạnh nào của bảng: ở kiểu Dock, các ô trên cùng mang nút cửa sổ và dời được cửa sổ (styles.css).
   const edges = ({ left, top, width }: Rect) => (layout === 'dock' && visible && !top ? `top${left ? '' : ' left'}${left + width >= size.width - 1 ? ' right' : ''}` : undefined);
   const heldTab = held && tabs?.find(({ id }) => id === held.id);
   return (
      <div ref={board} data-tiles data-zoomed={tiles?.zoom || undefined} className="absolute inset-0" style={{ visibility: visible ? 'visible' : 'hidden' }}>
         {order.current.map((id) => (
            <Tile key={id} id={id} worktreeId={worktreeId} tab={tabs?.find((tab) => tab.id === id)} rect={rects.get(id)!} edges={edges(rects.get(id)!)} visible={visible} front={id === tiles?.active} only={only} pictures={pictures.current} held={held?.id === id} pointed={pointed === id} />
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
                  // A seam of one pixel is taken by a wider part around it. VI: Đường ranh một pixel thì cầm được ở một phần rộng hơn quanh nó.
                  style={style(layout !== 'joined' ? at : row ? { ...at, left: at.left - 3, width: 7 } : { ...at, top: at.top - 3, height: 7 })}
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

function Tile({ id, worktreeId, tab, rect, edges, visible, front, only, pictures, held, pointed }: { id: string; worktreeId: string; tab?: Tab; rect: Rect; edges?: string; visible: boolean; front: boolean; only: boolean; pictures: Map<string, HTMLElement>; held: boolean; pointed: boolean }) {
   const say = useSay();
   const box = useRef<HTMLElement>(null);
   // As it goes, a still copy of it is left for the board to move away: its pane is parked or closed by then.
   // VI: Khi ô rời đi, một bản sao tĩnh được để lại cho bảng đưa đi: lúc đó pane của nó đã được cất hoặc đã đóng.
   useLayoutEffect(() => {
      const section = box.current!;
      return () => {
         if (still() || !section.checkVisibility({ visibilityProperty: true })) return;
         const copy = copyOf(section);
         if (!copy) return;
         const parts = [...section.querySelectorAll('[data-pane] *')];
         const scrolled = parts.flatMap((one, index) => (one.scrollTop || one.scrollLeft ? [[index, one.scrollTop, one.scrollLeft] as const] : []));
         const copied = [...copy.querySelectorAll('[data-pane] *')];
         if (copied.length === parts.length) putBack.set(copy, () => scrolled.forEach(([index, top, left]) => copied[index]!.scrollTo({ top, left, behavior: 'instant' })));
         for (const name of ['data-tile', 'data-tab-kind', 'data-ask', 'data-held', 'data-pointed']) copy.removeAttribute(name);
         pictures.set(id, copy);
      };
   }, [id, pictures]);
   const finding = useApp((state) => state.finding?.tabId === id);
   // The corner has its pane now (Corner.tsx). VI: Góc đang giữ pane của nó (Corner.tsx).
   const away = useApp((state) => cornered(state)?.id === id);
   const unseen = useInbox((inbox) => visible && inbox.results.some(({ tabId, read }) => tabId === id && !read));
   // A chat's own card glows, which is enough while its tile is in front; a terminal has none.
   // VI: Chat có thẻ hỏi riêng để phát sáng, vậy là đủ khi ô của nó đang ở trước; terminal thì không có thẻ.
   const asks = useApp((state) => (tab?.contentType === 'terminal' || (tab?.contentType === 'agent-session' && !front)) && !!state.agentStatus[`${id}:main`] && needsYou(state.agentStatus[`${id}:main`]!));
   const typed = useApp((state) => state.together?.ids.includes(id));
   useEffect(() => {
      if (unseen) markTabRead(id);
   }, [id, unseen]);
   return (
      <section
         ref={box}
         data-tile={id}
         data-tab-kind={tab?.contentType}
         data-edge={edges}
         data-front={front || undefined}
         data-ask={asks || undefined}
         data-typed={typed || undefined}
         data-held={held || undefined}
         data-pointed={pointed || undefined}
         className="tile group/tile absolute"
         style={style(rect)}
         onPointerDown={() => !front && focusTile(worktreeId, id)}
      >
         {asks && <Light />}
         {/* The tile's name for a screen reader. VI: Tên ô cho trình đọc màn hình. */}
         {tab && <h2 className="sr-only"><Name tab={tab} /></h2>}
         {tab && !away && <PaneSlot id={id} />}
         {isEmpty(id) && (
            <>
               {edges && <div data-drag className="absolute inset-x-0 top-0 h-9" />}
               {!only && (
                  <div data-empty-buttons className="absolute top-2 right-2 z-10">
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
