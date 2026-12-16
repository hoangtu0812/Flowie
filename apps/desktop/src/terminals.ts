import { ipcRenderer } from 'electron';
import type { Agent } from './agents';
import { agentMark, call, language, make, nameOf, say, showFailure, taskOf } from './pane-page';
import type { Place } from './places';
import type { Status } from './status';
import { createScreen, type Screen } from './terminal-screen';
import { isUnknownTask } from './tasks-view';

const AGENTS = { claude: 'Claude Code', codex: 'Codex' };
const STATUS: Record<Status | 'open' | 'stopped', { vi: string; en: string }> = {
   blocked: { vi: 'Chờ bạn trả lời', en: 'Waiting for you' },
   turn: { vi: 'Đến lượt bạn', en: 'Your turn' },
   error: { vi: 'Bị lỗi', en: 'Failed' },
   working: { vi: 'Đang làm', en: 'Working' },
   done: { vi: 'Đã làm xong', en: 'Finished' },
   idle: { vi: 'Chờ yêu cầu', en: 'Ready' },
   open: { vi: 'Đang mở', en: 'Open' },
   stopped: { vi: 'Đã dừng', en: 'Stopped' },
};
const ORDER = Object.keys(STATUS) as (keyof typeof STATUS)[];
const MISSING = {
   'program': (name: string) => ({
      vi: `Máy này chưa cài ${name}. Cài xong thì mở lại terminal.`,
      en: `${name} is not installed on this computer. Install it, then open the terminal again.`,
   }),
   'sign-in': (name: string, agent: string) => ({
      vi: `${name} chưa đăng nhập. Chạy ${agent} trong terminal này và làm theo hướng dẫn.`,
      en: `${name} is not signed in. Run ${agent} in this terminal and follow its steps.`,
   }),
   'flowie': (name: string) => ({
      vi: `${name} chưa có Flowie MCP nên chưa đọc được task. Trong Flowie, vào Cài đặt → Tích hợp → MCP để lấy lệnh cài.`,
      en: `${name} has no Flowie MCP, so it cannot read the task yet. In Flowie, Settings → Integrations → MCP gives the command to add it.`,
   }),
};

type Terminal = {
   screen: Screen;
   place: Place;
   name: string;
   agent?: Agent;
   used: number;
   dot: HTMLElement;
};
const terminals = new Map<string, Terminal>();
let count = 0;

const stateOf = ({ screen }: Terminal) =>
   screen.running ? (screen.status ?? 'open') : ('stopped' as const);
export const terminalsOf = (key: string) =>
   [...terminals.entries()]
      .filter(([, { place }]) => place.key === key)
      .map(([id, terminal]) => ({
         id,
         agent: terminal.agent,
         name: terminal.name,
         state: stateOf(terminal),
         words: STATUS[stateOf(terminal)],
      }));

// The state that needs the person most. VI: Trạng thái cần người dùng nhất.
export const mostUrgent = (key: string) => {
   const states = terminalsOf(key).map(({ state }) => state);
   return ORDER.find((state) => states.includes(state));
};

function firstRequest(place: Place) {
   const task = place.session?.task ?? taskOf(place.path);
   if (!task || isUnknownTask(task)) return '';
   return language() === 'en'
      ? ` "Work on task ${task}. First read it with get_issue_context of the Flowie MCP."`
      : ` "Làm task ${task}. Trước hết đọc task bằng get_issue_context của Flowie MCP."`;
}

// The model and the session's other folders, as the agent's command line takes them. Claude Code and
// Codex both name extra folders with --add-dir; the folders were checked by the app (isSafeFolder).
// VI: Model và các thư mục khác của phiên, theo cách dòng lệnh của agent nhận. Claude Code và Codex đều
// VI: thêm thư mục bằng --add-dir; app đã kiểm tra các thư mục này (isSafeFolder).
function agentArguments(place: Place, agent: Agent) {
   const { model, folders = [] } = place.session ?? {};
   const parts = model ? [agent === 'codex' ? '-m' : '--model', model] : [];
   for (const folder of folders.slice(1)) parts.push('--add-dir', `"${folder}"`);
   return parts.map((part) => ` ${part}`).join('');
}

export async function openTerminal(
   place: Place,
   agent: Agent | undefined,
   changed: (key: string, state?: string) => void
) {
   const { path, key } = place;
   const id = `${Date.now()}-${++count}`;
   const others = [...terminals.values()].filter((one) => one.place === place && !one.agent);
   const name = agent
      ? AGENTS[agent]
      : others.length
        ? `Terminal ${others.length + 1}`
        : 'Terminal';
   const { screen, missing } = addTab(place, id, name, agent, changed);
   if (agent) screen.suggest(`${agent}${agentArguments(place, agent)}${firstRequest(place)}`);
   const { error } = await call('open-terminal', path, id, screen.size(), { key, name, agent });
   showFailure('#problem', error);
   if (error) {
      screen.running = false;
      return place.close(place.find(id)!);
   }
   // The window may have changed while the terminal was starting.
   // VI: Cửa sổ có thể đã đổi kích thước trong lúc terminal đang mở.
   ipcRenderer.send('size', id, screen.size());
   changed(key);
   if (!agent) return;
   const what = (await ipcRenderer.invoke('what-is-missing', agent, id)) as
      keyof typeof MISSING | undefined;
   if (!what) return;
   missing.hidden = false;
   missing.append(say(MISSING[what](name, agent)));
}

/**
 * Shows again a terminal that the session daemon kept while the app or the pane was closed: what it
 * printed is drawn first (the daemon sends it), then it goes on as if it had never been away.
 * VI: Hiện lại một terminal mà daemon phiên đã giữ trong lúc app hoặc pane đóng: những gì nó đã in được vẽ
 * VI: trước (daemon gửi lại), rồi tiếp tục như chưa từng rời đi.
 */
export function keepTerminal(
   place: Place,
   { id, name, agent }: { id: string; name: string; agent?: Agent },
   changed: (key: string, state?: string) => void
) {
   if (terminals.has(id)) return;
   const { screen } = addTab(place, id, name, agent, changed, false);
   ipcRenderer.send('attach', id);
   ipcRenderer.send('size', id, screen.size());
   changed(place.key);
}

// The tab and screen of one terminal. VI: Tab và màn hình của một terminal.
function addTab(
   place: Place,
   id: string,
   name: string,
   agent: Agent | undefined,
   changed: (key: string, state?: string) => void,
   show = true
) {
   const { key } = place;
   const missing = make('p', { className: 'missing', role: 'status', hidden: true });
   const holder = make('div', { className: 'screen' });
   const dot = make('i', { className: 'dot' });
   let terminal: Terminal;

   place.open(
      id,
      () => ({
         label: make('span', { className: 'label' }, agentMark(agent ?? 'terminal'), name, dot),
         body: make('div', { className: 'shell' }, missing, holder),
         shown() {
            terminal?.screen.fit();
            terminal?.screen.focus();
         },
         // Closing the tab of an agent in the middle of something would lose it.
         // VI: Đóng tab của agent đang làm dở là mất phần việc đó.
         mayClose: () =>
            !['working', 'blocked'].includes(stateOf(terminal)) ||
            confirm(
               language() === 'en'
                  ? `${name} is still working. Stop it?`
                  : `${name} đang làm dở. Dừng lại?`
            ),
         closed() {
            ipcRenderer.send('stop', id);
            terminal.screen.dispose();
            terminals.delete(id);
            changed(key);
         },
      }),
      show
   );
   const screen = createScreen(id, holder, () => {
      dot.dataset.state = stateOf(terminal);
      changed(key, stateOf(terminal));
   });
   screen.running = true;
   terminal = { screen, place, name, agent, used: performance.now(), dot };
   terminals.set(id, terminal);
   holder.addEventListener('focusin', () => (terminal.used = performance.now()));
   dot.dataset.state = stateOf(terminal);
   if (show) {
      screen.fit();
      screen.focus();
   }
   return { screen, missing };
}

export function showTerminal(id: string, go: (key: string) => void) {
   const terminal = terminals.get(id);
   if (!terminal) return;
   go(terminal.place.key);
   terminal.place.activate(terminal.place.find(id)!);
}

// The running agent of a workspace that was used last. VI: Agent đang chạy được dùng gần nhất.
export const agentOf = (key: string) =>
   [...terminals.values()]
      .filter(({ place, agent, screen }) => place.key === key && agent && screen.running)
      .sort((one, other) => other.used - one.used)[0] as Terminal | undefined;

/**
 * Puts a note in the agent's box for the person to send. Not while it is asking something: the text could
 * be taken as the answer, and that may be a permission.
 * VI: Đưa ghi chú vào ô nhập của agent để người dùng tự gửi. Không đưa khi agent đang hỏi: chữ có thể bị
 * VI: hiểu là câu trả lời, mà đó có thể là câu hỏi xin quyền.
 */
export function giveNote(key: string, text: string) {
   const terminal = agentOf(key);
   if (!terminal) {
      return {
         vi: 'Chưa có agent nào đang chạy trong workspace này.',
         en: 'No agent is running in this workspace.',
      };
   }
   const state = stateOf(terminal);
   const sure = () =>
      confirm(
         language() === 'en'
            ? `Is ${terminal.name} asking you something? Answer it first. Add the note now?`
            : `${terminal.name} có đang hỏi bạn điều gì không? Nếu có, hãy trả lời trước. Đưa ghi chú vào bây giờ?`
      );
   if (state === 'blocked' || (state === 'turn' && !sure())) {
      return {
         vi: `${terminal.name} đang chờ bạn trả lời. Hãy trả lời trước.`,
         en: `${terminal.name} is waiting for your answer. Answer it first.`,
      };
   }
   terminal.screen.paste(`${text} `);
   terminal.place.activate(terminal.place.find(terminal.screen.id)!);
}

export function prepareTerminals(go: (key: string) => void) {
   ipcRenderer.on('output', (_event, id, text) => terminals.get(id)?.screen.write(text));
   ipcRenderer.on('ended', (_event, id) => terminals.get(id)?.screen.end());
   ipcRenderer.on('show-terminal', (_event, id) => showTerminal(id, go));
}

export function recolour() {
   for (const { screen } of terminals.values()) screen.setColors();
}

export const placeName = (path: string) => taskOf(path) ?? nameOf(path);
