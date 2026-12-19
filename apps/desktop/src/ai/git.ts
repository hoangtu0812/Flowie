// Git, through the git program, as Orca does (src/main/git): worktree listing, adding, removing and
// the checks before a removal.
// VI: Git, qua chương trình git, như Orca làm (src/main/git): liệt kê, thêm, xoá worktree và các bước
// VI: kiểm tra trước khi xoá.
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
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

// What `git worktree remove` without --force would refuse: changed or untracked files, whatever
// status.showUntrackedFiles says. An unreadable worktree counts as changed.
// VI: Những gì `git worktree remove` không có --force sẽ từ chối: file đã đổi hoặc chưa theo dõi, bất kể
// VI: status.showUntrackedFiles nói gì. Worktree không đọc được thì tính là có thay đổi.
export const hasChanges = (path: string) =>
   git(path, 'status', '--porcelain', '--untracked-files=normal').then(Boolean, () => true);

// Paths compare without case where the file system ignores it. VI: So đường dẫn không phân biệt hoa thường ở nơi hệ thống file không phân biệt.
export const sameFile = (one: string, other: string) =>
   process.platform === 'linux'
      ? resolve(one) === resolve(other)
      : resolve(one).toLowerCase() === resolve(other).toLowerCase();

// The admin folder `<common>/worktrees/<name>` whose `gitdir` file points at `<path>/.git`: git's own record
// of that linked worktree, found from the record side so it is known even when the folder is gone.
// VI: Thư mục quản trị `<common>/worktrees/<tên>` có file `gitdir` trỏ tới `<path>/.git`: bản ghi của chính git về
// VI: worktree liên kết đó, tìm từ phía bản ghi nên vẫn biết được khi thư mục đã mất.
export async function adminDirOf(repoPath: string, path: string) {
   const records = join(await commonDir(repoPath), 'worktrees');
   for (const name of await readdir(records).catch(() => [] as string[])) {
      const back = await readFile(join(records, name, 'gitdir'), 'utf8').catch(() => '');
      if (back && sameFile(dirname(back.trim()), path)) return join(records, name);
   }
   return undefined;
}

// origin's default branch as a fully qualified remote-tracking ref (never a short name, which a local
// branch called `origin/main` could answer), refreshed now from the configured origin, and the commit it
// points to, pinned for the checks that follow. Undefined without an origin, a default branch, or a
// successful fetch.
// VI: Nhánh mặc định của origin dưới dạng ref remote-tracking đầy đủ (không bao giờ là tên ngắn, thứ mà nhánh local tên
// VI: `origin/main` có thể trả lời), vừa được làm mới từ origin đã cấu hình, và commit nó trỏ tới, được ghim cho các
// VI: bước kiểm tra sau. Undefined khi không có origin, không có nhánh mặc định, hoặc fetch không thành công.
export async function fetchedDefault(repoPath: string) {
   const prefix = 'refs/remotes/origin/';
   try {
      if (!(await git(repoPath, 'remote', 'get-url', 'origin'))) return undefined;
      const head = await git(repoPath, 'symbolic-ref', '--quiet', `${prefix}HEAD`).catch(() => '');
      const candidates = head.startsWith(prefix) ? [head] : [`${prefix}main`, `${prefix}master`];
      for (const ref of candidates) {
         if (!(await exists(repoPath, ref))) continue;
         const branch = ref.slice(prefix.length);
         await git(repoPath, 'fetch', '--quiet', '--no-tags', 'origin', `+refs/heads/${branch}:${ref}`);
         return { ref, commit: await git(repoPath, 'rev-parse', '--verify', `${ref}^{commit}`) };
      }
      return undefined;
   } catch {
      return undefined;
   }
}

// HEAD when it and the worktree's branch tip are both in `commit` and HEAD is not on `commit`'s first-parent
// line, i.e. the worktree had work of its own that was merged (created-and-unused and fast-forwarded ones
// are not). Undefined otherwise or on any git failure.
// VI: HEAD khi nó và đầu nhánh của worktree đều nằm trong `commit` và HEAD không nằm trên dòng cha-thứ-nhất của
// VI: `commit`, tức worktree đã có việc riêng được merge (worktree mới tạo chưa dùng hay được fast-forward thì không).
// VI: Undefined trong trường hợp khác hoặc khi git lỗi.
export async function mergedHead(path: string, commit: string, branch: string) {
   try {
      const head = await git(path, 'rev-parse', '--verify', 'HEAD^{commit}');
      const tips = [head];
      if (branch) tips.push(await git(path, 'rev-parse', '--verify', `refs/heads/${branch}^{commit}`));
      for (const tip of tips) {
         const inside = await git(path, 'merge-base', '--is-ancestor', tip, commit).then(() => true, () => false);
         if (!inside) return undefined;
      }
      const line = await git(path, 'rev-list', '--first-parent', commit, '--not', `${head}^@`);
      return line.split(/\r?\n/).includes(head) ? undefined : head;
   } catch {
      return undefined;
   }
}

// Ignored folders that only hold what a build or install makes again.
// VI: Thư mục bị ignore chỉ chứa thứ build hay install tạo lại được.
const DISPOSABLE = new Set([
   'node_modules', 'dist', 'build', 'out', '.next', '.turbo', '.cache', 'coverage', '__pycache__',
   '.pytest_cache', '.mypy_cache', '.ruff_cache', 'test-evidence', 'test-results', 'playwright-report',
]);

// What in a worktree would be lost by deleting it although its history is merged: changed, untracked or
// ignored entries, except ignored folders named in DISPOSABLE that hold no repository of their own, and
// initialized submodules (which keep refs and stashes of their own). `--ignored=matching` lists an ignored
// folder once without reading inside it, so node_modules costs nothing. Any git failure throws.
// VI: Những gì trong worktree sẽ mất khi xoá dù lịch sử đã merge: mục đã đổi, chưa theo dõi hoặc bị ignore, trừ thư mục
// VI: bị ignore có tên trong DISPOSABLE và không chứa repository riêng, và submodule đã khởi tạo (có ref và stash riêng).
// VI: `--ignored=matching` liệt kê thư mục bị ignore một lần mà không đọc bên trong, nên node_modules không tốn gì.
// VI: Git lỗi thì ném lỗi.
export async function keptContent(path: string) {
   const status = await git(
      path,
      'status',
      '--porcelain=v1',
      '-z',
      '--untracked-files=normal',
      '--ignored=matching',
      '--ignore-submodules=none'
   );
   const kept: string[] = [];
   for (const entry of status.split('\u0000').filter(Boolean)) {
      const file = entry.slice(3);
      const folder = file.endsWith('/') ? (file.slice(0, -1).split('/').pop() ?? '') : '';
      const disposable =
         entry.startsWith('!! ') && DISPOSABLE.has(folder) && !existsSync(join(path, file, '.git'));
      if (!disposable) kept.push(file || entry);
   }
   const submodules = await git(path, 'submodule', 'status', '--recursive');
   for (const line of submodules.split(/\r?\n/).filter(Boolean)) {
      if (!line.startsWith('-')) kept.push(line.trim().split(/\s+/)[1] ?? line);
   }
   return kept;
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
