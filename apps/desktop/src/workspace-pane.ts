import { ipcRenderer } from 'electron';
import type { Repository } from './git';

const STEP = 24;
// The same list is in preload.ts. VI: Danh sách này cũng có trong preload.ts.
const COLORS = [
   '--container',
   '--foreground',
   '--muted-foreground',
   '--border',
   '--accent',
   '--ring',
];

function setLanguage(lang: 'vi' | 'en') {
   document.documentElement.lang = lang;
   for (const element of document.querySelectorAll<HTMLElement>('[data-vi]')) {
      element.title = element.ariaLabel = element.dataset[lang]!;
   }
}

// These values come from the Flowie page, so only a known language and real colours are taken.
// VI: Các giá trị này đến từ trang Flowie, nên chỉ nhận ngôn ngữ đã biết và đúng là màu.
ipcRenderer.on('theme', (_event, theme) => {
   const { style } = document.documentElement;
   setLanguage(theme?.lang === 'en' ? 'en' : 'vi');
   style.colorScheme = theme?.scheme === 'dark' ? 'dark' : 'light';
   for (const name of COLORS) {
      const color = String(theme?.colors?.[name]);
      if (CSS.supports('color', color)) style.setProperty(name, color);
      else style.removeProperty(name);
   }
});

type State = {
   repositories: Repository[];
   task?: string;
   error?: { vi?: string; en?: string; detail?: string };
};

const find = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const nameOf = (path: string) => path.split(/[\\/]/).pop()!;
let repositories: Repository[] = [];
let current: string | undefined;

function fill(template: string, act: string, texts: Record<string, string>) {
   const item = find<HTMLTemplateElement>(template).content.cloneNode(true) as DocumentFragment;
   for (const [name, text] of Object.entries(texts)) {
      item.querySelector(`[data-name='${name}']`)!.textContent = text;
   }
   for (const button of item.querySelectorAll<HTMLElement>('button')) button.dataset.value = act;
   return item.firstElementChild as HTMLElement;
}

function show(state: State) {
   repositories = state.repositories;
   const { error } = state;
   const problem = find('#problem');
   problem.hidden = !error;
   problem.textContent =
      error?.detail ?? error?.[document.documentElement.lang === 'en' ? 'en' : 'vi'] ?? '';

   const workspaces = repositories.flatMap(({ path, workspaces }) =>
      workspaces.map((entry) => ({ ...entry, repository: nameOf(path), task: nameOf(entry.path) }))
   );
   find('#workspaces').replaceChildren(
      ...workspaces.map(({ path, branch, repository, task }) => {
         const item = fill('#workspace', path, { task, branch: `${repository} · ${branch}` });
         if (task === current || task.startsWith(`${current}-`)) item.ariaCurrent = 'true';
         return item;
      })
   );
   find('#repositories').replaceChildren(
      ...repositories.map(({ path, remote = path, missing }) => {
         const item = fill('#repository', path, { name: nameOf(path), remote });
         item.querySelector<HTMLElement>("[data-name='missing']")!.hidden = !missing;
         return item;
      })
   );
   for (const text of document.querySelectorAll<HTMLElement>('.none')) {
      text.hidden = workspaces.length > 0;
   }
   find('#empty').hidden = repositories.length > 0;
   find('#lists').hidden = find('#new').hidden = !repositories.length;
   setLanguage(document.documentElement.lang as 'vi' | 'en');
}

async function ask(channel: string, value?: unknown) {
   const main = find('main');
   main.inert = true;
   main.ariaBusy = 'true';
   try {
      const state: State = await ipcRenderer.invoke(channel, value);
      if (state.task) current = state.task;
      show(state);
      const existing = find("[aria-current='true']");
      if (state.task) find('form').hidden = true;
      if (state.task && !existing) openForm();
      existing?.scrollIntoView({ block: 'nearest' });
      return !state.error;
   } finally {
      main.inert = false;
      main.ariaBusy = 'false';
   }
}

// Filled in for the task a person came from; nothing is made until they press Create.
// VI: Điền sẵn theo task người dùng vừa mở; chưa tạo gì cho tới khi họ bấm Tạo.
function openForm() {
   const form = find<HTMLFormElement>('form');
   const usable = repositories.filter(({ missing }) => !missing);
   if (!usable.length) return;
   const { task, repository, branch } = fields(form);
   repository.replaceChildren(...usable.map(({ path }) => new Option(nameOf(path), path)));
   const last = localStorage.getItem('repository');
   if (usable.some(({ path }) => path === last)) repository.value = last!;
   task.value = current ?? '';
   branch.value = '';
   form.hidden = false;
   suggestBase();
   suggestBranch();
   (current ? form.querySelector<HTMLElement>('.main')! : task).focus();
}

function fields(form: HTMLFormElement) {
   return form.elements as unknown as {
      task: HTMLInputElement;
      repository: HTMLSelectElement;
      base: HTMLInputElement;
      branch: HTMLInputElement;
   };
}

function suggestBase() {
   const { repository, base } = fields(find('form'));
   base.value = repositories.find(({ path }) => path === repository.value)?.base ?? '';
}

// The name follows the task until a person writes their own.
// VI: Tên nhánh đi theo mã task cho tới khi người dùng tự đặt tên.
function suggestBranch() {
   const { task, branch } = fields(find('form'));
   if (branch.value !== (branch.dataset.suggested ?? '') && branch.value) return;
   const name = task.value.trim() && `feature/${task.value.trim().toLowerCase()}`;
   branch.value = branch.dataset.suggested = name;
}

addEventListener('DOMContentLoaded', () => {
   setLanguage('vi');
   const divider = document.getElementById('divider')!;
   const resize = (width: number) => {
      ipcRenderer.send('width', width);
      localStorage.setItem('width', String(width));
   };
   const saved = Number(localStorage.getItem('width'));
   if (saved) resize(saved);

   divider.addEventListener('pointerdown', (start) => {
      const width = innerWidth;
      const drag = (event: PointerEvent) => resize(width + start.screenX - event.screenX);
      divider.setPointerCapture(start.pointerId);
      divider.addEventListener('pointermove', drag);
      divider.addEventListener(
         'lostpointercapture',
         () => divider.removeEventListener('pointermove', drag),
         { once: true }
      );
   });
   divider.addEventListener('keydown', ({ key }) => {
      if (key === 'ArrowLeft') resize(innerWidth + STEP);
      if (key === 'ArrowRight') resize(innerWidth - STEP);
   });
   const describe = () => divider.setAttribute('aria-valuenow', String(innerWidth));
   addEventListener('resize', describe);
   describe();

   document.getElementById('close')!.addEventListener('click', () => ipcRenderer.send('close'));

   const form = find<HTMLFormElement>('form');
   const { task, repository, base, branch } = fields(form);
   task.addEventListener('input', suggestBranch);
   repository.addEventListener('change', suggestBase);
   form.addEventListener('submit', async (event) => {
      event.preventDefault();
      current = task.value.trim().toUpperCase();
      localStorage.setItem('repository', repository.value);
      const made = await ask('create-workspace', {
         repository: repository.value,
         task: current,
         base: base.value.trim(),
         branch: branch.value.trim(),
      });
      if (made) form.hidden = true;
   });
   find('#cancel').addEventListener('click', () => (form.hidden = true));
   find('#new').addEventListener('click', openForm);
   document.body.addEventListener('click', ({ target }) => {
      const { act, value } = (target as Element).closest<HTMLElement>('[data-act]')?.dataset ?? {};
      if (act) void ask(act, value);
   });
   ipcRenderer.on('task', () => void ask('load'));
   void ask('load');
});
