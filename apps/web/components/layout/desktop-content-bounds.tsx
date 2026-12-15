'use client';
import { useDesktopWorkspaces } from '@/features/navigation/use-desktop-workspace';
import { useEffect, useRef } from 'react';

// Anything of the page that opens above its content: dialogs, sheets, the command palette, menus and
// popovers. Radix keeps a closed dialog out of the document or marks it closed.
// VI: Mọi thứ của trang mở ra phía trên nội dung: hộp thoại, sheet, command palette, menu và popover.
// VI: Radix bỏ hộp thoại đã đóng khỏi tài liệu hoặc đánh dấu là đã đóng.
const ABOVE = [
   '[role="dialog"][data-state="open"]',
   '[role="alertdialog"][data-state="open"]',
   '[data-radix-popper-content-wrapper]',
].join(',');

/**
 * Tells Flowie Desktop where the content area is, so a workspace opened from the sidebar lies exactly
 * over it, beside the sidebar. It says nothing (null) while a dialog, menu or popover of the page is
 * open: the workspace is drawn by the app above every part of the page and would hide them. Toasts
 * are not counted, so a workspace can cover one. Renders an empty box that fills its positioned
 * parent and takes no clicks; outside Flowie Desktop with bridge version 4 it renders nothing.
 * VI: Báo cho Flowie Desktop vùng nội dung ở đâu, để workspace mở từ sidebar nằm đúng lên trên, cạnh
 * VI: sidebar. Báo trống (null) khi hộp thoại, menu hay popover của trang đang mở: workspace do app vẽ
 * VI: nằm trên mọi phần của trang và sẽ che chúng. Toast không được tính, nên workspace có thể che toast.
 * VI: Render một khung rỗng phủ kín phần tử cha có định vị và không nhận click; ngoài Flowie Desktop có
 * VI: bridge version 4 thì không render gì.
 */
export function DesktopContentBounds() {
   const desktop = useDesktopWorkspaces();
   const box = useRef<HTMLDivElement>(null);
   const setBounds = desktop?.setBounds;

   useEffect(() => {
      const element = box.current;
      if (!element || !setBounds) return;
      let sent = '';
      let frame = 0;
      const report = () => {
         cancelAnimationFrame(frame);
         frame = requestAnimationFrame(() => {
            const { x, y, width, height } = element.getBoundingClientRect();
            const value = document.querySelector(ABOVE)
               ? null
               : { x: Math.max(0, x), y: Math.max(0, y), width, height };
            const text = JSON.stringify(value);
            if (text === sent) return;
            sent = text;
            setBounds(value);
         });
      };
      const resized = new ResizeObserver(report);
      resized.observe(element);
      const changed = new MutationObserver(report);
      changed.observe(document.body, {
         childList: true,
         subtree: true,
         attributes: true,
         attributeFilter: ['data-state'],
      });
      addEventListener('resize', report);
      report();
      return () => {
         cancelAnimationFrame(frame);
         resized.disconnect();
         changed.disconnect();
         removeEventListener('resize', report);
         setBounds(null);
      };
   }, [setBounds]);

   if (!setBounds) return null;
   return <div ref={box} aria-hidden className="pointer-events-none absolute inset-0" />;
}
