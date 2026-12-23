import { useEffect, useRef } from 'react';

/**
 * Keeps the active tab of a horizontally scrolling row in view when `active` or the row's width
 * changes (the buttons beside the row can appear after it).
 * VI: Giữ tab đang mở của hàng tab cuộn ngang trong vùng nhìn thấy khi `active` hoặc độ rộng hàng
 * tab đổi (các nút bên cạnh có thể hiện sau).
 */
export function useActiveTabInView(active: string) {
   const ref = useRef<HTMLDivElement>(null);
   useEffect(() => {
      const row = ref.current;
      if (!row) return;
      const observer = new ResizeObserver(() =>
         row
            .querySelector('[aria-current="page"]')
            ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      );
      observer.observe(row);
      return () => observer.disconnect();
   }, [active]);
   return ref;
}
