'use client';

import { useId, useState, type ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * Section folded to one line with a short summary; a click opens it. The line keeps its height
 * while the summary loads, so nothing below moves. Until the person clicks, `defaultOpen` decides
 * and may change when data arrives. The content stays mounted while folded, so it keeps its draft
 * and its own loading.
 * VI: Mục thu gọn thành một dòng kèm tóm tắt ngắn; bấm để mở. Dòng này giữ nguyên chiều cao khi
 * VI: tóm tắt đang tải nên phần bên dưới không bị đẩy. Khi người dùng chưa bấm, `defaultOpen`
 * VI: quyết định và có thể đổi khi có dữ liệu. Nội dung vẫn mount khi thu gọn nên giữ bản nháp và
 * VI: tự tải dữ liệu.
 */
export function FoldSection({
   title,
   label,
   summary,
   urgent = false,
   defaultOpen = false,
   actions,
   children,
}: {
   title: string;
   /** Accessible name of the region when it differs from the title. */
   /** VI: Tên truy cập của vùng khi khác tiêu đề. */
   label?: string;
   /** Shown only while folded. VI: Chỉ hiện khi đang thu gọn. */
   summary?: ReactNode;
   urgent?: boolean;
   defaultOpen?: boolean;
   /** Buttons at the end of the line while open. VI: Các nút ở cuối dòng khi đang mở. */
   actions?: ReactNode;
   children: ReactNode;
}) {
   const id = useId();
   const [chosen, setChosen] = useState<boolean>();
   const open = chosen ?? defaultOpen;
   return (
      <section aria-label={label ?? title}>
         <div className="flex h-8 items-center gap-2">
            <h3 className="min-w-0 flex-1 text-xs font-medium text-muted-foreground">
               <button
                  type="button"
                  aria-expanded={open}
                  aria-controls={id}
                  onClick={() => setChosen(!open)}
                  className="-mx-1 flex h-7 w-full min-w-0 items-center gap-1.5 rounded-md px-1 text-left transition-colors hover:bg-accent/50"
               >
                  <ChevronRight
                     className={cn('size-3.5 shrink-0 transition-transform', open && 'rotate-90')}
                     aria-hidden="true"
                  />
                  <span className="shrink-0">{title}</span>
                  {!open && summary && (
                     <span
                        className={cn(
                           'min-w-0 truncate font-normal tabular-nums',
                           urgent ? 'text-destructive' : 'text-foreground'
                        )}
                     >
                        {summary}
                     </span>
                  )}
               </button>
            </h3>
            {open && actions}
         </div>
         <div id={id} hidden={!open} className="pt-2">
            {children}
         </div>
      </section>
   );
}
