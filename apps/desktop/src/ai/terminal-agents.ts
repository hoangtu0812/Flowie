// The state of the agent in each terminal, worked out in the session daemon after Orca's agent hooks
// (src/main/agent-hooks): Claude Code's hooks and Codex's notify say what the agent does and which session
// it runs; without them, what the program prints about itself (OSC 7501, then its title) is read from the
// terminal's own output. A hook outranks the screen. Because this runs in the daemon, the phone, the
// computer's notifications and Activity know an agent waits for approval even with no window open.
// VI: Trạng thái agent trong từng terminal, tính ở daemon phiên theo agent hooks của Orca (src/main/agent-hooks):
// VI: hook của Claude Code và notify của Codex cho biết agent đang làm gì và chạy phiên nào; không có chúng thì đọc
// VI: điều chương trình tự in về mình (OSC 7501, rồi tiêu đề) từ chính output của terminal. Hook được ưu tiên hơn
// VI: màn hình. Vì chạy trong daemon nên điện thoại, thông báo của máy và Activity biết agent đang chờ duyệt kể cả
// VI: khi không mở cửa sổ nào.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AgentId, AgentState, AgentStatus } from './types';

const SUPPORTED = '?:states=blocked,working,error,done,idle:kinds=permission,question,auth';
const ORDER: AgentState[] = ['blocked', 'working', 'failed', 'done', 'idle'];
// A session id goes into a typed command, so only these characters are let through.
// VI: Id phiên được gõ vào lệnh, nên chỉ cho qua các ký tự này.
const SESSION = /^[\w-]{6,128}$/;

type Entry = {
   ptyId: string;
   worktreeId: string;
   paneKey: string;
   agent?: AgentId;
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
};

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

export const cleanTitle = (title: string) => title.replace(/^[◐◑◒◓✳⠀-⣿]\s*/, '').trim();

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
      private readonly reply: (ptyId: string, text: string) => void
   ) {}

   track(ptyId: string, worktreeId: string, paneKey: string, agent?: AgentId) {
      this.all.set(ptyId, { ptyId, worktreeId, paneKey, agent, records: new Map(), title: '', detail: '', rest: '' });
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

   sessionOf(ptyId: string) {
      const entry = this.all.get(ptyId);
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
         if (code === 7501) this.osc(entry, body);
         else if (code === 0 || code === 2) {
            entry.title = body;
            if (/^[◐◑◒◓⠀-⣿]/.test(body)) entry.titled = 'working';
            else if (body.startsWith('✳')) entry.titled = entry.titled === 'working' ? 'done' : 'idle';
         }
      }
      this.publish(entry);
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
      if (agent === 'codex') {
         // Codex's notify comes when a turn ends. VI: notify của Codex tới khi một lượt kết thúc.
         if (payload.type === 'agent-turn-complete') {
            entry.records.clear();
            entry.titled = 'done';
            entry.detail = '';
         }
         return this.publish(entry), true;
      }
      const event = String(payload.hook_event_name ?? '');
      if (event === 'SessionStart') {
         entry.hooked ??= 'idle';
      } else if (event === 'UserPromptSubmit') {
         entry.hooked = 'working';
         entry.detail = short(payload.prompt);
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
         before.agent === entry.agent;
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
         stateStartedAt: before && before.state === state ? before.stateStartedAt : now,
         updatedAt: now,
      };
      this.changed(entry.last!);
   }
}

// Claude Code's hooks, given with --settings when Flowie starts it in a terminal, so the person's own
// settings files are never touched. Every hook runs `flowie hook claude`, which prints nothing and always
// ends well, so it can neither slow nor block the agent.
// VI: Hook của Claude Code, đưa qua --settings khi Flowie mở nó trong terminal, nên file cài đặt của người dùng
// VI: không bao giờ bị sửa. Mỗi hook chạy `flowie hook claude`, lệnh không in gì và luôn kết thúc êm, nên không thể
// VI: làm chậm hay chặn agent.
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

// What resumes an agent's session in a new terminal. VI: Lệnh resume phiên của agent trong terminal mới.
export function resumeCommand(agent: AgentId | undefined, sessionId: string | undefined) {
   if (!sessionId || !SESSION.test(sessionId)) return undefined;
   if (agent === 'claude') return `claude --resume ${sessionId}`;
   if (agent === 'codex') return `codex resume ${sessionId}`;
   return undefined;
}
