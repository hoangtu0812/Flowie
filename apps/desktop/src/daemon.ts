// The session daemon, after Orca's process host: Flowie started again with --flowie-daemon=<userData>,
// without a window. It runs the AI Workspace terminals (Ptys) and native chats (Chats), so terminals,
// the agents in them and chat agents go on while the app is closed, and the app finds them again when
// it comes back. Each terminal still runs in a process of its own (terminal.js).
// VI: Daemon phiên, theo process host của Orca: chính Flowie được mở lại với --flowie-daemon=<userData>, không
// VI: có cửa sổ. Nó chạy terminal (Ptys) và chat native (Chats) của AI Workspace, nên terminal, agent trong đó và
// VI: agent chat vẫn chạy khi app đã đóng, và app tìm lại được chúng khi mở lại. Mỗi terminal vẫn chạy trong
// VI: tiến trình riêng (terminal.js).
//
// Clients speak NDJSON over a named pipe (Windows) or a Unix socket (macOS), never over the network.
// The first line must be {"type":"hello","token":…}; the token says who the client is, never the client:
// - the app's key, which the app makes, hands over in FLOWIE_DAEMON_KEY when it starts the daemon and
//   keeps sealed with safeStorage. The daemon drops it from its environment at once, so no terminal,
//   chat or agent inherits it. The app calls every method and hears every event.
// - the CLI token in daemon.json, which every agent can read through FLOWIE_HOME. It runs `orch.run`
//   and nothing else, so an agent cannot answer its own permission requests or widen its own access.
// Anything else closes the connection. The pipe's name is random too, so another account on the
// computer cannot open it first.
// VI: Client nói chuyện bằng NDJSON qua named pipe (Windows) hoặc Unix socket (macOS), không bao giờ qua mạng.
// VI: Dòng đầu tiên phải là {"type":"hello","token":…}; token cho biết client là ai, client không tự khai:
// VI: - khoá của app: app tạo, trao qua FLOWIE_DAEMON_KEY khi mở daemon và giữ dạng niêm bằng safeStorage. Daemon
// VI:   xoá nó khỏi môi trường ngay, nên không terminal, chat hay agent nào thừa hưởng. App gọi được mọi method và
// VI:   nghe mọi sự kiện.
// VI: - token CLI trong daemon.json, mọi agent đọc được qua FLOWIE_HOME. Nó chỉ chạy `orch.run`, nên agent không
// VI:   thể tự duyệt yêu cầu cấp quyền của mình hay tự nới quyền.
// VI: Gửi gì khác là bị cắt kết nối. Tên pipe cũng ngẫu nhiên, nên tài khoản khác trên máy không thể mở trước.
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, watch, writeFileSync } from 'node:fs';
import { createServer, type Socket } from 'node:net';
import { homedir, hostname } from 'node:os';
import { basename, delimiter, dirname, isAbsolute, join } from 'node:path';
import { spawn } from 'node:child_process';
import { app, nativeImage, Notification, powerMonitor, safeStorage } from 'electron';
import { Notices, NOTICES, type NoticeSettings, type Place } from './ai/notices';
import { Attachments } from './ai/attachments';
import { CallerTokens } from './ai/caller-token';
import { Chats, isChatAgent, type ChatChange, type ChatRules } from './ai/chat';
import { defaultBaseRef, git, listWorktrees, Problem } from './ai/git';
import { briefText, filesFor, taskIdIn, taskIdOfBranch, type TaskFacts } from './ai/task-brief';
import { Automations, botsRoot, startOfBot, type AutomationStart } from './ai/automations';
import { Orchestration, type Caller } from './ai/orchestration';
import { endTreesNow, journalChildren, letGoOfPrograms } from './ai/process-tree';
import { Ptys } from './ai/pty';
import type { Sessions } from './ai/processes';
import { claudeTranscript } from './ai/adopt';
import { resumeCommand, TerminalAgents, withHooks, writeHookFiles } from './ai/terminal-agents';
import { DESK, inWorktree, type AgentId, type ChatState, type Settings, type Tab, type WorkspaceSession } from './ai/types';
import type {
   HomeView,
   NeedItem,
   OverviewTab,
   OverviewWorktree,
   ResultItem,
} from './mobile/protocol';
import { chatMood, type BotMood } from './ai-ui/bot-mood';
import { runningStep } from './ai-ui/chat/activity';
import { mobileBots } from './mobile/bot-summary';
import { PhoneImages, withoutPaths } from './mobile/images';
import { machineName, WorktreePulls } from './mobile/machine';
import { continueOf, GoneFolders, lastLines, phoneSaid, phoneSessions, type Places } from './mobile/desk';
import { SessionReader } from './ai/session-reader';
import { MobileServer } from './mobile/server';
import { Usage } from './ai/usage';
import { accountOf, readTiers } from './ai/accounts';
import { needApp, phoneAutomations, phoneChanges, phoneCommit, phoneCommitDetails, phoneCommitDiff, phoneCommits, phoneCreateAutomation, phoneDiff, phoneFiles, phoneFolder, phoneFront, phoneCloseTab, phoneNewChat, phoneOpenTab, phoneRead, phoneRooms, phoneSetAutomation, phoneStage, type TabHost } from './mobile/phone';
import { Bots, readsGuide, unwrapped } from './ai/bots';
import { pullEvents } from './ai/hosting';
import { BrowserGate } from './ai/browser-access';
import { BROWSER_TOOL, browserStep, hostOf } from './ai/local-page';
import { Rooms } from './ai/rooms';
import { ThemeStore, themesRoot } from './ai/themes';
import { detectAgents } from './ai/agents';
import { AGENTS_DEFAULTS, agentsOf, chatStart } from './ai/agent-settings';
import { BOTS_DEFAULTS, isQuiet, runsBehind, type BotsSettings } from './ai/bot-types';
import { BOT_TEMPLATES } from './ai/bot-templates';
import type { ChatRecord } from './ai/types';
import { writeWhole } from './ai/whole-file';
import { recordCrash } from './crash-log';
import { claim, clearSocket, daemonFile, PROTOCOL, type DaemonFile, type DaemonState } from './daemon-file';

// Left with nothing running and nobody connected, the daemon waits this long before it ends.
// VI: Khi không còn gì chạy và không ai kết nối, daemon chờ chừng này rồi mới thoát.
const LINGER = 5_000;

// An app this far behind in reading gets no more chat events until it has caught up; then it reads its chats again.
// VI: App đọc chậm tới mức này thì không nhận thêm sự kiện chat cho tới khi theo kịp; khi đó nó đọc lại các chat.
// More than a socket's own buffer (64 KB), or no 'drain' tells when it has. VI: Phải lớn hơn bộ đệm của socket (64 KB), nếu không sẽ không có 'drain' báo khi đã kịp.
const MOST_UNREAD = Number(process.env.FLOWIE_MOST_UNREAD) || 8 * 1024 * 1024;
// What the app would learn again by reading its chats. VI: Những gì app biết lại được khi đọc lại các chat.
const REREAD = new Set(['ai:chat:record', 'ai:chat:state']);
// How long the app may take to answer: git makes and removes worktrees, which can be slow.
// VI: App có bao lâu để trả lời: git tạo và xoá worktree, việc có thể chậm.
const ASK_MS = Number(process.env.FLOWIE_ASK_MS) || 60_000;
const SLOW_ASK_MS = 10 * 60_000;

// The app sees events and answers the daemon's questions; the `flowie` CLI may only run commands.
// VI: App nhận sự kiện và trả lời câu hỏi của daemon; CLI `flowie` chỉ được chạy lệnh.
// `behind`: events were left out because it reads too slowly. VI: `behind`: đã bỏ bớt sự kiện vì nó đọc quá chậm.
type Client = { socket: Socket; ok: boolean; role: 'app' | 'cli'; behind?: boolean };

const ORCHESTRATION: Settings['orchestration'] = {
   enabled: true,
   depth: 2,
   autoClose: true,
   coordinatorApproves: false,
};

// The `flowie` command agents run: a shim beside the daemon that starts cli.js with Node. In the
// installed app cli.js sits outside the archive, where Node can read it.
// VI: Lệnh `flowie` agent chạy: một shim cạnh daemon mở cli.js bằng Node. Trong bản cài, cli.js nằm ngoài
// VI: gói nén để Node đọc được.
// What runs cli.js: Node when the person has it, which starts fastest, or else Flowie itself with
// --flowie-cli (entry.ts), so `flowie`, the agent hooks and Codex's notify work on a computer without
// Node. FLOWIE_CLI_RUNTIME=app chooses Flowie (tests do).
// VI: Thứ chạy cli.js: Node nếu người dùng có, mở nhanh nhất, không thì chính Flowie với --flowie-cli (entry.ts),
// VI: nên `flowie`, hook của agent và notify của Codex chạy được trên máy không có Node. FLOWIE_CLI_RUNTIME=app chọn
// VI: Flowie (test làm vậy).
export function cliRuntime(cli: string) {
   const windows = process.platform === 'win32';
   const node = (process.env.PATH ?? '')
      .split(delimiter)
      .some((folder) => folder && existsSync(join(folder, windows ? 'node.exe' : 'node')));
   if (node && process.env.FLOWIE_CLI_RUNTIME !== 'app') return ['node', cli];
   return [process.execPath, ...(app.isPackaged ? [] : [app.getAppPath()]), '--flowie-cli', '--'];
}

function writeShims(home: string) {
   const bin = join(home, 'bin');
   const cli = join(__dirname, 'cli.js').replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');
   const runtime = cliRuntime(cli);
   const quoted = runtime.map((part) => (/^[\w.-]+$/.test(part) ? part : `"${part}"`)).join(' ');
   mkdirSync(bin, { recursive: true });
   writeFileSync(join(bin, 'flowie.cmd'), `@${quoted} %*\r\n`);
   writeFileSync(join(bin, 'flowie'), `#!/bin/sh\nexec ${quoted} "$@"\n`, { mode: 0o755 });
   return { bin, cli, runtime };
}

export function runDaemon(home: string) {
   // The app's key, taken out of the environment before anything starts a child.
   // VI: Khoá của app, lấy ra khỏi môi trường trước khi bất cứ thứ gì mở tiến trình con.
   const appKey = process.env.FLOWIE_DAEMON_KEY ?? '';
   delete process.env.FLOWIE_DAEMON_KEY;
   if (appKey.length < 32) {
      app.exit(1);
      return;
   }
   // Said before Electron is ready, as it asks. VI: Phải nói trước khi Electron sẵn sàng, theo yêu cầu của nó.
   app.disableHardwareAcceleration();
   app.dock?.hide();
   // No window is ever opened, so nothing ends the daemon but itself.
   // VI: Daemon không mở cửa sổ nào, nên chỉ chính nó mới tự kết thúc.
   app.on('window-all-closed', () => {});
   const windows = process.platform === 'win32';
   const pipe = windows
      ? `\\\\.\\pipe\\flowie-${randomBytes(16).toString('hex')}`
      : join(home, 'daemon.sock');
   // Before anything in the profile is read or written. VI: Trước khi đọc hay ghi bất cứ gì trong profile.
   void claim(home)
      .then((claimed) => claimed && (windows || clearSocket(pipe)))
      .then((free) => (free ? serve(home, appKey, pipe) : Promise.reject(new Error('Another session daemon serves this profile.'))))
      .catch(notStarted);
}

// A daemon that could not start must end: it would go on holding the profile without listening.
// VI: Daemon không khởi động được phải kết thúc: nếu không nó vẫn chiếm profile mà không nghe.
function notStarted(cause: unknown) {
   console.error('[daemon] not started:', cause);
   // An installed copy prints nowhere, so the reason goes to the profile's crashes.log too; the daemon's own data is a folder in it.
   // VI: Bản đã cài không in ra đâu, nên lý do cũng vào crashes.log của profile; dữ liệu riêng của daemon là một thư mục trong đó.
   recordCrash(dirname(app.getPath('userData')), 'sessions', app.getVersion(), { cause });
   app.exit(1);
}

function serve(home: string, appKey: string, pipe: string) {
   const clients = new Set<Client>();
   const token = randomBytes(32).toString('hex');
   const windows = process.platform === 'win32';
   // Chats run in the folder the app names for each worktree when it opens a chat there.
   // VI: Chat chạy trong thư mục app cho biết của mỗi worktree khi mở chat ở đó.
   const folders = new Map<string, string>();
   let leaving: NodeJS.Timeout | undefined;
   let shuttingDown = false;
   const SHUTTING_DOWN = new Problem('Daemon phiên đang tắt.', 'The session daemon is shutting down.');
   const asks = new Map<
      number,
      { app: Client; timer: NodeJS.Timeout; resolve: (value: unknown) => void; reject: (error: Error) => void }
   >();
   let nextAsk = 1;
   const shims = writeShims(home);
   const hookFiles = writeHookFiles(home, shims.runtime);
   // Orchestration settings are the app's; the daemon reads them as saved.
   // VI: Cài đặt điều phối là của app; daemon đọc theo bản đã lưu.
   // A read that fails, as while Windows swaps the file, keeps the last ones instead of the defaults.
   // VI: Lần đọc bị lỗi, như khi Windows đang thay file, thì giữ bản đọc gần nhất thay vì về mặc định.
   let lastSettings = ORCHESTRATION;
   const orchestrationSettings = (): Settings['orchestration'] => {
      try {
         const saved = JSON.parse(readFileSync(join(home, 'ai-workspace.json'), 'utf8')) as {
            settings?: { orchestration?: Partial<Settings['orchestration']> };
         };
         lastSettings = { ...ORCHESTRATION, ...saved.settings?.orchestration };
      } catch {
         // Kept as it was. VI: Giữ như cũ.
      }
      return lastSettings;
   };
   // Settings › Agents, read the same way. VI: Settings › Agent, đọc cùng cách.
   let lastAgents = AGENTS_DEFAULTS;
   const agentsSettings = () => {
      try {
         lastAgents = agentsOf((JSON.parse(readFileSync(join(home, 'ai-workspace.json'), 'utf8')) as { settings?: Pick<Settings, 'agents'> }).settings);
      } catch {
         // Kept as it was. VI: Giữ như cũ.
      }
      return lastAgents;
   };
   // Settings › Bots, read the same way. VI: Settings › Bot, đọc cùng cách.
   let lastBots = BOTS_DEFAULTS;
   const botsSettings = (): BotsSettings => {
      try {
         const saved = JSON.parse(readFileSync(join(home, 'ai-workspace.json'), 'utf8')) as { settings?: { bots?: Partial<BotsSettings> } };
         lastBots = { ...BOTS_DEFAULTS, ...saved.settings?.bots };
      } catch {
         // Kept as it was. VI: Giữ như cũ.
      }
      return lastBots;
   };
   // Who a `flowie` command comes from is only believed with the token this daemon gave that chat or
   // terminal in FLOWIE_CALLER_TOKEN: the CLI token in daemon.json is the same for every agent, and
   // FLOWIE_CHAT_ID is only an environment variable, so without it an agent could name another chat
   // (a Full access bot) to start Full access workers or stop that chat's workers. A token lives in this
   // process only, from when its chat or terminal opens until it closes (caller-token.ts).
   // VI: Lệnh `flowie` đến từ ai chỉ được tin khi kèm token daemon này đã cấp cho chat hay terminal đó qua
   // VI: FLOWIE_CALLER_TOKEN: token CLI trong daemon.json giống nhau cho mọi agent, còn FLOWIE_CHAT_ID chỉ là biến môi
   // VI: trường, nên không có nó agent có thể khai tên chat khác (một bot Full access) để mở worker Full access hay
   // VI: dừng worker của chat đó. Token chỉ nằm trong tiến trình này, từ lúc chat hay terminal của nó mở tới lúc đóng
   // VI: (caller-token.ts).
   const callers = new CallerTokens();
   // The caller with only what its token proves; an unproven chat or terminal is the plain CLI.
   // VI: Người gọi chỉ giữ những gì token chứng minh được; chat hay terminal không chứng minh được là CLI thường.
   const verified = (caller: unknown) => {
      const given = (caller && typeof caller === 'object' ? caller : {}) as Record<string, unknown>;
      const chatId = typeof given.chatId === 'string' && callers.proves(given.token, `chat:${given.chatId}`) ? given.chatId : undefined;
      const ptyId = typeof given.ptyId === 'string' && callers.proves(given.token, `pty:${given.ptyId}`) ? given.ptyId : undefined;
      const worktreeId = typeof given.worktreeId === 'string' ? given.worktreeId : undefined;
      // Claimed, not proven: only ever used to leave more alone. VI: Tự khai, không chứng minh: chỉ dùng để chừa thêm ra.
      const cwd = typeof given.cwd === 'string' ? given.cwd : undefined;
      return { chatId, ptyId: chatId ? undefined : ptyId, worktreeId, cwd };
   };
   // What every terminal and chat gets so its agent can run `flowie`. VI: Mọi terminal và chat đều nhận để agent chạy được `flowie`.
   const flowieEnv = (extra: Record<string, string>) => ({
      FLOWIE_BIN: shims.bin,
      FLOWIE_CLI: shims.cli,
      FLOWIE_HOME: home,
      ...(orchestrationSettings().enabled ? { FLOWIE_ORCHESTRATION: '1' } : {}),
      ...extra,
   });

   const write = (client: Client, message: object) => {
      if (!client.socket.destroyed) client.socket.write(`${JSON.stringify(message)}\n`);
   };
   const watchers = () => [...clients].filter(({ ok, role }) => ok && role === 'app');
   const everyone = (message: { type: string; channel?: string; [key: string]: unknown }) => {
      for (const client of watchers()) {
         if (message.type === 'state' || REREAD.has(message.channel ?? '')) {
            client.behind ||= client.socket.writableLength > MOST_UNREAD;
            if (client.behind) continue;
         }
         write(client, message);
      }
   };
   let mobile: MobileServer | undefined;
   // Events are numbered in the order they are made, and a chat's snapshot carries the number of the last one
   // made before it (chat.open), so the pane lays over a snapshot only what came after it. Numbering on arrival in
   // the app would not do: a snapshot's answer is written after an await, so an event from the next call in the
   // same read reaches the socket first. The numbers start again with each daemon, so they come with this
   // daemon's own id (`epoch`) and are compared only within one daemon. A daemon from before this sends neither,
   // and the pane then takes its events as they come, as it always did; PROTOCOL stays, so an update keeps a busy
   // daemon and its sessions.
   // VI: Sự kiện được đánh số theo thứ tự tạo ra, và snapshot của chat mang số của sự kiện cuối cùng tạo ra trước nó
   // VI: (chat.open), để pane chỉ đặt lên snapshot những gì tới sau nó. Đánh số lúc tới app thì không được: câu trả
   // VI: lời chứa snapshot được ghi sau một await, nên sự kiện của lời gọi kế tiếp trong cùng lần đọc tới socket trước.
   // VI: Số bắt đầu lại với mỗi daemon, nên đi kèm id riêng của daemon này (`epoch`) và chỉ được so trong cùng một
   // VI: daemon. Daemon từ trước thay đổi này không gửi cả hai, khi đó pane nhận sự kiện theo thứ tự tới như trước nay;
   // VI: PROTOCOL giữ nguyên, nên bản cập nhật vẫn giữ daemon đang bận cùng các phiên của nó.
   const epoch = randomBytes(8).toString('hex');
   let made = 0;
   const event = (channel: string, ...values: unknown[]) => {
      everyone({ type: 'event', channel, values, order: { epoch, seq: ++made } });
      mobile?.event(channel, values.map((value) => withoutPaths(value)));
      if (channel === 'ai:bots:changed') checkNeeds();
   };

   const moodOf = (chatId: string) => chatMood(chats.recordsOf(chatId), chats.stateOf(chatId));
   // A bot goes from thinking to working inside one turn, which no other event tells a phone's bot list.
   // VI: Bot chuyển từ suy nghĩ sang làm việc ngay trong một lượt, mà không sự kiện nào khác báo cho danh sách bot trên
   // VI: điện thoại.
   const moods = new Map<string, BotMood>();
   const tellMood = (chatId: string) => {
      if (!mobile || !chats.stateOf(chatId)?.worktreeId.startsWith('bot::')) return;
      const mood = moodOf(chatId);
      if (moods.get(chatId) === mood) return;
      moods.set(chatId, mood);
      mobile.event('ai:bots:changed', []);
   };

   // Chats in a turn, or whose background work still runs. A worker's background work is left to `pending`, which stops
   // counting it once it hangs. VI: Chat đang trong lượt, hoặc còn việc nền đang chạy. Việc nền của worker để `pending` lo,
   // VI: nơi thôi tính nó khi nó bị treo.
   const working = () => {
      const workers = new Set(orchestration.workers().map(({ chatId }) => chatId));
      return chats.working() + chats.openIds().filter((chatId) => !workers.has(chatId) && runsBehind(chats.stateOf(chatId))).length;
   };
   let inTerminals = 0;
   let askingInTerminals = 0;
   const state = (): DaemonState => ({ ptys: ptys.list(), working: working(), inTerminals, askingInTerminals });
   const changed = () => {
      everyone({ type: 'state', state: state() });
      stayOrLeave();
   };

   // Each terminal's agent, from its hooks and its screen (terminal-agents.ts). VI: Agent của từng terminal, từ hook và màn hình (terminal-agents.ts).
   const agents = new TerminalAgents(
      (status) => {
         event('ai:agent:status', status);
         checkNeeds();
         const count = (...wanted: string[]) => agents.list().filter(({ state }) => wanted.includes(state)).length;
         const [now, asking] = [count('working'), count('blocked', 'waiting')];
         if (now !== inTerminals || asking !== askingInTerminals) {
            [inTerminals, askingInTerminals] = [now, asking];
            changed();
         }
      },
      (ptyId, text) => ptys.write(ptyId, text)
   );
   const ptys = new Ptys(
      event,
      changed,
      () => watchers().length > 0,
      (ptyId, worktreeId) =>
         flowieEnv({ FLOWIE_PTY_ID: ptyId, FLOWIE_WORKTREE_ID: worktreeId, FLOWIE_CALLER_TOKEN: callers.of(`pty:${ptyId}`) }),
      {
         started: ({ id, worktreeId, paneKey, agent }) => agents.track(id, worktreeId, paneKey, agent),
         output: (id, text) => agents.output(id, text),
         typed: (id, text) => agents.typed(id, text),
         ended: (id) => callers.revoke(`pty:${id}`),
         sessionOf: (id) => agents.sessionOf(id),
         prepare: (command) => (agentsSettings().hooks ? withHooks(command, hookFiles) : command),
         resume: resumeCommand,
      },
      join(home, 'terminal-history')
   );
   const chats = new Chats(
      join(home, 'ai-chats'),
      (channel, ...values) => {
         // Only orchestration's stall clock needs to hear an agent is alive; the screens do not.
         // VI: Chỉ đồng hồ báo kẹt của điều phối cần biết agent còn sống; các màn hình thì không.
         if (channel === 'ai:chat:alive') return orchestration.chatActive(String(values[0]));
         if (channel === 'ai:chat:closed') {
            browser.closed(String(values[0]));
            return callers.revoke(`chat:${values[0]}`);
         }
         event(channel, ...values);
         // A chat that starts or ends a turn changes what is running. VI: Chat bắt đầu hay xong lượt làm đổi việc đang chạy.
         const record = channel === 'ai:chat:record' ? (values[1] as ChatRecord) : undefined;
         if (record?.kind === 'approval') {
            checkNeeds();
            orchestration.approvalChanged(String(values[0]), record);
         }
         if (channel === 'ai:chat:record') {
            tellMood(String(values[0]));
            orchestration.recordAdded(String(values[0]), values[1] as ChatRecord);
            rooms.recordAdded(String(values[0]), values[1] as ChatRecord);
            orchestration.chatActive(String(values[0]));
         }
         if (channel === 'ai:chat:state') {
            changed();
            rooms.chatChanged(String(values[0]), values[1] as ChatState);
            automations.chatChanged(String(values[0]));
            turnWatch(String(values[0]), (values[1] as { status?: string })?.status);
            orchestration.chatChanged(String(values[0]), values[1] as ChatState);
         }
      },
      async (worktreeId) => {
         // A bot's chats run in its home folder. VI: Chat của bot chạy trong thư mục nhà của nó.
         const folder = folders.get(worktreeId) ?? bots?.folderOf(worktreeId);
         if (!folder) throw new Problem('Worktree này đã mất.', 'This worktree is gone.');
         return folder;
      },
      ({ chatId, worktreeId }) =>
         flowieEnv({ FLOWIE_CHAT_ID: chatId, FLOWIE_WORKTREE_ID: worktreeId, FLOWIE_CALLER_TOKEN: callers.of(`chat:${chatId}`) }),
      (state): ChatRules => {
         const worker = orchestration.workers().find(({ chatId }) => chatId === state.chatId);
         // Its steps in the browser tab, and the screenshots they made. VI: Các bước của nó trong tab trình duyệt, và ảnh chụp từ các bước đó.
         const allow = (toolName: string, input: Record<string, unknown>) =>
            readsGuide(toolName, input) ||
            !!browserStep(toolName, unwrapped(String(input.command ?? '').trim())) ||
            (toolName === 'Read' && shots.has(`${state.chatId} ${input.file_path}`));
         return { allow, noMcp: worker?.noMcp === true, worker: !!worker, ...bots?.rulesOf(state) };
      },
      // The task a new chat's first message names, or else its worktree's branch; the app answers what it can
      // read of it, nothing while it has no connection to Flowie, and a bot's chats or the shared desk's get none (DTD-1823).
      // VI: Task mà tin đầu của chat mới nhắc tới, nếu không thì theo nhánh của worktree; app trả lời phần nó
      // VI: đọc được, không có gì khi chưa kết nối Flowie, và chat của bot hay ở Bàn chung không có (DTD-1823).
      async ({ worktreeId }, text) => {
         const cwd = folders.get(worktreeId);
         if (!cwd || !inWorktree(worktreeId)) return undefined;
         const id = taskIdIn(text) ?? taskIdOfBranch((await git(cwd, 'rev-parse', '--abbrev-ref', 'HEAD').catch(() => '')).trim());
         if (!id) return undefined;
         const facts = (await ask('task.read', [id]).catch(() => undefined)) as TaskFacts | undefined;
         if (!facts?.identifier) return undefined;
         const files = await filesFor(cwd, facts);
         const note = `Flowie added the brief of ${facts.identifier}${files.length ? ` with ${files.length} likely files` : ''}.`;
         return { text: briefText(facts, files), note };
      },
      ({ worktreeId }) => worktreeId.startsWith('bot::') && !botsSettings().queue,
      // A bot has its own model and permissions. VI: Bot có model và quyền riêng.
      (agent, worktreeId) => (worktreeId.startsWith('bot::') ? {} : chatStart(agentsSettings(), agent)),
      () => agentsSettings().custom
   );
   // Agents a crashed or killed daemon left running are reported in this daemon's log, and this daemon's agents are
   // written down for the next one (process-tree.ts). Ending any other way than leave() still stops the agents this
   // daemon holds, as far as an exit lets.
   // VI: Agent mà daemon bị sập hay bị kill để lại được báo trong log của daemon này, và agent của daemon này được ghi
   // VI: lại cho daemon kế tiếp (process-tree.ts). Kết thúc theo cách khác leave() vẫn dừng các agent daemon này đang
   // VI: giữ, trong chừng mực việc thoát cho phép.
   journalChildren(home);
   process.on('exit', () => chats.closeAll());

   // Asks the app, which owns the worktrees. VI: Hỏi app, nơi quản lý worktree.
   const ask = (method: string, args: unknown[]) => {
      const app = watchers()[0];
      if (!app) {
         return Promise.reject(
            new Problem(
               'Hãy mở Flowie để tạo hoặc xem worktree.',
               'Open Flowie to create or look at worktrees.'
            )
         );
      }
      const id = nextAsk++;
      return new Promise<unknown>((resolve, reject) => {
         const timer = setTimeout(() => {
            asks.delete(id);
            reject(new Problem('App Flowie không trả lời kịp.', 'The Flowie app did not answer in time.'));
         }, /^worktree\.(create|remove)$/.test(method) ? SLOW_ASK_MS : ASK_MS);
         asks.set(id, { app, timer, resolve, reject });
         write(app, { type: 'ask', id, method, args });
      });
   };
   // Worktrees a removal has reserved (`worktree.reserve`): from the check until the folder is gone, nothing
   // may start in them, so no new chat or terminal appears between the last check and the deletion.
   // VI: Các worktree mà một lần xoá đã giữ chỗ (`worktree.reserve`): từ lúc kiểm tra tới khi thư mục mất, không gì được
   // VI: bắt đầu trong đó, để không chat hay terminal mới nào xuất hiện giữa lần kiểm tra cuối và lúc xoá.
   const removing = new Set<string>();
   // Terminals still starting, by worktree: a worktree with one counts as busy, as it is about to have a terminal.
   // VI: Terminal còn đang mở, theo worktree: worktree có terminal như vậy tính là đang bận, vì sắp có terminal.
   const starting = new Map<string, number>();
   const notRemoving = (worktreeId: unknown) => {
      if (typeof worktreeId === 'string' && removing.has(worktreeId)) {
         throw new Problem('Worktree này đang được xoá.', 'This worktree is being deleted.');
      }
   };
   const openChat = (chatId: string, worktreeId: string, agent: AgentId, folder: string, change?: ChatChange) => {
      notRemoving(worktreeId);
      folders.set(worktreeId, folder);
      chats.open(chatId, worktreeId, agent);
      if (change) void chats.configure(chatId, change);
   };
   // Who waits for a chat's turn to end, and whether the chat was busy since. VI: Ai chờ lượt của chat kết thúc, và chat đã bận chưa.
   const busySince = new Set<string>();
   const turnWaiters = new Map<string, (() => void)[]>();
   function turnWatch(chatId: string, status?: string) {
      if (status && status !== 'idle' && status !== 'failed') {
         busySince.add(chatId);
         return;
      }
      if (!busySince.delete(chatId)) return;
      bots?.turnEnded(chatId);
      noteResult(chatId);
      automations.chatChanged(chatId, true);
      for (const done of turnWaiters.get(chatId) ?? []) done();
      turnWaiters.delete(chatId);
   }
   const lastReply = (records: ChatRecord[]) => {
      let start = records.length;
      // What the bot asked another in the middle of a turn opens none. VI: Việc bot nhờ bot khác ở giữa lượt không mở lượt nào.
      const opens = (record: ChatRecord) => ['user', 'bot', 'orchestration'].includes(record.kind) && !(record.kind === 'bot' && record.event === 'asked');
      while (start > 0 && !opens(records[start - 1])) start -= 1;
      const after = records.slice(start);
      const turn = after.filter((record) => record.kind === 'turn').at(-1);
      const said = after.flatMap((record) => (record.kind === 'text' && !record.parent ? [record.text] : []));
      return {
         // A final message of only [quiet] is silence, not a reply: no text, and `quiet` tells callers to
         // raise no notice. VI: Tin cuối chỉ có [quiet] là im lặng, không phải câu trả lời: không có chữ, và `quiet`
         // VI: báo người gọi đừng tạo thông báo.
         reply: said.filter((text) => !isQuiet(text)).join('\n'),
         quiet: isQuiet(said.at(-1) ?? ''),
         failed: turn?.kind === 'turn' ? turn.isError : false,
         error: turn?.kind === 'turn' ? turn.error : undefined,
      };
   };
   // What was said in a chat after a time, as plain lines. VI: Những gì đã nói trong chat sau một thời điểm, thành dòng chữ.
   const transcript = (chatId: string, since: number) => {
      let at = 0;
      let last = 0;
      const lines: string[] = [];
      for (const record of chats.recordsOf(chatId)) {
         if ('at' in record && typeof record.at === 'number') at = record.at;
         if (at <= since) continue;
         if (record.kind === 'user') lines.push(`You: ${record.text}`);
         else if (record.kind === 'text' && !record.parent && !isQuiet(record.text)) {
            lines.push(`Bot: ${record.text}`);
         } else continue;
         last = Math.max(last, at);
      }
      return { text: lines.join('\n'), last };
   };
   const bots: Bots = new Bots(join(home, 'bots.json'), {
      openChat: (chatId, worktreeId, agent) => void chats.open(chatId, worktreeId, agent),
      message: (chatId, text) => chats.message(chatId, text),
      notify: (chatId, card, text) => chats.notify(chatId, card, text),
      waitTurn: (chatId, ms) =>
         new Promise((resolve) => {
            const finish = () => {
               clearTimeout(timer);
               resolve(lastReply(chats.recordsOf(chatId)));
            };
            const timer = setTimeout(() => {
               void chats.stop(chatId).catch(() => {});
               resolve({ reply: '', failed: true, error: 'The run took too long.' });
            }, ms);
            turnWaiters.set(chatId, [...(turnWaiters.get(chatId) ?? []), finish]);
         }),
      stateOf: (chatId) => chats.stateOf(chatId),
      transcript,
      closeChat: (chatId) => {
         chats.close(chatId);
         orchestration.chatClosed(chatId);
      },
      configure: (chatId, change) => chats.configure(chatId, change),
      emit: event,
      orchestration: () => orchestrationSettings().enabled,
      enabled: () => botsSettings().enabled,
      picture: (bytes) => {
         const image = nativeImage.createFromBuffer(bytes);
         return image.isEmpty() ? undefined : (image.getSize().width > 256 ? image.resize({ width: 256 }) : image).toPNG();
      },
      botGone: (botId, why) => orchestration.botGone(botId, why),
      note: (chatId, card) => chats.note(chatId, card),
      repos: () => savedWorkspace().repos ?? [],
      automationsOf: (botId) => automations.list().filter((one) => one.botId === botId),
      automate: (bot, options) => automations.create(options, startOfBot(bot)),
      pickedModel: (options, agent) => orchestration.pickedModel(options, agent),
      roomWords: (chatId) => rooms.preamble(chatId, orchestrationSettings().enabled),
   });
   const automations: Automations = new Automations(
      join(home, 'automations.json'),
      {
         openChat: (chatId, place, agent, folder, change, own) => {
            notRemoving(place);
            folders.set(place, folder);
            chats.open(chatId, place, agent, own);
            void chats.configure(chatId, change);
         },
         notify: (chatId, card, text) => chats.notify(chatId, card, text),
         emit: event,
         repos: () => savedWorkspace().repos ?? [],
         chatOf: (chatId) => {
            const state = chats.stateOf(chatId);
            return state && { state, records: chats.recordsOf(chatId) };
         },
         events: pullEvents,
         chainOf: (chatId) => orchestration.chainOf(chatId),
         runsWith: (options, agent, session) => orchestration.runsWith(options, agent, session),
      },
      { file: join(home, 'bots.json'), off: !botsSettings().enabled }
   );
   // What an automation made by a chat takes from it; a terminal gives only its project (automations.ts). None for a caller
   // nobody can tell apart, which may be a chat with less access than it says.
   // VI: Những gì automation do một chat tạo lấy từ chat đó; terminal chỉ cho biết dự án của nó (automations.ts). Không có gì
   // VI: cho người gọi không xác định được, vì đó có thể là một chat có quyền thấp hơn điều nó khai.
   const startOfCaller = ({ chatId, ptyId, worktreeId }: Caller): AutomationStart | undefined => {
      const state = chatId ? chats.stateOf(chatId) : undefined;
      const place = state?.worktreeId ?? worktreeId ?? '';
      const project = savedWorkspace().repos?.find(({ id }) => id === place.split('::')[0])?.path;
      const bot = bots.kept().find(({ folder }) => place === `bot::${folder}`);
      if (!state) return ptyId ? { agent: 'claude', permissionMode: 'default', project } : undefined;
      const { switchTo, agent, model, effort, permissionMode, folder } = state;
      return { ...(bot ? startOfBot(bot) : { project, folder }), agent: switchTo ?? agent, model, effort, permissionMode };
   };
   // Bots switched off in Settings are paused, whatever each one says. VI: Bot bị tắt trong Settings đều là đang tạm dừng, dù từng bot ghi gì.
   const botsNow = () => (botsSettings().enabled ? bots.kept() : bots.kept().map((bot) => ({ ...bot, active: false })));
   // Group chats (rooms.ts). VI: Các group chat (rooms.ts).
   const rooms: Rooms = new Rooms(join(home, 'rooms.json'), {
      bots: botsNow,
      newChat: (botId, title) => bots.newChat(botId, 'room', title).chatId,
      closeChat: (botId, chatId) => {
         const bot = bots.kept().find(({ id }) => id === botId);
         if (!bot) return;
         orchestration.moveHome(chatId, bot.homeChatId);
         bots.closeChat(botId, chatId);
      },
      reopenChat: (botId, chatId, used) => (!used || chats.kept(chatId)) && bots.reopenChat(botId, chatId),
      open: (chatId) => bots.openFor(chatId),
      notify: (chatId, card, text, attachments) => chats.notify(chatId, card, text, undefined, [], attachments),
      stop: (chatId) => chats.stop(chatId),
      stateOf: (chatId) => chats.stateOf(chatId),
      recordsOf: (chatId) => chats.recordsOf(chatId),
      rootOf: (chatId) => orchestration.chainOf(chatId)?.root,
      stopChain: (root) => orchestration.stopChain(root),
      changed: () => event('ai:bots:changed'),
   });
   // The clock of bots and automations. VI: Đồng hồ của bot và automation.
   setInterval(() => {
      void bots.tick();
      automations.tick().catch((cause: unknown) => console.error('[daemon] automations:', cause));
   }, Number(process.env.FLOWIE_BOT_TICK_MS) || 30_000).unref();

   // Deletes finished bot workspaces when Settings says so; the app owns worktrees, so nothing happens while it is closed.
   // VI: Xóa workspace bot đã xong khi Settings bật; app giữ worktree nên app đóng thì không làm gì.
   setInterval(() => {
      if (botsSettings().cleanup) void orchestration.cleanUpBots().catch(() => {});
   }, Number(process.env.FLOWIE_BOT_CLEANUP_MS) || 30 * 60_000).unref();

   // AI Workspace's theme (DTD-1783): changed by `flowie theme …`, Settings or a hand edit; the pane reads the
   // theme in use again on each event, so a wallpaper is never sent to phones with it.
   // VI: Theme của AI Workspace (DTD-1783): đổi bằng `flowie theme …`, Settings hay sửa tay; pane đọc lại theme đang dùng
   // VI: mỗi lần có sự kiện, nên hình nền không bao giờ bị gửi kèm tới điện thoại.
   const themes = new ThemeStore(themesRoot(), () => event('ai:theme:changed'));
   themes.watch();

   // A worker actually runs in a worktree while a chat there is in a turn or a terminal there is alive; an
   // idle chat, or a worker still marked running whose chat has gone, does not count. Such a worktree is not
   // offered or pruned as merged.
   // VI: Worker thật sự chạy trong worktree khi có chat ở đó đang trong lượt hoặc terminal ở đó còn sống; chat đang
   // VI: rảnh, hay worker vẫn ghi là running mà chat đã mất, thì không tính. Worktree như vậy không được đề xuất hay
   // VI: dọn như đã merge.
   const busyIn = (worktreeId: string) =>
      (starting.get(worktreeId) ?? 0) > 0 ||
      ptys.running(worktreeId).length > 0 ||
      chats.openIds().some((chatId) => {
         const chat = chats.stateOf(chatId);
         return chat?.worktreeId === worktreeId && ((chat.status !== 'idle' && chat.status !== 'failed') || runsBehind(chat));
      });
   const tiers = () => readTiers(join(dirname(themesRoot()), 'model-tiers.json'));
   const orchestration = new Orchestration(join(home, 'orchestration.json'), {
      openChat,
      models: async (agent) => (await chats.models(agent))[0]?.models ?? [],
      message: (chatId, text) => chats.message(chatId, text),
      notify: (chatId, card, text, done, mails) => chats.notify(chatId, card, text, done, mails),
      fate: (chatId, mailId) => chats.fate(chatId, mailId),
      approval: (chatId, id) => {
         const record = chats.stateOf(chatId) && chats.recordsOf(chatId).findLast((one) => one.kind === 'approval' && one.id === id);
         return record?.kind === 'approval' && record.state === 'pending' ? record : undefined;
      },
      answer: (chatId, id, answer) => chats.answer(chatId, id, answer),
      note: (chatId, card) => chats.note(chatId, card),
      closeChat: (chatId) => chats.close(chatId),
      chatAgent: (chatId) => chats.agentOf(chatId),
      // An agent switched to but not started yet already owns the chat's model. VI: Agent vừa chuyển sang mà chưa chạy đã là chủ của model trong chat.
      chatRuns: (chatId) => {
         const state = chats.stateOf(chatId);
         return state && { agent: state.switchTo ?? state.agent, model: state.model, effort: state.effort, runs: state.switchTo ? undefined : state.runs };
      },
      tiers,
      chatPermission: (chatId) => chats.stateOf(chatId)?.permissionMode,
      // A chat that failed outside a turn (its agent's process died) has its error in the last error notice.
      // VI: Chat thất bại ngoài lượt (tiến trình agent chết) có lỗi nằm ở thông báo lỗi cuối cùng.
      turnOf: (chatId) => {
         const records = chats.recordsOf(chatId);
         if (chats.stateOf(chatId)?.status === 'failed') {
            const notice = records.findLast((record) => record.kind === 'notice' && record.tone === 'error');
            return { reply: '', failed: true, error: notice?.kind === 'notice' ? notice.text : undefined };
         }
         // An agent can open its own turn with no new user message. The previous turn's result still marks a boundary.
         // VI: Agent có thể tự mở lượt mà không có tin nhắn mới từ người dùng. Kết quả lượt trước vẫn đánh dấu ranh giới.
         const latest = records.findLastIndex((record) => record.kind === 'turn');
         const previous = records.findLastIndex((record, index) => index < latest && record.kind === 'turn');
         return lastReply(records.slice(previous + 1));
      },
      hears: (ptyId) => agents.hears(ptyId),
      // For the window only: a phone has no Workers tile. VI: Chỉ dành cho cửa sổ: điện thoại không có ô Workers.
      saved: () => everyone({ type: 'event', channel: 'ai:workers:changed', values: [], order: { epoch, seq: ++made } }),
      typeInto: (ptyId, text) => ptys.write(ptyId, text),
      changed: () => stayOrLeave(),
      ask,
      emit: event,
      settings: orchestrationSettings,
      usedAt: (worktreeId) => savedWorkspace().worktreeMeta?.[worktreeId]?.lastActivityAt,
      projectOf: (worktreeId) => bots.projectOf(worktreeId),
      hasItem: (chatId, worktreeId, number) => bots.hasItem(chatId, worktreeId, number),
      bots: botsNow,
      roomOf: (chatId) => rooms.mailOf(chatId),
      stopped: (root) => rooms.stopped(root),
      reached: (chatId, botId, passed, byWorker) => rooms.reached(chatId, botId, passed, byWorker),
      openBot: (chatId) => bots.openFor(chatId),
      tellOwner: (chatId, bot, said) => {
         notices.stopped(bot, said.vi);
         if (chats.stateOf(chatId)) chats.note(chatId, { kind: 'notice', id: randomUUID(), text: said.en, tone: 'info' });
      },
      liveIn: (worktreeId) => ({
         chats: chats.openIds().filter((chatId) => chats.stateOf(chatId)?.worktreeId === worktreeId),
         ptys: ptys.running(worktreeId).map(({ id }) => id),
      }),
      busyIn,
      // The worktree a verified chat or terminal works in. VI: Worktree mà chat hay terminal đã xác thực đang làm trong đó.
      placeOf: ({ chatId, ptyId }) =>
         (chatId && chats.stateOf(chatId)?.worktreeId) ||
         (ptyId && ptys.list().find(({ id }) => id === ptyId)?.worktreeId) ||
         undefined,
   });

   // The browser tab, for agents (DTD-2016). VI: Tab trình duyệt, cho agent (DTD-2016).
   const attached = new Attachments(join(home, 'ai-attachments'));
   const shots = new Set<string>();
   const browser = new BrowserGate({
      placeOf: (chatId) => {
         const state = chats.stateOf(chatId);
         return state && { worktreeId: state.worktreeId, agent: state.agent };
      },
      ask: (chatId, origin) => chats.askPerson(chatId, { toolName: BROWSER_TOOL, input: { origin }, title: `Use the page ${hostOf(origin)}?` }),
      app: ask,
      keep: (chatId, base64) => {
         const { path } = attached.save(chatId, 'page.png', 'image/png', base64);
         shots.add(`${chatId} ${path}`);
         return path;
      },
      changed: (all) => event('ai:browser:access', all),
   });

   // Opens a chat a screen shows; one that was not open yet then gets the mail waiting for it.
   // VI: Mở chat mà một màn hình đang hiện; chat trước đó chưa mở thì sau đó nhận các thư đang chờ nó.
   const openTab = (chatId: string, worktreeId: string, agent: AgentId) => {
      const fresh = !chats.stateOf(chatId);
      const snapshot = chats.open(chatId, worktreeId, agent);
      if (fresh) setImmediate(() => orchestration.chatOpened(chatId));
      return snapshot;
   };

   // The methods a client may call, and nothing else. VI: Các method client được gọi, ngoài ra không gì khác.
   const methods: Record<string, (...args: any[]) => unknown> = {
      // A bot's terminal opens in the bot's home, whatever folder the caller names.
      // VI: Terminal của bot mở trong thư mục nhà của bot, bất kể bên gọi nêu thư mục nào.
      // A terminal that was still starting when its worktree got reserved is stopped again at once.
      // VI: Terminal còn đang mở khi worktree của nó bị giữ chỗ thì bị dừng lại ngay.
      'pty.spawn': async (options) => {
         notRemoving(options?.worktreeId);
         const botHome = String(options?.worktreeId).startsWith('bot::') ? bots.folderOf(options.worktreeId) : undefined;
         if (String(options?.worktreeId).startsWith('bot::') && !botHome) {
            throw new Problem('Bot này không còn nữa.', 'This bot is gone.');
         }
         const place = String(options?.worktreeId);
         starting.set(place, (starting.get(place) ?? 0) + 1);
         const opened = await ptys
            .spawn(botHome ? { ...options, cwd: botHome } : options)
            .finally(() => (starting.get(place) === 1 ? starting.delete(place) : starting.set(place, starting.get(place)! - 1)));
         if (removing.has(place)) {
            await ptys.kill(opened.id);
            notRemoving(options?.worktreeId);
         }
         return opened;
      },
      'pty.write': (id, data) => ptys.write(id, data),
      'pty.resize': (id, cols, rows) => ptys.resize(id, cols, rows),
      'pty.read': (id, count) => ptys.read(id, count),
      'pty.kill': (id) => {
         agents.forget(String(id));
         return ptys.kill(id);
      },
      // A terminal that goes on in another worktree, so removing the one it left does not end it. A bot's stays its own.
      // VI: Terminal chạy tiếp ở worktree khác, để việc xoá worktree cũ không dừng nó. Terminal của bot thì ở lại với bot.
      'pty.move': (ptyId, worktreeId) => {
         const from = ptys.list().find(({ id }) => id === ptyId)?.worktreeId;
         notRemoving(from);
         notRemoving(worktreeId);
         if (!from || [from, String(worktreeId)].some((id) => id.startsWith('bot::')) || !ptys.move(String(ptyId), String(worktreeId))) {
            throw new Problem('Terminal này không chuyển đi được vì nó đã dừng.', 'This terminal cannot move because it has ended.');
         }
         agents.move(String(ptyId), String(worktreeId));
      },
      // Every terminal agent's state, for a window that opens. VI: Trạng thái mọi agent terminal, cho cửa sổ vừa mở.
      'pty.agents': () => agents.list(),
      // Which process belongs to which terminal or chat (processes.ts). VI: Tiến trình nào thuộc terminal hay chat nào (processes.ts).
      'sessions.processes': (): Sessions => ({ daemon: process.pid, roots: [...ptys.roots(), ...chats.roots()] }),
      // "Continue in chat": the terminal's agent stops and a native chat resumes its session.
      // VI: "Continue in chat": agent trong terminal dừng và một chat native resume phiên của nó.
      'pty.adopt': async (ptyId, chatId) => {
         const about = agents.sessionOf(String(ptyId));
         const pty = ptys.list().find(({ id }) => id === ptyId);
         if (!pty || !about?.sessionId || (about.agent !== 'claude' && about.agent !== 'codex')) {
            throw new Problem(
               'Terminal này chưa có phiên Claude Code hay Codex để chuyển sang chat.',
               'This terminal has no Claude Code or Codex session to continue in chat.'
            );
         }
         notRemoving(pty.worktreeId);
         // Its session is kept until it has ended: one that is slow to end can be asked again. VI: Phiên được giữ tới khi terminal đã dừng: terminal dừng chậm thì bấm lại được.
         await ptys.kill(pty.id);
         agents.forget(pty.id);
         notRemoving(pty.worktreeId);
         const records = about.agent === 'claude' && about.transcript ? claudeTranscript(about.transcript) : [];
         chats.adopt(String(chatId), pty.worktreeId, about.agent, about.sessionId, records);
         return { agent: about.agent, worktreeId: pty.worktreeId };
      },
      // A session from the history becomes a chat: resumed, or handed to another agent without its session.
      // VI: Một phiên trong lịch sử thành chat: được resume, hoặc trao cho agent khác không kèm phiên.
      'chat.adopt': (chatId, worktreeId, agent, sessionId, records, note) =>
         notRemoving(worktreeId) ??
         chats.adopt(
            String(chatId),
            String(worktreeId),
            isChatAgent(agent) ? agent : 'claude',
            typeof sessionId === 'string' && /^[\w-]{6,128}$/.test(sessionId) ? sessionId : undefined,
            Array.isArray(records) ? records.slice(-200) : [],
            typeof note === 'string' ? note.slice(0, 200) : undefined
         ),
      // Reserves a worktree while git removes it, in one step with no wait: refused when another removal holds
      // it, when orchestration's check for the `flowie worktree rm|prune` ticket fails, or (`idleOnly`, the
      // merged cleanup) when a worker runs in it. Then its workers end, chats close and terminals stop, and no
      // new one starts until `worktree.release`.
      // VI: Giữ chỗ một worktree trong lúc git xoá nó, trong một bước không chờ: bị từ chối khi lần xoá khác đang giữ, khi
      // VI: kiểm tra của điều phối cho vé `flowie worktree rm|prune` thất bại, hoặc (`idleOnly`, dọn worktree đã merge) khi có
      // VI: worker chạy trong đó. Sau đó worker kết thúc, chat đóng và terminal dừng, và không cái mới nào bắt đầu tới khi
      // VI: `worktree.release`.
      'worktree.reserve': async (worktreeId, ticket, idleOnly) => {
         // A missing or empty id is refused before anything is reserved or stopped.
         // VI: Id thiếu hoặc rỗng bị từ chối trước khi giữ chỗ hay dừng bất cứ gì.
         if (typeof worktreeId !== 'string' || !worktreeId) {
            throw new Problem('Không có worktree này.', 'There is no such worktree.');
         }
         const id = worktreeId;
         notRemoving(id);
         orchestration.beforeKill(id, typeof ticket === 'string' ? ticket : undefined);
         if (idleOnly === true && busyIn(id)) {
            throw new Problem('Worktree này vừa có worker chạy.', 'A worker runs in this worktree.');
         }
         removing.add(id);
         try {
            for (const { id: ptyId } of ptys.running(id)) agents.forget(ptyId);
            orchestration.endWorktree(id);
            chats.closeWorktree(id);
            await ptys.killWorktree(id);
            // Agents need a moment to let go of the folder. VI: Agent cần một chút để buông thư mục.
            await new Promise((resolve) => setTimeout(resolve, 500));
         } catch (error) {
            removing.delete(id);
            throw error;
         }
      },
      // After a worktree was removed, when Settings › Agents deletes its chats too. VI: Sau khi xóa worktree, khi Settings › Agent xóa cả chat của nó.
      'chat.forgetWorktree': (worktreeId) => {
         if (typeof worktreeId !== 'string' || !worktreeId || worktreeId.startsWith('bot::') || !agentsSettings().deleteChats) return;
         for (const chatId of chats.forgetWorktree(worktreeId)) rmSync(join(home, 'ai-attachments', chatId), { recursive: true, force: true });
      },
      'worktree.release': (worktreeId) => void removing.delete(String(worktreeId)),
      'pty.killWorktree': async (worktreeId, ticket) => {
         if (typeof worktreeId !== 'string' || !worktreeId) {
            throw new Problem('Không có worktree này.', 'There is no such worktree.');
         }
         for (const { id } of ptys.running(worktreeId)) agents.forget(id);
         orchestration.beforeKill(String(worktreeId), typeof ticket === 'string' ? ticket : undefined);
         orchestration.endWorktree(String(worktreeId));
         chats.closeWorktree(worktreeId);
         await ptys.killWorktree(worktreeId);
         // Agents need a moment to let go of the folder. VI: Agent cần một chút để buông thư mục.
         await new Promise((resolve) => setTimeout(resolve, 500));
      },
      'chat.open': (chatId, worktreeId, agent, folder) => {
         notRemoving(worktreeId);
         if (typeof worktreeId === 'string' && typeof folder === 'string') {
            folders.set(worktreeId, folder);
         }
         // Copied now, as it is at this number, not as it is when the answer is written.
         // VI: Chép ngay lúc này, đúng như tại số này, không phải như lúc câu trả lời được ghi.
         return { ...structuredClone(openTab(chatId, worktreeId, agent)), order: { epoch, seq: made } };
      },
      'chat.message': (chatId, text, attachments, mentions) => {
         browser.messaged(String(chatId));
         notRemoving(chats.stateOf(String(chatId))?.worktreeId);
         return chats.message(chatId, text, Array.isArray(attachments) ? attachments : [], bots.mentioned(String(chatId), mentions));
      },
      'chat.unqueue': (chatId, id, sendNow) => chats.unqueue(chatId, id, sendNow),
      'chat.answer': (chatId, approvalId, answer) => chats.answer(chatId, approvalId, answer),
      'chat.stop': (chatId) => chats.stop(chatId),
      'browser.access': () => browser.list(),
      'browser.stop': (chatId) => browser.stop(String(chatId)),
      'chat.configure': (chatId, change) => chats.configure(chatId, change),
      'chat.forkCommand': (chatId) => chats.forkCommand(chatId),
      'chat.spentIn': (chatId) => chats.spentIn(String(chatId)),
      // A worker's tab closed by hand ends the worker too, so mail opens it again instead of failing.
      // VI: Tab của worker bị đóng tay thì worker cũng kết thúc, để thư mở lại nó thay vì lỗi.
      'chat.close': (chatId) => {
         chats.close(chatId);
         orchestration.chatClosed(String(chatId));
      },
      'orch.run': (command, options, given) => {
         const caller = verified(given);
         // `flowie hook <agent>` from a terminal agent's hooks. VI: `flowie hook <agent>` từ hook của agent trong terminal.
         if (command === 'hook') {
            const heard = agents.hook(caller.ptyId, String(options?.agent ?? ''), (options?.payload ?? {}) as Record<string, unknown>);
            if (caller.ptyId) orchestration.tellTerminal(caller.ptyId);
            return heard;
         }
         if (/^automations\./.test(String(command))) return automations.command(String(command), options ?? {}, startOfCaller(caller), caller.chatId);
         // `flowie bot …` and `flowie notes …` belong to the bots. VI: `flowie bot …` và `flowie notes …` thuộc về bot.
         if (/^(bot|notes)\./.test(String(command))) {
            return bots.run(String(command), options ?? {}, caller.chatId);
         }
         if (/^theme\./.test(String(command))) return themes.run(String(command), options ?? {});
         if (/^browser\./.test(String(command))) return browser.run(String(command), options ?? {}, caller.chatId);
         // Reads this computer only, so any caller may ask. VI: Chỉ đọc máy này, nên ai gọi cũng được.
         if (command === 'account.list') return accounts();
         if (command === 'repo.list') return repos();
         // `flowie pair devices|revoke` manage the phones. VI: `flowie pair devices|revoke` quản lý điện thoại.
         if (command === 'pair.devices') return mobile!.status().devices;
         if (command === 'pair.revoke') return mobile!.revoke(String(options?.id ?? '')).devices;
         return orchestration.run(String(command), options ?? {}, caller);
      },
      // A Flowie window gained or lost focus. VI: Cửa sổ Flowie được hay mất focus.
      'app.focus': (on) => void (appFocused = on === true),
      // What a notification's click does, for the app and for tests. VI: Việc cú bấm thông báo làm, cho app và cho test.
      'notify.open': (place) => openPlace((place ?? {}) as Place),
      'bots.list': () => bots.list(),
      // The shared notes, for Settings › Bots. VI: Ghi chú chung, cho Settings › Bot.
      'notes.list': () => bots.shared.list(),
      'notes.read': (topic) => bots.shared.read(String(topic)),
      'notes.remove': (topic) => bots.shared.remove(String(topic)),
      'notes.ownerFile': () => bots.shared.ownerFile(),
      'bots.create': (options) => bots.create(options ?? {}),
      // What the New bot dialog offers. VI: Những gì hộp thoại New bot đưa ra.
      'bots.models': (agent) => chats.models(agent),
      'bots.templates': () => BOT_TEMPLATES,
      'bots.importable': () => bots.importable(),
      'bots.update': (botId, change) => {
         if (change?.name !== undefined) rooms.mayRename(botId, change.name);
         return bots.update(botId, change);
      },
      'bots.setPicture': (botId, picture) => bots.setPicture(botId, picture),
      'bots.readDoc': (botId, file) => bots.readDoc(botId, file),
      'bots.writeDoc': (botId, file, text, version) => bots.writeDoc(botId, file, text, version),
      'bots.remove': (botId) => {
         rooms.botRemoved(String(botId));
         bots.remove(String(botId));
      },
      'rooms.list': () => rooms.list(),
      'rooms.posts': (roomId, talkId) => rooms.posts(roomId, talkId),
      'rooms.steps': (roomId, talkId, postId) => rooms.steps(roomId, talkId, postId),
      'rooms.create': (options) => rooms.create(options),
      'rooms.update': (roomId, change) => rooms.update(roomId, change),
      'rooms.remove': (roomId) => rooms.remove(roomId),
      'rooms.newTalk': (roomId) => rooms.newTalk(roomId),
      'rooms.closeTalk': (roomId, talkId) => rooms.closeTalk(roomId, talkId),
      'rooms.reopenTalk': (roomId, talkId) => rooms.reopenTalk(roomId, talkId),
      'rooms.removeTalk': (roomId, talkId) => rooms.removeTalk(roomId, talkId),
      'rooms.post': (roomId, talkId, text, attachments) => rooms.post(roomId, talkId, text, Array.isArray(attachments) ? attachments : []),
      'rooms.stop': (roomId, talkId, root) => rooms.stop(roomId, talkId, root),
      'bots.newChat': (botId, title) => bots.newChat(String(botId), 'chat', String(title ?? 'Chat')),
      'bots.closeChat': (botId, chatId) => bots.closeChat(String(botId), String(chatId)),
      // Passed as sent: Bots checks every type and range itself, so nothing is coerced on the way (DTD-1793).
      // VI: Chuyển nguyên như đã gửi: Bots tự kiểm mọi kiểu và khoảng, nên không gì bị ép kiểu dọc đường (DTD-1793).
      'bots.answer': (botId, number, text, question, version) => bots.answer(botId, number, text, question, version),
      'bots.comment': (botId, number, text) => bots.comment(botId, number, text),
      'bots.answerQuestions': (botId, number, answers, version) => bots.answerQuestions(botId, number, answers, version),
      'bots.setItemStatus': (botId, number, status) => bots.setItemStatus(botId, number, status),
      'bots.giveItem': (botId, number, toBotId, note) => bots.giveItem(botId, number, toBotId, note),
      'bots.startSuggestion': (id) => bots.startSuggestion(String(id)),
      'bots.acceptOffer': (id, permissionMode) => bots.acceptOffer(id, permissionMode),
      'bots.dismissOffer': (id) => bots.dismissOffer(id),
      'bots.dismissSuggestion': (id) => bots.dismissSuggestion(String(id)),
      'bots.lookNow': (botId) => bots.lookNow(String(botId)),
      'bots.tidyNow': (botId) => bots.tidyNow(String(botId)),
      'bots.undoMemory': (botId, changeId) => bots.undoMemory(String(botId), String(changeId)),
      'automations.list': () => automations.list(),
      'automations.damaged': () => automations.damaged(),
      'automations.create': (options) => automations.create(options ?? {}),
      'automations.update': (id, change) => automations.update(String(id), change ?? {}),
      'automations.remove': (id) => automations.remove(String(id)),
      'automations.run': (id) => automations.run(String(id)),
      'themes.list': () => themes.list(),
      'themes.active': () => themes.active(),
      'themes.save': (id, value) => themes.save(String(id ?? ''), value),
      'themes.apply': (id) => themes.apply(String(id)),
      'themes.reset': () => themes.reset(),
      'themes.remove': (id) => themes.remove(String(id)),
      'mobile.status': () => mobile!.status(),
      'mobile.enable': (on) => mobile!.enable(on === true),
      'mobile.offer': (tailscale, lifetime) =>
         mobile!.offer(
            typeof tailscale === 'boolean' ? tailscale : undefined,
            Number.isFinite(lifetime) ? Number(lifetime) : undefined
         ),
      'mobile.revoke': (deviceId) => mobile!.revoke(String(deviceId)),
      // The person in the app acts for a chat or terminal: the same commands its agent would run with `flowie`, so the limits on
      // depth and access hold. Only the app can call this; an agent proves who it is (`verified`).
      // VI: Người dùng trong app làm thay một chat hay terminal: đúng các lệnh mà agent của nó chạy bằng `flowie`, nên giới hạn độ
      // VI: sâu và quyền vẫn giữ. Chỉ app gọi được; agent thì phải chứng minh mình là ai (`verified`).
      'orch.person': (command, options, coordinator) => {
         const [, kind, id] = /^(chat|pty):(.+)$/.exec(String(coordinator)) ?? [];
         const worktreeId = kind === 'chat' ? chats.stateOf(id!)?.worktreeId : ptys.list().find((one) => one.id === id)?.worktreeId;
         if (!kind || !['worker.start', 'worker.stop', 'worker.seen', 'send'].includes(String(command)) || (command === 'worker.start' && !worktreeId)) {
            throw new Problem('Chat hay terminal này không còn mở.', 'That chat or terminal is no longer open.');
         }
         return orchestration.run(String(command), options ?? {}, { [kind === 'chat' ? 'chatId' : 'ptyId']: id, worktreeId });
      },
      'orch.workers': () => orchestration.shown(),
      'orch.requests': () => orchestration.requests(),
      'orch.forgetWorktree': (worktreeId) => orchestration.forgetWorktree(worktreeId),
      'worktree.busy': (ids) => (Array.isArray(ids) ? ids.filter((id) => typeof id === 'string' && busyIn(id)) : []),
      state,
      'quit': () => void quit(),
   };

   // What a phone sees first: each worktree with open tabs, its chats and terminals and their state,
   // read from what the app saved, so it works while the app is closed.
   // VI: Điều điện thoại thấy đầu tiên: mỗi worktree có tab đang mở, các chat và terminal cùng trạng thái, đọc
   // VI: từ những gì app đã lưu, nên vẫn chạy khi app đóng.
   type Saved = {
      repos?: { id: string; displayName: string; path: string; kind?: string; worktreeBaseRef?: string }[];
      session?: Partial<WorkspaceSession>;
      worktreeMeta?: Record<string, { lastActivityAt?: number }>;
      settings?: { usage?: Partial<Record<string, boolean>> };
   };
   const savedWorkspace = (): Saved => {
      try {
         return JSON.parse(readFileSync(join(home, 'ai-workspace.json'), 'utf8')) as Saved;
      } catch {
         return {};
      }
   };
   const worktreePath = (worktreeId: string) => {
      const repoId = worktreeId.split('::')[0];
      const known = (savedWorkspace().repos ?? []).some(({ id }) => id === repoId);
      if (!known || !worktreeId.includes('::')) {
         throw new Problem('Không có worktree này.', 'There is no such worktree.');
      }
      return worktreeId.slice(repoId.length + 2);
   };
   // Tabs a phone closed, left out until the window has saved its session without them. VI: Tab điện thoại đã đóng, được
   // VI: bỏ ra cho tới khi cửa sổ lưu phiên không còn chúng.
   const closedByPhone = new Set<string>();
   // Folders deleted since their worktree was last open. A phone asks for its home again when one is found gone.
   // VI: Các thư mục đã bị xoá kể từ lần cuối worktree của chúng được mở. Điện thoại hỏi lại trang chính khi phát hiện thư mục đã mất.
   const gone = new GoneFolders(() => mobile?.event('mobile:changed', []));
   const pathOf = (worktreeId: string) => worktreeId.slice(worktreeId.indexOf('::') + 2);
   // `desks` is for a phone that knows them (protocol.ts): every kind of tab, the tiles of each desk, and the folders of bots with something open.
   // VI: `desks` dành cho điện thoại hiểu chúng (protocol.ts): mọi loại tab, các ô của từng bàn, và thư mục của bot còn thứ đang mở.
   const overview = (desks = false): OverviewWorktree[] => {
      const saved = savedWorkspace();
      const live = new Map(ptys.list().map((pty) => [pty.id, pty]));
      const ptyIds = saved.session?.ptyIdByTabId ?? {};
      return Object.entries(saved.session?.tabsByWorktree ?? {}).flatMap(([worktreeId, tabs]) => {
         const desk = worktreeId === DESK;
         const isBot = desks && worktreeId.startsWith('bot::');
         const repo = desk ? undefined : (saved.repos ?? []).find(({ id }) => id === worktreeId.split('::')[0]);
         // The shared desk also holds bots' and group chats' tiles, which a phone lists elsewhere; and a phone has no view of a Workers tile.
         // VI: Bàn chung còn chứa ô của bot và group chat, điện thoại đã liệt kê ở chỗ khác; và điện thoại không có màn cho ô Workers.
         const open = tabs.filter((tab) => !closedByPhone.has(tab.id) && ((!desk && !isBot) || desks || tab.contentType === 'terminal' || tab.contentType === 'agent-session') && tab.contentType !== 'bot' && tab.contentType !== 'room' && tab.contentType !== 'workers');
         if (desk || isBot ? !open.length : !repo || (!open.length && gone.has(pathOf(worktreeId)))) return [];
         return [
            {
               id: worktreeId,
               name: isBot ? placeOf(worktreeId) : repo ? basename(worktreeId.slice(repo.id.length + 2)) : 'Desk',
               repo: isBot ? '' : (repo?.displayName ?? 'Desk'),
               ...(desks && { tiles: saved.session?.desks?.[worktreeId]?.tiles.filter((id) => open.some((tab) => tab.id === id)), front: saved.session?.desks?.[worktreeId]?.front }),
               ...pulls.get(worktreeId),
               at: saved.worktreeMeta?.[worktreeId]?.lastActivityAt,
               tabs: open.flatMap((tab): OverviewTab[] => {
                  const label = tab.customLabel || tab.label;
                  if (tab.chatId) {
                     const state = chats.stateOf(tab.chatId);
                     return [
                        {
                           id: tab.id,
                           kind: 'chat',
                           label,
                           agent: state?.agent ?? tab.launchAgent ?? 'claude',
                           chatId: tab.chatId,
                           status: state?.status ?? 'idle',
                           ...(desks && { last: lastSaid(tab.chatId) }),
                        },
                     ];
                  }
                  if (tab.contentType !== 'terminal') {
                     if (!desks || tab.contentType === 'agent-session' || tab.contentType === 'bot' || tab.contentType === 'room' || tab.contentType === 'workers') return [];
                     // A phone gets no path of this computer, only one inside the worktree. VI: Điện thoại không nhận đường dẫn của máy này, chỉ nhận đường dẫn bên trong worktree.
                     const path = tab.path && isAbsolute(tab.path) ? basename(tab.path) : tab.path?.slice(0, 2000);
                     return [{ id: tab.id, kind: tab.contentType, label, path, staged: tab.staged, commit: tab.commit, status: '' }];
                  }
                  const ptyId = ptyIds[tab.id];
                  const agent = agents.list().find((status) => status.ptyId === ptyId);
                  return [
                     {
                        id: tab.id,
                        kind: 'terminal',
                        label,
                        agent: agent?.agent ?? tab.launchAgent,
                        ptyId,
                        status: ptyId && live.get(ptyId)?.alive ? 'running' : 'ended',
                        agentState: agent?.state,
                     },
                  ];
               }),
            },
         ];
      });
   };

   const lastSaid = (chatId: string) => {
      const record = chats.stateOf(chatId) && chats.recordsOf(chatId).findLast((one) => one.kind === 'text' && !one.parent && !!one.text.trim());
      return record?.kind === 'text' ? record.text.trim().slice(0, 300) : undefined;
   };

   // The name a phone shows for a chat's place: a worktree's folder, a bot's name, or the home folder for the shared desk.
   // VI: Tên điện thoại hiện cho nơi của chat: thư mục worktree, tên bot, hoặc thư mục nhà với Bàn chung.
   const placeOf = (worktreeId: string) => {
      if (worktreeId === DESK) return '~';
      if (worktreeId.startsWith('bot::')) {
         return bots.list().find(({ folder }) => `bot::${folder}` === worktreeId)?.name ?? 'Bot';
      }
      return basename(worktreeId.split('::').slice(1).join('::')) || worktreeId;
   };
   // Turns that ended lately, newest first, for the phone's Activity.
   // VI: Các lượt vừa kết thúc, mới nhất trước, cho Activity của điện thoại.
   const results: ResultItem[] = [];
   function noteResult(chatId: string) {
      const state = chats.stateOf(chatId);
      if (!state) return;
      const end = lastReply(chats.recordsOf(chatId));
      // A bot that chose to stay silent leaves no result and no notice, unless the turn failed.
      // VI: Bot chọn im lặng thì không có kết quả và không có thông báo, trừ khi lượt bị lỗi.
      if (end.quiet && !end.failed && state.status !== 'failed') return;
      const item: ResultItem = {
         chatId,
         worktreeId: state.worktreeId,
         worktree: placeOf(state.worktreeId),
         agent: state.agent,
         failed: end.failed || state.status === 'failed',
         text: (end.failed ? end.error || 'The turn failed.' : end.reply).replace(/\s+/g, ' ').trim().slice(0, 240),
         at: Date.now(),
      };
      // A room's owner is told once, when the last bot has answered the post. VI: Owner của phòng được báo một lần, khi bot cuối cùng đã trả lời bài.
      const goesOn = rooms.goesOn(chatId);
      if (!goesOn) notices.result(item);
      // The coordinator reports for its workers. VI: Agent điều phối báo thay cho worker của nó.
      if (orchestration.workers().some((worker) => worker.chatId === chatId)) return;
      results.unshift(item);
      results.splice(50);
      if (!goesOn) mobile?.event('mobile:result', [item]);
   }
   // Every request waiting for the person, in any open chat, and every bot question.
   // VI: Mọi yêu cầu đang chờ người dùng, trong mọi chat đang mở, và mọi câu hỏi của bot.
   const needs = (): NeedItem[] => {
      const found: NeedItem[] = [];
      for (const chatId of chats.openIds()) {
         const state = chats.stateOf(chatId);
         if (!state) continue;
         const records = chats.recordsOf(chatId);
         const asking = [...records].reverse().find((record) => record.kind === 'approval' && record.state === 'pending');
         if (asking?.kind !== 'approval') continue;
         const input = asking.input as Record<string, unknown>;
         found.push({
            kind: 'approval',
            chatId,
            worktreeId: state.worktreeId,
            worktree: placeOf(state.worktreeId),
            agent: state.agent,
            approvalId: asking.id,
            tool: asking.toolName,
            detail: String(input.command ?? input.file_path ?? input.plan ?? asking.title ?? '').slice(0, 400),
            at: state.turnStartedAt ?? Date.now(),
         });
      }
      // An agent in a terminal that waits for approval. VI: Agent trong terminal đang chờ duyệt.
      for (const status of agents.list()) {
         if (status.state !== 'blocked' || !status.ptyId) continue;
         found.push({
            kind: 'terminal',
            ptyId: status.ptyId,
            tabId: status.tabId,
            worktreeId: status.worktreeId,
            worktree: placeOf(status.worktreeId),
            agent: status.agent ?? 'claude',
            detail: (status.detail ?? status.title ?? '').slice(0, 400),
            at: status.stateStartedAt,
         });
      }
      for (const bot of botsSettings().enabled ? bots.list() : []) {
         for (const item of bot.items) {
            if (item.status !== 'needs_you') continue;
            found.push({
               kind: 'bot',
               botId: bot.id,
               bot: bot.name,
               chatId: item.chatId ?? bot.homeChatId,
               number: item.number,
               title: item.title,
               ask: item.ask ?? item.title,
               options: (item.options ?? []).map((option) => option.split('|')[0].trim()),
               recommended: item.recommended,
               // Which question the phone shows, of how many, and the version it saw, sent back with the answer.
               // VI: Điện thoại đang hiện câu nào, trong bao nhiêu câu, và phiên bản nó đã thấy, gửi lại kèm câu trả lời.
               question: Math.max(0, (item.questions ?? []).findIndex(({ answer, skipped }) => answer === undefined && !skipped)),
               questions: Math.max(1, item.questions?.length ?? 0),
               version: item.askedAt ?? 0,
               ...((item.questions?.length ?? 0) > 1
                  ? { asks: item.questions!.map(({ text, options, recommended }) => ({ text, options: (options ?? []).map((option) => option.split('|')[0].trim()), recommended })) }
                  : {}),
               at: item.updatedAt,
            });
         }
      }
      return found.sort((a, b) => b.at - a.at);
   };
   // The computer's model is read once; until then a phone sees only the system's name.
   // VI: Model của máy được đọc một lần; tới lúc đó điện thoại chỉ thấy tên hệ điều hành.
   let machine = '';
   void machineName().then((name) => (machine = name));
   // A phone asks for its home again when branches or pull requests were learned in the background.
   // VI: Điện thoại hỏi lại trang chính khi nhánh hay pull request vừa được biết ở nền.
   const pulls = new WorktreePulls(() => mobile?.event('mobile:changed', []));
   // Whether someone is at this computer, so a phone keeps quiet meanwhile and hears when they have left (DTD-2045).
   // VI: Có ai đang ngồi ở máy này không, để điện thoại im lúc đó và được báo khi họ đã rời đi (DTD-2045).
   const atComputer = () => (Number(process.env.FLOWIE_IDLE_SECONDS) || powerMonitor.getSystemIdleTime()) < 120;
   let inUse = false;
   setInterval(() => {
      if (mobile && inUse !== atComputer()) mobile.event('mobile:changed', []);
   }, 10_000).unref();
   // The window saves its tabs and desks in one file, whole; a phone is told a moment later. VI: Cửa sổ lưu các tab và bàn trọn trong một
   // VI: file; điện thoại được báo một lúc sau.
   let telling: NodeJS.Timeout | undefined;
   const tellPhones = () => {
      telling = undefined;
      mobile?.event('mobile:changed', []);
   };
   try {
      const saved = watch(home, (_, name) => {
         if (name === 'ai-workspace.json') telling ??= setTimeout(tellPhones, 300).unref();
      });
      // Without it a phone still asks again when a chat or terminal changes. VI: Không có nó thì điện thoại vẫn hỏi lại khi chat hay terminal đổi.
      saved.on('error', () => saved.close()).unref();
   } catch {
      // As above. VI: Như trên.
   }
   // Plan usage for the phone's Usage tab, read only once a phone asks, with the settings Desktop's pane uses.
   // VI: Usage gói cho tab Usage của điện thoại, chỉ đọc khi có điện thoại hỏi, theo cài đặt mà pane của Desktop dùng.
   let usage: Usage | undefined;
   const phoneUsage = async (asked: unknown) => {
      usage ??= new Usage(() => {}, (agent) => savedWorkspace().settings?.usage?.[agent] !== false);
      return usage.refresh(asked === true);
   };
   // `flowie repo list`, from what the app saved, so it answers while the app is closed. VI: `flowie repo list`, từ những gì app đã lưu, nên trả lời được khi app đóng.
   const repos = () =>
      Promise.all(
         (savedWorkspace().repos ?? []).map(async ({ id, displayName: name, path, kind, worktreeBaseRef }) => {
            const known = { id, name, path, instructions: ['CLAUDE.md', 'AGENTS.md'].filter((file) => existsSync(join(path, file))) };
            if (!existsSync(path)) return { ...known, worktrees: 0, problem: 'the folder is gone' };
            if (kind === 'folder') return { ...known, worktrees: 1, problem: 'a folder, not a git repository' };
            try {
               const [listed, base] = await Promise.all([listWorktrees(path), worktreeBaseRef ?? defaultBaseRef(path)]);
               return { ...known, mainBranch: base === 'HEAD' ? undefined : base.replace(/^origin\//, ''), worktrees: listed.filter(({ isBare }) => !isBare).length };
            } catch {
               return { ...known, worktrees: 0, problem: 'git could not read it' };
            }
         })
      );
   // The agents a phone may open a chat with: those installed here and not switched off, and the added ones.
   // VI: Agent điện thoại được mở chat: những agent đã cài ở máy và không bị tắt, cùng các agent tự thêm.
   const phoneAgents = async () => {
      const { each, custom } = agentsSettings();
      const found = (await detectAgents()).filter(({ id, installed }) => installed && isChatAgent(id));
      return [...found, ...custom].filter(({ id }) => !each[id]?.off).map(({ id, name }) => ({ id, name }));
   };
   const tabHost: TabHost = {
      attached: () => watchers().length > 0,
      folder: (place) => (place === DESK ? homedir() : overview().some(({ id }) => id === place) ? worktreePath(place) : undefined),
      startTerminal: async (worktreeId, cwd, paneKey) =>
         ((await methods['pty.spawn']!({ worktreeId, cwd, paneKey, cols: 80, rows: 24 })) as { id: string }).id,
      startChat: (place, folder, chatId, agent) => {
         notRemoving(place);
         folders.set(place, folder);
         openTab(chatId, place, agent as AgentId);
      },
      agents: phoneAgents,
      tell: (channel, value) => event(channel, value),
   };
   // `flowie account list`; slow agents are asked together. VI: `flowie account list`; các agent chậm được hỏi cùng lúc.
   const accounts = async () => {
      const [found, used] = await Promise.all([detectAgents(), phoneUsage(false)]);
      const chosen = tiers();
      return Promise.all(
         found.map(async (info) =>
            accountOf(
               info,
               info.installed ? ((await chats.models(info.id))[0]?.models ?? []) : [],
               used.find(({ agent }) => agent === info.id),
               chosen
            )
         )
      );
   };
   // The step running now in each open chat, for the phone's Working rows. VI: Bước đang chạy trong từng chat đang mở, cho các dòng Working của điện thoại.
   const doing = () =>
      Object.fromEntries(
         chats.openIds().flatMap((chatId) => {
            const step = chats.stateOf(chatId)?.status === 'working' ? runningStep(chats.recordsOf(chatId)) : undefined;
            if (!step) return [];
            const { command, file_path, notebook_path, pattern, url, query } = step.input as Record<string, unknown>;
            return [[chatId, { tool: step.name, target: String(file_path ?? notebook_path ?? command ?? pattern ?? url ?? query ?? '').slice(0, 200) }]];
         })
      );
   // Chats at work that no tab shows: a worker or an automation started while the window is closed, or a bot's own chat. Each is
   // called by the name of its worker, automation or bot, else by what it was asked first.
   // VI: Các chat đang làm việc mà không tab nào hiện: worker hay lịch tự động bắt đầu khi cửa sổ đã đóng, hoặc chat riêng của bot. Mỗi chat
   // VI: mang tên của worker, lịch tự động hay bot của nó, không có thì là điều được hỏi đầu tiên.
   const running = (worktrees: OverviewWorktree[]): NonNullable<HomeView['running']> => {
      const tabbed = new Set(worktrees.flatMap(({ tabs }) => tabs.map(({ chatId }) => chatId)));
      return chats.openIds().flatMap((chatId) => {
         const state = chats.stateOf(chatId);
         if (!state || tabbed.has(chatId) || state.status === 'idle' || state.status === 'failed') return [];
         const asked = chats.recordsOf(chatId).find((record) => record.kind === 'user');
         const title = orchestration.workers().find((worker) => worker.chatId === chatId)?.name ?? automations.list().find(({ runs }) => runs.some((run) => run.chatId === chatId))?.name ?? bots.list().find(({ homeChatId }) => homeChatId === chatId)?.name ?? (asked?.kind === 'user' ? asked.text.trim().split('\n')[0].slice(0, 80) : '');
         return [{ chatId, worktreeId: state.worktreeId, place: placeOf(state.worktreeId), title, agent: state.agent, status: state.status, last: lastSaid(chatId) }];
      });
   };
   const homeView = (heldPictures?: unknown, desks = false): HomeView => {
      const worktrees = overview(desks);
      const folders = worktrees.filter(({ id }) => id !== DESK && !id.startsWith('bot::')).map(({ id }) => ({ id, path: pathOf(id) }));
      pulls.update(folders);
      return {
         ...(desks && { desks: { shown: watchers().length ? (savedWorkspace().session?.activeWorktreeId ?? DESK) : undefined }, running: running(worktrees) }),
         images: true,
         changes: true,
         folders: true,
         inUse: (inUse = atComputer()),
         machine: machine || undefined,
         doing: doing(),
         // Workers are kept for ever and this goes out with every change, so of those closed only the newest are sent.
         // VI: Worker được giữ mãi mà phần này được gửi ở mỗi thay đổi, nên trong số đã đóng chỉ gửi những worker mới nhất.
         workers: Object.fromEntries(
            orchestration.workers().filter(({ chatId }, at, { length }) => at >= length - 20 || chats.stateOf(chatId)).map((worker) => {
               const { chatId, coordinator, coordinatorName } = worker;
               const waits = orchestration.leftOf(worker).map(({ name }) => name);
               const from = coordinator.startsWith('chat:') ? chats.stateOf(coordinator.slice(5)) : undefined;
               return [chatId, { coordinator: coordinatorName, chatId: from?.chatId, worktreeId: from?.worktreeId, ...(waits.length ? { waitsFor: waits } : {}) }];
            })
         ),
         rooms: botsSettings().enabled ? phoneRooms(rooms.list()) : [],
         host: hostname(),
         worktrees,
         needs: needs(),
         automations: phoneAutomations(automations.list()),
         bots: mobileBots(botsSettings().enabled ? bots.list() : [], heldPictures, moodOf, orchestration.workers()),
         sessions: ptys.list().filter(({ alive }) => alive).length + working(),
      };
   };

   // ---- Agent sessions for a phone (mobile/desk.ts). VI: Phiên agent cho điện thoại (mobile/desk.ts).
   const reader = new SessionReader();
   const sessionPlaces = async (): Promise<Places> => {
      const { repos = [], session, worktreeMeta = {} } = savedWorkspace();
      const ids = new Set([...repos.map(({ id, path }) => `${id}::${path}`), ...Object.keys(session?.tabsByWorktree ?? {}), ...Object.keys(worktreeMeta)]);
      const worktrees = [...ids].flatMap((id) => {
         const repo = repos.find((one) => id.startsWith(`${one.id}::`));
         return repo ? [{ id, path: pathOf(id), name: [...new Set([repo.displayName, pulls.get(id)?.branch ?? basename(pathOf(id))])].join(' · ') }] : [];
      });
      await gone.look(worktrees.map(({ path }) => path));
      const saved = await chats.bySession();
      const open: Places['open'] = new Map();
      for (const [sessionId, { chatId }] of saved) {
         const state = chats.stateOf(chatId);
         if (state) open.set(sessionId, { worktreeId: state.worktreeId, chatId });
      }
      for (const { sessionId, ptyId, worktreeId } of agents.list()) {
         if (sessionId && ptyId && ptys.list().some(({ id, alive }) => id === ptyId && alive)) open.set(sessionId, { worktreeId, ptyId });
      }
      return { worktrees: worktrees.filter(({ path }) => !gone.has(path)), botsRoot: botsRoot(), open, chats: saved };
   };
   // Two calls for one session at once, a double tap or two phones, get one chat. VI: Hai lời gọi cùng lúc cho một phiên, do chạm hai lần hoặc hai điện thoại, nhận cùng một chat.
   const continuing = new Map<string, ReturnType<typeof openSession>>();
   const continueSession = (key: string, how: unknown) => {
      const call = `${how} ${key}`;
      const now = continuing.get(call) ?? openSession(key, how).finally(() => continuing.delete(call));
      continuing.set(call, now);
      return now;
   };
   const openSession = async (key: string, how: unknown): Promise<{ worktreeId: string; chatId?: string; ptyId?: string }> => {
      needApp(tabHost);
      const places = await sessionPlaces();
      // Read again: it may have gone on since the phone listed it. VI: Đọc lại: phiên có thể đã chạy tiếp từ lúc điện thoại liệt kê nó.
      await reader.list();
      const session = reader.find(key);
      const open = places.open.get(session.sessionId);
      if (open) return open;
      const to = continueOf(session, places);
      if (to.how !== how) throw new Problem('Phiên này vừa thay đổi. Hãy xem lại rồi làm tiếp.', 'This session just changed. Look at it again, then continue.');
      notRemoving(to.place);
      const chatId = to.chatId ?? randomUUID();
      folders.set(to.place, to.place === DESK ? homedir() : worktreePath(to.place));
      if (!to.chatId) {
         const records = await reader.transcript(key);
         const from = session.agent === 'codex' ? 'Codex' : 'Claude Code';
         const note = to.how === 'same' ? 'Resumed from the session history.' : to.how === 'copy' ? 'A copy of the session. The session itself stays as it is.' : `A new chat with what was said in ${from}.`;
         chats.adopt(chatId, to.place, session.agent, to.how === 'new' ? undefined : session.sessionId, records, note, to.how === 'copy');
      } else openTab(chatId, to.place, session.agent);
      tabHost.tell('ai:orch:open', { worktreeId: to.place, chatId, agent: session.agent, worker: session.title.slice(0, 80) });
      return { worktreeId: to.place, chatId };
   };

   // The computer's notifications (notices.ts). The app tells whether a Flowie window has focus; a click
   // goes to the app when it runs, and starts it on that place when it does not.
   // VI: Thông báo của máy tính (notices.ts). App cho biết cửa sổ Flowie có đang focus không; cú bấm được gửi tới
   // VI: app khi app đang chạy, và mở app tại đúng chỗ đó khi app chưa chạy.
   // Until the app says otherwise its window counts as in front, so nothing shows while the person looks.
   // VI: Cho tới khi app báo khác, cửa sổ được coi là đang ở phía trước, để không hiện gì khi người dùng đang xem.
   let appFocused = true;
   const shown = new Set<Notification>();
   const noticeSettings = (): NoticeSettings => {
      try {
         const saved = JSON.parse(readFileSync(join(home, 'ai-workspace.json'), 'utf8')) as {
            settings?: { notifications?: Partial<NoticeSettings> };
         };
         return { ...NOTICES, ...saved.settings?.notifications };
      } catch {
         return NOTICES;
      }
   };
   const openPlace = (place: Place) => {
      if (watchers().length) return event('ai:notify:open', place);
      const link = `flowie://ai-workspace/open?place=${encodeURIComponent(JSON.stringify(place))}`;
      const args = process.argv.slice(1).filter((arg) => !arg.startsWith('--flowie-daemon'));
      spawn(process.execPath, [...args, link], { detached: true, stdio: 'ignore' }).unref();
   };
   const notices = new Notices({
      settings: noticeSettings,
      focused: () => appFocused && watchers().length > 0,
      show: (notice, click) => {
         if (!Notification.isSupported()) return;
         const toast = new Notification({ title: notice.title, body: notice.body });
         // Kept until it closes, or its click is lost to the garbage collector.
         // VI: Giữ tới khi đóng, nếu không cú bấm sẽ mất khi bộ dọn rác chạy.
         shown.add(toast);
         toast.on('click', () => {
            shown.delete(toast);
            click();
         });
         toast.on('close', () => shown.delete(toast));
         toast.show();
      },
      open: openPlace,
   });
   let needsTimer: NodeJS.Timeout | undefined;
   function checkNeeds() {
      if (needsTimer) return;
      needsTimer = setTimeout(() => {
         needsTimer = undefined;
         notices.needs(needs());
      }, 150);
   }

   // Stops every terminal and chat, then ends. VI: Dừng mọi terminal và chat, rồi kết thúc.
   async function quit() {
      // What cannot be saved or stopped does not keep the daemon (`leave`). VI: Gì không lưu hay dừng được cũng không giữ daemon lại (`leave`).
      await Promise.allSettled([(async () => chats.closeAll())(), ...ptys.list().map(({ id }) => ptys.kill(id, false))]);
      everyone({ type: 'bye' });
      for (const client of clients) client.socket.end();
      leave();
   }

   async function call(client: Client, message: Record<string, unknown>) {
      const { id, method, args } = message;
      // The CLI runs orchestration commands and nothing else. VI: CLI chỉ chạy lệnh điều phối.
      const allowed = client.role === 'app' || method === 'orch.run';
      const run = typeof method === 'string' && allowed ? methods[method] : undefined;
      if (!run || !Array.isArray(args)) {
         return write(client, { type: 'error', id, error: { message: 'Unknown method.' } });
      }
      try {
         write(client, { type: 'result', id, value: (await run(...args)) ?? null });
      } catch (cause) {
         write(client, {
            type: 'error',
            id,
            error:
               cause instanceof Problem
                  ? { vi: cause.vi, en: cause.en, message: cause.en }
                  : { message: String((cause as Error)?.message ?? cause) },
         });
      }
   }

   function heard(client: Client, message: Record<string, unknown>) {
      // A daemon that is leaving takes no more work: a late hello is cut off and a late call refused.
      // VI: Daemon đang rời đi không nhận thêm việc: lời chào trễ bị cắt và lời gọi trễ bị từ chối.
      if (shuttingDown) {
         if (client.ok && message.type === 'call') {
            write(client, { type: 'error', id: message.id, error: { vi: SHUTTING_DOWN.vi, en: SHUTTING_DOWN.en, message: SHUTTING_DOWN.en } });
         } else if (!client.ok) client.socket.destroy();
         return;
      }
      if (!client.ok) {
         const given = Buffer.from(typeof message.token === 'string' ? message.token : '');
         const same = (wanted: string) =>
            given.length === Buffer.byteLength(wanted) && timingSafeEqual(given, Buffer.from(wanted));
         const role = message.type !== 'hello' ? undefined : same(appKey) ? 'app' : same(token) ? 'cli' : undefined;
         if (!role) return client.socket.destroy();
         client.ok = true;
         client.role = role;
         clearTimeout(leaving);
         // The CLI is not told what runs. VI: CLI không được biết những gì đang chạy.
         return write(client, {
            type: 'welcome',
            version: app.getVersion(),
            protocol: PROTOCOL,
            ...(role === 'app' ? { state: state() } : {}),
         });
      }
      if (message.type === 'call') void call(client, message);
      else if (message.type === 'answer' && client.role === 'app') {
         const waiting = asks.get(Number(message.id));
         if (waiting?.app !== client) return;
         clearTimeout(waiting.timer);
         asks.delete(Number(message.id));
         const error = message.error as { vi?: string; en?: string; message?: string } | undefined;
         if (!error) waiting.resolve(message.value);
         else
            waiting.reject(
               error.vi && error.en
                  ? new Problem(error.vi, error.en)
                  : new Error(error.message ?? 'The app refused.')
            );
      }
   }

   function stayOrLeave() {
      clearTimeout(leaving);
      if (shuttingDown) return;
      // With mobile on, the daemon stays for the phone; with anything scheduled, for that.
      // VI: Bật mobile thì daemon ở lại cho điện thoại; có gì hẹn giờ thì ở lại vì nó.
      const phones = mobile?.status();
      if ((phones?.enabled && !phones.paused) || bots.scheduled() || automations.scheduled()) return;
      const busy = ptys.list().some(({ alive }) => alive) || working() > 0 || orchestration.pending();
      if (!busy && !watchers().length) leaving = setTimeout(leave, LINGER);
   }

   function leave() {
      // Once, and before daemon.json goes: the listener closes and late calls are refused, so an app that starts a
      // new daemon meanwhile never has two daemons serving one profile.
      // VI: Một lần, và trước khi daemon.json mất: listener đóng và lời gọi trễ bị từ chối, để app mở daemon mới trong
      // VI: lúc đó không bao giờ có hai daemon cùng phục vụ một profile.
      if (shuttingDown) return;
      shuttingDown = true;
      clearTimeout(leaving);
      server.close();
      // A step that fails, as on a full disk, never keeps the daemon: it no longer listens but would still hold the profile.
      // VI: Bước nào lỗi, như khi đầy đĩa, cũng không giữ daemon lại: nó không còn nghe nhưng vẫn sẽ chiếm profile.
      for (const step of [() => bots.flush(), () => rooms.flush(), () => ptys.flush(), () => mobile?.close(), () => chats.closeAll()]) {
         try {
            step();
         } catch (cause) {
            console.error('[daemon] while leaving:', cause);
         }
      }
      try {
         const file = JSON.parse(readFileSync(daemonFile(home), 'utf8')) as DaemonFile;
         if (file.pid === process.pid) rmSync(daemonFile(home), { force: true });
      } catch {
         // Another daemon may have taken its place. VI: Có thể daemon khác đã thế chỗ.
      }
      // The agents' trees got SIGTERM (taskkill on Windows) from closeAll and 200 ms to end; what still waits gets
      // SIGKILL, and a taskkill still walking a tree on Windows gets up to 1.5 s more, before the exit.
      // VI: Cây của các agent đã nhận SIGTERM (taskkill trên Windows) từ closeAll và có 200 ms để kết thúc; gì còn chờ thì
      // VI: nhận SIGKILL, và taskkill còn đang duyệt cây trên Windows có thêm tối đa 1,5 giây, trước khi thoát.
      setTimeout(async () => {
         try {
            await endTreesNow();
         } finally {
            // Electron ends only after the Keychain call does, and nobody may be there to answer it. All is written by now.
            // VI: Electron chỉ kết thúc sau khi lời gọi Keychain xong, mà có thể không ai trả lời. Tới đây mọi thứ đã được ghi.
            if (mobile?.asking) process.kill(process.pid, 'SIGKILL');
            letGoOfPrograms();
            app.exit(0);
         }
      }, 200);
   }

   const server = createServer((socket) => {
      const client: Client = { socket, ok: false, role: 'app' };
      clients.add(client);
      let rest = '';
      socket.setEncoding('utf8');
      socket.on('data', (chunk: string) => {
         rest += chunk;
         // A stranger that never ends a line is not let to fill the memory.
         // VI: Kết nối lạ gửi mãi không xuống dòng thì không được làm đầy bộ nhớ.
         if ((!client.ok && rest.length > 4096) || rest.length > 64 * 1024 * 1024) {
            return socket.destroy();
         }
         let end: number;
         while ((end = rest.indexOf('\n')) >= 0) {
            const line = rest.slice(0, end);
            rest = rest.slice(end + 1);
            try {
               const message = JSON.parse(line);
               if (message && typeof message === 'object') heard(client, message);
               else socket.destroy();
            } catch {
               socket.destroy();
            }
            if (socket.destroyed) return;
         }
      });
      socket.on('error', () => socket.destroy());
      socket.on('drain', () => {
         if (!client.behind) return;
         client.behind = false;
         write(client, { type: 'state', state: state() });
         write(client, { type: 'resync' });
      });
      socket.on('close', () => {
         clients.delete(client);
         for (const [id, asked] of asks) {
            if (asked.app !== client) continue;
            clearTimeout(asked.timer);
            asks.delete(id);
            asked.reject(new Problem('App Flowie đã đóng trước khi trả lời.', 'The Flowie app closed before it answered.'));
         }
         // With no screen left, what terminals printed counts as read. VI: Không còn màn hình thì output coi như đã đọc.
         if (!watchers().length) ptys.release();
         stayOrLeave();
      });
   });

   // A phone's thumbnails: the system's own maker reads every format and turns a photo upright; Electron's
   // resize is the fallback. VI: Ảnh thu nhỏ cho điện thoại: bộ tạo của hệ thống đọc được mọi định dạng và xoay ảnh đúng
   // VI: chiều; cách thu nhỏ của Electron là dự phòng.
   const images = new PhoneImages(new Attachments(join(home, 'ai-attachments')), (chatId) => !!chats.stateOf(chatId), async (path, bytes) => {
      const small = await nativeImage.createThumbnailFromPath(path, { width: 480, height: 480 }).catch(() => undefined);
      if (small && !small.isEmpty()) return small.toJPEG(75);
      const whole = nativeImage.createFromBuffer(bytes);
      return whole.isEmpty() ? undefined : whole.resize({ width: Math.min(480, whole.getSize().width) }).toJPEG(75);
   });

   // A phone calls the app's chat and terminal methods, plus its own two.
   // VI: Điện thoại gọi các method chat và terminal của app, cộng hai method riêng.
   const startMobile = () => new MobileServer(home, {
      call: async (method, args) => {
         if (method === 'mobile.overview') return overview();
         if (method === 'mobile.home') {
            const desks = (args[1] as { desks?: unknown } | undefined)?.desks === true;
            await gone.look(overview().flatMap(({ id }) => (id === DESK ? [] : [pathOf(id)])));
            return homeView(args[0], desks);
         }
         if (method === 'mobile.sessions') return phoneSessions(await reader.list(), await sessionPlaces(), String(args[0] ?? '').slice(0, 200));
         if (method === 'mobile.session') {
            // A daemon that started again has listed nothing yet. VI: Daemon vừa khởi động lại thì chưa liệt kê gì.
            if (!reader.listed) await reader.list();
            return phoneSaid(await reader.transcript(reader.find(String(args[0])).key));
         }
         if (method === 'mobile.continue') return continueSession(String(args[0]), args[1]);
         if (method === 'mobile.front') return event('ai:notify:open', phoneFront(tabHost, overview(true), args[0], args[1]));
         if (method === 'mobile.activity') return { todo: needs(), earlier: results };
         if (method === 'mobile.usage') return phoneUsage(args[0]);
         // A phone names a worktree by id; only a worktree the app has open (as the overview lists it) or a bot's home
         // is a root it may list or read, whatever repository id the rest of the id starts with.
         // VI: Điện thoại nêu worktree bằng id; chỉ worktree app đang mở (như phần tổng quan liệt kê) hoặc nhà của bot mới là
         // VI: thư mục gốc được liệt kê hay đọc, bất kể phần còn lại của id bắt đầu bằng repository nào.
         if (method === 'mobile.files' || method === 'mobile.folder' || method === 'mobile.readFile') {
            const worktreeId = String(args[0] ?? '');
            const root = bots.folderOf(worktreeId) ?? (overview().some(({ id }) => id === worktreeId) ? worktreePath(worktreeId) : undefined);
            if (!root) throw new Problem('Không có worktree này.', 'There is no such worktree.');
            if (method === 'mobile.files') return phoneFiles(root, String(args[1] ?? '').slice(0, 200));
            return (method === 'mobile.folder' ? phoneFolder : phoneRead)(root, String(args[1] ?? '').slice(0, 2000));
         }
         if (['mobile.changes', 'mobile.diff', 'mobile.stage', 'mobile.commit', 'mobile.commits', 'mobile.commitDetails', 'mobile.commitDiff'].includes(method)) {
            const worktreeId = String(args[0] ?? '');
            notRemoving(worktreeId);
            if (!overview().some(({ id }) => id === worktreeId)) throw new Problem('Không có worktree này.', 'There is no such worktree.');
            const root = worktreePath(worktreeId);
            if (method === 'mobile.changes') return phoneChanges(root);
            if (method === 'mobile.commits') return phoneCommits(root, args[1]);
            if (method === 'mobile.commitDetails') return phoneCommitDetails(root, String(args[1] ?? ''));
            if (method === 'mobile.commitDiff') return phoneCommitDiff(root, String(args[1] ?? ''), String(args[2] ?? ''));
            if (method === 'mobile.diff') return phoneDiff(root, String(args[1] ?? '').slice(0, 2000), args[2] === true);
            if (method === 'mobile.stage') return phoneStage(root, args[1], args[2] === true);
            return phoneCommit(root, String(args[1] ?? '').slice(0, 20_000), args[2]);
         }
         // A phone's post is words only: a file named by a phone would be read from this computer's disk.
         // VI: Bài của điện thoại chỉ có chữ: file do điện thoại nêu tên sẽ bị đọc từ đĩa của máy tính này.
         if (method === 'rooms.posts') return rooms.posts(args[0], args[1]).map((post) => withoutPaths(post));
         if (method === 'rooms.post') {
            // A closed conversation is on the phone only when none is open (phoneRooms); writing in it opens it again, as on Desktop.
            // VI: Cuộc đã đóng chỉ có trên điện thoại khi không cuộc nào đang mở (phoneRooms); viết vào đó thì mở lại, như trên Desktop.
            rooms.reopenTalk(args[0], args[1]);
            return rooms.post(args[0], args[1], args[2]);
         }
         if (method === 'mobile.newChat') return phoneNewChat(bots, args[0]);
         if (method === 'mobile.openOptions') return { agents: await phoneAgents() };
         if (method === 'mobile.openTab') return phoneOpenTab(tabHost, args[0], args[1]);
         if (method === 'mobile.closeTab') {
            // Never a file, which may hold changes nobody saved. VI: Không bao giờ là file, vì có thể có thay đổi chưa ai lưu.
            const tabs = overview(true).find(({ id }) => id === args[0])?.tabs.filter(({ kind }) => kind === 'chat' || kind === 'terminal') ?? [];
            closedByPhone.add(phoneCloseTab(tabHost, tabs, args[1]));
            return;
         }
         if (method === 'mobile.createAutomation') {
            // Phone app 0.16.0 makes one for a bot, and names it. VI: App điện thoại 0.16.0 tạo cho một bot, và nêu bot đó.
            const bot = args[0] ? bots.kept().find(({ id }) => id === args[0]) : undefined;
            if (args[0] && !bot) throw new Problem('Không có bot này.', 'There is no such bot.');
            return phoneCreateAutomation(automations, bot && startOfBot(bot), args[1]);
         }
         if (method === 'mobile.setAutomation') return phoneSetAutomation(automations, args[0], args[1]);
         if (method === 'pty.history') return ptys.history(String(args[0]));
         if (method === 'chat.open') {
            const [chatId, worktreeId, agent] = args as [string, string, AgentId];
            notRemoving(worktreeId);
            // A bot's chat runs in the bot's home, which the daemon knows. VI: Chat của bot chạy trong nhà của bot, daemon biết chỗ đó.
            // The shared desk's chats run in the home folder: one still open, or one the window has a tab for.
            // VI: Chat ở Bàn chung chạy trong thư mục nhà: chat còn đang mở, hoặc chat cửa sổ còn tab.
            if (worktreeId === DESK) {
               const known = chats.stateOf(chatId)?.worktreeId === DESK || overview().some(({ id, tabs }) => id === DESK && tabs.some((tab) => tab.chatId === chatId));
               if (!known) throw new Problem('Chat này không còn nữa.', 'This chat is gone.');
               folders.set(DESK, homedir());
            } else if (!worktreeId.startsWith('bot::') || !bots.folderOf(worktreeId)) {
               folders.set(worktreeId, worktreePath(worktreeId));
            }
            return withoutPaths(openTab(chatId, worktreeId, agent));
         }
         if (method === 'chat.message') notRemoving(chats.stateOf(String(args[0]))?.worktreeId);
         if (method === 'chat.message') browser.messaged(String(args[0]));
         if (method === 'chat.message') return chats.message(String(args[0]), String(args[1] ?? ''), images.take(args[0], args[2]));
         if (method === 'chat.attach') return images.save(args[0], args[1], args[2], args[3], args[4]);
         if (method === 'chat.attachment') return images.thumbnail(args[0], args[1]);
         return methods[method](...args);
      },
      tail: (ptyId) => lastLines(ptys.history(ptyId).replay, ptys.rowsOf(ptyId)),
   }, {
      // The private key is sealed with the system's keychain. VI: Khoá riêng được niêm bằng kho khoá của hệ thống.
      // Async, as in daemon-link.ts: the others would hold the daemon while macOS asks the person.
      // VI: Dùng hàm async, như daemon-link.ts: các hàm kia sẽ giữ cả daemon trong lúc macOS hỏi người dùng.
      seal: async (text) => (await safeStorage.encryptStringAsync(text)).toString('base64'),
      // Electron words a refusal as "temporarily unavailable"; only this other message means the key itself is lost.
      // VI: Electron báo "temporarily unavailable" khi bị từ chối; chỉ thông điệp khác này mới là khoá đã hỏng hẳn.
      open: async (sealed) => {
         try {
            return (await safeStorage.decryptStringAsync(Buffer.from(sealed, 'base64'))).result;
         } catch (cause) {
            if (/^Error while decrypting/.test((cause as Error).message)) return undefined;
            throw cause;
         }
      },
   });

   void app.whenReady().then(() => {
      // safeStorage works once the app is ready. VI: safeStorage dùng được khi app đã sẵn sàng.
      mobile = startMobile();
      // Windows names the notifications after the app's id, the same as APP_ID in src/main.ts.
      // VI: Windows đặt tên thông báo theo id của app, giống APP_ID trong src/main.ts.
      app.setAppUserModelId(app.isPackaged ? 'io.flowie.desktop' : 'io.flowie.desktop.dev');
      notices.needs(needs());
      orchestration.restored();
      server.on('error', notStarted);
      server.listen(pipe, () => {
         try {
            announce();
         } catch (cause) {
            notStarted(cause);
         }
      });
      function announce() {
         if (!windows) chmodSync(pipe, 0o600);
         const file: DaemonFile = {
            pid: process.pid,
            pipe,
            token,
            version: app.getVersion(),
            protocol: PROTOCOL,
         };
         writeWhole(daemonFile(home), JSON.stringify(file), { mode: 0o600, flush: true });
         stayOrLeave();
      }
   }).catch(notStarted);
}
