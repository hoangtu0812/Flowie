// Git, through the git program, as Orca does (src/main/git): worktree listing, adding, removing and
// the checks before a removal.
// VI: Git, qua chương trình git, như Orca làm (src/main/git): liệt kê, thêm, xoá worktree và các bước
// VI: kiểm tra trước khi xoá.
import { execFile } from 'node:child_process';
import { dirname } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const mac = process.platform === 'darwin';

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

// The GitHub login owning a remote address, over https or ssh; undefined anywhere else.
// VI: Login GitHub sở hữu một địa chỉ remote, qua https hay ssh; nơi khác thì undefined.
export function githubOwner(url: string) {
   return /^(?:https?:\/\/(?:[^@/]*@)?|ssh:\/\/(?:[^@/]*@)?|[^@/:]*@)?github\.com[:/]([\w-]{1,39})\/[\w.-]+?(?:\.git)?\/?$/i.exec(
      url.trim()
   )?.[1];
}

export async function git(folder: string, ...args: string[]) {
   return runGit(folder, args);
}

// NUL-separated paths keep ignore checks literal and avoid the Windows command-line size limit.
// VI: Đường dẫn phân cách bằng NUL được kiểm tra ignore nguyên văn và tránh giới hạn độ dài dòng lệnh Windows.
export async function ignoredGitPaths(folder: string, paths: string[]) {
   if (!paths.length) return new Set<string>();
   const out = await runGit(folder, ['check-ignore', '--stdin', '-z'], `${paths.join('\0')}\0`);
   return new Set(out.split('\0').filter(Boolean));
}

async function runGit(folder: string, args: string[], ignoreInput?: string) {
   try {
      const child = run('git', ['-C', folder, ...args], {
         // Windows looks for a program in the current folder first, and a repository must not be able
         // to bring its own git.exe.
         // VI: Windows tìm chương trình ở thư mục hiện tại trước, mà repository thì không được mang
         // VI: theo git.exe của nó.
         cwd: dirname(process.execPath),
         maxBuffer: 2 ** 26,
         timeout: 10 * 60_000,
         windowsHide: true,
         env: {
            ...process.env,
            // Nobody answers a question on a terminal here. VI: Ở đây không ai trả lời câu hỏi trên terminal.
            GIT_TERMINAL_PROMPT: '0',
            // Reading must not get in the way of an agent using git at the same moment.
            // VI: Việc đọc không được cản agent đang dùng git cùng lúc.
            GIT_OPTIONAL_LOCKS: '0',
            ...(mac && { PATH: `${process.env.PATH}:/opt/homebrew/bin:/usr/local/bin` }),
         },
      });
      if (ignoreInput !== undefined) {
         // Git can exit before consuming stdin. Its exit status is handled below.
         // VI: Git có thể thoát trước khi đọc hết stdin. Mã thoát được xử lý bên dưới.
         child.child.stdin?.on('error', () => {});
         child.child.stdin?.end(ignoreInput);
      }
      const { stdout } = await child;
      return stdout.trimEnd();
   } catch (error) {
      const { code, stderr } = error as { code?: unknown; stderr?: string };
      if (ignoreInput !== undefined && code === 1) return '';
      if (code === 'ENOENT') {
         throw new Problem('Máy này chưa cài Git.', 'Git is not installed on this computer.');
      }
      throw new Error(stderr?.trim() || String(error), { cause: error });
   }
}

export type GitWorktree = {
   path: string;
   head: string;
   branch: string;
   isBare: boolean;
   isMainWorktree: boolean;
   locked: boolean;
   prunable: boolean;
};

// `git worktree list --porcelain`: blocks separated by a blank line, the first block is the main one.
// VI: `git worktree list --porcelain`: các khối cách nhau một dòng trống, khối đầu là worktree chính.
export function parseWorktrees(text: string): GitWorktree[] {
   return text
      .split(/\r?\n\r?\n/)
      .map((block) => block.split(/\r?\n/).filter(Boolean))
      .filter((lines) => lines[0]?.startsWith('worktree '))
      .map((lines, index) => {
         const value = (key: string) =>
            lines.find((line) => line === key || line.startsWith(`${key} `))?.slice(key.length + 1);
         const has = (key: string) =>
            lines.some((line) => line === key || line.startsWith(`${key} `));
         return {
            path: value('worktree')!,
            head: value('HEAD') ?? '',
            branch: (value('branch') ?? '').replace(/^refs\/heads\//, ''),
            isBare: has('bare'),
            isMainWorktree: index === 0,
            locked: has('locked'),
            prunable: has('prunable'),
         };
      });
}

export const listWorktrees = async (repoPath: string) =>
   parseWorktrees(await git(repoPath, 'worktree', 'list', '--porcelain'));

export const repoRoot = (folder: string) => git(folder, 'rev-parse', '--show-toplevel');

// The common git folder, the same for a repo and all its linked worktrees.
// VI: Thư mục git chung, giống nhau cho repo và mọi worktree liên kết của nó.
export const commonDir = (folder: string) =>
   git(folder, 'rev-parse', '--path-format=absolute', '--git-common-dir');

export async function isValidBranchName(name: string) {
   return git('.', 'check-ref-format', '--branch', name).then(
      () => true,
      () => false
   );
}

const exists = (folder: string, ref: string) =>
   git(folder, 'rev-parse', '--verify', '--quiet', `${ref}^{commit}`).then(
      () => true,
      () => false
   );

// The base a new worktree starts from when none is chosen, in Orca's order.
// VI: Nhánh gốc mặc định cho worktree mới khi không chọn, theo thứ tự của Orca.
export async function defaultBaseRef(repoPath: string) {
   const head = await git(
      repoPath,
      'symbolic-ref',
      '--quiet',
      '--short',
      'refs/remotes/origin/HEAD'
   ).catch(() => '');
   for (const ref of [head, 'origin/main', 'origin/master', 'main', 'master']) {
      if (ref && (await exists(repoPath, ref))) return ref;
   }
   return 'HEAD';
}

export const branchExists = (repoPath: string, branch: string) =>
   exists(repoPath, `refs/heads/${branch}`);

export async function addWorktree(
   repoPath: string,
   path: string,
   branch: string,
   { existing, base }: { existing: boolean; base: string }
) {
   if (existing) return git(repoPath, 'worktree', 'add', path, branch);
   return git(repoPath, 'worktree', 'add', '--no-track', '-b', branch, path, base);
}

// What removing would lose. VI: Những gì sẽ mất nếu xoá.
export async function unsavedWork(path: string) {
   const files = (await git(path, 'status', '--porcelain').catch(() => ''))
      .split('\n')
      .filter(Boolean).length;
   const commits = Number(
      (await git(path, 'rev-list', '--count', '@{upstream}..HEAD').catch(() => '')) ||
         (await git(path, 'rev-list', '--count', 'HEAD', '--not', '--remotes').catch(() => '0'))
   );
   return { files, commits: Number.isFinite(commits) ? commits : 0 };
}

// Unregisters a worktree whose folder `removeFolder` has already deleted; git's own removal is not used to
// delete files, as it fails on Windows paths longer than MAX_PATH after unregistering part of the worktree.
// VI: Gỡ đăng ký worktree mà `removeFolder` đã xoá thư mục; không dùng lệnh xoá của git để xoá file, vì trên Windows
// VI: lệnh đó hỏng với đường dẫn dài hơn MAX_PATH sau khi đã gỡ đăng ký một phần worktree.
export async function unregisterWorktree(repoPath: string, path: string) {
   await git(repoPath, 'worktree', 'remove', '--force', '--', path);
}

// What `git worktree remove` without --force would refuse: changed or untracked files, whatever
// status.showUntrackedFiles says. An unreadable worktree counts as changed.
// VI: Những gì `git worktree remove` không có --force sẽ từ chối: file đã đổi hoặc chưa theo dõi, bất kể
// VI: status.showUntrackedFiles nói gì. Worktree không đọc được thì tính là có thay đổi.
export const hasChanges = (path: string) =>
   git(path, 'status', '--porcelain', '--untracked-files=normal').then(Boolean, () => true);

// Whether a worktree holds nothing that `base` (origin/<default branch>) lacks: no changed or untracked
// file, and HEAD is an ancestor of `base`, which also means no commit is left unpushed. A HEAD on the
// first-parent line of `base` is a worktree that never had work of its own (created and not used yet,
// or fast-forwarded), so it is not called merged. Any git failure answers false.
// VI: Worktree có chứa gì mà `base` (origin/<nhánh mặc định>) chưa có không: không có file đã đổi hay chưa theo dõi,
// VI: và HEAD là tổ tiên của `base`, nghĩa là cũng không còn commit chưa push. HEAD nằm trên dòng cha-thứ-nhất của
// VI: `base` là worktree chưa từng có việc riêng (mới tạo chưa dùng, hoặc được fast-forward), nên không tính là đã
// VI: merge. Mọi lỗi git trả về false.
export async function mergedInto(path: string, base: string) {
   try {
      const head = await git(path, 'rev-parse', '--verify', 'HEAD');
      if (!(await git(path, 'merge-base', '--is-ancestor', head, base).then(() => true, () => false))) {
         return false;
      }
      const line = await git(path, 'rev-list', '--first-parent', base, '--not', `${head}^@`);
      return !line.split(/\r?\n/).includes(head) && !(await hasChanges(path));
   } catch {
      return false;
   }
}

// The branch is deleted only when it holds nothing that is not elsewhere; otherwise it is kept.
// VI: Nhánh chỉ bị xoá khi không có gì chưa nằm ở nơi khác; nếu không thì giữ lại.
export async function deleteBranchIfMerged(repoPath: string, branch: string) {
   if (!branch) return false;
   return git(repoPath, 'branch', '-d', '--', branch).then(
      () => true,
      () => false
   );
}

export const userName = (repoPath: string) => git(repoPath, 'config', 'user.name').catch(() => '');
