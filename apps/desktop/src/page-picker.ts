// Lets the person point at elements of a page (DTD-2044), after Orca's Design Mode: an outline follows the mouse, a click takes
// the element under it instead of reaching the page, and the elements noted keep their numbers. It runs in the same world of its
// own as page-script.ts, and is sent as source, so it may use nothing from outside the function.
// VI: Cho người dùng chỉ vào phần tử trên trang (DTD-2044), theo Design Mode của Orca: khung viền đi theo chuột, cú bấm lấy phần tử
// VI: bên dưới thay vì tới trang, và các phần tử đã ghi chú giữ số của chúng. Nó chạy ở cùng thế giới riêng với page-script.ts, và
// VI: được gửi đi dạng mã nguồn, nên không được dùng gì ở ngoài hàm.
import type { Mark, Picked } from './ai/page-notes';

export type PickerAsk = { act: 'pick' | 'marks' | 'stop'; marks: Mark[] };
type Element_ = HTMLElement;
type Picker = { host: Element_; root: ShadowRoot; hover: Element_; known: Map<number, Element>; marks: Mark[]; drawn: Element_[]; done?: (picked?: Picked) => void };

export function pickerScript(ask: PickerAsk): Promise<Picked | undefined> | undefined {
   const world = globalThis as unknown as { flowiePicker?: Picker };
   const BLUE = '#0284c7';
   const MOST_HTML = 4000;
   // The looks that tell an agent how the element stands; the rest is in the page's own source. VI: Những thuộc tính cho agent biết phần tử trông ra sao; phần còn lại nằm trong mã nguồn của trang.
   const LOOKS =
      'display position inset z-index width height margin padding border border-radius box-sizing color background-color background-image box-shadow opacity font-family font-size font-weight line-height letter-spacing text-align text-transform white-space flex flex-direction flex-wrap align-items align-self justify-content gap grid-template-columns grid-template-rows overflow transform'.split(' ');
   const make = (css: string) => {
      const one = document.createElement('div');
      one.style.cssText = css;
      return one;
   };
   const badge = `position:absolute;left:-2px;top:-20px;height:18px;min-width:18px;box-sizing:border-box;padding:0 5px;border-radius:9px;background:${BLUE};color:#fff;font:600 11px/18px system-ui;text-align:center;white-space:nowrap`;
   const nameOf = (el: Element) => {
      const id = el.getAttribute('id');
      const classes = (el.getAttribute('class') ?? '').split(/\s+/).filter(Boolean).slice(0, 3);
      return [el.localName, id ? `#${id}` : '', ...classes.map((one) => `.${one}`)].join('').slice(0, 80);
   };

   const start = (): Picker => {
      const host = make('all:initial;position:fixed;inset:0;width:100vw;height:100vh;z-index:2147483647;pointer-events:none;margin:0;padding:0;border:0;background:none;overflow:hidden');
      const root = host.attachShadow({ mode: 'closed' });
      const hover = make(`position:fixed;display:none;box-sizing:border-box;outline:2px solid ${BLUE};background:rgb(2 132 199/.09);pointer-events:none`);
      hover.append(make(badge));
      root.append(hover);
      const picker: Picker = (world.flowiePicker = { host, root, hover, known: new Map(), marks: [], drawn: [] });
      const under = (x: number, y: number) => {
         host.style.pointerEvents = 'none';
         let hit = document.elementFromPoint(x, y);
         for (let next = hit?.shadowRoot?.elementFromPoint(x, y); next && next !== hit; next = hit?.shadowRoot?.elementFromPoint(x, y)) hit = next;
         host.style.pointerEvents = picker.done ? 'auto' : 'none';
         return hit ?? undefined;
      };
      const place = (box: Element_, el: Element) => {
         const { left, top, width, height } = el.getBoundingClientRect();
         box.style.cssText += `;display:block;left:${left}px;top:${top}px;width:${width}px;height:${height}px`;
         (box.firstChild as Element_).style.top = top < 20 ? '2px' : '-20px';
      };
      host.addEventListener('pointermove', ({ clientX, clientY }) => {
         const el = picker.done && under(clientX, clientY);
         if (!el) return void (hover.style.display = 'none');
         place(hover, el);
         hover.firstChild!.textContent = nameOf(el);
      });
      host.addEventListener('pointerleave', () => (hover.style.display = 'none'));
      // The page behind still scrolls, whichever part of it does. VI: Trang bên dưới vẫn cuộn được, dù phần nào của nó cuộn.
      host.addEventListener('wheel', (event) => {
         let el = under(event.clientX, event.clientY);
         while (el && !(el.scrollHeight > el.clientHeight && /auto|scroll/.test(getComputedStyle(el).overflowY))) el = el.parentElement ?? undefined;
         if (!el) return;
         event.preventDefault();
         el.scrollBy(event.deltaX, event.deltaY);
      }, { passive: false });
      host.addEventListener('click', (event) => {
         event.preventDefault();
         event.stopPropagation();
         const el = under(event.clientX, event.clientY);
         if (el) void take(el);
      });
      addEventListener('keydown', (event) => {
         if (event.key !== 'Escape' || !picker.done) return;
         event.preventDefault();
         event.stopImmediatePropagation();
         finish();
      }, true);
      const draw = () => {
         requestAnimationFrame(draw);
         picker.marks.forEach(({ id }, index) => {
            const el = picker.known.get(id);
            const box = picker.drawn[index];
            if (el?.isConnected) place(box, el);
            else box.style.display = 'none';
         });
      };
      draw();
      const finish = (picked?: Picked) => {
         const { done } = picker;
         picker.done = undefined;
         host.style.pointerEvents = 'none';
         host.style.cursor = '';
         hover.style.display = 'none';
         done?.(picked);
      };
      const take = async (el: Element) => {
         const id = Math.floor(Math.random() * 2 ** 48);
         picker.known.set(id, el);
         const css = looksOf(el);
         const rect = el.getBoundingClientRect();
         // Gone from the page for the picture; marking the element brings it back. VI: Biến khỏi trang để chụp ảnh; việc đánh dấu phần tử đưa nó trở lại.
         host.style.visibility = 'hidden';
         await new Promise((drawn) => requestAnimationFrame(() => requestAnimationFrame(drawn)));
         finish({ id, what: nameOf(el), html: htmlOf(el), css, x: rect.left, y: rect.top, width: rect.width, height: rect.height, across: innerWidth, down: innerHeight });
      };
      return picker;
   };
   // In a document with no scripts or loads of its own, without what a page keeps out of sight. VI: Trong một tài liệu không chạy script hay tải gì, bỏ những gì trang vốn giấu.
   const htmlOf = (el: Element) => {
      const copy = document.implementation.createHTMLDocument().importNode(el, true);
      for (const one of copy.querySelectorAll('script,style,noscript,template')) one.remove();
      for (const one of [copy, ...copy.querySelectorAll('*')]) {
         if (one.localName === 'svg') one.replaceChildren();
         if (one.localName === 'input' && /^(?:password|hidden)$/i.test(one.getAttribute('type') ?? '')) one.removeAttribute('value');
         for (const { name, value } of [...one.attributes]) if (value.length > 300) one.setAttribute(name, `${value.slice(0, 100)}…`);
      }
      const html = copy.outerHTML;
      return html.length > MOST_HTML ? `${html.slice(0, MOST_HTML)}…` : html;
   };
   // Only what differs from a bare element of the same kind. VI: Chỉ những gì khác với một phần tử trống cùng loại.
   const looksOf = (el: Element) => {
      const { root } = world.flowiePicker!;
      const bare = document.createElementNS(el.namespaceURI, el.localName);
      const holder = make('all:initial;position:fixed;visibility:hidden');
      holder.append(bare);
      root.append(holder);
      const mine = getComputedStyle(el);
      const plain = getComputedStyle(bare);
      const css = LOOKS.filter((name) => /^(?:width|height)$/.test(name) || mine.getPropertyValue(name) !== plain.getPropertyValue(name))
         .map((name) => `${name}: ${mine.getPropertyValue(name).slice(0, 200)};`)
         .join('\n');
      holder.remove();
      return css;
   };

   if (!world.flowiePicker && ask.act !== 'pick') return undefined;
   const picker = world.flowiePicker ?? start();
   const { host, root } = picker;
   // Inside an open dialog, since all else on the page is out of reach then. VI: Nằm trong hộp thoại đang mở, vì khi đó mọi thứ khác trên trang đều không chạm tới được.
   const place = [...document.querySelectorAll('dialog:modal')].at(-1) ?? document.documentElement;
   if (host.parentNode !== place) place.append(host);
   for (const box of picker.drawn) box.remove();
   picker.marks = ask.marks;
   picker.drawn = ask.marks.map(({ n }) => {
      const box = make(`position:fixed;display:none;box-sizing:border-box;outline:2px solid ${BLUE};outline-offset:2px;background:rgb(2 132 199/.09);pointer-events:none`);
      const number = make(badge);
      number.textContent = String(n);
      box.append(number);
      root.append(box);
      return box;
   });
   host.style.visibility = '';
   if (ask.act === 'marks') return undefined;
   picker.done?.();
   picker.done = undefined;
   host.style.pointerEvents = 'none';
   picker.hover.style.display = 'none';
   if (ask.act === 'stop') return undefined;
   return new Promise((done) => {
      picker.done = done;
      host.style.pointerEvents = 'auto';
      host.style.cursor = 'crosshair';
   });
}
