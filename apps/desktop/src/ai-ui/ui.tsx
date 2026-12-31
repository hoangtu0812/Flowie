// Small building blocks the whole window shares: icon buttons, status glyphs, agent logos, menus and dialogs.
// VI: Các khối nhỏ cả cửa sổ dùng chung: nút icon, dấu trạng thái, logo agent, menu và hộp thoại.
import { SantaHat } from '@flowie/themes/seasonal';
import clsx from 'clsx';
import { CircleCheck, CircleHelp, CircleX } from 'lucide-react';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { AgentId, AgentState } from '../ai/types';
import { AGENT_MARKS } from './agent-marks';
import { onBeat } from './beat';
import { leave } from './motion';
import { createPortal } from 'react-dom';
import { say, useApp } from './store';

export const cn = clsx;

export function IconButton({
   label,
   onClick,
   children,
   active,
   className,
   disabled,
   expanded,
   why,
}: {
   label: string;
   onClick?: (event: React.MouseEvent) => void;
   children: ReactNode;
   active?: boolean;
   className?: string;
   disabled?: boolean;
   // Set on a button that opens a menu: whether the menu is open. VI: Đặt cho nút mở menu: menu có đang mở không.
   expanded?: boolean;
   // Why it cannot be used here: it stays reachable, and says so when pointed at or reached with the keyboard.
   // VI: Vì sao không dùng được ở đây: nút vẫn tới được, và nói lý do khi trỏ vào hoặc tới bằng bàn phím.
   why?: string;
}) {
   const reason = useId();
   return (
      <button
         type="button"
         title={why ? undefined : label}
         aria-label={label}
         aria-disabled={why ? true : undefined}
         aria-describedby={why ? reason : undefined}
         aria-haspopup={expanded === undefined ? undefined : 'menu'}
         aria-expanded={expanded}
         disabled={disabled}
         onClick={why ? undefined : onClick}
         className={cn(
            'inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground',
            'hover:bg-foreground/8 hover:text-foreground active:scale-[0.97] disabled:opacity-40 [&_svg]:size-4 [&_svg]:stroke-[1.6]',
            active && 'bg-foreground/10 text-foreground',
            why && 'group/why relative cursor-default hover:bg-transparent [&_svg]:opacity-40',
            className
         )}
      >
         {children}
         {why && (
            <span id={reason} role="tooltip" className="pointer-events-none absolute top-full right-0 z-50 mt-1.5 hidden w-60 rounded-lg bg-foreground px-2.5 py-1.5 text-left text-[13px] leading-snug whitespace-normal text-background group-hover/why:block group-focus-visible/why:block">
               {why}
            </span>
         )}
      </button>
   );
}

// The agent's logo as its maker draws it; a plain terminal gets a terminal mark. A mark that names its
// own parts (Antigravity's mask) gets ids of its own each time it is drawn: with the same id twice in the
// page, `url(#…)` may point at a copy inside a hidden tab and the logo comes out empty.
// VI: Logo agent đúng như nhà sản xuất vẽ; terminal thường dùng dấu terminal. Logo tự đặt id cho các phần của
// VI: nó (mask của Antigravity) được cấp id riêng mỗi lần vẽ: nếu trang có hai id trùng nhau, `url(#…)` có thể trỏ
// VI: vào bản nằm trong tab đang ẩn và logo hiện ra trống.
export function AgentLogo({ agent, className }: { agent?: AgentId; className?: string }) {
   const own = useId().replace(/[^a-zA-Z0-9_-]/g, '');
   const mark = AGENT_MARKS[agent ?? 'terminal'] ?? AGENT_MARKS.terminal;
   const html = mark.replace(/(id="|url\(#|href="#)([^")]+)/g, `$1$2-${own}`);
   return (
      <span
         className={cn('inline-flex size-[15px] shrink-0 [&_svg]:size-full', className)}
         dangerouslySetInnerHTML={{ __html: html }}
      />
   );
}

// The light round what waits for the person or is worked on now; styles.css says where it shows.
// VI: Ánh sáng quanh thứ đang chờ người dùng hoặc đang được làm; styles.css quyết định nó hiện ở đâu.
export const Light = () => <span aria-hidden className="light"><i /></span>;

// Something is running: a ring of eight dots, of which the bright one moves on to the next (DTD-2363). A step of the shared beat (beat.ts) is an
// eighth of a turn, so the dots stay where they are: a ring with a gap was seen to jump, and more steps a second cost too much.
// The colour is that of the words around it unless `className` says otherwise. `label` is for one that no words stand beside.
// VI: Có thứ đang chạy: vòng tám chấm, chấm sáng chuyển dần sang chấm kế tiếp (DTD-2363). Một nấc của nhịp chung (beat.ts) là một phần tám vòng
// VI: nên các chấm đứng yên tại chỗ: vòng khuyết trước đây nhìn thấy giật, còn đi nhiều nấc hơn mỗi giây thì quá tốn.
// VI: Màu lấy theo chữ xung quanh, trừ khi `className` nói khác. `label` dành cho dấu không có chữ nào bên cạnh.
const DOTS = [0.14, 0.18, 0.24, 0.32, 0.44, 0.6, 0.8, 1];
export function Running({ className = '-m-px size-3.5 text-agent-working', label }: { className?: string; label?: string }) {
   return (
      <svg data-running viewBox="0 0 16 16" fill="currentColor" role={label && 'img'} aria-label={label} aria-hidden={!label || undefined} className={cn('shrink-0 motion-safe:animate-[spin_1s_steps(8)_infinite]', className)}>
         {DOTS.map((opacity, at) => (
            <circle key={at} cx={8 + 6 * Math.cos((at * Math.PI) / 4)} cy={8 + 6 * Math.sin((at * Math.PI) / 4)} r="1.55" opacity={opacity} />
         ))}
      </svg>
   );
}

// Status glyphs: a ring of yellow dots while working, an orange question while it needs you, a
// green check when done, a red cross when it failed, a grey dot otherwise.
// VI: Dấu trạng thái: vòng chấm vàng khi đang làm, dấu hỏi cam khi cần bạn, tích xanh khi xong,
// VI: dấu ✕ đỏ khi lỗi, chấm xám trong các trường hợp khác.
export function StatusGlyph({ state }: { state?: AgentState | 'inactive' }) {
   if (state === 'working') {
      return <Running />;
   }
   if (state === 'blocked' || state === 'waiting') {
      return <CircleHelp className="size-3 shrink-0 text-agent-question" strokeWidth={2.4} />;
   }
   if (state === 'done')
      return <CircleCheck className="size-3 shrink-0 text-agent-done" strokeWidth={2.2} />;
   if (state === 'failed') return <CircleX className="size-[15px] shrink-0 text-removed" strokeWidth={1.7} />;
   return (
      <span className="inline-flex size-3 shrink-0 items-center justify-center">
         <span
            className={cn(
               'size-[7px] rounded-full',
               state === 'idle' ? 'bg-agent-done' : 'bg-muted-foreground/40'
            )}
         />
      </span>
   );
}

// Put last in anything that floats: it fades out instead of vanishing, wherever it is closed from. In a dialog's dim layer,
// which covers the window, only the dialog itself moves.
// VI: Đặt cuối cùng trong bất cứ thứ gì nổi lên: nó mờ dần thay vì tắt phụt, dù được đóng từ đâu. Trong lớp mờ của hộp thoại, vốn phủ
// VI: cả cửa sổ, chỉ chính hộp thoại di chuyển.
export function Leave({ to }: { to?: number }) {
   const mark = useRef<HTMLSpanElement>(null);
   useLayoutEffect(() => {
      const box = mark.current!.parentElement!;
      return () => leave(box, to, box.querySelector<HTMLElement>('[aria-modal]'));
   }, [to]);
   return <span ref={mark} hidden />;
}

// A popover that closes on a click elsewhere or Escape. `anchor` is what opens it: a press there is not a click
// elsewhere, so the opener's own click can close it again, and Escape gives the focus back to the opener's button. Without `anchor` that
// is the button beside the popover, and only when the focus was inside.
// VI: Popover đóng khi bấm chỗ khác hoặc Escape. `anchor` là thứ mở nó: bấm vào đó không tính là bấm chỗ khác, để
// VI: chính cú bấm của nút mở đóng lại được, và Escape trả focus về nút của nó. Không có `anchor` thì đó là nút nằm cạnh popover, và
// VI: chỉ khi focus đang ở bên trong.
// Between a popover and the edge of the window. VI: Khoảng cách giữa popover và mép cửa sổ.
const GAP = 8;
export function Popover({
   open,
   onClose,
   className,
   children,
   anchor,
   leaveTo,
}: {
   open: boolean;
   onClose: () => void;
   className?: string;
   children: ReactNode;
   anchor?: RefObject<HTMLElement | null>;
   // As in Leave. VI: Như trong Leave.
   leaveTo?: number;
}) {
   const box = useRef<HTMLDivElement>(null);
   useEffect(() => {
      if (!open) return;
      const away = (event: PointerEvent) => {
         const target = event.target as Node;
         if (!box.current?.contains(target) && !anchor?.current?.contains(target)) onClose();
      };
      // Escape closes the popover only, not the dialog it sits in: it is heard first and goes no further.
      // VI: Escape chỉ đóng popover, không đóng hộp thoại chứa nó: popover nghe trước và chặn lại.
      const escape = (event: KeyboardEvent) => {
         if (event.key !== 'Escape') return;
         event.stopImmediatePropagation();
         const from = anchor?.current ?? (box.current?.contains(document.activeElement) ? box.current.parentElement : null);
         onClose();
         from?.querySelector('button')?.focus();
      };
      // Listened to from the moment the popover is open: the press that opened it is already over (popovers open on
      // click or key), and waiting a turn let a quick press elsewhere slip by and leave the popover open. A pointer
      // press, not a mouse one: Chromium sends no mousedown for a press on a disabled button (an agent that is not
      // installed), only pointerdown.
      // VI: Nghe ngay từ lúc popover mở: cú nhấn mở nó đã xong (popover mở bằng click hoặc phím), còn chờ một nhịp thì
      // VI: cú nhấn nhanh ra chỗ khác bị lọt qua và popover vẫn mở. Nghe pointer chứ không nghe chuột: Chromium không
      // VI: gửi mousedown khi nhấn vào nút bị vô hiệu (agent chưa cài), chỉ gửi pointerdown.
      addEventListener('pointerdown', away);
      addEventListener('keydown', escape, true);
      return () => {
         removeEventListener('pointerdown', away);
         removeEventListener('keydown', escape, true);
      };
   }, [open, onClose, anchor]);
   // Drawn in the browser's top layer, so no scrolling box cuts it and nothing is painted over it. It is measured where its
   // classes put it, then follows what it hangs from: kept inside the window, on the other side when only that one has the
   // room, and scrolled when neither has. Measured by layout, since it is still growing in (`pop-in`).
   // VI: Vẽ ở lớp trên cùng của trình duyệt, nên không hộp cuộn nào cắt mất nó và không gì vẽ đè lên. Đo tại chỗ mà class đặt nó,
   // VI: rồi bám theo thứ nó treo vào: luôn nằm trong cửa sổ, lật sang phía kia khi chỉ phía đó đủ chỗ, và cuộn khi cả hai phía đều
   // VI: thiếu. Đo theo bố cục vì nó còn đang phóng ra (`pop-in`).
   useLayoutEffect(() => {
      const one = box.current;
      const from = one?.offsetParent;
      if (!open || !one || !from) return;
      const at = from.getBoundingClientRect();
      const { offsetTop, offsetLeft, offsetWidth, offsetHeight } = one;
      const { width, maxHeight } = getComputedStyle(one);
      const most = parseFloat(maxHeight) || Infinity;
      const toRight = Math.abs(offsetLeft + offsetWidth - at.width) < 2;
      const up = offsetTop < 0;
      const gap = up ? -offsetTop - offsetHeight : offsetTop - at.height;
      const roomAt = ({ top, bottom }: DOMRect, above: boolean) => (above ? top : innerHeight - bottom) - gap - GAP;
      const [near, far] = [roomAt(at, up), roomAt(at, !up)];
      const above = near < offsetHeight && far > near && (far >= offsetHeight || near < 240) ? !up : up;
      one.popover = 'manual';
      Object.assign(one.style, { position: 'fixed', inset: 'auto', margin: '0', color: 'inherit', width });
      one.showPopover();
      const place = () => {
         const now = from.getBoundingClientRect();
         const room = Math.max(roomAt(now, above), 80);
         Object.assign(one.style, { maxHeight: `${Math.min(most, room)}px`, overflowY: most > room && one.scrollHeight > one.clientHeight ? 'auto' : '' });
         const inside = (start: number, size: number, whole: number) => `${Math.max(GAP, Math.min(start, whole - size - GAP))}px`;
         one.style.left = inside(toRight ? now.right - one.offsetWidth : now.left + offsetLeft, one.offsetWidth, innerWidth);
         one.style.top = inside(above ? now.top - gap - one.offsetHeight : now.bottom + gap, one.offsetHeight, innerHeight);
      };
      place();
      const observer = new ResizeObserver(place);
      observer.observe(one);
      // It goes with what it hangs from, when a smaller window or a scroll takes that out of sight.
      // VI: Nó đóng cùng thứ nó treo vào, khi cửa sổ nhỏ lại hoặc cuộn làm thứ đó khuất đi.
      const sight = new IntersectionObserver(([seen]) => !seen!.isIntersecting && onClose());
      sight.observe(from);
      addEventListener('resize', place);
      addEventListener('scroll', place, true);
      return () => {
         observer.disconnect();
         sight.disconnect();
         removeEventListener('resize', place);
         removeEventListener('scroll', place, true);
      };
   }, [open]);
   if (!open) return null;
   return (
      <div
         ref={box}
         className={cn(
            'pop-in glass absolute min-w-56 overflow-visible rounded-xl border border-border p-1',
            className
         )}
      >
         {children}
         <Leave to={leaveTo} />
      </div>
   );
}

export function MenuItem({
   children,
   onClick,
   disabled,
   hint,
   role,
}: {
   children: ReactNode;
   onClick?: () => void;
   disabled?: boolean;
   hint?: ReactNode;
   // An item of a `role="menu"` list. VI: Mục của danh sách `role="menu"`.
   role?: 'menuitem';
}) {
   return (
      <button
         type="button"
         role={role}
         disabled={disabled}
         onClick={onClick}
         className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] hover:bg-foreground/8 disabled:opacity-45 disabled:hover:bg-transparent [&_svg]:size-4 [&_svg]:stroke-[1.6]"
      >
         {children}
         {hint && <span className="ml-auto text-xs text-muted-foreground">{hint}</span>}
      </button>
   );
}

// The keys of a `role="menu"` list, from its button too: the arrows, Home and End move among the items that can be used.
// VI: Phím của danh sách `role="menu"`, kể cả khi đang ở nút của nó: mũi tên, Home và End chuyển giữa các mục dùng được.
export const menuKeys = (list: RefObject<HTMLElement | null>) => (event: React.KeyboardEvent) => {
   const all = [...(list.current?.querySelectorAll<HTMLElement>('[role=menuitem]:not(:disabled)') ?? [])];
   const at = all.indexOf(document.activeElement as HTMLElement);
   const next = {
      ArrowDown: (at + 1) % all.length,
      ArrowUp: at <= 0 ? all.length - 1 : at - 1,
      Home: 0,
      End: all.length - 1,
   }[event.key];
   if (!all.length || next === undefined) return;
   event.preventDefault();
   all[next]!.focus();
};

export const MenuLabel = ({ children }: { children: ReactNode }) => (
   <div className="px-2 pt-1.5 pb-0.5 text-2xs text-muted-foreground">{children}</div>
);

export function Dialog({
   open,
   onClose,
   children,
   width = 'w-[540px]',
   bare = false,
   role = 'dialog',
   clear = false,
}: {
   open: boolean;
   onClose: () => void;
   children: ReactNode;
   width?: string;
   // Without padding, for a dialog that draws its own parts. VI: Không padding, cho hộp thoại tự vẽ các phần của nó.
   bare?: boolean;
   // `alertdialog` for one that asks before something is lost. VI: `alertdialog` cho hộp thoại hỏi trước khi mất gì đó.
   role?: 'dialog' | 'alertdialog';
   // Leaves what is behind it as it is, for one that changes how that looks. VI: Để nguyên phần phía sau, cho hộp thoại đổi chính vẻ ngoài của nó.
   clear?: boolean;
}) {
   const hat = useApp((state) => state.settings?.effects !== false && state.theme?.effects?.seasonal?.hat === true);
   const box = useRef<HTMLDivElement>(null);
   // The keys belong to the question while it is open, whatever tile asked it: a terminal behind it must run nothing. They go back after, as if it had never been there.
   // VI: Bàn phím thuộc về câu hỏi khi nó đang mở, dù ô nào hỏi: terminal phía sau không được chạy gì. Xong thì trả lại.
   useEffect(() => {
      if (!open) return;
      const before = document.activeElement as HTMLElement | null;
      const own = box.current!;
      // Who gets the keys after: what they were taken from, or what asked for them last, as the terminal that asked does while it closes.
      // VI: Ai nhận lại phím: thứ đã bị lấy phím, hoặc thứ xin phím sau cùng, như terminal đã hỏi khi câu hỏi đang đóng.
      let next = own.contains(before) ? null : before;
      const take = () => own.contains(document.activeElement) || own.focus({ preventScroll: true });
      take();
      const behind = ({ target }: Event) => {
         // A request beside the dialog can be answered in words too. VI: Yêu cầu nằm cạnh hộp thoại cũng trả lời được bằng chữ.
         if (!document.getElementById('root')!.contains(target as Node) || (target as Element).closest('[data-reply-card=under]')) return;
         next = target as HTMLElement;
         take();
      };
      const round = (event: KeyboardEvent) => {
         if (event.key !== 'Tab') return;
         const all = [...own.querySelectorAll<HTMLElement>('a[href], button, input, select, textarea, [tabindex]')].filter((one) => one.tabIndex >= 0 && !one.matches(':disabled') && one.checkVisibility());
         const [first, last] = [all[0], all.at(-1)];
         if (event.shiftKey ? document.activeElement !== first && document.activeElement !== own : document.activeElement !== last) return;
         event.preventDefault();
         (event.shiftKey ? last : first)?.focus();
      };
      addEventListener('focusin', behind);
      own.addEventListener('keydown', round);
      return () => {
         removeEventListener('focusin', behind);
         own.removeEventListener('keydown', round);
         if (next?.isConnected && (document.activeElement === document.body || own.contains(document.activeElement))) next.focus({ preventScroll: true });
      };
   }, [open]);
   useEffect(() => {
      if (!open) return;
      const escape = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
      addEventListener('keydown', escape);
      return () => removeEventListener('keydown', escape);
   }, [open, onClose]);
   if (!open) return null;
   const dialog = (
      <div
         ref={box}
         role={role}
         aria-modal
         tabIndex={-1}
         className={cn(
            'pop-in glass pointer-events-auto flex outline-none max-h-[90vh] flex-col rounded-2xl border border-border',
            // A bare dialog lets its pickers float outside it. VI: Hộp thoại bare cho bộ chọn nổi ra ngoài.
            bare ? 'overflow-visible p-0' : 'gap-4 overflow-auto p-6',
            width
         )}
      >
         {children}
      </div>
   );
   // Beside the app and not in the tile that asks, which would cut it to its own box. VI: Nằm cạnh app chứ không trong ô đang hỏi, vì ô sẽ cắt nó theo khung của mình.
   return createPortal(
      <div
         data-dim={bare ? undefined : ''}
         className={cn('fixed inset-0 z-50 flex justify-center', clear ? 'items-start pt-[clamp(40px,14vh,150px)]' : 'veil items-center')}
         onMouseDown={(event) => event.target === event.currentTarget && onClose()}
      >
         {hat ? (
            // The strip beside the hat passes clicks to the overlay, so it closes the dialog like the rest of it.
            // VI: Dải cạnh nón chuyển click xuống lớp phủ, nên cũng đóng hộp thoại như phần còn lại của lớp phủ.
            <div className="pointer-events-none relative pt-8">
               <SantaHat className="absolute top-0 end-3" />
               {dialog}
            </div>
         ) : dialog}
         <Leave />
      </div>,
      document.body
   );
}

export function Button({
   children,
   onClick,
   primary,
   disabled,
   autoFocus,
   type = 'button',
   className,
   pressed,
}: {
   children: ReactNode;
   onClick?: () => void;
   primary?: boolean;
   pressed?: boolean;
   disabled?: boolean;
   autoFocus?: boolean;
   type?: 'button' | 'submit';
   className?: string;
}) {
   return (
      <button
         type={type}
         disabled={disabled}
         autoFocus={autoFocus}
         aria-pressed={pressed}
         onClick={onClick}
         className={cn(
            'inline-flex h-8 items-center justify-center gap-1.5 rounded-lg px-3 text-[13px] font-medium active:scale-[0.97] disabled:opacity-50',
            primary
               ? 'bg-primary text-primary-foreground hover:bg-primary/90'
               : 'bg-foreground/7 hover:bg-foreground/11',
            className
         )}
      >
         {children}
      </button>
   );
}

// Tokens in short: "812", "43.6k", "1.2M". VI: Token viết gọn: "812", "43.6k", "1.2M".
export const countOf = (tokens?: number) => (!tokens ? '–' : tokens < 1000 ? String(tokens) : tokens < 1e6 ? `${(tokens / 1000).toFixed(1)}k` : `${(tokens / 1e6).toFixed(1)}M`);

// How long ago, in short: "49m", "3h", "now". VI: Cách đây bao lâu, viết gọn: "49m", "3h", "now".
export function shortTimeAgo(at?: number, now = Date.now()) {
   if (!at) return '';
   const minutes = Math.floor((now - at) / 60_000);
   if (minutes < 1) return say({ vi: 'vừa xong', en: 'now' });
   if (minutes < 60) return `${minutes}m`;
   const hours = Math.floor(minutes / 60);
   if (hours < 24) return `${hours}h`;
   return `${Math.floor(hours / 24)}d`;
}

// State for a value that is read again and again and is mostly the same. React is told only when it changed: a `setState` that changes nothing
// draws nothing, but React keeps that call, and the value in it, until the component is drawn for some other reason. A diff of 1 MB read
// every five seconds took 12 MB a minute that way (DTD-2358). `same` is taken from the first draw.
// VI: State cho giá trị được đọc đi đọc lại mà đa số lần vẫn như cũ. Chỉ báo React khi nó đổi: `setState` không đổi gì thì không vẽ gì, nhưng
// VI: React giữ lần gọi đó, cùng giá trị trong nó, tới khi component được vẽ vì lý do khác. Diff 1 MB đọc lại mỗi năm giây đã tốn 12 MB mỗi
// VI: phút theo cách này (DTD-2358). `same` lấy từ lần vẽ đầu.
export function useSteady<T>(first: T, same: (one: T, other: T) => boolean = Object.is): [T, (next: T) => void] {
   const [value, setValue] = useState(first);
   const kept = useRef({ value: first, same });
   const set = useCallback((next: T) => {
      if (kept.current.same(kept.current.value, next)) return;
      kept.current.value = next;
      setValue(() => next);
   }, []);
   return [value, set];
}

// Redraws every second while asked to, for times that count up. VI: Vẽ lại mỗi giây khi được yêu cầu, cho thời gian đếm lên.
export function useTicking(on: boolean) {
   const [, tick] = useState(0);
   useEffect(() => {
      if (!on) return;
      return onBeat(() => tick((count) => count + 1), 8);
   }, [on]);
}
