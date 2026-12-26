// The interface's only way to the main process: the channels of src/ai/ipc.ts. A request that fails
// throws its Failure, so callers show it where it happened.
// VI: Cách duy nhất giao diện nói chuyện với tiến trình chính: các kênh trong src/ai/ipc.ts. Yêu cầu thất
// VI: bại thì ném ra Failure, để nơi gọi hiện lỗi ngay tại chỗ.
import { ipcRenderer } from 'electron';
import type {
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
   Spent,
   CreateWorktreeRequest,
   RemoveCheck,
   Repo,
   RepoListing,
   Settings,
   Worktree,
   WorkspaceSession,
   SourceStatus,
   OpenedFile,
   FileDiff,
   LinesAction,
   History,
   CommitDetails,
   FoundLines,
   SavedFile,
   PipelineRun,
   Pipelines,
   PipelineStep,
   PullRequestView,
   CheckFailure,
   ReviewNote,
   AgentStatus,
   ChatModel,
   Undoable,
} from '../ai/types';

import type { AutomationRun, AutomationView } from '../ai/schedule';
import type { Bot, BotChat, BotView, Room, RoomAnswers, RoomPost, RoomView } from '../ai/bot-types';
import type { Mark, PickedPage } from '../ai/page-notes';
import type { BrowserAccess, BrowserPage, BrowserStep } from '../ai/local-page';
import type { BotTemplate } from '../ai/bot-templates';
import type { RequestView, Shown } from '../ai/orchestration';
import type { SharedNote } from '../ai/shared-notes';
import type { HistorySession } from '../ai/session-history';
import type { ActiveTheme, Theme, ThemeEntry } from '../ai/theme-format';
import type { ChatFile } from '../ai/chat-links';

export type Failure = { vi?: string; en?: string; detail?: string };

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

// What the New bot dialog sends. VI: Những gì hộp thoại New bot gửi đi.
export type NewBotOptions = {
   name: string;
   agent?: AgentId;
   purpose?: string;
   model?: string;
   effort?: string;
   permissionMode?: ChatPermissionMode;
   project?: string;
   picture?: { mascot: number; color: string };
   image?: string;
   template?: string;
   importFrom?: { app: string; path: string };
   offer?: string;
   lang?: 'vi' | 'en';
};

export const api = {
   repos: {
      list: () => call<RepoListing[]>('repos:list'),
      pick: () => call<Repo | undefined>('repos:pick'),
      gitName: (folder: string) => call<string | undefined>('repos:git-name', folder),
      add: (folder: string) => call<Repo>('repos:add', folder),
      remove: (repoId: string) => call<void>('repos:remove', repoId),
      hideFound: (repoId: string) => call<void>('repos:hide-found', repoId),
      reveal: (worktreeId: string) => call<void>('repos:reveal', worktreeId),
   },
   worktrees: {
      suggestName: (repoId: string) => call<string>('worktrees:suggest-name', repoId),
      baseRef: (repoId: string) => call<{ default: string }>('worktrees:base-ref', repoId),
      create: (request: CreateWorktreeRequest) => call<Worktree>('worktrees:create', request),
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
      list: () => call<(HistorySession & { search: string })[]>('history:list'),
      adopt: (key: string, chatId: string, worktreeId: string, agent: AgentId) =>
         call<void>('history:adopt', key, chatId, worktreeId, agent),
      openLog: (key: string) => call<void>('history:open-log', key),
   },
   // Bots and their automations, run by the daemon. VI: Bot và automation của chúng, do daemon chạy.
   bots: {
      list: () => call<BotView[]>('bots:call', 'bots.list'),
      // The bot this window shows, or none; its Files tab may read only that bot's home.
      // VI: Bot cửa sổ này đang hiện, hoặc không; tab Files chỉ được đọc nhà của bot đó.
      viewing: (botIds: string[]) => call<void>('bots:viewing', botIds),
      // Answers carry the version (askedAt) of the questions shown, so a late or repeated send is refused.
      // VI: Câu trả lời mang phiên bản (askedAt) của bộ câu đã hiện, để lần gửi trễ hay lặp bị từ chối.
      answerQuestions: (botId: string, number: number, answers: ({ answer: string } | { skip: true })[], version: number) =>
         call<void>('bots:call', 'bots.answerQuestions', botId, number, answers, version),
      comment: (botId: string, number: number, text: string) => call<void>('bots:call', 'bots.comment', botId, number, text),
      setItemStatus: (botId: string, number: number, status: string) =>
         call<void>('bots:call', 'bots.setItemStatus', botId, number, status),
      giveItem: (botId: string, number: number, toBotId: string, note?: string) =>
         call<{ botId: string; number: number }>('bots:call', 'bots.giveItem', botId, number, toBotId, note),
      create: (options: NewBotOptions) => call<Bot>('bots:call', 'bots.create', options),
      models: (agent?: AgentId) =>
         call<{ agent: AgentId; models: ChatModel[]; effort: string }[]>('bots:call', 'bots.models', agent),
      templates: () => call<BotTemplate[]>('bots:call', 'bots.templates'),
      importable: () => call<{ app: string; name: string; path: string }[]>('bots:call', 'bots.importable'),
      pickFolder: () => call<string | undefined>('bots:pick-folder'),
      update: (botId: string, change: Record<string, unknown>) =>
         call<Bot>('bots:call', 'bots.update', botId, change),
      setPicture: (botId: string, picture: { mascot: number; color: string; image?: string }) =>
         call<void>('bots:call', 'bots.setPicture', botId, picture),
      readDoc: (botId: string, file: string) => call<{ text: string; version: string }>('bots:call', 'bots.readDoc', botId, file),
      writeDoc: (botId: string, file: string, text: string, version: string) =>
         call<{ version: string; conflict?: boolean }>('bots:call', 'bots.writeDoc', botId, file, text, version),
      remove: (botId: string) => call<void>('bots:call', 'bots.remove', botId),
      newChat: (botId: string, title?: string) => call<BotChat>('bots:call', 'bots.newChat', botId, title),
      closeChat: (botId: string, chatId: string) => call<void>('bots:call', 'bots.closeChat', botId, chatId),
      answer: (botId: string, number: number, text: string, question?: number, version?: number) =>
         call<void>('bots:call', 'bots.answer', botId, number, text, question, version),
      startSuggestion: (id: string) =>
         call<{ chatId: string }>('bots:call', 'bots.startSuggestion', id),
      acceptOffer: (id: string, permissionMode: ChatPermissionMode) => call<Bot>('bots:call', 'bots.acceptOffer', id, permissionMode),
      dismissOffer: (id: string) => call<void>('bots:call', 'bots.dismissOffer', id),
      dismissSuggestion: (id: string) => call<void>('bots:call', 'bots.dismissSuggestion', id),
      lookNow: (botId: string) => call<string>('bots:call', 'bots.lookNow', botId),
      tidyNow: (botId: string) => call<string>('bots:call', 'bots.tidyNow', botId),
      undoMemory: (botId: string, changeId: string) => call<void>('bots:call', 'bots.undoMemory', botId, changeId),
      onChanged: (listen: () => void) => ipcRenderer.on('ai:bots:changed', () => listen()),
   },
   // Notes every bot shares (src/ai/shared-notes.ts). VI: Ghi chú mọi bot dùng chung (src/ai/shared-notes.ts).
   notes: {
      list: () => call<SharedNote[]>('bots:call', 'notes.list'),
      read: (topic: string) => call<string>('bots:call', 'notes.read', topic),
      remove: (topic: string) => call<void>('bots:call', 'notes.remove', topic),
      openOwner: () => call<void>('notes:open-owner'),
   },
   // Group chats, run by the daemon (rooms.ts). VI: Group chat, do daemon chạy (rooms.ts).
   rooms: {
      list: () => call<RoomView[]>('bots:call', 'rooms.list'),
      posts: (roomId: string, talkId: string) => call<RoomPost[]>('bots:call', 'rooms.posts', roomId, talkId),
      steps: (roomId: string, talkId: string, postId: string) => call<ChatRecord[]>('bots:call', 'rooms.steps', roomId, talkId, postId),
      create: (options: { name: string; members: string[]; answers: RoomAnswers; one?: string }) => call<Room>('bots:call', 'rooms.create', options),
      update: (roomId: string, change: { name?: string; members?: string[]; answers?: RoomAnswers; one?: string }) => call<Room>('bots:call', 'rooms.update', roomId, change),
      remove: (roomId: string) => call<void>('bots:call', 'rooms.remove', roomId),
      newTalk: (roomId: string) => call<{ id: string }>('bots:call', 'rooms.newTalk', roomId),
      closeTalk: (roomId: string, talkId: string) => call<void>('bots:call', 'rooms.closeTalk', roomId, talkId),
      reopenTalk: (roomId: string, talkId: string) => call<void>('bots:call', 'rooms.reopenTalk', roomId, talkId),
      removeTalk: (roomId: string, talkId: string) => call<void>('bots:call', 'rooms.removeTalk', roomId, talkId),
      stop: (roomId: string, talkId: string, root: string) => call<void>('bots:call', 'rooms.stop', roomId, talkId, root),
      post: (roomId: string, talkId: string, text: string, attachments: ChatAttachment[]) => call<RoomPost>('rooms:post', roomId, talkId, text, attachments),
   },
   workers: () => call<Shown[]>('bots:call', 'orch.workers'),
   onWorkers: (listen: () => void) => ipcRenderer.on('ai:workers:changed', () => listen()),
   // Runs a `flowie` command as the chat or terminal it names would (daemon.ts `orch.person`). VI: Chạy một lệnh `flowie` như chính chat hay terminal được nêu chạy (`orch.person` trong daemon.ts).
   asCoordinator: <T>(command: 'worker.start' | 'worker.stop' | 'worker.seen' | 'send', options: Record<string, unknown>, coordinator: string) => call<T>('bots:call', 'orch.person', command, options, coordinator),
   requests: () => call<RequestView[]>('bots:call', 'orch.requests'),
   // AI Workspace's themes, kept by the daemon (src/ai/themes.ts). VI: Theme của AI Workspace, do daemon giữ (src/ai/themes.ts).
   themes: {
      list: () => call<ThemeEntry[]>('bots:call', 'themes.list'),
      active: () => call<ActiveTheme | null>('bots:call', 'themes.active'),
      save: (id: string, value: unknown) => call<Theme>('bots:call', 'themes.save', id, value),
      apply: (id: string) => call<Theme>('bots:call', 'themes.apply', id),
      reset: () => call<void>('bots:call', 'themes.reset'),
      remove: (id: string) => call<void>('bots:call', 'themes.remove', id),
      onChanged: (listen: () => void) => ipcRenderer.on('ai:theme:changed', () => listen()),
   },
   automations: {
      list: () => call<AutomationView[]>('bots:call', 'automations.list'),
      damaged: () => call<string[]>('bots:call', 'automations.damaged'),
      create: (options: Record<string, unknown>) => call<AutomationView>('bots:call', 'automations.create', options),
      update: (id: string, change: Record<string, unknown>) =>
         call<AutomationView>('bots:call', 'automations.update', id, change),
      remove: (id: string) => call<void>('bots:call', 'automations.remove', id),
      run: (id: string) => call<AutomationRun>('bots:call', 'automations.run', id),
   },
   mobile: {
      status: () => call<MobileStatus>('mobile:status'),
      enable: (on: boolean) => call<MobileStatus>('mobile:enable', on),
      offer: (tailscale?: boolean) =>
         call<{ url: string; qr: string; expires: number }>('mobile:offer', tailscale),
      revoke: (deviceId: string) => call<MobileStatus>('mobile:revoke', deviceId),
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
         agent?: AgentId;
      }) => call<{ id: string; replay: string; sent?: number; reattached: boolean; restored?: boolean }>('pty:spawn', options),
      folder: (id: string) => call<string | undefined>('pty:folder', id),
      move: (id: string, worktreeId: string) => call<void>('pty:move', id, worktreeId),
      agents: () => call<AgentStatus[]>('pty:agents'),
      adopt: (ptyId: string, chatId: string) =>
         call<{ agent: AgentId; worktreeId: string }>('pty:adopt', ptyId, chatId),
      onAgent: (listen: (status: AgentStatus) => void) =>
         ipcRenderer.on('ai:agent:status', (_event, status) => listen(status)),
      write: (id: string, data: string) => ipcRenderer.send('pty:write', id, data),
      resize: (id: string, cols: number, rows: number) =>
         ipcRenderer.send('pty:resize', id, cols, rows),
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
      mergeWays: (id: string) => call<('merge' | 'squash' | 'rebase')[]>('git:merge-ways', id),
      mergePullRequest: (id: string, head: string, how: string) => call<PullRequestView>('git:merge-pr', id, head, how),
      rerunChecks: (id: string) => call<PullRequestView>('git:rerun', id),
      stage: (id: string, paths: string[]) => call<void>('git:stage', id, paths),
      unstage: (id: string, paths: string[]) => call<void>('git:unstage', id, paths),
      discard: (id: string, paths: string[]) => call<void>('git:discard', id, paths),
      commit: (id: string, message: string) => call<void>('git:commit', id, message),
      push: (id: string) => call<void>('git:push', id),
      pullRequest: (id: string) => call<PullRequestView>('git:pr', id),
      pipelines: (id: string, top: number, pipeline?: number) => call<Pipelines>('git:pipelines', id, top, pipeline),
      pipelineSteps: (id: string, run: PipelineRun) => call<PipelineStep[]>('git:pipeline-steps', id, run.project, run.id),
      pipelineLog: (id: string, run: PipelineRun, log: number) => call<{ lines: string[]; cut: boolean }>('git:pipeline-log', id, run.project, run.id, log),
      checkFailure: (id: string, name: string) => call<CheckFailure>('git:check-failure', id, name),
      reviewNotes: (id: string) => call<ReviewNote[]>('git:review-notes', id),
      createPullRequest: (id: string, options: { title: string; body: string; draft: boolean }) =>
         call<PullRequestView>('git:create-pr', id, options),
      generate: (id: string) => call<string>('git:generate', id),
   },
   files: {
      openChatFile: (id: string, path: string, lang: 'en' | 'vi', x: number, y: number) =>
         call<ChatFile | undefined>('files:open-chat', id, path, lang, x, y),
      list: (id: string) => call<string[]>('files:list', id),
      search: (id: string, query: string) => call<FoundLines>('files:search', id, query),
      open: (id: string, path: string, asText = false) => call<OpenedFile>('files:open', id, path, asText),
      save: (id: string, path: string, text: string, version: string) =>
         call<SavedFile>('files:save', id, path, text, version),
      // What an unsaved text changes in the file on disk. VI: Chữ chưa lưu thay đổi gì so với file trên đĩa.
      compare: (id: string, path: string, text: string) => call<string>('files:compare', id, path, text),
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
   chat: {
      open: (chatId: string, worktreeId: string, agent?: AgentId) =>
         call<OpenedChat>('chat:open', chatId, worktreeId, agent),
      send: (chatId: string, text: string, attachments?: ChatAttachment[], mentions?: string[]) =>
         call<void>('chat:send', chatId, text, attachments ?? [], mentions ?? []),
      attach: (chatId: string, name: string, mime: string, base64: string) =>
         call<ChatAttachment>('chat:attach', chatId, name, mime, base64),
      attachmentData: (path: string, mime: string) => call<string>('chat:attachment', path, mime),
      unqueue: (chatId: string, id: string, sendNow = false) =>
         call<void>('chat:unqueue', chatId, id, sendNow),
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
      host: () => call<string>('app:host'),
      // The app menu, from the title bar. VI: Menu của app, từ thanh tiêu đề.
      menu: (x: number, y: number) => ipcRenderer.send('app:menu', x, y),
      terminalHasKeys: (value: boolean) => ipcRenderer.send('app:terminal-has-keys', value),
      // The colour of the window buttons' symbols (Windows). VI: Màu biểu tượng của các nút cửa sổ (Windows).
      captionColour: (colour: string) => ipcRenderer.send('app:caption', colour),
      openLink: (url: string) => ipcRenderer.send('app:open-link', url),
      // A Mermaid diagram as an SVG, undefined when it cannot be drawn. VI: Sơ đồ Mermaid dạng SVG, undefined khi không vẽ được.
      diagram: (code: string, dark: boolean) =>
         ipcRenderer.invoke('app:diagram', code, dark) as Promise<Diagram | undefined>,
      // Restarts into the downloaded Flowie version. VI: Khởi động lại lên bản Flowie đã tải.
      restartToUpdate: () => ipcRenderer.send('app:update-restart'),
      updateWhenIdle: () => ipcRenderer.send('app:update-when-idle'),
      updateNow: () => ipcRenderer.send('app:update-now'),
      keepRunning: () => ipcRenderer.send('app:update-keep-running'),
      // The gear menu's channels (workspace.ts). VI: Các kênh của menu bánh răng (workspace.ts).
      about: () => ipcRenderer.invoke('app:about') as Promise<{ version: string; packaged: boolean }>,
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
            | 'app:update'
            | 'app:update-notice'
            | 'app:keychain'
            | 'app:shown'
            | 'app:open-place'
            | 'app:ask-unsaved'
            | 'app:worktrees-changed'
            | 'app:worktrees-cleaning'
            | 'ai:resync'
            | 'ai:sessions-gone'
            | 'ai:orch:open'
            | 'ai:orch:close',
         listen: (value: any) => void
      ) => ipcRenderer.on(channel, (_event, value) => listen(value)),
   },
};
