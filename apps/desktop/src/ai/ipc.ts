// The AI Workspace channels, on the pane's own webContents.ipc so that no other page can call them,
// named `<namespace>:<verb>`. Every request answers `{ value }` or `{ error }`.
// VI: Các kênh của AI Workspace, gắn vào webContents.ipc của riêng pane nên không trang nào khác gọi được,
// VI: đặt tên theo kiểu `<namespace>:<verb>`. Mỗi yêu cầu trả về `{ value }` hoặc `{ error }`.
import { clipboard, dialog, Menu, shell, type BaseWindow, type MenuItemConstructorOptions, type WebContents } from 'electron';
import { SessionReader } from './session-reader';
import { commitMessage, commitWriter } from './commit-message';
import { checkFailure, createPullRequest, mergePullRequest, mergeWays, pipelineLog, pipelinePlan, pipelinesOf, pipelineSteps, pullRequestOf, pullRowsOf, rerunFailed, reviewNotes } from './hosting';
import { Attachments } from './attachments';
import { placesOf } from './chat-place';
import { restsOf } from './chat-rest';
import { app as electronApp } from 'electron';
import { readdir, stat } from 'node:fs/promises';
import { existsSync, writeFileSync } from 'node:fs';
import { isAbsolute, join as nodeJoin } from 'node:path';
import { homedir } from 'node:os';
import { detectAgents, inspectAgent, skillRuns, startupCommand } from './agents';
import { defaultBaseRef, isThere, Problem } from './git';
import { FlowieProblem, flowieAddress, type FlowieTrouble } from './flowie';
import type { FlowieLink } from './flowie-link';
import { endProcess, folderOf, listProcesses } from './processes';
import {
   commit,
   diffWithText,
   discard,
   inside,
   listFiles,
   MOST_BYTES,
   push,
   changesOf,
   headOf,
   sourceStatus,
   stage,
   unstage,
} from './source';
import { agentsOf } from './agent-settings';
import { isChatAgent } from './custom-agent';
import { oldChats, withOldChats, withoutBots } from './old-bots';
import { customInfos } from './chat-acp';
import { inspectChatFile } from './chat-file';
import { branchesOf, commitDetails, commitDiff, fetchAll, history as commitHistory, pull, switchBranch } from './history';
import { inThread } from './colours';
import { abortMerge, bringIn, conflictOf, finishMerge, mergeOf, resolveConflict } from './merge';
import { applyRows, lookAt, openDiff } from './patch';
import { searchFiles } from './search';
import { undoable, undoLast, undoOf } from './undo';
import { openFile, realInside, saveFile } from './file-edit';
import { checkSettingsChange } from './settings-check';
import { barAction, keepBrowser, markElements, pickElement } from '../browser';
import { cancelPeople, connectPeople, doPeople, peopleState, reopenPeople, signOutPeople, watchPeople } from '../people';
import type { Mark } from './page-notes';
import { showPdf } from '../guests';
import type { Usage } from './usage';
import type { PaneCalls, PaneChats, PaneMobile, Terminals } from '../daemon-link';
import type { Store } from './store';
import type { AgentCare } from '../agent-care';
import { DESK } from './types';
import type {
   AgentId,
   BuiltInAgent,
   ChatAnswer,
   ChatMove,
   CreateWorktreeRequest,
   OpenedFile,
   WorkspaceSession,
} from './types';
import { worktreeId, type Workspaces } from './workspaces';

const AGENT_IDS = new Set(['claude', 'codex', 'antigravity', 'opencode']);

export type Failure = { vi?: string; en?: string; detail?: string; flowie?: FlowieTrouble };

async function attempt<T>(act: () => Promise<T> | T): Promise<{ value?: T; error?: Failure }> {
   try {
      return { value: await act() };
   } catch (cause) {
      if (cause instanceof Problem) return { error: { vi: cause.vi, en: cause.en, ...(cause instanceof FlowieProblem && { flowie: cause.kind }) } };
      return { error: { detail: (cause as Error).message } };
   }
}

// What changes a repository, and its name in a question. Quitting in the middle of one would lose it without a word: Git ends with the app.
// VI: Những việc làm thay đổi repository, và tên của nó trong câu hỏi. Thoát giữa chừng sẽ mất việc đó mà không ai biết: Git kết thúc cùng app.
const GIT_WRITES: Record<string, string> = {
   'git:commit': 'commit',
   'git:push': 'push',
   'git:pull': 'pull',
   'git:switch': 'switch',
   'git:stage': 'stage',
   'git:unstage': 'unstage',
   'git:discard': 'discard',
   'git:rows': 'stage',
   'git:undo': 'undo',
   'git:create-pr': 'pull request',
   'git:merge-pr': 'merge',
   'git:bring': 'merge',
   'git:resolve': 'merge',
   'git:finish-merge': 'merge',
   'git:abort-merge': 'merge',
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
      calls,
      care,
      flowie,
   }: {
      workspaces: Workspaces;
      store: Store;
      ptys: Terminals;
      chats: PaneChats;
      usage: Usage;
      mobile: PaneMobile;
      calls: PaneCalls;
      care: AgentCare;
      flowie: FlowieLink;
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
   // Written at once: the daemon reads the projects from the disk, and what follows, such as the flows of the new one, asks it straight away.
   // VI: Ghi ngay: daemon đọc danh sách dự án từ đĩa, và việc kế tiếp, như nạp quy trình của dự án mới, hỏi nó liền sau đó.
   const addRepo = async (folder: string, forFlow?: boolean) => {
      const repo = await workspaces.addRepo(folder, forFlow);
      store.flush();
      return repo;
   };
   handle('repos:pick', async (forFlow) => {
      const { filePaths } = await dialog.showOpenDialog(window(), {
         properties: ['openDirectory'],
      });
      return filePaths[0] ? addRepo(filePaths[0], forFlow === true) : undefined;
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
   handle('repos:add', (folder, forFlow) => addRepo(onThisComputer(folder), forFlow === true));
   handle('repos:remove', (repoId) => workspaces.removeRepo(text(repoId)));
   handle('repos:project', (repoId, of) => workspaces.setProject(text(repoId), of === undefined ? undefined : text(of)));
   // Only the window sets this: the daemon, and so `flowie` and the phone, has no call for it. VI: Chỉ cửa sổ đặt được điều này: daemon, và do đó `flowie` cùng điện thoại, không có lệnh nào cho nó.
   handle('repos:prepare', (repoId, files, command) =>
      workspaces.setPrepare(text(repoId), Array.isArray(files) ? files.slice(0, 50).map((file) => text(file)) : [], text(command, 2000))
   );
   handle('repos:hide-found', (repoId) => workspaces.hideFound(text(repoId)));
   handle('repos:reveal', (worktreeId) => workspaces.reveal(text(worktreeId)));

   handle('worktrees:suggest-name', (repoId) => workspaces.suggestName(text(repoId)));
   handle('worktrees:planned', (repoId, name) => workspaces.planned(text(repoId), text(name, 200)));
   handle('worktrees:base-ref', (repoId) => workspaces.baseRefs(text(repoId)));
   handle('worktrees:create', (request: CreateWorktreeRequest) =>
      workspaces.create({
         repoId: text(request?.repoId),
         name: text(request?.name, 120) || undefined,
         branch: text(request?.branch, 200) || undefined,
         branchMode: request?.branchMode === 'existing' ? 'existing' : 'new',
         baseRef: text(request?.baseRef, 200) || undefined,
         fresh: request?.fresh === true,
         agent: isChatAgent(request?.agent) ? request.agent : null,
         prompt: text(request?.prompt, 20_000) || undefined,
         parentWorktreeId: text(request?.parentWorktreeId) || undefined,
      })
   );
   handle('worktrees:prepare-again', (id) => workspaces.prepareAgain(text(id)));
   handle('worktrees:prepare-stop', (id) => workspaces.preparing.stop(text(id)));
   handle('worktrees:prepare-output', (id) => workspaces.preparing.output(text(id)));
   handle('worktrees:prepare-close', (id) => workspaces.preparing.close(text(id)));
   handle('worktrees:prepare-agent', (id) => workspaces.preparing.takeAgent(text(id)));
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
   // it did not get to. What only reads, a fetch above all, is not waited for once "Cancel" is pressed; it ends by itself.
   // "Deleting" starts with the reservation, which closes the worktree's idle chats: until then nothing was touched.
   // VI: Hộp thoại được báo đang ở cái nào, và "Huỷ" dừng trước khi git bắt đầu với một worktree; `kept` là những cái chưa
   // VI: làm tới. Việc chỉ đọc, nhất là fetch, không được chờ nữa khi đã bấm "Huỷ"; nó tự kết thúc. "Đang xoá" bắt đầu từ lúc
   // VI: giữ chỗ, việc này đóng các chat rảnh của worktree: trước đó chưa đụng tới gì.
   let pruning = new AbortController();
   handle('worktrees:stop-pruning', () => pruning.abort());
   handle('worktrees:prune-merged', async (ids) => {
      const { signal } = (pruning = new AbortController());
      const stopped = new Promise<void>((done) => signal.addEventListener('abort', () => done()));
      const failed: { id: string; error: Failure }[] = [];
      const kept: string[] = [];
      const chosen = Array.isArray(ids) ? ids.map((one) => text(one)) : [];
      for (const [index, id] of chosen.entries()) {
         const goOn = () => {
            if (!signal.aborted) return;
            kept.push(id);
            throw new Problem('Đã dừng dọn.', 'The clean-up was stopped.');
         };
         const step = (deleting: boolean) => {
            goOn();
            if (!contents.isDestroyed()) contents.send('app:worktrees-cleaning', { at: index + 1, of: chosen.length, deleting });
         };
         // Checked before anything stops, then again under the reservation (`remove` with `merged`).
         // VI: Kiểm tra trước khi dừng bất cứ gì, rồi kiểm tra lại khi đã giữ chỗ (`remove` với `merged`).
         const { error } = await attempt(async () => {
            step(false);
            const merged = await Promise.race([workspaces.isMerged(id), stopped]);
            goOn();
            if (!merged) {
               throw new Problem(
                  'Worktree này không còn đã merge và sạch.',
                  'This worktree is no longer merged and clean.'
               );
            }
            step(true);
            await ptys.reserve(id, true);
            try {
               await workspaces.remove(id, false, { merged: true, stopped, goOn });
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
      const listed = (await workspaces.list(text(id))).flatMap(({ worktrees }) => worktrees);
      const worktree = listed.find((one) => one.id === text(id));
      if (!worktree) throw new Problem('Worktree này không còn nữa.', 'This worktree is gone.');
      const failure = await shell.openPath(worktree.path);
      if (failure) throw new Error(failure);
   });

   // Source control and files of a worktree, named by its id; the folder comes from the list.
   // VI: Quản lý mã nguồn và file của một worktree, gọi theo id; thư mục lấy từ danh sách.
   const worktreeOf = async (id: unknown) => {
      const listings = await workspaces.list(text(id));
      const listing = listings.find(({ worktrees }) => worktrees.some((one) => one.id === text(id)));
      // A project git could not list has no worktrees here, though they are still there. VI: Dự án mà git không liệt kê được thì ở đây không có worktree nào, dù chúng vẫn còn.
      const failed = listings.find(({ repo, error }) => error && text(id).startsWith(worktreeId(repo.id, '')));
      if (failed) throw new Problem(failed.errorVi ?? failed.error!, failed.error!);
      const worktree = listing?.worktrees.find((one) => one.id === text(id));
      if (!listing || !worktree)
         throw new Problem('Worktree này không còn nữa.', 'This worktree is gone.');
      return { repo: listing.repo, worktree };
   };
   // Where the folder of a worktree was that git lists no more; none when its project is unknown or could not be read.
   // VI: Thư mục trước đây của một worktree mà git không còn liệt kê; không có khi không biết dự án của nó hoặc dự án không đọc được.
   const goneFolder = async (id: unknown) => {
      const one = (await workspaces.list(text(id))).find(({ repo }) => text(id).startsWith(worktreeId(repo.id, '')));
      return one && !one.error && !one.worktrees.some((worktree) => worktree.id === text(id)) ? text(id).slice(worktreeId(one.repo.id, '').length) : undefined;
   };
   const files = (value: unknown) =>
      (Array.isArray(value) ? value : [])
         .filter((one): one is string => typeof one === 'string')
         .slice(0, 2000);
   handle('git:status', async (id) => {
      const { repo, worktree } = await worktreeOf(id);
      const base = worktree.baseRef ?? repo.worktreeBaseRef ?? (await defaultBaseRef(repo.path));
      return { ...(await sourceStatus(worktree.path, base)), undo: await undoOf(worktree.path), merge: await mergeOf(worktree.path) };
   });
   // For what is asked every second or few: a worktree is looked up once, since the list itself runs git in every repository.
   // VI: Cho những gì được hỏi mỗi giây hay vài giây: chỉ tra worktree một lần, vì riêng danh sách đã chạy git ở mọi repository.
   const roots = new Map<string, string>();
   const rooted = async <T>(id: unknown, run: (root: string) => Promise<T>) => {
      const key = text(id);
      const root = roots.get(key) ?? (await worktreeOf(key)).worktree.path;
      roots.set(key, root);
      return run(root).catch((cause: unknown) => {
         roots.delete(key);
         throw cause;
      });
   };
   handle('git:head', (id) => rooted(id, headOf));
   handle('git:changes', (id) => rooted(id, (root) => changesOf(root, true)));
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
   const baseOf = async (id: unknown) => {
      const { repo, worktree } = await worktreeOf(id);
      return [worktree.path, repo.worktreeBaseRef ?? (await defaultBaseRef(repo.path))] as const;
   };
   handle('git:branches', async (id) => branchesOf(...(await baseOf(id))));
   handle('git:switch', async (id, name, create) => {
      const [root, base] = await baseOf(id);
      return switchBranch(root, text(name, 250), base, create === true);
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
   // Conflicts of a merge (merge.ts). VI: Xung đột của một lần merge (merge.ts).
   handle('git:bring', async (id, branch) => bringIn((await worktreeOf(id)).worktree.path, text(branch, 250)));
   handle('git:conflict', async (id, file) => conflictOf((await worktreeOf(id)).worktree.path, text(file, 2000)));
   handle('git:resolve', async (id, file, side, version, part) => {
      if (side !== 'ours' && side !== 'theirs' && side !== 'both' && side !== 'done') throw new Error('Not a side');
      return resolveConflict((await worktreeOf(id)).worktree.path, text(file, 2000), side, text(version, 64), Number.isInteger(part) ? (part as number) : undefined);
   });
   handle('git:finish-merge', async (id) => finishMerge((await worktreeOf(id)).worktree.path));
   handle('git:abort-merge', async (id) => abortMerge((await worktreeOf(id)).worktree.path));
   handle('git:push', async (id) => push((await worktreeOf(id)).worktree.path));
   // Pull requests and checks (hosting.ts), and Generate (commit-message.ts).
   // VI: Pull request và checks (hosting.ts), và Generate (commit-message.ts).
   handle('git:pr', async (id) => {
      const { worktree } = await worktreeOf(id);
      return pullRequestOf(worktree.path, worktree.branch);
   });
   handle('git:pr-rows', async (id, project, numbers) => pullRowsOf((await worktreeOf(id)).worktree.path, text(project, 200), Array.isArray(numbers) ? numbers : []));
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
   handle('git:pipeline-plan', async (id, project, run) => pipelinePlan((await worktreeOf(id)).worktree.path, String(project), Number(run)));
   handle('git:pipeline-log', async (id, project, run, log, step) => pipelineLog((await worktreeOf(id)).worktree.path, text(project, 36), Number(run), Number(log), text(step, 300)));
   handle('git:check-failure', async (id, name) => {
      const { worktree } = await worktreeOf(id);
      return checkFailure(worktree.path, worktree.branch, text(name, 300));
   });
   handle('git:review-notes', async (id) => {
      const { worktree } = await worktreeOf(id);
      return reviewNotes(worktree.path, worktree.branch);
   });
   const writer = () => commitWriter(store.get().settings.defaultAgent, agentsOf(store.get().settings).each);
   handle('git:writer', writer);
   handle('git:generate', async (id) => commitMessage((await worktreeOf(id)).worktree.path, await writer()));
   ipc.handle('files:open-chat', (_event, id, reference, lang, x, y) =>
      attempt(async () => {
         const rootOf = async () => (await worktreeOf(text(id))).worktree.path;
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
            // The path on screen may have changed while the native menu was open.
            // VI: Đường dẫn trên màn hình có thể đã đổi khi menu hệ thống đang mở.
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
   handle('files:list', async (id) => listFiles((await worktreeOf(id)).worktree.path));
   // What is in one folder, ignored files too, and which of it are folders: `ls` does not say (DTD-2153).
   // VI: Những gì có trong một thư mục, kể cả file bị bỏ qua, và cái nào là thư mục: `ls` không cho biết (DTD-2153).
   handle('files:folder', async (id, folder) => {
      const root = (await worktreeOf(id)).worktree.path;
      const found = await readdir(folder ? await realInside(root, text(folder, 2000)) : root, { withFileTypes: true });
      return found.filter((one) => !one.isSymbolicLink()).map((one) => [one.name, one.isDirectory()] as const);
   });
   ipc.handle('files:open', (_event, id, file, asText) =>
      attempt(async (): Promise<OpenedFile> => openFile((await worktreeOf(id)).worktree.path, text(file, 2000), asText === true))
   );
   handle('files:look', (id, file, known) => rooted(id, (root) => lookAt(root, text(file, 2000), known == null ? undefined : text(known, 200))));
   handle('files:save', async (id, file, content, version) => {
      if (typeof content !== 'string' || content.length > MOST_BYTES * 2) {
         throw new Problem('File quá lớn để lưu ở đây.', 'This file is too large to save here.');
      }
      return saveFile((await worktreeOf(id)).worktree.path, text(file, 2000), content, text(version, 64));
   });
   handle('files:colours', (path, lines) => inThread('colourRuns', [text(path, 2000), lines]));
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

   // Tabs of kinds that are gone come back as the chats they showed (old-bots.ts). VI: Tab thuộc các loại đã bỏ trở lại thành chat chúng đang hiện (old-bots.ts).
   handle('session:get', () => withoutBots(electronApp.getPath('userData'), store.get().session));
   handle('old-chats', () => oldChats(electronApp.getPath('userData')).map(({ chatId, name }) => ({ chatId, name })));
   // Sent, not asked: arrives in order before a quit, which writes the file (mayQuit flushes it).
   // VI: Gửi chứ không hỏi: tới đúng thứ tự trước khi thoát, lúc đó file được ghi (mayQuit gọi flush).
   ipc.on('session:set', (_event, session: WorkspaceSession) => {
      if (session && typeof session === 'object')
         store.update((state) => (state.session = session));
   });
   handle('settings:get', () => store.get().settings);
   // Every open shell reads it before its next prompt (shell-marks.ts). VI: Mọi shell đang mở đọc file này trước dấu nhắc kế tiếp (shell-marks.ts).
   const tellShells = () => writeFileSync(nodeJoin(electronApp.getPath('userData'), 'shell-prompt'), store.get().settings.prompt ?? '');
   tellShells();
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
      if (change.prompt) tellShells();
      // A provider turned on is read at once; one turned off leaves the bar. VI: Bật thì đọc ngay; tắt thì rời thanh.
      if (change.usage) void usage.refresh();
      if (change.agents) care.stayAwake();
   });

   // Settings › Flowie and the projects' links (flowie-link.ts). The token goes in here and never comes out.
   // VI: Settings › Flowie và liên kết của các dự án (flowie-link.ts). Token chỉ đi vào đây, không bao giờ đi ra.
   handle('flowie:connect', (address, token) => flowie.connect(text(address, 2000), text(token, 2000)));
   handle('flowie:disconnect', () => flowie.disconnect());
   handle('flowie:projects', () => flowie.listProjects());
   handle('flowie:repositories', (repoId) => flowie.repositoriesFor(text(repoId)));
   handle('flowie:link', (repoId, projectId) => flowie.link(text(repoId), projectId === null ? null : text(projectId)));
   handle('flowie:tasks', (projectId, want) => flowie.tasks(text(projectId), { after: text(want?.after) || undefined, done: want?.done === true }));
   handle('flowie:team', (teamId) => flowie.team(text(teamId)));
   handle('flowie:reaches', async (agent, worktreeId) => flowie.reaches(text(agent, 64), worktreeId === DESK ? undefined : (await worktreeOf(worktreeId)).worktree.path));
   handle('flowie:task', (identifier) => flowie.task(text(identifier)));
   handle('flowie:rights', () => flowie.rights());
   handle('flowie:teams', () => flowie.teams());
   handle('flowie:comments', (id, cursor) => flowie.comments(text(id), text(cursor, 2000) || undefined));
   handle('flowie:comment', (id, words, key) => flowie.comment(text(id), text(words, 20_000), text(key, 128)));
   handle('flowie:move', (id, version, status, reason, key) => flowie.move({ id: text(id), version: Number(version), status: text(status), reason: text(reason) }, text(key, 128)));
   handle('flowie:create', (task, key) =>
      flowie.create({ projectId: text(task?.projectId), teamId: text(task?.teamId), title: text(task?.title, 500), description: text(task?.description, 10_000), priority: task?.priority, assigneeId: text(task?.assigneeId) || null, dueDate: text(task?.dueDate) || null }, text(key, 128)).then(({ id }) => id)
   );
   // Where a token is made: the MCP page of the connected workspace, else the server's first page, which signs in first.
   // VI: Nơi tạo token: trang MCP của workspace đang kết nối, không thì trang đầu của server, nơi đăng nhập trước.
   handle('flowie:token-page', (typed) => {
      const address = flowieAddress(text(typed, 2000));
      const slug = flowie.connection?.address === address && flowie.connection.workspace.slug;
      return shell.openExternal(slug ? `${address}/${encodeURIComponent(slug)}/settings/mcp` : address);
   });

   // A terminal starts in the folder of a worktree the app lists, never in a folder the pane names.
   // VI: Terminal mở trong thư mục của worktree app đang liệt kê, không bao giờ ở thư mục pane tự nêu.
   // One on the shared desk starts in the home folder. VI: Terminal ở Bàn chung mở tại thư mục nhà.
   handle('pty:spawn', async (options) => {
      const desk = options?.worktreeId === DESK;
      const listed = desk ? [] : (await workspaces.list(text(options?.worktreeId))).flatMap(({ worktrees }) => worktrees);
      const worktree = desk
         ? { id: DESK, path: homedir() }
         : listed.find((one) => one.id === text(options?.worktreeId));
      // A terminal of a worktree that git no longer lists may still run, or have a saved screen to read. No shell can start for it there, as
      // its folder must be gone too. VI: Terminal của worktree mà git không còn liệt kê có thể vẫn chạy, hoặc còn màn hình đã lưu để đọc. Không
      // VI: shell nào mở được ở đó, vì thư mục của nó cũng phải không còn.
      const lost = !worktree && options?.ptyId ? text(options.worktreeId).split('::')[1] : undefined;
      if (!worktree && (!lost || !isAbsolute(lost) || (await isThere(lost)))) throw new Problem('Worktree này không còn nữa.', 'This worktree is gone.');
      if (worktree && !desk) workspaces.updateMeta(worktree.id, { lastActivityAt: Date.now() });
      const folder = text(options?.folder);
      return ptys.spawn({
         ptyId: text(options?.ptyId) || undefined,
         worktreeId: worktree?.id ?? text(options.worktreeId),
         // A chat with a folder of its own runs its commands there. VI: Chat có thư mục riêng thì chạy lệnh ở đó.
         cwd: worktree ? (isAbsolute(folder) && existsSync(folder) ? folder : worktree.path) : lost!,
         paneKey: text(options?.paneKey),
         cols: Number(options?.cols) || 80,
         rows: Number(options?.rows) || 24,
         command: text(options?.command, 20_000) || undefined,
         agent: AGENT_IDS.has(options?.agent) ? options.agent : undefined,
      });
   });
   // The daemon's terminal agents, and "Continue in chat". VI: Agent trong terminal của daemon, và "Continue in chat".
   handle('pty:agents', () => ptys.agents());
   handle('pty:drop-task', (id) => ptys.dropTask(text(id, 64)));
   // A daemon kept from an older version has no such method. VI: Daemon còn giữ từ bản cũ không có method này.
   const orOlder = <T,>(asked: Promise<T>, vi: string, en: string) =>
      asked.catch((cause: Error) => {
         if (!/Unknown method/.test(cause.message)) throw cause;
         throw new Problem(
            `Chưa ${vi} được: agent hoặc terminal của bản Flowie trước vẫn đang chạy. Khi chúng đã xong thì thoát Flowie, hoặc chọn dừng hết khi thoát, rồi mở lại.`,
            `Flowie cannot ${en} yet: agents or terminals of the previous version still run. Quit Flowie once they have ended, or choose to stop them as you quit, then open it again.`
         );
      });
   const sessions = () => orOlder(ptys.processes(), 'xem tiến trình', 'see processes');
   handle('pty:folder', async (id) => {
      const holder = (await sessions()).roots.find(({ ptyId }) => ptyId === id)?.pid;
      return holder && folderOf(holder);
   });
   handle('pty:move', async (id, worktreeId) => {
      const place = text(worktreeId);
      if (place !== DESK && !(await workspaces.list(place)).some(({ worktrees }) => worktrees.some((one) => one.id === place))) {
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
   ipc.on('pty:take-back', (_event, id) => ptys.takeBack(text(id)));
   ipc.on('pty:read', (_event, id, count) => ptys.read(text(id), count));
   handle('pty:kill', (id) => ptys.kill(text(id)));
   // Native chats. A chat opens only in a worktree the app lists; its agent runs in that folder.
   // VI: Chat native. Chat chỉ mở trong worktree app đang liệt kê; agent chạy trong thư mục đó.
   handle('chat:open', async (chatId, worktreeId, agent) => {
      // One on the shared desk runs in the home folder. VI: Chat ở Bàn chung chạy trong thư mục nhà.
      if (worktreeId === DESK) return chats.open(text(chatId, 64), DESK, isChatAgent(agent) ? agent : 'claude', homedir());
      // One whose worktree is gone can still be read, and be moved to go on; nothing starts in the missing folder.
      // VI: Chat có worktree không còn thì vẫn đọc được, và chuyển đi để làm tiếp được; không gì chạy trong thư mục đã mất.
      // Asked only when it is not found: each look runs git for every project, and the app opens many chats as it starts.
      // VI: Chỉ hỏi khi không tìm thấy: mỗi lần xem là chạy git cho mọi dự án, mà app mở nhiều chat lúc khởi động.
      const found = await worktreeOf(worktreeId).catch(async (cause) => {
         const gone = await goneFolder(worktreeId);
         if (!gone) throw cause;
         return gone;
      });
      if (typeof found === 'string') return chats.open(text(chatId, 64), text(worktreeId), isChatAgent(agent) ? agent : 'claude', found);
      const { worktree } = found;
      workspaces.updateMeta(worktree.id, { lastActivityAt: Date.now() });
      return chats.open(
         text(chatId, 64),
         worktree.id,
         isChatAgent(agent) ? agent : 'claude',
         worktree.path
      );
   });
   handle('chat:send', (chatId, message, attachments, now, task) =>
      chats.message(text(chatId, 64), text(message, 100_000), kept.check(attachments, text(chatId, 64)), now === true, text(task, 40) || undefined)
   );
   // Read here and not by the daemon, so it opens no chat and one still running from an older version need not know it.
   // VI: Đọc ở đây chứ không qua daemon, nên không mở chat nào và daemon của bản cũ còn chạy cũng không cần biết tới.
   const journals = (chatIds: unknown) => (Array.isArray(chatIds) ? chatIds : []).map((one) => text(one, 64)).filter((id) => /^[0-9a-f-]{36}$/i.test(id)).map((id) => ({ id, file: nodeJoin(chatFolder, `${id}.json`) }));
   handle('chat:rests', (chatIds) => restsOf(journals(chatIds).map((one) => ({ ...one, move: nodeJoin(electronApp.getPath('userData'), 'ai-moves', `${one.id}.json`) }))));
   handle('chat:places', (chatIds) => placesOf(journals(chatIds)));
   handle('chat:tasks', (chatIds) => chats.tasks(Array.isArray(chatIds) ? chatIds.map((id) => text(id, 64)) : []));
   // Moving a chat needs a daemon of this version. VI: Chuyển chat cần daemon của bản này.
   const moving = <T,>(asked: Promise<T>) => orOlder(asked, 'chuyển chat sang nhánh khác', 'move a chat to another branch');
   handle('chat:move-look', (chatId) => moving(chats.moveLook(text(chatId, 64))));
   handle('chat:move', (chatId, move: ChatMove, now) =>
      moving(chats.move(text(chatId, 64), { to: text(move?.to, 4000), keep: move?.keep, files: Array.isArray(move?.files) ? move.files.map((file) => text(file, 4096)) : [], ...(Array.isArray(move?.seen) && { seen: move.seen.map((file) => text(file, 4096)) }), message: text(move?.message, 5000), ...(move?.made && { made: { branch: text(move.made.branch, 4000), at: text(move.made.at, 64), from: text(move.made.from, 4000) } }) }, now === true))
   );
   handle('chat:move-cancel', (chatId) => moving(chats.moveCancel(text(chatId, 64))));
   handle('chat:move-undo', (chatId) => moving(chats.moveUndo(text(chatId, 64))));
   handle('chat:move-retry', (chatId) => moving(chats.moveRetry(text(chatId, 64))));
   handle('chat:drop-task', (chatId, worktreeId, agent, task) => chats.dropTask(text(chatId, 64), text(worktreeId, 4000), text(agent, 64) as AgentId, text(task, 40)));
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
         place: text(answer?.place, 4096) || undefined,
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
   handle('people:state', peopleState);
   handle('people:connect', (address) => connectPeople(text(address, 2000)));
   handle('people:cancel', cancelPeople);
   handle('people:reopen', reopenPeople);
   handle('people:watch', watchPeople);
   // Named operations only: there is none that takes an address (people.ts). VI: Chỉ có các việc có tên: không việc nào nhận địa chỉ (people.ts).
   handle('people:do', (name, ...given) => doPeople(text(name, 40), ...given));
   handle('people:sign-out', signOutPeople);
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
   handle('daemon:call', (method, ...args) => calls.call(text(method, 64), args));
   // Agent session history (session-history.ts), read in a worker so the window never waits on it.
   // VI: Lịch sử phiên agent (session-history.ts), đọc trong worker để cửa sổ không phải chờ.
   const history = new SessionReader();
   handle('history:list', async () => withOldChats(electronApp.getPath('userData'), await history.list()));
   // Resume in New Chat, or Hand off to agent: a chat in the worktree, with what was said.
   // VI: Resume in New Chat, hoặc Hand off to agent: một chat trong worktree, mang theo những gì đã nói.
   handle('history:adopt', async (key, chatId, worktreeId, agent) => {
      const session = history.find(text(key, 200));
      const listed = (await workspaces.list(text(worktreeId))).flatMap(({ worktrees }) => worktrees);
      const worktree = listed.find((one) => one.id === text(worktreeId));
      if (!worktree) throw new Problem('Hãy mở một worktree trước.', 'Open a worktree first.');
      if (!/^[0-9a-f-]{36}$/i.test(text(chatId, 64))) throw new Problem('Mã chat không hợp lệ.', 'This chat id is not valid.');
      const to: AgentId = isChatAgent(agent) ? agent : session.agent;
      const records = await history.transcript(session.key);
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
      const session = history.find(text(key, 200));
      const failed = await shell.openPath(session.file);
      if (failed) shell.showItemInFolder(session.file);
   });
   handle('mobile:status', () => mobile.status());
   handle('mobile:enable', (on) => mobile.enable(on === true));
   handle('mobile:offer', (tailscale) => mobile.offer(tailscale === true ? true : tailscale === false ? false : undefined));
   handle('mobile:revoke', (deviceId) => mobile.revoke(text(deviceId, 64)));
   handle('mobile:allow-push', (on) => mobile.allowPush(on === true));
   handle('mobile:allow-deploy', (on) => mobile.allowDeploy(on === true));
   handle('mobile:allow-stop', (on) => mobile.allowStop(on === true));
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
