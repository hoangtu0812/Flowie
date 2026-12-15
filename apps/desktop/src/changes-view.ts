import { ipcRenderer } from 'electron';
import type { Change, Changes, PullRequest } from './changes';
import { openDiff } from './code-view';
import {
   busy,
   call as ask,
   find,
   make,
   showFailure,
   taskOf,
   visible,
   type Failure,
} from './pane-page';
import type { Place } from './places';
import { taskFor } from './tasks-view';

const MOST_FILES = 500;

type Fields = Record<'message' | 'title' | 'body' | 'target', HTMLInputElement>;
const fields = (form: string) => find<HTMLFormElement>(form).elements as unknown as Fields;

let path: string;
let place: Place;
let changed: () => void;
let all = false;
let state: Changes | undefined;
const left = new Set<string>();

// What is known of each workspace's pull request. VI: Những gì đã biết về pull request của mỗi workspace.
export const pulls = new Map<string, PullRequest | undefined>();

async function call<T>(channel: string, ...values: unknown[]) {
   const asked = path;
   const { value, error }: { value?: T; error?: Failure } = await ask<T>(channel, asked, ...values);
   if (asked === path) showFailure('#changes-problem', error);
   return { value, ok: !error && asked === path };
}

const working = (act: () => Promise<unknown>) => busy('#changes', act);

export function openChanges(shown: Place) {
   if (path !== shown.path) {
      left.clear();
      find<HTMLFormElement>('#commit').reset();
      delete fields('#commit').message.dataset.touched;
      all = false;
      state = undefined;
      find('#pull-request').hidden = true;
      showFailure('#changes-problem');
   }
   [place, path] = [shown, shown.path];
   showTask();
   show();
   return reload();
}

// The message starts as the task, until the person writes their own.
// VI: Nội dung commit bắt đầu bằng tên task, cho tới khi người dùng tự viết.
export function showTask() {
   const task = path ? taskFor(path) : undefined;
   find('#task').hidden = !task;
   if (!task) return;
   find('#task-words').textContent = visible(`${task.code} · ${task.status}`);
   find('#open-task').title = task.url;
   const { message } = fields('#commit');
   if (!message.value && !message.dataset.touched) message.value = `${task.title} (${task.code})`;
}

async function reload() {
   // This also runs by itself, so it must not wipe the failure of something a person did.
   // VI: Việc này còn tự chạy, nên không được xoá lỗi của việc người dùng vừa làm.
   const [asked, wanted] = [path, all];
   const { value, error } = await ask<Changes>('changes', asked, wanted);
   if (asked !== path || wanted !== all) return;
   if (error) return showFailure('#changes-problem', error);
   state = value;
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
   find('#change-count').textContent = String(files.length);
   find('#changed').replaceChildren(...files.slice(0, MOST_FILES).map(fileItem));
   find('#more-files').hidden = files.length <= MOST_FILES;
   find('#file-count').textContent = String(files.length);
   find('#commit').hidden = find('#choose-all').hidden = all || !files.length;
   showChosen();

   find('#publish').hidden = !state;
   find('#branch').textContent = state?.branch ?? '';
   find('#unpushed').textContent = String(state?.unpushed ?? 0);
   find<HTMLButtonElement>('#push').disabled = !state?.unpushed && !!state?.isPublished;
   find('#base').textContent = state?.base ?? '';
   const commits = state?.commits ?? [];
   find('#commits').hidden = !commits.length;
   find('#commits ul').replaceChildren(
      ...commits.map(({ hash, subject }) =>
         make('li', {}, make('p', { title: subject }, visible(subject)), make('code', {}, hash))
      )
   );
   showPull();
}

// One that is still open is shown instead of offering another.
// VI: Cái đang mở thì được hiện ra, thay vì cho tạo thêm cái nữa.
export function showPull() {
   const pull = pulls.get(path);
   const open = !!pull && !['MERGED', 'CLOSED'].includes(pull.state ?? '');
   find('#request').hidden = open;
   find('#open-request').hidden = !open;
   find('#open-request').title = pull?.url ?? '';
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
   item.querySelector('button')!.addEventListener('click', () => openDiff(place, all, file));
   return item;
}

// Filled in from the commits; nothing is sent until the person presses Create.
// VI: Điền sẵn từ các commit; chưa gửi gì cho tới khi người dùng bấm Tạo.
async function openRequest() {
   all = false;
   await reload();
   if (!state) return;
   const { value, ok } = await call<PullRequest>('pull-request');
   if (!ok) return;
   pulls.set(path, value);
   showPull();
   if (!find('#open-request').hidden) return;
   const task = taskOf(path) ?? '';
   const first = state.commits.at(-1)?.subject ?? '';
   const { title, body, target } = fields('#pull-request');
   title.value = !task || first.includes(task) ? first : `${task}: ${first}`;
   const list = state.commits.map(({ subject }) => `- ${subject}`).reverse();
   body.value = [list.join('\n'), task && `Task: ${task}`].filter(Boolean).join('\n\n');
   target.value = state.base;
   find('#request-task').textContent = task;
   find('#left-out').hidden = !state.files.length;
   find('#pull-request').hidden = false;
   find('#pull-request').scrollIntoView({ block: 'nearest' });
}

export function prepareChanges(tell: () => void) {
   changed = tell;
   find('#changes').addEventListener('click', ({ target }) => {
      const button = (target as Element).closest<HTMLElement>('[data-all]');
      if (!button) return;
      all = button.dataset.all === 'true';
      void working(reload);
   });
   find('#reload').addEventListener('click', () => void working(reload));
   find('#choose-all input').addEventListener('change', ({ target }) => {
      left.clear();
      if (!(target as HTMLInputElement).checked) state!.files.forEach(({ name }) => left.add(name));
      show();
   });
   find('#commit').addEventListener('submit', (event) => {
      event.preventDefault();
      const alsoPush = (event.submitter as HTMLButtonElement | null)?.value === 'push';
      const { message } = fields('#commit');
      void working(async () => {
         if (!(await call('commit', chosen(), message.value.trim())).ok) return;
         message.value = '';
         message.dataset.touched = 'true';
         await reload();
         if (alsoPush && (await call('push')).ok) await reload();
         changed();
      });
   });
   fields('#commit').message.addEventListener('input', ({ target }) => {
      (target as HTMLElement).dataset.touched = 'true';
   });
   find('#open-task').addEventListener('click', ({ currentTarget }) =>
      ipcRenderer.send('link', (currentTarget as HTMLElement).title)
   );
   find('#push').addEventListener(
      'click',
      () =>
         void working(async () => {
            if ((await call('push')).ok) await reload();
            changed();
         })
   );
   find('#request').addEventListener('click', () =>
      working(openRequest).then(() => fields('#pull-request').title.focus())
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
      void working(async () => {
         const { value, ok } = await call<string>('create-pull-request', request);
         if (!ok) return;
         if (value) pulls.set(path, { url: value });
         find('#pull-request').hidden = true;
         await reload();
         changed();
      });
   });
}
