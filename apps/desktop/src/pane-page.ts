import { ipcRenderer } from 'electron';

export type Failure = { vi?: string; en?: string; detail?: string };
type Words = { vi: string; en: string };

export const find = <T extends HTMLElement>(selector: string) =>
   document.querySelector<T>(selector)!;
export const nameOf = (path: string) => path.split(/[\\/]/).pop()!;
export const language = () => (document.documentElement.lang === 'en' ? 'en' : 'vi');

// The folder is named after the task, with a number when it is not the first.
// VI: Thư mục mang tên task, thêm số nếu không phải cái đầu tiên.
export const taskOf = (path: string) =>
   /^([A-Z][A-Z0-9]{0,11}-\d{1,9})(-\d+)?$/.exec(nameOf(path))?.[1];

export function showFailure(selector: string, error?: Failure) {
   const problem = find(selector);
   problem.hidden = !error;
   problem.querySelector('span')!.textContent = error?.detail ?? error?.[language()] ?? '';
}

// Children are added as text, never as markup. VI: Phần con được thêm dưới dạng chữ, không bao giờ là HTML.
export function make<K extends keyof HTMLElementTagNameMap>(
   tag: K,
   values: Partial<HTMLElementTagNameMap[K]> & { data?: Record<string, string> } = {},
   ...children: (Node | string | undefined | false)[]
) {
   const { data, ...rest } = values;
   const element = document.createElement(tag);
   Object.assign(element, rest);
   Object.assign(element.dataset, data);
   element.append(...children.filter((child) => child !== undefined && child !== false));
   return element;
}

// Both languages are on the page, and the style shows one, so switching needs nothing drawn again.
// VI: Cả hai ngôn ngữ đều có trên trang và style chỉ hiện một, nên đổi ngôn ngữ không phải vẽ lại.
export const say = ({ vi, en }: Words) =>
   make('span', {}, make('span', { lang: 'vi' }, vi), make('span', { lang: 'en' }, en));

export const named = <T extends HTMLElement>(element: T, words: Words) => {
   Object.assign(element.dataset, words);
   element.title = element.ariaLabel = words[language()];
   return element;
};

export async function call<T>(channel: string, ...values: unknown[]) {
   return (await ipcRenderer.invoke(channel, ...values)) as { value?: T; error?: Failure };
}

// One thing at a time: nothing in there can be pressed until it has ended.
// VI: Mỗi lúc một việc: không bấm được gì trong đó cho tới khi xong.
export async function busy<T>(selector: string, act: () => Promise<T>) {
   const view = find(selector);
   view.inert = true;
   view.ariaBusy = 'true';
   try {
      return await act();
   } finally {
      view.inert = false;
      view.ariaBusy = 'false';
   }
}

// Characters that hide, or that turn the direction of the text so code reads as something else, are
// written out. VI: Ký tự ẩn, hoặc đảo chiều chữ làm mã đọc ra thành thứ khác, được viết hẳn ra.
export const visible = (text: string) =>
   text.replace(
      /(?!\t|\r$)[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu,
      (character) => `‹U+${character.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}›`
   );

const STEP = 24;

// Tells how far a divider is moved, by the mouse or the arrow keys.
// VI: Cho biết đường chia được dời bao xa, bằng chuột hoặc phím mũi tên.
export function onDivide(
   divider: HTMLElement,
   upright: boolean,
   start: () => (by: number) => void
) {
   divider.role = 'separator';
   divider.tabIndex = 0;
   divider.ariaOrientation = upright ? 'vertical' : 'horizontal';
   divider.addEventListener('pointerdown', (down) => {
      const move = start();
      const drag = (event: PointerEvent) =>
         move(upright ? event.screenX - down.screenX : event.screenY - down.screenY);
      divider.setPointerCapture(down.pointerId);
      divider.addEventListener('pointermove', drag);
      divider.addEventListener(
         'lostpointercapture',
         () => divider.removeEventListener('pointermove', drag),
         { once: true }
      );
   });
   divider.addEventListener('keydown', ({ key }) => {
      const keys = upright ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown'];
      if (keys.includes(key)) start()(key === keys[0] ? -STEP : STEP);
   });
}

// The mark of each agent. These strings are the app's own and hold nothing a person wrote.
// VI: Dấu của từng agent. Các chuỗi này là của app, không chứa gì do người dùng viết.
const MARKS: Record<string, string> = {
   claude:
      '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2l1.6 6.4L20 7l-4.8 4.6L20 17l-6.4-1.4L12 22l-1.6-6.4L4 17l4.8-5.4L4 7l6.4 1.4z"/></svg>',
   codex: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3l7.8 4.5v9L12 21l-7.8-4.5v-9z"/><path d="M12 8v8M8.5 10l7 4M15.5 10l-7 4"/></svg>',
   antigravity:
      '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 3l8 18h-4l-4-9-4 9H4z"/></svg>',
   terminal:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M5 7l5 5-5 5M12 17h7"/></svg>',
};

export function agentMark(agent: string) {
   const mark = make('span', { className: 'agent', data: { agent } });
   mark.innerHTML = MARKS[agent] ?? MARKS.terminal;
   return mark;
}
