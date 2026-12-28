'use client';

import { useEffect, useRef } from 'react';

/** Marks the element whose scrolling `ListEnd` follows. VI: Đánh dấu phần tử mà `ListEnd` theo dõi việc cuộn. */
export const LIST_SCROLL = { 'data-issue-scroll': '' };

/**
 * The end of a scrolling list: asks for more once it is within 600 px of what the person sees, and
 * again while more rows leave it that near. A page that made the list no longer went to folded
 * groups; loading then stops, or a list nobody scrolls would fetch thousands of finished issues.
 * VI: Cuối của một danh sách cuộn: gọi tải tiếp khi còn cách vùng người dùng thấy dưới 600 px, và
 * VI: gọi tiếp khi có thêm dòng mà nó vẫn ở gần. Trang không làm danh sách dài ra là đã rơi vào nhóm
 * VI: đang thu gọn; khi đó dừng tải, nếu không thì danh sách không ai cuộn cũng kéo về hàng nghìn issue đã xong.
 */
export function ListEnd({ paused, load }: { paused: boolean; load: () => unknown }) {
   const end = useRef<HTMLDivElement>(null);
   const asked = useRef(0);
   const latest = useRef(load);
   useEffect(() => {
      latest.current = load;
   });
   useEffect(() => {
      const list = end.current?.closest('[data-issue-scroll]');
      if (paused || !end.current || !list) return;
      const near = new IntersectionObserver(
         (entries) => {
            if (!entries.at(-1)!.isIntersecting || asked.current === list.scrollHeight) return;
            asked.current = list.scrollHeight;
            latest.current();
         },
         { root: list, rootMargin: '0px 0px 600px 0px' }
      );
      // Rows can appear a moment after the page did, so look again each time the list grows.
      // VI: Các dòng có thể hiện sau khi trang về một chút, nên xem lại mỗi khi danh sách dài ra.
      const grown = new ResizeObserver(() => {
         near.unobserve(end.current!);
         near.observe(end.current!);
      });
      grown.observe(end.current.parentElement!);
      return () => {
         near.disconnect();
         grown.disconnect();
      };
   }, [paused]);
   return <div ref={end} aria-hidden className="h-px" />;
}

/**
 * A `ref` for a scrolling list with one child: keeps the row in the middle where it is when rows are
 * added above it. Browsers with `overflow-anchor` do that by themselves; older Safari does not.
 * VI: `ref` cho danh sách cuộn có một phần tử con: giữ dòng ở giữa đứng yên khi có dòng chèn phía
 * VI: trên nó. Trình duyệt có `overflow-anchor` tự làm việc này; Safari cũ thì không.
 */
export function keepPlace(list: HTMLElement | null) {
   if (!list || CSS.supports('overflow-anchor', 'auto')) return;
   let row: Element | null = null;
   let top = 0;
   const remember = () => {
      const box = list.getBoundingClientRect();
      row = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
      top = row?.getBoundingClientRect().top ?? 0;
   };
   const resized = new ResizeObserver(() => {
      if (row?.isConnected && list.scrollTop > 0)
         list.scrollTop += row.getBoundingClientRect().top - top;
      remember();
   });
   resized.observe(list.firstElementChild!);
   list.addEventListener('scroll', remember, { passive: true });
   return () => {
      resized.disconnect();
      list.removeEventListener('scroll', remember);
   };
}
