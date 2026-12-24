// What runs inside a page for an agent (DTD-2016), in a world of its own that the page's scripts cannot reach: the page as text
// with its fields, buttons and links numbered, where one of them is, and putting words in a field. It is sent as source, so it
// may use nothing from outside the function.
// VI: Phần chạy trong trang cho agent (DTD-2016), ở một thế giới riêng mà script của trang không chạm tới: trang dạng chữ, có đánh số
// VI: ô nhập, nút và link; vị trí của một phần tử; và đưa chữ vào ô nhập. Nó được gửi đi dạng mã nguồn, nên không được dùng gì ở
// VI: ngoài hàm.
export type PageAsk = { origin: string; act: 'read' | 'find' | 'type' | 'value' | 'cover' | 'uncover'; n?: number; text?: string };
export type PageAnswer = {
   moved?: true;
   title?: string;
   text?: string;
   counts?: { fields: number; buttons: number; links: number };
   problem?: string;
   label?: string;
   x?: number;
   y?: number;
   value?: string;
   width?: number;
};

export function pageScript(ask: PageAsk): PageAnswer {
   // Checked here too: the page may have changed since the app looked. VI: Kiểm tra cả ở đây: trang có thể đã đổi từ lúc app xem.
   if (location.origin !== ask.origin) return { moved: true };
   const world = globalThis as unknown as { flowieRefs?: HTMLElement[]; flowieHidden?: [HTMLElement, string][] };
   const MOST = 20_000;
   const clean = (text?: string | null) => (text ?? '').replace(/\s+/g, ' ').trim();
   const short = (text: string, most = 80) => (text.length > most ? `${text.slice(0, most)}…` : text);
   const ACTS =
      'a[href],button,input:not([type=hidden]),select,textarea,summary,[contenteditable=""],[contenteditable=true],[role=button],[role=link],[role=checkbox],[role=radio],[role=switch],[role=tab],[role=menuitem],[role=option],[role=combobox],[role=textbox]';
   const typeOf = (el: Element) => (el instanceof HTMLInputElement ? el.type : '');
   const kindOf = (el: Element) => {
      const role = el.getAttribute('role');
      if (role) return role === 'textbox' ? 'field' : role;
      if (el instanceof HTMLAnchorElement) return 'link';
      if (el instanceof HTMLSelectElement) return 'list';
      if (/^(?:checkbox|radio)$/.test(typeOf(el))) return typeOf(el);
      if (el instanceof HTMLButtonElement || el.tagName === 'SUMMARY' || /^(?:button|submit|reset|image)$/.test(typeOf(el))) return 'button';
      return 'field';
   };
   const nameOf = (el: HTMLElement) => {
      const labels = 'labels' in el ? [...((el as HTMLInputElement).labels ?? [])] : [];
      const by = (el.getAttribute('aria-labelledby') ?? '').split(/\s+/).map((id) => (id ? (el.getRootNode() as Document).getElementById?.(id)?.textContent : ''));
      const button = kindOf(el) === 'button' && el instanceof HTMLInputElement ? el.value : '';
      const inside = kindOf(el) === 'field' || kindOf(el) === 'list' ? '' : el.innerText || el.querySelector('img')?.alt;
      const label = labels.map((one) => [...one.childNodes].filter((node) => node !== el && !(node instanceof HTMLSelectElement)).map((node) => node.textContent).join(' ')).join(' ');
      return short(
         [el.getAttribute('aria-label'), by.join(' '), label, button, inside, el.getAttribute('placeholder'), el.title, el.getAttribute('name')].map(clean).find(Boolean) ?? ''
      );
   };
   const valueOf = (el: HTMLElement) => {
      if (typeOf(el) === 'password') return (el as HTMLInputElement).value ? '(hidden)' : '';
      if (el instanceof HTMLSelectElement) return clean(el.selectedOptions[0]?.text);
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) return el.value;
      return el.innerText;
   };
   const labelOf = (el: HTMLElement) => `${kindOf(el)} “${nameOf(el)}”`;

   if (ask.act === 'read') {
      const refs: HTMLElement[] = (world.flowieRefs = []);
      const counts = { fields: 0, buttons: 0, links: 0 };
      const lines: string[] = [];
      let line = '';
      let length = 0;
      const flush = (before = '') => {
         const text = clean(line);
         line = '';
         if (!text) return;
         lines.push(before + text);
         length += before.length + text.length + 1;
      };
      const walk = (node: Node, mute: boolean) => {
         if (length > MOST) return;
         if (node instanceof Text) {
            if (!mute) line += node.data;
            return;
         }
         if (!(node instanceof HTMLElement)) return;
         const style = getComputedStyle(node);
         if (style.display !== 'contents' && !node.checkVisibility()) return;
         const seen = style.visibility === 'visible';
         if (node.matches('iframe,frame,embed,object')) {
            flush();
            line = '(a frame, which is not read)';
            return flush();
         }
         if (seen && node.matches(ACTS)) {
            flush();
            const kind = kindOf(node);
            const holds = kind === 'field' || kind === 'list';
            const checked = node instanceof HTMLInputElement && /^(?:checkbox|radio)$/.test(node.type) ? node.checked : node.getAttribute('aria-checked') === 'true' || node.getAttribute('aria-selected') === 'true';
            const off = (node as HTMLButtonElement).disabled || node.getAttribute('aria-disabled') === 'true';
            counts[holds ? 'fields' : kind === 'link' ? 'links' : 'buttons'] += 1;
            line = `[${refs.push(node)}] ${kind} “${nameOf(node)}”${holds ? `: ${short(clean(valueOf(node)), 300)}` : ''}${checked ? ' (on)' : ''}${off ? ' (off limits: disabled)' : ''}`;
            return flush();
         }
         const inline = /^(?:inline|contents|ruby)/.test(style.display);
         if (!inline) flush();
         // A label's words are the name of its field already. VI: Chữ của nhãn đã là tên của ô nhập rồi.
         const quiet = mute || !seen || (node instanceof HTMLLabelElement && !!node.control);
         const inner = node instanceof HTMLSlotElement && node.assignedNodes().length ? node.assignedNodes() : (node.shadowRoot ?? node).childNodes;
         for (const child of [...inner]) walk(child, quiet);
         const heading = /^H([1-6])$/.exec(node.tagName);
         if (!inline) flush(heading ? `${'#'.repeat(Number(heading[1]))} ` : node.tagName === 'LI' ? '- ' : '');
         else if (node.tagName === 'BR') flush();
      };
      if (document.body) walk(document.body, false);
      flush();
      const all = lines.join('\n');
      return { title: clean(document.title), text: all.length > MOST ? `${all.slice(0, MOST)}\n… (the rest of the page is left out)` : all, counts };
   }

   // Frames of another address are not this page, so a screenshot leaves them out. VI: Khung của địa chỉ khác không phải trang này, nên ảnh chụp bỏ chúng ra.
   if (ask.act === 'uncover') {
      for (const [frame, before] of world.flowieHidden ?? []) frame.style.visibility = before;
      world.flowieHidden = undefined;
      return {};
   }
   if (ask.act === 'cover') {
      const frames: HTMLElement[] = [];
      const look = (root: Document | ShadowRoot) => {
         for (const el of root.querySelectorAll<HTMLElement>('*')) {
            if (el.matches('iframe,frame,embed,object,fencedframe') && !(el as HTMLIFrameElement).contentDocument) frames.push(el);
            if (el.shadowRoot) look(el.shadowRoot);
         }
      };
      look(document);
      world.flowieHidden = frames.map((frame) => [frame, frame.style.visibility]);
      for (const frame of frames) frame.style.setProperty('visibility', 'hidden', 'important');
      return { title: clean(document.title), width: innerWidth };
   }

   const el = world.flowieRefs?.[(ask.n ?? 0) - 1];
   if (!el?.isConnected) return { problem: 'There is no such number on the page now. Read the page again.' };
   const label = labelOf(el);
   if (ask.act === 'value') return { label, value: valueOf(el) };
   if ((el as HTMLButtonElement).disabled) return { problem: `The ${label} is disabled.` };
   if (typeOf(el) === 'file') return { problem: 'Files cannot be chosen from here. Ask the user to do it.' };
   el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
   const boxed = [el, ...('labels' in el ? ((el as HTMLInputElement).labels ?? []) : [])];
   let covered = '';
   let point: { x: number; y: number } | undefined;
   for (const one of boxed) {
      const rect = [...one.getClientRects()].find(({ width, height }) => width > 1 && height > 1);
      if (!rect) continue;
      const at = { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) };
      let hit = document.elementFromPoint(at.x, at.y);
      while (hit?.shadowRoot?.elementFromPoint(at.x, at.y) && hit.shadowRoot.elementFromPoint(at.x, at.y) !== hit) hit = hit.shadowRoot.elementFromPoint(at.x, at.y);
      if (hit && boxed.some((box) => box.contains(hit))) {
         point = at;
         break;
      }
      covered = hit ? short(clean((hit as HTMLElement).innerText) || hit.tagName.toLowerCase(), 60) : '';
   }
   if (!point) return { problem: covered ? `The ${label} is covered by “${covered}”.` : `The ${label} cannot be seen on the page.` };
   if (ask.act === 'find') return { label, ...point };

   const text = ask.text ?? '';
   const tell = () => {
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
   };
   if (el instanceof HTMLSelectElement) {
      const option = [...el.options].find((one) => clean(one.text) === clean(text) || one.value === text);
      if (!option) return { problem: `The ${label} has no “${short(text)}”. It has: ${short([...el.options].map((one) => clean(one.text)).join(', '), 500)}` };
      el.value = option.value;
      tell();
      return { label, ...point };
   }
   const field = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement ? el : undefined;
   if (!field && !el.isContentEditable) return { problem: `Nothing can be typed in the ${label}.` };
   if (field?.readOnly) return { problem: `The ${label} is read-only.` };
   if (/^(?:checkbox|radio|button|submit|reset|image)$/.test(typeOf(el))) return { problem: `Nothing can be typed in the ${label}. Click it.` };
   el.focus({ preventScroll: true });
   // Fields that take no typed words get their value whole, as the page's framework expects it.
   // VI: Ô không nhận chữ gõ thì nhận cả giá trị, theo cách framework của trang chờ đợi.
   if (/^(?:date|time|month|week|datetime-local|color|range)$/.test(typeOf(el))) {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, text);
      tell();
      return { label, ...point };
   }
   if (field) field.select();
   else getSelection()?.selectAllChildren(el);
   // Goes through the page's editing, so its framework hears it, and works in a tab out of sight, where typed keys are lost.
   // VI: Đi qua phần soạn thảo của trang nên framework của trang nhận ra, và chạy được ở tab đang khuất, nơi phím gõ bị mất.
   if (text) document.execCommand('insertText', false, text);
   else document.execCommand('delete');
   return { label, ...point };
}
