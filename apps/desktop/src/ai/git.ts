// Git, through the git program: worktree listing, adding, removing and
// the checks before a removal.
// VI: Git, qua chương trình git: liệt kê, thêm, xoá worktree và các bước
// VI: kiểm tra trước khi xoá.
import { execFile } from 'node:child_process';
import { lstat, readdir } from 'node:fs/promises';
import { dirname, join, toNamespacedPath } from 'node:path';
import { promisify } from 'node:util';
import { ownEnv } from './node-path';
import { linuxOf } from './wsl';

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

// For a program that failed without a word of its own, as one stopped for taking too long. Node's message holds the whole
// command line, which means nothing to the person: it goes to the log.
// VI: Cho chương trình hỏng mà không tự nói gì, như khi bị dừng vì quá lâu. Câu lỗi của Node chứa cả dòng lệnh, vô nghĩa với
// VI: người dùng: nó chỉ vào nhật ký.
export function silent(name: string, cause: unknown) {
   const { killed, code } = cause as { killed?: boolean; code?: unknown };
   const late = !!killed && code == null;
   if (late) console.error(`[${name}]`, cause);
   const why = code == null ? '' : ` (${code})`;
   const problem = late
      ? new Problem(
           `${name} không trả lời kịp nên Flowie đã dừng nó. Máy hoặc mạng có thể đang chậm, hãy thử lại.`,
           `${name} did not answer in time, so Flowie stopped it. The computer or the network may be slow; try again.`
        )
      : new Problem(`${name} gặp lỗi mà không cho biết lý do${why}.`, `${name} failed without saying why${why}.`);
   return Object.assign(problem, { cause });
}

// Git refuses a folder that belongs to another account, as one inside WSL does, until the person says it may be opened. Git's own
// words end with the command for exactly this folder; it is shown and never run here, since it takes a protection away.
// VI: Git từ chối thư mục thuộc tài khoản khác, như thư mục trong WSL, cho tới khi người dùng cho phép mở. Lời của git kết thúc bằng lệnh
// VI: cho đúng thư mục này; lệnh chỉ được hiện ra chứ không bao giờ chạy ở đây, vì nó gỡ bỏ một lớp bảo vệ.
export class NotOwned extends Problem {
   constructor(command: string) {
      super(
         `Git không mở thư mục này vì nó thuộc về một tài khoản khác. Nếu bạn tin thư mục này, hãy chạy lệnh sau trong terminal rồi thử lại: ${command}`,
         `Git does not open this folder because it belongs to another account. If you trust it, run this in a terminal and try again: ${command}`
      );
   }
}
// `safe.directory` is the setting's name, so it is there in every language git speaks. VI: `safe.directory` là tên thiết lập, nên git nói tiếng nào cũng có.
const failure = (said: string, cause: unknown) => {
   const command = /^\s*(git config --global --add safe\.directory .+?)\s*$/m.exec(said)?.[1];
   return Object.assign(command ? new NotOwned(command) : new Error(said), { cause });
};

// Options for a command that only looks. `git diff` writes the index again where files only have a new time, and holds index.lock
// meanwhile, so a commit made at that moment is refused; GIT_OPTIONAL_LOCKS stops this for `git status` alone.
// Inside WSL the index was written by git in Linux, whose inode, owner and ctime never match what Windows sees, and git then reads
// every file again: only the size and the time in whole seconds are compared there. That can miss an edit which keeps both, so
// nothing that writes, or that decides whether a worktree may go, uses this.
// VI: Tuỳ chọn cho lệnh chỉ xem. `git diff` ghi lại index khi có file chỉ đổi giờ sửa, và giữ index.lock trong lúc đó, nên commit đúng lúc
// VI: ấy bị từ chối; GIT_OPTIONAL_LOCKS chỉ ngăn được việc này với `git status`.
// VI: Trong WSL, index do git ở Linux ghi, có inode, chủ file và ctime không bao giờ khớp với những gì Windows thấy, nên git đọc lại mọi
// VI: file: ở đó chỉ so cỡ và giờ sửa tính theo giây. Cách so này có thể bỏ sót một lần sửa giữ nguyên cả hai, nên lệnh ghi hay bước quyết
// VI: định một worktree có được xoá không thì không dùng.
export const looking = (folder: string) => [
   '-c', 'diff.autoRefreshIndex=false',
   ...(linuxOf(folder) ? ['-c', 'core.checkStat=minimal', '-c', 'core.trustctime=false', ...asLinux(folder)] : []),
];
// Windows does not see the run permission of a file inside WSL: without this, git takes every script for changed and stages it as one
// that cannot run. Line endings stay as they are, as git in Linux leaves them. The checks before a worktree is removed do without it:
// there a file that only changed its permission still counts as work.
// VI: Windows không thấy quyền chạy của file nằm trong WSL: thiếu tuỳ chọn này, git coi mọi script là đã đổi và stage nó thành file không
// VI: chạy được. Kiểu xuống dòng giữ nguyên, như git trong Linux vẫn làm. Các bước kiểm tra trước khi xoá worktree không dùng tuỳ chọn này:
// VI: ở đó file chỉ đổi quyền vẫn tính là việc chưa lưu.
// A repository's .gitattributes still decides; a core.autocrlf of its own does not. VI: .gitattributes của repository vẫn quyết định; core.autocrlf nó tự đặt thì không.
export const asLinux = (folder: string) => (linuxOf(folder) ? ['-c', 'core.fileMode=false', '-c', 'core.autocrlf=false'] : []);
// Called first by whatever has git write files or make a worktree: Windows' git writes them without the run permission and with its own
// line endings, and git in Linux takes a worktree made here for a broken one. To go once git runs inside WSL (DTD-2301).
// VI: Được gọi trước tiên bởi mọi thao tác khiến git ghi file hoặc tạo worktree: git của Windows ghi file mất quyền chạy và theo kiểu xuống
// VI: dòng của nó, còn git trong Linux coi worktree tạo ở đây là hỏng. Sẽ bỏ khi git chạy được trong WSL (DTD-2301).
export function refuseInWsl(folder: string) {
   const distro = linuxOf(folder);
   if (!distro) return;
   throw new Problem(
      `Dự án này nằm trong WSL. Làm việc này từ Flowie có thể khiến script mất quyền chạy, đổi kiểu xuống dòng hoặc hỏng worktree, nên Flowie chưa làm gì. Hãy làm trong terminal ${distro}.`,
      `This project is inside WSL. Doing this from Flowie can take the run permission off scripts, change line endings or break the worktree, so nothing was done. Do it in the ${distro} terminal.`
   );
}

// Windows cannot read a symbolic link inside WSL: git lists each one as changed, and nothing here can tell whether it is.
// VI: Windows không đọc được symlink nằm trong WSL: git liệt kê cái nào cũng là đã đổi, và ở đây không có cách nào biết nó có đổi thật không.
export const isWslLink = async (root: string, file: string) =>
   !!linuxOf(root) && lstat(join(root, file)).then(() => false, ({ code }) => code !== 'ENOENT' && code !== 'ENOTDIR');
// Before files are staged. A link cannot be read, and an ordinary file in the place of one would be stored as a link that points to
// whatever the file says. VI: Gọi trước khi stage file. Symlink thì không đọc được, còn file thường nằm ở chỗ của một symlink sẽ bị lưu
// VI: thành symlink trỏ tới đúng những gì file đó ghi.
export async function refuseWslLinks(root: string, files: string[]) {
   const distro = linuxOf(root);
   if (!distro || !files.length) return;
   const were = (await git(root, '--literal-pathspecs', 'ls-files', '-s', '-z', '--', ...files)).split('\0').filter((one) => one.startsWith('120000 ')).map((one) => one.slice(one.indexOf('\t') + 1));
   for (const file of files) {
      const there = await lstat(join(root, file)).then(() => true, () => false);
      if ((await isWslLink(root, file)) || (there && were.includes(file.replaceAll('\\', '/')))) {
         throw new Problem(
            `${file} là symlink trong WSL, hoặc vừa thay cho một symlink. Flowie không stage đúng được nó nên chưa stage gì. Hãy stage file này trong terminal ${distro}.`,
            `${file} is a symbolic link inside WSL, or took the place of one. Flowie cannot stage it rightly, so nothing was staged. Stage it in the ${distro} terminal.`
         );
      }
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

// `git diff --no-index` says "they differ" with exit code 1, which is the answer here, not a failure.
// VI: `git diff --no-index` báo "có khác nhau" bằng mã thoát 1, ở đây đó là câu trả lời chứ không phải lỗi.
export async function gitDiffWithText(folder: string, file: string, text: string) {
   const args = ['diff', '--no-index', '--no-color', '--ignore-cr-at-eol', '--', file, '-'];
   return runGit(folder, args, text).catch((cause: Error) => {
      const { code, stdout } = (cause.cause ?? {}) as { code?: unknown; stdout?: string };
      if (code === 1 && typeof stdout === 'string') return stdout.trimEnd();
      throw cause;
   });
}

export const gitOptions = (extra: Record<string, string> = {}) => ({
   // Windows looks for a program in the current folder first, and a repository must not be able
   // to bring its own git.exe.
   // VI: Windows tìm chương trình ở thư mục hiện tại trước, mà repository thì không được mang
   // VI: theo git.exe của nó.
   cwd: dirname(process.execPath),
   windowsHide: true,
   env: {
      ...ownEnv(),
      // Nobody answers a question on a terminal here. VI: Ở đây không ai trả lời câu hỏi trên terminal.
      GIT_TERMINAL_PROMPT: '0',
      // Reading must not get in the way of an agent using git at the same moment.
      // VI: Việc đọc không được cản agent đang dùng git cùng lúc.
      GIT_OPTIONAL_LOCKS: '0',
      ...(mac && { PATH: `${process.env.PATH}:/opt/homebrew/bin:/usr/local/bin` }),
      ...extra,
   },
});

// Git's output byte for byte, for patches and file contents. `fine` holds the exit codes that are an answer, not a failure.
// VI: Kết quả của git đúng từng byte, cho bản vá và nội dung file. `fine` là các mã thoát được coi là câu trả lời, không phải lỗi.
export async function gitBytes(folder: string, args: string[], input?: Buffer, fine = [0]): Promise<Buffer> {
   return new Promise((done, fail) => {
      const child = execFile(
         'git',
         ['-C', folder, ...args],
         { ...gitOptions(), encoding: 'buffer', maxBuffer: 2 ** 26, timeout: 60_000 },
         (error, stdout, stderr) => {
            if (!error || fine.includes(error.code as number)) return done(stdout);
            if ((error as NodeJS.ErrnoException).code === 'ENOENT') return fail(new Problem('Máy này chưa cài Git.', 'Git is not installed on this computer.'));
            const said = stderr.toString('utf8').trim();
            fail(said ? failure(said, error) : silent('Git', error));
         }
      );
      child.stdin?.on('error', () => {});
      child.stdin?.end(input);
   });
}

async function runGit(folder: string, args: string[], ignoreInput?: string, extra: Record<string, string> = {}) {
   try {
      const child = run('git', ['-C', folder, ...args], { ...gitOptions(extra), maxBuffer: 2 ** 26, timeout: 10 * 60_000 });
      if (ignoreInput !== undefined) {
         // Git can exit before consuming stdin. Its exit status is handled below.
         // VI: Git có thể thoát trước khi đọc hết stdin. Mã thoát được xử lý bên dưới.
         child.child.stdin?.on('error', () => {});
         child.child.stdin?.end(ignoreInput);
      }
      const { stdout } = await child;
      return stdout.trimEnd();
   } catch (error) {
      const { code, stderr, stdout } = error as { code?: unknown; stderr?: string; stdout?: string };
      if (ignoreInput !== undefined && code === 1 && args[0] === 'check-ignore') return '';
      if (code === 'ENOENT') {
         throw new Problem('Máy này chưa cài Git.', 'Git is not installed on this computer.');
      }
      // "nothing to commit" and a merge's conflicts come as ordinary output. VI: "nothing to commit" và xung đột khi merge được in như output thường.
      const said = stderr?.trim() || (typeof code === 'number' && stdout?.trim().split('\n').slice(-3).join('\n'));
      throw said ? failure(said, error) : silent('Git', error);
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

// The base a new worktree starts from when none is chosen: the first of these that exists.
// VI: Nhánh gốc mặc định cho worktree mới khi không chọn: cái đầu tiên có thật trong các lựa chọn sau.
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

// Git as the merged cleanup runs it: history as the objects record it, with replace refs and grafts turned
// off so `git replace --graft` cannot make an unpushed commit look merged, the file system monitor and
// untracked cache off so status reads the disk, and long paths on so Windows can delete node_modules/.pnpm.
// VI: Git như việc dọn worktree đã merge chạy nó: lịch sử đúng như object ghi, tắt replace ref và graft để
// VI: `git replace --graft` không làm commit chưa push trông như đã merge, tắt fsmonitor và untracked cache để status đọc
// VI: đĩa thật, và bật đường dẫn dài để Windows xoá được node_modules/.pnpm.
const STRICT = {
   GIT_NO_REPLACE_OBJECTS: '1',
   GIT_GRAFT_FILE: process.platform === 'win32' ? 'NUL' : '/dev/null',
};
export const strictGit = (folder: string, ...args: string[]) =>
   runGit(
      folder,
      ['-c', 'core.longpaths=true', '-c', 'core.fsmonitor=false', '-c', 'core.untrackedCache=false', '-c', 'advice.graftFileDeprecated=false', ...args],
      undefined,
      STRICT
   );

// origin's default branch as a fully qualified remote-tracking ref (never a short name, which a local
// branch called `origin/main` could answer), refreshed now from the configured origin, and the commit it
// points to. Undefined without an origin, a default branch, or a successful fetch.
// VI: Nhánh mặc định của origin dưới dạng ref remote-tracking đầy đủ (không bao giờ là tên ngắn, thứ mà nhánh local tên
// VI: `origin/main` có thể trả lời), vừa được làm mới từ origin đã cấu hình, và commit nó trỏ tới. Undefined khi không có
// VI: origin, không có nhánh mặc định, hoặc fetch không thành công.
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
         return { ref, commit: await strictGit(repoPath, 'rev-parse', '--verify', `${ref}^{commit}`) };
      }
      return undefined;
   } catch {
      return undefined;
   }
}

// HEAD when it and the worktree's branch tip are both ancestors of `commit` in the real history (no replace
// refs, no grafts, not a shallow repository) and HEAD is not on `commit`'s first-parent line, i.e. the
// worktree had work of its own that was merged (created-and-unused and fast-forwarded ones are not).
// Undefined otherwise or on any git failure.
// VI: HEAD khi nó và đầu nhánh của worktree đều là tổ tiên của `commit` trong lịch sử thật (không replace ref, không
// VI: graft, không phải repository shallow) và HEAD không nằm trên dòng cha-thứ-nhất của `commit`, tức worktree đã có
// VI: việc riêng được merge (worktree mới tạo chưa dùng hay được fast-forward thì không). Undefined trong trường hợp
// VI: khác hoặc khi git lỗi.
export async function mergedHead(path: string, commit: string, branch: string) {
   try {
      if ((await strictGit(path, 'rev-parse', '--is-shallow-repository')) !== 'false') return undefined;
      const head = await strictGit(path, 'rev-parse', '--verify', 'HEAD^{commit}');
      const tips = [head];
      if (branch) tips.push(await strictGit(path, 'rev-parse', '--verify', `refs/heads/${branch}^{commit}`));
      for (const tip of tips) {
         const inside = await strictGit(path, 'merge-base', '--is-ancestor', tip, commit).then(
            () => true,
            () => false
         );
         if (!inside) return undefined;
      }
      const line = await strictGit(path, 'rev-list', '--first-parent', commit, '--not', `${head}^@`);
      return line.split(/\r?\n/).includes(head) ? undefined : head;
   } catch {
      return undefined;
   }
}

// Whether every commit the worktree's HEAD reflog and its branch's reflog name is in `commit` on the real
// history, so a commit made there and left behind (a detached commit, an amend, a reset) is not lost with the
// worktree. A reflog naming a commit git no longer has, or more than 2000 of them, answers false.
// VI: Mọi commit mà reflog HEAD của worktree và reflog của nhánh nêu có nằm trong `commit` trên lịch sử thật không, để
// VI: commit làm ở đó rồi bỏ lại (commit detached, amend, reset) không mất cùng worktree. Reflog nêu commit git không còn,
// VI: hoặc hơn 2000 commit, thì trả về false.
export async function reflogInside(path: string, commit: string, branch: string) {
   try {
      const logs = await Promise.all(
         ['HEAD', ...(branch ? [`refs/heads/${branch}`] : [])].map((ref) =>
            strictGit(path, 'reflog', 'show', '--format=%H', ref, '--')
         )
      );
      const named = [...new Set(logs.join('\n').split(/\r?\n/).filter((line) => /^[0-9a-f]{40,64}$/.test(line)))];
      if (named.length > 2000) return false;
      if (!named.length) return true;
      return !(await strictGit(path, 'rev-list', '--max-count=1', ...named, '--not', commit));
   } catch {
      return false;
   }
}

// Ignored folders that only hold what a build or install makes again.
// VI: Thư mục bị ignore chỉ chứa thứ build hay install tạo lại được.
const DISPOSABLE = new Set([
   'node_modules', 'dist', 'build', 'out', '.next', '.turbo', '.cache', 'coverage', '__pycache__',
   '.pytest_cache', '.mypy_cache', '.ruff_cache', 'test-evidence', 'test-results', 'playwright-report',
]);

// The repositories anywhere inside a worktree other than its own: a `.git` file or folder below the top, or a
// bare repository (a folder holding HEAD, objects and refs). Links and junctions are not followed (a Dirent
// of a link is not a directory); a folder that cannot be read throws.
// VI: Các repository ở bất kỳ đâu trong worktree ngoài chính nó: file hay thư mục `.git` bên dưới cấp trên cùng, hoặc
// VI: repository bare (thư mục chứa HEAD, objects và refs). Không đi theo liên kết hay junction (Dirent của liên kết không
// VI: phải thư mục); thư mục không đọc được thì ném lỗi.
async function nestedRepositories(worktree: string) {
   const found: string[] = [];
   const walk = async (at: string): Promise<void> => {
      const entries = await readdir(toNamespacedPath(at), { withFileTypes: true });
      const names = new Map(entries.map((entry) => [entry.name, entry]));
      const bare =
         names.get('HEAD')?.isFile() && names.get('objects')?.isDirectory() && names.get('refs')?.isDirectory();
      if (bare) found.push(at);
      for (const entry of entries) {
         if (entry.name === '.git' && at !== worktree) found.push(join(at, entry.name));
         else if (entry.isDirectory() && entry.name !== '.git') await walk(join(at, entry.name));
      }
   };
   await walk(worktree);
   return found;
}

// What in a worktree `git worktree remove` would delete although it is not in the merged history: changed,
// untracked or ignored entries, except ignored folders named in DISPOSABLE; any repository nested anywhere
// inside (`nestedRepositories`); index entries marked assume-unchanged or skip-worktree, whose edits status
// does not show; and initialized submodules. `--ignored=matching` lists an ignored folder once without
// reading inside it. Any failure throws.
// VI: Những gì trong worktree mà `git worktree remove` sẽ xoá dù không nằm trong lịch sử đã merge: mục đã đổi, chưa theo
// VI: dõi hoặc bị ignore, trừ thư mục bị ignore có tên trong DISPOSABLE; mọi repository lồng ở bất kỳ đâu bên trong
// VI: (`nestedRepositories`); mục index được đánh dấu assume-unchanged hoặc skip-worktree, thứ mà status không hiện thay
// VI: đổi; và submodule đã khởi tạo. `--ignored=matching` liệt kê thư mục bị ignore một lần mà không đọc bên trong. Lỗi thì
// VI: ném ra.
// Ignored files in `spare` are not counted: the caller knows they are copies. VI: File bị ignore nằm trong `spare` không được tính: nơi gọi biết đó là bản sao.
export async function keptContent(path: string, spare = new Set<string>()) {
   const status = await strictGit(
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
      if (entry.startsWith('!! ') && spare.has(file)) continue;
      const folder = file.endsWith('/') ? (file.slice(0, -1).split('/').pop() ?? '') : '';
      if (!entry.startsWith('!! ') || !DISPOSABLE.has(folder)) kept.push(file || entry);
   }
   kept.push(...(await nestedRepositories(path)));
   for (const line of (await strictGit(path, 'ls-files', '-v')).split(/\r?\n/)) {
      if (/^[a-zS]/.test(line)) kept.push(line.slice(2));
   }
   for (const line of (await strictGit(path, 'submodule', 'status', '--recursive')).split(/\r?\n/)) {
      if (line && !line.startsWith('-')) kept.push(line.trim().split(/\s+/)[1] ?? line);
   }
   return kept;
}

// `git worktree remove` without --force unless the person chose to lose changes: git checks again for
// changed or untracked files and a lock, deletes the folder and its own record. Never used on the main one.
// VI: `git worktree remove` không có --force trừ khi người dùng đã chọn bỏ thay đổi: git kiểm tra lại file đã đổi hay chưa
// VI: theo dõi và khoá, xoá thư mục và bản ghi của chính nó. Không bao giờ dùng cho worktree chính.
export const removeWorktree = (repoPath: string, path: string, force: boolean) =>
   strictGit(repoPath, 'worktree', 'remove', ...(force ? ['--force'] : []), '--', path);

// The branch is deleted only when it holds nothing that is not elsewhere, judged on the real history (no
// replace refs or grafts); otherwise it is kept.
// VI: Nhánh chỉ bị xoá khi không có gì chưa nằm ở nơi khác, xét trên lịch sử thật (không replace ref hay graft); nếu
// VI: không thì giữ lại.
export async function deleteBranchIfMerged(repoPath: string, branch: string) {
   if (!branch) return false;
   return strictGit(repoPath, 'branch', '-d', '--', branch).then(
      () => true,
      () => false
   );
}

export const userName = (repoPath: string) => git(repoPath, 'config', 'user.name').catch(() => '');
