import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
   app,
   dialog,
   session,
   shell,
   WebContentsView,
   type BaseWindow,
   type WebContents,
} from 'electron';
import {
   createWorkspace,
   describe,
   findRepository,
   isTask,
   Problem,
   removeWorkspace,
   unsavedWork,
   workspaceRoot,
   type Repository,
} from './git';

const MIN_WIDTH = 320;
const MAX_SHARE = 0.7;

let window: BaseWindow;
let page: WebContentsView;
let pane: WebContentsView | undefined;
let active: WebContentsView;
let wanted = 480;
let theme: unknown;
let signedIn = false;
let task: string | undefined;

// The pane keeps its data apart from Flowie's: it has no sign-in, and Flowie cannot read what it saves.
// VI: Dữ liệu của pane tách khỏi dữ liệu của Flowie: pane không có phiên đăng nhập, và Flowie không đọc
// VI: được những gì pane lưu.
const paneSession = () => session.fromPartition('persist:workspace');

export function isPane(contents: WebContents) {
   return contents.session === paneSession();
}

// The pane's preload will reach programs and files on this computer, so no page but ours may ever load
// with it, Flowie's included.
// VI: Preload của pane sẽ chạm tới chương trình và file trên máy, nên không trang nào ngoài trang của app
// VI: được mở cùng nó, kể cả trang Flowie.
export function lockPane(contents: WebContents) {
   contents.on('will-frame-navigate', (event) => event.preventDefault());
   contents.setWindowOpenHandler(() => ({ action: 'deny' }));
}

// Shares the window between the Flowie page and the pane on its right.
// VI: Chia cửa sổ giữa trang Flowie và pane ở bên phải.
export function attachWorkspace(mainWindow: BaseWindow, mainPage: WebContentsView) {
   window = mainWindow;
   page = active = mainPage;
   layOut();
   window.on('resize', layOut);

   // A restored window gets the keyboard, but nothing inside it does until it is asked to.
   // VI: Cửa sổ vừa mở lại nhận bàn phím, nhưng bên trong thì chưa có gì nhận cho tới khi được yêu cầu.
   page.webContents.on('focus', () => (active = page));
   window.on('focus', () => active.webContents.focus());
   page.webContents.once('destroyed', () => pane?.webContents.close());
}

export function toggleWorkspace() {
   if (!signedIn) return;
   pane ??= createPane();
   pane.setVisible(!pane.getVisible());
   layOut();
   active = pane.getVisible() ? pane : page;
   active.webContents.focus();
}

// What a page asks for is only shown: the pane's form is where a person decides, and the page cannot
// reach it.
// VI: Điều trang web yêu cầu chỉ được hiện ra: người dùng quyết định ở form trong pane, nơi trang web
// VI: không chạm tới được.
export function openWorkspace(wantedTask: unknown) {
   if (!pane?.getVisible()) toggleWorkspace();
   if (!isTask(wantedTask)) return;
   task = wantedTask;
   pane?.webContents.send('task');
}

export function setSignedIn(value: boolean) {
   if (!value && pane?.getVisible()) toggleWorkspace();
   signedIn = value;
}

// The pane checks every value before using it.
// VI: Pane kiểm tra từng giá trị trước khi dùng.
export function setTheme(value: unknown) {
   theme = value;
   pane?.webContents.send('theme', theme);
}

function layOut() {
   const [width, height] = window.getContentSize();
   const side = pane?.getVisible()
      ? Math.round(Math.min(Math.max(wanted, MIN_WIDTH), width * MAX_SHARE))
      : 0;
   page.setBounds({ x: 0, y: 0, width: width - side, height });
   pane?.setBounds({ x: width - side, y: 0, width: side, height });
}

function createPane() {
   const view = new WebContentsView({
      webPreferences: { preload: join(__dirname, 'workspace-pane.js'), session: paneSession() },
   });
   const contents = view.webContents;
   contents.session.setPermissionCheckHandler(() => false);
   contents.session.setPermissionRequestHandler((_contents, _permission, respond) =>
      respond(false)
   );
   contents.on('focus', () => (active = view));

   // Only this pane can send on its own channels; the same names sent by another page end nowhere.
   // VI: Chỉ pane này gửi được trên kênh của nó; trang khác gửi cùng tên kênh thì không tới đâu cả.
   contents.ipc.on('width', (_event, width: number) => {
      if (!Number.isFinite(width)) return;
      wanted = width;
      layOut();
   });
   contents.ipc.on('close', toggleWorkspace);
   answerPane(contents);
   contents.on('did-finish-load', () => theme && contents.send('theme', theme));

   view.setVisible(false);
   window.contentView.addChildView(view);
   contents.loadFile(join(__dirname, '../workspace.html')).catch((error) => console.error(error));
   return view;
}

const listFile = () => join(app.getPath('userData'), 'repositories.json');

function repositories(): string[] {
   try {
      return JSON.parse(readFileSync(listFile(), 'utf8'));
   } catch {
      return [];
   }
}

const saveRepositories = (paths: string[]) => writeFileSync(listFile(), JSON.stringify(paths));

// Every answer is the whole list as it is now, with what went wrong when something did.
// VI: Mỗi câu trả lời là toàn bộ danh sách hiện có, kèm lỗi nếu có.
function answerPane(contents: WebContents) {
   const root = () => workspaceRoot(app.getPath('home'));
   const list = async () => {
      const folder = await root();
      return Promise.all(repositories().map((path) => describe(path, folder)));
   };
   const answer = (channel: string, act: (value: any) => unknown) =>
      contents.ipc.handle(channel, async (_event, value) => {
         let error;
         try {
            await act(value);
         } catch (cause) {
            const { vi, en } = cause as Problem;
            error = cause instanceof Problem ? { vi, en } : { detail: (cause as Error).message };
         }
         const asked = task;
         task = undefined;
         return { repositories: await list(), error, task: asked };
      });
   const findWorkspace = async (path: unknown) => {
      for (const repository of await list()) {
         const workspace = repository.workspaces.find((entry) => entry.path === path);
         if (workspace) return { repository, workspace };
      }
      throw new Problem('Workspace này không còn nữa.', 'This workspace is gone.');
   };
   const findKnown = async (path: unknown): Promise<Repository> => {
      const repository = (await list()).find((entry) => entry.path === path);
      if (repository) return repository;
      throw new Problem('Repository này không còn trong danh sách.', 'This repository is gone.');
   };

   answer('load', () => {});
   answer('add-repository', async () => {
      const { filePaths } = await dialog.showOpenDialog(window, { properties: ['openDirectory'] });
      if (!filePaths.length) return;
      const path = await findRepository(filePaths[0]);
      saveRepositories([...new Set([...repositories(), path])]);
   });
   answer('forget-repository', async (path) => {
      if ((await findKnown(path)).workspaces.length) {
         throw new Problem(
            'Repository này còn workspace. Hãy xoá các workspace trước.',
            'This repository still has workspaces. Remove them first.'
         );
      }
      saveRepositories(repositories().filter((entry) => entry !== path));
   });
   answer('create-workspace', async ({ repository, task, base, branch }) => {
      const { path } = await findKnown(repository);
      await createWorkspace(await root(), path, task, base, branch);
   });
   answer('open-folder', async (path) => {
      const problem = await shell.openPath((await findWorkspace(path)).workspace.path);
      if (problem) throw new Error(problem);
   });
   answer('remove-workspace', async (path) => {
      const { repository, workspace } = await findWorkspace(path);
      const { files, commits } = await unsavedWork(workspace.path);
      const { response } = await dialog.showMessageBox(window, {
         type: files ? 'warning' : 'question',
         message: 'Xoá workspace này? / Remove this workspace?',
         detail: [
            workspace.path,
            files &&
               `${files} file chưa commit sẽ mất.\n${files} uncommitted file(s) will be lost.`,
            commits &&
               `${commits} commit chưa push, vẫn giữ trong nhánh ${workspace.branch} trên máy này.\n` +
                  `${commits} commit(s) not pushed stay in branch ${workspace.branch} on this computer.`,
         ]
            .filter(Boolean)
            .join('\n\n'),
         buttons: ['Xoá / Remove', 'Huỷ / Cancel'],
         defaultId: 1,
         cancelId: 1,
      });
      if (response === 0) await removeWorkspace(repository.path, workspace.path, files > 0);
   });
}
