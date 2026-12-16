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
import { openSide, prepareSide, pullWords, showSidePart } from './side-view';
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
// The Flowie task list is kept for a later integration and opens only when asked (#show-tasks); with no
// session on screen the pane shows its own welcome, as Orca does.
// VI: Danh sách task Flowie được giữ cho lần tích hợp sau và chỉ mở khi được gọi (#show-tasks); không có
// VI: phiên nào đang hiện thì pane hiện màn chào của chính nó, như Orca.
let tasksWanted = false;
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
   if (shown) tasksWanted = false;
   for (const [other, place] of places) place.root.hidden = other !== shown;
   find('#tasks').hidden = !!shown || !tasksWanted;
   find('#welcome').hidden = !!shown || tasksWanted;
   find('#side').hidden = !shown;
   find('#show-tasks').ariaCurrent = String(!shown);
   for (const tab of places.get(shown!)?.seen() ?? []) tab.shown?.();
   openSide(places.get(shown!));
   if (entry) void summarise(entry.path);
   else if (tasksWanted) void loadTasks();
   showTree();
}

// What the agents of a session are doing, in a few words: "2 agents: 1 working, 1 waiting".
// VI: Các agent của một phiên đang làm gì, trong vài chữ: "2 agent: 1 đang làm, 1 chờ bạn".
function agentSummary(key: string) {
   const agents = terminalsOf(key).filter(({ agent }) => agent);
   if (!agents.length) return undefined;
   const count = (states: string[]) => agents.filter(({ state }) => states.includes(state)).length;
   const working = count(['working']);
   const waiting = count(['blocked', 'turn']);
   const parts = [
      working && { vi: `${working} đang làm`, en: `${working} working` },
      waiting && { vi: `${waiting} chờ bạn`, en: `${waiting} waiting` },
   ].filter(Boolean) as { vi: string; en: string }[];
   const head = {
      vi: `${agents.length} agent`,
      en: `${agents.length} agent${agents.length > 1 ? 's' : ''}`,
   };
   return {
      vi: [head.vi, parts.map(({ vi }) => vi).join(', ')].filter(Boolean).join(': '),
      en: [head.en, parts.map(({ en }) => en).join(', ')].filter(Boolean).join(': '),
   };
}

// Home on the right: what needs the person in every session, then the session on screen with its folders
// and terminals.
// VI: Home ở cột phải: những gì cần người dùng trong mọi phiên, rồi phiên đang hiện với thư mục và terminal.
function showHome() {
   const needs = entries().flatMap((entry) =>
      terminalsOf(entry.key)
         .filter(({ state }) => state === 'blocked' || state === 'turn')
         .map((terminal) => ({ entry, terminal }))
   );
   const line = (...parts: (Node | string | false | undefined)[]) =>
      make('div', { className: 'line-item' }, ...parts);
   const needItems = needs.map(({ entry, terminal }) => {
      const open = make('button', { className: 'small' }, say({ vi: 'Mở', en: 'Open' }));
      open.addEventListener('click', () => showTerminal(terminal.id, go));
      return line(
         make('i', { className: 'dot', data: { state: terminal.state } }),
         make(
            'span',
            { className: 'grow' },
            `${terminal.name} · ${visible(entry.session?.name || nameOf(entry.path))}`
         ),
         open
      );
   });
   const entry = entryOf(shown);
   const folders = entry?.session?.folders ?? (entry ? [entry.path] : []);
   find('#home').replaceChildren(
      make(
         'section',
         {},
         make('h3', {}, say({ vi: 'Cần bạn', en: 'Needs you' })),
         ...(needItems.length
            ? needItems
            : [make('p', {}, say({ vi: 'Không có gì cần bạn.', en: 'Nothing needs you.' }))])
      ),
      ...(entry
         ? [
              make(
                 'section',
                 {},
                 make('h3', {}, say({ vi: 'Phiên', en: 'Session' })),
                 line(
                    entry.session ? agentMark(entry.session.agent) : agentMark('terminal'),
                    make(
                       'strong',
                       { className: 'grow' },
                       visible(entry.session?.name || nameOf(entry.path))
                    )
                 ),
                 ...folders.map((folder, index) =>
                    line(
                       make('span', { className: 'grow hint', title: folder }, nameOf(folder)),
                       index === 0 && make('span', { className: 'hint' }, entry.branch)
                    )
                 )
              ),
              make(
                 'section',
                 {},
                 make('h3', {}, say({ vi: 'Agent và terminal', en: 'Agents and terminals' })),
                 ...(terminalsOf(entry.key).length
                    ? terminalsOf(entry.key).map(({ id, agent, name, state, words }) => {
                         const open = make('button', { className: 'line-item plain' });
                         open.append(
                            agentMark(agent ?? 'terminal'),
                            make('span', { className: 'grow' }, name),
                            make('span', { className: 'hint' }, say(words)),
                            make('i', { className: 'dot', data: { state } })
                         );
                         open.addEventListener('click', () => showTerminal(id, go));
                         return open;
                      })
                    : [make('p', {}, say({ vi: 'Chưa mở gì.', en: 'Nothing open yet.' }))])
              ),
           ]
         : [])
   );
}

// The status bar: the agents on this computer and how many terminals run in the session daemon.
// VI: Thanh trạng thái: các agent trên máy và số terminal đang chạy trong daemon phiên.
function showStatus() {
   const running = entries()
      .flatMap(({ key }) => terminalsOf(key))
      .filter(({ state }) => state !== 'stopped');
   find('#status-running').replaceChildren(
      say({
         vi: `${running.length} đang chạy · phiên vẫn chạy khi đóng app`,
         en: `${running.length} running · sessions keep running when the app closes`,
      })
   );
   const needs = running.filter(({ state }) => state === 'blocked' || state === 'turn').length;
   find('#rail-activity').dataset.count = needs ? String(needs) : '';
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
         agentSummary(key) && make('span', { className: 'hint' }, say(agentSummary(key)!)),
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
   showStatus();
   if (!find('#home').hidden) showHome();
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

// The agents installed on this computer, on the welcome and in the status bar.
// VI: Các agent đã cài trên máy, ở màn chào và thanh trạng thái.
async function showAgents() {
   const { value } = await call<Record<string, boolean>>('agents');
   const names: [string, string][] = [
      ['claude', 'Claude Code'],
      ['codex', 'Codex'],
      ['antigravity', 'Antigravity'],
   ];
   find('#welcome-agents').replaceChildren(
      ...names.map(([agent, name]) =>
         make(
            'div',
            { className: 'agent-card', data: { installed: String(!!value?.[agent]) } },
            agentMark(agent),
            make('strong', {}, name),
            make(
               'span',
               { className: 'hint' },
               say(
                  value?.[agent]
                     ? { vi: 'Đã cài', en: 'Installed' }
                     : { vi: 'Chưa cài', en: 'Not installed' }
               )
            )
         )
      )
   );
   find('#status-agents').replaceChildren(
      ...names
         .filter(([agent]) => value?.[agent])
         .map(([agent, name]) => {
            const one = make('span', { className: 'row', title: name }, agentMark(agent), name);
            return one;
         })
   );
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
   prepareSide(showTree, showHome);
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
   find('#show-tasks').addEventListener('click', () => {
      tasksWanted = true;
      go();
   });
   find('#rail-home').addEventListener('click', () => go());
   find('#rail-activity').addEventListener('click', () => {
      const first = entries().find(({ key }) =>
         ['blocked', 'turn'].includes(mostUrgent(key) ?? '')
      );
      if (!shown && first) go(first.key);
      showSidePart('home');
   });
   void showAgents();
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
