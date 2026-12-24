// The cursor's trail in Developer mode (DTD-2021): while the person types, a bar stretches from where the cursor was to where it
// is and shrinks away. Drawn over the screen, so nothing in the terminal changes.
// VI: Vệt con trỏ trong Developer mode (DTD-2021): khi người dùng gõ, một dải kéo từ chỗ cũ tới chỗ mới của con trỏ rồi co lại.
// VI: Vẽ đè lên màn hình, nên không có gì trong terminal thay đổi.
import type { Terminal } from '@xterm/xterm';
import { move } from './motion';
import { useApp } from './store';

const AFTER_TYPING = 250;

export function followCursor(screen: Terminal) {
   let typed = 0;
   let from: { x: number; y: number } | undefined;
   const key = screen.onKey(() => (typed = performance.now()));
   const cursor = screen.onCursorMove(() => {
      const area = screen.element?.querySelector<HTMLElement>('.xterm-screen');
      if (!area || !useApp.getState().developer) return;
      const [width, height] = [area.clientWidth / screen.cols, area.clientHeight / screen.rows];
      const { cursorX, cursorY, viewportY, baseY } = screen.buffer.active;
      const to = { x: (cursorX + 0.5) * width, y: (cursorY + 0.5) * height };
      const old = from;
      from = to;
      if (!old || viewportY !== baseY || performance.now() - typed > AFTER_TYPING) return;
      const length = Math.hypot(to.x - old.x, to.y - old.y);
      if (length < width / 2) return;
      const bar = document.createElement('div');
      bar.className = 'cursor-trail';
      Object.assign(bar.style, { width: `${length}px`, height: `${height * 0.8}px`, left: `${to.x}px`, top: `${to.y - height * 0.4}px` });
      const turned = `rotate(${Math.atan2(old.y - to.y, old.x - to.x)}rad)`;
      const fading = move(bar, [{ transform: `${turned} scaleX(1)`, opacity: 0.55 }, { transform: `${turned} scaleX(0)`, opacity: 0.1 }], 180, { easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
      if (!fading) return;
      area.append(bar);
      fading.onfinish = () => bar.remove();
   });
   return () => (key.dispose(), cursor.dispose());
}
