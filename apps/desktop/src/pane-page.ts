import { ipcRenderer } from 'electron';
import { AGENT_MARKS } from './agent-marks';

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
export function agentMark(agent: string) {
   const mark = make('span', { className: 'agent', data: { agent } });
   mark.innerHTML = AGENT_MARKS[agent] ?? AGENT_MARKS.terminal;
   return mark;
}
