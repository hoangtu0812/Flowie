import { ipcRenderer } from 'electron';
import type { Change, Changes, Diff } from './changes';
import { find, language, showFailure, taskOf, type Failure } from './pane-page';

const MOST_FILES = 500;

type Fields = Record<'message' | 'title' | 'body' | 'target', HTMLInputElement>;
const fields = (form: string) => find<HTMLFormElement>(form).elements as unknown as Fields;

let path: string;
let all = false;
let state: Changes | undefined;
const left = new Set<string>();
const requests = new Map<string, string>();

// Characters that hide, or that turn the direction of the text so code reads as something else, are
// written out. VI: Ký tự ẩn, hoặc đảo chiều chữ làm mã đọc ra thành thứ khác, được viết hẳn ra.
const visible = (text: string) =>
   text.replace(
      /(?!\t|\r$)[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu,
      (character) => `‹U+${character.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}›`
   );

async function call<T>(channel: string, ...values: unknown[]) {
   const asked = path;
   const { value, error } = (await ipcRenderer.invoke(channel, asked, ...values)) as {
      value?: T;
      error?: Failure;
   };
   if (asked === path) showFailure('#changes-problem', error);
   return { value, ok: !error && asked === path };
}

// One thing at a time: nothing can be pressed until git has answered.
// VI: Mỗi lúc một việc: không bấm được gì cho tới khi git trả lời.
async function busy(act: () => Promise<unknown>) {
   const view = find('#changes');
   view.inert = true;
   view.ariaBusy = 'true';
   try {
      await act();
   } finally {
      view.inert = false;
      view.ariaBusy = 'false';
   }
}

export function openChanges(workspace: string) {
   if (path !== workspace) {
      left.clear();
      find<HTMLFormElement>('#commit').reset();
   }
   path = workspace;
   all = false;
   state = undefined;
   find('#pull-request').hidden = true;
   show();
   showFailure('#changes-problem');
   return busy(reload);
}

async function reload() {
   const { value, ok } = await call<Changes>('changes', all);
   if (ok) state = value;
   show();
}

function show() {
   const files = state?.files ?? [];
   for (const button of document.querySelectorAll<HTMLElement>('#changes [data-all]')) {
      button.ariaPressed = String((button.dataset.all === 'true') === all);
   }
   for (const name of document.querySelectorAll('#changes [data-name=base]')) {
      name.textContent = state?.base ?? '';
   }
   find('#no-changes').hidden = !state || files.length > 0;
   find('#files').replaceChildren(...files.slice(0, MOST_FILES).map(fileItem));
   find('#more-files').hidden = files.length <= MOST_FILES;
   find('#file-count').textContent = String(files.length);
   find('#commit').hidden = find('#choose-all').hidden = all || !files.length;
   showChosen();

   find('#publish').hidden = !state;
   find('#branch').textContent = state?.branch ?? '';
   find('#unpushed').textContent = String(state?.unpushed ?? 0);
   find<HTMLButtonElement>('#push').disabled = !state?.unpushed && !!state?.isPublished;
   const link = requests.get(`${path}\n${state?.branch}`);
   find('#request').hidden = !!link;
   find('#open-request').hidden = !link;
   find('#open-request').title = link ?? '';
}

const chosen = () => (state?.files ?? []).filter(({ name }) => !left.has(name));

function showChosen() {
   const [some, every] = [chosen().length, state?.files.length];
   const box = find<HTMLInputElement>('#choose-all input');
   box.checked = some === every;
   box.indeterminate = some > 0 && some !== every;
   find('#chosen').textContent = String(some);
   find<HTMLButtonElement>('#commit .main').disabled = !some;
}

function fileItem(file: Change) {
   const { name, status, added, removed } = file;
   const item = find<HTMLTemplateElement>('#file').content.firstElementChild!.cloneNode(
      true
   ) as HTMLElement;
   const part = (which: string) => item.querySelector<HTMLElement>(`[data-name=${which}]`)!;
   part('status').textContent = status === '?' ? 'A' : status;
   part('name').textContent = visible(name);
   part('added').textContent = added === undefined ? '' : `+${added}`;
   part('removed').textContent = removed === undefined ? '' : `−${removed}`;
   const box = item.querySelector('input')!;
   box.hidden = all;
   box.checked = !left.has(name);
   box.ariaLabel = name;
   box.addEventListener('change', () => {
      if (box.checked) left.delete(name);
      else left.add(name);
      showChosen();
   });
   const button = item.querySelector('button')!;
   button.addEventListener('click', async () => {
      const open = item.querySelector('.diff');
      button.ariaExpanded = String(!open);
      if (open) return open.remove();
      const holder = Object.assign(document.createElement('div'), { className: 'diff' });
      item.append(holder);
      const { value } = await call<Diff>('diff', all, file);
      if (value) holder.append(...diffLines(value));
      else holder.remove();
   });
   return item;
}

// Everything in a diff is put on the page as text, never as markup.
// VI: Mọi thứ trong diff được đưa lên trang dưới dạng chữ, không bao giờ là mã HTML.
function diffLines({ lines, cut, binary }: Diff) {
   const text = document.createElement('pre');
   const kinds: Record<string, string> = { '+': 'added', '-': 'removed', '@': 'place' };
   for (const line of lines) {
      const row = Object.assign(document.createElement('span'), {
         className: kinds[line[0]] ?? '',
      });
      row.textContent = visible(line) || ' ';
      text.append(row);
   }
   const note = document.createElement('p');
   const words = binary
      ? { vi: 'File nhị phân, không có nội dung để xem.', en: 'A binary file: nothing to read.' }
      : cut
        ? {
             vi: 'File quá lớn nên chỉ hiện một phần. Mở thư mục để xem hết.',
             en: 'Too large, so only a part is shown. Open the folder to see it all.',
          }
        : !lines.length && { vi: 'Không có dòng nào thay đổi.', en: 'No line has changed.' };
   if (words) note.textContent = words[language()];
   return [...(lines.length ? [text] : []), ...(words ? [note] : [])];
}

// Filled in from the commits; nothing is sent until the person presses Create.
// VI: Điền sẵn từ các commit; chưa gửi gì cho tới khi người dùng bấm Tạo.
async function openRequest() {
   all = false;
   await reload();
   if (!state) return;
   const { value, ok } = await call<string>('find-pull-request');
   if (!ok) return;
   if (value) {
      requests.set(`${path}\n${state.branch}`, value);
      return show();
   }
   const task = taskOf(path) ?? '';
   const first = state.subjects.at(-1) ?? '';
   const { title, body, target } = fields('#pull-request');
   title.value = !task || first.includes(task) ? first : `${task}: ${first}`;
   const list = state.subjects.map((subject) => `- ${subject}`).reverse();
   body.value = [list.join('\n'), task && `Task: ${task}`].filter(Boolean).join('\n\n');
   target.value = state.base;
   find('#request-task').textContent = task;
   find('#left-out').hidden = !state.files.length;
   find('#pull-request').hidden = false;
   find('#pull-request').scrollIntoView({ block: 'nearest' });
}

export function prepareChanges() {
   find('#changes').addEventListener('click', ({ target }) => {
      const button = (target as Element).closest<HTMLElement>('[data-all]');
      if (!button) return;
      all = button.dataset.all === 'true';
      void busy(reload);
   });
   find('#reload').addEventListener('click', () => void busy(reload));
   find('#choose-all input').addEventListener('change', ({ target }) => {
      left.clear();
      if (!(target as HTMLInputElement).checked) state!.files.forEach(({ name }) => left.add(name));
      show();
   });
   find('#commit').addEventListener('submit', (event) => {
      event.preventDefault();
      const { message } = fields('#commit');
      void busy(async () => {
         if (!(await call('commit', chosen(), message.value.trim())).ok) return;
         message.value = '';
         await reload();
      });
   });
   find('#push').addEventListener(
      'click',
      () => void busy(async () => (await call('push')).ok && reload())
   );
   find('#request').addEventListener('click', () =>
      busy(openRequest).then(() => fields('#pull-request').title.focus())
   );
   find('#cancel-request').addEventListener('click', () => (find('#pull-request').hidden = true));
   find('#open-request').addEventListener('click', ({ currentTarget }) =>
      ipcRenderer.send('link', (currentTarget as HTMLElement).title)
   );
   find('#pull-request').addEventListener('submit', (event) => {
      event.preventDefault();
      const { title, body, target } = fields('#pull-request');
      const request = {
         title: title.value.trim(),
         body: body.value,
         base: target.value.trim(),
      };
      void busy(async () => {
         const { value, ok } = await call<string>('create-pull-request', request);
         if (!ok) return;
         if (value) requests.set(`${path}\n${state!.branch}`, value);
         find('#pull-request').hidden = true;
         await reload();
      });
   });
}
