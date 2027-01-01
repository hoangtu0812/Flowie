// Git, through the git program: worktree listing, adding, removing and
// the checks before a removal.
// VI: Git, qua chương trình git: liệt kê, thêm, xoá worktree và các bước
// VI: kiểm tra trước khi xoá.
import { execFile, spawn, type ExecFileException } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { dirname, join, resolve, toNamespacedPath } from 'node:path';
import { ownEnv } from './node-path';
import { stopTree } from './process-tree';
import { linuxOf, linuxPath, windowsPath } from './wsl';
import { inLinux, linuxEnv, wordsOf, wslFailed } from './wsl-program';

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

// Nothing new starts in a folder that is not there: a chat or a terminal would come up somewhere else, or not at all. Its drive may only be
// away, which the words must hold for too, and may take long to answer, so nothing else waits for it.
// VI: Không mở gì mới ở thư mục không có: chat hay terminal sẽ mở ở chỗ khác, hoặc không mở được. Có thể ổ đĩa chỉ đang vắng, nên câu chữ
// VI: phải đúng cho cả trường hợp đó; ổ đó cũng có thể trả lời rất lâu, nên không việc nào khác phải chờ.
export const isThere = (folder: string) => stat(folder).then(() => true, ({ code }: NodeJS.ErrnoException) => code === 'EACCES' || code === 'EPERM');
export const notThere = () =>
   new Problem(
      'Không tìm thấy thư mục của worktree này. Có thể nó đã bị xoá, hoặc ổ đĩa chứa nó chưa được kết nối.',
      'The folder of this worktree cannot be found. It may have been deleted, or its drive is not connected.'
   );
export async function needFolder(folder: string) {
   if (!(await isThere(folder))) throw notThere();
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
   constructor(command: string, distro = '') {
      super(
         `Git không mở thư mục này vì nó thuộc về một tài khoản khác. Nếu bạn tin thư mục này, hãy chạy lệnh sau trong terminal${distro && ` ${distro}`} rồi thử lại: ${command}`,
         `Git does not open this folder because it belongs to another account. If you trust it, run this in ${distro ? `the ${distro}` : 'a'} terminal and try again: ${command}`
      );
   }
}
// The Linux a project is in cannot be used, so nothing is known about its repository. VI: Không dùng được bản Linux chứa dự án, nên không biết gì về repository của nó.
export class NoLinux extends Problem {}
// Git's own words, or a problem that says more than they do. `safe.directory` is the setting's name, so it is there in every language git speaks.
// VI: Lời của chính git, hoặc một lỗi nói rõ hơn. `safe.directory` là tên thiết lập, nên git nói tiếng nào cũng có.
const failure = (said: string, distro: string | undefined, folder: string) => {
   const command = /^\s*(git config --global --add safe\.directory .+?)\s*$/m.exec(said)?.[1];
   if (command) return new NotOwned(command, distro);
   // A worktree that Windows' git made inside WSL is written down with an address only Windows knows. Putting that right writes in the
   // person's `.git` and takes the worktree from Windows' git, so the command is shown and never run here.
   // VI: Worktree do git của Windows tạo trong WSL được ghi bằng địa chỉ chỉ Windows hiểu. Sửa điều đó là ghi vào `.git` của người dùng và khiến
   // VI: git của Windows không dùng được worktree nữa, nên lệnh chỉ được hiện ra chứ không bao giờ chạy ở đây.
   const project = distro && /not a git repository: (\/\/wsl.+?)\/\.git\/worktrees\/[^/]+\s*$/im.exec(said)?.[1];
   if (project) {
      const quoted = (path: string) => `'${linuxPath(path).replaceAll("'", "'\\''")}'`;
      const repair = `git -C ${quoted(project)} worktree repair ${quoted(folder)}`;
      return new Problem(`Worktree này do git của Windows tạo, nên git trong ${distro} chưa đọc được. Hãy chạy lệnh sau trong terminal ${distro} rồi thử lại; sau đó git của Windows không dùng được worktree này nữa: ${repair}`, `Windows' git made this worktree, so git in ${distro} cannot read it yet. Run this in the ${distro} terminal and try again; Windows' git can no longer use the worktree after that: ${repair}`);
   }
   // Another git answers there than the one on Windows, with its own sign-in and network. VI: Ở đó là một git khác với git trên Windows, có đăng nhập và mạng riêng.
   if (distro && /could not resolve host/i.test(said)) {
      return new Problem(`Chưa lấy về hay đẩy lên được gì: ${distro} không tìm được địa chỉ của máy chủ. Chỗ cần sửa là mạng hoặc DNS trong ${distro}, không phải Flowie. Git báo: ${said}`, `Nothing was fetched or pushed: ${distro} could not find the server's address. What needs fixing is the network or DNS inside ${distro}, not Flowie. Git said: ${said}`);
   }
   if (distro && SIGN_IN.test(said)) {
      return new Problem(`Git trong ${distro} chưa đăng nhập được vào máy chủ. Hãy chạy \`git fetch\` một lần trong terminal ${distro} để đăng nhập rồi thử lại. Git báo: ${said}`, `Git in ${distro} could not sign in to the server. Run \`git fetch\` once in the ${distro} terminal to sign in, then try again. Git said: ${said}`);
   }
   return new Error(said);
};

// Options for a command that only looks. `git diff` writes the index again where files only have a new time, and holds index.lock
// meanwhile, so a commit made at that moment is refused; GIT_OPTIONAL_LOCKS stops this for `git status` alone.
// VI: Tuỳ chọn cho lệnh chỉ xem. `git diff` ghi lại index khi có file chỉ đổi giờ sửa, và giữ index.lock trong lúc đó, nên commit đúng lúc
// VI: ấy bị từ chối; GIT_OPTIONAL_LOCKS chỉ ngăn được việc này với `git status`.
export const LOOKING = ['-c', 'diff.autoRefreshIndex=false'];
// The GitHub login owning a remote address, over https or ssh; undefined anywhere else.
// VI: Login GitHub sở hữu một địa chỉ remote, qua https hay ssh; nơi khác thì undefined.
// What git says when the server did not let it in. VI: Những gì git nói khi máy chủ không cho nó vào.
export const SIGN_IN = /terminal prompts disabled|could not read (Username|Password)|unable to get password from user|Authentication failed|Permission denied \(|Host key verification failed/i;

export function githubOwner(url: string) {
   return /^(?:https?:\/\/(?:[^@/]*@)?|ssh:\/\/(?:[^@/]*@)?|[^@/:]*@)?github\.com[:/]([\w-]{1,39})\/[\w.-]+?(?:\.git)?\/?$/i.exec(
      url.trim()
   )?.[1];
}

export async function git(folder: string, ...args: string[]) {
   return runGit(folder, args);
}

// Git at work that runs the hooks of the project, as a commit or a merge does. A hook may never end, so after `limit` it is stopped with all
// it started, and nothing else is. Everything it printed comes back, for whoever has to put it right.
// VI: Git làm việc có chạy hook của dự án, như commit hay merge. Hook có thể không bao giờ dừng, nên quá `limit` thì nó bị dừng cùng mọi thứ nó
// VI: đã mở, và không dừng gì khác. Mọi thứ nó in ra được trả về, cho nơi phải sửa.
export type GitWork = { ok: boolean; said: string; late?: true };
export function gitWork(folder: string, args: string[], limit = 10 * 60_000): Promise<GitWork> {
   return new Promise((done) => {
      const git = gitCommand(folder, args);
      let [said, late] = ['', false];
      const child = spawn(git.program, git.args, { ...git.options, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'] });
      const end = (ok: boolean) => {
         clearTimeout(timer);
         done({ ok, said: said.trim(), ...(late && { late }) });
      };
      const timer = setTimeout(() => {
         late = true;
         stopTree(child);
         // What a hook left open in the background must not hold the answer. VI: Thứ hook để chạy nền không được giữ câu trả lời.
         child.stdout.destroy();
         child.stderr.destroy();
      }, limit);
      const hear = (chunk: Buffer) => (said = (said + chunk.toString('utf8')).slice(-20_000));
      child.stdout.on('data', hear);
      child.stderr.on('data', hear);
      child.once('error', (cause) => ((said ||= cause.message), end(false)));
      child.once('exit', (code) => setTimeout(() => end(code === 0 && !late), 50));
   });
}

// The files that would conflict if two commits were joined, without touching any folder. Undefined when git cannot say, as before 2.38.
// VI: Các file sẽ xung đột nếu gộp hai commit, mà không đụng tới thư mục nào. Undefined khi git không trả lời được, như bản trước 2.38.
export async function clashesOf(folder: string, one: string, other: string): Promise<string[] | undefined> {
   const { ok, said } = await gitWork(folder, ['-c', 'core.quotePath=false', 'merge-tree', '--write-tree', '--name-only', '--no-messages', one, other], 60_000);
   const [tree, ...files] = said.split('\n').map((line) => line.trim()).filter(Boolean);
   if (!/^[0-9a-f]{40,64}$/.test(tree ?? '')) return undefined;
   return ok ? [] : [...new Set(files)];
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
export const gitDiffWithText = async (folder: string, file: string, text: string) =>
   (await gitBytes(folder, ['diff', '--no-index', '--no-color', '--ignore-cr-at-eol', '--', file, '-'], Buffer.from(text), [0, 1])).toString('utf8').trimEnd();

const gitOptions = (given: Record<string, string>, linux: boolean) => ({
   // Windows looks for a program in the current folder first, and a repository must not be able
   // to bring its own git.exe.
   // VI: Windows tìm chương trình ở thư mục hiện tại trước, mà repository thì không được mang
   // VI: theo git.exe của nó.
   cwd: dirname(process.execPath),
   windowsHide: true,
   env: linux ? linuxEnv(ownEnv(), given) : { ...ownEnv(), ...(mac && { PATH: `${process.env.PATH}:/opt/homebrew/bin:/usr/local/bin` }), ...given },
});

// How git is started for a folder: the git of the Linux it is in, or this computer's. One place for every call, since two gits writing one
// index undo each other's work: each finds every file changed in what the other wrote down.
// VI: Git được mở thế nào cho một thư mục: git của bản Linux chứa nó, hoặc git của máy này. Một chỗ cho mọi lời gọi, vì hai git cùng ghi một
// VI: index thì phá việc của nhau: bên này thấy mọi file đều đã đổi so với những gì bên kia ghi.
export function gitCommand(folder: string, args: string[], extra: Record<string, string> = {}) {
   const distro = linuxOf(folder);
   const given = {
      // Nobody answers a question on a terminal here. VI: Ở đây không ai trả lời câu hỏi trên terminal.
      GIT_TERMINAL_PROMPT: '0',
      // Reading must not get in the way of an agent using git at the same moment.
      // VI: Việc đọc không được cản agent đang dùng git cùng lúc.
      GIT_OPTIONAL_LOCKS: '0',
      // ssh asks on the terminal wsl.exe gives it, past git, and would wait there unseen: this has it ask a program that says no. The
      // person's own ssh settings stay in use, which GIT_SSH_COMMAND would replace.
      // shortcut: OpenSSH before 8.4 (Ubuntu 20.04) ignores it and waits until git is stopped; use BatchMode there if someone meets it.
      // VI: ssh hỏi trên terminal mà wsl.exe cấp cho nó, không qua git, và sẽ chờ ở đó mà không ai thấy: hai biến này khiến nó hỏi một chương
      // VI: trình luôn từ chối. Cấu hình ssh của người dùng vẫn có hiệu lực, còn GIT_SSH_COMMAND thì thay mất nó.
      // VI: shortcut: OpenSSH trước 8.4 (Ubuntu 20.04) bỏ qua nó và chờ tới khi git bị dừng; dùng BatchMode ở đó nếu có người gặp.
      ...(distro && { SSH_ASKPASS: '/bin/false', SSH_ASKPASS_REQUIRE: 'force' }),
      ...extra,
   };
   // Git's own clean-up forgets a worktree whose folder it cannot find for three months, and in Linux it finds none on a Windows drive.
   // VI: Việc tự dọn của git quên worktree nào ba tháng không thấy thư mục, mà ở Linux nó không thấy thư mục nào trên ổ của Windows.
   // A repository made in Linux says that files have a run permission. Windows sees none, and would commit every script without it.
   // VI: Repository tạo trong Linux ghi rằng file có quyền chạy. Windows không thấy quyền nào, và sẽ commit mọi script mà không có quyền đó.
   const unseen = process.platform === 'win32' ? ['-c', 'core.fileMode=false'] : [];
   const [program, all] = distro ? inLinux(distro, 'git', ['-c', 'gc.worktreePruneExpire=never', '-C', linuxPath(folder), ...args]) : ['git', [...unseen, '-C', folder, ...args]];
   return { program, args: all, options: gitOptions(given, !!distro) };
}

type Ran = { out: Buffer; err: Buffer; error: (Partial<Omit<ExecFileException, 'code'>> & { code?: unknown }) | null };
const start = (folder: string, args: string[], input: Buffer | undefined, timeout: number, extra?: Record<string, string>) =>
   new Promise<Ran>((done) => {
      const none = Buffer.alloc(0);
      try {
         const git = gitCommand(folder, args, extra);
         const child = execFile(git.program, git.args, { ...git.options, encoding: 'buffer', maxBuffer: 2 ** 26, timeout }, (error, out, err) => done({ error, out, err }));
         // Git can exit before consuming stdin; its exit status says how it went. VI: Git có thể thoát trước khi đọc hết stdin; mã thoát cho biết kết quả.
         child.stdin?.on('error', () => {});
         child.stdin?.end(input);
      } catch (error) {
         // Not even started, as with a command line that is too long. VI: Còn chưa chạy được, như khi dòng lệnh quá dài.
         done({ error: error as Error, out: none, err: none });
      }
   });
// `told` is ordinary output that says why. VI: `told` là phần output thường nói lý do.
function problemOf(folder: string, { error, out, err }: Ran, told = '') {
   const distro = linuxOf(folder);
   const words = err.toString('utf8').trim();
   const why = () => {
      if (distro && error?.code === 'ENOENT') return new NoLinux('Máy này chưa có WSL.', 'WSL is not installed on this computer.');
      if (error?.code === 'ENOENT') return new Problem('Máy này chưa cài Git.', 'Git is not installed on this computer.');
      if (distro && wslFailed(error?.code)) {
         const own = [wordsOf(out), wordsOf(err)].filter(Boolean).join('\n');
         return new NoLinux(`WSL không mở được ${distro}: ${own || 'không rõ lý do'}`, `WSL could not open ${distro}: ${own || 'no reason given'}`);
      }
      if (distro && /execvpe\(git\) failed/.test(words)) {
         return new NoLinux(`${distro} chưa có git. Hãy cài git trong terminal ${distro}, ví dụ \`sudo apt install git\`, rồi thử lại.`, `${distro} has no git. Install it in the ${distro} terminal, for example with \`sudo apt install git\`, then try again.`);
      }
      const said = words || told;
      return said ? failure(said, distro, folder) : silent('Git', error);
   };
   return Object.assign(why(), { cause: error });
}

// Git's output byte for byte, for patches and file contents. `fine` holds the exit codes that are an answer, not a failure.
// VI: Kết quả của git đúng từng byte, cho bản vá và nội dung file. `fine` là các mã thoát được coi là câu trả lời, không phải lỗi.
export async function gitBytes(folder: string, args: string[], input?: Buffer, fine = [0]): Promise<Buffer> {
   const ran = await start(folder, args, input, 60_000);
   if (!ran.error || fine.includes(ran.error.code as number)) return ran.out;
   throw problemOf(folder, ran);
}

async function runGit(folder: string, args: string[], ignoreInput?: string, extra: Record<string, string> = {}) {
   const ran = await start(folder, args, ignoreInput === undefined ? undefined : Buffer.from(ignoreInput), 10 * 60_000, extra);
   const out = ran.out.toString('utf8');
   if (!ran.error) return out.trimEnd();
   const { code } = ran.error;
   if (ignoreInput !== undefined && code === 1 && args[0] === 'check-ignore') return '';
   // "nothing to commit" and a merge's conflicts come as ordinary output. VI: "nothing to commit" và xung đột khi merge được in như output thường.
   throw problemOf(folder, ran, typeof code === 'number' ? out.trim().split('\n').slice(-3).join('\n') : '');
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

// Letter case tells two folders in Linux apart. VI: Trong Linux, chữ hoa chữ thường phân biệt hai thư mục.
const pathKey = (path: string) => (linuxOf(path) ? `${linuxOf(path)!.toLowerCase()}:${linuxPath(path).replace(/(?!^)\/+$/, '')}` : resolve(path).toLowerCase());
export const samePath = (one: string, other: string) => pathKey(one) === pathKey(other);

// Of a submodule, and of a repository made with `--separate-git-dir`, git names the folder of its own files as the main worktree. The main
// worktree takes that place when it is the one asked about; from another worktree git has no word on where it is, so nothing changes. Only a
// folder with `HEAD` and no `.git` in it is taken for git's own: a main worktree that is gone or was moved stays as git names it.
// VI: Với submodule, và với repository tạo bằng `--separate-git-dir`, git nêu thư mục chứa file riêng của nó làm worktree chính. Worktree chính
// VI: thế vào chỗ đó khi chính nó đang được hỏi; hỏi từ worktree khác thì git không cho biết nó ở đâu, nên không đổi gì. Chỉ thư mục có `HEAD`
// VI: mà không có `.git` mới bị coi là của git: worktree chính đã mất hoặc đã dời thì giữ như git nêu.
export async function listWorktrees(repoPath: string) {
   const all = parseWorktrees(await git(repoPath, 'worktree', 'list', '--porcelain')).map((one) => {
      const path = windowsPath(repoPath, one.path);
      // Git in Linux takes every worktree that Windows' git made for gone. VI: Git trong Linux coi mọi worktree do git của Windows tạo là đã mất.
      return { ...one, path, prunable: one.prunable && !(linuxOf(repoPath) && existsSync(path)) };
   });
   const [main] = all;
   if (main && !main.isBare && existsSync(join(main.path, 'HEAD')) && !existsSync(join(main.path, '.git'))) {
      const [files = '', folder = ''] = (await git(repoPath, 'rev-parse', '--path-format=absolute', '--git-dir', '--show-toplevel').catch(() => '')).split(/\r?\n/);
      if (samePath(windowsPath(repoPath, files), main.path)) main.path = windowsPath(repoPath, folder);
   }
   return all;
}

// The paths `git rev-parse` answers with, one to a line, as this computer opens them. VI: Các đường dẫn `git rev-parse` trả lời, mỗi dòng một, theo cách máy này mở được.
export const gitPaths = async (folder: string, ...names: string[]) =>
   (await git(folder, 'rev-parse', ...names.flatMap((name) => ['--git-path', name]))).split('\n').map((path) => resolve(folder, windowsPath(folder, path.trim())));

export const repoRoot = async (folder: string) => windowsPath(folder, await git(folder, 'rev-parse', '--show-toplevel'));

// The common git folder, the same for a repo and all its linked worktrees.
// VI: Thư mục git chung, giống nhau cho repo và mọi worktree liên kết của nó.
export const commonDir = async (folder: string) =>
   windowsPath(folder, await git(folder, 'rev-parse', '--path-format=absolute', '--git-common-dir'));

// `folder` only says whose git is asked. VI: `folder` chỉ cho biết hỏi git nào.
export async function isValidBranchName(name: string, folder = '.') {
   return git(folder, 'check-ref-format', '--branch', name).then(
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

// Brings `base`, a branch of a remote such as origin/main, up to date here; false when that failed. A branch of this computer is as new as it is.
// VI: Cập nhật `base`, một nhánh của remote như origin/main, về máy này; false khi không làm được. Nhánh của chính máy này thì vốn đã mới nhất.
export async function fetchBase(repoPath: string, base: string) {
   const [remote, ...rest] = base.split('/');
   const branch = rest.join('/');
   try {
      if (!branch || !(await git(repoPath, 'remote')).split('\n').includes(remote!)) return true;
      const fetch = (...more: string[]) => git(repoPath, 'fetch', '--quiet', ...more, '--no-tags', remote!, `+refs/heads/${branch}:refs/remotes/${base}`);
      // FETCH_HEAD is the person's. Git before 2.29, as in an older Linux under WSL, cannot leave it alone.
      // VI: FETCH_HEAD là của người dùng. Git trước 2.29, như trong một Linux cũ của WSL, không chừa nó ra được.
      await fetch('--no-write-fetch-head').catch((cause: unknown) => {
         if (!/unknown option/.test(String(cause))) throw cause;
         return fetch();
      });
      return true;
   } catch {
      return false;
   }
}

export const branchExists = (repoPath: string, branch: string) =>
   exists(repoPath, `refs/heads/${branch}`);

export async function addWorktree(
   repoPath: string,
   path: string,
   branch: string,
   { existing, base }: { existing: boolean; base: string }
) {
   if (existing) return git(repoPath, 'worktree', 'add', '--', linuxPath(path), branch);
   return git(repoPath, 'worktree', 'add', '--no-track', '-b', branch, '--', linuxPath(path), base);
}

// What removing would lose. VI: Những gì sẽ mất nếu xoá.
export async function unsavedWork(path: string) {
   const files = (
      await git(path, 'status', '--porcelain').catch((cause) => {
         // Only a folder that is gone has nothing in it; any other failure says nothing about what would be lost.
         // VI: Chỉ thư mục đã mất mới không còn gì; mọi lỗi khác đều không nói được sẽ mất những gì.
         if (cause instanceof NoLinux || existsSync(path)) throw cause;
         return '';
      })
   )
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
const strict = (folder: string) => ({
   GIT_NO_REPLACE_OBJECTS: '1',
   GIT_GRAFT_FILE: process.platform === 'win32' && !linuxOf(folder) ? 'NUL' : '/dev/null',
});
export const strictGit = (folder: string, ...args: string[]) =>
   runGit(
      folder,
      ['-c', 'core.longpaths=true', '-c', 'core.fsmonitor=false', '-c', 'core.untrackedCache=false', '-c', 'advice.graftFileDeprecated=false', ...args],
      undefined,
      strict(folder)
   );
// Where git keeps its own record of a worktree. VI: Nơi git giữ bản ghi riêng về một worktree.
export const recordOf = async (worktree: string) => windowsPath(worktree, await strictGit(worktree, 'rev-parse', '--absolute-git-dir'));

// origin's default branch as a fully qualified remote-tracking ref (never a short name, which a local
// branch called `origin/main` could answer), refreshed now from the configured origin, and the commit it
// points to. Undefined without an origin, a default branch, or a successful fetch.
// VI: Nhánh mặc định của origin dưới dạng ref remote-tracking đầy đủ (không bao giờ là tên ngắn, thứ mà nhánh local tên
// VI: `origin/main` có thể trả lời), vừa được làm mới từ origin đã cấu hình, và commit nó trỏ tới. Undefined khi không có
// VI: origin, không có nhánh mặc định, hoặc fetch không thành công.
// `failed`, here and below, is told when git could not answer, which the answer itself does not say.
// VI: `failed`, ở đây và bên dưới, được báo khi git không trả lời được, điều mà chính câu trả lời không nói.
type Failed = (cause: unknown) => void;
export async function fetchedDefault(repoPath: string, failed?: Failed) {
   const prefix = 'refs/remotes/origin/';
   try {
      if (!(await git(repoPath, 'remote', 'get-url', 'origin').catch(() => ''))) return undefined;
      const head = await git(repoPath, 'symbolic-ref', '--quiet', `${prefix}HEAD`).catch(() => '');
      const candidates = head.startsWith(prefix) ? [head] : [`${prefix}main`, `${prefix}master`];
      for (const ref of candidates) {
         if (!(await exists(repoPath, ref))) continue;
         const branch = ref.slice(prefix.length);
         await git(repoPath, 'fetch', '--quiet', '--no-tags', 'origin', `+refs/heads/${branch}:${ref}`);
         return { ref, commit: await strictGit(repoPath, 'rev-parse', '--verify', `${ref}^{commit}`) };
      }
      return undefined;
   } catch (cause) {
      failed?.(cause);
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
export async function mergedHead(path: string, commit: string, branch: string, failed?: Failed) {
   try {
      if ((await strictGit(path, 'rev-parse', '--is-shallow-repository')) !== 'false') return undefined;
      const head = await strictGit(path, 'rev-parse', '--verify', 'HEAD^{commit}');
      const tips = [head];
      if (branch) tips.push(await strictGit(path, 'rev-parse', '--verify', `refs/heads/${branch}^{commit}`));
      for (const tip of tips) {
         const inside = await strictGit(path, 'merge-base', '--is-ancestor', tip, commit).then(
            () => true,
            (cause) => {
               // 1 is git's "no". VI: 1 là câu "không" của git.
               if (cause.cause?.code !== 1) failed?.(cause);
               return false;
            }
         );
         if (!inside) return undefined;
      }
      const line = await strictGit(path, 'rev-list', '--first-parent', commit, '--not', `${head}^@`);
      return line.split(/\r?\n/).includes(head) ? undefined : head;
   } catch (cause) {
      failed?.(cause);
      return undefined;
   }
}

// Whether every commit the worktree's HEAD reflog and its branch's reflog name is in `commit` on the real
// history, so a commit made there and left behind (a detached commit, an amend, a reset) is not lost with the
// worktree. A reflog naming a commit git no longer has, or more than 2000 of them, answers false.
// VI: Mọi commit mà reflog HEAD của worktree và reflog của nhánh nêu có nằm trong `commit` trên lịch sử thật không, để
// VI: commit làm ở đó rồi bỏ lại (commit detached, amend, reset) không mất cùng worktree. Reflog nêu commit git không còn,
// VI: hoặc hơn 2000 commit, thì trả về false.
export async function reflogInside(path: string, commit: string, branch: string, failed?: Failed) {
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
   } catch (cause) {
      failed?.(cause);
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
// One that Windows' git made for a project inside WSL is unknown to git in Linux: Windows' git removes it, run from outside that folder.
// VI: Worktree do git của Windows tạo cho dự án trong WSL thì git trong Linux không biết: git của Windows xoá nó, chạy từ ngoài thư mục đó.
export async function removeWorktree(repoPath: string, path: string, force: boolean) {
   const remove = ['worktree', 'remove', ...(force ? ['--force'] : []), '--', linuxPath(path)];
   if (linuxOf(repoPath) && !linuxOf(path)) return strictGit(dirname(path), `--git-dir=${await commonDir(path)}`, ...remove);
   return strictGit(repoPath, ...remove);
}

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
