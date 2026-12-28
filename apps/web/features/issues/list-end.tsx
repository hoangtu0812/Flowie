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
 * A `ref` for a scrolling list with one child: keeps the first row in sight where it is when rows are
 * added above it, before they are painted. Browsers with `overflow-anchor` do that by themselves and
 * leave nothing to correct, but WebKit can say that it has it and still not do it, so this measures
 * instead of asking. Headers that stick say nothing about the rows, so they are skipped. After a click
 * in the list both this and the browser wait for the next scroll: a group the person opens has to push
 * the rest down, or its rows would open out of sight.
 * VI: `ref` cho danh sách cuộn có một phần tử con: giữ dòng đầu tiên trong tầm nhìn đứng yên khi có dòng
 * VI: chèn phía trên nó, trước khi các dòng đó được vẽ ra. Trình duyệt có `overflow-anchor` tự làm việc này
 * VI: nên không còn gì để chỉnh, nhưng WebKit có thể báo là có mà vẫn không làm, vì vậy ở đây đo chứ không
 * VI: hỏi. Tiêu đề dính ở đỉnh không cho biết các dòng ở đâu nên được bỏ qua. Sau một cú bấm trong danh
 * VI: sách thì cả đoạn mã này lẫn trình duyệt chờ tới lần cuộn kế tiếp: nhóm người dùng vừa mở phải đẩy
 * VI: phần còn lại xuống, nếu không các dòng của nó mở ra ngoài tầm nhìn.
 */
export function keepPlace(list: HTMLElement | null) {
   if (!list) return;
   let row: Element | null = null;
   let top = 0;
   let clicked = false;
   const remember = () => {
      const box = list.getBoundingClientRect();
      row = null;
      for (let y = box.top + 4; !row && y < box.bottom; y += 16) {
         const hit = document.elementFromPoint(box.left + box.width / 2, y);
         if (hit && list.contains(hit) && !hit.closest('.sticky')) row = hit;
      }
      top = row?.getBoundingClientRect().top ?? 0;
   };
   const resized = new ResizeObserver(() => {
      if (row?.isConnected && list.scrollTop > 0) {
         const moved = row.getBoundingClientRect().top - top;
         if (Math.abs(moved) >= 1) list.scrollTop += moved;
      }
      if (!clicked) remember();
   });
   resized.observe(list.firstElementChild!);
   const scrolled = () => {
      clicked = false;
      list.style.overflowAnchor = '';
      remember();
   };
   const click = () => {
      clicked = true;
      list.style.overflowAnchor = 'none';
      row = null;
   };
   list.addEventListener('scroll', scrolled, { passive: true });
   list.addEventListener('click', click);
   return () => {
      resized.disconnect();
      list.removeEventListener('scroll', scrolled);
      list.removeEventListener('click', click);
   };
}
