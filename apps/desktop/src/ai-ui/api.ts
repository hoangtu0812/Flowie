// The interface's only way to the main process: the channels of src/ai/ipc.ts. A request that fails
// throws its Failure, so callers show it where it happened.
// VI: Cách duy nhất giao diện nói chuyện với tiến trình chính: các kênh trong src/ai/ipc.ts. Yêu cầu thất
// VI: bại thì ném ra Failure, để nơi gọi hiện lỗi ngay tại chỗ.
import { ipcRenderer } from 'electron';
import type { CodeLine } from '../ai/quote';
import type { colourRuns } from './code-colours';
import type { PeopleAnswer, PeopleEvent } from '../ai/people-text';
import type { PullRow } from '../ai/readable-more';
import type { Spawned } from '../ai/pty';
import type {
   Branches,
   AgentAccount,
   AgentId,
   MobileStatus,
   ProviderUsage,
   ProcessList,
   AgentInfo,
   AgentVersions,
   ChatAnswer,
   ChatAttachment,
   ChatEffort,
   ChatPermissionMode,
   ChatRecord,
   OpenedChat,
   ChatOrder,
   ChatState,
   Diagram,
   DiagramLook,
   FlowieConnection,
   FlowieProject,
   FlowieRepository,
   ChatMove,
   ChatTask,
   MoveDone,
   MoveLook,
   FlowieTask,
   FlowieTeam,
   FlowieComment,
   FlowieRights,
   Named,
   NewFlowieTask,
   Spent,
   CreateWorktreeRequest,
   Prepared,
   RemoveCheck,
   Repo,
   RepoListing,
   Settings,
   Worktree,
   WorkspaceSession,
   GitHead,
   SourceStatus,
   ConflictSide,
   ConflictView,
   OpenedFile,
   FileDiff,
   FileLook,
   LinesAction,
   History,
   CommitDetails,
   FoundLines,
   SavedFile,
   PipelineRun,
   Pipelines,
   PipelineStep,
   PlannedJob,
   PullRequestView,
   CheckFailure,
   ReviewNote,
   AgentStatus,
   ChatModel,
   Undoable,
   PeopleState,
} from '../ai/types';

import type { AutomationRun, AutomationView } from '../ai/schedule';
import type { FlowieTrouble } from '../ai/flowie';
import type { TaskFacts } from '../ai/task-brief';
import type { HistoryEntry } from '../ai/old-bots';
import type { Mark, PickedPage } from '../ai/page-notes';
import type { BrowserAccess, BrowserPage, BrowserStep } from '../ai/local-page';
import type { Tier } from '../ai/accounts';
import type { Flow } from '../ai/flow';
import type { Proposal } from '../ai/flow-propose';
import type { FlowEntry } from '../ai/flow-log';
import type { RoomView } from '../ai/flow-rooms';
import type { Running, RunView } from '../ai/flow-runs';
import type { Commands, PmRoom, RoleId, RoleSet, RoomLine, PlanShown } from '../ai/flow-plan';
import type { Pm, SavedFlows } from '../ai/flow-saved';
import type { MemoryBook } from '../ai/memory';
import type { Shown } from '../ai/orchestration';
import type { ActiveTheme, Theme, ThemeEntry } from '../ai/theme-format';
import type { ChatFile } from '../ai/chat-links';

export type Failure = { vi?: string; en?: string; detail?: string; flowie?: FlowieTrouble };

export class RequestFailed extends Error {
   constructor(readonly failure: Failure) {
      super(failure.en ?? failure.detail ?? 'Failed');
   }
}

async function call<T>(channel: string, ...values: unknown[]): Promise<T> {
   const { value, error } = (await ipcRenderer.invoke(channel, ...values)) as {
      value?: T;
      error?: Failure;
   };
   if (error) throw new RequestFailed(error);
   return value as T;
}

export const api = {
   repos: {
      list: () => call<RepoListing[]>('repos:list'),
      // `forFlow` refuses a folder no flow can run in, before it becomes a project. VI: `forFlow` từ chối thư mục mà quy trình không chạy được, trước khi nó thành dự án.
      pick: (forFlow?: boolean) => call<Repo | undefined>('repos:pick', forFlow),
      gitName: (folder: string) => call<string | undefined>('repos:git-name', folder),
      add: (folder: string) => call<Repo>('repos:add', folder),
      remove: (repoId: string) => call<void>('repos:remove', repoId),
      // Into the project of the other repository, or out into one of its own. VI: Vào dự án của repository kia, hoặc tách ra thành dự án riêng.
      project: (repoId: string, of?: string) => call<void>('repos:project', repoId, of),
      hideFound: (repoId: string) => call<void>('repos:hide-found', repoId),
      reveal: (worktreeId: string) => call<void>('repos:reveal', worktreeId),
      // What new worktrees get (prepare.ts); nothing named turns it off. VI: Worktree mới được chuẩn bị gì (prepare.ts); không nêu gì là tắt.
      prepare: (repoId: string, files: string[], command: string) => call<void>('repos:prepare', repoId, files, command),
   },
   // The connected Flowie (flowie-link.ts). The token goes one way: in. VI: Flowie đang kết nối (flowie-link.ts). Token chỉ đi một chiều: vào.
   flowie: {
      connect: (address: string, token: string) => call<{ connection: FlowieConnection; sealed: boolean }>('flowie:connect', address, token),
      disconnect: () => call<void>('flowie:disconnect'),
      tokenPage: (address: string) => call<void>('flowie:token-page', address),
      projects: () => call<FlowieProject[]>('flowie:projects'),
      repositories: (repoId: string) => call<Record<string, FlowieRepository>>('flowie:repositories', repoId),
      tasks: (projectId: string, want: { after?: string; done?: boolean } = {}) => call<FlowieTask[]>('flowie:tasks', projectId, want),
      team: (teamId: string) => call<FlowieTeam>('flowie:team', teamId),
      reaches: (agent: AgentId, worktreeId: string) => call<boolean | undefined>('flowie:reaches', agent, worktreeId),
      task: (identifier: string) => call<TaskFacts>('flowie:task', identifier),
      rights: () => call<FlowieRights>('flowie:rights'),
      teams: () => call<Named[]>('flowie:teams'),
      comments: (id: string, cursor?: string) => call<{ items: FlowieComment[]; older?: string }>('flowie:comments', id, cursor),
      comment: (id: string, words: string, key: string) => call<void>('flowie:comment', id, words, key),
      move: ({ id, version }: FlowieTask, status: string, reason: string, key: string) => call<Pick<FlowieTask, 'statusName' | 'category' | 'version'>>('flowie:move', id, version, status, reason, key),
      create: (task: NewFlowieTask, key: string) => call<string>('flowie:create', task, key),
      link: (repoId: string, projectId: string | null) => call<void>('flowie:link', repoId, projectId),
   },
   worktrees: {
      suggestName: (repoId: string) => call<string>('worktrees:suggest-name', repoId),
      baseRef: (repoId: string) => call<{ default: string }>('worktrees:base-ref', repoId),
      planned: (repoId: string, name: string) => call<{ branch: string; base: string }>('worktrees:planned', repoId, name),
      create: (request: CreateWorktreeRequest) => call<Worktree>('worktrees:create', request),
      prepareAgain: (id: string) => call<void>('worktrees:prepare-again', id),
      prepareStop: (id: string) => call<void>('worktrees:prepare-stop', id),
      prepareOutput: (id: string) => call<string>('worktrees:prepare-output', id),
      prepareClose: (id: string) => call<void>('worktrees:prepare-close', id),
      // The agent that waits for it, given out once. VI: Agent đang chờ việc đó, chỉ đưa ra một lần.
      prepareAgent: (id: string) => call<Prepared['then']>('worktrees:prepare-agent', id),
      checkRemoval: (id: string) => call<RemoveCheck>('worktrees:check-removal', id),
      setParent: (id: string, parentId: string | null) =>
         call<void>('worktrees:set-parent', id, parentId),
      remove: (id: string, force: boolean) =>
         call<{ branchKept?: string }>('worktrees:remove', id, force),
      merged: () => call<string[]>('worktrees:merged'),
      pruneMerged: (ids: string[]) =>
         call<{ failed: { id: string; error: Failure }[]; kept: string[] }>('worktrees:prune-merged', ids),
      stopPruning: () => call<void>('worktrees:stop-pruning'),
      updateMeta: (id: string, change: Record<string, unknown>) =>
         call<void>('worktrees:update-meta', id, change),
      openFolder: (id: string) => call<void>('worktrees:open-folder', id),
   },
   agents: {
      detect: () => call<AgentInfo[]>('agents:detect'),
      skillRuns: () => call<boolean>('agents:skill-runs'),
      inspect: (agent: AgentId) => call<AgentAccount>('agents:inspect', agent),
      versions: () => call<AgentVersions>('agents:versions'),
      checkVersions: () => call<AgentVersions>('agents:check-versions'),
      update: (agent: AgentId) => call<void>('agents:update', agent),
      onVersions: (listen: () => void) => ipcRenderer.on('ai:agents:versions', () => listen()),
      onChanged: (listen: () => void) => ipcRenderer.on('ai:agents:agents', () => listen()),
      chatSize: () => call<number>('chats:size'),
      openChatFolder: () => call<void>('chats:folder'),
      startupCommand: (agent: AgentId, prompt?: string) =>
         call<string>('agents:startup-command', agent, prompt),
   },
   session: {
      get: () => call<WorkspaceSession>('session:get'),
      set: (session: WorkspaceSession) => ipcRenderer.send('session:set', session),
   },
   // Agent session history (session-history.ts). VI: Lịch sử phiên agent (session-history.ts).
   history: {
      list: () => call<HistoryEntry[]>('history:list'),
      adopt: (key: string, chatId: string, worktreeId: string, agent: AgentId) =>
         call<void>('history:adopt', key, chatId, worktreeId, agent),
      openLog: (key: string) => call<void>('history:open-log', key),
   },
   // The names of the chats of versions before 0.42.0 (old-bots.ts). VI: Tên các chat của những bản trước 0.42.0 (old-bots.ts).
   oldChats: () => call<{ chatId: string; name: string }[]>('old-chats'),
   // The models each agent offers. VI: Các model mỗi agent có.
   models: (agent?: AgentId) => call<{ agent: AgentId; models: ChatModel[]; effort: string; tiers?: Partial<Record<Tier, string>> }[]>('daemon:call', 'agents.models', agent),
   workers: () => call<Shown[]>('daemon:call', 'orch.workers'),
   onWorkers: (listen: () => void) => ipcRenderer.on('ai:workers:changed', () => listen()),
   // The person's notes (ai/memory.ts). `book`: 'soul', or the id of a project. VI: Sổ nhớ của người dùng (ai/memory.ts). `book`: 'soul', hoặc mã của một dự án.
   memory: {
      read: (book: string) => call<MemoryBook>('daemon:call', 'memory.read', book),
      add: (book: string, text: string) => call<MemoryBook>('daemon:call', 'memory.add', book, text),
      edit: (book: string, id: string, text: string) => call<MemoryBook>('daemon:call', 'memory.edit', book, id, text),
      remove: (book: string, id: string) => call<MemoryBook>('daemon:call', 'memory.remove', book, id),
      restore: (book: string, id: string) => call<MemoryBook>('daemon:call', 'memory.restore', book, id),
   },
   // Tasks run through a flow (DTD-2281). VI: Task chạy theo quy trình (DTD-2281).
   flows: {
      list: (lang: 'vi' | 'en', place?: string) => call<Flow[]>('daemon:call', 'flow.list', lang, place),
      saved: (place: string, lang: 'vi' | 'en') => call<SavedFlows>('daemon:call', 'flow.saved', place, lang),
      save: (place: string, flows: Flow[], rev: number, pm?: Pm) => call<SavedFlows>('daemon:call', 'flow.save', place, flows, rev, ...(pm ? [pm] : [])),
      build: (id: string, place: string, given: { agent: AgentId; words: string; guides: boolean; flow?: Flow; draft?: Flow; talk: string[]; lang: 'vi' | 'en' }) => call<Proposal>('daemon:call', 'flow.build', id, place, given),
      stopBuild: (id: string) => call<void>('daemon:call', 'flow.stopBuild', id),
      runs: () => call<RunView[]>('daemon:call', 'flow.runs'),
      start: (given: Record<string, unknown>) => call<RunView>('daemon:call', 'flow.start', given),
      // `words`: what must change, when the work goes back. VI: `words`: cần sửa gì, khi việc bị trả lại.
      answer: (runId: string, askId: string, option: string, commit?: string, words?: string) => call<RunView>('daemon:call', 'flow.answer', runId, askId, option, commit, words),
      changes: (runId: string) => call<{ text: string; cut?: true }>('daemon:call', 'flow.changes', runId),
      stop: (runId: string) => call<RunView>('daemon:call', 'flow.stop', runId),
      // The commands of bots that have been quiet, and ending the turn of one. VI: Lệnh của các bot đang im lặng, và ngắt lượt của một bot.
      running: (runId: string) => call<(Running & { step: string })[]>('daemon:call', 'flow.running', runId),
      unstick: (runId: string, step: string, command: string) => call<void>('daemon:call', 'flow.unstick', runId, step, command),
      // Words for a bot that has not begun; its brief takes them along. VI: Lời gửi một bot chưa bắt đầu; đề bài của nó mang theo.
      tell: (runId: string, step: string, text: string) => call<void>('daemon:call', 'flow.tell', runId, step, text),
      untell: (runId: string, id: string) => call<void>('daemon:call', 'flow.untell', runId, id),
      forget: (runId: string) => call<void>('daemon:call', 'flow.forget', runId),
      // The room of each desk: its queue, its past tasks and what was said (DTD-2329). VI: Phòng của từng bàn: hàng chờ, các task đã qua và những gì đã nói (DTD-2329).
      rooms: () => call<RoomView[]>('daemon:call', 'flow.rooms'),
      log: (runId: string, after: number) => call<FlowEntry[]>('daemon:call', 'flow.log', runId, after),
      give: (desk: string, given: Record<string, unknown>) => call<{ run?: RunView; waiting?: string }>('daemon:call', 'flow.give', desk, given),
      next: (desk: string) => call<void>('daemon:call', 'flow.next', desk),
      most: (desk: string, count: number) => call<void>('daemon:call', 'flow.most', desk, count),
      unqueue: (desk: string, id: string) => call<void>('daemon:call', 'flow.unqueue', desk, id),
      onChange: (listen: () => void) => ipcRenderer.on('flow:changed', () => listen()),
      // A phone saved the flows of a project. VI: Một điện thoại vừa lưu các quy trình của một dự án.
      onSaved: (listen: () => void) => ipcRenderer.on('flow:saved', () => listen()),
   },
   // The room of a project's PM (DTD-2423): what each call does is in ai/flow-plan.ts. VI: Phòng PM của một dự án (DTD-2423): mỗi lệnh làm gì xem ở ai/flow-plan.ts.
   pm: {
      rooms: () => call<PmRoom[]>('daemon:call', 'pm.rooms'),
      log: (desk: string, after: number) => call<RoomLine[]>('daemon:call', 'pm.log', desk, after),
      open: (desk: string) => call<{ chatId: string }>('daemon:call', 'pm.open', desk),
      // `shown`: the plan on the screen while the person wrote, when exactly one is open. VI: `shown`: kế hoạch đang hiện lúc người dùng gõ, khi chỉ có đúng một cái đang mở.
      send: (desk: string, text: string, files: string[], shown?: PlanShown, commands?: Commands) => call<void>('daemon:call', 'pm.send', desk, text, files, shown, commands),
      choose: (desk: string, agent: AgentId, model?: string) => call<void>('daemon:call', 'pm.choose', desk, agent, model),
      agree: (desk: string, shown: PlanShown, commands?: Commands) => call<void>('daemon:call', 'pm.agree', desk, shown, commands),
      drop: (desk: string, plan: string) => call<void>('daemon:call', 'pm.drop', desk, plan),
      // `index`: which answer of the card. VI: `index`: câu trả lời thứ mấy trên thẻ.
      pick: (desk: string, job: string, card: string, index: number) => call<void>('daemon:call', 'pm.pick', desk, job, card, index),
      newTask: (desk: string, plan: string, on: boolean) => call<void>('daemon:call', 'pm.newTask', desk, plan, on),
      source: (desk: string) => call<void>('daemon:call', 'pm.source', desk),
      team: (desk: string, role: RoleId, set: RoleSet) => call<void>('daemon:call', 'pm.team', desk, role, set),
      commands: (desk: string, choice: Commands) => call<void>('daemon:call', 'pm.commands', desk, choice),
      pause: (desk: string, job: string) => call<void>('daemon:call', 'pm.pause', desk, job),
      resume: (desk: string, job: string) => call<void>('daemon:call', 'pm.resume', desk, job),
      first: (desk: string, job: string) => call<void>('daemon:call', 'pm.first', desk, job),
      // `ask` and `commit` as the card shows them. VI: `ask` và `commit` đúng như thẻ đang hiện.
      merge: (desk: string, job: string, ask: string, commit: string) => call<void>('daemon:call', 'pm.merge', desk, job, ask, commit),
      mergeHere: (desk: string, job: string, commit: string) => call<void>('daemon:call', 'pm.mergeHere', desk, job, commit),
      redoHere: (desk: string, job: string, commit: string) => call<void>('daemon:call', 'pm.redoHere', desk, job, commit),
   },
   // Runs a `flowie` command as the chat or terminal it names would (daemon.ts `orch.person`). VI: Chạy một lệnh `flowie` như chính chat hay terminal được nêu chạy (`orch.person` trong daemon.ts).
   asCoordinator: <T>(command: 'worker.start' | 'worker.stop' | 'worker.seen' | 'send', options: Record<string, unknown>, coordinator: string) => call<T>('daemon:call', 'orch.person', command, options, coordinator),
   // AI Workspace's themes, kept by the daemon (src/ai/themes.ts). VI: Theme của AI Workspace, do daemon giữ (src/ai/themes.ts).
   themes: {
      list: () => call<ThemeEntry[]>('daemon:call', 'themes.list'),
      active: () => call<ActiveTheme | null>('daemon:call', 'themes.active'),
      save: (id: string, value: unknown) => call<Theme>('daemon:call', 'themes.save', id, value),
      apply: (id: string) => call<Theme>('daemon:call', 'themes.apply', id),
      reset: () => call<void>('daemon:call', 'themes.reset'),
      remove: (id: string) => call<void>('daemon:call', 'themes.remove', id),
      onChanged: (listen: () => void) => ipcRenderer.on('ai:theme:changed', () => listen()),
   },
   automations: {
      list: () => call<AutomationView[]>('daemon:call', 'automations.list'),
      damaged: () => call<string[]>('daemon:call', 'automations.damaged'),
      editable: () => call<void>('daemon:call', 'automations.editable'),
      create: (options: Record<string, unknown>) => call<AutomationView>('daemon:call', 'automations.create', options),
      update: (id: string, change: Record<string, unknown>) =>
         call<AutomationView>('daemon:call', 'automations.update', id, change),
      remove: (id: string) => call<void>('daemon:call', 'automations.remove', id),
      run: (id: string) => call<AutomationRun>('daemon:call', 'automations.run', id),
      onChanged: (listen: () => void) => ipcRenderer.on('ai:automations:changed', () => listen()),
   },
   mobile: {
      status: () => call<MobileStatus>('mobile:status'),
      enable: (on: boolean) => call<MobileStatus>('mobile:enable', on),
      offer: (tailscale?: boolean) =>
         call<{ url: string; qr: string; expires: number }>('mobile:offer', tailscale),
      revoke: (deviceId: string) => call<MobileStatus>('mobile:revoke', deviceId),
      allowPush: (on: boolean) => call<MobileStatus>('mobile:allow-push', on),
      allowDeploy: (on: boolean) => call<MobileStatus>('mobile:allow-deploy', on),
      allowStop: (on: boolean) => call<MobileStatus>('mobile:allow-stop', on),
   },
   usage: {
      get: () => call<ProviderUsage[]>('usage:get'),
      refresh: () => call<ProviderUsage[]>('usage:refresh'),
      onChange: (listen: (usage: ProviderUsage[]) => void) =>
         ipcRenderer.on('ai:usage', (_event, usage) => listen(usage)),
   },
   settings: {
      get: () => call<Settings>('settings:get'),
      set: (change: Partial<Settings>) => call<void>('settings:set', change),
      // The system's folder picker for the workspace folder; the settings as saved, unchanged when it is closed.
      // VI: Hộp chọn thư mục của hệ thống cho thư mục workspace; trả cài đặt đã lưu, không đổi khi đóng hộp chọn.
      pickWorkspaceDir: () => call<Settings>('settings:pick-workspace-dir'),
      hiddenCount: () => call<number>('repos:hidden-count'),
      showHidden: () => call<void>('repos:show-hidden'),
   },
   pty: {
      spawn: (options: {
         ptyId?: string;
         worktreeId: string;
         paneKey: string;
         cols: number;
         rows: number;
         command?: string;
         // Where it starts, when not in the worktree's folder. VI: Nơi nó bắt đầu, khi không phải thư mục của worktree.
         folder?: string;
         agent?: AgentId;
      }) => call<Spawned>('pty:spawn', options),
      folder: (id: string) => call<string | undefined>('pty:folder', id),
      move: (id: string, worktreeId: string) => call<void>('pty:move', id, worktreeId),
      agents: () => call<AgentStatus[]>('pty:agents'),
      dropTask: (id: string) => call<void>('pty:drop-task', id),
      adopt: (ptyId: string, chatId: string) =>
         call<{ agent: AgentId; worktreeId: string }>('pty:adopt', ptyId, chatId),
      onAgent: (listen: (status: AgentStatus) => void) =>
         ipcRenderer.on('ai:agent:status', (_event, status) => listen(status)),
      write: (id: string, data: string) => ipcRenderer.send('pty:write', id, data),
      resize: (id: string, cols: number, rows: number) =>
         ipcRenderer.send('pty:resize', id, cols, rows),
      // Ends the size a phone gave it. VI: Bỏ cỡ mà điện thoại đã đặt cho nó.
      takeBack: (id: string) => ipcRenderer.send('pty:take-back', id),
      // `by`: the phone it is shown on at that size. VI: `by`: điện thoại đang hiện nó ở cỡ đó.
      onSize: (listen: (id: string, cols: number, rows: number, by?: string) => void) =>
         ipcRenderer.on('ai:pty:size', (_event, id, cols, rows, by) => listen(id, cols, rows, by ?? undefined)),
      read: (id: string, count: number) => ipcRenderer.send('pty:read', id, count),
      kill: (id: string) => call<void>('pty:kill', id),
      // `sent`: how much the terminal has printed in all, this piece included. VI: `sent`: tổng số chữ terminal đã in, tính cả đoạn này.
      onData: (listen: (id: string, data: string, sent?: number) => void) =>
         ipcRenderer.on('ai:pty:data', (_event, id, data, sent) => listen(id, data, sent)),
      onExit: (listen: (id: string, code: number) => void) =>
         ipcRenderer.on('ai:pty:exit', (_event, id, code) => listen(id, code)),
   },
   processes: {
      list: () => call<ProcessList>('processes:list'),
      end: (pid: number, startedAt: string, how: 'stop' | 'quit' | 'force') => call<void>('processes:end', pid, startedAt, how),
   },
   git: {
      status: (id: string) => call<SourceStatus>('git:status', id),
      changes: (id: string) => call<Pick<SourceStatus, 'staged' | 'unstaged'>>('git:changes', id),
      head: (id: string) => call<GitHead>('git:head', id),
      diff: (id: string, path: string, staged: boolean) =>
         call<FileDiff>('git:diff', id, path, staged),
      rows: (id: string, path: string, action: LinesAction, version: string, rows: number[]) =>
         call<void>('git:rows', id, path, action, version, rows),
      undo: (id: string, { kind, what }: Undoable) => call<void>('git:undo', id, kind, what),
      history: (id: string, most: number, known?: string) => call<History>('git:history', id, most, known),
      commitDetails: (id: string, hash: string) => call<CommitDetails>('git:commit-details', id, hash),
      commitDiff: (id: string, hash: string, path: string, from?: string) => call<string>('git:commit-diff', id, hash, path, from),
      fetch: (id: string) => call<void>('git:fetch', id),
      pull: (id: string) => call<void>('git:pull', id),
      branches: (id: string) => call<Branches>('git:branches', id),
      switchBranch: (id: string, name: string, create: boolean) => call<void>('git:switch', id, name, create),
      mergeWays: (id: string) => call<('merge' | 'squash' | 'rebase')[]>('git:merge-ways', id),
      mergePullRequest: (id: string, head: string, how: string) => call<PullRequestView>('git:merge-pr', id, head, how),
      rerunChecks: (id: string) => call<PullRequestView>('git:rerun', id),
      stage: (id: string, paths: string[]) => call<void>('git:stage', id, paths),
      unstage: (id: string, paths: string[]) => call<void>('git:unstage', id, paths),
      discard: (id: string, paths: string[]) => call<void>('git:discard', id, paths),
      commit: (id: string, message: string) => call<void>('git:commit', id, message),
      push: (id: string) => call<void>('git:push', id),
      bring: (id: string, branch: string) => call<void>('git:bring', id, branch),
      conflict: (id: string, path: string) => call<ConflictView>('git:conflict', id, path),
      resolve: (id: string, path: string, side: ConflictSide, version: string, part?: number) => call<void>('git:resolve', id, path, side, version, part),
      finishMerge: (id: string) => call<void>('git:finish-merge', id),
      abortMerge: (id: string) => call<void>('git:abort-merge', id),
      pullRequest: (id: string) => call<PullRequestView>('git:pr', id),
      pullRows: (id: string, project: string, numbers: number[]) => call<PullRow[]>('git:pr-rows', id, project, numbers),
      pipelines: (id: string, top: number, pipeline?: number) => call<Pipelines>('git:pipelines', id, top, pipeline),
      pipelineSteps: (id: string, run: PipelineRun) => call<PipelineStep[]>('git:pipeline-steps', id, run.project, run.id),
      pipelinePlan: (id: string, run: PipelineRun) => call<PlannedJob[]>('git:pipeline-plan', id, run.project, run.id),
      pipelineLog: (id: string, run: PipelineRun, log: number, step: string) => call<{ lines: string[]; cut: boolean }>('git:pipeline-log', id, run.project, run.id, log, step),
      checkFailure: (id: string, name: string) => call<CheckFailure>('git:check-failure', id, name),
      reviewNotes: (id: string) => call<ReviewNote[]>('git:review-notes', id),
      createPullRequest: (id: string, options: { title: string; body: string; draft: boolean }) =>
         call<PullRequestView>('git:create-pr', id, options),
      writer: () => call<AgentId>('git:writer'),
      generate: (id: string) => call<string>('git:generate', id),
   },
   files: {
      openChatFile: (id: string, path: string, lang: 'en' | 'vi', x: number, y: number) =>
         call<ChatFile | undefined>('files:open-chat', id, path, lang, x, y),
      list: (id: string) => call<string[]>('files:list', id),
      folder: (id: string, folder: string) => call<[name: string, folder: boolean][]>('files:folder', id, folder),
      search: (id: string, query: string) => call<FoundLines>('files:search', id, query),
      open: (id: string, path: string, asText = false) => call<OpenedFile>('files:open', id, path, asText),
      look: (id: string, path: string, known?: string) => call<FileLook | undefined>('files:look', id, path, known),
      save: (id: string, path: string, text: string, version: string) =>
         call<SavedFile>('files:save', id, path, text, version),
      // What an unsaved text changes in the file on disk. VI: Chữ chưa lưu thay đổi gì so với file trên đĩa.
      compare: (id: string, path: string, text: string) => call<string>('files:compare', id, path, text),
      colours: (path: string, lines: CodeLine[]) => call<ReturnType<typeof colourRuns>>('files:colours', path, lines),
      showPdf: (id: string, path: string, guest: string) => call<void>('files:show-pdf', id, path, guest),
      openOutside: (id: string, path: string) => call<void>('files:open-outside', id, path),
   },
   browser: {
      // The page a tab made is this worktree's. VI: Trang mà tab vừa tạo là của worktree này.
      keep: (worktreeId: string, guest: string) => call<void>('browser:keep', worktreeId, guest),
      bar: <T = void>(worktreeId: string, act: 'go' | 'back' | 'reload' | 'stop' | 'selection', address?: string) => call<T>('browser:bar', worktreeId, act, address),
      pick: (worktreeId: string, marks: Mark[]) => call<PickedPage | undefined>('browser:pick', worktreeId, marks),
      marks: (worktreeId: string, marks: Mark[], stop = false) => call<void>('browser:marks', worktreeId, marks, stop),
      onPage: (listen: (worktreeId: string, page: BrowserPage) => void) => ipcRenderer.on('ai:browser:page', (_event, worktreeId, page) => listen(worktreeId, page)),
      access: () => call<BrowserAccess[]>('browser:access'),
      stop: (chatId: string) => call<void>('browser:stop', chatId),
      onAccess: (listen: (all: BrowserAccess[]) => void) => ipcRenderer.on('ai:browser:access', (_event, all) => listen(all)),
      onShow: (listen: (worktreeId: string) => void) => ipcRenderer.on('ai:browser:show', (_event, id) => listen(id)),
      onStep: (listen: (step: BrowserStep) => void) => ipcRenderer.on('ai:browser:step', (_event, step) => listen(step)),
      onNoDownload: (listen: () => void) => ipcRenderer.on('ai:browser:no-download', () => listen()),
   },
   // Chat between people (src/people.ts). VI: Chat giữa người với người (src/people.ts).
   people: {
      state: () => call<PeopleState>('people:state'),
      connect: (address: string) => call<void>('people:connect', address),
      cancel: () => call<void>('people:cancel'),
      reopen: () => call<void>('people:reopen'),
      watch: (conversations: string[]) => call<void>('people:watch', conversations),
      do: <T>(name: string, ...given: unknown[]) => call<PeopleAnswer<T>>('people:do', name, ...given),
      signOut: () => call<void>('people:sign-out'),
      onState: (listen: (state: PeopleState) => void) => ipcRenderer.on('ai:people:state', (_event, state) => listen(state)),
      onEvent: (listen: (event: PeopleEvent) => void) => ipcRenderer.on('ai:people:event', (_event, event) => listen(event)),
      onShow: (listen: (at: { conversationId: string; messageId?: string }) => void) => ipcRenderer.on('ai:people:show', (_event, at) => listen(at)),
   },
   chat: {
      open: (chatId: string, worktreeId: string, agent?: AgentId) =>
         call<OpenedChat>('chat:open', chatId, worktreeId, agent),
      // `now`: into the turn that runs, where the agent can take it. VI: `now`: vào thẳng lượt đang chạy, khi agent nhận được.
      send: (chatId: string, text: string, attachments?: ChatAttachment[], now = false, task?: string) =>
         call<void>('chat:send', chatId, text, attachments ?? [], now, task),
      tasks: (chatIds: string[]) => call<Record<string, ChatTask[]>>('chat:tasks', chatIds),
      // When chats not opened yet last came to rest (chat-rest.ts). VI: Các chat chưa mở đã nghỉ từ lúc nào (chat-rest.ts).
      rests: (chatIds: string[]) => call<Record<string, number>>('chat:rests', chatIds),
      moveLook: (chatId: string) => call<MoveLook>('chat:move-look', chatId),
      // `now` stops the turn that runs; else the chat goes when it ends. VI: `now` dừng lượt đang chạy; không thì chat chuyển khi hết lượt.
      move: (chatId: string, move: ChatMove, now = false) => call<MoveDone>('chat:move', chatId, move, now),
      moveCancel: (chatId: string) => call<void>('chat:move-cancel', chatId),
      moveUndo: (chatId: string) => call<void>('chat:move-undo', chatId),
      moveRetry: (chatId: string) => call<void>('chat:move-retry', chatId),
      // Which worktree each chat works in (chat-place.ts). VI: Mỗi chat đang làm việc ở worktree nào (chat-place.ts).
      places: (chatIds: string[]) => call<Record<string, string>>('chat:places', chatIds),
      dropTask: (chatId: string, worktreeId: string, agent: AgentId, task: string) => call<void>('chat:drop-task', chatId, worktreeId, agent, task),
      attach: (chatId: string, name: string, mime: string, base64: string) =>
         call<ChatAttachment>('chat:attach', chatId, name, mime, base64),
      attachmentData: (path: string, mime: string) => call<string>('chat:attachment', path, mime),
      unqueue: (chatId: string, id: string, sendNow = false) =>
         // An older daemon answers nothing. VI: Daemon bản cũ không trả lời gì.
         call<boolean | undefined>('chat:unqueue', chatId, id, sendNow),
      answer: (chatId: string, approvalId: string, answer: ChatAnswer) =>
         call<void>('chat:answer', chatId, approvalId, answer),
      stop: (chatId: string) => call<void>('chat:stop', chatId),
      configure: (
         chatId: string,
         change: {
            model?: string;
            permissionMode?: ChatPermissionMode;
            effort?: ChatEffort;
            agent?: AgentId;
         }
      ) => call<void>('chat:configure', chatId, change),
      fork: (chatId: string) => call<{ agent: AgentId; command: string }>('chat:fork', chatId),
      spent: (chatId: string) => call<Spent & { chats: number }>('chat:spent', chatId),
      close: (chatId: string) => call<void>('chat:close', chatId),
      onRecord: (listen: (chatId: string, record: ChatRecord, order?: ChatOrder) => void) =>
         ipcRenderer.on('ai:chat:record', (_event, chatId, record, order) => listen(chatId, record, order)),
      onState: (listen: (chatId: string, state: ChatState, order?: ChatOrder) => void) =>
         ipcRenderer.on('ai:chat:state', (_event, chatId, state, order) => listen(chatId, state, order)),
   },
   app: {
      // The app menu, from the title bar. VI: Menu của app, từ thanh tiêu đề.
      menu: (x: number, y: number) => ipcRenderer.send('app:menu', x, y),
      terminalHasKeys: (value: boolean) => ipcRenderer.send('app:terminal-has-keys', value),
      // The colour of the window buttons' symbols (Windows), and whether they lie in the bar of a tile, as in the Dock look.
      // VI: Màu biểu tượng của các nút cửa sổ (Windows), và chúng có nằm trong thanh của một ô không, như ở kiểu Dock.
      caption: (colour: string, docked: boolean) => ipcRenderer.send('app:caption', colour, docked),
      openLink: (url: string) => ipcRenderer.send('app:open-link', url),
      // A Mermaid diagram as an SVG, undefined when it cannot be drawn. VI: Sơ đồ Mermaid dạng SVG, undefined khi không vẽ được.
      diagram: (code: string, look: DiagramLook) =>
         ipcRenderer.invoke('app:diagram', code, look) as Promise<Diagram | undefined>,
      // Restarts into the downloaded Flowie version. VI: Khởi động lại lên bản Flowie đã tải.
      restartToUpdate: () => ipcRenderer.send('app:update-restart'),
      updateWhenIdle: () => ipcRenderer.send('app:update-when-idle'),
      updateNow: () => ipcRenderer.send('app:update-now'),
      keepRunning: () => ipcRenderer.send('app:update-keep-running'),
      // The gear menu's channels (workspace.ts). VI: Các kênh của menu bánh răng (workspace.ts).
      about: () => ipcRenderer.invoke('app:about') as Promise<{ version: string; packaged: boolean; home: string }>,
      openPage: (name: 'account' | 'feedback' | 'guide' | 'whats-new' | 'github') =>
         ipcRenderer.send('app:open-page', name),
      checkUpdates: () => ipcRenderer.send('app:update-check'),
      relaunch: () => ipcRenderer.send('app:relaunch'),
      // Errors recorded on this computer (crash-log.ts). VI: Các lỗi ghi trên máy này (crash-log.ts).
      crash: (cause: unknown) => {
         const { name, message, code, stack } = (cause ?? {}) as Error & { code?: unknown };
         ipcRenderer.send('app:crash', { name: String(name), message: String(message), code: String(code), stack: String(stack) });
      },
      crashes: () => ipcRenderer.invoke('app:crashes') as Promise<number>,
      saveCrashes: () => ipcRenderer.invoke('app:crashes-save') as Promise<void>,
      // Whether files hold unsaved changes, which a quit asks about first; then the person's answer: go on, or stay.
      // VI: Có file nào còn thay đổi chưa lưu không, để lúc thoát hỏi trước; rồi câu trả lời: thoát tiếp, hoặc ở lại.
      unsaved: (any: boolean) => ipcRenderer.send('app:unsaved', any),
      answerUnsaved: (quit: boolean) => ipcRenderer.send('app:unsaved-answer', quit),
      downloadUpdate: () => ipcRenderer.send('app:update-download'),
      on: (
         channel:
            | 'app:theme'
            | 'app:software-drawn'
            | 'app:reader'
            | 'app:update'
            | 'app:update-notice'
            | 'app:keychain'
            | 'app:shown'
            | 'app:open-place'
            | 'app:ask-unsaved'
            | 'app:worktrees-changed'
            | 'app:worktrees-cleaning'
            | 'ai:notify:sound'
            | 'ai:resync'
            | 'ai:sessions-gone'
            | 'ai:orch:open'
            | 'ai:flow:given'
            | 'ai:orch:close'
            | 'ai:tab:rename',
         listen: (value: any) => void
      ) => ipcRenderer.on(channel, (_event, value) => listen(value)),
   },
};
