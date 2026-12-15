import { ipcRenderer } from 'electron';
import terminalStyle from '@xterm/xterm/css/xterm.css';
import type { Agent } from './agents';
import { prepareChanges, showTask } from './changes-view';
import { reloadCode } from './code-view';
import type { Repository } from './git';
import {
   busy,
   call,
   find,
   make,
   named,
   nameOf,
   onDivide,
   say,
   showFailure,
   taskOf,
   visible,
   type Failure,
} from './pane-page';
import { Place } from './places';
import { openSide, prepareSide, pullWords } from './side-view';
import { prepareTaskPanel } from './task-panel';
import { learnTasks, loadTasks, openCreate, openQuick, prepareTasks, taskFor } from './tasks-view';
import {
   mostUrgent,
   openTerminal,
   placeName,
   prepareTerminals,
   recolour,
   showTerminal,
   terminalsOf,
} from './terminals';

// The same list is in preload.ts. VI: Danh sách này cũng có trong preload.ts.
const COLORS = [
   '--container',
   '--foreground',
   '--muted-foreground',
   '--border',
   '--accent',
   '--ring',
];
const SIDES = {
   'projects': [180, 260, 480],
   'side': [220, 320, 700],
   'task-panel': [300, 440, 900],
} as const;
const mac = navigator.platform.startsWith('Mac');

function setLanguage(lang: 'vi' | 'en') {
   document.documentElement.lang = lang;
   for (const element of document.querySelectorAll<HTMLElement>('[data-vi]')) {
      element.ariaLabel = element.dataset[lang]!;
      if (element instanceof HTMLInputElement) element.placeholder = element.ariaLabel;
      else element.title = element.ariaLabel;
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
   recolour();
});

type State = { repositories: Repository[]; task?: string; error?: Failure; made?: string };
type Summary = { added: number; removed: number; untracked: number };

let repositories: Repository[] = [];
let shown: string | undefined;
const places = new Map<string, Place>();
const summaries = new Map<string, Summary>();
const folded = new Set<string>(JSON.parse(localStorage.getItem('folded') ?? '[]'));

// One workspace, or the list of tasks. VI: Một workspace, hoặc danh sách task.
function go(path?: string) {
   shown = path;
   if (path && !places.has(path)) {
      const place = new Place(path, (agent) => start(path, (agent || undefined) as Agent));
      places.set(path, place);
      find('#places').append(place.root);
   }
   for (const [key, place] of places) place.root.hidden = key !== path;
   find('#tasks').hidden = !!path;
   find('#welcome').hidden = !!path;
   find('#side').hidden = !path;
   find('#show-tasks').ariaCurrent = String(!path);
   for (const tab of places.get(path!)?.seen() ?? []) tab.shown?.();
   openSide(places.get(path!));
   if (path) void summarise(path);
   else void loadTasks();
   showTree();
}

const start = (path: string, agent?: Agent) =>
   void openTerminal(places.get(path)!, agent, terminalChanged);

// When an agent pauses, its files are worth reading again. Not when its terminal ends: the workspace may
// be on its way out, and Windows removes no folder that git is reading.
// VI: Khi agent tạm dừng thì nên đọc lại các file của nó. Terminal kết thúc thì không: workspace có thể
// VI: đang bị xoá, mà Windows không xoá được thư mục git đang đọc.
function terminalChanged(path: string, state?: string) {
   showTree();
   if (state && !['working', 'open', 'stopped'].includes(state)) void refresh(path);
}

function refresh(path: string) {
   if (path === shown) {
      openSide(places.get(path));
      reloadCode(places.get(path));
   }
   return summarise(path);
}

async function summarise(path: string) {
   const { value } = await call<Summary>('summary', path);
   if (!value) return;
   summaries.set(path, value);
   showTree();
}

const action = (vi: string, en: string, text: string, key: string, act: () => void) => {
   const button = named(make('button', { className: 'icon', data: { key } }, text), { vi, en });
   button.addEventListener('click', act);
   return button;
};

function workspaceItem({ path, branch }: { path: string; branch: string }) {
   const { added = 0, removed = 0, untracked = 0 } = summaries.get(path) ?? {};
   const pull = pullWords(path);
   const title = taskFor(path)?.title;
   const card = make(
      'button',
      { className: 'card', data: { key: `go:${path}` }, title: path },
      make('i', { className: 'dot', data: { state: mostUrgent(path) ?? '' } }),
      make(
         'span',
         { className: 'names' },
         make('strong', {}, placeName(path), title && ` ${visible(title)}`),
         make(
            'span',
            { className: 'hint' },
            branch,
            !!added && make('span', { className: 'added' }, ` +${added}`),
            !!removed && make('span', { className: 'removed' }, ` −${removed}`),
            !!untracked &&
               say({ vi: ` · ${untracked} file mới`, en: ` · ${untracked} new file(s)` })
         ),
         pull && make('span', { className: 'hint' }, say(pull))
      )
   );
   card.addEventListener('click', () => go(path));
   const item = make(
      'li',
      { className: 'workspace', data: { path } },
      card,
      make(
         'span',
         { className: 'actions' },
         action(
            'Mở thư mục',
            'Open folder',
            '↗',
            `folder:${path}`,
            () => void ask('open-folder', path)
         ),
         action(
            'Xoá workspace',
            'Remove',
            '×',
            `remove:${path}`,
            () => void ask('remove-workspace', path)
         )
      ),
      make(
         'ul',
         {},
         ...terminalsOf(path).map(({ id, name, state, words }) => {
            const button = make(
               'button',
               { className: 'terminal-item', data: { key: `terminal:${id}` } },
               make('i', { className: 'dot', data: { state } }),
               name,
               make('span', { className: 'hint' }, say(words))
            );
            button.addEventListener('click', () => showTerminal(id, go));
            return make('li', {}, button);
         })
      )
   );
   item.ariaCurrent = String(path === shown);
   return item;
}

function repositoryItem({ path, remote, missing, workspaces }: Repository) {
   const part = make(
      'details',
      { open: !folded.has(path), data: { repository: path } },
      make(
         'summary',
         { title: remote ?? path, data: { key: `repository:${path}` } },
         make('strong', {}, nameOf(path))
      ),
      make(
         'span',
         { className: 'actions' },
         action('Workspace mới', 'New workspace', '+', `new:${path}`, () =>
            openCreate(undefined, path)
         ),
         action(
            'Bỏ khỏi danh sách',
            'Take off the list',
            '×',
            `forget:${path}`,
            () => void ask('forget-repository', path)
         )
      ),
      missing &&
         make(
            'p',
            {},
            say({ vi: 'Không đọc được thư mục này.', en: 'This folder cannot be read.' })
         ),
      make('ul', {}, ...workspaces.map(workspaceItem))
   );
   part.addEventListener('toggle', () => {
      if (part.open) folded.delete(path);
      else folded.add(path);
      localStorage.setItem('folded', JSON.stringify([...folded]));
   });
   return part;
}

function showTree() {
   const key = (document.activeElement as HTMLElement | null)?.dataset.key;
   const tree = find('#tree');
   tree.replaceChildren(...repositories.map(repositoryItem));
   find('#no-repositories').hidden = repositories.length > 0;
   if (key) tree.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`)?.focus();
   tellTree();
}

// The same tree for the sidebar of Flowie. The app takes the folders out before the page sees it.
// VI: Cũng cây này cho sidebar của Flowie. App bỏ thư mục ra trước khi trang nhìn thấy.
function tellTree() {
   ipcRenderer.send('summary', {
      shown,
      repositories: repositories.map(({ path, workspaces }) => ({
         path,
         workspaces: workspaces.map((workspace) => ({
            path: workspace.path,
            branch: workspace.branch,
            task: taskOf(workspace.path),
            title: taskFor(workspace.path)?.title,
            state: mostUrgent(workspace.path) ?? '',
         })),
      })),
   });
}

async function ask(channel: string, value?: unknown) {
   const state = await busy(
      '#projects',
      () => ipcRenderer.invoke(channel, value) as Promise<State>
   );
   const { error, task } = state;
   repositories = state.repositories;
   if (channel !== 'create-workspace') showFailure('#problem', error);
   const open = repositories.flatMap(({ workspaces }) => workspaces.map(({ path }) => path));
   for (const [path, place] of places) {
      if (open.includes(path)) continue;
      places.delete(path);
      place.closeAll();
      if (shown === path) go();
   }
   showTree();
   if (task) {
      const there = open.find((path) => placeName(path) === task);
      if (there) go(there);
      else void openCreate(task);
   }
   return state;
}

async function opened() {
   await ask('load');
   void learnTasks();
   if (!shown) void loadTasks();
   for (const { workspaces } of repositories) {
      for (const { path } of workspaces) if (path !== shown) void summarise(path);
   }
   if (shown) void refresh(shown);
}

// The widths of both sides are kept. VI: Độ rộng hai bên được giữ lại.
function divide(name: keyof typeof SIDES, way: 1 | -1) {
   const [least, usual, most] = SIDES[name];
   const part = find(`#${name}`);
   const set = (width: number) => {
      const kept = Math.round(Math.min(Math.max(width, least), most));
      part.style.width = `${kept}px`;
      return kept;
   };
   set(Number(localStorage.getItem(name)) || usual);
   onDivide(find(`#${name}-divider`), true, () => {
      const width = part.offsetWidth;
      return (by) => localStorage.setItem(name, String(set(width + by * way)));
   });
}

addEventListener('DOMContentLoaded', () => {
   document.head.append(make('style', { textContent: terminalStyle }));
   setLanguage('vi');
   divide('projects', 1);
   divide('side', -1);
   divide('task-panel', -1);
   for (const problem of document.querySelectorAll<HTMLElement>('.problem')) {
      const close = action('Đóng', 'Close', '×', '', () => (problem.hidden = true));
      problem.append(make('span', {}), close);
   }

   prepareTerminals(go);
   prepareChanges(() => shown && void refresh(shown));
   prepareSide(showTree);
   prepareTaskPanel();
   prepareTasks({
      repositories: () => repositories,
      go,
      start,
      create: (value) => ask('create-workspace', value),
      addRepository: () => ask('add-repository'),
      changed() {
         showTree();
         showTask();
      },
   });
   find('#close').addEventListener('click', () => ipcRenderer.send('close'));
   find('#show-tasks').addEventListener('click', () => go());
   find('#show-quick').addEventListener('click', openQuick);
   find('#quick-key').textContent = mac ? '⌘K' : 'Ctrl+Shift+K';
   for (const button of document.querySelectorAll('[data-add-repository]')) {
      button.addEventListener('click', () => void ask('add-repository'));
   }
   // Ctrl+K alone belongs to the shell. VI: Riêng Ctrl+K thuộc về shell.
   addEventListener(
      'keydown',
      (event) => {
         if (event.key.toLowerCase() !== 'k') return;
         if (mac ? !event.metaKey : !event.ctrlKey || !event.shiftKey) return;
         event.preventDefault();
         event.stopPropagation();
         openQuick();
      },
      true
   );
   ipcRenderer.on('task', () => void ask('load'));
   ipcRenderer.on('opened', () => void opened());
   // Beside the sidebar of Flowie the pane has no navigation of its own; see workspace.ts.
   // VI: Cạnh sidebar Flowie, pane không có điều hướng riêng; xem workspace.ts.
   ipcRenderer.on('beside', (_event, value: boolean) => {
      document.body.dataset.beside = String(value === true);
   });
   ipcRenderer.on('create', () => void openCreate());
   find('#welcome-new').addEventListener('click', () => void openCreate());
   // The same two actions as in the tree, for the workspace on screen; both ask the app first.
   // VI: Cùng hai thao tác như trên cây, cho workspace đang hiện; cả hai đều qua app hỏi trước.
   find('#folder-here').addEventListener('click', () => shown && void ask('open-folder', shown));
   find('#remove-here').addEventListener(
      'click',
      () => shown && void ask('remove-workspace', shown)
   );
   ipcRenderer.on('show-workspace', (_event, path: string) => {
      if (repositories.some(({ workspaces }) => workspaces.some((entry) => entry.path === path))) {
         go(path);
      }
   });
   go();
   void opened();
});
