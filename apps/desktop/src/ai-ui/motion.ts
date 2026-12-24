// Developer mode's movement (DTD-2021): one damped spring, sampled into a CSS linear() curve, and nothing at all when the
// system asks for reduced motion.
// VI: Chuyển động của Developer mode (DTD-2021): một lò xo tắt dần, lấy mẫu thành đường cong linear() của CSS, và không có gì cả
// VI: khi hệ thống yêu cầu giảm chuyển động.
export const SPRING = (() => {
   const damping = 0.8;
   const speed = 6.9 / damping;
   const wave = speed * Math.sqrt(1 - damping * damping);
   const at = (time: number) => 1 - Math.exp(-damping * speed * time) * (Math.cos(wave * time) + ((damping * speed) / wave) * Math.sin(wave * time));
   return `linear(${Array.from({ length: 33 }, (_one, index) => (index === 32 ? '1' : at(index / 32).toFixed(4))).join(',')})`;
})();

export const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function move(element: Element | null | undefined, frames: Keyframe[], duration = 460, more: KeyframeAnimationOptions = {}) {
   if (!element || still()) return undefined;
   return element.animate(frames, { duration, easing: SPRING, fill: 'backwards', ...more });
}

// Slides every `[data-flip]` in a list from where it was to where it is now. Returns the places for the next call.
// VI: Trượt mọi `[data-flip]` trong danh sách từ chỗ cũ tới chỗ hiện tại. Trả về các vị trí cho lần gọi sau.
export function glide(list: HTMLElement, before: Map<string, { x: number; y: number }>) {
   const base = list.getBoundingClientRect();
   const now = new Map<string, { x: number; y: number }>();
   for (const element of list.querySelectorAll<HTMLElement>('[data-flip]')) {
      const { left, top } = element.getBoundingClientRect();
      // Read against the list, so scrolling it or moving its tile slides nothing. VI: Tính theo danh sách, nên cuộn hay dời ô chứa nó không làm gì trượt.
      const place = { x: left - base.left + list.scrollLeft, y: top - base.top + list.scrollTop };
      const id = element.dataset.flip!;
      const old = before.get(id);
      now.set(id, place);
      if (old && (Math.abs(old.x - place.x) > 1 || Math.abs(old.y - place.y) > 1)) {
         move(element, [{ transform: `translate(${old.x - place.x}px, ${old.y - place.y}px)`, zIndex: 1 }, { transform: 'none', zIndex: 1 }], 550);
      } else if (!old && before.size) move(element, [{ opacity: 0, transform: 'scale(0.94)' }, { opacity: 1, transform: 'none' }], 400);
   }
   return now;
}
