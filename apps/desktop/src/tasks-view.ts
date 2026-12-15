import { ipcRenderer } from 'electron';
import type { Agent } from './agents';
import type { Repository } from './git';
import {
   busy,
   call,
   find,
   language,
   make,
   nameOf,
   say,
   showFailure,
   taskOf,
   visible,
   type Failure,
} from './pane-page';
import type { Task } from './tasks';

const PAUSE = 250;

// What Flowie says about tasks seen so far; undefined when it knows no such task.
// VI: Những gì Flowie nói về các task đã gặp; undefined khi Flowie không có task đó.
const known = new Map<string, Task | undefined>();
export const taskFor = (path: string) => known.get(taskOf(path) ?? '');
export const isUnknownTask = (code: string) => known.has(code) && !known.get(code);

type Made = { error?: Failure; made?: string };
type Actions = {
   repositories: () => Repository[];
   go: (path: string) => void;
   create: (start: unknown) => Promise<Made>;
   addRepository: () => Promise<unknown>;
   start: (path: string, agent?: Agent) => void;
   changed: () => void;
};
let app: Actions;
let view = 'mine';

const workspaces = () => app.repositories().flatMap((entry) => entry.workspaces);
const workspaceOf = (code: string) => workspaces().find(({ path }) => taskOf(path) === code)?.path;

export async function learnTasks() {
   const codes = [...new Set(workspaces().map(({ path }) => taskOf(path)))].filter(
      (code) => code !== undefined
   );
   if (!codes.length) return;
   const { value } = await call<Task[]>('find-tasks', codes);
   if (!value) return;
   for (const code of codes) known.set(code, undefined);
   for (const task of value) known.set(task.code, task);
   app.changed();
}

let asked = 0;
export async function loadTasks() {
   const turn = ++asked;
   const query = find<HTMLInputElement>('#find-task').value.trim();
   const project = find<HTMLSelectElement>('#project').value;
   find('#project').hidden = view !== 'project';
   for (const button of document.querySelectorAll<HTMLElement>('[data-tasks]')) {
      button.ariaPressed = String(button.dataset.tasks === view);
   }
   if (view === 'open') {
      const words = query.toLowerCase();
      const list = [...known.values()].filter(
         (task) =>
            task &&
            workspaceOf(task.code) &&
            `${task.code} ${task.title}`.toLowerCase().includes(words)
      ) as Task[];
      showFailure('#tasks-problem');
      return showTasks(list);
   }
   const wanted = { query, project: view === 'project' ? project : undefined };
   const { value, error } = await call<{ tasks: Task[]; total?: number }>('tasks', wanted);
   if (turn !== asked) return;
   showFailure('#tasks-problem', error);
   if (!value) return;
   for (const task of value.tasks) known.set(task.code, task);
   if (view === 'mine' && !query) {
      find('#task-count').textContent = String(value.total ?? value.tasks.length);
   }
   showTasks(value.tasks, value.total);
}

const dotOf = (task: Task) => {
   const dot = make('i', { className: 'dot' });
   if (CSS.supports('color', task.color)) dot.style.background = task.color;
   return dot;
};

function showTasks(tasks: Task[], total = tasks.length) {
   find('#no-tasks').hidden = tasks.length > 0;
   find('#more-tasks').hidden = total <= tasks.length;
   find('#shown-tasks').textContent = `${tasks.length}/${total}`;
   find('#task-list').replaceChildren(
      ...tasks.map((task) => {
         const path = workspaceOf(task.code);
         const act = make(
            'button',
            { data: { task: task.code } },
            path
               ? say({ vi: 'Mở workspace', en: 'Open workspace' })
               : say({ vi: 'Bắt đầu →', en: 'Start →' })
         );
         act.addEventListener('click', () => (path ? app.go(path) : void openCreate(task)));
         const title = make(
            'button',
            { className: 'title', title: task.title },
            visible(task.title)
         );
         title.addEventListener('click', () => ipcRenderer.send('link', task.url));
         return make(
            'li',
            {},
            dotOf(task),
            make('code', {}, task.code),
            title,
            make('span', { className: 'tag' }, visible(task.status)),
            make('span', { className: 'hint' }, visible(task.project?.name ?? '')),
            act
         );
      })
   );
}

async function showProjects() {
   const select = find<HTMLSelectElement>('#project');
   if (!select.options.length) {
      const { value, error } = await call<{ id: string; name: string }[]>('projects');
      showFailure('#tasks-problem', error);
      select.replaceChildren(...(value ?? []).map(({ id, name }) => new Option(visible(name), id)));
      const last = localStorage.getItem('project');
      if (value?.some(({ id }) => id === last)) select.value = last!;
   }
   await loadTasks();
}

const dialog = () => find<HTMLDialogElement>('#create');
const form = () => find<HTMLFormElement>('#create form');
function fields() {
   return form().elements as unknown as {
      repository: HTMLSelectElement;
      agent: HTMLSelectElement;
      from: RadioNodeList;
      task: HTMLInputElement;
      existing: HTMLInputElement;
      name: HTMLInputElement;
      base: HTMLInputElement;
      branch: HTMLInputElement;
   };
}

// Filled in for the task a person came from; nothing is made until they press Create.
// VI: Điền sẵn theo task người dùng vừa chọn; chưa tạo gì cho tới khi họ bấm Tạo.
export async function openCreate(task?: Task | string, wanted?: string) {
   const usable = () => app.repositories().filter(({ missing }) => !missing);
   if (!usable().length) await app.addRepository();
   if (!usable().length) return;
   form().reset();
   showFailure('#create-problem');
   const { repository, agent, from, task: code, branch } = fields();
   repository.replaceChildren(...usable().map(({ path }) => new Option(nameOf(path), path)));
   const project = typeof task === 'object' ? task.project?.id : undefined;
   form().dataset.project = project ?? '';
   const places = [
      wanted,
      project && localStorage.getItem(`repository:${project}`),
      localStorage.getItem('repository'),
   ];
   const last = places.find((place) => usable().some(({ path }) => path === place));
   if (last) repository.value = last;
   agent.value = localStorage.getItem('agent') ?? 'claude';
   from.value = 'task';
   code.value = typeof task === 'object' ? task.code : (task ?? '');
   branch.dataset.suggested = '';
   follow();
   suggestBase();
   dialog().showModal();
   (task ? form().querySelector<HTMLElement>('.main')! : code).focus();
}

// Shows what belongs to the way chosen, and offers a name for the branch until the person writes one.
// VI: Hiện đúng phần của cách đã chọn, và gợi ý tên nhánh cho tới khi người dùng tự đặt.
function follow() {
   const { from, task, name, branch } = fields();
   for (const label of form().querySelectorAll<HTMLElement>('[data-from]')) {
      const used = label.dataset.from!.split(' ').includes(from.value);
      label.hidden = !used;
      label.querySelector('input')!.disabled = !used;
   }
   const source = { task, name }[from.value]?.value.trim().toLowerCase();
   if (!branch.value || branch.value === branch.dataset.suggested) {
      branch.value = branch.dataset.suggested = source ? `feature/${source}` : '';
   }
   const title = known.get(task.value.trim().toUpperCase())?.title;
   find('#task-title').textContent = from.value === 'task' && title ? visible(title) : '';
   describe();
}

function describe() {
   const { from, branch, base } = fields();
   const [name, start] = [branch.value || '…', base.value || '…'];
   const own = {
      vi: `Nhánh ${name}, từ ${start} mới nhất`,
      en: `Branch ${name}, from the newest ${start}`,
   };
   const other = { vi: `So sánh với ${start}`, en: `Compared with ${start}` };
   find('#create summary').replaceChildren(say(from.value === 'branch' ? other : own));
}

function suggestBase() {
   const { repository, base } = fields();
   const chosen = app.repositories().find(({ path }) => path === repository.value);
   base.value = chosen?.base ?? '';
   describe();
   void call<string[]>('branches', repository.value).then(({ value }) =>
      find('#branches').replaceChildren(...(value ?? []).map((name) => new Option('', name)))
   );
}

async function create(event: Event) {
   event.preventDefault();
   const { repository, agent, from, task, existing, name, base, branch } = fields();
   const project = form().dataset.project;
   localStorage.setItem('repository', repository.value);
   localStorage.setItem('agent', agent.value);
   if (project) localStorage.setItem(`repository:${project}`, repository.value);
   const { error, made } = await busy('#create form', () =>
      app.create({
         repository: repository.value,
         from: from.value,
         name: from.value === 'task' ? task.value.trim().toUpperCase() : name.value.trim(),
         base: base.value.trim(),
         branch: (from.value === 'branch' ? existing : branch).value.trim(),
      })
   );
   showFailure('#create-problem', error);
   if (!made) return;
   dialog().close();
   app.go(made);
   if (agent.value !== 'none') app.start(made, (agent.value || undefined) as Agent | undefined);
   void learnTasks();
}

type Jump = { label: string; hint: string; act: () => void };
let jumps: Jump[] = [];
let chosen = 0;
let looking = 0;

function showJumps() {
   chosen = Math.min(chosen, Math.max(0, jumps.length - 1));
   find('#jumps').replaceChildren(
      ...jumps.map(({ label, hint, act }, index) => {
         const item = make(
            'li',
            { id: `jump-${index}`, role: 'option', ariaSelected: String(index === chosen) },
            make('span', {}, label),
            make('span', { className: 'hint' }, hint)
         );
         item.addEventListener('click', () => {
            find<HTMLDialogElement>('#quick').close();
            act();
         });
         return item;
      })
   );
   find('#quick input').setAttribute('aria-activedescendant', jumps.length ? `jump-${chosen}` : '');
   find(`#jump-${chosen}`)?.scrollIntoView({ block: 'nearest' });
}

// Workspaces at once, and tasks when Flowie has answered. VI: Workspace có ngay, task có khi Flowie trả lời.
async function look() {
   const turn = ++looking;
   const query = find<HTMLInputElement>('#quick input').value.trim();
   const words = query.toLowerCase();
   const open = workspaces().map(({ path, branch }) => {
      const title = known.get(taskOf(path) ?? '')?.title;
      return {
         label: visible([taskOf(path) ?? nameOf(path), title].filter(Boolean).join(' ')),
         hint: branch,
         act: () => app.go(path),
      };
   });
   jumps = open.filter(({ label, hint }) => `${label} ${hint}`.toLowerCase().includes(words));
   chosen = 0;
   showJumps();
   if (!query) return;
   await new Promise((resolve) => setTimeout(resolve, PAUSE));
   if (turn !== looking) return;
   const { value } = await call<{ tasks: Task[] }>('tasks', { query });
   if (turn !== looking || !value) return;
   for (const task of value.tasks) known.set(task.code, task);
   jumps.push(
      ...value.tasks
         .filter(({ code }) => !workspaceOf(code))
         .map((task) => ({
            label: visible(`${task.code} ${task.title}`),
            hint: language() === 'en' ? 'New workspace' : 'Tạo workspace',
            act: () => void openCreate(task),
         }))
   );
   showJumps();
}

export function openQuick() {
   const quick = find<HTMLDialogElement>('#quick');
   if (quick.open || dialog().open) return;
   quick.querySelector('input')!.value = '';
   quick.showModal();
   void look();
}

export function prepareTasks(actions: Actions) {
   app = actions;
   for (const button of document.querySelectorAll<HTMLElement>('[data-tasks]')) {
      button.addEventListener('click', () => {
         view = button.dataset.tasks!;
         void (view === 'project' ? showProjects() : loadTasks());
      });
   }
   find('#project').addEventListener('change', ({ target }) => {
      localStorage.setItem('project', (target as HTMLSelectElement).value);
      void loadTasks();
   });
   let timer: number;
   find('#find-task').addEventListener('input', () => {
      clearTimeout(timer);
      timer = window.setTimeout(() => void loadTasks(), PAUSE);
   });
   form().addEventListener('input', ({ target }) =>
      (target as HTMLElement).matches('[name=repository]') ? suggestBase() : follow()
   );
   form().addEventListener('submit', (event) => void create(event));
   find('#cancel').addEventListener('click', () => dialog().close());
   const quick = find<HTMLDialogElement>('#quick');
   quick.addEventListener('input', () => void look());
   quick.addEventListener('keydown', (event) => {
      const way = { ArrowDown: 1, ArrowUp: -1 }[event.key];
      if (way && jumps.length) {
         event.preventDefault();
         chosen = (chosen + way + jumps.length) % jumps.length;
         showJumps();
      }
      if (event.key === 'Enter') {
         event.preventDefault();
         find(`#jump-${chosen}`)?.click();
      }
   });
}
