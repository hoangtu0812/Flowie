// The marks on a chat's scrollbar (DTD-2268), as in the approved prototype: one for each message the person sent, where it lies in
// the whole chat. They take the scrollbar's place, so they also show what part is in view, turn a page and are dragged. They read
// the turns from the page: `[data-turn]` holds one turn, `[data-said]` one message.
// VI: Các vạch trên thanh cuộn của chat (DTD-2268), đúng bản mẫu đã duyệt: mỗi tin người dùng gửi một vạch, ở đúng chỗ của tin trong
// VI: cả cuộc chat. Chúng thay thanh cuộn, nên cũng cho thấy phần đang xem, lật được một màn và kéo được. Chúng đọc các lượt từ
// VI: trang: `[data-turn]` là một lượt, `[data-said]` là một tin.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { splitNotes } from '../../ai/page-notes';
import type { ChatRecord } from '../../ai/types';
import { move, still } from '../motion';
import { useSay } from '../store';
import { cn, Leave } from '../ui';

type Sent = Extract<ChatRecord, { kind: 'user' }>;
// A message in the chat: where it starts, and where its middle is on the marks. VI: Một tin trong chat: nó bắt đầu ở đâu, và giữa tin nằm ở đâu trên dải vạch.
type Spot = { id: string; top: number; y: number };
// `n` messages from the one at `from` share it. VI: `n` tin kể từ tin thứ `from` dùng chung nó.
type Mark = { from: number; y: number; n: number };

// Messages closer than this share one mark; a press this near a mark is for it. VI: Các tin gần hơn mức này dùng chung một vạch; bấm cách vạch chừng này là bấm vào nó.
const GAP = 4;
const REACH = 9;
// Above a message that was gone to. VI: Khoảng trống phía trên tin vừa nhảy tới.
const ABOVE = 16;
// How long a frame may spend on turns not measured yet, and how long a new width has to last. VI: Mỗi khung hình được dành bao lâu cho các lượt chưa đo, và bề rộng mới phải giữ nguyên bao lâu.
const SHARE = 8;
const SETTLED = 150;
// How often a turn out of view is measured again at one width, when it does not stand at the height it was measured at.
// VI: Một lượt ngoài khung nhìn được đo lại bao nhiêu lần ở cùng một bề rộng, khi nó không cao đúng bằng lúc đã đo.
const AGAIN = 3;

const clamp = (value: number, least: number, most: number) => Math.max(least, Math.min(most, value));
const textOf = (one?: Sent) => {
   if (!one) return '';
   const { text, attachments } = one;
   const parts = splitNotes(text);
   return (parts?.words || parts?.notes.join(' · ') || text || attachments?.map(({ name }) => name).join(', ') || '').trim();
};

export function SentMarks({ view, stuck, records, pane, visible, front, size }: {
   view: RefObject<HTMLDivElement | null>;
   // Whether the chat follows its newest words. VI: Chat có đang bám theo chữ mới nhất không.
   stuck: RefObject<boolean>;
   records: ChatRecord[];
   // The id of its tab. VI: Id tab của nó.
   pane: string;
   visible: boolean;
   // Alt + arrows are for the chat in front. VI: Alt + mũi tên dành cho chat ở phía trước.
   front: boolean;
   // The size of its text, which changes every height. VI: Cỡ chữ của chat, thứ làm mọi chiều cao đổi.
   size: number;
}) {
   const say = useSay();
   const sent = useMemo(() => new Map(records.flatMap((one) => (one.kind === 'user' ? [[one.id, one] as const] : []))), [records]);
   const rail = useRef<HTMLDivElement>(null);
   const lens = useRef<HTMLSpanElement>(null);
   const tip = useRef<HTMLDivElement>(null);
   const [{ spots, marks }, setPlaced] = useState<{ spots: Spot[]; marks: Mark[] }>({ spots: [], marks: [] });
   const [fits, setFits] = useState(true);
   const [now, setNow] = useState(-1);
   const [over, setOver] = useState(-1);
   const [held, setHeld] = useState(false);
   const placed = useRef(spots);
   const shown = useRef(visible);

   // A turn out of view has only a guess for its height until it is drawn once, and the marks after it would move when it is. So each
   // one is drawn for a frame, a few at a time, before the marks are placed; Chromium then keeps that height, and scrolling no longer
   // makes the chat jump either.
   // VI: Lượt ngoài khung nhìn chỉ có chiều cao ước lượng cho tới khi được vẽ một lần, và lúc đó các vạch phía sau sẽ dời đi. Vì vậy mỗi
   // VI: lượt được vẽ trong một khung hình, mỗi lần vài lượt, trước khi đặt vạch; Chromium nhớ chiều cao đó, nên cuộn cũng không còn
   // VI: làm chat nhảy.
   const turns = useRef<{ watch: () => void; measure: () => void }>(undefined);
   useLayoutEffect(() => {
      const box = view.current!;
      let known = new WeakMap<Element, { high: number; said: { id: string; top: number; middle: number }[] }>();
      let again = new WeakMap<Element, number>();
      let width = 0;
      let queued = 0;
      let later: ReturnType<typeof setTimeout> | undefined;
      let drawn: HTMLElement[] = [];
      const watched = new WeakSet<Element>();
      const all = () => [...box.querySelectorAll<HTMLElement>('[data-turn]')];
      const read = (turn: HTMLElement) =>
         known.set(turn, {
            high: turn.offsetHeight,
            said: [...turn.querySelectorAll<HTMLElement>('[data-said]')].map((one) => {
               const top = one.offsetTop - (one.offsetParent === turn ? 0 : turn.offsetTop);
               return { id: one.dataset.said!, top, middle: top + one.offsetHeight / 2 };
            }),
         });
      const look = () => {
         const high = rail.current!.clientHeight;
         const total = box.scrollHeight;
         setFits(total <= box.clientHeight + 4);
         const long = Math.max(26, (box.clientHeight / total) * high);
         const top = long > 26 ? (box.scrollTop / total) * high : ((box.scrollTop + box.clientHeight / 2) / total) * high - 13;
         Object.assign(lens.current!.style, { height: `${long}px`, transform: `translateY(${clamp(top, 0, high - long)}px)` });
         const line = box.scrollTop + Math.min(120, box.clientHeight * 0.3);
         const next = placed.current.findIndex((one) => one.top > line);
         setNow(next < 0 || box.scrollTop + box.clientHeight >= total - 4 ? placed.current.length - 1 : Math.max(0, next - 1));
      };
      const place = () => {
         const scale = rail.current!.clientHeight / box.scrollHeight;
         const spots = all().flatMap((turn) => known.get(turn)!.said.map(({ id, top, middle }) => ({ id, top: turn.offsetTop + top, y: (turn.offsetTop + middle) * scale })));
         const marks: Mark[] = [];
         spots.forEach(({ y }, index) => {
            const last = marks.at(-1);
            if (last && y - last.y < GAP) last.n++;
            else marks.push({ from: index, y, n: 1 });
         });
         placed.current = spots;
         setPlaced({ spots, marks });
         look();
      };
      const next = () => {
         queued = 0;
         // They were drawn in the frame that just ended, which is when their height is kept.
         // VI: Chúng đã được vẽ ở khung hình vừa xong, và chiều cao được nhớ lúc đó.
         for (const one of drawn) one.style.contentVisibility = '';
         drawn = [];
         if (!shown.current) return;
         const until = performance.now() + SHARE;
         for (const turn of all()) {
            if (known.has(turn)) continue;
            turn.style.contentVisibility = 'visible';
            read(turn);
            drawn.push(turn);
            if (performance.now() > until) break;
         }
         if (drawn.length) queued = requestAnimationFrame(next);
         else place();
      };
      const measure = () => {
         if (later || queued || !shown.current || !box.clientWidth) return;
         if (all().every((turn) => known.has(turn))) place();
         else queued = requestAnimationFrame(next);
      };
      const observer = new ResizeObserver((entries) => {
         if (!box.clientWidth) return;
         const wide = box.firstElementChild!.clientWidth;
         if (wide !== width) {
            // At another width every height is another. The marks stay where they are while the tile is being resized.
            // VI: Bề rộng khác thì mọi chiều cao đều khác. Các vạch đứng yên trong lúc ô đang được đổi cỡ.
            clearTimeout(later);
            later = width ? setTimeout(() => ((later = undefined), measure()), SETTLED) : undefined;
            width = wide;
            known = new WeakMap();
            again = new WeakMap();
         }
         for (const { target } of entries) {
            if (!(target instanceof HTMLElement) || target.dataset.turn === undefined) continue;
            if (target.firstElementChild?.checkVisibility({ contentVisibilityAuto: true }) ?? true) read(target);
            else {
               // Out of view it has to stand at the height it was measured at. One that never does is taken as it stands, with its
               // messages where they were last: measuring it for ever would keep the computer busy.
               // VI: Ngoài khung nhìn, nó phải cao đúng bằng lúc đã đo. Lượt không bao giờ như vậy thì được tính theo chiều cao hiện có, các
               // VI: tin của nó ở chỗ đo lần cuối: đo mãi sẽ làm máy bận không dứt.
               const was = known.get(target);
               if (!was || Math.abs(was.high - target.offsetHeight) <= 2) continue;
               const times = again.get(target) ?? 0;
               again.set(target, times + 1);
               if (times < AGAIN) known.delete(target);
               else was.high = target.offsetHeight;
            }
         }
         look();
         measure();
      });
      turns.current = {
         measure,
         watch: () => {
            for (const turn of all()) if (!watched.has(turn)) (watched.add(turn), observer.observe(turn));
         },
      };
      observer.observe(box);
      observer.observe(box.firstElementChild!);
      box.addEventListener('scroll', look, { passive: true });
      return () => {
         observer.disconnect();
         box.removeEventListener('scroll', look);
         clearTimeout(later);
         cancelAnimationFrame(queued);
         for (const one of drawn) one.style.contentVisibility = '';
      };
   }, [size]);
   useLayoutEffect(() => turns.current!.watch(), [records, size]);
   useEffect(() => {
      shown.current = visible;
      turns.current!.measure();
   }, [visible]);

   const moving = useRef(0);
   const halt = () => cancelAnimationFrame(moving.current);
   const goTo = (top: number, then?: () => void) => {
      halt();
      const box = view.current!;
      const end = clamp(top, 0, box.scrollHeight - box.clientHeight);
      stuck.current = end >= box.scrollHeight - box.clientHeight - 4;
      if (still()) {
         box.scrollTop = end;
         return then?.();
      }
      // A far jump starts near its end, so it does not race through hundreds of turns. VI: Nhảy xa thì bắt đầu gần đích, để không lướt vụt qua hàng trăm lượt.
      const far = Math.abs(end - box.scrollTop) > box.clientHeight * 2.5;
      const from = far ? end - Math.sign(end - box.scrollTop) * box.clientHeight * 1.2 : box.scrollTop;
      const began = performance.now();
      const step = (at: number) => {
         const part = clamp((at - began) / 380, 0, 1);
         box.scrollTop = from + (end - from) * (1 - (1 - part) ** 4);
         if (part < 1) moving.current = requestAnimationFrame(step);
         else then?.();
      };
      moving.current = requestAnimationFrame(step);
   };
   const jump = (index: number) => {
      const one = spots[index];
      if (!one) return;
      goTo(one.top - ABOVE, () => {
         const said = view.current?.querySelector<HTMLElement>(`[data-said="${CSS.escape(one.id)}"]`);
         if (!said) return;
         said.dataset.reached = '';
         setTimeout(() => delete said.dataset.reached, 1100);
         move(said, [{ transform: 'scale(1.02)' }, { transform: 'none' }], 420);
      });
   };
   // The person's own scrolling ends a jump under way. VI: Người dùng tự cuộn thì cú nhảy đang chạy dừng lại.
   useEffect(() => {
      const box = view.current!;
      box.addEventListener('wheel', halt, { passive: true });
      box.addEventListener('pointerdown', halt);
      return () => {
         halt();
         box.removeEventListener('wheel', halt);
         box.removeEventListener('pointerdown', halt);
      };
   }, []);

   // Alt + arrows: the message before or after the place being read; from inside a turn, first back to its own beginning.
   // VI: Alt + mũi tên: tin trước hoặc sau chỗ đang đọc; đang ở giữa một lượt thì trước hết về đầu lượt đó.
   useEffect(() => {
      if (!front || !visible || !spots.length || fits) return;
      const step = (event: KeyboardEvent) => {
         if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') || event.defaultPrevented) return;
         const typing = (event.target as Element).closest('input, textarea, select, [contenteditable], .xterm');
         if (document.querySelector('[aria-modal], [data-overview]') || (typing && !typing.closest(`[data-pane="${CSS.escape(pane)}"]`))) return;
         event.preventDefault();
         const box = view.current!;
         const most = box.scrollHeight - box.clientHeight;
         if (event.key === 'ArrowUp') return jump(Math.max(0, spots.findLastIndex(({ top }) => top - ABOVE < box.scrollTop - 8)));
         const next = spots.findIndex(({ top }) => top - ABOVE > box.scrollTop + 4);
         if (next < 0 || (spots[next]!.top - ABOVE > most + 2 && box.scrollTop >= most - 4)) goTo(most);
         else jump(next);
      };
      addEventListener('keydown', step);
      return () => removeEventListener('keydown', step);
   });

   const on = sent.size > 1 && !fits;
   const total = spots.length;
   const markAt = (index: number) => marks.findLastIndex(({ from }) => from <= index);
   const nearest = (clientY: number) => {
      const y = clientY - rail.current!.getBoundingClientRect().top;
      const best = spots.reduce((least, spot, index) => (least < 0 || Math.abs(spot.y - y) < Math.abs(spots[least]!.y - y) ? index : least), -1);
      return best >= 0 && Math.abs(spots[best]!.y - y) <= REACH ? best : -1;
   };
   const press = (event: React.PointerEvent) => {
      if (event.button) return;
      halt();
      const [box, track, part] = [view.current!, rail.current!, lens.current!.getBoundingClientRect()];
      const { clientY: from, pointerId } = event;
      const start = box.scrollTop;
      const scale = box.scrollHeight / track.clientHeight;
      const y = from - track.getBoundingClientRect().top;
      const inside = from >= part.top && from <= part.bottom;
      const index = nearest(from);
      let moved = false;
      track.setPointerCapture(pointerId);
      const drag = ({ clientY }: PointerEvent) => {
         if (!moved && Math.abs(clientY - from) < 4) return;
         if (!moved) {
            moved = true;
            setHeld(true);
            setOver(-1);
         }
         box.scrollTop = (inside ? start : y * scale - box.clientHeight / 2) + (clientY - from) * scale;
      };
      const stop = new AbortController();
      const end = (pressed: boolean) => {
         stop.abort();
         setHeld(false);
         if (moved || !pressed) return;
         if (index >= 0) jump(index);
         else if (!inside) goTo(box.scrollTop + (from < part.top ? -0.9 : 0.9) * box.clientHeight);
      };
      track.addEventListener('pointermove', drag, { signal: stop.signal });
      track.addEventListener('pointerup', () => end(true), { signal: stop.signal });
      track.addEventListener('pointercancel', () => end(false), { signal: stop.signal });
   };
   const keyed = (event: React.KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const at = over < 0 ? now : over;
      const to = { ArrowUp: at - 1, ArrowDown: at + 1, PageUp: at - 10, PageDown: at + 10, Home: 0, End: total - 1 }[event.key];
      if (to !== undefined) setOver(clamp(to, 0, total - 1));
      else if (event.key === 'Enter' || event.key === ' ') jump(at);
      else if (event.key === 'Escape') {
         setOver(-1);
         rail.current!.closest('[data-pane]')?.querySelector<HTMLElement>('[data-chat-input]')?.focus({ preventScroll: true });
      } else return;
      // Escape here leaves the marks; it does not stop the agent. VI: Escape ở đây là rời dải vạch, không dừng agent.
      event.preventDefault();
      event.stopPropagation();
   };

   // What is pointed at, by its middle and inside the tile. VI: Thứ đang được chỉ, căn theo giữa vạch và nằm trong ô.
   const pointed = spots[over];
   useLayoutEffect(() => {
      const one = tip.current;
      if (one && pointed) one.style.top = `${clamp(pointed.y + 6 - one.offsetHeight / 2, 4, one.parentElement!.clientHeight - one.offsetHeight - 4)}px`;
   });
   useLayoutEffect(() => void move(tip.current, [{ opacity: 0.4, transform: 'translateX(6px)' }, { opacity: 1, transform: 'none' }], 220), [!!pointed]);
   // Crowded marks list the messages around, so the right one can be told. VI: Chỗ vạch dày thì liệt kê các tin lân cận, để nhận ra đúng tin.
   const crowded = pointed && spots.filter(({ y }) => Math.abs(y - pointed.y) < 8).length > 2;
   const from = clamp(over - 2, 0, Math.max(0, total - 5));
   const said = (index: number) => textOf(sent.get(spots[index]?.id ?? ''));
   const at = over < 0 ? now : over;
   return (
      <>
         <div
            ref={rail}
            data-sent-marks
            role="slider"
            tabIndex={on ? 0 : -1}
            aria-orientation="vertical"
            aria-label={say({ vi: 'Các tin bạn đã gửi', en: 'Messages you sent' })}
            aria-valuemin={1}
            aria-valuemax={Math.max(1, total)}
            aria-valuenow={at + 1}
            aria-valuetext={`${say({ vi: `Tin ${at + 1} trên ${total}`, en: `Message ${at + 1} of ${total}` })}: ${said(at).slice(0, 120)}`}
            data-held={held || undefined}
            onPointerDown={press}
            onPointerMove={(event) => !held && setOver(nearest(event.clientY))}
            onPointerLeave={(event) => !event.currentTarget.matches(':focus-visible') && setOver(-1)}
            onFocus={(event) => event.currentTarget.matches(':focus-visible') && setOver(now)}
            onBlur={() => setOver(-1)}
            onKeyDown={keyed}
            className={cn('sent-marks', !on && 'invisible')}
         >
            <span ref={lens} />
            {marks.map(({ y, n }, index) => (
               <i key={index} data-now={index === markAt(now) || undefined} data-over={(over >= 0 && index === markAt(over)) || undefined} style={{ transform: `translateY(${y - 1}px)`, ['--long' as string]: `${Math.min(11, 6 + n)}px` }} />
            ))}
         </div>
         {on && pointed && (
            <div ref={tip} aria-hidden data-sent-tip className="glass pointer-events-none absolute right-7 z-20 w-[min(330px,calc(100%-44px))] rounded-xl border border-border px-3 py-2 text-[13px]">
               <div className="mb-0.5 flex gap-2 text-xs text-muted-foreground tabular-nums">
                  <span>{say({ vi: 'Tin', en: 'Message' })} {over + 1}/{total}</span>
                  <span>{new Date(sent.get(pointed.id)?.at ?? 0).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span>
               </div>
               {crowded ? (
                  spots.slice(from, from + 5).map(({ id }, index) => (
                     <div key={id} data-on={from + index === over || undefined} className="-mx-[7px] flex h-[26px] items-center gap-2 rounded-[7px] px-[7px] text-muted-foreground data-on:bg-foreground/10 data-on:text-foreground">
                        <span className="w-[26px] shrink-0 text-right font-mono text-[11px]">{from + index + 1}</span>
                        <span className="truncate">{said(from + index)}</span>
                     </div>
                  ))
               ) : (
                  <p className="line-clamp-3 wrap-anywhere">{said(over)}</p>
               )}
               <Leave />
            </div>
         )}
      </>
   );
}
