import { ipcRenderer } from 'electron';
import terminalStyle from '@xterm/xterm/css/xterm.css';
import type { Agent } from './agents';
import { prepareChanges, showTask } from './changes-view';
import { reloadCode } from './code-view';
import type { Repository } from './git';
import {
   agentMark,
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
import type { Entry } from './sessions';
import { openSide, prepareSide, pullWords } from './side-view';
import { prepareTaskPanel } from './task-panel';
import {
   learnTasks,
   loadTasks,
   openCreate,
   openQuick,
   prepareTasks,
   taskFor,
   taskNamed,
} from './tasks-view';
import {
   keepTerminal,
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

// A code folder with the sessions that run in it, as the app lists them (withSessions).
// VI: Một thư mục code cùng các phiên chạy trong nó, theo cách app liệt kê (withSessions).
type Folder = Omit<Repository, 'workspaces'> & { workspaces: Entry[] };
type State = { repositories: Folder[]; task?: string; error?: Failure; made?: string };
type Summary = { added: number; removed: number; untracked: number };

let repositories: Folder[] = [];
// The key of the session on screen. VI: Khoá của phiên đang hiện.
let shown: string | undefined;
const places = new Map<string, Place>();
const summaries = new Map<string, Summary>();
const folded = new Set<string>(JSON.parse(localStorage.getItem('folded') ?? '[]'));

const entries = () => repositories.flatMap(({ workspaces }) => workspaces);
const entryOf = (key?: string) => entries().find((entry) => entry.key === key);
const taskOfEntry = ({ path, session }: Entry) => session?.task ?? taskOf(path);

function placeOf(entry: Entry) {
   let place = places.get(entry.key);
   if (!place) {
      place = new Place(
         entry.key,
         entry.path,
         (agent) => start(entry.key, (agent || undefined) as Agent),
         entry.session
      );
      place.root.hidden = entry.key !== shown;
      places.set(entry.key, place);
      find('#places').append(place.root);
   }
   return place;
}

// One session, or the list of tasks. VI: Một phiên, hoặc danh sách task.
function go(key?: string) {
   const entry = entryOf(key);
   shown = entry?.key;
   if (entry) placeOf(entry);
   for (const [other, place] of places) place.root.hidden = other !== shown;
   find('#tasks').hidden = !!shown;
   find('#welcome').hidden = !!shown;
   find('#side').hidden = !shown;
   find('#show-tasks').ariaCurrent = String(!shown);
   for (const tab of places.get(shown!)?.seen() ?? []) tab.shown?.();
   openSide(places.get(shown!));
   if (entry) void summarise(entry.path);
   else void loadTasks();
   showTree();
}

const start = (key: string, agent?: Agent) =>
   void openTerminal(places.get(key)!, agent, terminalChanged);

// When an agent pauses, its files are worth reading again. Not when its terminal ends: the workspace may
// be on its way out, and Windows removes no folder that git is reading.
// VI: Khi agent tạm dừng thì nên đọc lại các file của nó. Terminal kết thúc thì không: workspace có thể
// VI: đang bị xoá, mà Windows không xoá được thư mục git đang đọc.
function terminalChanged(key: string, state?: string) {
   showTree();
   if (state && !['working', 'open', 'stopped'].includes(state)) void refresh(key);
}

function refresh(key: string) {
   if (key === shown) {
      openSide(places.get(key));
      reloadCode(places.get(key));
   }
   const entry = entryOf(key);
   return entry && summarise(entry.path);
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

// Removing a session forgets it; removing a branch folder made before sessions deletes the folder.
// VI: Bỏ một phiên chỉ là quên nó; xoá thư mục nhánh tạo từ trước khi có phiên là xoá thư mục đó.
const remove = ({ key, path, session }: Entry) =>
   void (session ? ask('remove-session', key) : ask('remove-workspace', path));

function workspaceItem(entry: Entry) {
   const { key, path, branch, session } = entry;
   const { added = 0, removed = 0, untracked = 0 } = summaries.get(path) ?? {};
   const pull = pullWords(path);
   const task = taskOfEntry(entry);
   const title = session?.name || taskNamed(task)?.title || taskFor(path)?.title;
   const extra = (session?.folders.length ?? 1) - 1;
   const card = make(
      'button',
      { className: 'card', data: { key: `go:${key}` }, title: path },
      session
         ? agentMark(session.agent)
         : make('i', { className: 'dot', data: { state: mostUrgent(key) ?? '' } }),
      make(
         'span',
         { className: 'names' },
         make(
            'strong',
            {},
            session ? visible(title || task || nameOf(path)) : placeName(path),
            !session && title && ` ${visible(title)}`
         ),
         make(
            'span',
            { className: 'hint' },
            branch,
            !!added && make('span', { className: 'added' }, ` +${added}`),
            !!removed && make('span', { className: 'removed' }, ` −${removed}`),
            !!untracked &&
               say({ vi: ` · ${untracked} file mới`, en: ` · ${untracked} new file(s)` }),
            extra > 0 && say({ vi: ` · +${extra} thư mục`, en: ` · +${extra} folder(s)` })
         ),
         pull && make('span', { className: 'hint' }, say(pull))
      )
   );
   card.addEventListener('click', () => go(key));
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
            `folder:${key}`,
            () => void ask('open-folder', path)
         ),
         action(
            session ? 'Bỏ phiên' : 'Xoá workspace',
            session ? 'Remove session' : 'Remove',
            '×',
            `remove:${key}`,
            () => remove(entry)
         )
      ),
      make(
         'ul',
         {},
         ...terminalsOf(key).map(({ id, name, state, words }) => {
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
   item.ariaCurrent = String(key === shown);
   return item;
}

function repositoryItem({ path, remote, missing, plain, workspaces }: Folder) {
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
         action('Phiên mới', 'New session', '+', `new:${path}`, () => openCreate(undefined, path)),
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
      plain &&
         make(
            'p',
            { className: 'hint' },
            say({ vi: 'Không phải git: chạy thẳng trong thư mục.', en: 'Not git: runs in place.' })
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
         workspaces: workspaces.map((entry) => ({
            key: entry.key,
            branch: entry.branch,
            task: taskOfEntry(entry),
            title: entry.session?.name || taskNamed(taskOfEntry(entry))?.title,
            state: mostUrgent(entry.key) ?? '',
            agent: entry.session?.agent,
            folders: entry.session?.folders.length ?? 1,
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
   if (channel !== 'create-session') showFailure('#problem', error);
   const open = entries().map(({ key }) => key);
   for (const [key, place] of places) {
      if (open.includes(key)) continue;
      places.delete(key);
      place.closeAll();
      if (shown === key) go();
   }
   showTree();
   if (task) {
      const there = entries().find((entry) => taskOfEntry(entry) === task);
      if (there) go(there.key);
      else void openCreate(task);
   }
   return state;
}

// The terminals the session daemon kept go back to their sessions; one whose session is gone stays
// in the daemon until the app quits with "Stop the terminals".
// VI: Các terminal daemon phiên đang giữ được đưa về đúng phiên; terminal mà phiên đã mất thì vẫn nằm
// VI: trong daemon cho tới khi thoát app bằng "Dừng terminal".
async function keepTerminals() {
   const kept = (await ipcRenderer.invoke('kept-terminals')) as
      { id: string; key: string; name: string; agent?: Agent }[] | undefined;
   for (const terminal of kept ?? []) {
      const entry = entryOf(terminal.key);
      if (entry) keepTerminal(placeOf(entry), terminal, terminalChanged);
   }
}

async function opened() {
   await ask('load');
   await keepTerminals();
   void learnTasks();
   if (!shown) void loadTasks();
   for (const entry of entries()) if (entry.key !== shown) void summarise(entry.path);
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
      create: (value) => ask('create-session', value),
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
   find('#folder-here').addEventListener('click', () => {
      const entry = entryOf(shown);
      if (entry) void ask('open-folder', entry.path);
   });
   find('#remove-here').addEventListener('click', () => {
      const entry = entryOf(shown);
      if (entry) remove(entry);
   });
   ipcRenderer.on('show-workspace', (_event, key: string) => entryOf(key) && go(key));
   go();
   void opened();
});
