import { ipcRenderer } from 'electron';
import type { Agent } from './agents';
import type { Repository } from './git';
import {
   agentMark,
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
import type { Entry } from './sessions';
import type { Task } from './tasks';

const PAUSE = 250;

// What Flowie says about tasks seen so far; undefined when it knows no such task.
// VI: Những gì Flowie nói về các task đã gặp; undefined khi Flowie không có task đó.
const known = new Map<string, Task | undefined>();
export const taskFor = (path: string) => known.get(taskOf(path) ?? '');
export const taskNamed = (code?: string) => (code ? known.get(code) : undefined);
export const isUnknownTask = (code: string) => known.has(code) && !known.get(code);

type Made = { error?: Failure; made?: string };
type Folder = Omit<Repository, 'workspaces'> & { workspaces: Entry[] };
type Actions = {
   repositories: () => Folder[];
   go: (key: string) => void;
   create: (start: unknown) => Promise<Made>;
   addRepository: () => Promise<unknown>;
   start: (key: string, agent?: Agent) => void;
   changed: () => void;
};
let app: Actions;
let view = 'mine';

const workspaces = () => app.repositories().flatMap((entry) => entry.workspaces);
const taskOfEntry = ({ path, session }: Entry) => session?.task ?? taskOf(path);
// The session of a task, by its key. VI: Phiên của một task, theo khoá của nó.
const workspaceOf = (code: string) =>
   workspaces().find((entry) => taskOfEntry(entry) === code)?.key;

export async function learnTasks() {
   const codes = [...new Set(workspaces().map(taskOfEntry))].filter((code) => code !== undefined);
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
      separate: HTMLInputElement;
      branch: HTMLInputElement;
      base: HTMLInputElement;
      task: HTMLInputElement;
   };
}

// The agents a session can start, in the order offered; models are the names their command line takes.
// VI: Các agent mà phiên có thể mở, theo thứ tự hiện ra; model là tên mà dòng lệnh của chúng nhận.
const AGENT_CHOICES = [
   { id: 'claude', name: 'Claude Code', models: ['opus', 'sonnet', 'haiku'] },
   { id: 'codex', name: 'Codex', models: [] },
   { id: 'antigravity', name: 'Antigravity', models: [] },
   { id: 'terminal', name: 'Terminal', models: [] },
] as const;
type AgentChoice = (typeof AGENT_CHOICES)[number]['id'];

let agent: AgentChoice = 'claude';
let model = '';
let folders: string[] = [];
let installed: Record<string, boolean> = { terminal: true };

const usable = () => app.repositories().filter(({ missing }) => !missing);
const repositoryOf = (path: string) => usable().find((entry) => entry.path === path);

// Antigravity is listed so people see it is coming, but the app cannot start it yet.
// VI: Antigravity được liệt kê để người dùng biết sắp có, nhưng app chưa mở được nó.
const canStart = (id: string) => id !== 'antigravity' && installed[id] !== false;

function showAgent() {
   const choice = AGENT_CHOICES.find(({ id }) => id === agent)!;
   find('#agent-button').replaceChildren(
      agentMark(agent),
      make('span', {}, choice.name),
      make('span', { className: 'hint' }, model ? `· ${model}` : ''),
      make('span', { className: 'hint' }, '▾')
   );
   find('#agent-list').replaceChildren(
      ...AGENT_CHOICES.map(({ id, name, models }) => {
         const usableHere = canStart(id);
         const why =
            id === 'antigravity'
               ? say({ vi: 'Chưa hỗ trợ', en: 'Not supported yet' })
               : !usableHere
                 ? say({ vi: 'Chưa cài trên máy này', en: 'Not on this computer' })
                 : id === 'terminal'
                   ? say({ vi: 'Shell thường', en: 'Plain shell' })
                   : undefined;
         const item = make(
            'li',
            {
               role: 'option',
               ariaSelected: String(id === agent),
               ariaDisabled: String(!usableHere),
               data: { agent: id },
            },
            agentMark(id),
            make('strong', {}, name),
            why && make('span', { className: 'hint' }, why),
            models.length > 0 &&
               usableHere &&
               make(
                  'span',
                  { className: 'models' },
                  ...['', ...models].map((each) => {
                     const button = make(
                        'button',
                        {
                           type: 'button',
                           ariaPressed: String(id === agent && each === model),
                        },
                        each || say({ vi: 'Mặc định', en: 'Default' })
                     );
                     button.addEventListener('click', (event) => {
                        event.stopPropagation();
                        choose(id, each);
                     });
                     return button;
                  })
               )
         );
         if (usableHere) item.addEventListener('click', () => choose(id, ''));
         return item;
      })
   );
}

function choose(id: AgentChoice, chosen: string) {
   agent = id;
   model = chosen;
   find('#agent-list').hidden = true;
   showAgent();
}

function showFolders() {
   const list = folders.map((path, index) => {
      const repository = repositoryOf(path);
      const remove = make('button', { type: 'button', className: 'icon', title: 'Remove' }, '×');
      remove.addEventListener('click', () => {
         folders = folders.filter((other) => other !== path);
         showFolders();
      });
      return make(
         'li',
         {},
         make('strong', {}, nameOf(path)),
         make(
            'span',
            { className: 'hint' },
            repository?.plain
               ? say({ vi: 'không phải git', en: 'not git' })
               : repository?.branch && `· ${repository.branch}`
         ),
         index === 0
            ? make('span', { className: 'tag' }, say({ vi: 'chạy ở đây', en: 'runs here' }))
            : remove
      );
   });
   find('#session-folders').replaceChildren(...list);
   const rest = usable().filter(({ path }) => !folders.includes(path));
   find<HTMLSelectElement>('#folder-more').replaceChildren(
      ...rest.map(({ path }) => new Option(nameOf(path), path))
   );
   find('#folder-more').hidden = find('#folder-add').hidden = !rest.length || folders.length >= 5;
   // A branch can only be made where there is git. VI: Chỉ tạo được nhánh ở nơi có git.
   const git = folders.some((path) => !repositoryOf(path)?.plain);
   fields().separate.disabled = !git;
   if (!git) fields().separate.checked = false;
   follow();
}

// Filled in for the task a person came from; nothing is made until they press Start.
// VI: Điền sẵn theo task người dùng vừa chọn; chưa tạo gì cho tới khi họ bấm Bắt đầu.
export async function openCreate(task?: Task | string, wanted?: string) {
   if (!usable().length) await app.addRepository();
   if (!usable().length) return;
   form().reset();
   showFailure('#create-problem');
   const project = typeof task === 'object' ? task.project?.id : undefined;
   form().dataset.project = project ?? '';
   const places = [
      wanted,
      project && localStorage.getItem(`repository:${project}`),
      localStorage.getItem('repository'),
   ];
   const first = places.find((place) => usable().some(({ path }) => path === place));
   folders = [first ?? usable()[0].path];
   const last = localStorage.getItem('agent');
   agent = AGENT_CHOICES.some(({ id }) => id === last) ? (last as AgentChoice) : 'claude';
   model = '';
   fields().task.value = typeof task === 'object' ? task.code : (task ?? '');
   fields().branch.dataset.suggested = '';
   showAgent();
   showFolders();
   dialog().showModal();
   form()
      .querySelector<HTMLElement>(task ? '.main' : '#agent-button')!
      .focus();
   const { value } = await call<Record<string, boolean>>('agents');
   if (value) {
      installed = { ...value, terminal: true };
      if (!canStart(agent)) agent = 'terminal';
      showAgent();
   }
}

// Shows the branch part when asked for, and offers a branch name until the person writes one.
// VI: Hiện phần nhánh khi được chọn, và gợi ý tên nhánh cho tới khi người dùng tự đặt.
function follow() {
   const { separate, branch, base, task } = fields();
   find('#branch-part').hidden = !separate.checked;
   const code = task.value.trim().toLowerCase();
   const suggested = `feature/${code || 'session'}`;
   if (!branch.value || branch.value === branch.dataset.suggested) {
      branch.value = branch.dataset.suggested = suggested;
   }
   base.placeholder = repositoryOf(folders[0])?.base ?? 'main';
   const title = known.get(task.value.trim().toUpperCase())?.title;
   find('#task-title').textContent = title ? visible(title) : '';
}

async function create(event: Event) {
   event.preventDefault();
   const { separate, branch, base, task } = fields();
   const project = form().dataset.project;
   localStorage.setItem('repository', folders[0]);
   localStorage.setItem('agent', agent);
   if (project) localStorage.setItem(`repository:${project}`, folders[0]);
   const code = task.value.trim().toUpperCase();
   const { error, made } = await busy('#create form', () =>
      app.create({
         folders,
         agent,
         model,
         task: code || undefined,
         branch: separate.checked ? branch.value.trim() : '',
         base: base.value.trim(),
      })
   );
   showFailure('#create-problem', error);
   if (!made) return;
   dialog().close();
   app.go(made);
   app.start(made, agent === 'terminal' ? undefined : (agent as Agent));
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
   const open = workspaces().map((entry) => {
      const task = taskOfEntry(entry);
      const title = entry.session?.name || known.get(task ?? '')?.title;
      return {
         label: visible([task ?? nameOf(entry.path), title].filter(Boolean).join(' ')),
         hint: entry.branch,
         act: () => app.go(entry.key),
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
   form().addEventListener('input', follow);
   form().addEventListener('submit', (event) => void create(event));
   find('#cancel').addEventListener('click', () => dialog().close());
   find('#agent-button').addEventListener('click', () => {
      find('#agent-list').hidden = !find('#agent-list').hidden;
   });
   // A folder added from here joins this session at once. VI: Thư mục thêm từ đây vào ngay phiên này.
   find('#folder-other').addEventListener('click', async () => {
      const before = new Set(usable().map(({ path }) => path));
      await app.addRepository();
      const added = usable().find(({ path }) => !before.has(path));
      if (added && folders.length < 5) folders = [...folders, added.path];
      showFolders();
   });
   find('#folder-add').addEventListener('click', () => {
      const chosen = find<HTMLSelectElement>('#folder-more').value;
      if (chosen && !folders.includes(chosen)) folders = [...folders, chosen];
      showFolders();
   });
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
