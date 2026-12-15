import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, realpath } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { promisify } from 'node:util';

export type Workspace = { path: string; branch: string };
export type Repository = {
   path: string;
   remote?: string;
   base?: string;
   // The branch the folder itself is on. VI: Nhánh mà chính thư mục đang ở.
   branch?: string;
   workspaces: Workspace[];
   missing?: true;
   // A folder that is not a git repository: sessions run in it as it is, without branches.
   // VI: Thư mục không phải repository git: phiên chạy thẳng trong đó, không có nhánh.
   plain?: true;
};

// A failure with words of its own; git's own failures are shown as git wrote them.
// VI: Lỗi có lời giải thích riêng; lỗi của git thì hiện đúng như git viết.
export class Problem extends Error {
   constructor(
      readonly vi: string,
      readonly en: string
   ) {
      super(en);
   }
}

// Where a workspace's branch came from, kept in git's own settings of that branch.
// VI: Nhánh của workspace được tạo từ đâu, ghi trong cấu hình git của chính nhánh đó.
export const BASE = 'flowieBase';

const run = promisify(execFile);
const mac = process.platform === 'darwin';

export const git = (folder: string, ...args: string[]) => runGit(folder, args);

type Options = { input?: string; PATH?: string; maxBuffer?: number };

export async function runGit(
   folder: string,
   args: string[],
   { input, PATH = process.env.PATH, maxBuffer = 2 ** 26 }: Options = {}
) {
   try {
      const started = run('git', ['-C', folder, ...args], {
         // Windows looks for a program in the current folder first, and a repository must not be able
         // to bring its own git.exe.
         // VI: Windows tìm chương trình ở thư mục hiện tại trước, mà repository thì không được phép tự
         // VI: mang theo git.exe của nó.
         cwd: dirname(process.execPath),
         maxBuffer,
         timeout: 10 * 60_000,
         env: {
            ...process.env,
            PATH,
            // There is nobody to answer a question on a terminal.
            // VI: Không có ai trả lời câu hỏi trên terminal.
            GIT_TERMINAL_PROMPT: '0',
            // Looking must not get in the way of an agent that is using git at the same moment.
            // VI: Việc xem không được cản agent đang dùng git cùng lúc.
            GIT_OPTIONAL_LOCKS: '0',
            // A name such as [a].txt means that file, not a pattern.
            // VI: Tên như [a].txt là đúng file đó, không phải mẫu tìm kiếm.
            GIT_LITERAL_PATHSPECS: '1',
            // An app opened from the Dock does not find the sign-in helpers installed by Homebrew.
            // VI: App mở từ Dock không tìm thấy công cụ đăng nhập cài bằng Homebrew.
            ...(mac && { PATH: `${PATH}:/opt/homebrew/bin:/usr/local/bin` }),
         },
      });
      // Git may end before it has read everything. VI: Git có thể kết thúc trước khi đọc hết.
      started.child.stdin!.on('error', () => {}).end(input);
      return (await started).stdout.trim();
   } catch (error) {
      const { code, stderr } = error as { code?: unknown; stderr?: string };
      if (code === 'ENOENT') {
         throw new Problem('Máy này chưa cài Git.', 'Git is not installed on this computer.');
      }
      throw new Error(stderr?.trim() || String(error), { cause: error });
   }
}

async function worktrees(repository: string): Promise<Workspace[]> {
   const text = await git(repository, 'worktree', 'list', '--porcelain');
   return text.split(/\r?\n\r?\n/).map((entry) => ({
      path: resolve(/^worktree (.*)$/m.exec(entry)![1]),
      branch: /^branch refs\/heads\/(.*)$/m.exec(entry)?.[1] ?? '',
   }));
}

// The repository a chosen folder belongs to: its main checkout, even from a subfolder or a worktree.
// VI: Repository mà thư mục được chọn thuộc về: bản checkout chính, kể cả khi chọn thư mục con hay
// VI: worktree.
export async function findRepository(folder: string) {
   const [main] = await worktrees(folder).catch((error) => {
      if (error instanceof Problem) throw error;
      throw new Problem(
         'Thư mục này không phải repository git.',
         'This folder is not a git repository.'
      );
   });
   await git(main.path, 'remote', 'get-url', 'origin').catch(() => {
      throw new Problem(
         'Repository này chưa có remote tên origin.',
         'This repository has no remote called origin.'
      );
   });
   return main.path;
}

// Where a repository lives, without a password someone may have put in its address.
// VI: Nơi chứa repository, bỏ mật khẩu nếu có ai đó đặt trong địa chỉ.
export function remoteName(url: string) {
   return url.replace(/^\w+:\/\/([^/]*@)?|^[^/]*@/, '').replace(/\.git$/, '');
}

// Worktrees are asked of git every time, so one made or removed by hand is never shown wrongly.
// VI: Luôn hỏi git về các worktree, nên cái nào bị tạo hay xoá bằng tay cũng không hiện sai.
export async function describe(path: string, root: string): Promise<Repository> {
   if (!existsSync(path)) return { path, workspaces: [], missing: true };
   try {
      const [remote, head, all] = await Promise.all([
         git(path, 'remote', 'get-url', 'origin'),
         git(path, 'symbolic-ref', '--short', 'refs/remotes/origin/HEAD').catch(() => ''),
         worktrees(path),
      ]);
      return {
         path,
         remote: remoteName(remote),
         base: head.replace(/^origin\//, '') || 'main',
         branch: all[0]?.branch,
         workspaces: all.filter((entry) => isInside(root, entry.path)),
      };
   } catch {
      if (!existsSync(join(path, '.git'))) return { path, workspaces: [], plain: true };
      return { path, workspaces: [], missing: true };
   }
}

function isInside(root: string, path: string) {
   const way = relative(root, path);
   return way !== '' && !way.startsWith('..') && !isAbsolute(way);
}

// These become a folder and arguments of git, so anything that could be a path or an option is refused.
// VI: Các giá trị này thành thư mục và tham số của git, nên thứ gì có thể là đường dẫn hay tuỳ chọn đều
// VI: bị từ chối.
export function isTask(task: unknown): task is string {
   return typeof task === 'string' && /^[A-Z0-9]{1,12}-\d{1,9}$/.test(task);
}

// A workspace that is not for a task. Windows keeps some names for itself.
// VI: Workspace không dành cho task nào. Windows giữ riêng một số tên.
export function isName(name: unknown): name is string {
   return (
      typeof name === 'string' &&
      /^[A-Za-z0-9][\w-]{0,59}$/.test(name) &&
      !/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(name)
   );
}

// The folder of a branch: the task in its name, or the name itself.
// VI: Thư mục cho một nhánh: mã task có trong tên nhánh, hoặc chính tên nhánh.
function folderName(branch: string) {
   const task = /(?:^|\/)([a-z][a-z0-9]{0,11}-\d{1,9})(?![a-z0-9])/i.exec(branch)?.[1];
   return (
      task?.toUpperCase() ??
      branch
         .replace(/[^\w-]+/g, '-')
         .replace(/^[_-]+/, '')
         .slice(0, 60)
   );
}

// The newest first, as this computer last saw them. VI: Mới nhất trước, theo lần cuối máy này thấy.
export async function branches(repository: string) {
   const which = ['refs/heads', 'refs/remotes/origin'];
   const order = ['--sort=-committerdate', '--format=%(refname)', '--count=1000'];
   const refs = (await git(repository, 'for-each-ref', ...order, ...which)).split('\n');
   const names = refs.map((ref) => ref.trim().replace(/^refs\/(heads|remotes\/origin)\//, ''));
   return [...new Set(names)].filter((name) => name && name !== 'HEAD');
}

export async function checkBranch(repository: string, name: unknown) {
   const good =
      typeof name === 'string' &&
      /^\w[\w./-]*$/.test(name) &&
      (await git(repository, 'check-ref-format', `refs/heads/${name}`).then(
         () => true,
         () => false
      ));
   if (!good) throw new Problem(`Tên nhánh không hợp lệ: ${name}`, `Not a branch name: ${name}`);
}

export type Start = {
   from: 'task' | 'name' | 'branch';
   name: string;
   base: string;
   branch: string;
};

/**
 * A new folder outside the person's own checkout, on its own branch from the newest base. A branch that
 * is already there is opened again instead, with the work it has.
 * VI: Thư mục mới nằm ngoài bản đang làm của người dùng, trên nhánh riêng từ nhánh gốc mới nhất. Nhánh đã
 * VI: có sẵn thì được mở lại, cùng phần việc trong đó.
 */
export async function createWorkspace(root: string, repository: string, start: Start) {
   const { from, base, branch } = start;
   if (from === 'task' && !isTask(start.name)) {
      throw new Problem(`Mã task không hợp lệ: ${start.name}`, `Not a task code: ${start.name}`);
   }
   await checkBranch(repository, base);
   await checkBranch(repository, branch);
   const name = from === 'branch' ? folderName(branch) : start.name;
   if (!isName(name)) {
      throw new Problem(
         `Tên chỉ gồm chữ không dấu, số, - và _: ${name}`,
         `A name has only letters, digits, - and _: ${name}`
      );
   }
   const there = (other: string) => `refs/remotes/origin/${other}`;
   const fetch = (other: string) =>
      git(repository, 'fetch', '--quiet', 'origin', `+refs/heads/${other}:${there(other)}`);
   await fetch(base);
   const known = await git(repository, 'show-ref', '--verify', `refs/heads/${branch}`).then(
      () => true,
      () => false
   );
   if (from === 'branch' && !known) await fetch(branch);

   const parent = join(root, basename(repository));
   await mkdir(parent, { recursive: true });
   let folder = join(parent, name);
   for (let copy = 2; existsSync(folder); copy++) folder = join(parent, `${name}-${copy}`);

   const source =
      from === 'branch'
         ? ['--track', '-b', branch, folder, there(branch)]
         : ['--no-track', '-b', branch, folder, there(base)];
   await git(repository, 'worktree', 'add', '--quiet', ...(known ? [folder, branch] : source));
   if (!known) await git(repository, 'config', `branch.${branch}.${BASE}`, base);
   return folder;
}

// What removing the folder would lose, and what would stay only in this computer's copy.
// VI: Những gì sẽ mất khi xoá thư mục, và những gì chỉ còn trong bản trên máy này.
export async function unsavedWork(path: string) {
   if (!existsSync(path)) return { files: 0, commits: 0 };
   const [status, commits] = await Promise.all([
      git(path, 'status', '--porcelain'),
      git(path, 'rev-list', '--count', 'HEAD', '--not', '--remotes'),
   ]);
   return { files: status ? status.split('\n').length : 0, commits: Number(commits) };
}

// Git itself refuses when there are changes nobody was asked about.
// VI: Chính git sẽ từ chối khi có thay đổi mà người dùng chưa được hỏi.
export async function removeWorkspace(repository: string, path: string, withChanges: boolean) {
   await git(repository, 'worktree', 'remove', ...(withChanges ? ['--force'] : []), path);
}

export async function workspaceRoot(home: string) {
   const root = join(home, 'flowie-workspaces');
   await mkdir(root, { recursive: true });
   return realpath(root);
}
