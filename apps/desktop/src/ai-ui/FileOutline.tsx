// The headings of a Markdown file in its tile (DTD-2269): a button in the bar opens them as a menu, set in by level, with the one
// being read marked; picking one goes there. `here` says which that is, by its place in the text, and is asked again as `view` scrolls.
// VI: Các đề mục của file Markdown trong ô (DTD-2269): nút trên thanh mở chúng thành menu, thụt theo cấp, có đánh dấu đề mục đang đọc;
// VI: chọn một đề mục thì tới đó. `here` cho biết đó là đề mục nào, theo vị trí trong chữ, và được hỏi lại khi `view` cuộn.
import { TableOfContents } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { Heading } from './chat/Markdown';
import { useSay } from './store';
import { cn, IconButton, menuKeys, Popover } from './ui';

export function FileOutline({ headings, view, here, onPick, className }: {
   headings: Heading[];
   view: RefObject<HTMLElement | null>;
   here: () => number | undefined;
   onPick: (heading: Heading) => void;
   className?: string;
}) {
   const say = useSay();
   const [open, setOpen] = useState(false);
   const [now, setNow] = useState<number>();
   const close = useCallback(() => setOpen(false), []);
   const anchor = useRef<HTMLSpanElement>(null);
   const list = useRef<HTMLDivElement>(null);
   const least = Math.min(...headings.map(({ level }) => level));
   const label = say({ vi: 'Mục lục', en: 'Outline' });
   // The first look is made on opening, so the menu is drawn once with its mark. VI: Lần nhìn đầu là lúc mở, nên menu vẽ một lần là có dấu.
   useEffect(() => {
      if (!open) return;
      const one = list.current?.querySelector<HTMLElement>('[aria-current]') ?? list.current?.querySelector<HTMLElement>('[role=menuitem]');
      one?.focus({ preventScroll: true });
      one?.scrollIntoView({ block: 'center' });
      const scrolled = () => setNow(here());
      const from = view.current;
      from?.addEventListener('scroll', scrolled);
      return () => from?.removeEventListener('scroll', scrolled);
   }, [open]);
   return (
      <span ref={anchor} data-outline className="relative inline-flex shrink-0" onKeyDown={menuKeys(list)}>
         <IconButton
            label={label}
            expanded={open}
            active={open}
            className={className}
            onClick={() => {
               setNow(here());
               setOpen(!open);
            }}
         >
            <TableOfContents />
         </IconButton>
         <Popover open={open} onClose={close} anchor={anchor} className="top-8 right-0 max-h-[min(60vh,480px)] w-72 max-w-[calc(100vw-16px)] overflow-y-auto">
            <div ref={list} role="menu" aria-label={label}>
               {headings.map((heading) => (
                  <button
                     key={heading.at}
                     type="button"
                     role="menuitem"
                     title={heading.text}
                     aria-current={heading.at === now ? 'location' : undefined}
                     onClick={() => {
                        close();
                        onPick(heading);
                     }}
                     style={{ paddingLeft: 10 + (heading.level - least) * 14 }}
                     className={cn(
                        'block w-full truncate rounded-lg py-1.5 pr-2 text-left text-[13px] hover:bg-foreground/8 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
                        heading.at === now ? 'bg-hot/12 font-medium text-hot' : heading.level === least ? 'text-foreground' : 'text-muted-foreground'
                     )}
                  >
                     {heading.text}
                  </button>
               ))}
            </div>
         </Popover>
      </span>
   );
}
