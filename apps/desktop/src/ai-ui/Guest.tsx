// An empty page of its own inside the pane (src/guests.ts); `onReady` gets the key the main process knows it by.
// VI: Một trang trống riêng nằm trong pane (src/guests.ts); `onReady` nhận khoá mà tiến trình chính biết nó.
import { useEffect, useRef } from 'react';

export function Guest({ partition, onReady }: { partition: string; onReady: (key: string, guest: HTMLElement) => void }) {
   const holder = useRef<HTMLDivElement>(null);
   useEffect(() => {
      const guest = document.createElement('webview') as HTMLElement;
      guest.setAttribute('partition', partition);
      const key = crypto.randomUUID();
      guest.setAttribute('src', `about:blank#${key}`);
      // The viewer is a plugin; the main process allows it for PDF pages only. VI: Trình xem là một plugin; tiến trình chính chỉ cho phép nó ở trang PDF.
      guest.setAttribute('plugins', '');
      guest.style.cssText = 'display:flex;width:100%;height:100%';
      guest.addEventListener('dom-ready', () => onReady(key, guest), { once: true });
      holder.current!.append(guest);
      return () => guest.remove();
   }, [partition]);
   return <div ref={holder} className="absolute inset-0" data-guest={partition} />;
}
