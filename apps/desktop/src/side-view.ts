import { ipcRenderer } from 'electron';
import { openChanges, pulls, showPull } from './changes-view';
import type { PullRequest } from './changes';
import { openFile } from './code-view';
import { call, find, make, nameOf, say, showFailure, visible } from './pane-page';
import type { Place } from './places';

const MOST_FOUND = 200;
const POLL = 20_000;
const STATES: Record<string, { vi: string; en: string }> = {
   OPEN: { vi: 'Đang mở', en: 'Open' },
   DRAFT: { vi: 'Bản nháp', en: 'Draft' },
   MERGED: { vi: 'Đã merge', en: 'Merged' },
   CLOSED: { vi: 'Đã đóng', en: 'Closed' },
};
const RESULTS = {
   failed: { vi: 'Hỏng', en: 'Failed' },
   running: { vi: 'Đang chạy', en: 'Running' },
   passed: { vi: 'Đạt', en: 'Passed' },
   skipped: { vi: 'Bỏ qua', en: 'Skipped' },
};

let place: Place | undefined;
let side = 'home';
let drawHome: () => void = () => {};
let files: string[] = [];
let timer: number | undefined;
let changed: () => void;

export function openSide(shown?: Place) {
   if (place !== shown) {
      find<HTMLInputElement>('#find-file').value = '';
      find('#tree-files').replaceChildren();
   }
   place = shown;
   for (const panel of ['home', 'files', 'changes', 'checks']) {
      find(`#${panel}`).hidden = panel !== side;
   }
   for (const button of document.querySelectorAll<HTMLElement>('[data-side]')) {
      button.ariaPressed = String(button.dataset.side === side);
   }
   clearTimeout(timer);
   if (!place) return;
   if (side === 'home') drawHome();
   if (side === 'files') void loadFiles();
   if (side === 'changes') void openChanges(place);
   void loadPull();
}

async function loadFiles() {
   const asked = place!;
   const { value, error } = await call<string[]>('files', asked.path);
   if (place !== asked) return;
   showFailure('#files-problem', error);
   if (value && value.join('\n') === files.join('\n') && find('#tree-files').hasChildNodes())
      return;
   files = value ?? [];
   showFiles();
}

const fileButton = (name: string, label: string) => {
   const button = make('button', { title: name }, visible(label));
   button.addEventListener('click', () => openFile(place!, name));
   return button;
};

// A folder is filled when it is opened: a repository may have tens of thousands of files.
// VI: Thư mục chỉ được điền khi mở ra: một repository có thể có hàng chục nghìn file.
function folder(names: string[], prefix: string): HTMLElement[] {
   const inside = new Map<string, string[]>();
   const own: string[] = [];
   for (const name of names) {
      const rest = name.slice(prefix.length);
      const slash = rest.indexOf('/');
      if (slash < 0) own.push(name);
      else {
         const key = rest.slice(0, slash);
         inside.set(key, [...(inside.get(key) ?? []), name]);
      }
   }
   return [
      ...[...inside].map(([key, list]) => {
         const part = make('details', {}, make('summary', {}, visible(key)));
         part.addEventListener('toggle', () => {
            if (part.open && part.children.length === 1) {
               part.append(...folder(list, `${prefix}${key}/`));
            }
         });
         return part;
      }),
      ...own.map((name) => fileButton(name, nameOf(name))),
   ];
}

function showFiles() {
   const text = find<HTMLInputElement>('#find-file').value.trim().toLowerCase();
   const found = text ? files.filter((name) => name.toLowerCase().includes(text)) : [];
   find('#tree-files').replaceChildren(
      ...(text
         ? found.slice(0, MOST_FOUND).map((name) => fileButton(name, name))
         : folder(files, ''))
   );
}

// Asked again while something still runs and the person is looking.
// VI: Hỏi lại trong lúc còn bước đang chạy và người dùng đang xem.
async function loadPull() {
   const asked = place!;
   const { value, error } = await call<PullRequest>('pull-request', asked.path);
   if (!error) pulls.set(asked.path, value);
   if (place !== asked) return;
   showPull();
   changed();
   showFailure('#checks-problem', error);
   find('#no-pull').hidden = !!error || !!value;
   find('#pull').replaceChildren(...(value ? drawPull(value) : []));
   clearTimeout(timer);
   if (side === 'checks' && value?.checks?.some(({ result }) => result === 'running')) {
      timer = window.setTimeout(() => void loadPull(), POLL);
   }
}

const link = (url: string, ...children: (Node | string)[]) => {
   const button = make('button', { title: url }, ...children);
   button.addEventListener('click', () => ipcRenderer.send('link', url));
   return button;
};

function drawPull({ url, title, state, checks }: PullRequest) {
   const order = Object.keys(RESULTS);
   const sorted = [...(checks ?? [])].sort(
      (one, other) => order.indexOf(one.result) - order.indexOf(other.result)
   );
   return [
      make(
         'div',
         { className: 'row' },
         make('strong', {}, title ? visible(title) : 'Pull request'),
         state && make('span', { className: 'tag' }, say(STATES[state] ?? { vi: state, en: state }))
      ),
      link(url, say({ vi: 'Mở pull request', en: 'Open pull request' })),
      make(
         'ul',
         {},
         ...sorted.map(({ name, result, link: address }) =>
            make(
               'li',
               {},
               make('i', { className: 'dot', data: { state: result } }),
               address ? link(address, visible(name)) : make('span', {}, visible(name)),
               make('span', { className: 'hint' }, say(RESULTS[result]))
            )
         )
      ),
      !checks?.length &&
         make(
            'p',
            {},
            checks
               ? say({ vi: 'Không có bước kiểm tra nào.', en: 'There are no checks.' })
               : say({
                    vi: 'App chưa đọc được bước kiểm tra của Azure DevOps. Mở pull request để xem.',
                    en: 'The app cannot read the checks of Azure DevOps yet. Open the pull request to see them.',
                 })
         ),
   ].filter((part) => part !== false);
}

// In a few words, for the list of workspaces. VI: Vài chữ, cho danh sách workspace.
export function pullWords(path: string) {
   const pull = pulls.get(path);
   if (!pull) return;
   const { state = 'OPEN', checks = [] } = pull;
   const worst = (Object.keys(RESULTS) as (keyof typeof RESULTS)[]).find((result) =>
      checks.some((check) => check.result === result)
   );
   const ci = ['OPEN', 'DRAFT'].includes(state) && worst && RESULTS[worst];
   return {
      vi: `PR ${STATES[state]?.vi.toLowerCase()}${ci ? ` · CI ${ci.vi.toLowerCase()}` : ''}`,
      en: `PR ${STATES[state]?.en.toLowerCase()}${ci ? ` · CI ${ci.en.toLowerCase()}` : ''}`,
   };
}

// Shows one part of the right side, as its tab or the rail's Activity button does.
// VI: Hiện một phần của cột phải, như tab của nó hoặc nút Activity trên rail.
export function showSidePart(part: 'home' | 'files' | 'changes' | 'checks') {
   side = part;
   openSide(place);
}

// `home` draws the Home part, which the pane fills from its sessions and terminals.
// VI: `home` vẽ phần Home, do pane điền từ các phiên và terminal của nó.
export function prepareSide(tell: () => void, home: () => void) {
   changed = tell;
   drawHome = home;
   for (const button of document.querySelectorAll<HTMLElement>('[data-side]')) {
      button.addEventListener('click', () => {
         side = button.dataset.side!;
         openSide(place);
      });
   }
   find('#find-file').addEventListener('input', showFiles);
   find('#reload-checks').addEventListener('click', () => void loadPull());
}
