// The session daemon: Flowie started again with --flowie-daemon=<userData>,
// without a window. It runs the AI Workspace terminals (Ptys) and native chats (Chats), so terminals,
// the agents in them and chat agents go on while the app is closed, and the app finds them again when
// it comes back. Each terminal still runs in a process of its own (terminal.js).
// VI: Daemon phiên: chính Flowie được mở lại với --flowie-daemon=<userData>, không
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
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Socket } from 'node:net';
import { homedir, hostname } from 'node:os';
import { basename, dirname, isAbsolute, join } from 'node:path';
import { spawn } from 'node:child_process';
import { app, nativeImage, Notification, powerMonitor } from 'electron';
import { Notices, NOTICES, type NoticeSettings, type Place } from './ai/notices';
import { Attachments, imageTypeOf } from './ai/attachments';
import { CallerTokens } from './ai/caller-token';
import { Chats, type ChatChange, type ChatRules } from './ai/chat';
import { ChatMoves } from './ai/chat-move';
import { placesOf as placesOfChats } from './ai/chat-place';
import { clashesOf, fetchedDefault, gitWork, defaultBaseRef, git, listWorktrees, needFolder, Problem, samePath } from './ai/git';
import { fetchAll } from './ai/history';
import { briefText, filesFor, taskIdIn, taskIdOfBranch, type TaskFacts } from './ai/task-brief';
import { Automations, type AutomationStart } from './ai/automations';
import { checkFlow, FLOW_TOOL, leadName, sampleFlows, type Words } from './ai/flow';
import { FlowAsk, speaksOfFlow } from './ai/flow-ask';
import { FLOW_HINT } from './ai/orchestration-guide';
import { BUILDERS, propose, readGuides } from './ai/flow-propose';
import { FlowLogs } from './ai/flow-log';
import { FlowPm } from './ai/flow-pm';
import { jobNamed, jobsOf, modelSaid, oneName, teamOf } from './ai/flow-jobs';
import type { Agreed, JobSide, Protection, RoomLine } from './ai/flow-plan';
import { FlowRooms } from './ai/flow-rooms';
import { FlowRuns } from './ai/flow-runs';
import { FlowShelf } from './ai/flow-saved';
import { Memory, type MemoryBook } from './ai/memory';
import { Suggestions } from './ai/memory-suggestions';
import { mergeHere } from './ai/merge-here';
import { PmSources } from './ai/pm-source';
import { Orchestration, type Caller } from './ai/orchestration';
import { endTreesNow, journalChildren, letGoOfPrograms } from './ai/process-tree';
import { Ptys } from './ai/pty';
import { endProcess, listProcesses, type Sessions } from './ai/processes';
import { claudeTranscript } from './ai/adopt';
import { claudeIn } from './ai/claude-running';
import { asksPerson, resumeCommand, TerminalAgents, withHooks, writeHookFiles } from './ai/terminal-agents';
import { TerminalNotes } from './ai/terminal-notes';
import type { Setup } from './ai/prepare';
import { DESK, inWorktree, type AgentId, type ChatState, type ProcessList, type Settings, type WorkspaceSession } from './ai/types';
import type {
   HomeView,
   NeedItem,
   OverviewTab,
   OverviewWorktree,
   PhoneTaskPage,
   PhoneTasks,
   PhoneTaskSession,
   ResultItem,
} from './mobile/protocol';
import { runningStep } from './ai-ui/chat/activity';
import { deskFor } from './ai-ui/desk-of';
import { desksOfRepos } from './ai-ui/project-desks';
import { PhoneImages, TerminalImages, withoutPaths } from './mobile/images';
import { machineName, WorktreePulls } from './mobile/machine';
import { continueOf, GoneFolders, lastLines, phoneProjects, phoneSaid, phoneSessions, tilesOf, type Places } from './mobile/desk';
import { SessionReader } from './ai/session-reader';
import { phoneFlows, phoneStart, sized } from './mobile/flows';
import { keptToComputer, phoneRooms, roomCalls, whyOf } from './mobile/rooms';
import { MobileServer } from './mobile/server';
import { Usage } from './ai/usage';
import { accountOf, readTiers, tiersOf } from './ai/accounts';
import { isSecret, needApp, phoneAutomation, phoneAutomations, phoneBranches, phoneChangeAutomation, phoneChanges, phoneCommit, phoneCommitDetails, phoneCommitDiff, phoneCommits, phoneCreateAutomation, phoneDiff, phoneFiles, phoneFolder, phoneFront, phoneCloseTab, phoneCode, phoneMerge, phoneNewWorktree, phoneOpenTab, phonePlaces, phoneProcesses, phonePull, phoneRenameTab, phoneRerun, phoneRead, phoneRunLog, phoneRuns, phoneRunSteps, phoneSearch, phoneSetAutomation, phoneStage, phoneSync, phoneWriteCommit, reposBeside, type TabHost, taskSessions } from './mobile/phone';
import { mergesItself, readsGuide, runsFlow, unwrapped } from './ai/flowie-command';
import { onlyReads, type Reader } from './ai/read-only';
import { isShell } from './ai/shell-tool';
import { isChatAgent, isCustom } from './ai/custom-agent';
import { automationsOfBots, botsRoot, botsWereOff, currentPlace, forOldPhones, oldTalk, withoutBots } from './ai/old-bots';
import { checkFailure, hostingKnown, hostingOf, landBranch, mergeWays, protectionOf, pullEvents, reviewNotes } from './ai/hosting';
import { BrowserGate } from './ai/browser-access';
import { BROWSER_TOOL, browserStep, hostOf } from './ai/local-page';
import { cliRuntime, cmdShim } from './ai/node-path';
import { ThemeStore, themesRoot } from './ai/themes';
import { detectAgents } from './ai/agents';
import { AGENTS_DEFAULTS, agentsOf, chatStart } from './ai/agent-settings';
import { commitWriter } from './ai/commit-message';
import { isQuiet, runsBehind } from './ai/turn';
import type { ChatRecord } from './ai/types';
import { writeWhole } from './ai/whole-file';
import { recordCrash } from './crash-log';
import { watchFolder } from './watch-folder';
import { seal, unseal } from './keychain';
import { claim, clearSocket, daemonFile, PROTOCOL, type DaemonFile, type DaemonState } from './daemon-file';

// Left with nothing running and nobody connected, the daemon waits this long before it ends.
// VI: Khi không còn gì chạy và không ai kết nối, daemon chờ chừng này rồi mới thoát.
const LINGER = 5_000;
// And then this long once more. After it stood still, as on a busy computer, the first wait is over before it hears who connected meanwhile; a
// hello heard in the second one keeps it (`heard`). VI: Rồi chờ thêm chừng này. Sau khi bị đứng yên, như trên máy bận, lần chờ đầu đã hết trước khi
// VI: nó nghe thấy ai kết nối trong lúc đó; lời chào nghe được trong lần chờ thứ hai giữ nó lại (`heard`).
const LISTEN_AGAIN = 1_000;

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

// The `flowie` command agents run: a shim beside the daemon that starts cli.js.
// VI: Lệnh `flowie` agent chạy: một shim cạnh daemon mở cli.js.
function writeShims(home: string) {
   const bin = join(home, 'bin');
   const { cli, runtime } = cliRuntime();
   const quoted = runtime.map((part) => (/^[\w.-]+$/.test(part) ? part : `"${part}"`)).join(' ');
   mkdirSync(bin, { recursive: true });
   const shim = cmdShim(runtime);
   writeFileSync(join(bin, 'flowie.cmd'), shim.text);
   writeFileSync(join(bin, 'flowie'), `#!/bin/sh\nexec ${quoted} "$@"\n`, { mode: 0o755 });
   return { bin, cli, runtime, env: shim.env };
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

// The system has not answered about the key below yet. VI: Hệ thống chưa trả lời về khoá bên dưới.
let askingFlowKey = false;

// The key that seals the runs of flows. The app's own key is a new one at every start of the daemon, and a run outlives that, so
// this one is kept, sealed by the system. Refused only while the system does not open it; one that is damaged is replaced.
// VI: Khoá niêm các lần chạy quy trình. Khoá của app đổi mỗi lần daemon mở, mà lần chạy thì sống lâu hơn, nên khoá này được giữ lại, do
// VI: hệ thống niêm. Chỉ bị từ chối khi hệ thống chưa chịu mở nó; khoá đã hỏng thì được thay.
async function flowKey(file: string) {
   await app.whenReady();
   askingFlowKey = true;
   try {
      if (existsSync(file)) {
         try {
            return await unseal(readFileSync(file));
         } catch (cause) {
            if (!/^Error while decrypting/.test((cause as Error).message)) throw cause;
         }
      }
      const key = randomBytes(32).toString('hex');
      writeWhole(file, await seal(key));
      return key;
   } catch (cause) {
      // The person reads only that the key is missing; the log says what the system answered, which never holds the key.
      // VI: Người dùng chỉ đọc được là thiếu khoá; nhật ký ghi hệ thống đã trả lời gì, trong đó không bao giờ có khoá.
      console.error('[daemon] no flow key:', (cause as Error).message);
      throw cause;
   } finally {
      askingFlowKey = false;
   }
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
   // Who a `flowie` command comes from is only believed with the token this daemon gave that chat or
   // terminal in FLOWIE_CALLER_TOKEN: the CLI token in daemon.json is the same for every agent, and
   // FLOWIE_CHAT_ID is only an environment variable, so without it an agent could name another chat
   // (one with Full access) to start Full access workers or stop that chat's workers. A token lives in this
   // process only, from when its chat or terminal opens until it closes (caller-token.ts).
   // VI: Lệnh `flowie` đến từ ai chỉ được tin khi kèm token daemon này đã cấp cho chat hay terminal đó qua
   // VI: FLOWIE_CALLER_TOKEN: token CLI trong daemon.json giống nhau cho mọi agent, còn FLOWIE_CHAT_ID chỉ là biến môi
   // VI: trường, nên không có nó agent có thể khai tên chat khác (một chat Full access) để mở worker Full access hay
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
      ...shims.env,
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
   const state = (): DaemonState => ({ ptys: ptys.list(), working: working(), inTerminals, askingInTerminals, jobs: flows.underway(), ownAutomations: true });
   const changed = () => {
      everyone({ type: 'state', state: state() });
      stayOrLeave();
   };

   // Each terminal's agent, from its hooks and its screen (terminal-agents.ts). VI: Agent của từng terminal, từ hook và màn hình (terminal-agents.ts).
   const busyAgents = new Set<string>();
   const agents = new TerminalAgents(
      (status) => {
         event('ai:agent:status', status);
         checkNeeds();
         // Its end is only heard: the computer's notifications are about chats. VI: Lúc nó xong chỉ có âm báo: thông báo của máy tính là về chat.
         if (['working', 'blocked', 'waiting'].includes(status.state)) busyAgents.add(status.paneKey);
         else if (busyAgents.delete(status.paneKey)) {
            void pulls.again(status.worktreeId);
            if (['done', 'failed'].includes(status.state)) notices.heard('done', { worktreeId: status.worktreeId, tabId: status.tabId });
         }
         const count = (...wanted: string[]) => agents.list().filter(({ state }) => wanted.includes(state)).length;
         const [now, asking] = [count('working'), count('blocked', 'waiting')];
         if (now !== inTerminals || asking !== askingInTerminals) {
            [inTerminals, askingInTerminals] = [now, asking];
            changed();
         }
      },
      (ptyId, text) => ptys.write(ptyId, text),
      (ptyId, since) => claudeIn(ptyId, since, { daemon: process.pid, roots: ptys.roots() }),
      (ptyId) => ptys.keep(ptyId)
   );
   const ptys: Ptys = new Ptys(
      event,
      changed,
      () => watchers().length > 0,
      (ptyId, worktreeId) =>
         flowieEnv({ FLOWIE_PTY_ID: ptyId, FLOWIE_WORKTREE_ID: worktreeId, FLOWIE_CALLER_TOKEN: callers.of(`pty:${ptyId}`) }),
      {
         started: ({ id, worktreeId, paneKey, agent, sessionId }) => agents.track(id, worktreeId, paneKey, agent, sessionId),
         output: (id, text) => agents.output(id, text),
         typed: (id, text) => agents.typed(id, text),
         ended: (id) => {
            agents.ended(id);
            callers.revoke(`pty:${id}`);
            terminalImages.forget(id);
         },
         sessionOf: (id) => agents.sessionOf(id),
         prepare: (command, agent) => {
            const asked = agent === 'codex' ? asksPerson(command) : command;
            return agentsSettings().hooks ? withHooks(asked, hookFiles) : asked;
         },
         envFor: (agent, worktreeId) => (agent === 'opencode' ? notes.openCode(worktreeId) : {}),
         resume: resumeCommand,
      },
      join(home, 'terminal-history')
   );
   const terminalImages = new TerminalImages(join(home, 'terminal-images'), ptys, (ptyId) => agents.hears(ptyId) !== 'none');
   // Where chats that are not open here work, for `tabsOf`. A chat moves only while it is open here, so its journal is read once and again only after it was. VI: Nơi làm việc của các chat chưa mở
   // VI: ở đây, cho `tabsOf`. Chat chỉ chuyển chỗ khi đang mở ở đây, nên journal của nó được đọc một lần, và chỉ đọc lại sau khi chat đã được mở.
   const resting: Record<string, string> = {};
   const memory = new Memory(join(home, 'memory'));
   const notes = new TerminalNotes(memory, join(home, 'terminal-notes'), (place) => bookOf(place));
   const noted = (book: MemoryBook) => (notes.changed(), book);
   // Kept for good, the bots of a job too, also once they are done. VI: Được giữ mãi, kể cả bot của một việc, và cả khi chúng đã xong.
   const isWorker = (chatId: string) => orchestration.workers().some((worker) => worker.chatId === chatId);
   // A worker tells its coordinator; only a chat the person writes in and the PM suggest. VI: Worker thì báo cho agent điều phối; chỉ chat mà người dùng viết ở đó và PM được đề nghị.
   const suggestions = new Suggestions(memory, join(home, 'memory', 'suggestions.json'), {
      chat: (chatId) => {
         const state = chats.stateOf(chatId);
         return state && { project: bookOf(state.worktreeId), may: !!pm.deskOf(chatId) || (chats.isPersons(chatId) && !isWorker(chatId)) };
      },
   });
   const chats: Chats = new Chats(
      join(home, 'ai-chats'),
      (channel, ...values) => {
         // Only orchestration's stall clock needs to hear an agent is alive; the screens do not.
         // VI: Chỉ đồng hồ báo kẹt của điều phối cần biết agent còn sống; các màn hình thì không.
         if (channel === 'ai:chat:alive') return orchestration.chatActive(String(values[0]));
         if (channel === 'ai:chat:closed') {
            browser.closed(String(values[0]));
            flowAsk.closed(String(values[0]));
            pm.closed(String(values[0]));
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
            orchestration.chatActive(String(values[0]));
         }
         if (record?.kind === 'user') flowAsk.shown(String(values[0]), record);
         else if (record?.kind === 'turn') flowAsk.ended(String(values[0]));
         if (record?.kind === 'user') flows.heard(String(values[0]), 'say', record.text);
         else if (record?.kind === 'turn' && !record.isError) flows.heard(String(values[0]), 'said', turnOf(String(values[0])).last);
         if (record?.kind === 'turn') pm.ended(String(values[0]), { reply: turnOf(String(values[0])).reply, failed: record.isError, stopped: !!record.stopped, error: turnOf(String(values[0])).error, context: chats.stateOf(String(values[0]))?.context });
         if (channel === 'ai:chat:state') {
            if ((values[1] as ChatState).status === 'failed') pm.ended(String(values[0]), { reply: '', failed: true, stopped: false, error: turnOf(String(values[0])).error });
            delete resting[String(values[0])];
            changed();
            automations.chatChanged(String(values[0]));
            turnWatch(String(values[0]), (values[1] as { status?: string })?.status);
            orchestration.chatChanged(String(values[0]), values[1] as ChatState);
            flows.chatChanged(String(values[0]), (values[1] as ChatState).status === 'waiting');
         }
      },
      async (worktreeId) => {
         // Files a move left halfway are back in their place first. VI: File của lần chuyển còn dở được trả về chỗ trước đã.
         await movesReady;
         const folder = folders.get(worktreeId);
         if (!folder) throw new Problem('Worktree này đã mất.', 'This worktree is gone.');
         await needFolder(folder);
         return folder;
      },
      ({ chatId, worktreeId }) =>
         // The PM starts no worker, so it is not told how. VI: PM không mở worker, nên không được chỉ cách.
         flowieEnv({ FLOWIE_CHAT_ID: chatId, FLOWIE_WORKTREE_ID: worktreeId, FLOWIE_CALLER_TOKEN: callers.of(`chat:${chatId}`), ...(pm.deskOf(chatId) && { FLOWIE_ORCHESTRATION: '' }) }),
      (state): ChatRules => {
         const folder = state.folder ?? folders.get(state.worktreeId);
         const reads = (reader: Reader) => (toolName: string, input: Record<string, unknown>) => (!!folder && onlyReads(toolName, input, folder, reader)) || 'never';
         // The PM of a room is held as a step that may only read, with its own commands (flow-pm.ts). VI: PM của phòng bị giữ như một bước chỉ được đọc, với các lệnh của chính nó (flow-pm.ts).
         // Beside the project it reads the files the person attached in this room. VI: Ngoài dự án, nó đọc được các file người dùng đã đính kèm trong phòng này.
         const room = pm.deskOf(state.chatId);
         if (room) {
            const given = (path: unknown) => pm.given(room, path);
            return { allow: (toolName, input) => (toolName === 'Read' && given(input.file_path)) || reads('pm')(toolName, input), noMcp: true, readOnly: true, reader: 'pm', given };
         }
         const worker = orchestration.workers().find(({ chatId }) => chatId === state.chatId);
         // Its steps in the browser tab, and the screenshots they made. VI: Các bước của nó trong tab trình duyệt, và ảnh chụp từ các bước đó.
         // The lead of a flow and its steps' workers go on without a question for each `flowie` command; a step that may only read is
         // held to reading (read-only.ts). VI: Trưởng nhóm của quy trình và worker của các bước đi tiếp mà không phải hỏi từng lệnh `flowie`; bước chỉ được
         // VI: đọc thì bị giữ ở mức chỉ đọc (read-only.ts).
         const role = flows.leadBy(state.chatId) ? 'lead' : worker && flows.has(worker.id) ? 'worker' : undefined;
         const readOnly = !!worker && flows.readsOnly(worker.id);
         const kept = worker && flows.keptFrom(worker.id);
         const barred = kept && ((toolName: string, input: Record<string, unknown>) => mergesItself(toolName, input, kept.main));
         const allow = (toolName: string, input: Record<string, unknown>) =>
            (!!barred?.(toolName, input) && 'merge') ||
            ((!!role || !worker) && runsFlow(toolName, input, role ?? 'chat')) ||
            readsGuide(toolName, input) ||
            !!browserStep(toolName, unwrapped(String(input.command ?? '').trim())) ||
            (toolName === 'Read' && shots.has(`${state.chatId} ${input.file_path}`));
         return { allow: readOnly ? reads('worker') : allow, noMcp: worker?.noMcp === true, worker: !!worker, readOnly, barred };
      },
      // The task a new chat's first message names, or else its worktree's branch; the app answers what it can
      // read of it, nothing while it has no connection to Flowie, and the shared desk's get none (DTD-1823).
      // VI: Task mà tin đầu của chat mới nhắc tới, nếu không thì theo nhánh của worktree; app trả lời phần nó
      // VI: đọc được, không có gì khi chưa kết nối Flowie, và chat ở Bàn chung không có (DTD-1823).
      // A task given to the chat (`task`) is the one, and is read on the shared desk too, which has no files to name.
      // VI: Task được giao cho chat (`task`) thì lấy đúng nó, và ở Bàn chung cũng đọc, chỉ là ở đó không có file nào để nêu.
      async ({ chatId, worktreeId }, text, task) => {
         // The PM gets the tasks with the state of the room. VI: PM nhận các task cùng với tình trạng phòng.
         if (pm.deskOf(chatId)) return undefined;
         const cwd = folders.get(worktreeId);
         if (!cwd || (!task && !inWorktree(worktreeId))) return undefined;
         const id = task ?? taskIdIn(text) ?? taskIdOfBranch((await git(cwd, 'rev-parse', '--abbrev-ref', 'HEAD').catch(() => '')).trim());
         if (!id) return undefined;
         const facts = (await ask('task.read', [id, worktreeId, !!task]).catch(() => undefined)) as TaskFacts | undefined;
         if (!facts?.identifier) return undefined;
         const files = inWorktree(worktreeId) ? await filesFor(cwd, facts) : [];
         const note = `Flowie added the brief of ${facts.identifier}${files.length ? ` with ${files.length} likely files` : ''}.`;
         return { text: briefText(facts, files), note };
      },
      (agent) => chatStart(agentsSettings(), agent),
      () => agentsSettings().custom,
      ({ chatId }, text): string | undefined =>
         speaksOfFlow(text) && !text.trimStart().startsWith('/') && !flows.leadBy(chatId) && !orchestration.workers().some((worker) => worker.chatId === chatId) ? FLOW_HINT : undefined,
      ({ worktreeId }) => memory.words(bookOf(worktreeId))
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
               'Cửa sổ Flowie trên máy tính đang đóng. Hãy mở Flowie rồi thử lại.',
               'The Flowie window on the computer is closed. Open Flowie, then try again.'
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
   const openChat = (chatId: string, worktreeId: string, agent: AgentId, folder: string, change?: ChatChange, own?: string) => {
      notRemoving(worktreeId);
      folders.set(worktreeId, folder);
      chats.open(chatId, worktreeId, agent, own);
      if (change) void chats.configure(chatId, change);
   };
   // Chats in a turn whose end has not been told yet. VI: Các chat đang trong lượt mà việc kết thúc chưa được báo.
   const busySince = new Map<string, number>();
   function turnWatch(chatId: string, status?: string) {
      if (status && status !== 'idle' && status !== 'failed') {
         if (!busySince.has(chatId)) busySince.set(chatId, Date.now());
         return;
      }
      const since = busySince.get(chatId);
      if (!busySince.delete(chatId)) return;
      noteResult(chatId, since);
      void pulls.again(chats.stateOf(chatId)?.worktreeId ?? '');
      automations.chatChanged(chatId, true);
   }
   const lastReply = (records: ChatRecord[]) => {
      let start = records.length;
      const opens = (record: ChatRecord) => ['user', 'note', 'orchestration'].includes(record.kind) && !(record.kind === 'user' && record.joined) && !(record.kind === 'note' && record.moved);
      while (start > 0 && !opens(records[start - 1])) start -= 1;
      const after = records.slice(start);
      const turn = after.filter((record) => record.kind === 'turn').at(-1);
      const said = after.flatMap((record) => (record.kind === 'text' && !record.parent ? [record.text] : []));
      return {
         // A final message of only [quiet] is silence, not a reply: no text, and `quiet` tells callers to
         // raise no notice. VI: Tin cuối chỉ có [quiet] là im lặng, không phải câu trả lời: không có chữ, và `quiet`
         // VI: báo người gọi đừng tạo thông báo.
         reply: said.filter((text) => !isQuiet(text)).join('\n'),
         last: said.findLast((text) => !isQuiet(text)) ?? '',
         quiet: isQuiet(said.at(-1) ?? ''),
         failed: turn?.kind === 'turn' ? turn.isError : false,
         error: turn?.kind === 'turn' ? turn.error : undefined,
      };
   };
   // A chat that failed outside a turn (its agent's process died) has its error in the last error notice.
   // VI: Chat thất bại ngoài lượt (tiến trình agent chết) có lỗi nằm ở thông báo lỗi cuối cùng.
   const turnOf = (chatId: string) => {
      const records = chats.recordsOf(chatId);
      if (chats.stateOf(chatId)?.status === 'failed') {
         const notice = records.findLast((record) => record.kind === 'notice' && record.tone === 'error');
         return { reply: '', last: '', failed: true, error: notice?.kind === 'notice' ? notice.text : undefined };
      }
      // An agent can open its own turn with no new user message. The previous turn's result still marks a boundary.
      // VI: Agent có thể tự mở lượt mà không có tin nhắn mới từ người dùng. Kết quả lượt trước vẫn đánh dấu ranh giới.
      const latest = records.findLastIndex((record) => record.kind === 'turn');
      const previous = records.findLastIndex((record, index) => index < latest && record.kind === 'turn');
      return lastReply(records.slice(previous + 1));
   };
   // The desk of each repository, as last read from the app's file (savedWorkspace), so that a file that cannot be read for a moment takes no
   // project its desk. VI: Bàn của từng repository, theo lần đọc gần nhất file của app (savedWorkspace), để file nhất thời không đọc được không làm dự án nào
   // VI: mất bàn.
   // Before the first reading, which the automations do as they load. VI: Đặt trước lần đọc đầu tiên, do automation thực hiện khi nạp.
   let deskOfRepo: Record<string, string> = {};
   // What was read last, kept while a read fails (as orchestrationSettings does), and the kinds of failure told, each once: this is read many times a minute. VI: Lần đọc gần nhất, giữ khi đọc bị lỗi (như orchestrationSettings), và các loại lỗi đã ghi, mỗi loại một lần: chỗ này được đọc nhiều lần mỗi phút.
   let lastSaved: Saved = {};
   const unread = new Set<string>();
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
         awaits: (chatId) => orchestration.awaits(chatId),
         events: pullEvents,
         runsWith: (options, agent, session) => orchestration.runsWith(options, agent, session),
      },
      { file: join(home, 'bots.json'), read: () => automationsOfBots(join(home, 'bots.json'), botsWereOff(savedWorkspace().settings)) }
   );
   // What an automation made by a chat takes from it; a terminal gives only its project (automations.ts). None for a caller
   // nobody can tell apart, which may be a chat with less access than it says.
   // VI: Những gì automation do một chat tạo lấy từ chat đó; terminal chỉ cho biết dự án của nó (automations.ts). Không có gì
   // VI: cho người gọi không xác định được, vì đó có thể là một chat có quyền thấp hơn điều nó khai.
   const startOfCaller = ({ chatId, ptyId, worktreeId }: Caller): AutomationStart | undefined => {
      const state = chatId ? chats.stateOf(chatId) : undefined;
      const place = state?.worktreeId ?? worktreeId ?? '';
      const project = savedWorkspace().repos?.find(({ id }) => id === place.split('::')[0])?.path;
      if (!state) return ptyId ? { agent: 'claude', permissionMode: 'default', project } : undefined;
      const { switchTo, agent, model, effort, permissionMode, folder } = state;
      return { project, folder, agent: switchTo ?? agent, model, effort, permissionMode };
   };
   // The clock of automations. VI: Đồng hồ của automation.
   setInterval(() => {
      automations.tick().catch((cause: unknown) => console.error('[daemon] automations:', cause));
   }, Number(process.env.FLOWIE_AUTOMATION_TICK_MS) || 30_000).unref();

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
      keptAt: (chatId) => chats.keptAt(chatId),
      // An agent switched to but not started yet already owns the chat's model. VI: Agent vừa chuyển sang mà chưa chạy đã là chủ của model trong chat.
      chatRuns: (chatId) => {
         const state = chats.stateOf(chatId);
         return state && { agent: state.switchTo ?? state.agent, model: state.model, effort: state.effort, runs: state.switchTo ? undefined : state.runs };
      },
      tiers,
      chatPermission: (chatId) => chats.stateOf(chatId)?.permissionMode,
      lower: (chatId, mode) => void chats.lower(chatId, mode).catch((cause: unknown) => console.error('[daemon] lowering a worker:', cause)),
      turnOf,
      hears: (ptyId) => agents.hears(ptyId),
      // For the window only: a phone has no Workers tile. VI: Chỉ dành cho cửa sổ: điện thoại không có ô Workers.
      saved: () => everyone({ type: 'event', channel: 'ai:workers:changed', values: [], order: { epoch, seq: ++made } }),
      typeInto: (ptyId, text) => ptys.write(ptyId, text),
      changed: () => stayOrLeave(),
      ask,
      emit: event,
      settings: orchestrationSettings,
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

   // When the agent's usage starts afresh, if it is used up. VI: Khi nào hạn mức của agent làm mới, nếu đã hết.
   const resetsOf = async (agent: AgentId) => {
      const { windows = [] } = (await phoneUsage(true).catch(() => [])).find((one) => one.agent === agent) ?? {};
      return Math.max(0, ...windows.flatMap(({ usedPercent, resetsAt }) => (usedPercent >= 99 && resetsAt ? [resetsAt] : []))) || undefined;
   };
   // The runs of flows (DTD-2281). VI: Các lần chạy quy trình (DTD-2281).
   const sealKey = flowKey(join(home, 'flow-key'));
   const shelf = new FlowShelf(join(home, 'flows.json'), sealKey);
   const logs = new FlowLogs(join(home, 'flow-logs'), sealKey);
   const flows: FlowRuns = new FlowRuns(join(home, 'flow-runs.json'), sealKey, {
      git: (folder, ...args) => git(folder, ...args),
      work: (folder, ...args) => gitWork(folder, args),
      secret: isSecret,
      folderOf: (id) => worktreePath(id),
      worker: (id) => {
         const worker = orchestration.workers().find((one) => one.id === id);
         return worker && { ...worker, active: orchestration.activeAt(worker.chatId) };
      },
      stop: (id) => orchestration.halt(id),
      interrupt: (id) => {
         const chatId = orchestration.workers().find((worker) => worker.id === id)?.chatId;
         if (chatId) void chats.stop(chatId).catch((cause: unknown) => console.error('[daemon] stopping a turn:', cause));
      },
      running: (id) => {
         const chatId = orchestration.workers().find((worker) => worker.id === id)?.chatId;
         if (!chatId || chats.stateOf(chatId)?.status !== 'working') return;
         const at = chats.recordsOf(chatId).findLast((record) => record.kind === 'tool' && !record.done && isShell(record.name) && !!record.startedAt);
         const command = at?.kind === 'tool' && [at.input.command].flat().join(' ').trim();
         if (!command || at?.kind !== 'tool') return;
         const last = at.result?.split('\n').findLast((line) => line.trim())?.trim().slice(0, 200);
         return { id: at.id, command, since: at.startedAt!, ...(last && { last }) };
      },
      tellLead: (chatId, text, more) => void orchestration.tell(chatId, text, more),
      tellWorker: (id, text) => {
         const chatId = orchestration.workers().find((worker) => worker.id === id)?.chatId;
         if (chatId) void orchestration.tell(chatId, text);
      },
      resets: (agent) => resetsOf(agent),
      changed: () => {
         event('flow:changed');
         notices.flows(flows.views().map((run) => ({ ...run, desk: deskAt(run.desk) })));
         rooms.look();
      },
      log: (runId, entries) => logs.add(runId, entries),
      window: () => watchers().length > 0,
      open: async (prepared, brief, lead) => {
         const place = flows.views().find(({ id }) => id === prepared.runId)!.worktreeId;
         folders.set(place, worktreePath(place));
         await orchestration.openStep(prepared, brief, lead, place);
      },
      goOn: (id, text, restarted) => orchestration.goOn(id, text, restarted),
      withdraw: (id, only) => orchestration.withdraw(id, only),
      lower: (id, mode) => {
         const chatId = orchestration.workers().find((worker) => worker.id === id)?.chatId;
         if (!chatId) return;
         const was = chats.stateOf(chatId)?.permissionMode;
         return chats.lower(chatId, mode).then(() => {
            const now = chats.stateOf(chatId);
            // Only Claude Code takes it in the middle of a turn. VI: Chỉ Claude Code nhận quyền mới ngay giữa lượt.
            return !!now && now.agent !== 'claude' && now.permissionMode !== was && now.status !== 'idle' && now.status !== 'failed';
         });
      },
      team: (desk) => rooms.teamOf(deskAt(desk)),
      note: (desk, line) => pm.note(deskAt(desk), line),
      wake: (desk, why, text, job, step) => pm.wake(deskAt(desk), why, text, job, step),
      resting: (desk) => pm.resting(deskAt(desk)),
      spoke: (desk) => pm.spoke(deskAt(desk)),
      down: (desk) => pm.down(deskAt(desk)),
      told: (desk, job, step) => pm.told(deskAt(desk), job, step),
      hosting: hostingOf,
      main: async (folder) => {
         const found = await fetchedDefault(folder);
         return found && { name: found.ref.replace('refs/remotes/origin/', ''), commit: found.commit };
      },
      clash: clashesOf,
      land: landBranch,
      join: async (desk, commit, message) => {
         const { path, branch } = await ownMain(desk);
         await mergeHere(path, branch, commit, message);
         return branch;
      },
      base: async (desk) => {
         const { path, branch } = await ownMain(desk);
         return { name: branch, commit: (await git(path, 'rev-parse', '--verify', `refs/heads/${branch}^{commit}`)).trim() };
      },
   });
   // The person's own folder and its main branch, for a project on no service. VI: Thư mục của chính người dùng và nhánh chính của nó, với dự án không nằm trên dịch vụ nào.
   const ownMain = async (desk: string) => {
      const repo = gitRepos().find(({ id }) => id === projectOf(deskAt(desk)));
      if (!repo) throw new Problem('Không thấy thư mục của dự án.', 'The folder of the project cannot be found.');
      // It may have got a service since, where the work goes by a pull request. VI: Từ đó dự án có thể đã có dịch vụ, nơi phần việc đi bằng pull request.
      if ((await hostingOf(repo.path)) !== 'none') throw new Problem('Chưa gộp gì. Dự án nay đã có GitHub hoặc Azure DevOps, nên hãy gộp nhánh của việc này bằng pull request.', 'Nothing was merged. The project is on GitHub or Azure DevOps now, so merge the branch of this job by a pull request.');
      return { path: repo.path, branch: (await sources.baseOf(repo)).branch };
   };
   orchestration.flows = flows;
   const deskAt = (place: string) => deskFor({ deskOfRepo }, place);
   // The project whose notes a place has: repositories of one project share them, as they share its desk; the shared desk has none of its own.
   // VI: Dự án có sổ nhớ dùng ở một nơi: các repository cùng dự án dùng chung sổ như dùng chung bàn; Bàn chung không có sổ riêng.
   const bookOf = (place: string) => {
      savedWorkspace();
      return inWorktree(place) ? deskAt(place).split('::')[0]! : undefined;
   };
   const bookAsked = (book: unknown) => (book === 'soul' ? undefined : (worktreePath(String(book)), bookOf(String(book))));
   // The rooms of the desks (DTD-2329). VI: Phòng của các bàn (DTD-2329).
   const rooms: FlowRooms = new FlowRooms(join(home, 'flow-rooms.json'), sealKey, {
      runs: () => flows.views().map((run) => ({ ...run, desk: deskAt(run.desk) })),
      deskOf: deskAt,
      cameFrom: (id) => flows.cameFrom(id),
      start: (given) => (given.agreed ? startJob(given as Parameters<typeof startJob>[0]) : startFlow(given, true)),
      pause: (runId, by) => flows.pause(runId, by),
      resume: (runId, now) => flows.resume(runId, now),
      // A run is made with the app, which owns the worktrees. VI: Lần chạy được mở cùng với app, nơi quản lý worktree.
      open: () => watchers().length > 0,
      forget: (runId) => logs.drop(runId),
      changed: () => event('flow:changed'),
      failed: (desk, job, task, why) => notices.stuck(job, task, why.vi, deskAt(desk)),
   });
   // What was asked before this start was told then. VI: Điều đã hỏi trước lần mở này thì đã báo từ lúc đó.
   void flows.ready.then(() => (notices.flows(flows.views(), false), event('flow:changed')), () => {});
   // Time alone makes a bot quiet, so the windows are told when one becomes so or works again. VI: Chỉ thời gian trôi là bot thành im lặng, nên báo cho các cửa sổ khi có bot như vậy hoặc bot làm việc lại.
   let quiet = '';
   const tellQuiet = () => {
      const now = flows.views().flatMap(({ steps }) => steps.flatMap(({ workerId, quiet: since }) => (since ? [`${workerId} ${since}`] : []))).join();
      if (now !== quiet) event('flow:changed');
      quiet = now;
   };
   // One tick at a time: git may be slow on a busy machine. VI: Mỗi lúc một nhịp: git có thể chậm khi máy bận.
   let ticking = false;
   setInterval(() => {
      if (ticking) return;
      ticking = true;
      void flows.tick().finally(() => (savedWorkspace(), rooms.look(), pm.tick(), pruneSources(), tellQuiet(), (ticking = false)));
   }, Number(process.env.FLOWIE_FLOW_TICK_MS) || 20_000).unref();
   // A room is read with every change, and detecting runs a command of each agent: what is known answers at once, and is looked at again behind it.
   // VI: Phòng được đọc sau mỗi thay đổi, còn việc dò phải chạy lệnh của từng agent: điều đã biết trả lời ngay, và được xem lại ở phía sau.
   let agentsHere: ReturnType<typeof detectAgents> | undefined;
   let agentsAt = 0;
   const knownAgents = () => {
      if (!agentsHere || Date.now() - agentsAt > 30_000) {
         agentsAt = Date.now();
         const next = detectAgents();
         if (agentsHere) void next.then(() => void (agentsHere = next));
         else agentsHere = next;
      }
      return agentsHere;
   };
   const flowAgents = async () => (await phoneAgents(knownAgents)).map(({ id }) => id).filter((id) => !isCustom(id));
   // The project a worktree belongs to, whose flows it uses. VI: Dự án của một worktree, nơi có các quy trình nó dùng.
   const projectOf = (place: unknown) => (worktreePath(String(place)), String(place).split('::')[0]!);
   // An agent asked to build a flow, by the id the window gave it, so the window can stop it. VI: Agent đang được nhờ dựng quy trình, theo mã do cửa sổ đặt, để cửa sổ dừng được nó.
   const builders = new Map<string, AbortController>();
   const buildFlow = async (id: string, place: unknown, given: Record<string, unknown>) => {
      const root = worktreePath(String(place));
      const agent = BUILDERS.find((one) => one === given.agent);
      if (!agent) throw new Problem('Agent này không dựng quy trình được.', 'This agent cannot build a flow.');
      const text = (value: unknown, most: number) => (typeof value === 'string' ? value.slice(0, most) : '');
      const now = given.flow === undefined ? undefined : checkFlow(given.flow);
      if (now && 'problem' in now) throw new Problem(`Sửa điều này trên bảng vẽ trước đã: ${now.problem.vi}`, `Put this right on the board first: ${now.problem.en}`);
      const draft = given.draft === undefined ? undefined : checkFlow(given.draft);
      const stop = new AbortController();
      builders.set(id, stop);
      try {
         const files = given.guides === true ? readGuides(root, (await git(root, 'ls-files', '-z')).split('\0')) : [];
         if (given.guides === true && !files.length) throw new Problem('Dự án này chưa có file hướng dẫn nào Flowie nhận ra, như AGENTS.md hay cấu hình CI. Hãy tả quy trình bằng lời.', 'This project has no guide Flowie knows, such as AGENTS.md or a CI file. Describe the flow in words.');
         const talk = Array.isArray(given.talk) ? given.talk.slice(-12).map((one) => text(one, 1000)) : [];
         return await propose({ agent, words: text(given.words, 4000), guides: given.guides === true, flow: now?.flow, draft: draft && 'flow' in draft ? draft.flow : undefined, talk, lang: given.lang === 'en' ? 'en' : 'vi', installed: await flowAgents() }, files, stop.signal);
      } finally {
         builders.delete(id);
      }
   };
   // The person gives a task to a flow: in the worktree of the chat that will lead it, in one that is there, or in a new one.
   // VI: Người dùng giao một task cho quy trình: trong worktree của chat sẽ dẫn nó, trong một worktree đã có, hoặc trong worktree mới.
   // From a room, a task gets a lead and a worktree of its own when those asked for are taken by another, as it may have waited for long.
   // VI: Từ một phòng, task có trưởng nhóm và worktree riêng khi thứ được yêu cầu đang bận việc khác, vì nó có thể đã chờ lâu.
   const startFlow = async (given: Record<string, unknown>, room = false) => {
      await flows.ready;
      const task = (given.task ?? {}) as { identifier?: string; title?: string };
      const asked = typeof given.chatId === 'string' ? chats.stateOf(given.chatId) : undefined;
      const taken = room && flows.busyAt(String(asked?.worktreeId ?? given.worktreeId ?? ''));
      const known = taken || (room && flows.leadBy(asked?.chatId)) ? undefined : asked;
      if (given.chatId && !known && !room) throw new Problem('Chat này không còn mở.', 'That chat is no longer open.');
      const from = String(asked?.worktreeId ?? given.worktreeId ?? '');
      if (!inWorktree(from)) throw new Problem('Quy trình chạy trong một dự án. Hãy chọn dự án trước.', 'A flow runs in a project. Choose one first.');
      const words = [task.identifier, task.title].filter(Boolean).join(': ').slice(0, 340);
      const place = (
         !known && (given.fresh === true || taken)
            ? await ask('worktree.create', [{ from, name: words.slice(0, 60), fresh: true }])
            : await ask('worktree.show', [from])
      ) as { id: string; path: string };
      const chatId = known ? String(given.chatId) : randomUUID();
      const agent = known?.agent ?? ((typeof given.agent === 'string' && isChatAgent(given.agent as AgentId) ? given.agent : 'claude') as AgentId);
      folders.set(place.id, place.path);
      const run = await flows.start({ flow: given.flow, task, worktreeId: place.id, lead: chatId, agent, desk: typeof given.desk === 'string' ? given.desk : from, queued: room ? String(given.queued) : undefined });
      if (!known) {
         const { model, effort, permissionMode } = given as ChatChange;
         openChat(chatId, place.id, agent, place.path, { ...(model && { model }), ...(effort && { effort }), ...(permissionMode && { permissionMode }) });
         event('ai:orch:open', { worktreeId: place.id, chatId, agent });
      }
      const card: ChatRecord = { kind: 'user', id: randomUUID(), text: words, at: Date.now(), ...(task.identifier && { task: task.identifier }) };
      await chats.notify(chatId, card, `${words}\n\n${flows.leadWords(run.id)}`, undefined, [], [], task.identifier);
      return run;
   };

   // A job that Flowie leads: in a worktree of its own, with the PM of its room for the chat its bots ask. No chat is opened for it.
   // VI: Một việc do Flowie dẫn: trong worktree riêng, và chat mà các bot hỏi là PM của phòng. Không mở chat nào cho nó.
   // `task` is the plan's, with the id it got on the yes (DTD-2441). VI: `task` là của kế hoạch, kèm mã nhận được khi người dùng đồng ý (DTD-2441).
   const startJob = async ({ agreed, flow, task, desk, queued }: { agreed: Pick<Agreed, 'plan' | 'consent'>; flow: Agreed['flow']; task: Agreed['plan']['task']; desk: string; queued: string }) => {
      await flows.ready;
      // The last chat of the PM, open or not: a job needs no PM at work. VI: Chat gần nhất của PM, đang mở hay không: việc không cần PM đang làm.
      const lead = pm.part(desk).pm.chatId;
      if (!lead) throw new Problem('Phòng này chưa có PM.', 'This room has no PM yet.');
      flows.mayLead({ ...agreed, flow }, desk);
      const place = (await ask('worktree.create', [{ from: desk, name: [task.identifier, task.title].filter(Boolean).join(': ').slice(0, 60), fresh: true }])) as { id: string; path: string; behind?: string };
      folders.set(place.id, place.path);
      const run = await flows.start({ flow, task, worktreeId: place.id, lead, desk, queued, agreed });
      // The remote did not answer in time (`create` in workspaces.ts). VI: Remote không trả lời kịp (`create` trong workspaces.ts).
      if (place.behind) pm.note(desk, { kind: 'note', job: run.id, words: { vi: `Chưa lấy được bản mới nhất của ${place.behind} từ remote, nên việc này bắt đầu từ bản đang có trên máy, có thể cũ hơn.`, en: `The newest ${place.behind} could not be fetched from the remote, so this job starts from what this computer has, which may be older.` } });
      return run;
   };
   // What the PM's half may ask of the jobs (flow-pm.ts), and the window and the PM's commands with it. VI: Những gì nửa phía PM được hỏi về các việc (flow-pm.ts), và qua đó là cửa sổ cùng các lệnh của PM.
   const jobsAt = (desk: string) => jobsOf(flows.views().filter((run) => deskAt(run.desk) === desk), rooms.waiting(desk));
   const jobSide: JobSide = {
      commands: async (desk, choice) => {
         await rooms.setCommands(desk, choice);
         flows.lowered(desk, deskAt);
      },
      facts: async (desk) => {
         await Promise.all([flows.ready, rooms.ready]);
         const [jobs, set] = [jobsAt(desk), rooms.teamOf(desk)];
         const { flows: known } = await shelf.of(projectOf(desk), 'vi', await flowAgents());
         return { most: rooms.mostOf(desk), ...(set.commands && { commands: set.commands }), team: teamOf(known, jobs, set), jobs, name: leadName(known) };
      },
      begin: async (desk, agreed, identifier) => {
         await Promise.all([flows.ready, rooms.ready]);
         const { plan, flow, consent } = agreed;
         if (!plan.job) throw new Problem('Kế hoạch chưa có mã việc.', 'The plan has no id for its job.');
         if (rooms.waiting(desk).some(({ id }) => id === plan.job) || flows.cameFrom(plan.job)) return;
         flows.mayLead(agreed, desk);
         await rooms.give(desk, { task: { ...plan.task, ...(identifier && { identifier }) }, flow, desk, worktreeId: desk, agreed: { plan, consent } });
      },
      named: async (desk, job, identifier) => {
         await rooms.ready;
         await rooms.named(desk, job, identifier);
         await flows.named(job, identifier);
      },
   };
   // The code each PM reads, and whether the branch it is from takes a direct push (DTD-2444). That is asked of the service now and then, and
   // nothing waits for it. VI: Code mà mỗi PM đọc, và nhánh gốc của nó có nhận lệnh đẩy thẳng không (DTD-2444). Điều sau thỉnh thoảng mới hỏi dịch vụ, và
   // VI: không gì phải chờ nó.
   const sources = new PmSources(join(home, 'pm-source'));
   const locks = new Map<string, { at: number; branch: string; locked?: Protection; unready?: Words }>();
   const lookAtLock = (repo: { id: string; path: string }, branch: string, again?: boolean) => {
      const last = locks.get(repo.id);
      if (!branch || (!again && last && last.branch === branch && Date.now() - last.at < 10 * 60_000)) return;
      const entry = { ...last, at: Date.now(), branch };
      locks.set(repo.id, entry);
      void protectionOf(repo.path, branch).then(({ locked, unready }) => {
         Object.assign(entry, { locked, unready });
         event('flow:changed');
      });
   };
   // The service each project is on, as its own git says: asked beside, so a plan names the person's merge also while its code is still being fetched.
   // VI: Dịch vụ của mỗi dự án, theo git của chính nó: hỏi song song, nên kế hoạch nói được bước người dùng gộp cả khi code còn đang được lấy về.
   const services = new Map<string, { at: number; on?: 'github' | 'azure' }>();
   const serviceOf = (desk: string) => {
      const id = projectOf(desk);
      const last = services.get(id);
      if (last && Date.now() - last.at < 10 * 60_000) return last.on;
      const entry: { at: number; on?: 'github' | 'azure' } = { at: Date.now(), on: last?.on };
      services.set(id, entry);
      void hostingKnown(worktreePath(desk)).then((on) => {
         // Not known is no answer. VI: Không biết thì không phải là câu trả lời.
         if (!on || (on === 'none' ? undefined : on) === entry.on) return;
         entry.on = on === 'none' ? undefined : on;
         event('flow:changed');
      });
      return entry.on;
   };
   const pruneSources = () => {
      const { repos } = savedWorkspace();
      if (repos) void sources.prune(repos.map(({ id }) => id));
   };
   pruneSources();
   // The standing PM of each project (DTD-2428). VI: PM cố định của mỗi dự án (DTD-2428).
   const pm: FlowPm = new FlowPm(join(home, 'flow-pm.json'), sealKey, new FlowLogs<RoomLine>(join(home, 'flow-pm-logs'), sealKey), {
      ...jobSide,
      team: async (desk) => (await rooms.ready, rooms.teamOf(desk)),
      // shortcut: Flowie's own flows are named in Vietnamese, as the daemon does not know the window's language; take it from `pm.open` when that is asked for.
      // VI: shortcut: quy trình có sẵn của Flowie mang tên tiếng Việt, vì daemon không biết ngôn ngữ của cửa sổ; khi cần thì lấy nó từ `pm.open`.
      flows: async (desk) => {
         const saved = await shelf.of(projectOf(desk), 'vi', await flowAgents());
         return { ...saved, flows: oneName(saved.flows) };
      },
      task: async (desk, identifier) => (await ask('task.read', [identifier, desk, true])) as TaskFacts | undefined,
      hosting: (desk) => hostingKnown(worktreePath(desk)),
      agents: () => flowAgents(),
      resets: (agent) => resetsOf(agent),
      deskOf: (place) => deskAt(place),
      // Asks first whatever the person's own default for new chats is. VI: Luôn hỏi trước, dù mặc định của người dùng cho chat mới là gì.
      open: (chatId, desk, agent, model, folder) => openChat(chatId, desk, agent, worktreePath(desk), { permissionMode: 'default', ...(model && { model }) }, folder),
      source: async (desk, again) => {
         const repo = gitRepos().find(({ id }) => id === projectOf(desk))!;
         const source = await sources.of(repo, again);
         if (source.why !== 'local') lookAtLock(repo, source.branch, again);
         return source;
      },
      copy: (desk) => {
         const repo = gitRepos().find(({ id }) => id === projectOf(desk));
         return repo && sources.copyOf(repo);
      },
      taskProject: async (desk) => flowieOf(desk),
      // The board a phone shows: every open task of the project this desk is linked to, read with the person's own connection. VI: Bảng mà điện thoại hiện: mọi task chưa xong của dự án mà bàn này liên kết, đọc bằng kết nối của chính người dùng.
      tasks: async (desk) => (await ask('task.list', [projectOf(desk), false])) as PhoneTasks,
      makeTask: async (desk, task, key) => (await ask('task.create', [projectOf(desk), task, key])) as string | { refused: { vi: string; en: string } },
      isOpen: (chatId) => !!chats.stateOf(chatId),
      wrote: (chatId) => turnOf(chatId).reply,
      send: (chatId, card, text, files) => chats.notify(chatId, card, text, undefined, [], files),
      close: (chatId) => chats.close(chatId),
      changed: () => event('flow:changed'),
      proposed: (desk, plan) => notices.plan(plan, deskAt(desk)),
   });
   // `desk` is a place as the window knows it. A job with a chat of its own takes none of these. VI: `desk` là một nơi theo cách cửa sổ gọi. Việc có chat riêng dẫn thì không nhận lệnh nào trong số này.
   const onJob = async (desk: string, id: string, what: 'pause' | 'resume' | 'first') => {
      await Promise.all([flows.ready, rooms.ready]);
      const job = jobsAt(desk).find((one) => one.id === id);
      if (!job) throw new Problem('Không có việc này.', 'There is no such job.');
      if (what === 'first') await rooms.first(desk, id);
      else if (what === 'resume') await rooms.resume(desk, id);
      else if (job.state === 'queue') throw new Problem('Việc này chưa bắt đầu nên không cần tạm dừng.', 'This job has not begun, so there is nothing to pause.');
      else await flows.pause(id, 'person');
      rooms.look();
   };
   orchestration.jobs = async (command, options, chatId) => {
      const desk = chatId && pm.deskOf(chatId);
      if (!desk) throw new Problem('Chỉ PM của một phòng dùng được lệnh này.', 'Only the PM of a room can use this command.');
      await Promise.all([flows.ready, rooms.ready]);
      const job = jobNamed(jobsAt(desk), options.id);
      const what = command.slice('job.'.length);
      if (what === 'tell') {
         const step = String(options.step ?? '');
         if (!job.steps.some(({ id }) => id === step)) throw new Problem('Không có bước này.', `Name the step with --step: ${job.steps.map(({ id }) => id).join(', ')}.`);
         if (pm.overtaken(desk, job.id, step)) throw new Problem('Người dùng vừa tự trả lời bot này.', 'Not sent: the person answered this bot directly while you worked, so its question is over. If you pass on something else, run the command again.');
         await flows.tell(job.id, step, options.text, 'pm');
         pm.answered(desk, job.id, step, options.text);
      } else if (what === 'ask') {
         return await flows.askPerson(job.id, String(options.step ?? ''), options.text, options.option, (line) => pm.asks(desk, line));
      } else if (what === 'pause' || what === 'resume' || what === 'first') await onJob(desk, job.id, what);
      const now = jobNamed(jobsAt(desk), job.id);
      return now.state === 'queue' ? `${now.task.identifier ?? now.id} waits in the queue, number ${now.place}${now.problem ? `: ${now.problem.en}` : ''}.` : `${now.paused ? 'This job is paused.\n' : ''}${flows.words(now.id)}`;
   };

   // A task given to a desk, by the person in the app or by a chat they asked (flow-ask.ts). VI: Một task giao cho bàn, do người dùng trong app hoặc do chat họ đã nhờ (flow-ask.ts).
   // `place` is a worktree or a desk: the task waits in the room of its project, and starts from the worktree in `wanted`, otherwise from `place`.
   // VI: `place` là một worktree hoặc một bàn: task chờ ở phòng của dự án, và bắt đầu từ worktree nêu trong `wanted`, không có thì từ `place`.
   const giveTask = (place: string, wanted: Record<string, unknown>) => {
      if (place !== DESK) worktreePath(place);
      const desk = deskAt(place);
      // The chat may be gone when its turn comes: another is opened as this one is. VI: Chat này có thể không còn khi tới lượt: chat khác được mở giống như nó.
      const chat = typeof wanted.chatId === 'string' ? chats.stateOf(wanted.chatId) : undefined;
      return rooms.give(desk, { worktreeId: place, ...(chat && { agent: chat.agent, permissionMode: chat.permissionMode, model: chat.model, effort: chat.effort }), ...wanted, desk });
   };
   // Only a Git project has a room. VI: Chỉ dự án Git mới có phòng.
   const roomAt = (desk: unknown) => {
      const id = projectOf(desk);
      if (!gitRepos().some((one) => one.id === id)) throw new Problem('Chỉ dự án Git mới có phòng PM.', 'Only a Git project has a room with a PM.');
      return deskAt(String(desk));
   };
   // The name of the PM and its bots come from the flows, so the rooms are read again. VI: Tên của PM và các bot lấy từ quy trình, nên các phòng được đọc lại.
   const saveFlows = async (place: unknown, given: unknown, rev: unknown, chosen?: unknown) => {
      const saved = await shelf.save(projectOf(place), given, rev, chosen);
      event('flow:changed');
      return saved;
   };
   const pmRooms = () => {
      const desks = [...new Set((savedWorkspace(), gitRepos()).map(({ id }) => deskOfRepo[id]).filter((desk) => desk !== undefined))];
      return Promise.all(desks.map(async (desk) => {
         // First, as it waits for the key that opens the books: before that, `part` would call every room new. VI: Đọc trước, vì nó chờ khoá mở các sổ: trước lúc đó `part` sẽ coi phòng nào cũng là mới.
         const { name, ...facts } = await jobSide.facts(desk);
         const part = pm.part(desk);
         const runs = part.pm.model ? undefined : modelSaid(part.pm.chatId ? chats.stateOf(part.pm.chatId) : undefined, part.pm.agent);
         const [{ locked, unready } = {}, on, flowie] = [locks.get(projectOf(desk)), serviceOf(desk), flowieOf(desk)?.name];
         return { desk, ...(flowie && { flowie }), ...(on && { on }), ...part, ...(part.source && { source: { ...part.source, ...(locked && { locked }), ...(unready && { unready }) } }), ...facts, pm: { ...part.pm, ...(name && { name }), ...(runs && { runs }) } };
      }));
   };
   const phoneRoom = roomCalls({ pm, flows, roomAt, jobsAt, onJob, logOf: async (job, after) => (await Promise.all([flows.ready, rooms.ready]), logs.read(job, after)) });
   // The project of Flowie a repository is linked to, on the server that is connected. VI: Dự án Flowie mà repository được liên kết, trên máy chủ đang kết nối.
   const flowieOf = (desk: string) => {
      const { repos = [], settings } = savedWorkspace();
      const link = repos.find(({ id }) => id === projectOf(desk))?.flowie;
      return link && link.address === settings?.flowie?.address && link.name ? { id: link.projectId, name: link.name } : undefined;
   };
   const gitRepos = () => (savedWorkspace().repos ?? []).filter(({ kind }) => kind !== 'folder');
   const flowAsk = new FlowAsk({
      chat: (chatId) => {
         const state = chats.stateOf(chatId);
         return state && { worktreeId: state.worktreeId, worker: orchestration.workers().some((worker) => worker.chatId === chatId) };
      },
      leads: (chatId) => !!flows.leadBy(chatId),
      hasGit: (place) => gitRepos().some(({ id }) => place.startsWith(`${id}::`)),
      flows: async (desk, lang) => (await shelf.of(projectOf(desk), lang, await flowAgents())).flows,
      title: async (desk, identifier) => ((await ask('task.read', [identifier, desk, true])) as TaskFacts | undefined)?.title,
      ask: async (chatId, { task, title, flow, desk }) => {
         const what = `for ${task}${title ? `: ${title}` : taskIdIn(task) ? ' (Flowie could not read its title)' : ''}`;
         if (!desk) {
            // For a phone, which is told of the desks in use only: one worktree for each Git project, listed as the window lists them. Without
            // it, and on an older phone, the words of the title are all it shows. VI: Cho điện thoại, vốn chỉ biết các bàn đang dùng: mỗi dự án Git một
            // VI: worktree, liệt kê như cửa sổ liệt kê. Thiếu nó, và trên điện thoại cũ, thì chỉ có chữ của tiêu đề được hiện.
            const trees = (await ask('worktree.list', []).catch(() => undefined)) as { id: string }[] | undefined;
            const projects = trees && gitRepos().flatMap(({ id, displayName }) => trees.filter((one) => one.id.startsWith(`${id}::`)).slice(0, 1).map((one) => ({ id: one.id, name: displayName })));
            return chats.askPerson(chatId, { toolName: FLOW_TOOL, input: { task, title, flow, projects }, title: `Run ${flow ? `the flow “${flow}”` : 'a flow'} ${what}? Choose its project in Flowie on the computer.` });
         }
         const { name } = (await ask('worktree.show', [desk])) as { name: string };
         return chats.askPerson(chatId, { toolName: FLOW_TOOL, input: { task, title, flow, desk: name }, title: `Run the flow “${flow}” in ${name} ${what}?` });
      },
      give: async (desk, { place, chatId, ...given }) => {
         const like = place ? chats.stateOf(chatId) : undefined;
         const done = await giveTask(desk, place ? { ...given, worktreeId: place, fresh: true, ...(like && { agent: like.agent, permissionMode: like.permissionMode, model: like.model, effort: like.effort }) } : { ...given, chatId });
         event('ai:flow:given', { desk, runId: done.run?.id });
         return done;
      },
      room: (place) => rooms.views().find((room) => room.desk === deskAt(place)),
   });

   // Every way the person's own words reach a chat. VI: Mọi đường mà lời của chính người dùng tới một chat.
   const personSent = (chatId: string, text: string, files: boolean, task?: string) => {
      flowAsk.sent(chatId, text, files, task);
      if (!isWorker(chatId)) chats.wrote(chatId);
   };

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
      // A group chat of an older version becomes a chat the first time it is opened. VI: Group chat của bản cũ thành một chat khi được mở lần đầu.
      // Its agent works in the home folder; in a project's tab the chat says so. VI: Agent của nó làm việc trong thư mục nhà; ở tab của một dự án thì chat nói rõ điều đó.
      const talk = fresh ? oldTalk(home, chatId) : undefined;
      if (talk) folders.set(DESK, homedir());
      const snapshot = talk ? chats.adopt(chatId, DESK, talk.agent, undefined, talk.records, talk.note, false, worktreeId === DESK ? undefined : homedir()) : chats.open(chatId, worktreeId, agent);
      if (fresh) setImmediate(() => orchestration.chatOpened(chatId));
      return snapshot;
   };

   // The terminals of a worktree, and then what was known of their agents. VI: Các terminal của một worktree, rồi tới những gì đã biết về agent của chúng.
   const endTerminals = async (worktreeId: string) => {
      const inside = ptys.running(worktreeId);
      await ptys.killWorktree(worktreeId);
      for (const { id } of inside) agents.forget(id);
   };

   // The methods a client may call, and nothing else. VI: Các method client được gọi, ngoài ra không gì khác.
   const methods: Record<string, (...args: any[]) => unknown> = {
      // A terminal that was still starting when its worktree got reserved is stopped again at once.
      // VI: Terminal còn đang mở khi worktree của nó bị giữ chỗ thì bị dừng lại ngay.
      'pty.spawn': async (options) => {
         notRemoving(options?.worktreeId);
         const place = String(options?.worktreeId);
         starting.set(place, (starting.get(place) ?? 0) + 1);
         const opened = await ptys
            .spawn(options)
            .finally(() => (starting.get(place) === 1 ? starting.delete(place) : starting.set(place, starting.get(place)! - 1)));
         if (removing.has(place)) {
            await ptys.kill(opened.id);
            notRemoving(options?.worktreeId);
         }
         return opened;
      },
      'pty.write': (id, data) => ptys.write(id, data),
      'pty.resize': (id, cols, rows) => ptys.resize(id, cols, rows),
      'pty.takeBack': (id) => ptys.takeBack(String(id)),
      'pty.read': (id, count) => ptys.read(id, count),
      // Its agent is followed until it has ended: one that does not stop goes on. VI: Agent của nó được theo dõi tới khi đã dừng: terminal không dừng được thì vẫn chạy tiếp.
      'pty.kill': async (id) => {
         await ptys.kill(id);
         agents.forget(String(id));
      },
      // A terminal that goes on in another worktree, so removing the one it left does not end it.
      // VI: Terminal chạy tiếp ở worktree khác, để việc xoá worktree cũ không dừng nó.
      'pty.move': (ptyId, worktreeId) => {
         const from = ptys.list().find(({ id }) => id === ptyId)?.worktreeId;
         notRemoving(from);
         notRemoving(worktreeId);
         if (!from || !ptys.move(String(ptyId), String(worktreeId))) {
            throw new Problem('Terminal này không chuyển đi được vì nó đã dừng.', 'This terminal cannot move because it has ended.');
         }
         agents.move(String(ptyId), String(worktreeId));
      },
      // Every terminal agent's state, for a window that opens. VI: Trạng thái mọi agent terminal, cho cửa sổ vừa mở.
      'pty.agents': () => agents.list(),
      'pty.dropTask': (id) => agents.dropTask(String(id)),
      // Which process belongs to which terminal or chat (processes.ts). VI: Tiến trình nào thuộc terminal hay chat nào (processes.ts).
      'sessions.processes': () => sessionRoots(),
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
         if (moves.movingIn(id)) throw new Problem('Một chat đang chuyển tới hoặc rời worktree này. Hãy thử lại sau giây lát.', 'A chat is moving to or from this worktree. Try again in a moment.');
         orchestration.beforeKill(id, typeof ticket === 'string' ? ticket : undefined);
         if (idleOnly === true && busyIn(id)) {
            throw new Problem('Worktree này vừa có worker chạy.', 'A worker runs in this worktree.');
         }
         removing.add(id);
         try {
            orchestration.endWorktree(id);
            chats.closeWorktree(id);
            await endTerminals(id);
            // Agents need a moment to let go of the folder. VI: Agent cần một chút để buông thư mục.
            await new Promise((resolve) => setTimeout(resolve, 500));
         } catch (error) {
            removing.delete(id);
            throw error;
         }
      },
      // After a worktree was removed, when Settings › Agents deletes its chats too. VI: Sau khi xóa worktree, khi Settings › Agent xóa cả chat của nó.
      'chat.forgetWorktree': (worktreeId) => {
         if (typeof worktreeId !== 'string' || !worktreeId || !agentsSettings().deleteChats) return;
         for (const chatId of chats.forgetWorktree(worktreeId)) rmSync(join(home, 'ai-attachments', chatId), { recursive: true, force: true });
      },
      'worktree.release': (worktreeId) => void removing.delete(String(worktreeId)),
      'pty.killWorktree': async (worktreeId, ticket) => {
         if (typeof worktreeId !== 'string' || !worktreeId) {
            throw new Problem('Không có worktree này.', 'There is no such worktree.');
         }
         orchestration.beforeKill(String(worktreeId), typeof ticket === 'string' ? ticket : undefined);
         orchestration.endWorktree(String(worktreeId));
         chats.closeWorktree(worktreeId);
         await endTerminals(worktreeId);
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
      // The fourth value is always empty: a daemon of 0.41.0 reads a list there. VI: Giá trị thứ tư luôn rỗng: daemon của 0.41.0 đọc một danh sách ở đó.
      'chat.message': (chatId, text, attachments, _mentions, now, task) => {
         browser.messaged(String(chatId));
         // Written in the PM's own chat, with no card on the screen: it goes to the PM and is never a yes. VI: Viết thẳng trong chat của PM, không kèm thẻ đang hiện: tin tới PM và không bao giờ là lời đồng ý.
         const room = pm.roomOf(String(chatId));
         if (room) return pm.send(room, String(text ?? ''), Array.isArray(attachments) ? attachments : []);
         notRemoving(chats.stateOf(String(chatId))?.worktreeId);
         personSent(String(chatId), String(text ?? ''), Array.isArray(attachments) && attachments.length > 0, task ? String(task) : undefined);
         return chats.message(chatId, text, Array.isArray(attachments) ? attachments : [], now === true, task ? String(task) : undefined);
      },
      // A chat goes on in another worktree (chat-move.ts). VI: Chat làm tiếp ở worktree khác (chat-move.ts).
      'chat.moveLook': (chatId) => moves.look(String(chatId)),
      'chat.move': (chatId, given, now) => {
         if (pm.deskOf(String(chatId))) throw new Problem('Chat của PM ở lại với dự án của nó.', 'The chat of the PM stays with its project.');
         const { to, keep, files, seen, message, made } = (given ?? {}) as Record<string, unknown>;
         const { branch, at, from } = (made ?? {}) as Record<string, unknown>;
         if (typeof to !== 'string' || (keep !== 'take' && keep !== 'commit' && keep !== 'leave')) throw new Problem('Yêu cầu chuyển chat không hợp lệ.', 'This request to move the chat is not valid.');
         return moves.move(String(chatId), { to, keep, files: Array.isArray(files) ? files.map(String) : [], ...(Array.isArray(seen) && { seen: seen.map(String) }), ...(typeof message === 'string' && { message: message.slice(0, 5000) }), ...(typeof branch === 'string' && typeof at === 'string' && typeof from === 'string' && { made: { branch, at, from } }) }, now === true);
      },
      'chat.moveCancel': (chatId) => moves.cancel(String(chatId)),
      'chat.moveUndo': (chatId) => moves.undo(String(chatId)),
      'chat.moveRetry': (chatId) => moves.retry(String(chatId)),
      'chat.tasks': (chatIds) => chats.tasksOf(chatIds),
      'chat.dropTask': (chatId, worktreeId, agent, task) => {
         openTab(chatId, worktreeId, agent);
         chats.dropTask(String(chatId), String(task));
      },
      'chat.unqueue': (chatId, id, sendNow) => chats.unqueue(chatId, id, sendNow),
      'chat.answer': (chatId, approvalId, answer) => chats.answer(chatId, approvalId, answer),
      'chat.stop': (chatId) => chats.stop(chatId),
      'browser.access': () => browser.list(),
      'browser.stop': (chatId) => browser.stop(String(chatId)),
      'chat.configure': (chatId, change) => {
         // The PM may only read, whoever asks for more. VI: PM chỉ được đọc, dù ai xin thêm quyền.
         const room = pm.deskOf(String(chatId));
         if (room) {
            if (!change?.agent && !change?.model) throw new Problem('PM chỉ được đọc; ở đây chỉ đổi được agent và model của nó.', 'The PM may only read; only its agent and model can be changed here.');
            return pm.choose(room, change.agent ?? pm.part(room).pm.agent, change.model);
         }
         const before = chats.stateOf(chatId)?.permissionMode;
         const done = chats.configure(chatId, change);
         orchestration.modeChanged(chatId, before);
         return done;
      },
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
            // What it prints for the agent, if anything. VI: Những gì nó in ra cho agent, nếu có.
            const place = options?.agent === 'claude' ? agents.placeOf(caller.ptyId, 'claude') : undefined;
            return (place && notes.claude(place, options.payload ?? {}, options.askedAt)) || heard;
         }
         // The PM plans and tells; whatever starts, sends or allows something is not its to run. VI: PM lập kế hoạch và báo lại; lệnh nào bắt đầu, gửi đi hay cho phép điều gì thì không phải của nó.
         if (pm.deskOf(caller.chatId) && !/^(room|task|plan|job|skills)\./.test(String(command))) throw new Problem('PM không dùng được lệnh này.', 'The PM of a room cannot run this command. Propose a plan instead: flowie plan propose.');
         if (/^automations\./.test(String(command))) return automations.command(String(command), options ?? {}, startOfCaller(caller));
         if (/^theme\./.test(String(command))) return themes.run(String(command), options ?? {});
         if (/^(room|task|plan)\./.test(String(command))) return pm.command(String(command), options ?? {}, caller.chatId);
         if (command === 'run.start') return flowAsk.start(options ?? {}, caller.chatId);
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
      // The models each agent offers, for the dialogs that start one. VI: Các model mỗi agent có, cho các hộp thoại mở agent.
      'agents.models': async (agent) => (await chats.models(agent)).map((one) => ({ ...one, tiers: tiersOf(one.agent, one.models, tiers()) })),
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
      'mobile.allowPush': (on) => {
         const status = mobile!.allowPush(on === true);
         // The phones show or hide their button. VI: Các điện thoại hiện hoặc ẩn nút của mình.
         mobile!.event('mobile:changed', []);
         return status;
      },
      'mobile.allowDeploy': (on) => {
         const status = mobile!.allowDeploy(on === true);
         mobile!.event('mobile:changed', []);
         return status;
      },
      'mobile.allowStop': (on) => mobile!.allowStop(on === true),
      // The person in the app acts for a chat or terminal: the same commands its agent would run with `flowie`, so the limits on
      // depth and access hold. Only the app can call this; an agent proves who it is (`verified`).
      // VI: Người dùng trong app làm thay một chat hay terminal: đúng các lệnh mà agent của nó chạy bằng `flowie`, nên giới hạn độ
      // VI: sâu và quyền vẫn giữ. Chỉ app gọi được; agent thì phải chứng minh mình là ai (`verified`).
      'orch.person': asPerson,
      // Runs of flows. Only the app and paired phones reach these, never `flowie` (see `call`): an answer here is the person's.
      // VI: Các lần chạy quy trình. Chỉ app và điện thoại đã ghép gọi được, không bao giờ là `flowie` (xem `call`): câu trả lời ở đây là của người dùng.
      'flow.list': async (lang, place) => {
         const [language, installed] = [lang === 'en' ? ('en' as const) : ('vi' as const), await flowAgents()];
         return place ? (await shelf.of(projectOf(place), language, installed)).flows : sampleFlows(language, installed);
      },
      // The person's notes (memory.ts). Only the app's window reaches these: `flowie` has `orch.run` alone (see `call`), and a phone its own list
      // (mobile/server.ts). `book`: 'soul', or a worktree of the project.
      // VI: Sổ nhớ của người dùng (memory.ts). Chỉ cửa sổ app gọi được: `flowie` chỉ có `orch.run` (xem `call`), còn điện thoại có danh sách riêng
      // VI: (mobile/server.ts). `book`: 'soul', hoặc một worktree của dự án.
      'memory.read': (book) => memory.book(bookAsked(book)),
      'memory.add': (book, text, chat) => noted(memory.add(bookAsked(book), String(text ?? ''), typeof chat === 'string' ? chat : undefined)),
      'memory.edit': (book, id, text) => noted(memory.edit(bookAsked(book), String(id), String(text ?? ''))),
      'memory.remove': (book, id) => noted(memory.remove(bookAsked(book), String(id))),
      'memory.suggestions': () => suggestions.list(),
      'memory.accept': (id, given) => noted(suggestions.accept(String(id), given ?? {})),
      'memory.dismiss': (id) => suggestions.dismiss(String(id)),
      'flow.saved': async (place, lang) => shelf.of(projectOf(place), lang === 'en' ? 'en' : 'vi', await flowAgents()),
      'flow.save': (place, given, rev, pm) => saveFlows(place, given, rev, pm),
      'flow.build': (id, place, given) => buildFlow(String(id), place, (given ?? {}) as Record<string, unknown>),
      'flow.stopBuild': (id) => builders.get(String(id))?.abort(),
      'flow.runs': () => flows.views(),
      'flow.start': (given) => startFlow((given ?? {}) as Record<string, unknown>),
      'flow.answer': (runId, askId, option, commit, words) => flows.answer(String(runId), String(askId), String(option), typeof commit === 'string' ? commit : undefined, undefined, typeof words === 'string' ? words.slice(0, 6000) : ''),
      'flow.changes': (runId) => flows.changes(String(runId)),
      'flow.stop': (runId) => flows.stop(String(runId)),
      // Only the window: a phone is not shown a bot's command here. VI: Chỉ cửa sổ: điện thoại không được xem lệnh của bot ở đây.
      'flow.running': (runId) => flows.running(String(runId)),
      'flow.unstick': (runId, step, command) => flows.unstick(String(runId), String(step), String(command)),
      'flow.tell': (runId, step, text) => flows.tell(String(runId), String(step), text),
      'flow.untell': (runId, id) => flows.untell(String(runId), String(id)),
      'flow.forget': async (runId) => {
         await flows.ready;
         // The room keeps a task for longer than its run is kept. VI: Phòng giữ task lâu hơn lần chạy của nó.
         const kept = flows.views().some(({ id }) => id === runId);
         if (kept) await flows.forget(String(runId));
         if (!rooms.forget(String(runId)) && !kept) throw new Problem('Không có task này.', 'There is no such task.');
      },
      'flow.rooms': () => rooms.views(),
      'flow.log': async (runId, after) => (await flows.ready, logs.read(String(runId), Number(after) || 0)),
      'flow.give': (desk, given) => giveTask(String(desk), (given ?? {}) as Record<string, unknown>),
      'flow.next': (desk) => rooms.next(deskAt(String(desk))),
      'flow.unqueue': (desk, id) => rooms.remove(deskAt(String(desk)), String(id)),
      'flow.most': (desk, most) => (desk === DESK || worktreePath(String(desk)), rooms.setMost(deskAt(String(desk)), Number(most))),
      // The PM's part of the room (ai/flow-plan.ts, PM_CALLS). Only the window reaches these, never `flowie`: a yes here is the person's.
      // VI: Phần của PM trong phòng (ai/flow-plan.ts, PM_CALLS). Chỉ cửa sổ gọi được, không bao giờ là `flowie`: lời đồng ý ở đây là của người dùng.
      'pm.open': (desk) => pm.open(roomAt(desk)),
      'pm.send': (desk, text, files, shown, commands) => {
         const room = roomAt(desk);
         const given = (Array.isArray(files) ? files : []).map((path) => ({ path, name: basename(String(path)).replace(/^[\da-f]{8}-/, '') }));
         const kept = attached.check(given, 'pm').map((one) => ({ ...one, mime: imageTypeOf(readFileSync(one.path)) ?? 'application/octet-stream' }));
         return pm.send(room, String(text ?? '').slice(0, 100_000), kept, shown, commands ?? undefined);
      },
      'pm.choose': (desk, agent, model) => pm.choose(roomAt(desk), agent, model),
      'pm.agree': (desk, shown, commands) => pm.agree(roomAt(desk), shown, commands ?? undefined),
      'pm.drop': (desk, plan) => pm.drop(roomAt(desk), String(plan)),
      'pm.pick': async (desk, job, card, index) => {
         const room = roomAt(desk);
         await flows.ready;
         if (!jobsAt(room).some(({ id }) => id === job)) throw new Problem('Không có việc này.', 'There is no such job.');
         await flows.press(String(job), String(card), Number(index), (text, about, step) => pm.send(room, text, [], undefined, undefined, undefined, { id: String(card), about, of: `${String(job)} ${step}` }));
      },
      'pm.newTask': (desk, plan, on) => pm.newTask(roomAt(desk), String(plan), on === true),
      'pm.source': async (desk) => void (await pm.look(roomAt(desk), true)),
      'pm.log': (desk, after) => pm.log(roomAt(desk), Number(after) || 0),
      // The room of a project's PM: only the window calls these (PM_CALLS in ai/flow-plan.ts). VI: Phòng PM của một dự án: chỉ cửa sổ gọi được (PM_CALLS trong ai/flow-plan.ts).
      'pm.rooms': () => pmRooms(),
      'pm.team': async (desk, role, set) => {
         await rooms.setRole(roomAt(desk), String(role), set);
         flows.lowered(roomAt(desk), deskAt);
         pm.refit(roomAt(desk));
      },
      'pm.commands': async (desk, choice) => {
         await jobSide.commands(roomAt(desk), choice);
         pm.refit(roomAt(desk));
      },
      'pm.pause': (desk, job) => onJob(roomAt(desk), String(job), 'pause'),
      'pm.resume': (desk, job) => onJob(roomAt(desk), String(job), 'resume'),
      'pm.first': (desk, job) => onJob(roomAt(desk), String(job), 'first'),
      'pm.merge': async (desk, job, ask, commit) => {
         await Promise.all([flows.ready, rooms.ready]);
         if (!jobsAt(roomAt(desk)).some(({ id }) => id === job)) throw new Problem('Không có việc này.', 'There is no such job.');
         await flows.merge(String(job), String(ask), String(commit));
         void flows.tick();
      },
      'pm.mergeHere': async (desk, job, commit) => {
         await Promise.all([flows.ready, rooms.ready]);
         if (!jobsAt(roomAt(desk)).some(({ id }) => id === job)) throw new Problem('Không có việc này.', 'There is no such job.');
         await flows.mergeHere(String(job), String(commit));
      },
      'pm.redoHere': async (desk, job, commit) => {
         await Promise.all([flows.ready, rooms.ready]);
         if (!jobsAt(roomAt(desk)).some(({ id }) => id === job)) throw new Problem('Không có việc này.', 'There is no such job.');
         await flows.redoHere(String(job), String(commit));
         rooms.look();
      },
      'orch.workers': () => orchestration.shown(),
      'orch.prepared': (worktreeId, setup) => orchestration.prepared(String(worktreeId), setup as Setup),
      'orch.forgetWorktree': (worktreeId) => orchestration.forgetWorktree(worktreeId),
      'worktree.busy': (ids) => (Array.isArray(ids) ? ids.filter((id) => typeof id === 'string' && busyIn(id)) : []),
      state,
      'quit': () => void quit(),
   };

   function asPerson(command: unknown, options: unknown, coordinator: unknown) {
      const [, kind, id] = /^(chat|pty):(.+)$/.exec(String(coordinator)) ?? [];
      const worktreeId = kind === 'chat' ? chats.stateOf(id!)?.worktreeId : ptys.list().find((one) => one.id === id)?.worktreeId;
      if (!kind || !['worker.start', 'worker.stop', 'worker.seen', 'send'].includes(String(command)) || (command === 'worker.start' && !worktreeId)) {
         throw new Problem('Chat hay terminal này không còn mở.', 'That chat or terminal is no longer open.');
      }
      return orchestration.run(String(command), (options ?? {}) as Record<string, unknown>, { [kind === 'chat' ? 'chatId' : 'ptyId']: id, worktreeId, person: true });
   }

   // What a phone sees first: each worktree with open tabs, its chats and terminals and their state,
   // read from what the app saved, so it works while the app is closed.
   // VI: Điều điện thoại thấy đầu tiên: mỗi worktree có tab đang mở, các chat và terminal cùng trạng thái, đọc
   // VI: từ những gì app đã lưu, nên vẫn chạy khi app đóng.
   type Saved = {
      repos?: { id: string; displayName: string; path: string; project?: string; kind?: string; flowie?: { address: string; projectId: string; name?: string }; worktreeBaseRef?: string }[];
      session?: Partial<WorkspaceSession>;
      worktreeMeta?: Record<string, { lastActivityAt?: number }>;
      settings?: { usage?: Partial<Record<string, boolean>>; defaultAgent?: string | null; flowie?: { address: string } };
   };
   function savedWorkspace(): Saved {
      try {
         const saved = JSON.parse(readFileSync(join(home, 'ai-workspace.json'), 'utf8')) as Saved;
         deskOfRepo = desksOfRepos(saved.repos ?? []);
         lastSaved = { ...saved, session: saved.session && withoutBots(home, saved.session) };
      } catch (cause) {
         const { code, name } = cause as NodeJS.ErrnoException;
         const kind = code ?? name;
         // No file yet is no failure. VI: Chưa có file thì không phải lỗi.
         if (unread.has(kind) || !existsSync(join(home, 'ai-workspace.json'))) return lastSaved;
         unread.add(kind);
         console.error('[daemon] the saved workspace cannot be read:', cause);
         recordCrash(home, 'sessions', app.getVersion(), { cause });
      }
      return lastSaved;
   };
   // One reading serves every phone that asks meanwhile, as it takes Windows a second or two. Without a window there is no row for the app.
   // VI: Một lần đọc phục vụ mọi điện thoại hỏi trong lúc đó, vì Windows mất một hai giây. Không có cửa sổ thì không có dòng của app.
   let reading: Promise<ProcessList> | undefined;
   const sessionRoots = (): Sessions => ({ daemon: process.pid, roots: [...ptys.roots(), ...chats.roots()] });
   const programs = () => (reading ??= ask('app.pid', []).then(Number, () => -1).then((app) => listProcesses(sessionRoots(), app)).finally(() => (reading = undefined)));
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
   const moves = new ChatMoves(join(home, 'ai-moves'), {
      chats,
      folderOf: (worktreeId) => (worktreeId.includes('::') ? worktreePath(worktreeId) : undefined),
      placeFor: async (worktreeId) => {
         notRemoving(worktreeId);
         const path = worktreePath(worktreeId);
         await needFolder(path);
         if (!(await listWorktrees(path)).some((one) => samePath(one.path, path))) throw new Problem('Không có worktree này.', 'There is no such worktree.');
         folders.set(worktreeId, path);
         return path;
      },
      holds: (chatId) => {
         if (removing.has(chats.stateOf(chatId)?.worktreeId ?? '')) return new Problem('Worktree của chat này đang được xoá.', 'This chat’s worktree is being deleted.');
         const worker = orchestration.workers().find((one) => one.chatId === chatId);
         if (worker && (worker.status === 'running' || flows.has(worker.id))) return new Problem('Chat này là worker đang làm việc cho chat khác, nên chưa chuyển được.', 'This chat is a worker at work for another chat, so it cannot move now.');
         if (flows.leadBy(chatId)) return new Problem('Chat này đang dẫn một quy trình, nên chưa chuyển được. Hãy chờ quy trình xong hoặc dừng nó.', 'This chat leads a flow, so it cannot move now. Wait for the flow to end, or stop it.');
         if (orchestration.awaits(chatId)) return new Problem('Chat này có worker đang chạy, nên chưa chuyển được. Hãy chờ worker xong hoặc dừng worker.', 'This chat has workers running, so it cannot move now. Wait for them to finish, or stop them.');
         return undefined;
      },
      placed: (chatId, worktreeId) => orchestration.placed(chatId, worktreeId),
      moved: (worktreeIds) => {
         for (const worktreeId of worktreeIds) void pulls.again(worktreeId);
         changed();
      },
   });
   const movesReady = moves.recover();
   const closedByPhone = new Set<string>();
   // Folders deleted since their worktree was last open. A phone asks for its home again when one is found gone.
   // VI: Các thư mục đã bị xoá kể từ lần cuối worktree của chúng được mở. Điện thoại hỏi lại trang chính khi phát hiện thư mục đã mất.
   const gone = new GoneFolders(() => mobile?.event('mobile:changed', []));
   const pathOf = (worktreeId: string) => worktreeId.slice(worktreeId.indexOf('::') + 2);
   // `desks` is for a phone that knows them (protocol.ts): every kind of tab but Workers and Tasks, which it does not know, and the tiles of each desk.
   // VI: `desks` dành cho điện thoại hiểu chúng (protocol.ts): mọi loại tab trừ Workers và Tasks, loại nó không biết, và các ô của từng bàn.
   // The main worktree of every project is there also when nothing is open in it, as new work goes there by default (DTD-2400). `projects` is
   // for a phone that groups by project: it is told of such a folder that is gone too, which another phone would offer as a place to work.
   // VI: Worktree chính của mọi dự án luôn có mặt, cả khi không mở gì ở đó, vì việc mới mặc định làm ở đó (DTD-2400). `projects` dành cho điện thoại
   // VI: gom theo dự án: nó được biết cả khi thư mục đó đã mất, còn điện thoại khác thì sẽ mời làm việc ở đó.
   // A chat that moved stands where it works now, though the window has not said so yet or is closed (DTD-2403). Of one not open here only its
   // journal knows; those are read before a phone gets its home. VI: Chat đã chuyển thì đứng ở nơi nó đang làm, dù cửa sổ chưa kịp báo hoặc đang đóng
   // VI: (DTD-2403). Chat chưa mở ở đây thì chỉ journal của nó biết; các journal đó được đọc trước khi điện thoại nhận trang chính.
   const tabsOf = ({ repos = [], session }: Saved) => {
      const placed: WorkspaceSession['tabsByWorktree'] = {};
      for (const [saved, tabs] of Object.entries(session?.tabsByWorktree ?? {})) {
         placed[saved] ??= [];
         for (const tab of tabs) {
            const now = tab.chatId && saved !== DESK ? (chats.stateOf(tab.chatId)?.worktreeId ?? resting[tab.chatId]) : undefined;
            (placed[now && repos.some(({ id }) => id === now.split('::')[0]) ? now : saved] ??= []).push(tab);
         }
      }
      return placed;
   };
   const placesOf = (saved: Saved) => [...new Set([...Object.keys(tabsOf(saved)), ...(saved.repos ?? []).map(({ id, path }) => `${id}::${path}`)])];
   const lookAtPlaces = async () => {
      const saved = savedWorkspace();
      const closed = Object.values(saved.session?.tabsByWorktree ?? {}).flatMap((tabs) => tabs.flatMap(({ chatId }) => (chatId && !(chatId in resting) && !chats.stateOf(chatId) ? [chatId] : [])));
      Object.assign(resting, await placesOfChats(closed.map((id) => ({ id, file: join(home, 'ai-chats', `${id}.json`) }))));
      await gone.look(placesOf(saved).filter((id) => id !== DESK).map(pathOf));
   };
   const overview = (desks = false, projects = false): OverviewWorktree[] => {
      const saved = savedWorkspace();
      const live = new Map(ptys.list().map((pty) => [pty.id, pty]));
      const ptyIds = saved.session?.ptyIdByTabId ?? {};
      const placed = tabsOf(saved);
      return placesOf(saved).flatMap((worktreeId) => {
         const tabs = placed[worktreeId] ?? [];
         const desk = worktreeId === DESK;
         const repo = desk ? undefined : (saved.repos ?? []).find(({ id }) => id === worktreeId.split('::')[0]);
         const open = tabs.filter((tab) => !closedByPhone.has(tab.id) && tab.contentType !== 'workers' && tab.contentType !== 'flow' && tab.contentType !== 'tasks' && tab.contentType !== 'people' && (!desk || desks || tab.contentType === 'terminal' || tab.contentType === 'agent-session'));
         const lost = !desk && gone.has(pathOf(worktreeId));
         if (desk ? !open.length : !repo || (!open.length && lost && !(projects && worktreeId === `${repo.id}::${repo.path}`))) return [];
         return [
            {
               id: worktreeId,
               name: repo ? basename(worktreeId.slice(repo.id.length + 2)) : 'Desk',
               repo: repo?.displayName ?? 'Desk',
               ...(desks && tilesOf(saved.session?.desks, deskAt(worktreeId), worktreeId, open)),
               ...(lost && { gone: true as const }),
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
                           ...(desks && { last: lastSaid(tab.chatId), ended: lastEnd(tab.chatId)?.at }),
                        },
                     ];
                  }
                  if (tab.contentType !== 'terminal') {
                     if (!desks || tab.contentType === 'agent-session' || tab.contentType === 'workers' || tab.contentType === 'flow' || tab.contentType === 'tasks' || tab.contentType === 'people') return [];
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

   const lastEnd = (chatId: string) => (chats.stateOf(chatId) && chats.recordsOf(chatId).findLast((one) => one.kind === 'turn')) || undefined;

   // The name a phone shows for a chat's place: a worktree's folder, or the home folder for the shared desk.
   // VI: Tên điện thoại hiện cho nơi của chat: thư mục worktree, hoặc thư mục nhà với Bàn chung.
   const placeOf = (worktreeId: string) => {
      if (worktreeId === DESK) return '~';
      return basename(worktreeId.split('::').slice(1).join('::')) || worktreeId;
   };
   // Turns that ended lately, newest first, for the phone's Activity.
   // VI: Các lượt vừa kết thúc, mới nhất trước, cho Activity của điện thoại.
   const results: ResultItem[] = [];
   function noteResult(chatId: string, since?: number) {
      const state = chats.stateOf(chatId);
      if (!state) return;
      const end = lastReply(chats.recordsOf(chatId));
      // An agent that chose to stay silent leaves no result and no notice, unless the turn failed.
      // VI: Agent chọn im lặng thì không có kết quả và không có thông báo, trừ khi lượt bị lỗi.
      if (end.quiet && !end.failed && state.status !== 'failed') return;
      // Whatever a bot of the PM needs comes as a question of its job, so its turns are not told one by one. VI: Thứ bot của PM cần đều tới dưới dạng câu hỏi của việc, nên không báo từng lượt của nó.
      if (flows.worksFor(chatId)) return;
      const room = pm.roomOf(chatId);
      const item: ResultItem = {
         chatId,
         ...(room && { room: deskAt(room) }),
         worktreeId: state.worktreeId,
         worktree: placeOf(state.worktreeId),
         agent: state.agent,
         failed: end.failed || state.status === 'failed',
         text: (end.failed ? end.error || 'The turn failed.' : end.reply).replace(/\s+/g, ' ').trim().slice(0, 240),
         at: Date.now(),
      };
      if (!notices.result(item, since)) item.told = true;
      // The coordinator reports for its workers. VI: Agent điều phối báo thay cho worker của nó.
      if (orchestration.workers().some((worker) => worker.chatId === chatId)) return;
      results.unshift(item);
      results.splice(50);
      mobile?.event('mobile:result', [item]);
   }
   // Every request waiting for the person, in any open chat or terminal. VI: Mọi yêu cầu đang chờ người dùng, trong mọi chat hay terminal đang mở.
   const needs = () => {
      const found: Extract<NeedItem, { kind: 'approval' | 'terminal' }>[] = [];
      for (const chatId of chats.openIds()) {
         const state = chats.stateOf(chatId);
         if (!state) continue;
         const records = chats.recordsOf(chatId);
         const asking = [...records].reverse().find((record) => record.kind === 'approval' && record.state === 'pending');
         if (asking?.kind !== 'approval') continue;
         const input = asking.input as Record<string, unknown>;
         const why = whyOf(asking, state.agent, state.worktreeId);
         found.push({
            kind: 'approval',
            chatId,
            worktreeId: state.worktreeId,
            worktree: placeOf(state.worktreeId),
            agent: state.agent,
            approvalId: asking.id,
            tool: asking.toolName,
            detail: String(input.command ?? input.file_path ?? input.plan ?? asking.title ?? '').slice(0, 400),
            ...(why && { why }),
            ...(asking.toolName === FLOW_TOOL && input.projects ? { choose: true as const } : {}),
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
      // Without the folder this ends and the daemon stays, as sessions may be running. VI: Mất thư mục thì thôi theo dõi, còn daemon ở lại vì có thể có phiên đang chạy.
      watchFolder(home, (name) => {
         if (name === 'ai-workspace.json') telling ??= setTimeout(tellPhones, 300).unref();
      });
   } catch {
      // Without it a phone still asks again when a chat or terminal changes. VI: Không có nó thì điện thoại vẫn hỏi lại khi chat hay terminal đổi.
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
   const phoneAgents = async (detect = detectAgents) => {
      const { each, custom } = agentsSettings();
      const found = (await detect()).filter(({ id, installed }) => installed && isChatAgent(id));
      return [...found, ...custom].filter(({ id }) => !each[id]?.off).map(({ id, name }) => ({ id, name }));
   };
   const tabHost: TabHost = {
      attached: () => watchers().length > 0,
      folder: async (place) => {
         if (place === DESK) return homedir();
         const folder = overview().some(({ id }) => id === place) ? worktreePath(place) : undefined;
         if (folder) await needFolder(folder);
         return folder;
      },
      startTerminal: async (worktreeId, cwd, paneKey) =>
         ((await methods['pty.spawn']!({ worktreeId, cwd, paneKey, cols: 80, rows: 24 })) as { id: string }).id,
      startChat: (place, folder, chatId, agent) => {
         notRemoving(place);
         folders.set(place, folder);
         openTab(chatId, place, agent as AgentId);
      },
      agents: () => phoneAgents(),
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
   // Chats at work that no tab shows: a worker or an automation started while the window is closed. Each is
   // called by the name of its worker or automation, else by what it was asked first.
   // VI: Các chat đang làm việc mà không tab nào hiện: worker hay lịch tự động bắt đầu khi cửa sổ đã đóng. Mỗi chat
   // VI: mang tên của worker hoặc lịch tự động của nó, không có thì là điều được hỏi đầu tiên.
   const running = (worktrees: OverviewWorktree[]): NonNullable<HomeView['running']> => {
      const tabbed = new Set(worktrees.flatMap(({ tabs }) => tabs.map(({ chatId }) => chatId)));
      return chats.openIds().flatMap((chatId) => {
         const state = chats.stateOf(chatId);
         if (!state || tabbed.has(chatId) || state.status === 'idle' || state.status === 'failed') return [];
         const asked = chats.recordsOf(chatId).find((record) => record.kind === 'user');
         const title = orchestration.workers().find((worker) => worker.chatId === chatId)?.name ?? automations.list().find(({ runs }) => runs.some((run) => run.chatId === chatId))?.name ?? (asked?.kind === 'user' ? asked.text.trim().split('\n')[0].slice(0, 80) : '');
         return [{ chatId, worktreeId: state.worktreeId, place: placeOf(state.worktreeId), title, agent: state.agent, status: state.status, last: lastSaid(chatId) }];
      });
   };
   // The worktree of the tile in front, for a phone that shows a desk for each. VI: Worktree của ô ở trước, cho điện thoại hiện mỗi worktree một bàn.
   const shownIn = (session: Saved['session']) => {
      const desk = session?.activeWorktreeId ?? DESK;
      const front = session?.desks?.[desk]?.front;
      return Object.entries(session?.tabsByWorktree ?? {}).find(([, tabs]) => tabs.some(({ id }) => id === front))?.[0] ?? desk;
   };
   const homeView = (desks = false, withFlows = false, projects = false): HomeView => {
      const worktrees = overview(desks, projects);
      const { repos = [], session } = savedWorkspace();
      const folders = worktrees.filter(({ id }) => id !== DESK).map(({ id }) => ({ id, path: pathOf(id) }));
      pulls.update(folders);
      return {
         ...(desks && { desks: { shown: watchers().length ? shownIn(session) : undefined }, running: running(worktrees) }),
         ...(desks && projects && { projects: phoneProjects(repos, session?.desks, worktrees) }),
         ...(withFlows && { flows: { runs: phoneFlows(flows.views(), rooms.views(), watchers().length > 0), deploy: mobile?.mayDeploy === true } }),
         images: true,
         terminalImages: true,
         changes: true,
         git: { push: mobile?.mayPush === true },
         folders: true,
         tasks: true,
         crew: true,
         renames: true,
         inUse: (inUse = atComputer()),
         machine: machine || undefined,
         doing: doing(),
         // Workers are kept for ever and this goes out with every change, so of those closed only the newest are sent.
         // VI: Worker được giữ mãi mà phần này được gửi ở mỗi thay đổi, nên trong số đã đóng chỉ gửi những worker mới nhất.
         workers: Object.fromEntries(
            orchestration.workers().filter(({ chatId }, at, { length }) => at >= length - 20 || chats.stateOf(chatId)).map((worker) => {
               const { chatId, coordinator, coordinatorName } = worker;
               const waits = orchestration.waitsOf(worker);
               const from = coordinator.startsWith('chat:') ? chats.stateOf(coordinator.slice(5)) : undefined;
               return [
                  chatId,
                  {
                     coordinator: coordinatorName,
                     chatId: from?.chatId,
                     worktreeId: from?.worktreeId,
                     ...(waits.length ? { waitsFor: waits } : {}),
                     startedAt: worker.startedAt,
                     ...(worker.status === 'running' ? { running: true } : { doneAt: worker.doneAt }),
                     ...(worker.summary !== undefined && !worker.again ? { done: true } : {}),
                  },
               ];
            })
         ),
         host: hostname(),
         worktrees,
         needs: needs(),
         automations: phoneAutomations(automations.list()),
         ...forOldPhones,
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
      return { worktrees: worktrees.filter(({ path }) => !gone.has(path)), oldRoot: botsRoot(), open, chats: saved };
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
      sound: (kind, place) => event('ai:notify:sound', { kind, place }),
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
      if ((phones?.enabled && !phones.paused) || automations.scheduled()) return;
      const busy = ptys.list().some(({ alive }) => alive) || working() > 0 || orchestration.pending();
      if (!busy && !watchers().length) leaving = setTimeout(() => (leaving = setTimeout(leave, LISTEN_AGAIN)), LINGER);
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
      for (const step of [() => builders.forEach((one) => one.abort()), () => ptys.flush(), () => mobile?.close(), () => chats.closeAll()]) {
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
            if (mobile?.asking || askingFlowKey) process.kill(process.pid, 'SIGKILL');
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
      paired: (name) => notices.paired(name),
      call: async (method, args, by) => {
         keptToComputer(method, args, flows.views(), (chatId) => !!pm.deskOf(chatId));
         const inRoom = Object.hasOwn(phoneRoom, method) && phoneRoom[method];
         if (inRoom) return inRoom(args, by);
         if (method === 'mobile.overview') return overview();
         if (method === 'mobile.home') {
            const asked = (args[1] ?? {}) as { desks?: unknown; flows?: unknown; projects?: unknown; rooms?: unknown; fresh?: unknown };
            if (asked.fresh === true) void pulls.refresh();
            await lookAtPlaces();
            const home = homeView(asked.desks === true, asked.flows === true, asked.projects === true);
            if (asked.rooms !== true) return home;
            // The PM is reached in its room, so its chat is not one more that runs. Rooms that cannot be read leave the rest of home as it is.
            // VI: PM được gặp ở phòng của nó, nên chat của nó không tính là một chat đang chạy nữa. Không đọc được phòng thì phần còn lại của màn đầu vẫn nguyên.
            const rooms = await pmRooms().then(phoneRooms, (cause: unknown) => void console.error('[daemon] rooms for a phone:', cause));
            return rooms ? { ...home, rooms, ...(home.running && { running: home.running.filter(({ chatId }) => !pm.deskOf(chatId)) }) } : home;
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
         // The theme in use, to look the same on the phone; its picture and fonts stay here. Null: this computer follows the Flowie page.
         // VI: Theme đang dùng, để điện thoại trông giống; ảnh nền và font của nó ở lại đây. Null: máy này theo trang Flowie.
         if (method === 'mobile.theme') {
            const { wallpaper: _file, wallpaperUrl: _picture, fonts: _fonts, ...theme } = themes.active() ?? { id: '' };
            return theme.id ? theme : null;
         }
         // A phone names a worktree by id; only a worktree the app has open (as the overview lists it) is a
         // root it may list or read, whatever repository id the rest of the id starts with.
         // VI: Điện thoại nêu worktree bằng id; chỉ worktree app đang mở (như phần tổng quan liệt kê) mới là
         // VI: thư mục gốc được liệt kê hay đọc, bất kể phần còn lại của id bắt đầu bằng repository nào.
         if (method === 'mobile.files' || method === 'mobile.folder' || method === 'mobile.readFile' || method === 'mobile.search') {
            const worktreeId = String(args[0] ?? '');
            const root = overview().some(({ id }) => id === worktreeId) ? worktreePath(worktreeId) : undefined;
            if (!root) throw new Problem('Không có worktree này.', 'There is no such worktree.');
            if (method === 'mobile.files') return phoneFiles(root, String(args[1] ?? '').slice(0, 200));
            if (method === 'mobile.search') return phoneSearch(root, String(args[1] ?? '').slice(0, 200));
            const path = String(args[1] ?? '').slice(0, 2000);
            if (method === 'mobile.folder') return phoneFolder(root, path);
            const text = await phoneRead(root, path);
            return args[2] === true ? phoneCode(path, text, false) : text;
         }
         // Each goes the way the Workers tile and `flowie` go, as the chat that gave the worker its work, so their limits hold.
         // VI: Mỗi lệnh đi đúng đường của ô Workers và `flowie`, với tư cách chat đã giao việc cho worker, nên các giới hạn vẫn giữ.
         if (method === 'mobile.startWorker') {
            needApp(tabHost);
            const project = args[2] === undefined ? undefined : overview().find(({ id }) => id === args[2] && id !== DESK)?.id;
            if (args[2] !== undefined && !project) throw new Problem('Không có worktree này.', 'There is no such worktree.');
            await asPerson('worker.start', { task: String(args[1] ?? ''), worktree: 'new-child', parent: project }, `chat:${String(args[0])}`);
            return;
         }
         if (method === 'mobile.tellWorker' || method === 'mobile.stopWorker') {
            const worker = orchestration.workerUnder(String(args[0]), String(args[1]));
            if (method === 'mobile.stopWorker') return orchestration.stopForPerson(worker, args[2] === true);
            await asPerson('send', { to: worker.id, type: worker.summary === undefined ? 'status' : 'handoff', text: args[2] }, worker.coordinator);
            return;
         }
         if (method === 'mobile.answerFlow') {
            const [runId, askId, option] = args.slice(0, 3).map(String) as [string, string, string];
            await flows.answer(runId, askId, option, typeof args[3] === 'string' ? args[3] : undefined, by);
            return;
         }
         if (method === 'mobile.flowModels') {
            const agent = (await flowAgents()).find((id) => id === args[0]);
            return agent ? ((await methods['agents.models']!(agent)) as unknown[])[0] : undefined;
         }
         // The id goes with the phone's own, so no phone stops what another one or the window asked for. VI: Mã đi kèm id của điện thoại, nên không điện thoại nào
         // VI: dừng được việc mà điện thoại khác hoặc cửa sổ đã nhờ.
         if (method === 'mobile.stopFlowBuild') return void builders.get(`${by.id}:${String(args[0])}`)?.abort();
         if (['mobile.flows', 'mobile.startFlow', 'mobile.saveFlows', 'mobile.buildFlow'].includes(method)) {
            const worktreeId = String(args[method === 'mobile.buildFlow' ? 1 : 0] ?? '');
            // A phone hears of a run before the window has saved the tab its worktree gets, so the worktree of a run counts too while its folder is there.
            // VI: Điện thoại biết một lần chạy trước khi cửa sổ kịp lưu tab của worktree đó, nên worktree của một lần chạy cũng được nhận khi thư mục còn đó.
            const known = (place?: string) => overview().some(({ id }) => id === place) || flows.views().some((one) => one.worktreeId === place && existsSync(worktreePath(one.worktreeId)));
            if (worktreeId === DESK || !known(worktreeId)) throw new Problem('Không có worktree này.', 'There is no such worktree.');
            if (method === 'mobile.saveFlows') {
               const { rev } = await saveFlows(worktreeId, sized(args[1]), args[2]);
               event('flow:saved');
               return { rev };
            }
            if (method === 'mobile.buildFlow') return buildFlow(`${by.id}:${String(args[0])}`, worktreeId, sized((args[2] ?? {}) as Record<string, unknown>));
            const lang = method === 'mobile.startFlow' ? (args[1] as { lang?: unknown } | undefined)?.lang : args[1];
            const saved = await shelf.of(projectOf(worktreeId), lang === 'en' ? 'en' : 'vi', await flowAgents());
            if (method === 'mobile.flows') return saved;
            needApp(tabHost);
            // One that waits is among the runs the phone gets, by this same id. VI: Task phải chờ nằm trong các lần chạy điện thoại nhận, với đúng mã này.
            // From the page of a run it names the worktree that run works in, and the task belongs to the desk the run was given to, whose limit holds.
            // VI: Giao từ trang của một lần chạy thì điện thoại nêu worktree mà lần chạy đó đang làm, còn task thuộc về bàn đã giao lần chạy đó, với giới hạn của bàn ấy.
            const from = flows.views().findLast((one) => one.worktreeId === worktreeId)?.desk;
            await needFolder(worktreePath(worktreeId));
            const { run, waiting } = await giveTask(from === DESK || known(from) ? from! : worktreeId, { ...phoneStart(worktreeId, args[1], saved), agent: savedWorkspace().settings?.defaultAgent });
            return { runId: run?.id ?? waiting, worktreeId: run?.worktreeId ?? worktreeId, ...(waiting && { waiting: true }) };
         }
         if (method === 'mobile.tasks' || method === 'mobile.task') {
            needApp(tabHost);
            const repoId = overview().some(({ id }) => id === args[0]) && args[0] !== DESK && String(args[0]).split('::')[0];
            if (!repoId) throw new Problem('Không có worktree này.', 'There is no such worktree.');
            const { tabsByWorktree = {}, ptyIdByTabId = {} } = savedWorkspace().session ?? {};
            const tabs = Object.values(tabsByWorktree).flat().filter(({ id }) => !closedByPhone.has(id));
            const known = chats.tasksOf(tabs.flatMap(({ chatId }) => chatId ?? []));
            const sessions = taskSessions(tabs.map(({ id, chatId, task }) => (chatId ? { chatId, tasks: known[chatId] ?? [] } : { ptyId: ptyIdByTabId[id], tasks: task ? [task] : [] })));
            const sessionOf = (id: string): PhoneTaskSession | undefined => sessions.get(id);
            if (method === 'mobile.task') {
               const page = (await ask('task.page', [repoId, String(args[1] ?? '').slice(0, 40)])) as PhoneTaskPage;
               return { ...page, session: sessionOf(page.id) };
            }
            const found = (await ask('task.list', [repoId, args[1] === true])) as PhoneTasks;
            return { ...found, columns: found.columns.map((column) => ({ ...column, tasks: column.tasks.map((task) => ({ ...task, session: sessionOf(task.id) })) })) };
         }
         if (['mobile.changes', 'mobile.diff', 'mobile.stage', 'mobile.commit', 'mobile.commits', 'mobile.commitDetails', 'mobile.commitDiff', 'mobile.push', 'mobile.pull', 'mobile.writeCommit', 'mobile.branches', 'mobile.newWorktree', 'mobile.pr', 'mobile.prLog', 'mobile.prNotes', 'mobile.rerunChecks', 'mobile.mergeWays', 'mobile.mergePr'].includes(method)) {
            const worktreeId = String(args[0] ?? '');
            notRemoving(worktreeId);
            if (!overview().some(({ id }) => id === worktreeId)) throw new Problem('Không có worktree này.', 'There is no such worktree.');
            const root = worktreePath(worktreeId);
            const writer = () => commitWriter(savedWorkspace().settings?.defaultAgent, agentsSettings().each);
            if (method === 'mobile.changes') {
               // Asked for by hand, the counts are of now; without a network they are of the last time. VI: Người dùng tự làm mới thì số đếm là của lúc này; không có mạng thì là của lần trước.
               if (args[1] === true) await fetchAll(root).catch(() => {});
               return { ...(await phoneChanges(root)), writer: await writer() };
            }
            if (method === 'mobile.push' || method === 'mobile.pull') return phoneSync(root, method === 'mobile.push' ? 'push' : 'pull', args[1], args[2]);
            if (method === 'mobile.pr' || method === 'mobile.rerunChecks' || method === 'mobile.mergePr') {
               const view = await (method === 'mobile.pr' ? phonePull(root) : method === 'mobile.rerunChecks' ? phoneRerun(root) : phoneMerge(root, args[1], args[2], args[3]));
               if (!view.problem) pulls.learn(worktreeId, view.branch, view.pr && { number: view.pr.number, state: view.pr.state });
               return view;
            }
            if (method === 'mobile.mergeWays') return mergeWays(root);
            if (method === 'mobile.prLog') return checkFailure(root, await git(root, 'branch', '--show-current'), String(args[1]));
            if (method === 'mobile.prNotes') return reviewNotes(root, await git(root, 'branch', '--show-current'));
            if (method === 'mobile.writeCommit') return phoneWriteCommit(root, await writer());
            if (method === 'mobile.branches' || method === 'mobile.newWorktree') {
               const repo = savedWorkspace().repos!.find(({ id }) => id === worktreeId.split('::')[0])!;
               const bases = async () => phoneBranches(root, repo.worktreeBaseRef ?? (await defaultBaseRef(repo.path)));
               if (method === 'mobile.branches') return bases();
               const create = async (request: object) => {
                  const made = (await ask('worktree.create', [{ from: worktreeId, ...request }])) as { id: string; path: string; branch: string; setup?: string; behind?: string };
                  gone.back(pathOf(made.id));
                  return made;
               };
               // Until the app says its files are copied and its command ended, or is closed and so says nothing more. VI: Tới khi app báo đã chép xong
               // VI: file và lệnh đã kết thúc, hoặc app đã đóng nên không còn báo gì.
               const ready = async ({ id, setup }: { id: string; setup?: string }) => {
                  while ((orchestration.setupOf(id)?.state ?? setup) === 'running' && watchers().length) await new Promise((resolve) => setTimeout(resolve, 300));
               };
               const message = (chatId: string, text: string) => {
                  personSent(chatId, text, false, taskIdIn(text));
                  const failed = orchestration.setupOf(chats.stateOf(chatId)?.worktreeId ?? '');
                  return chats.message(chatId, failed?.state === 'failed' ? `${text}\n\n(This worktree may not be ready to work in. ${failed.why ?? ''})` : text, [], false, taskIdIn(text));
               };
               return phoneNewWorktree({ ...tabHost, bases, create, head: () => git(root, 'rev-parse', 'HEAD'), branch: () => git(root, 'branch', '--show-current'), ready, message }, args[1]);
            }
            if (method === 'mobile.commits') return phoneCommits(root, args[1]);
            if (method === 'mobile.commitDetails') return phoneCommitDetails(root, String(args[1] ?? ''));
            if (method === 'mobile.commitDiff' || method === 'mobile.diff') {
               const path = String(args[method === 'mobile.diff' ? 1 : 2] ?? '').slice(0, 2000);
               const text = await (method === 'mobile.diff' ? phoneDiff(root, path, args[2] === true) : phoneCommitDiff(root, String(args[1] ?? ''), path));
               return args[3] === true ? phoneCode(path, text, true) : text;
            }
            if (method === 'mobile.stage') return phoneStage(root, args[1], args[2] === true);
            return phoneCommit(root, String(args[1] ?? '').slice(0, 20_000), args[2]);
         }
         // What a phone reads of the runs of a repository, by the worktree it stands beside (DTD-2306). VI: Những gì điện thoại đọc về lượt chạy của một repository, theo worktree mà nó đứng cạnh (DTD-2306).
         if (method === 'mobile.runs' || method === 'mobile.runSteps' || method === 'mobile.runLog') {
            const worktreeId = String(args[0] ?? '');
            notRemoving(worktreeId);
            if (worktreeId === DESK || !overview().some(({ id }) => id === worktreeId)) throw new Problem('Không có worktree này.', 'There is no such worktree.');
            const own = worktreeId.split('::')[0]!;
            const repos = reposBeside(savedWorkspace().repos ?? [], own);
            const repo = repos.find(({ id }) => id === (args[1] ?? own));
            if (!repo) throw new Problem('Repository này không còn trong dự án.', 'This repository is no longer in the project.');
            const root = repo.id === own ? worktreePath(worktreeId) : repo.path;
            if (method === 'mobile.runs') return { ...(await phoneRuns(root, args[2])), repos: repos.map(({ id, displayName }) => ({ id, name: displayName })) };
            return method === 'mobile.runSteps' ? phoneRunSteps(root, args[2], args[3]) : phoneRunLog(root, args[2], args[3], args[4], args[5]);
         }
         if (method === 'mobile.moveLook') {
            const chatId = String(args[0]);
            const look = await moves.look(chatId);
            const now = chats.stateOf(chatId)!.worktreeId;
            const open = watchers().length > 0;
            // The app knows every worktree; without its window the ones with something open are known. VI: App biết mọi worktree; khi cửa sổ đóng thì chỉ
            // VI: biết những worktree đang mở gì đó.
            const [listed, merged] = await Promise.all([
               open ? (ask('worktree.list', []) as Promise<Parameters<typeof phonePlaces>[0]>) : overview().filter(({ id, gone }) => id !== DESK && !gone),
               open ? (ask('worktree.merged', []) as Promise<{ id: string }[]>) : [],
            ]);
            const places = phonePlaces(listed, merged, { now, repos: savedWorkspace().repos ?? [], pr: (id) => pulls.get(id)?.pr?.state });
            const files = look.files.filter(({ path }) => !isSecret(path));
            return { ...look, files, hidden: look.files.length - files.length, places };
         }
         if (method === 'chat.move' && Array.isArray((args[1] as { seen?: unknown } | undefined)?.seen)) {
            // The person was only told how many there are, so they stay, and count as seen. VI: Người dùng chỉ được báo số lượng, nên chúng ở lại, và được tính là đã xem.
            const asked = args[1] as { files?: unknown; seen: unknown[] };
            const secret = (await moves.look(String(args[0]))).files.map(({ path }) => path).filter(isSecret);
            args[1] = { ...asked, seen: [...asked.seen, ...secret], files: Array.isArray(asked.files) ? asked.files.filter((path) => !isSecret(String(path))) : [] };
         }
         if (method === 'mobile.processes') return phoneProcesses(await programs(), mobile!.mayStop);
         if (method === 'mobile.stopProcess') return endProcess(sessionRoots(), Number(args[0]), String(args[1] ?? ''), args[2] === true ? 'force' : 'quit');
         if (method === 'mobile.openOptions') return { agents: await phoneAgents() };
         if (method === 'mobile.openTab') return phoneOpenTab(tabHost, args[0], args[1]);
         if (method === 'mobile.closeTab' || method === 'mobile.renameTab') {
            // Never a file, which may hold changes nobody saved. VI: Không bao giờ là file, vì có thể có thay đổi chưa ai lưu.
            const tabs = overview(true).find(({ id }) => id === args[0])?.tabs.filter(({ kind }) => kind === 'chat' || kind === 'terminal') ?? [];
            if (method === 'mobile.renameTab') return phoneRenameTab(tabHost, tabs, args[1], args[2]);
            closedByPhone.add(phoneCloseTab(tabHost, tabs, args[1]));
            return;
         }
         if (method === 'mobile.createAutomation') return phoneCreateAutomation(automations, args[1]);
         if (method === 'mobile.setAutomation') return phoneSetAutomation(automations, args[0], args[1]);
         if (method === 'mobile.automation') return phoneAutomation(automations, args[0]);
         if (method === 'mobile.changeAutomation') return phoneChangeAutomation(automations, args[0], args[1]);
         if (method === 'mobile.runAutomation') return automations.run(String(args[0]));
         if (method === 'mobile.removeAutomation') return automations.remove(String(args[0]));
         if (method === 'pty.history') return ptys.history(String(args[0]), args[1] === true);
         if (method === 'chat.open') {
            const [chatId, asked, agent] = args as [string, string, AgentId];
            const worktreeId = currentPlace(asked);
            notRemoving(worktreeId);
            // The shared desk's chats run in the home folder: one still open, one the window has a tab for, or a run of an automation.
            // VI: Chat ở Bàn chung chạy trong thư mục nhà: chat còn đang mở, chat cửa sổ còn tab, hoặc một lần chạy của automation.
            if (worktreeId === DESK) {
               const known = chats.stateOf(chatId)?.worktreeId === DESK || overview().some(({ id, tabs }) => id === DESK && tabs.some((tab) => tab.chatId === chatId)) || automations.list().some(({ runs }) => runs.some((run) => run.chatId === chatId));
               if (!known) throw new Problem('Chat này không còn nữa.', 'This chat is gone.');
               folders.set(DESK, homedir());
            } else {
               folders.set(worktreeId, worktreePath(worktreeId));
            }
            return withoutPaths(openTab(chatId, worktreeId, agent));
         }
         if (method === 'chat.message') notRemoving(chats.stateOf(String(args[0]))?.worktreeId);
         if (method === 'chat.message') browser.messaged(String(args[0]));
         const room = method === 'chat.message' && pm.roomOf(String(args[0]));
         if (room) return pm.send(room, String(args[1] ?? ''), images.take(args[0], args[2]), undefined, undefined, by);
         if (method === 'chat.message') personSent(String(args[0]), String(args[1] ?? ''), Array.isArray(args[2]) && args[2].length > 0, taskIdIn(String(args[3] ?? '')));
         if (method === 'chat.message') return chats.message(String(args[0]), String(args[1] ?? ''), images.take(args[0], args[2]), false, taskIdIn(String(args[3] ?? '')));
         if (method === 'chat.attach') return images.save(args[0], args[1], args[2], args[3], args[4]);
         if (method === 'pty.attach') return terminalImages.add(args[0], args[1], args[2], args[3]);
         if (method === 'chat.attachment') return images.thumbnail(args[0], args[1]);
         return methods[method](...args);
      },
      fit: (ptyId, by, size) => ptys.lend(ptyId, by, size),
      tail: (ptyId) => lastLines(ptys.history(ptyId).replay, ptys.rowsOf(ptyId)),
   }, {
      // The private key is sealed with the system's keychain. VI: Khoá riêng được niêm bằng kho khoá của hệ thống.
      // Async, as in daemon-link.ts: the others would hold the daemon while macOS asks the person.
      // VI: Dùng hàm async, như daemon-link.ts: các hàm kia sẽ giữ cả daemon trong lúc macOS hỏi người dùng.
      seal: async (text) => (await seal(text)).toString('base64'),
      // Electron words a refusal as "temporarily unavailable"; only this other message means the key itself is lost.
      // VI: Electron báo "temporarily unavailable" khi bị từ chối; chỉ thông điệp khác này mới là khoá đã hỏng hẳn.
      open: async (sealed) => {
         try {
            return await unseal(Buffer.from(sealed, 'base64'));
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
