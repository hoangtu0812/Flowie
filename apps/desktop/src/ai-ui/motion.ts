// All movement of the app (DTD-2021, DTD-2154): one damped spring, sampled into a CSS linear() curve, the times of the approved
// mockup, and nothing at all when the system asks for reduced motion.
// VI: Mọi chuyển động của app (DTD-2021, DTD-2154): một lò xo tắt dần, lấy mẫu thành đường cong linear() của CSS, các khoảng thời
// VI: gian của bản mẫu đã duyệt, và không có gì cả khi hệ thống yêu cầu giảm chuyển động.
export const SPRING = (() => {
   const damping = 0.8;
   const speed = 6.9 / damping;
   const wave = speed * Math.sqrt(1 - damping * damping);
   const at = (time: number) => 1 - Math.exp(-damping * speed * time) * (Math.cos(wave * time) + ((damping * speed) / wave) * Math.sin(wave * time));
   return `linear(${Array.from({ length: 33 }, (_one, index) => (index === 32 ? '1' : at(index / 32).toFixed(4))).join(',')})`;
})();

// In milliseconds: something comes, something goes, a tile takes a new place, flies to the shelf, grows back from it, and its
// button there appears. VI: Tính bằng mili giây: hiện ra, rút đi, ô sang chỗ mới, bay về khay, bung ra từ khay, và nút của nó ở khay hiện ra.
export const TIMES = { come: 300, go: 150, slide: 460, shelve: 280, unshelve: 380, chip: 260 };

export const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function move(element: Element | null | undefined, frames: Keyframe[], duration = 460, more: KeyframeAnimationOptions = {}) {
   if (!element || still()) return undefined;
   return element.animate(frames, { duration, easing: SPRING, fill: 'backwards', ...more });
}

// Something new, readable from its first frame; `from` is how far below its place it starts, in pixels. `pop-in` in styles.css
// is the same for what a class can start.
// VI: Thứ vừa hiện, đọc được ngay từ khung hình đầu; `from` là khoảng cách bên dưới chỗ của nó lúc bắt đầu, tính bằng pixel.
// VI: `pop-in` trong styles.css là đúng hiệu ứng này, cho thứ bắt đầu được bằng class.
export const come = (element: Element | null | undefined, from = -8, delay = 0) =>
   move(element, [{ opacity: 0.55, transform: `translateY(${from}px) scale(0.97)` }, { opacity: 1, transform: 'none' }], TIMES.come, { delay });

const GOING = ['font', 'color', 'letterSpacing', 'whiteSpace', 'textAlign', 'padding', 'width', 'height'] as const;
// Fades out an element that React takes off the page. To be called while it is still there; what it did is already over, so the
// app never waits for this, and what is left on the page can be neither pressed, found nor read out. `body` is the part that
// moves when the element covers more than it, as a dialog's dim layer does.
// VI: Làm mờ dần một phần tử mà React đang gỡ khỏi trang. Phải gọi khi nó còn ở đó; việc của nó đã xong nên app không bao giờ chờ
// VI: hiệu ứng này, và thứ còn lại trên trang không bấm, không tìm và không đọc ra được. `body` là phần di chuyển khi phần tử phủ rộng
// VI: hơn nó, như lớp mờ sau hộp thoại.
export function leave(element: HTMLElement, to = -5, body?: HTMLElement | null) {
   if (still() || !element.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return;
   const style = getComputedStyle(element);
   const { left, top } = element.getBoundingClientRect();
   const kept = Object.fromEntries(GOING.map((name) => [name, style[name]]));
   const scrolled = [element, ...element.querySelectorAll('*')].filter((one) => one.scrollTop || one.scrollLeft).map((one) => [one, one.scrollTop, one.scrollLeft] as const);
   // React is done with it when the change under way ends, before anything is drawn. VI: React dùng xong nó khi thay đổi đang chạy kết thúc, trước khi có gì được vẽ.
   queueMicrotask(() => {
      if (element.isConnected) return;
      for (const one of [element, body]) one?.classList.remove('pop-in');
      // Nothing finds it, or what is in it, by what it was any more; the light round a question stays.
      // VI: Không gì còn tìm ra nó, hay thứ bên trong nó, theo vai trò cũ nữa; ánh sáng quanh câu hỏi thì giữ.
      for (const one of [element, ...element.querySelectorAll('*')]) {
         for (const name of one.getAttributeNames()) if (/^(role|id|popover|aria-|data-(?!ask$))/.test(name)) one.removeAttribute(name);
      }
      const host = Object.assign(document.createElement('div'), { inert: true, className: 'leaving' });
      host.setAttribute('aria-hidden', 'true');
      Object.assign(element.style, kept, { position: 'fixed', inset: 'auto', margin: '0', maxHeight: 'none', maxWidth: 'none', translate: 'none', left: `${left}px`, top: `${top}px` });
      host.append(element);
      document.body.append(host);
      for (const [one, down, right] of scrolled) one.scrollTo({ top: down, left: right, behavior: 'instant' });
      const away = { transform: `translateY(${to}px) scale(0.98)` };
      const how = { easing: 'ease-in', fill: 'forwards' } as const;
      if (body) move(body, [{ transform: 'none' }, away], TIMES.go, how);
      const fading = move(element, [{ opacity: 1, transform: 'none' }, { opacity: 0, ...(body ? {} : away) }], TIMES.go, how);
      if (fading) fading.onfinish = () => host.remove();
      else host.remove();
   });
}

// Slides every `[data-flip]` in a list from where it was to where it is now. Returns the places for the next call.
// `flying` says whose tile is still on its way to it: that one comes once the tile is there. `behind` is what they have on the way,
// such as a background for rows whose words pass over each other.
// VI: Trượt mọi `[data-flip]` trong danh sách từ chỗ cũ tới chỗ hiện tại. Trả về các vị trí cho lần gọi sau.
// VI: `flying` cho biết phần tử nào có ô còn đang bay tới nó: phần tử đó hiện ra khi ô đã tới nơi. `behind` là thứ chúng mang
// VI: theo lúc trượt, như nền cho các hàng có chữ lướt qua nhau.
export function glide(list: HTMLElement, before: Map<string, { x: number; y: number }>, flying = (_id: string) => false, behind: Keyframe = {}) {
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
         move(element, [{ transform: `translate(${old.x - place.x}px, ${old.y - place.y}px)`, zIndex: 1, ...behind }, { transform: 'none', zIndex: 1, ...behind }], 550);
      } else if (!old && (before.size || flying(id))) {
         move(element, [{ opacity: 0.3, transform: 'scale(0.92)' }, { opacity: 1, transform: 'none' }], TIMES.chip, { delay: flying(id) ? TIMES.shelve : 0 });
         if (flying(id)) move(element, [{ opacity: 0 }, { opacity: 0 }], TIMES.shelve);
      }
   }
   return now;
}
