import { ipcRenderer } from 'electron';
import terminalStyle from '@xterm/xterm/css/xterm.css';
import type { Agent } from './agents';
import { openChanges, prepareChanges } from './changes-view';
import type { Repository } from './git';
import { find, language, nameOf, showFailure, taskOf, type Failure } from './pane-page';
import type { Status } from './status';
import { createScreen, type Screen } from './terminal-screen';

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
   for (const screen of screens.values()) screen.setColors();
});

type State = {
   repositories: Repository[];
   task?: string;
   error?: Failure;
};

let repositories: Repository[] = [];
let current: string | undefined;

const AGENTS = { claude: 'Claude Code', codex: 'Codex' };
const STATUS: Record<Status | 'open' | 'stopped', { vi: string; en: string }> = {
   blocked: { vi: 'Chờ bạn trả lời', en: 'Waiting for you' },
   working: { vi: 'Đang làm', en: 'Working' },
   error: { vi: 'Bị lỗi', en: 'Failed' },
   done: { vi: 'Đã làm xong', en: 'Finished' },
   turn: { vi: 'Đến lượt bạn', en: 'Your turn' },
   idle: { vi: 'Chờ yêu cầu', en: 'Ready' },
   open: { vi: 'Đang mở', en: 'Open' },
   stopped: { vi: 'Đã dừng', en: 'Stopped' },
};
const screens = new Map<string, Screen>();
let shown: Screen | undefined;
let place: string | undefined;

const statusOf = ({ running, status }: Screen) =>
   STATUS[running ? (status ?? 'open') : 'stopped'][language()];

// What each workspace's terminal is doing, in the list and above the terminal.
// VI: Terminal của từng workspace đang làm gì, ở danh sách và phía trên terminal.
function showStatus() {
   for (const item of document.querySelectorAll<HTMLElement>('#workspaces > li')) {
      const screen = screens.get(item.dataset.path!);
      item.querySelector('[data-name=status]')!.textContent = screen ? statusOf(screen) : '';
      item.querySelector<HTMLElement>('.start')!.hidden = !!screen?.running;
      item.querySelector<HTMLElement>('[data-act=show-terminal]')!.hidden = !screen;
   }
   const here = screens.get(place!);
   find('#status').textContent = here ? statusOf(here) : '';
   find('#stop').hidden = !here?.running;
   find('#see-terminal').hidden = !here || !!shown;
}

// The list, or one workspace's terminal or changes.
// VI: Danh sách, hoặc terminal hay các thay đổi của một workspace.
function go(path?: string, view: 'terminal' | 'changes' = 'terminal') {
   place = path;
   const changes = !!path && view === 'changes';
   shown = path && !changes ? screens.get(path) : undefined;
   for (const screen of screens.values()) screen.holder.hidden = screen !== shown;
   find('main').hidden = !!path;
   find('#back').hidden = !path;
   find('#terminal').hidden = find('#see-changes').hidden = !shown;
   find('#changes').hidden = !changes;
   find('#new').hidden = !!path || !repositories.length;
   find('h1').textContent = path ? nameOf(path) : 'AI Workspace';
   find('#missing').hidden = true;
   if (changes) void openChanges(path);
   showStatus();
   shown?.fit();
   shown?.focus();
}

async function openTerminal(path: string, agent?: Agent) {
   screens.get(path)?.dispose();
   const screen = createScreen(path, showStatus);
   screen.running = true;
   screens.set(path, screen);
   go(path);
   if (agent) screen.suggest(`${agent} "${firstRequest(path)}"`);
   if (!(await ask('open-terminal', { path, ...screen.size() }))) {
      screens.delete(path);
      screen.dispose();
      return go();
   }
   // The window may have changed while the terminal was starting.
   // VI: Cửa sổ có thể đã đổi kích thước trong lúc terminal đang mở.
   ipcRenderer.send('size', path, screen.size());
   if (!agent) return;
   const missing = await ipcRenderer.invoke('what-is-missing', agent, path);
   if (shown !== screen || !missing) return;
   find('#missing').hidden = false;
   for (const text of document.querySelectorAll<HTMLElement>('#missing > *')) {
      text.hidden = text.dataset.missing !== missing;
   }
   for (const name of document.querySelectorAll('#missing [data-agent]')) {
      name.textContent = AGENTS[agent];
   }
   for (const name of document.querySelectorAll('#missing code')) name.textContent = agent;
}

function firstRequest(path: string) {
   const task = taskOf(path);
   if (!task) return '';
   return language() === 'en'
      ? `Work on task ${task}. First read it with get_issue_context of the Flowie MCP.`
      : `Làm task ${task}. Trước hết đọc task bằng get_issue_context của Flowie MCP.`;
}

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
   showFailure('#problem', state.error);

   const workspaces = repositories.flatMap(({ path, workspaces }) =>
      workspaces.map((entry) => ({ ...entry, repository: nameOf(path), task: nameOf(entry.path) }))
   );
   find('#workspaces').replaceChildren(
      ...workspaces.map(({ path, branch, repository, task }) => {
         const item = fill('#workspace', path, { task, branch: `${repository} · ${branch}` });
         item.dataset.path = path;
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
   find('#lists').hidden = !repositories.length;
   find('#new').hidden = !!place || !repositories.length;
   for (const [path, screen] of screens) {
      if (screen.running || workspaces.some((entry) => entry.path === path)) continue;
      screens.delete(path);
      screen.dispose();
   }
   setLanguage(language());
   showStatus();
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
   document.head.append(
      Object.assign(document.createElement('style'), { textContent: terminalStyle })
   );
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
      const button = (target as Element).closest<HTMLElement>('[data-act]');
      const { act, value, agent } = button?.dataset ?? {};
      if (act === 'show-terminal') go(value);
      else if (act === 'show-changes') go(value, 'changes');
      else if (act === 'start') void openTerminal(value!, agent as Agent | undefined);
      else if (act) void ask(act, value);
   });
   ipcRenderer.on('task', () => {
      go();
      void ask('load');
   });

   find('#back').addEventListener('click', () => go());
   find('#see-changes').addEventListener('click', () => go(place, 'changes'));
   find('#see-terminal').addEventListener('click', () => go(place));
   find('#stop').addEventListener('click', () => ipcRenderer.send('stop', place));
   prepareChanges();
   new ResizeObserver(() => shown?.fit()).observe(find('#screens'));
   ipcRenderer.on('output', (_event, path, text) => screens.get(path)?.write(text));
   ipcRenderer.on('ended', (_event, path) => {
      screens.get(path)?.end();
      showStatus();
   });
   ipcRenderer.on('show-terminal', (_event, path) => screens.has(path) && go(path));
   void ask('load');
});
