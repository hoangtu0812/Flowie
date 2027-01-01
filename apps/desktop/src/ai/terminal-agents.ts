// The state of the agent in each terminal, worked out in the session daemon: Claude Code's hooks and Codex's notify say what the agent does and which session
// it runs; without them, what the program prints about itself (OSC 7501, then its title) is read from the
// terminal's own output. A hook outranks the screen. Because this runs in the daemon, the phone, the
// computer's notifications and Activity know an agent waits for approval even with no window open.
// VI: Trạng thái agent trong từng terminal, tính ở daemon phiên:
// VI: hook của Claude Code và notify của Codex cho biết agent đang làm gì và chạy phiên nào; không có chúng thì đọc
// VI: điều chương trình tự in về mình (OSC 7501, rồi tiêu đề) từ chính output của terminal. Hook được ưu tiên hơn
// VI: màn hình. Vì chạy trong daemon nên điện thoại, thông báo của máy và Activity biết agent đang chờ duyệt kể cả
// VI: khi không mở cửa sổ nào.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { readCommand } from '../ai-ui/command-words';
import { claudeRests, runningClaude, type RunningClaude } from './claude-running';
import { taskIdIn } from './task-brief';
import { cleanTitle, type AgentId, type AgentState, type AgentStatus } from './types';

const SUPPORTED = '?:states=blocked,working,error,done,idle:kinds=permission,question,auth';
const ORDER: AgentState[] = ['blocked', 'working', 'failed', 'done', 'idle'];
// A session id goes into a typed command, so only these characters are let through.
// VI: Id phiên được gõ vào lệnh, nên chỉ cho qua các ký tự này.
const SESSION = /^[\w-]{6,128}$/;

// What a terminal program is told without a key being pressed: focus, the mouse, and answers to its questions.
// VI: Những gì chương trình trong terminal được báo mà không có phím nào được bấm: focus, chuột, và lời đáp cho câu nó hỏi.
const REPORTS = /\x1b\[(?:[IO]|<[\d;]*[Mm]|M[\s\S]{3}|[?>][\d;]*[cu]|\??[\d;]*(?:[nR]|\$y))|\x1b[\]P][^\x07\x1b]*(?:\x07|\x1b\\)/g;

// A command line that starts Claude Code, also by its path. VI: Dòng lệnh mở Claude Code, kể cả bằng đường dẫn.
const CLAUDE = /^(?:& ?)?(?:"[^"]*[\\/]claude(?:\.\w+)?"|'[^']*[\\/]claude(?:\.\w+)?'|(?:\S*[\\/])?claude(?:\.\w+)?)(?:\s|$)/i;
// When to look for the session of a `claude` no hook spoke for: once its own hook would have come, then for a slow start or
// a question it asks first. shortcut: found later than two minutes it is not looked for, until people wait longer than that.
// VI: Khi nào tìm phiên của một `claude` không có hook nào lên tiếng: sau lúc hook của nó đáng ra đã tới, rồi cho lần mở chậm hay
// VI: câu nó hỏi trước. shortcut: quá hai phút thì không tìm nữa, tới khi có người chờ lâu hơn thế.
const LOOKS = [3_000, 7_000, 20_000, 90_000];
// When to look whether a key stopped Claude Code's turn: once it has had time to stop, and again for a hook that was still on its way.
// VI: Khi nào xem một phím có dừng lượt của Claude Code không: khi nó đã đủ thời gian để dừng, và lần nữa phòng khi còn một hook đang trên đường tới.
const STOPPED = [1_000, 4_000];

// The link of a Flowie task, as the Tasks tile types it. VI: Link của một task Flowie, như ô Tasks gõ vào.
const TASK_LINK = /\/issue\/([A-Za-z][A-Za-z0-9]{1,9}-\d{1,6})\b/;
const teamOf = (task: string) => task.slice(0, task.lastIndexOf('-'));

type Entry = {
   ptyId: string;
   worktreeId: string;
   paneKey: string;
   agent?: AgentId;
   // The agent Flowie opened this terminal for, if any: `agent` may also be one the person started. VI: Agent mà Flowie mở terminal này cho, nếu có: `agent` cũng có thể do người dùng tự mở.
   openedFor?: AgentId;
   // Claude Code's hooks speak for the agent once one is heard. VI: Khi đã nghe hook của Claude Code thì hook quyết định.
   hooked?: AgentState;
   records: Map<string, AgentState>;
   titled?: AgentState;
   title: string;
   detail: string;
   sessionId?: string;
   transcript?: string;
   // The start of an escape sequence cut by the end of a chunk. VI: Đầu một chuỗi escape bị cắt ở cuối khúc output.
   rest: string;
   last?: AgentStatus;
   // Whether the shell runs a command (it marks where one starts and ends), and whether an agent's hook was heard from inside it.
   // VI: Shell có đang chạy một lệnh không (nó đánh dấu lệnh bắt đầu và kết thúc), và đã nghe hook của agent từ trong lệnh đó chưa.
   runs?: boolean;
   agentIn?: boolean;
   // The `claude` its shell runs now, and its session once found (claude-running.ts). VI: `claude` mà shell của nó đang chạy, và phiên khi đã tìm thấy (claude-running.ts).
   claude?: { found?: RunningClaude };
   // The look that goes on for the last key that may have stopped its turn. VI: Lần xem đang diễn ra cho phím gần nhất có thể đã dừng lượt của nó.
   look?: object;
   // The Flowie task its agent was last sent, null once it surely has none, and whether that came with the task's link. `pasted` names a
   // task in words that stand in the box, not sent yet.
   // VI: Task Flowie được gửi cho agent gần nhất, null khi chắc chắn không còn task nào, và task đó có kèm link hay không. `pasted` là đoạn
   // VI: chữ có nhắc task đang nằm trong ô nhắn, chưa gửi.
   task?: string | null;
   linked?: boolean;
   pasted?: string;
   // Keys the person pressed, counted: all of them, up to the last Enter, and up to the last the agent took as a message.
   // VI: Số phím người dùng đã bấm: tất cả, tính tới Enter cuối, và tính tới lần cuối agent nhận thành tin nhắn.
   keys: number;
   entered: number;
   taken: number;
};

export type Hears = 'yes' | 'later' | 'typing' | 'none';
export type HookPayload = Record<string, unknown>;

const short = (value: unknown, most = 160) =>
   String(value ?? '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, most);

// "Bash: npm test", "Edit: src/app.ts". VI: "Bash: npm test", "Edit: src/app.ts".
function toolLine(payload: HookPayload) {
   const input = (payload.tool_input ?? {}) as Record<string, unknown>;
   const target = input.command ?? input.file_path ?? input.path ?? input.pattern ?? input.url ?? input.description;
   return short(`${payload.tool_name ?? 'Tool'}${target ? `: ${target}` : ''}`);
}

// OSC 7501 sends `msg` as base64 of UTF-8 text; anything that does not decode cleanly is dropped.
// VI: OSC 7501 gửi `msg` dạng base64 của UTF-8; phần giải mã không sạch bị bỏ.
export function decodeMessage(encoded: string) {
   try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.from(encoded, 'base64'));
      return /[\u0000-\u001f\u007f-\u009f]/.test(text) ? '' : text.slice(0, 200);
   } catch {
      return '';
   }
}

// The OSC sequences in a piece of output, and what is left of one that the piece cut short.
// VI: Các chuỗi OSC trong một khúc output, và phần còn lại của chuỗi bị khúc đó cắt ngang.
export function oscsIn(text: string) {
   const found: { code: number; body: string }[] = [];
   const pattern = /\x1b\](\d+);([^\x07\x1b]*)(?:\x07|\x1b\\)/g;
   for (const match of text.matchAll(pattern)) found.push({ code: Number(match[1]), body: match[2] });
   const open = text.lastIndexOf('\x1b]');
   let rest = '';
   if (open >= 0 && !/\x07|\x1b\\/.test(text.slice(open))) rest = text.slice(open, open + 4096);
   else if (text.endsWith('\x1b')) rest = '\x1b';
   return { found, rest };
}

export class TerminalAgents {
   private readonly all = new Map<string, Entry>();

   constructor(
      private readonly changed: (status: AgentStatus) => void,
      // Answers the program's "which states do you know?" question. VI: Trả lời câu hỏi "biết những trạng thái nào?".
      private readonly reply: (ptyId: string, text: string) => void,
      // Finds the Claude Code started in a terminal since a time, and hears that its session is known now.
      // VI: Tìm Claude Code được mở trong một terminal từ một thời điểm, và được báo khi đã biết phiên của nó.
      private readonly find: (ptyId: string, since: number) => Promise<RunningClaude | undefined> = async () => undefined,
      private readonly known: (ptyId: string) => void = () => {}
   ) {}

   track(ptyId: string, worktreeId: string, paneKey: string, agent?: AgentId, sessionId?: string) {
      this.all.set(ptyId, { ptyId, worktreeId, paneKey, agent, openedFor: agent, sessionId, records: new Map(), title: '', detail: '', rest: '', keys: 0, entered: 0, taken: 0 });
      if (agent) this.publish(this.all.get(ptyId)!);
   }

   move(ptyId: string, worktreeId: string) {
      const entry = this.all.get(ptyId);
      if (!entry) return;
      entry.worktreeId = worktreeId;
      if (entry.last) this.changed((entry.last = { ...entry.last, worktreeId }));
   }

   forget(ptyId: string) {
      this.all.delete(ptyId);
   }

   // The terminal has exited, so no agent runs in it. Its session stays known, to be resumed.
   // VI: Terminal đã thoát, nên không còn agent nào chạy trong đó. Phiên của nó vẫn được nhớ, để nối lại.
   ended(ptyId: string) {
      const entry = this.all.get(ptyId);
      if (!entry) return;
      this.gone(entry);
      this.publish(entry);
   }

   // What an agent that is gone last said no longer holds. VI: Điều mà agent không còn nữa nói lần cuối không còn đúng.
   private gone(entry: Entry) {
      if (entry.agentIn || entry.hooked || entry.records.size || entry.titled === 'working') {
         entry.records.clear();
         [entry.hooked, entry.titled, entry.detail] = [undefined, 'idle', ''];
      }
      entry.agentIn = false;
   }

   // Claude Code runs no hook when the person stops its turn or refuses what it asks, so its record is asked after a key that may have done
   // that. Only a session that says it is at rest is shown so: a quiet turn goes on, and a request may still wait.
   // VI: Claude Code không chạy hook nào khi người dùng dừng lượt hay từ chối điều nó hỏi, nên sau phím có thể đã làm việc đó thì hỏi bản ghi
   // VI: của nó. Chỉ phiên tự nói đang nghỉ mới được hiện là nghỉ: lượt im lặng vẫn đang chạy, và yêu cầu có thể vẫn đang chờ.
   private async stopped(entry: Entry) {
      const look = (entry.look = {});
      for (const wait of STOPPED) {
         await delay(wait, undefined, { ref: false });
         if (entry.look !== look || this.all.get(entry.ptyId) !== entry) return;
         if ((entry.hooked !== 'working' && entry.hooked !== 'blocked') || !claudeRests(entry.sessionId)) continue;
         [entry.hooked, entry.detail] = ['idle', ''];
         this.publish(entry);
      }
   }

   // What the person types in a terminal. An answer to the agent's own request leaves nothing in its message box.
   // VI: Những gì người dùng gõ trong terminal. Trả lời yêu cầu của agent không để lại gì trong ô nhắn của nó.
   typed(ptyId: string, data: string) {
      const entry = this.all.get(ptyId);
      const keys = data.replace(REPORTS, '');
      if (!entry || !keys) return;
      const stops = keys === '\x1b' || keys === '\x03';
      if (entry.hooked === 'blocked' || (entry.hooked === 'working' && stops)) void this.stopped(entry);
      if (entry.agentIn && entry.hooked === 'blocked') return;
      entry.keys += 1;
      // shortcut: only a task pasted or dragged in is seen here, not one typed letter by letter; Claude Code's hook tells those too. Collect the letters when people type ids to other agents.
      // VI: shortcut: ở đây chỉ thấy task được dán hay kéo vào, không thấy task gõ từng chữ; hook của Claude Code thì báo cả loại đó. Hãy gom chữ khi có người gõ mã cho agent khác.
      if (taskIdIn(keys)) entry.pasted = keys;
      // Esc and Ctrl+C stop Codex's turn, which it does not report. VI: Esc và Ctrl+C dừng lượt của Codex, việc mà nó không báo.
      if (entry.agent === 'codex' && entry.titled === 'working' && stops) {
         entry.titled = 'idle';
         this.publish(entry);
      }
      if (!keys.endsWith('\r') || keys.endsWith('\x1b\r')) return;
      entry.entered = entry.keys;
      const { pasted } = entry;
      entry.pasted = undefined;
      // Hooks say what was really sent; a shell's own prompt takes no task. VI: Hook cho biết điều thật sự được gửi; dấu nhắc của shell thì không nhận task.
      if (!pasted || entry.hooked || !entry.last || entry.runs === false) return;
      this.take(entry, pasted);
      // Codex says only when a turn ends. VI: Codex chỉ báo khi một lượt kết thúc.
      if (entry.agent === 'codex' && !entry.records.size) entry.titled = 'working';
      this.publish(entry);
   }

   // A message names a task: the agent has it from here on, through later messages that name none. A word that only looks like one, such as
   // UTF-8, does not take the place of a task given with its link.
   // VI: Tin nhắn có nhắc một task: từ đây agent giữ task đó, kể cả qua các tin sau không nhắc task nào. Chữ chỉ trông giống mã task, như
   // VI: UTF-8, không thay được task đã giao kèm link.
   private take(entry: Entry, text: string) {
      const link = TASK_LINK.exec(text)?.[1];
      const task = (link ?? taskIdIn(text))?.toUpperCase();
      if (!task || (!link && entry.linked && entry.task && teamOf(entry.task) !== teamOf(task))) return;
      entry.task = task;
      entry.linked ||= !!link;
   }

   // The person took the task off this terminal. VI: Người dùng gỡ task khỏi terminal này.
   dropTask(ptyId: string) {
      const entry = this.all.get(ptyId);
      if (!entry) return;
      entry.task = null;
      entry.linked = false;
      this.publish(entry);
   }

   // Whether words typed into this terminal now would reach an agent that is at rest with an empty message box: `yes`; `later`,
   // as it is in a turn and nothing is half typed; `typing`, as the person may have words there, which an Enter would send; or
   // `none`: a shell, an agent that ended, or one Flowie hears nothing from.
   // VI: Chữ gõ vào terminal này lúc này có tới một agent đang nghỉ với ô nhắn trống không: `yes`; `later`, vì nó đang trong lượt
   // VI: và không có gì gõ dở; `typing`, vì người dùng có thể có chữ ở đó, mà một Enter sẽ gửi đi; hoặc `none`: là shell, agent đã
   // VI: kết thúc, hay agent mà Flowie không nghe được gì.
   hears(ptyId: string): Hears {
      const entry = this.all.get(ptyId);
      if (!entry?.agentIn) return 'none';
      if (entry.keys > Math.max(entry.entered, entry.taken)) return 'typing';
      const { state } = entry.last ?? {};
      if (state === 'working' || state === 'blocked') return 'later';
      return entry.keys === entry.taken ? 'yes' : 'typing';
   }

   // Where the terminal of an agent that Flowie opened is now. VI: Nơi terminal của agent do Flowie mở đang ở.
   placeOf(ptyId: string | undefined, agent: AgentId) {
      const entry = ptyId ? this.all.get(ptyId) : undefined;
      return entry?.openedFor === agent ? entry.worktreeId : undefined;
   }

   sessionOf(ptyId: string) {
      const entry = this.all.get(ptyId);
      // Read again each time: /clear and /resume change the session of a Claude Code that runs. Hooks say so themselves.
      // VI: Đọc lại mỗi lần: /clear và /resume đổi phiên của Claude Code đang chạy. Hook thì tự báo điều đó.
      const found = !entry?.agentIn && entry?.claude?.found;
      const sessionId = found && (runningClaude(found.pid)?.sessionId ?? found.sessionId);
      if (sessionId && SESSION.test(sessionId)) return { agent: 'claude' as const, sessionId, transcript: undefined };
      return entry ? { agent: entry.agent, sessionId: entry.sessionId, transcript: entry.transcript } : undefined;
   }

   list() {
      return [...this.all.values()].flatMap(({ last }) => (last ? [last] : []));
   }

   // What the terminal printed: OSC 7501 records and the window title. VI: Những gì terminal in: bản ghi OSC 7501 và tiêu đề cửa sổ.
   output(ptyId: string, text: string) {
      const entry = this.all.get(ptyId);
      if (!entry || (!text.includes('\x1b') && !entry.rest)) return;
      const { found, rest } = oscsIn(entry.rest + text);
      entry.rest = rest;
      if (!found.length) return;
      for (const { code, body } of found) {
         // The shell's own marks (OSC 133): C as a command starts, D as it ends, A at the prompt.
         // VI: Dấu của chính shell (OSC 133): C khi lệnh bắt đầu, D khi kết thúc, A ở dấu nhắc.
         if (code === 133) {
            entry.runs = body.startsWith('C');
            // An agent that crashed or was stopped says nothing itself. VI: Agent bị lỗi hay bị dừng thì tự nó không báo gì.
            this.gone(entry);
            entry.claude = undefined;
            if (entry.runs && CLAUDE.test(readCommand(body))) void this.follow(entry);
         } else if (code === 7501) this.osc(entry, body);
         else if (code === 0 || code === 2) {
            entry.title = body;
            if (/^[◐◑◒◓⠀-⣿]/.test(body)) entry.titled = 'working';
            else if (body.startsWith('✳')) entry.titled = entry.titled === 'working' ? 'done' : 'idle';
         }
      }
      this.publish(entry);
   }

   // Looks for the session of a `claude` until a hook speaks for it, it ends, or it is found. VI: Tìm phiên của một `claude` tới khi có hook lên tiếng, nó kết thúc, hoặc đã tìm thấy.
   private async follow(entry: Entry) {
      const claude: Entry['claude'] = (entry.claude = {});
      // The shell's mark may be read a moment after the program began. VI: Dấu của shell có thể được đọc sau khi chương trình đã bắt đầu một chút.
      const since = Date.now() - 1_000;
      const over = () => entry.claude !== claude || entry.agentIn || this.all.get(entry.ptyId) !== entry;
      for (const wait of LOOKS) {
         await delay(wait, undefined, { ref: false });
         if (over()) return;
         claude.found = await this.find(entry.ptyId, since).catch(() => undefined);
         if (over()) return;
         if (claude.found) return this.known(entry.ptyId);
      }
   }

   private osc(entry: Entry, body: string) {
      if (body === '?') return this.reply(entry.ptyId, `\x1b]7501;${SUPPORTED}\x1b\\`);
      const fields = Object.fromEntries(
         body.split(':').map((pair) => pair.split(/=(.*)/s).map((part) => part.trim()))
      ) as Record<string, string>;
      if (fields.msg !== undefined) entry.detail = decodeMessage(fields.msg);
      if (fields.state === 'clear') {
         entry.records.clear();
         entry.detail = '';
      } else if (fields.state && ORDER.includes(fields.state === 'error' ? 'failed' : (fields.state as AgentState))) {
         entry.records.set(fields.id ?? '', fields.state === 'error' ? 'failed' : (fields.state as AgentState));
      }
   }

   // One hook call from `flowie hook <agent>`. VI: Một lần gọi hook từ `flowie hook <agent>`.
   hook(ptyId: string | undefined, agent: string, payload: HookPayload) {
      const entry = ptyId ? this.all.get(ptyId) : undefined;
      if (!entry) return false;
      const session = String(payload.session_id ?? payload['thread-id'] ?? '');
      if (SESSION.test(session)) entry.sessionId = session;
      if (typeof payload.transcript_path === 'string') entry.transcript = payload.transcript_path;
      if (agent === 'claude' || agent === 'codex') entry.agent ??= agent;
      entry.agentIn = !!entry.runs && payload.hook_event_name !== 'SessionEnd';
      if (agent === 'codex') {
         // Codex's notify comes when a turn ends. VI: notify của Codex tới khi một lượt kết thúc.
         if (payload.type === 'agent-turn-complete') {
            entry.taken = entry.entered;
            entry.records.clear();
            entry.titled = 'done';
            entry.detail = '';
         }
         return this.publish(entry), true;
      }
      const event = String(payload.hook_event_name ?? '');
      if (event === 'SessionStart' || event === 'UserPromptSubmit') entry.taken = entry.entered;
      if (event === 'SessionStart') {
         entry.hooked ??= 'idle';
         // A new conversation has no task yet; a resumed one goes on with its own. VI: Cuộc trò chuyện mới chưa có task; cuộc được mở lại thì đi tiếp với task của nó.
         if (payload.source === 'startup' || payload.source === 'clear') [entry.task, entry.linked] = [null, false];
      } else if (event === 'UserPromptSubmit') {
         entry.hooked = 'working';
         entry.detail = short(payload.prompt);
         this.take(entry, String(payload.prompt ?? ''));
      } else if (event === 'PreToolUse' || event === 'PostToolUse') {
         entry.hooked = 'working';
         entry.detail = toolLine(payload);
      } else if (event === 'PermissionRequest') {
         entry.hooked = 'blocked';
         entry.detail = `${toolLine(payload)}?`;
      } else if (event === 'Notification') {
         // Only a permission prompt needs the person; "waiting for input" is the end of a turn.
         // VI: Chỉ yêu cầu cấp quyền mới cần người dùng; "đang chờ nhập" là cuối lượt.
         const message = short(payload.message);
         if (payload.notification_type === 'permission_prompt' || /permission/i.test(message)) {
            entry.hooked = 'blocked';
            entry.detail = message;
         }
      } else if (event === 'Stop') {
         entry.hooked = 'done';
         entry.detail = '';
      } else if (event === 'StopFailure') {
         entry.hooked = 'failed';
         entry.detail = short(payload.error ?? payload.message);
      } else if (event === 'SessionEnd') {
         entry.hooked = 'idle';
         entry.detail = '';
      }
      this.publish(entry);
      return true;
   }

   private publish(entry: Entry) {
      const states = [...entry.records.values()];
      let state = entry.hooked ?? ORDER.find((one) => states.includes(one)) ?? entry.titled;
      if (!state && !entry.agent) return;
      state ??= 'idle';
      const tabId = entry.paneKey.slice(0, entry.paneKey.lastIndexOf(':')) || entry.paneKey;
      const before = entry.last;
      const same =
         before &&
         before.state === state &&
         before.detail === (entry.detail || undefined) &&
         before.title === cleanTitle(entry.title) &&
         before.sessionId === entry.sessionId &&
         before.agent === entry.agent &&
         before.task === entry.task;
      if (same) return;
      const now = Date.now();
      entry.last = {
         paneKey: entry.paneKey,
         tabId,
         worktreeId: entry.worktreeId,
         ptyId: entry.ptyId,
         agent: entry.agent,
         state,
         title: cleanTitle(entry.title),
         detail: entry.detail || undefined,
         sessionId: entry.sessionId,
         task: entry.task,
         stateStartedAt: before && before.state === state ? before.stateStartedAt : now,
         updatedAt: now,
      };
      this.changed(entry.last!);
   }
}

// Claude Code's hooks, given with --settings when Flowie starts it in a terminal, so the person's own
// settings files are never touched. Every hook runs `flowie hook claude`, which always ends well and soon, so
// it can neither slow nor block the agent. It prints nothing but the person's notes when a session starts (terminal-notes.ts).
// VI: Hook của Claude Code, đưa qua --settings khi Flowie mở nó trong terminal, nên file cài đặt của người dùng
// VI: không bao giờ bị sửa. Mỗi hook chạy `flowie hook claude`, lệnh luôn kết thúc êm và nhanh, nên không thể làm
// VI: chậm hay chặn agent. Lệnh không in gì ngoài sổ nhớ của người dùng khi một phiên bắt đầu (terminal-notes.ts).
const CLAUDE_EVENTS = [
   'SessionStart',
   'UserPromptSubmit',
   'PreToolUse',
   'PostToolUse',
   'PermissionRequest',
   'Notification',
   'Stop',
   'StopFailure',
   'SessionEnd',
];

// `runtime` is what runs the `flowie` CLI (node-path.ts cliRuntime): node and cli.js, or Flowie itself.
// VI: `runtime` là thứ chạy CLI `flowie` (cliRuntime trong node-path.ts): node và cli.js, hoặc chính Flowie.
export function writeHookFiles(home: string, runtime: string[]) {
   const folder = join(home, 'hooks');
   mkdirSync(folder, { recursive: true });
   const parts = runtime.map((part) => part.replaceAll('\\', '/'));
   // Claude Code gives this to a shell: a line that starts with a quoted path is an error in PowerShell, which it uses without Git
   // Bash, and neither shell looks for `node` in the current folder.
   // VI: Claude Code đưa dòng này cho một shell: dòng mở đầu bằng đường dẫn trong nháy là lỗi với PowerShell, shell nó dùng khi không có
   // VI: Git Bash, và cả hai shell đều không tìm `node` trong thư mục hiện tại.
   const command = `${parts.map((part, at) => (at === 0 && /\/node\.exe$/i.test(part) ? 'node' : part)).map((part) => (/^[\w.-]+$/.test(part) ? part : `"${part}"`)).join(' ')} hook claude`;
   const settings = {
      hooks: Object.fromEntries(
         CLAUDE_EVENTS.map((event) => [event, [{ hooks: [{ type: 'command', command, timeout: 10 }] }]])
      ),
   };
   const file = join(folder, 'claude-settings.json');
   writeFileSync(file, JSON.stringify(settings, null, 2));
   return { claudeSettings: file, notify: [...parts, 'hook', 'codex'] };
}

// A command Flowie types into a terminal, with its hooks put in: Claude Code gets --settings, Codex a
// notify program. Quoting holds in PowerShell, cmd and POSIX shells alike; other commands pass unchanged.
// VI: Lệnh Flowie gõ vào terminal, có chèn hook: Claude Code nhận --settings, Codex nhận chương trình notify. Cách
// VI: đặt nháy đúng cho cả PowerShell, cmd và shell POSIX; lệnh khác giữ nguyên.
export function withHooks(command: string, files: { claudeSettings: string; notify: string[] }) {
   const settings = files.claudeSettings.replaceAll('\\', '/');
   if (/^claude(\s|$)/.test(command)) return command.replace(/^claude/, `claude --settings "${settings}"`);
   if (/^codex(\s|$)/.test(command)) {
      const program = files.notify.map((part) => `'${part}'`).join(',');
      return command.replace(/^codex/, `codex -c "notify=[${program}]"`);
   }
   return command;
}

// Codex, opened or resumed by Flowie, asks the person before it goes beyond its folder. Left to itself, some versions let an
// agent of their own approve. This wins over the person's Codex settings, as it does in a chat; it never adds a question where
// they chose none (`approval_policy = "never"`). A Codex before 0.115.0 does not know the setting and passes over it. There is
// nothing to quote, so every shell reads it alike.
// VI: Codex do Flowie mở hoặc mở lại thì hỏi người dùng trước khi làm gì ngoài thư mục của nó. Nếu không nói gì, có bản để agent
// VI: của chính nó duyệt thay. Thiết lập này thắng cấu hình Codex của người dùng, giống như trong chat; nó không thêm câu hỏi khi
// VI: họ đã chọn không hỏi gì (`approval_policy = "never"`). Codex trước 0.115.0 không biết thiết lập này và bỏ qua. Không có gì
// VI: phải đặt trong nháy, nên shell nào cũng đọc như nhau.
export const asksPerson = (command: string) => command.replace(/^codex(?=\s|$)/, 'codex -c approvals_reviewer=user');

// What resumes an agent's session in a new terminal. VI: Lệnh resume phiên của agent trong terminal mới.
export function resumeCommand(agent: AgentId | undefined, sessionId: string | undefined) {
   if (!sessionId || !SESSION.test(sessionId)) return undefined;
   if (agent === 'claude') return `claude --resume ${sessionId}`;
   if (agent === 'codex') return `codex resume ${sessionId}`;
   return undefined;
}
