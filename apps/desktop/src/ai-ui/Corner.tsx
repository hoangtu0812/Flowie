// One running agent or terminal kept in a corner, over its own desk and every other desk or page (DTD-2112), after Tern. It is
// the same pane as in its tile, moved here and back (Panes.tsx), so nothing starts again and it can be read and typed into. It
// never takes the keys by itself.
// VI: Một agent hoặc terminal đang chạy được giữ ở góc, trên bàn của nó và mọi bàn hay trang khác (DTD-2112), theo Tern. Đó là chính
// VI: pane trong ô của nó, dời sang đây rồi dời về (Panes.tsx), nên không gì phải chạy lại, và đọc hay gõ vào đều được. Nó không bao
// VI: giờ tự giành bàn phím.
import { ArrowUpRight, Move, X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { DESK, type Tab } from '../ai/types';
import { goTo, useShelved, useStates } from './Desks';
import { markTabRead, needsYou, useInbox } from './inbox';
import { move } from './motion';
import { PaneSlot } from './Panes';
import { cornered, keysToFront, placeOf, useApp, useSay, worktreeById } from './store';
import { CORNER, CORNER_KEYS, TabIcon, useTabName } from './Tile';
import { leaveCorner } from './tile-actions';
import { cn, IconButton, Light, StatusGlyph } from './ui';

export function Corner() {
   const tab = useApp(cornered);
   return tab ? <Kept key={tab.id} tab={tab} /> : null;
}

const place = (top: boolean, left: boolean) => useApp.setState(({ corner }) => (corner ? { corner: { ...corner, top, left } } : {}));

function Kept({ tab }: { tab: Tab }) {
   const say = useSay();
   const { top = false, left = false } = useApp((state) => state.corner) ?? {};
   const title = useTabName(tab);
   const state = useStates()(tab);
   // Over the shelf, which stays free to press. VI: Nằm trên khay, để khay vẫn bấm được.
   const shelf = useShelved(useApp(placeOf)).length > 0;
   const docked = useApp(({ layout }) => layout === 'dock');
   const raised = useApp(({ view }) => view === 'workspace') && shelf && !docked;
   const asks = useApp(({ agentStatus }) => tab.contentType === 'terminal' && !!agentStatus[`${tab.id}:main`] && needsYou(agentStatus[`${tab.id}:main`]!));
   const unseen = useInbox((inbox) => inbox.results.some(({ tabId, read }) => tabId === tab.id && !read));
   useEffect(() => {
      if (unseen) markTabRead(tab.id);
   }, [tab.id, unseen]);
   const worktree = worktreeById(tab.worktreeId);
   const desk = worktree ? worktree.displayName || worktree.name : tab.worktreeId === DESK ? say({ vi: 'Bàn chung', en: 'Shared desk' }) : '';
   const box = useRef<HTMLElement>(null);
   useEffect(() => {
      // Its pane came from a tile with the keys in it: they go to the tile now in front. VI: Pane của nó vừa rời một ô đang giữ bàn phím: phím chuyển cho ô nay đang ở trước.
      if (box.current!.contains(document.activeElement)) keysToFront(document.activeElement as HTMLElement);
      move(box.current, [{ opacity: 0, transform: 'translateY(14px) scale(0.94)' }, { opacity: 1, transform: 'none' }], 420);
      // It has the keys only while something in it does. VI: Nó chỉ nhận phím khi có thứ bên trong đang giữ bàn phím.
      const keys = ({ target }: Event) => {
         const front = box.current!.contains(target as Node);
         useApp.setState(({ corner }) => (corner && !!corner.front !== front ? { corner: { ...corner, front } } : {}));
      };
      addEventListener('focusin', keys);
      return () => {
         removeEventListener('focusin', keys);
         useApp.setState(({ corner }) => (corner?.front ? { corner: { ...corner, front: false } } : {}));
      };
   }, []);

   // To another corner: it slides there from where it is. VI: Sang góc khác: nó trượt tới đó từ chỗ đang đứng.
   const from = useRef<DOMRect>(undefined);
   useEffect(() => {
      const [old, now] = [from.current, box.current!.getBoundingClientRect()];
      from.current = undefined;
      if (old) move(box.current, [{ transform: `translate(${old.left - now.left}px, ${old.top - now.top}px)` }, { transform: 'none' }], 420);
   }, [top, left]);
   const next = () => {
      from.current = box.current!.getBoundingClientRect();
      // Round the window: bottom right, bottom left, top left, top right. VI: Đi vòng cửa sổ: dưới phải, dưới trái, trên trái, trên phải.
      place(left, !top);
   };
   const drag = (event: React.PointerEvent) => {
      if (event.button || (event.target as Element).closest('[data-corner-buttons]')) return;
      const element = box.current!;
      const stop = new AbortController();
      let moved = false;
      const swallow = (click: Event) => moved && (click.stopPropagation(), click.preventDefault());
      addEventListener('click', swallow, true);
      const done = (at?: PointerEvent) => {
         stop.abort();
         // The end of a drag is no press on the name; the click comes in the same turn. VI: Thả tay sau khi kéo không phải là bấm vào tên; sự kiện click tới ngay trong cùng lượt.
         setTimeout(() => removeEventListener('click', swallow, true));
         document.body.classList.remove('moving');
         if (!moved) return;
         const [here, around] = [element.getBoundingClientRect(), element.parentElement!.getBoundingClientRect()];
         element.style.transform = '';
         const [toTop, toLeft] = at ? [here.top + here.height / 2 < around.top + around.height / 2, here.left + here.width / 2 < around.left + around.width / 2] : [top, left];
         from.current = here;
         if (toTop !== top || toLeft !== left) return place(toTop, toLeft);
         from.current = undefined;
         const home = element.getBoundingClientRect();
         move(element, [{ transform: `translate(${here.left - home.left}px, ${here.top - home.top}px)` }, { transform: 'none' }], 420);
      };
      const { signal } = stop;
      addEventListener('pointermove', (at) => {
         const [x, y] = [at.clientX - event.clientX, at.clientY - event.clientY];
         if (!moved && Math.hypot(x, y) < 6) return;
         moved = true;
         document.body.classList.add('moving');
         element.style.transform = `translate(${x}px, ${y}px)`;
      }, { signal });
      addEventListener('pointerup', done, { signal });
      for (const name of ['pointercancel', 'blur'] as const) addEventListener(name, () => done(), { signal });
   };
   const go = () => (leaveCorner(), goTo(tab.worktreeId, tab));
   return (
      <section
         ref={box}
         aria-label={say({ vi: `Giữ ở góc: ${title}`, en: `In the corner: ${title}` })}
         data-corner={`${top ? 'top' : 'bottom'}-${left ? 'left' : 'right'}`}
         data-ask={asks || undefined}
         className={cn('tile absolute z-30 flex h-[300px] max-h-[55%] w-[440px] max-w-[calc(100%-24px)] flex-col', top ? (docked ? 'top-[58px]' : 'top-3') : raised ? 'bottom-[54px]' : 'bottom-3', left ? 'left-3' : 'right-3')}
      >
         {asks && <Light />}
         <div onPointerDown={drag} className="flex h-9 shrink-0 cursor-grab touch-none items-center gap-2 border-b border-border pr-1.5 pl-3 text-[13px]">
            <TabIcon tab={tab} />
            <button type="button" onClick={go} title={say({ vi: 'Tới bàn của nó', en: 'Go to its desk' })} className="flex min-w-0 items-baseline gap-2 rounded text-left hover:text-hot">
               <strong className="min-w-0 truncate font-medium">{title}</strong>
               <span className="max-w-[140px] shrink-0 truncate text-xs text-muted-foreground">{desk}</span>
            </button>
            {state && <StatusGlyph state={state} />}
            <span className="flex-1" />
            <span data-corner-buttons className="flex shrink-0 items-center">
               <IconButton label={say({ vi: 'Sang góc khác', en: 'Move to the next corner' })} className="size-6" onClick={next}><Move /></IconButton>
               <IconButton label={say({ vi: 'Tới bàn của nó', en: 'Go to its desk' })} className="size-6" onClick={go}><ArrowUpRight /></IconButton>
               <IconButton label={`${say(CORNER.leave)} (${CORNER_KEYS})`} className="size-6" onClick={leaveCorner}><X /></IconButton>
            </span>
         </div>
         <div className="relative min-h-0 flex-1"><PaneSlot id={tab.id} /></div>
      </section>
   );
}
