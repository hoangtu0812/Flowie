'use client';

import { barGeometry } from '@/components/common/timeline/timeline-scale';
import { issueSpan, type ScheduledIssue } from '@/lib/issue-span';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { isUndated, overlaps, type Link } from './timeline-schedule';

type Point = { x1: number; y1: number; x: number; y: number };

/**
 * Arrows from a blocking issue's bar to the bar that waits for it, drawn over the rows of the
 * Timeline. It reads where each visible row is from the DOM (`data-row-id`), so collapsed or hidden
 * rows simply have no arrow; an issue without dates has no bar and no arrow either. An arrow is red
 * and dashed while the blocked work is planned before its blocker finishes. With `onLink` a drag
 * from a row's `data-link-from` dot to another row links the two; clicking an arrow shows the button
 * that removes it (`onUnlink`). Both are absent for members who may not edit.
 * VI: Mũi tên từ thanh của issue chặn tới thanh đang chờ nó, vẽ đè lên các hàng của Timeline. Vị trí
 * VI: hàng đang hiện được đọc từ DOM (`data-row-id`), nên hàng đang thu gọn hoặc bị ẩn không có mũi
 * VI: tên; issue chưa có ngày không có thanh nên cũng không có. Mũi tên đỏ nét đứt khi việc bị chặn
 * VI: được xếp trước lúc việc chặn xong. Có `onLink` thì kéo từ chấm `data-link-from` của một hàng
 * VI: sang hàng khác sẽ nối hai issue; bấm mũi tên hiện nút gỡ (`onUnlink`). Thành viên không được
 * VI: sửa thì không có cả hai.
 */
export function DependencyLayer({
   issues,
   links,
   monthWidth,
   revision,
   onLink,
   onUnlink,
}: {
   issues: (ScheduledIssue & { id: string; identifier: string })[];
   links: Link[];
   monthWidth: number;
   /** Changes whenever rows may have moved. VI: Đổi mỗi khi các hàng có thể đã dịch chuyển. */
   revision: string;
   onLink?: (link: Link) => void;
   onUnlink?: (link: Link) => void;
}) {
   const ref = useRef<SVGSVGElement>(null);
   const [rows, setRows] = useState<Record<string, number>>({});
   const [drawing, setDrawing] = useState<Point | null>(null);
   const [selected, setSelected] = useState<string | null>(null);
   const byId = useMemo(() => new Map(issues.map((issue) => [issue.id, issue])), [issues]);

   useLayoutEffect(() => {
      const root = ref.current?.parentElement;
      if (!root) return;
      const top = root.getBoundingClientRect().top;
      const next: Record<string, number> = {};
      root.querySelectorAll<HTMLElement>('[data-row-id]').forEach((row) => {
         const rect = row.getBoundingClientRect();
         next[row.dataset.rowId!] = Math.round(rect.top - top + rect.height / 2);
      });
      setRows(next);
   }, [issues, revision]);

   const onLinkRef = useRef(onLink);
   useEffect(() => {
      onLinkRef.current = onLink;
   }, [onLink]);

   useEffect(() => {
      const root = ref.current?.parentElement;
      if (!root) return;
      let stop = () => {};
      const start = (event: PointerEvent) => {
         const dot = (event.target as Element).closest<HTMLElement>('[data-link-from]');
         if (!dot || event.button !== 0 || !onLinkRef.current) return;
         event.preventDefault();
         const origin = () => root.getBoundingClientRect();
         const rect = dot.getBoundingClientRect();
         const x1 = rect.left + rect.width / 2 - origin().left;
         const y1 = rect.top + rect.height / 2 - origin().top;
         const move = (next: PointerEvent) =>
            setDrawing({ x1, y1, x: next.clientX - origin().left, y: next.clientY - origin().top });
         const up = (end: PointerEvent) => {
            stop();
            const to = document
               .elementFromPoint(end.clientX, end.clientY)
               ?.closest<HTMLElement>('[data-row-id]')?.dataset.rowId;
            const from = dot.dataset.linkFrom!;
            if (to && to !== from) onLinkRef.current?.({ from, to });
         };
         stop = () => {
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', up);
            window.removeEventListener('pointercancel', stop);
            setDrawing(null);
         };
         window.addEventListener('pointermove', move);
         window.addEventListener('pointerup', up);
         window.addEventListener('pointercancel', stop);
      };
      root.addEventListener('pointerdown', start);
      return () => {
         stop();
         root.removeEventListener('pointerdown', start);
      };
   }, []);

   const arrows = links.flatMap((link) => {
      const from = byId.get(link.from);
      const to = byId.get(link.to);
      const y1 = rows[link.from];
      const y2 = rows[link.to];
      if (!from || !to || y1 === undefined || y2 === undefined) return [];
      if (isUndated(from) || isUndated(to)) return [];
      const before = issueSpan(from);
      const after = issueSpan(to);
      const geometry = barGeometry(before.start, before.end, monthWidth);
      const x1 = geometry.left + geometry.width;
      const x2 = barGeometry(after.start, after.end, monthWidth).left;
      const bend = y2 > y1 ? 16 : -16;
      const path =
         x2 >= x1 + 10
            ? `M${x1} ${y1} H${x1 + 8} V${y2} H${x2}`
            : `M${x1} ${y1} H${x1 + 8} V${y1 + bend} H${x2 - 10} V${y2} H${x2}`;
      return [
         {
            link,
            key: `${link.from}-${link.to}`,
            path,
            late: overlaps(from, to),
            name: `${from.identifier} blocks ${to.identifier}`,
            mid: { x: x1 + 8, y: (y1 + y2) / 2 },
         },
      ];
   });

   return (
      <svg
         ref={ref}
         className="absolute inset-0 z-10 h-full w-full overflow-visible pointer-events-none"
      >
         <defs>
            {['muted-foreground', 'destructive'].map((tone) => (
               <marker
                  key={tone}
                  id={`dependency-${tone}`}
                  viewBox="0 0 8 8"
                  refX="7"
                  refY="4"
                  markerWidth="7"
                  markerHeight="7"
                  orient="auto"
               >
                  <path d="M0 0 L8 4 L0 8 z" style={{ fill: `var(--${tone})` }} />
               </marker>
            ))}
         </defs>
         {arrows.map(({ link, key, path, late, name, mid }) => {
            const tone = late ? 'destructive' : 'muted-foreground';
            const open = selected === key;
            const remove = () => {
               setSelected(null);
               onUnlink?.(link);
            };
            return (
               <g key={key}>
                  <path
                     d={path}
                     fill="none"
                     strokeWidth={open ? 2.5 : 1.25}
                     strokeDasharray={late ? '4 3' : undefined}
                     style={{ stroke: `var(--${tone})` }}
                     markerEnd={`url(#dependency-${tone})`}
                     data-dependency={late ? 'late' : 'ok'}
                     aria-label={name}
                  />
                  {onUnlink && (
                     <path
                        d={path}
                        fill="none"
                        stroke="transparent"
                        strokeWidth={10}
                        className="cursor-pointer"
                        style={{ pointerEvents: 'stroke' }}
                        data-testid={`dependency-hit-${name}`}
                        onClick={() => setSelected(open ? null : key)}
                     />
                  )}
                  {open && (
                     <g
                        role="button"
                        tabIndex={0}
                        aria-label={`Remove link: ${name}`}
                        className="cursor-pointer pointer-events-auto"
                        onClick={remove}
                        onKeyDown={(event) => {
                           if (event.key === 'Enter' || event.key === ' ') remove();
                        }}
                     >
                        <circle
                           cx={mid.x}
                           cy={mid.y}
                           r={8}
                           style={{ fill: 'var(--container)', stroke: 'var(--destructive)' }}
                        />
                        <path
                           d={`M${mid.x - 3} ${mid.y - 3} l6 6 m0 -6 l-6 6`}
                           style={{ stroke: 'var(--destructive)' }}
                           strokeWidth={1.5}
                        />
                     </g>
                  )}
               </g>
            );
         })}
         {drawing && (
            <line
               x1={drawing.x1}
               y1={drawing.y1}
               x2={drawing.x}
               y2={drawing.y}
               strokeWidth={1.5}
               strokeDasharray="4 3"
               style={{ stroke: 'var(--primary)' }}
            />
         )}
      </svg>
   );
}
