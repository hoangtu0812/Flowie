// Small building blocks in Orca's style: icon buttons, status glyphs, agent logos, menus and dialogs.
// VI: Các khối nhỏ theo kiểu Orca: nút icon, dấu trạng thái, logo agent, menu và hộp thoại.
import { SantaHat } from '@flowie/themes/seasonal';
import clsx from 'clsx';
import { CircleCheck, CircleHelp } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { AgentId, AgentState } from '../ai/types';
import { AGENT_MARKS } from './agent-marks';
import { useApp } from './store';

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
   onClick?: () => void;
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

// Orca's status glyphs: a yellow arc spinning while working, an orange question while it needs you, a
// green check when done, a grey dot otherwise.
// VI: Dấu trạng thái của Orca: vòng vàng xoay khi đang làm, dấu hỏi cam khi cần bạn, tích xanh khi xong,
// VI: chấm xám trong các trường hợp khác.
export function StatusGlyph({ state }: { state?: AgentState | 'inactive' }) {
   if (state === 'working') {
      return (
         <span className="inline-flex size-3 shrink-0 items-center justify-center">
            <span className="size-[9px] motion-safe:animate-[spin_1s_linear_infinite] rounded-full border-2 border-agent-working border-r-transparent" />
         </span>
      );
   }
   if (state === 'blocked' || state === 'waiting') {
      return <CircleHelp className="size-3 shrink-0 text-agent-question" strokeWidth={2.4} />;
   }
   if (state === 'done')
      return <CircleCheck className="size-3 shrink-0 text-agent-done" strokeWidth={2.2} />;
   if (state === 'failed') {
      return (
         <span className="inline-flex size-3 shrink-0 items-center justify-center">
            <span className="size-1.5 rounded-full bg-destructive" />
         </span>
      );
   }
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

// A popover that closes on a click elsewhere or Escape. `anchor` is what opens it: a press there is not a click
// elsewhere, so the opener's own click can close it again, and Escape gives the focus back to the opener's button.
// VI: Popover đóng khi bấm chỗ khác hoặc Escape. `anchor` là thứ mở nó: bấm vào đó không tính là bấm chỗ khác, để
// VI: chính cú bấm của nút mở đóng lại được, và Escape trả focus về nút của nó.
// Between a popover and the edge of the window. VI: Khoảng cách giữa popover và mép cửa sổ.
const GAP = 8;
export function Popover({
   open,
   onClose,
   className,
   children,
   anchor,
}: {
   open: boolean;
   onClose: () => void;
   className?: string;
   children: ReactNode;
   anchor?: RefObject<HTMLElement | null>;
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
         onClose();
         anchor?.current?.querySelector('button')?.focus();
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
   // Kept inside the window: one that opens upwards from a box in the middle of the screen gets the room above it and scrolls,
   // or opens downwards when there is more room below. Measured by layout, since it is still growing in (`pop-in`).
   // VI: Luôn nằm trong cửa sổ: popover mở lên từ một ô ở giữa màn hình thì cao vừa khoảng trống phía trên và cuộn được, hoặc mở
   // VI: xuống khi bên dưới rộng hơn. Đo theo bố cục vì nó còn đang phóng ra (`pop-in`).
   useLayoutEffect(() => {
      const one = box.current;
      const from = one?.offsetParent?.getBoundingClientRect();
      if (!open || !one || !from || one.offsetTop >= 0) return;
      const end = from.top + one.offsetTop + one.offsetHeight;
      if (end - one.offsetHeight >= GAP) return;
      const below = innerHeight - from.bottom - 2 * GAP;
      const down = end - GAP < 240 && below > end - GAP;
      if (down) Object.assign(one.style, { bottom: 'auto', top: `calc(100% + ${GAP}px)` });
      Object.assign(one.style, { maxHeight: `${down ? below : end - GAP}px`, overflowY: 'auto' });
   });
   if (!open) return null;
   return (
      <div
         ref={box}
         className={cn(
            'pop-in absolute z-40 min-w-56 rounded-xl border border-border bg-popover p-1 shadow-floating backdrop-blur-xl',
            className
         )}
      >
         {children}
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
}: {
   open: boolean;
   onClose: () => void;
   children: ReactNode;
   width?: string;
   // Without padding, for a dialog that draws its own parts. VI: Không padding, cho hộp thoại tự vẽ các phần của nó.
   bare?: boolean;
   // `alertdialog` for one that asks before something is lost. VI: `alertdialog` cho hộp thoại hỏi trước khi mất gì đó.
   role?: 'dialog' | 'alertdialog';
}) {
   const hat = useApp((state) => state.settings?.effects !== false && state.theme?.effects?.seasonal?.hat === true);
   useEffect(() => {
      if (!open) return;
      const escape = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
      addEventListener('keydown', escape);
      return () => removeEventListener('keydown', escape);
   }, [open, onClose]);
   if (!open) return null;
   const dialog = (
      <div
         role={role}
         className={cn(
            'pop-in pointer-events-auto flex max-h-[90vh] flex-col rounded-2xl border border-border bg-card shadow-floating',
            // A bare dialog lets its pickers float outside it, as Orca's do. VI: Hộp thoại bare cho bộ chọn nổi ra ngoài, như của Orca.
            bare ? 'overflow-visible p-0' : 'gap-4 overflow-auto p-6',
            width
         )}
      >
         {children}
      </div>
   );
   return (
      <div
         className="fixed inset-0 z-50 flex items-center justify-center bg-black/45"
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
      </div>
   );
}

export function Button({
   children,
   onClick,
   primary,
   disabled,
   type = 'button',
   className,
   pressed,
}: {
   children: ReactNode;
   onClick?: () => void;
   primary?: boolean;
   pressed?: boolean;
   disabled?: boolean;
   type?: 'button' | 'submit';
   className?: string;
}) {
   return (
      <button
         type={type}
         disabled={disabled}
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

// "49m", "3h", "now", as Orca's short time ago. VI: "49m", "3h", "now", như thời gian rút gọn của Orca.
export function shortTimeAgo(at?: number, now = Date.now()) {
   if (!at) return '';
   const minutes = Math.floor((now - at) / 60_000);
   if (minutes < 1) return 'now';
   if (minutes < 60) return `${minutes}m`;
   const hours = Math.floor(minutes / 60);
   if (hours < 24) return `${hours}h`;
   return `${Math.floor(hours / 24)}d`;
}

// Redraws every second while asked to, for times that count up. VI: Vẽ lại mỗi giây khi được yêu cầu, cho thời gian đếm lên.
export function useTicking(on: boolean) {
   const [, tick] = useState(0);
   useEffect(() => {
      if (!on) return;
      const timer = setInterval(() => tick((count) => count + 1), 1000);
      return () => clearInterval(timer);
   }, [on]);
}
