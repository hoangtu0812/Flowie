// The AI Workspace channels, on the pane's own webContents.ipc so that no other page can call them, in
// Orca's `<namespace>:<verb>` naming. Every request answers `{ value }` or `{ error }`.
// VI: Các kênh của AI Workspace, gắn vào webContents.ipc của riêng pane nên không trang nào khác gọi được,
// VI: đặt tên theo kiểu `<namespace>:<verb>` của Orca. Mỗi yêu cầu trả về `{ value }` hoặc `{ error }`.
import { clipboard, dialog, Menu, shell, type BaseWindow, type MenuItemConstructorOptions, type WebContents } from 'electron';
import { Worker } from 'node:worker_threads';
import type { HistorySession } from './session-history';
import { commitMessage } from './commit-message';
import { checkFailure, createPullRequest, mergePullRequest, mergeWays, pipelineLog, pipelinesOf, pipelineSteps, pullRequestOf, rerunFailed, reviewNotes } from './hosting';
import { Attachments } from './attachments';
import { app as electronApp } from 'electron';
import { readdir, stat } from 'node:fs/promises';
import { join as nodeJoin } from 'node:path';
import { homedir, hostname } from 'node:os';
import { detectAgents, inspectAgent, skillRuns, startupCommand } from './agents';
import { defaultBaseRef, Problem } from './git';
import { endProcess, folderOf, listProcesses } from './processes';
import { homeFiles, phoneRead, viewedBotHome } from '../mobile/phone';
import {
   commit,
   diffWithText,
   discard,
   inside,
   listFiles,
   MOST_BYTES,
   push,
   sourceStatus,
   stage,
   unstage,
} from './source';
import { agentsOf } from './agent-settings';
import { isChatAgent } from './chat';
import { customInfos } from './chat-acp';
import { inspectChatFile } from './chat-file';
import { commitDetails, commitDiff, fetchAll, history as commitHistory, pull } from './history';
import { applyRows, openDiff } from './patch';
import { searchFiles } from './search';
import { undoable, undoLast, undoOf } from './undo';
import { openFile, realInside, saveFile } from './file-edit';
import { checkSettingsChange } from './settings-check';
import { barAction, keepBrowser, markElements, pickElement } from '../browser';
import type { Mark } from './page-notes';
import { showPdf } from '../guests';
import type { Usage } from './usage';
import type { PaneBots, PaneChats, PaneMobile, Terminals } from '../daemon-link';
import type { BotView } from './bot-types';
import type { Store } from './store';
import type { AgentCare } from '../agent-care';
import { DESK } from './types';
import type {
   AgentId,
   BuiltInAgent,
   ChatAnswer,
   CreateWorktreeRequest,
   OpenedFile,
   Settings,
   WorkspaceSession,
} from './types';
import type { Workspaces } from './workspaces';

const AGENT_IDS = new Set(['claude', 'codex', 'antigravity', 'opencode']);

export type Failure = { vi?: string; en?: string; detail?: string };

async function attempt<T>(act: () => Promise<T> | T): Promise<{ value?: T; error?: Failure }> {
   try {
      return { value: await act() };
   } catch (cause) {
      if (cause instanceof Problem) return { error: { vi: cause.vi, en: cause.en } };
      return { error: { detail: (cause as Error).message } };
   }
}

// What changes a repository, and its name in a question. Quitting in the middle of one would lose it without a word: Git ends with the app.
// VI: Những việc làm thay đổi repository, và tên của nó trong câu hỏi. Thoát giữa chừng sẽ mất việc đó mà không ai biết: Git kết thúc cùng app.
const GIT_WRITES: Record<string, string> = {
   'git:commit': 'commit',
   'git:push': 'push',
   'git:pull': 'pull',
   'git:stage': 'stage',
   'git:unstage': 'unstage',
   'git:discard': 'discard',
   'git:rows': 'stage',
   'git:undo': 'undo',
   'git:create-pr': 'pull request',
   'git:merge-pr': 'merge',
   'worktrees:create': 'worktree',
   'worktrees:remove': 'worktree',
   'worktrees:prune-merged': 'worktree',
};
const writing = new Map<Promise<unknown>, string>();
// Undefined when none runs. A new one may start while the others are waited for. VI: Undefined khi không có việc nào. Việc mới có thể bắt đầu trong lúc chờ.
export const gitWriting = () => (writing.size ? { what: [...new Set(writing.values())].join(', '), done: Promise.allSettled(writing.keys()) } : undefined);

async function sizeOf(folder: string) {
   const files = await readdir(folder, { recursive: true, withFileTypes: true }).catch(() => []);
   const sizes = await Promise.all(files.map((file) => (file.isFile() ? stat(nodeJoin(file.parentPath, file.name)).then(({ size }) => size, () => 0) : 0)));
   return sizes.reduce((a, b) => a + b, 0);
}

const text = (value: unknown, most = 400) =>
   typeof value === 'string' ? value.slice(0, most) : '';

export function answerPane(
   contents: WebContents,
   window: () => BaseWindow,
   {
      workspaces,
      store,
      ptys,
      chats,
      usage,
      mobile,
      bots,
      care,
   }: {
      workspaces: Workspaces;
      store: Store;
      ptys: Terminals;
      chats: PaneChats;
      usage: Usage;
      mobile: PaneMobile;
      bots: PaneBots;
      care: AgentCare;
   }
) {
   const { ipc } = contents;
   const kept = new Attachments(nodeJoin(electronApp.getPath('userData'), 'ai-attachments'));
   const handle = (channel: string, act: (...values: any[]) => unknown) =>
      ipc.handle(channel, (_event, ...values) => {
         const answer = attempt(async () => act(...values));
         const what = GIT_WRITES[channel];
         if (what) {
            writing.set(answer, what);
            void answer.finally(() => writing.delete(answer));
         }
         return answer;
      });

   handle('repos:list', () => workspaces.list());
   handle('repos:pick', async () => {
      const { filePaths } = await dialog.showOpenDialog(window(), {
         properties: ['openDirectory'],
      });
      return filePaths[0] ? workspaces.addRepo(filePaths[0]) : undefined;
   });
   // The folder a terminal is in. What a terminal prints can name any folder, so only one on a drive of this computer is
   // looked at: asking for a network path would send the person's sign-in there.
   // VI: Thư mục mà terminal đang đứng. Thứ terminal in ra có thể nêu bất kỳ thư mục nào, nên chỉ xem thư mục nằm trên ổ đĩa của
   // VI: máy này: hỏi một đường dẫn mạng sẽ gửi thông tin đăng nhập của người dùng tới đó.
   const onThisComputer = (folder: unknown) => {
      const path = text(folder, 4000);
      if (!(process.platform === 'win32' ? /^[a-z]:[\\/]/i : /^\/(?!\/)/).test(path)) throw new Problem('Thư mục này không dùng được.', 'This folder cannot be used.');
      return path;
   };
   handle('repos:git-name', (folder) => workspaces.gitName(onThisComputer(folder)));
   handle('repos:add', (folder) => workspaces.addRepo(onThisComputer(folder)));
   handle('repos:remove', (repoId) => workspaces.removeRepo(text(repoId)));
   handle('repos:hide-found', (repoId) => workspaces.hideFound(text(repoId)));
   handle('repos:reveal', (worktreeId) => workspaces.reveal(text(worktreeId)));

   handle('worktrees:suggest-name', (repoId) => workspaces.suggestName(text(repoId)));
   handle('worktrees:base-ref', (repoId) => workspaces.baseRefs(text(repoId)));
   handle('worktrees:create', (request: CreateWorktreeRequest) =>
      workspaces.create({
         repoId: text(request?.repoId),
         name: text(request?.name, 120) || undefined,
         branch: text(request?.branch, 200) || undefined,
         branchMode: request?.branchMode === 'existing' ? 'existing' : 'new',
         baseRef: text(request?.baseRef, 200) || undefined,
         agent: isChatAgent(request?.agent) ? request.agent : null,
         prompt: text(request?.prompt, 20_000) || undefined,
         parentWorktreeId: text(request?.parentWorktreeId) || undefined,
      })
   );
   handle('worktrees:check-removal', (id) =>
      workspaces.checkRemoval(text(id), ptys.running(text(id)).length)
   );
   handle('worktrees:remove', async (id, force) => {
      await ptys.reserve(text(id), false);
      try {
         return await workspaces.remove(text(id), force === true);
      } finally {
         await ptys.release(text(id));
      }
   });
   // Merged worktrees no worker runs in, for the sidebar's mark and "Clean up merged worktrees".
   // VI: Worktree đã merge mà không worker nào chạy, cho dấu ở sidebar và "Dọn các worktree đã merge".
   handle('worktrees:merged', async () => {
      const merged = (await workspaces.merged()).map(({ id }) => id);
      const busy = new Set(await ptys.busy(merged));
      return merged.filter((id) => !busy.has(id));
   });
   // Removes the merged worktrees the person confirmed, each checked again right before it stops; one that
   // fails or is no longer merged does not stop the others and is answered with its reason.
   // VI: Xoá các worktree đã merge người dùng xác nhận, mỗi cái kiểm tra lại ngay trước khi dừng; cái bị lỗi hoặc
   // VI: không còn đã merge không chặn các cái khác và được trả về kèm lý do.
   // The dialog is told which one it is at, and "Cancel" stops it before git starts on a worktree; `kept` are those
   // it did not get to. VI: Hộp thoại được báo đang ở cái nào, và "Huỷ" dừng trước khi git bắt đầu với một worktree;
   // VI: `kept` là những cái chưa làm tới.
   let stopPruning = false;
   handle('worktrees:stop-pruning', () => void (stopPruning = true));
   handle('worktrees:prune-merged', async (ids) => {
      stopPruning = false;
      const failed: { id: string; error: Failure }[] = [];
      const kept: string[] = [];
      const chosen = Array.isArray(ids) ? ids.map((one) => text(one)) : [];
      for (const [index, id] of chosen.entries()) {
         const step = (deleting: boolean) => {
            if (stopPruning) {
               kept.push(id);
               throw new Problem('Đã dừng dọn.', 'The clean-up was stopped.');
            }
            if (!contents.isDestroyed()) contents.send('app:worktrees-cleaning', { at: index + 1, of: chosen.length, deleting });
         };
         // Checked before anything stops, then again under the reservation (`remove` with `merged`).
         // VI: Kiểm tra trước khi dừng bất cứ gì, rồi kiểm tra lại khi đã giữ chỗ (`remove` với `merged`).
         const { error } = await attempt(async () => {
            step(false);
            if (!(await workspaces.isMerged(id))) {
               throw new Problem(
                  'Worktree này không còn đã merge và sạch.',
                  'This worktree is no longer merged and clean.'
               );
            }
            await ptys.reserve(id, true);
            try {
               await workspaces.remove(id, false, { merged: true, beforeGit: () => step(true) });
            } finally {
               await ptys.release(id);
            }
         });
         if (error && !kept.includes(id)) failed.push({ id, error });
      }
      return { failed, kept };
   });
   handle('worktrees:set-parent', (id, parentId) =>
      workspaces.setParent(text(id), text(parentId) || null)
   );
   handle('worktrees:update-meta', (id, change) => {
      const allowed = ['displayName', 'isPinned', 'isUnread', 'lastActivityAt'] as const;
      const clean = Object.fromEntries(
         allowed.filter((key) => change && key in change).map((key) => [key, change[key]])
      );
      workspaces.updateMeta(text(id), clean);
   });
   // Only a worktree the app lists is opened, by its id. VI: Chỉ mở worktree app đang liệt kê, theo id.
   handle('worktrees:open-folder', async (id) => {
      const listed = (await workspaces.list()).flatMap(({ worktrees }) => worktrees);
      const worktree = listed.find((one) => one.id === text(id));
      if (!worktree) throw new Problem('Worktree này không còn nữa.', 'This worktree is gone.');
      const failure = await shell.openPath(worktree.path);
      if (failure) throw new Error(failure);
   });

   // Source control and files of a worktree, named by its id; the folder comes from the list.
   // VI: Quản lý mã nguồn và file của một worktree, gọi theo id; thư mục lấy từ danh sách.
   const worktreeOf = async (id: unknown) => {
      const listing = (await workspaces.list()).find(({ worktrees }) =>
         worktrees.some((one) => one.id === text(id))
      );
      const worktree = listing?.worktrees.find((one) => one.id === text(id));
      if (!listing || !worktree)
         throw new Problem('Worktree này không còn nữa.', 'This worktree is gone.');
      return { repo: listing.repo, worktree };
   };
   const files = (value: unknown) =>
      (Array.isArray(value) ? value : [])
         .filter((one): one is string => typeof one === 'string')
         .slice(0, 2000);
   handle('git:status', async (id) => {
      const { repo, worktree } = await worktreeOf(id);
      const base = worktree.baseRef ?? repo.worktreeBaseRef ?? (await defaultBaseRef(repo.path));
      return { ...(await sourceStatus(worktree.path, base)), undo: await undoOf(worktree.path) };
   });
   handle('git:diff', async (id, file, staged) => {
      const root = (await worktreeOf(id)).worktree.path;
      return { ...(await openDiff(root, text(file, 2000), staged === true)), undo: await undoOf(root) };
   });
   // Part of a file: rows of the diff the pane shows, checked against the diff as it is now (patch.ts).
   // VI: Một phần file: các dòng của diff pane đang hiện, đối chiếu với diff hiện tại (patch.ts).
   handle('git:rows', async (id, file, action, version, rows) => {
      if (action !== 'stage' && action !== 'unstage' && action !== 'discard') throw new Error('Not an action');
      const root = (await worktreeOf(id)).worktree.path;
      const path = text(file, 2000);
      const picked = (Array.isArray(rows) ? rows : []).filter(Number.isInteger) as number[];
      return undoable(root, { kind: action, what: path }, action === 'discard' ? [path] : [], () =>
         applyRows(root, path, action, text(version, 64), picked)
      );
   });
   handle('git:undo', async (id, kind, what) => undoLast((await worktreeOf(id)).worktree.path, { kind, what }));
   handle('git:history', async (id, most, known) =>
      commitHistory((await worktreeOf(id)).worktree.path, Math.min(20_000, Math.max(1, Number(most) || 2000)), text(known, 64) || undefined)
   );
   handle('git:commit-details', async (id, hash) => commitDetails((await worktreeOf(id)).worktree.path, text(hash, 64)));
   handle('git:commit-diff', async (id, hash, file, from) =>
      commitDiff((await worktreeOf(id)).worktree.path, text(hash, 64), text(file, 2000), text(from, 2000) || undefined)
   );
   handle('git:fetch', async (id) => fetchAll((await worktreeOf(id)).worktree.path));
   handle('git:pull', async (id) => {
      const root = (await worktreeOf(id)).worktree.path;
      return undoable(root, { kind: 'pull', what: '' }, [], () => pull(root));
   });
   const whole = (list: string[]) => (list.length === 1 ? list[0] : `${list.length} files`);
   handle('git:stage', async (id, list) => {
      const root = (await worktreeOf(id)).worktree.path;
      return undoable(root, { kind: 'stage', what: whole(files(list)) }, [], () => stage(root, files(list)));
   });
   handle('git:unstage', async (id, list) => {
      const root = (await worktreeOf(id)).worktree.path;
      return undoable(root, { kind: 'unstage', what: whole(files(list)) }, [], () => unstage(root, files(list)));
   });
   handle('git:discard', async (id, list) => {
      const root = (await worktreeOf(id)).worktree.path;
      files(list).forEach((file) => inside(root, file));
      return undoable(root, { kind: 'discard', what: whole(files(list)) }, files(list), () => discard(root, files(list)));
   });
   handle('git:commit', async (id, message) => {
      const root = (await worktreeOf(id)).worktree.path;
      const words = text(message, 20_000);
      return undoable(root, { kind: 'commit', what: words.trim().split('\n')[0].slice(0, 80) }, [], () => commit(root, words));
   });
   handle('git:push', async (id) => push((await worktreeOf(id)).worktree.path));
   // Pull requests and checks (hosting.ts), and Generate (commit-message.ts).
   // VI: Pull request và checks (hosting.ts), và Generate (commit-message.ts).
   handle('git:pr', async (id) => {
      const { worktree } = await worktreeOf(id);
      return pullRequestOf(worktree.path, worktree.branch);
   });
   handle('git:create-pr', async (id, options: { title?: unknown; body?: unknown; draft?: unknown }) => {
      const { repo, worktree } = await worktreeOf(id);
      const base = worktree.baseRef ?? repo.worktreeBaseRef ?? (await defaultBaseRef(repo.path));
      return createPullRequest(worktree.path, {
         title: text(options?.title, 250),
         body: text(options?.body, 60_000),
         base,
         draft: options?.draft === true,
      });
   });
   handle('git:merge-pr', async (id, head, how) => {
      const { worktree } = await worktreeOf(id);
      if (how !== 'merge' && how !== 'squash' && how !== 'rebase') throw new Error('Not a way to merge');
      return mergePullRequest(worktree.path, worktree.branch, text(head, 64), how);
   });
   handle('git:merge-ways', async (id) => mergeWays((await worktreeOf(id)).worktree.path));
   handle('git:rerun', async (id) => {
      const { worktree } = await worktreeOf(id);
      return rerunFailed(worktree.path, worktree.branch);
   });
   handle('git:pipelines', async (id, top, pipeline) =>
      pipelinesOf((await worktreeOf(id)).worktree.path, Math.min(Math.max(Number(top) || 25, 1), 1000), Number.isSafeInteger(pipeline) ? (pipeline as number) : undefined));
   handle('git:pipeline-steps', async (id, project, run) => pipelineSteps((await worktreeOf(id)).worktree.path, text(project, 36), Number(run)));
   handle('git:pipeline-log', async (id, project, run, log) => pipelineLog((await worktreeOf(id)).worktree.path, text(project, 36), Number(run), Number(log)));
   handle('git:check-failure', async (id, name) => {
      const { worktree } = await worktreeOf(id);
      return checkFailure(worktree.path, worktree.branch, text(name, 300));
   });
   handle('git:review-notes', async (id) => {
      const { worktree } = await worktreeOf(id);
      return reviewNotes(worktree.path, worktree.branch);
   });
   handle('git:generate', async (id) =>
      commitMessage((await worktreeOf(id)).worktree.path, store.get().settings.defaultAgent ?? 'claude')
   );
   // A bot's chat ("bot::<folder>") works in the bot's home, which only the daemon's bot list knows. Its Files tab
   // lists and reads with the phone's rules (mobile/phone.ts): nothing outside the home, even through a link, and
   // no file that usually holds secrets.
   // VI: Chat của bot ("bot::<thư mục>") làm việc trong nhà của bot, chỉ danh sách bot của daemon biết. Tab Files của
   // VI: bot liệt kê và đọc theo quy tắc của điện thoại (mobile/phone.ts): không gì ngoài nhà của bot, kể cả qua liên
   // VI: kết, và không file nào thường chứa bí mật.
   // Only the bots open in each window, by id, as the window says when one opens or closes (bots:viewing).
   // VI: Chỉ những bot đang mở trong mỗi cửa sổ, theo id, do cửa sổ báo khi mở hay đóng một bot (bots:viewing).
   const viewing = new Map<number, string[]>();
   ipc.handle('bots:viewing', (event, botIds) => attempt(() => void viewing.set(event.sender.id, (Array.isArray(botIds) ? botIds : []).map((id) => text(id)))));
   const botHome = async (sender: number, id: string) => {
      const shown = viewing.get(sender) ?? [];
      return viewedBotHome((await bots.call('bots.list', [])) as BotView[], shown, id);
   };
   ipc.handle('files:open-chat', (event, id, reference, lang, x, y) =>
      attempt(async () => {
         const scope = text(id);
         const rootOf = async () => scope.startsWith('bot::')
            ? botHome(event.sender.id, scope)
            : (await worktreeOf(scope)).worktree.path;
         const file = text(reference, 32768);
         const found = await inspectChatFile(await rootOf(), file);
         if (found.tab) return found.tab;

         type Action = 'open' | 'show' | 'copy';
         const action = await new Promise<Action | undefined>((choose) => {
            const item = (action: Action, en: string, vi: string): MenuItemConstructorOptions =>
               ({ id: action, label: lang === 'vi' ? vi : en, click: () => choose(action) });
            // The real path heads the menu: a Markdown label can show one path and point at another.
            // `&` is doubled so Windows does not read it as a menu shortcut.
            // VI: Đường dẫn thật đứng đầu menu: nhãn Markdown có thể hiện một đường dẫn nhưng trỏ tới đường dẫn khác.
            // VI: `&` được nhân đôi để Windows không hiểu nó là phím tắt menu.
            const menu = Menu.buildFromTemplate([
               { id: 'path', label: found.full.replaceAll('&', '&&'), enabled: false },
               { type: 'separator' },
               ...(found.openWithDefault ? [item('open', 'Open with default app', 'Mở bằng ứng dụng mặc định')] : []),
               item('show', 'Show in folder', 'Hiện trong thư mục'),
               item('copy', 'Copy path', 'Sao chép đường dẫn'),
            ]);
            menu.popup({
               window: window(),
               x: Number.isFinite(x) ? Math.round(x) : undefined,
               y: Number.isFinite(y) ? Math.round(y) : undefined,
               callback: () => setImmediate(() => choose(undefined)),
            });
         });
         if (action === 'copy') clipboard.writeText(found.full);
         if (action === 'show' || action === 'open') {
            // The path or bot on screen may have changed while the native menu was open.
            // VI: Đường dẫn hoặc bot trên màn hình có thể đã đổi khi menu hệ thống đang mở.
            const current = await inspectChatFile(await rootOf(), file);
            if (current.full !== found.full || (action === 'open' && !current.openWithDefault)) {
               throw new Problem('File đã thay đổi. Hãy bấm lại vào đường dẫn.', 'The file changed. Click the path again.');
            }
            if (action === 'show') shell.showItemInFolder(current.full);
            else {
               const failure = await shell.openPath(current.full);
               if (failure) throw new Error(failure);
            }
         }
      })
   );
   ipc.handle('files:search', (_event, id, query) =>
      attempt(async () => searchFiles((await worktreeOf(id)).worktree.path, text(query, 1000)))
   );
   ipc.handle('files:list', (event, id) =>
      attempt(async () =>
         text(id).startsWith('bot::')
            ? homeFiles(await botHome(event.sender.id, text(id)))
            : listFiles((await worktreeOf(id)).worktree.path)
      )
   );
   // A bot's file is read by the phone's rules and only shown. VI: File của bot đọc theo quy tắc của điện thoại và chỉ để xem.
   ipc.handle('files:open', (event, id, file, asText) =>
      attempt(async (): Promise<OpenedFile> => {
         if (!text(id).startsWith('bot::')) return openFile((await worktreeOf(id)).worktree.path, text(file, 2000), asText === true);
         const read = await phoneRead(await botHome(event.sender.id, text(id)), text(file, 2000));
         return { kind: 'text', text: read, size: Buffer.byteLength(read), version: '', editable: false };
      })
   );
   handle('files:save', async (id, file, content, version) => {
      if (typeof content !== 'string' || content.length > MOST_BYTES * 2) {
         throw new Problem('File quá lớn để lưu ở đây.', 'This file is too large to save here.');
      }
      return saveFile((await worktreeOf(id)).worktree.path, text(file, 2000), content, text(version, 64));
   });
   handle('files:compare', async (id, file, content) =>
      diffWithText((await worktreeOf(id)).worktree.path, text(file, 2000), text(content, MOST_BYTES * 2))
   );
   handle('files:show-pdf', async (id, file, guest) => showPdf(contents, text(guest, 64), await realInside((await worktreeOf(id)).worktree.path, text(file, 2000))));
   // A picture or PDF in the person's own app; anything else is shown in its folder, since opening it could run it.
   // VI: Ảnh hoặc PDF mở bằng ứng dụng của người dùng; thứ khác chỉ hiện trong thư mục, vì mở nó có thể là chạy nó.
   handle('files:open-outside', async (id, file) => {
      const found = await inspectChatFile((await worktreeOf(id)).worktree.path, text(file, 2000));
      if (!found.openWithDefault) return shell.showItemInFolder(found.full);
      const failure = await shell.openPath(found.full);
      if (failure) throw new Error(failure);
   });

   handle('agents:detect', async () => (await Promise.all([detectAgents(), customInfos(agentsOf(store.get().settings).custom)])).flat());
   // Newer CLI versions and updating one (agent-care.ts). VI: Bản CLI mới và việc cập nhật (agent-care.ts).
   handle('agents:versions', () => care.versions);
   handle('agents:check-versions', () => care.check());
   handle('agents:update', (agent: BuiltInAgent) => {
      if (!AGENT_IDS.has(agent)) throw new Problem('Agent không hợp lệ.', 'This agent is not valid.');
      return care.update(agent);
   });
   // The saved chats and their attachments: how many bytes, and their folder. VI: Các chat đã lưu cùng file đính kèm: bao nhiêu byte, và thư mục của chúng.
   const chatFolder = nodeJoin(electronApp.getPath('userData'), 'ai-chats');
   handle('chats:size', async () => (await Promise.all([chatFolder, nodeJoin(electronApp.getPath('userData'), 'ai-attachments')].map(sizeOf))).reduce((a, b) => a + b));
   handle('chats:folder', async () => {
      const failure = await shell.openPath(chatFolder);
      if (failure) throw new Error(failure);
   });
   handle('agents:skill-runs', () => skillRuns(electronApp.getPath('userData')));
   handle('agents:inspect', (agent: BuiltInAgent) => {
      if (!AGENT_IDS.has(agent)) {
         throw new Problem('Agent không hợp lệ.', 'This agent is not valid.');
      }
      return inspectAgent(agent);
   });
   handle('agents:startup-command', (agent: BuiltInAgent, prompt) =>
      AGENT_IDS.has(agent) ? startupCommand(agent, text(prompt, 20_000)) : undefined
   );

   // The computer's name, which a bot's Settings show. VI: Tên máy, hiện trong Settings của bot.
   handle('app:host', () => hostname());
   handle('session:get', () => store.get().session);
   // Sent, not asked: arrives in order before a quit, which writes the file (mayQuit flushes it).
   // VI: Gửi chứ không hỏi: tới đúng thứ tự trước khi thoát, lúc đó file được ghi (mayQuit gọi flush).
   ipc.on('session:set', (_event, session: WorkspaceSession) => {
      if (session && typeof session === 'object')
         store.update((state) => (state.session = session));
   });
   handle('settings:get', () => store.get().settings);
   // Settings › General › Workspace folder: the system's folder picker, then the same checks as any change. Nothing is
   // saved when the picker is closed.
   // VI: Settings › General › Thư mục workspace: hộp chọn thư mục của hệ thống, rồi cùng các bước kiểm tra như mọi thay
   // VI: đổi. Đóng hộp chọn thì không lưu gì.
   handle('settings:pick-workspace-dir', async () => {
      const { filePaths, canceled } = await dialog.showOpenDialog(window(), {
         defaultPath: store.get().settings.workspaceDir,
         properties: ['openDirectory', 'createDirectory'],
      });
      if (canceled || !filePaths[0]) return store.get().settings;
      const change = await checkSettingsChange({ workspaceDir: filePaths[0] }, store.get().settings);
      store.update((state) => {
         state.settings = { ...state.settings, ...change };
      });
      return store.get().settings;
   });
   // Worktrees from other tools that the person chose to keep hidden: how many, and showing them again.
   // VI: Worktree từ công cụ khác mà người dùng chọn giữ ẩn: bao nhiêu, và hiện lại chúng.
   handle('repos:hidden-count', () => workspaces.hiddenCount());
   handle('repos:show-hidden', () => workspaces.showHidden());
   // Every change is checked before it is saved (settings-check.ts); a refused one changes nothing.
   // VI: Mọi thay đổi được kiểm tra trước khi lưu (settings-check.ts); thay đổi bị từ chối không đổi gì.
   handle('settings:set', async (raw: unknown) => {
      const change = await checkSettingsChange(raw, store.get().settings);
      store.update((state) => {
         state.settings = { ...state.settings, ...change };
      });
      // Written now: the daemon reads the settings from the file. VI: Ghi ngay: daemon đọc cài đặt từ file.
      store.flush();
      // A provider turned on is read at once; one turned off leaves the bar. VI: Bật thì đọc ngay; tắt thì rời thanh.
      if (change.usage) void usage.refresh();
      if (change.agents) care.stayAwake();
   });

   // A terminal starts in the folder of a worktree the app lists, never in a folder the pane names.
   // VI: Terminal mở trong thư mục của worktree app đang liệt kê, không bao giờ ở thư mục pane tự nêu.
   // A bot's terminal ("bot::<folder>") starts in the bot's home: the daemon, which knows the bots, fills in the
   // folder and refuses a bot that does not exist.
   // VI: Terminal của bot ("bot::<thư mục>") mở trong thư mục nhà của bot: daemon, nơi biết các bot, điền thư mục
   // VI: và từ chối bot không tồn tại.
   // One on the shared desk starts in the home folder. VI: Terminal ở Bàn chung mở tại thư mục nhà.
   handle('pty:spawn', async (options) => {
      const desk = options?.worktreeId === DESK;
      const bot = text(options?.worktreeId).startsWith('bot::');
      const listed = bot || desk ? [] : (await workspaces.list()).flatMap(({ worktrees }) => worktrees);
      const worktree = bot || desk
         ? { id: text(options?.worktreeId), path: desk ? homedir() : '' }
         : listed.find((one) => one.id === text(options?.worktreeId));
      if (!worktree) throw new Problem('Worktree này không còn nữa.', 'This worktree is gone.');
      if (!bot && !desk) workspaces.updateMeta(worktree.id, { lastActivityAt: Date.now() });
      return ptys.spawn({
         ptyId: text(options?.ptyId) || undefined,
         worktreeId: worktree.id,
         cwd: worktree.path,
         paneKey: text(options?.paneKey),
         cols: Number(options?.cols) || 80,
         rows: Number(options?.rows) || 24,
         command: text(options?.command, 20_000) || undefined,
         agent: AGENT_IDS.has(options?.agent) ? options.agent : undefined,
      });
   });
   // The daemon's terminal agents, and "Continue in chat". VI: Agent trong terminal của daemon, và "Continue in chat".
   handle('pty:agents', () => ptys.agents());
   // A daemon kept from an older version has no such method. VI: Daemon còn giữ từ bản cũ không có method này.
   const orOlder = <T,>(asked: Promise<T>, vi: string, en: string) =>
      asked.catch((cause: Error) => {
         if (!/Unknown method/.test(cause.message)) throw cause;
         throw new Problem(
            `Các phiên đang chạy còn thuộc bản Flowie trước. Đóng chúng hoặc khởi động lại Flowie để ${vi}.`,
            `The running sessions still belong to the previous Flowie version. Close them or restart Flowie to ${en}.`
         );
      });
   const sessions = () => orOlder(ptys.processes(), 'xem tiến trình', 'see processes');
   handle('pty:folder', async (id) => {
      const holder = (await sessions()).roots.find(({ ptyId }) => ptyId === id)?.pid;
      return holder && folderOf(holder);
   });
   handle('pty:move', async (id, worktreeId) => {
      const place = text(worktreeId);
      if (place !== DESK && !(await workspaces.list()).some(({ worktrees }) => worktrees.some((one) => one.id === place))) {
         throw new Problem('Worktree này không còn nữa.', 'This worktree is gone.');
      }
      await orOlder(ptys.move(text(id, 64), place), 'chuyển terminal', 'move a terminal');
   });
   handle('processes:list', async () => listProcesses(await sessions()));
   handle('processes:end', async (pid, startedAt, how) => {
      if (how !== 'stop' && how !== 'quit' && how !== 'force') throw new Problem('Yêu cầu không hợp lệ.', 'This request is not valid.');
      await endProcess(await sessions(), Number(pid), text(startedAt, 64), how);
   });
   handle('pty:adopt', (ptyId, chatId) => {
      if (!/^[0-9a-f-]{36}$/i.test(text(chatId, 64))) throw new Problem('Mã chat không hợp lệ.', 'This chat id is not valid.');
      return ptys.adopt(text(ptyId, 64), text(chatId, 64));
   });
   ipc.on('pty:write', (_event, id, data) => ptys.write(text(id), data));
   ipc.on('pty:resize', (_event, id, cols, rows) => ptys.resize(text(id), cols, rows));
   ipc.on('pty:read', (_event, id, count) => ptys.read(text(id), count));
   handle('pty:kill', (id) => ptys.kill(text(id)));
   // Native chats. A chat opens only in a worktree the app lists; its agent runs in that folder.
   // VI: Chat native. Chat chỉ mở trong worktree app đang liệt kê; agent chạy trong thư mục đó.
   handle('chat:open', async (chatId, worktreeId, agent) => {
      // A bot's chat runs in its home, which the daemon knows. VI: Chat của bot chạy trong thư mục nhà, daemon biết chỗ đó.
      if (typeof worktreeId === 'string' && worktreeId.startsWith('bot::')) {
         return chats.open(text(chatId, 64), text(worktreeId, 200), isChatAgent(agent) ? agent : 'claude');
      }
      // One on the shared desk runs in the home folder. VI: Chat ở Bàn chung chạy trong thư mục nhà.
      if (worktreeId === DESK) return chats.open(text(chatId, 64), DESK, isChatAgent(agent) ? agent : 'claude', homedir());
      const { worktree } = await worktreeOf(worktreeId);
      workspaces.updateMeta(worktree.id, { lastActivityAt: Date.now() });
      return chats.open(
         text(chatId, 64),
         worktree.id,
         isChatAgent(agent) ? agent : 'claude',
         worktree.path
      );
   });
   handle('chat:send', (chatId, message, attachments, mentions) =>
      chats.message(
         text(chatId, 64),
         text(message, 100_000),
         kept.check(attachments),
         Array.isArray(mentions) ? mentions.slice(0, 20).map((id) => text(id, 64)) : []
      )
   );
   // A picked, dropped or pasted file, kept for the chat. VI: File đã chọn, kéo thả hay dán, được giữ cho chat.
   handle('chat:attach', (chatId, name, mime, base64) =>
      kept.save(text(chatId, 64), text(name, 200), text(mime, 100), text(base64, 20_000_000))
   );
   handle('chat:attachment', (path, mime) => kept.dataUrl(text(path, 2000), text(mime, 100)));
   handle('chat:unqueue', (chatId, id, sendNow) =>
      chats.unqueue(text(chatId, 64), text(id, 64), sendNow === true)
   );
   handle('chat:answer', (chatId, approvalId, answer: ChatAnswer) =>
      chats.answer(text(chatId, 64), text(approvalId, 200), {
         decision: ['allow', 'allow-session', 'deny'].includes(answer?.decision)
            ? answer.decision
            : 'deny',
         message: text(answer?.message, 4000) || undefined,
         answers:
            answer?.answers && typeof answer.answers === 'object'
               ? Object.fromEntries(
                    Object.entries(answer.answers)
                       .slice(0, 20)
                       .map(([key, value]) => [text(key, 2000), text(value, 4000)])
                 )
               : undefined,
      })
   );
   handle('chat:stop', (chatId) => chats.stop(text(chatId, 64)));
   handle('browser:keep', (worktreeId, key) => keepBrowser(contents, text(worktreeId, 2000), text(key, 64)));
   handle('browser:bar', (worktreeId, act, address) => barAction(text(worktreeId, 2000), text(act, 20), text(address, 8000)));
   const marksOf = (marks: unknown): Mark[] => (Array.isArray(marks) ? marks.slice(0, 20).map(({ id, n }) => ({ id: Number(id), n: Number(n) })) : []);
   handle('browser:pick', (worktreeId, marks) => pickElement(text(worktreeId, 2000), marksOf(marks)));
   handle('browser:marks', (worktreeId, marks, stop) => markElements(text(worktreeId, 2000), marksOf(marks), stop === true));
   // A daemon kept from an older version has no such method. VI: Daemon còn giữ từ bản cũ không có method này.
   handle('browser:access', () => chats.browserAccess().catch(() => []));
   handle('browser:stop', (chatId) => chats.stopBrowser(text(chatId, 64)));
   handle('chat:configure', (chatId, change) =>
      chats.configure(text(chatId, 64), {
         model: text(change?.model, 200) || undefined,
         permissionMode: change?.permissionMode,
         effort: text(change?.effort, 20) || undefined,
         agent: isChatAgent(change?.agent) ? change.agent : undefined,
      })
   );
   handle('chat:fork', (chatId) => chats.forkCommand(text(chatId, 64)));
   handle('chat:spent', (chatId) => chats.spentIn(text(chatId, 64)));
   // Phones: the daemon pairs them; the pane only asks. VI: Điện thoại: daemon ghép đôi; pane chỉ hỏi.
   handle('bots:call', (method, ...args) => bots.call(text(method, 64), args));
   handle('rooms:post', (roomId, talkId, message, attachments) =>
      bots.post(text(roomId, 64), text(talkId, 64), text(message, 100_000), kept.check(attachments))
   );
   // Agent session history (session-history.ts), read in a worker so the window never waits on it.
   // VI: Lịch sử phiên agent (session-history.ts), đọc trong worker để cửa sổ không phải chờ.
   let history: Worker | undefined;
   let nextAsk = 1;
   const waiting = new Map<number, { resolve: (value: unknown) => void; reject: (cause: Error) => void }>();
   const known = new Map<string, HistorySession>();
   const askHistory = <T>(kind: 'list' | 'transcript', key?: string) => {
      if (!history) {
         history = new Worker(nodeJoin(__dirname, 'session-history-worker.js').replace(/app\.asar([\\/])/, 'app.asar.unpacked$1'));
         history.on('message', ({ id, value, error }: { id: number; value?: unknown; error?: string }) => {
            const wait = waiting.get(id);
            waiting.delete(id);
            if (error) wait?.reject(new Error(error));
            else wait?.resolve(value);
         });
         history.on('error', (cause) => {
            for (const [, wait] of waiting) wait.reject(cause);
            waiting.clear();
            history = undefined;
         });
         history.unref();
      }
      const id = nextAsk++;
      return new Promise<T>((resolve, reject) => {
         waiting.set(id, { resolve: resolve as (value: unknown) => void, reject });
         history!.postMessage({ id, kind, key });
      });
   };
   handle('history:list', async () => {
      const sessions = await askHistory<(HistorySession & { search: string })[]>('list');
      known.clear();
      for (const session of sessions) known.set(session.key, session);
      return sessions;
   });
   const sessionOf = (key: unknown) => {
      const session = known.get(text(key, 200));
      if (!session) throw new Problem('Không còn thấy phiên này.', 'This session is no longer there.');
      return session;
   };
   // Resume in New Chat, or Hand off to agent: a chat in the worktree, with what was said.
   // VI: Resume in New Chat, hoặc Hand off to agent: một chat trong worktree, mang theo những gì đã nói.
   handle('history:adopt', async (key, chatId, worktreeId, agent) => {
      const session = sessionOf(key);
      const listed = (await workspaces.list()).flatMap(({ worktrees }) => worktrees);
      const worktree = listed.find((one) => one.id === text(worktreeId));
      if (!worktree) throw new Problem('Hãy mở một worktree trước.', 'Open a worktree first.');
      if (!/^[0-9a-f-]{36}$/i.test(text(chatId, 64))) throw new Problem('Mã chat không hợp lệ.', 'This chat id is not valid.');
      const to: AgentId = isChatAgent(agent) ? agent : session.agent;
      const records = await askHistory<unknown[]>('transcript', session.key);
      const resume = to === session.agent;
      return chats.adopt(
         text(chatId, 64),
         worktree.id,
         to,
         resume ? session.sessionId : undefined,
         records,
         resume ? 'Resumed from the session history.' : `Handed off from ${session.agent === 'codex' ? 'Codex' : 'Claude Code'}.`
      );
   });
   // View Log: the session's own file. VI: View Log: chính file của phiên.
   handle('history:open-log', async (key) => {
      const session = sessionOf(key);
      const failed = await shell.openPath(session.file);
      if (failed) shell.showItemInFolder(session.file);
   });
   // "Import from another app": the old bot's folder, chosen by the person. VI: "Import from another app": thư mục bot cũ do người dùng chọn.
   handle('bots:pick-folder', async () => {
      const { filePaths } = await dialog.showOpenDialog(window(), { properties: ['openDirectory'] });
      return filePaths[0];
   });
   // owner.md of the shared notes, in the person's own editor; the page never names the file.
   // VI: owner.md của ghi chú chung, trong trình soạn thảo của người dùng; trang không bao giờ nêu file.
   handle('notes:open-owner', async () => {
      const file = String(await bots.call('notes.ownerFile', []));
      if (await shell.openPath(file)) shell.showItemInFolder(file);
   });
   handle('mobile:status', () => mobile.status());
   handle('mobile:enable', (on) => mobile.enable(on === true));
   handle('mobile:offer', (tailscale) => mobile.offer(tailscale === true ? true : tailscale === false ? false : undefined));
   handle('mobile:revoke', (deviceId) => mobile.revoke(text(deviceId, 64)));
   // Plan usage starts being read when the pane first asks for it. VI: Usage bắt đầu được đọc khi pane hỏi lần đầu.
   let usageStarted = false;
   handle('usage:get', () => {
      if (!usageStarted) {
         usageStarted = true;
         usage.start();
      }
      return usage.all();
   });
   handle('usage:refresh', () => usage.refresh(true));
   handle('chat:close', (chatId) => chats.close(text(chatId, 64)));
}
