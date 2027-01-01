// What a paired phone may do beyond the app's own methods, each narrowed to what the phone's screens need:
// list and read the files of a worktree without leaving it, open and close a tab, and make, change, run or delete an
// automation, never what it is allowed to do.
// VI: Những gì điện thoại đã ghép đôi được làm ngoài các method của app, mỗi việc thu hẹp đúng mức màn điện thoại cần:
// VI: liệt kê và đọc file của worktree mà không ra ngoài, mở và đóng tab, và tạo, sửa, chạy hoặc xoá automation, không bao giờ
// VI: đổi quyền của nó.
import { randomUUID } from 'node:crypto';
import { lstat, opendir, realpath, stat } from 'node:fs/promises';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { git, ignoredGitPaths, isValidBranchName, Problem } from '../ai/git';
import type { Automations } from '../ai/automations';
import { placeName, type AutomationView } from '../ai/schedule';
import { branchesOf, commitDetails, commitDiff, history, pull } from '../ai/history';
import { inThread } from '../ai/colours';
import { commitMessage, type Writer } from '../ai/commit-message';
import { nameOfTask } from '../ai/naming';
import { hostingOf, mergePullRequest, pipelineLog, pipelinesOf, pipelineSteps, pullRequestOf, rerunFailed } from '../ai/hosting';
import { openDiff } from '../ai/patch';
import { searchFiles } from '../ai/search';
import { graphOf } from '../ai-ui/graph';
import { desksOfRepos } from '../ai-ui/project-desks';
import { commit, push, readWorktreeFile, sourceStatus, stage, unstage } from '../ai/source';
import { unplaced } from './server';
import type { ChatTask, ProcessList, ProcessRow, Repo } from '../ai/types';
import type { AutomationSummary, PhoneAutomation, OverviewTab, OverviewWorktree, PhoneBranches, PhoneChanges, PhoneCode, PhoneCommitDetails, PhoneCommits, PhoneFolder, PhoneFoundLines, PhoneMovePlace, PhoneNewWorktree, PhoneOpenOptions, PhonePull, PhoneTaskSession, PhoneProcesses, PhoneRunLog, PhoneRuns, PhoneRunStep } from './protocol';

// Without accents or case, so "soat" finds "Soát". VI: Bỏ dấu và hoa thường, để "soat" tìm ra "Soát".
export const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase();

// Bound the disk walk for both repositories and ordinary folders so a large tree cannot stall the daemon.
// VI: Giới hạn lượt duyệt đĩa cho cả repository và thư mục thường để cây thư mục lớn không làm daemon đứng.
const MOST_WALKED = 5000;
const DEEPEST = 8;
const MOST_RESULTS = 50;
const MOST_ENTRIES = 1000;

// Files that usually hold secrets are never listed or read on a phone: env files under any of their names
// (.env.local, prod.env, env.production, .envrc; an .example, .sample, .template, .dist or .defaults stays), keys, certificates and their
// stores, credentials and secrets kept as data (not source code such as credentials.ts, nor the words of a page in a folder of
// translations), Terraform's variables and state, the login files of
// npm, PyPI, git, netrc, PostgreSQL, Apache, Vault and Codex (auth.json at the top or in a dot folder; elsewhere it is an ordinary file), and everything inside .git (its config may hold a token), .ssh, .gnupg,
// .docker, .kube and .aws. A backup counts as the file it was made from. A folder is tested with a `/` at its end.
// VI: File thường chứa bí mật không bao giờ được liệt kê hay đọc trên điện thoại: file env dưới mọi tên của nó
// VI: (.env.local, prod.env, env.production, .envrc; giữ lại .example, .sample, .template, .dist và .defaults), khoá, chứng thư và kho chứng thư, credentials
// VI: và secrets ở dạng dữ liệu (không tính mã nguồn như credentials.ts, hay chữ của một trang trong thư mục bản dịch), biến và state của Terraform, file đăng nhập của npm, PyPI, git,
// VI: netrc, PostgreSQL, Apache, Vault và Codex (auth.json ở thư mục gốc hoặc trong thư mục bắt đầu bằng dấu chấm; ở nơi khác là file thường), và mọi thứ trong .git (config có thể chứa token), .ssh, .gnupg, .docker, .kube và .aws.
// VI: Bản sao lưu được tính như chính file gốc. Thư mục được kiểm với `/` ở cuối.
const SECRET = new RegExp(
   '(^|/)(' +
      [
         String.raw`\.(git|ssh|gnupg|docker|kube|aws)(/.*)?`,
         String.raw`\.env(rc|[.\-_](?!example$|sample$|template$|dist$|defaults?$)[^/]*)?`,
         String.raw`(?!(example|sample|template)\.env$)[^/]+\.env`,
         String.raw`env\.(local|dev|development|test|testing|stage|staging|uat|qa|preprod|prod|production|live)(\.local)?`,
         String.raw`[^/]*\.(pem|key|p8|p12|pfx|jks|keystore|ppk|kdbx|crt|cer|der)`,
         String.raw`id_(rsa|dsa|ecdsa|ed25519)[^/]*`,
         String.raw`credentials?|secrets?|(?<!(^|/)(locales?|i18n|l10n|langs?|languages?|translations?)/(.*/)?)([^/]*[.\-_])?(credentials?|secrets?)(\.(?!(example|sample|template)\.)[^/]*)?\.(json|ya?ml|toml|ini|xml|csv|txt)`,
         String.raw`(client_secret|service[-_]account)[^/]*\.json`,
         String.raw`[^/]*\.(tfvars(\.json)?|tfstate)`,
         String.raw`\.npmrc|\.pypirc|\.netrc|_netrc|\.git-credentials|\.pgpass|\.htpasswd|\.vault-token|\.dockercfg|kubeconfig`,
         String.raw`(?<=^(\./)?|(^|/)\.[^/]+/(.*/)?)auth\.json`,
      ].join('|') +
      ')$',
   'i'
);
const BACKUP = /(~|\.(bak|backup|old|orig|save|copy|swp|tmp|\d+))+(?=\/|$)/gi;
export const isSecret = (file: string) => {
   const path = file.replaceAll('\\', '/');
   return SECRET.test(path) || SECRET.test(path.replace(BACKUP, ''));
};

// Read Git's index without letting Git enumerate the working tree. Check real paths before returning index
// matches, then look for untracked matches with a bounded walk that skips links and applies Git ignore rules.
// VI: Đọc index Git mà không để Git duyệt cây làm việc. Kiểm tra đường dẫn thực trước khi trả kết quả từ index,
// VI: rồi tìm file chưa theo dõi bằng lượt duyệt có giới hạn, bỏ liên kết và áp dụng quy tắc ignore của Git.
export async function phoneFiles(root: string, query: string) {
   const realRoot = await realpath(root).catch(() => undefined);
   if (!realRoot) return [];
   const words = plain(query);
   const matches = (file: string) => !isSecret(file) && plain(file).includes(words);
   const tracked = await git(realRoot, 'ls-files', '--cached', '-z')
      .then((out) => new Set(out.split('\0').filter(Boolean)))
      .catch(() => undefined);
   const found: string[] = [];
   let checked = 0;
   for (const file of tracked ?? []) {
      if (!matches(file)) continue;
      if (++checked > MOST_WALKED) break;
      if (await regularFile(realRoot, file)) found.push(file);
      if (found.length === MOST_RESULTS) return found;
   }
   await walk(realRoot, tracked, matches, found);
   return found;
}

// Lines that hold the words, in the files a phone may read: no secret file, nothing Git ignores, no link, and outside Git no name that
// starts with a dot. VI: Các dòng chứa những chữ đó, trong những file điện thoại được đọc: không file bí mật, không gì Git ignore, không liên
// VI: kết, và ngoài Git thì không tên nào bắt đầu bằng dấu chấm.
const MOST_FOUND_LINES = 100;
export async function phoneSearch(root: string, query: string): Promise<PhoneFoundLines> {
   const realRoot = await realpath(root);
   const inGit = await git(realRoot, 'rev-parse', '--is-inside-work-tree').then((answer) => answer === 'true', () => false);
   const { lines, more } = await searchFiles(realRoot, query, MOST_FOUND_LINES, (path) => !isSecret(path) && (inGit || !/(^|\/)\./.test(path)));
   const real = new Map<string, boolean | undefined>();
   for (const { path } of lines) if (!real.has(path)) real.set(path, await regularFile(realRoot, path));
   return { lines: lines.filter(({ path }) => real.get(path)).map(({ path, line, text }) => ({ path, line, text })), more: more || undefined };
}

// Text for a phone that asked for its colours; without them when they take too long. VI: Chữ cho điện thoại có xin màu; tô quá lâu thì gửi không kèm màu.
export const phoneCode = async (path: string, text: string, isDiff: boolean, most?: number): Promise<PhoneCode> => ({
   text, colours: await inThread('inkedRows', [path, text, isDiff], most),
});

// Require an unchanged canonical path. Even an in-root link is skipped, so aliases cannot expose hidden files.
// VI: Yêu cầu đường dẫn thực không đổi. Bỏ cả liên kết trong gốc để tên thay thế không thể làm lộ file ẩn.
async function unlinkedPath(root: string, file: string) {
   const full = resolve(root, file);
   const away = relative(root, full);
   if (away === '..' || away.startsWith(`..${sep}`) || isAbsolute(away)) return;
   const real = await realpath(full).catch(() => undefined);
   if (real && !relative(full, real)) return real;
}

async function regularFile(root: string, file: string) {
   const full = await unlinkedPath(root, file);
   return full !== undefined && (await lstat(full).catch(() => undefined))?.isFile();
}

async function walk(root: string, tracked: Set<string> | undefined, matches: (file: string) => boolean, found: string[]) {
   let remaining = MOST_WALKED;
   let folders = [''];
   for (let depth = 0; depth <= DEEPEST && folders.length && remaining; depth++) {
      const candidates: string[] = [];
      for (const folder of folders) {
         const full = await unlinkedPath(root, folder);
         if (!full) continue;
         try {
            // Stream entries so that the budget also applies to a single large directory.
            // VI: Đọc từng mục để giới hạn cũng áp dụng cho một thư mục lớn duy nhất.
            for await (const entry of await opendir(full)) {
               const file = folder ? `${folder}/${entry.name}` : entry.name;
               if (!entry.isSymbolicLink() && entry.name.toLowerCase() !== '.git' &&
                   (tracked || !entry.name.startsWith('.')) && !tracked?.has(file)) {
                  if (entry.isDirectory() && depth < DEEPEST) candidates.push(`${file}/`);
                  if (entry.isFile() && matches(file)) candidates.push(file);
               }
               if (!--remaining) break;
            }
         } catch {
            // A directory can disappear or become unreadable during a search.
            // VI: Thư mục có thể biến mất hoặc không còn đọc được trong lúc tìm.
         }
         if (!remaining) break;
      }
      // Prune ignored directories before opening them. If Git cannot check ignores, keep only known index matches.
      // VI: Bỏ thư mục bị ignore trước khi mở. Nếu Git không kiểm tra được ignore, chỉ giữ kết quả từ index.
      const ignored = tracked ? await ignoredGitPaths(root, candidates).catch(() => new Set(candidates)) : undefined;
      folders = [];
      for (const file of candidates) {
         if (ignored?.has(file)) continue;
         if (file.endsWith('/')) folders.push(file.slice(0, -1));
         else if (await regularFile(root, file)) found.push(file);
         if (found.length === MOST_RESULTS) return;
      }
   }
}

// One folder of the root for the phone's tree: its folders, then its files, by name. Links, what git ignores, and what usually
// holds secrets are left out; outside git so are names that start with a dot. `more` says the folder has
// entries past the limit.
// VI: Một thư mục trong thư mục gốc cho cây file trên điện thoại: thư mục trước, file sau, theo tên. Bỏ các liên kết, thứ git
// VI: ignore và thứ thường chứa bí mật; ngoài git thì bỏ cả tên bắt đầu bằng dấu chấm. `more` cho biết thư mục còn
// VI: mục vượt giới hạn.
export async function phoneFolder(root: string, folder: string): Promise<PhoneFolder> {
   if (folder) await phonePath(root, folder);
   const realRoot = await realpath(root);
   const full = await unlinkedPath(realRoot, folder);
   if (!full || !(await lstat(full)).isDirectory()) throw new Problem('Không có thư mục này.', 'There is no such folder.');
   const inGit = await git(realRoot, 'rev-parse', '--is-inside-work-tree').then((answer) => answer === 'true', () => false);
   const above = relative(realRoot, full).replaceAll('\\', '/');
   const found: string[] = [];
   let read = 0;
   for await (const entry of await opendir(full)) {
      if (++read > MOST_WALKED) break;
      if (entry.isSymbolicLink() || !(entry.isDirectory() || entry.isFile()) || (!inGit && entry.name.startsWith('.'))) continue;
      const path = (above ? `${above}/` : '') + entry.name + (entry.isDirectory() ? '/' : '');
      if (!isSecret(path)) found.push(path);
   }
   const ignored = inGit ? await ignoredGitPaths(realRoot, found) : undefined;
   const entries = found
      .filter((path) => !ignored?.has(path))
      .map((path) => (path.endsWith('/') ? { name: path.slice(0, -1).split('/').at(-1)!, folder: true } : { name: path.split('/').at(-1)! }))
      .sort((one, other) => Number(!!other.folder) - Number(!!one.folder) || one.name.localeCompare(other.name, 'en', { numeric: true }));
   return { entries: entries.slice(0, MOST_ENTRIES), more: read > MOST_WALKED || entries.length > MOST_ENTRIES || undefined };
}

// A file's text, only when the file and whatever links lead to stay inside the root (a symlink or junction out
// of it is refused); Desktop's reader then refuses binary files and files over 1 MB.
// VI: Nội dung file, chỉ khi file và mọi liên kết dẫn tới đều nằm trong thư mục gốc (symlink hay junction ra ngoài bị từ
// VI: chối); trình đọc của Desktop sau đó từ chối file nhị phân và file lớn hơn 1 MB.
export async function phoneRead(root: string, file: string) {
   await phonePath(root, file);
   // Not a folder, nor a device such as CON, which would wait for the keyboard. VI: Không phải thư mục, cũng không phải thiết bị như CON, thứ sẽ chờ bàn phím.
   if (!(await stat(resolve(root, file)).catch(() => undefined))?.isFile()) throw new Problem('Không có file này.', 'There is no such file.');
   return readWorktreeFile(root, file);
}

// Windows reads some names as another file: a `:` starts a drive (`C:x`) or a stream of the file (`a.pem::$DATA`), and dots
// and spaces at the end of a name are dropped (`.env.`), so the tests on the name would see something else than what opens.
// VI: Windows hiểu một số tên thành file khác: dấu `:` mở đầu cho ổ đĩa (`C:x`) hoặc luồng phụ của file (`a.pem::$DATA`), còn dấu
// VI: chấm và dấu cách ở cuối tên thì bị bỏ (`.env.`), nên phép kiểm theo tên sẽ thấy khác với thứ thật sự được mở.
const isMisread = (file: string) =>
   file.includes('\0') ||
   (process.platform === 'win32' && (file.includes(':') || file.split(/[\\/]/).some((part) => /[. ]$/.test(part) && part !== '.' && part !== '..')));

// Lets a path the phone names through only when it is relative, stays inside the root by its own words and after every link is
// followed, and names no secret either way.
// VI: Chỉ cho qua đường dẫn điện thoại nêu khi nó là tương đối, nằm trong thư mục gốc theo chính chữ của nó và cả sau khi đi theo mọi
// VI: liên kết, và cả hai cách đều không trỏ tới file bí mật.
async function phonePath(root: string, file: string) {
   const outside = () => new Problem('File này nằm ngoài worktree.', 'This file is outside the worktree.');
   if (isAbsolute(file) || isMisread(file)) throw outside();
   const full = resolve(root, file);
   const away = relative(root, full);
   if (!file || away.startsWith('..') || isAbsolute(away)) throw outside();
   const realRoot = await realpath(root);
   // A file that is gone, as a deleted one whose change is shown, has no real path. VI: File không còn, như file đã xoá đang được xem thay đổi, thì không có đường dẫn thật.
   const really = relative(realRoot, await realpath(full).catch(() => resolve(realRoot, away)));
   if (really.startsWith('..') || isAbsolute(really)) throw outside();
   // A link with a harmless name may lead to a secret inside the root. VI: Liên kết có tên vô hại có thể dẫn tới file bí mật trong thư mục gốc.
   if (isSecret(away) || isSecret(really)) throw new Problem('File này có thể chứa bí mật, không được mở.', 'This file may hold secrets and is not opened.');
}

const MOST_CHANGES = 500;
const MOST_DIFF = 1_000_000;

// What changed in a worktree (DTD-2045), without the files that usually hold secrets; `hidden` counts those already
// staged. `tree` names exactly what is staged now, or is missing while a merge has conflicts.
// VI: Những gì đã đổi trong worktree (DTD-2045), bỏ các file thường chứa bí mật; `hidden` đếm những file như vậy đã được stage.
// VI: `tree` gọi tên đúng những gì đang được stage, và không có khi đang merge còn xung đột.
export async function phoneChanges(root: string): Promise<PhoneChanges> {
   const [{ branch, staged, unstaged, ahead, behind, hasUpstream }, tree, head, hosting] = await Promise.all([
      sourceStatus(root, 'HEAD'),
      git(root, 'write-tree').catch(() => undefined),
      git(root, 'rev-parse', '--verify', '-q', 'HEAD').catch(() => undefined),
      hostingOf(root).catch(() => 'none'),
   ]);
   // A branch never pushed: what no remote has yet. VI: Nhánh chưa push lần nào: những gì chưa remote nào có.
   const fresh = !hasUpstream && head ? Number(await git(root, 'rev-list', '--count', 'HEAD', '--not', '--remotes')) : 0;
   const shown = (list: typeof staged) =>
      list.filter(({ path }) => !isSecret(path)).slice(0, MOST_CHANGES).map(({ path, status, added, removed }) => ({ path, status, added, removed }));
   return {
      branch,
      staged: shown(staged),
      unstaged: shown(unstaged),
      hidden: staged.filter(({ path }) => isSecret(path)).length,
      more: Math.max(staged.length, unstaged.length) > MOST_CHANGES || undefined,
      tree,
      head,
      ahead: hasUpstream ? ahead : fresh,
      behind,
      upstream: hasUpstream,
      hosted: hosting !== 'none',
   };
}

export async function phoneDiff(root: string, file: string, staged: boolean) {
   await phonePath(root, file);
   const { text } = await openDiff(root, file, staged);
   if (text.length > MOST_DIFF) throw new Problem('Thay đổi quá lớn để xem trên điện thoại.', 'This change is too large to show on a phone.');
   return text;
}

// Only files the phone was shown, so a folder or `.` never brings in one that was left out.
// VI: Chỉ các file điện thoại đã thấy, nên một thư mục hay `.` không bao giờ kéo theo file đã bị bỏ ra.
export async function phoneStage(root: string, given: unknown, on: boolean) {
   const now = await phoneChanges(root);
   const known = new Set((on ? now.unstaged : now.staged).map(({ path }) => path));
   const files = (Array.isArray(given) ? given : []).filter((file): file is string => known.has(file));
   if (files.length) await (on ? stage : unstage)(root, files);
   return phoneChanges(root);
}

// What is staged can be shown whole on the phone. VI: Phần đã stage hiện được trọn trên điện thoại.
async function readyToCommit(root: string) {
   const now = await phoneChanges(root);
   if (now.hidden) {
      throw new Problem('Có file có thể chứa bí mật đã được stage. Hãy commit trên máy tính.', 'A file that may hold secrets is staged. Commit on the computer.');
   }
   if (now.more) throw new Problem('Có quá nhiều thay đổi để xem hết ở đây. Hãy commit trên máy tính.', 'There are too many changes to show here. Commit on the computer.');
   if (!now.staged.length) throw new Problem('Chưa stage file nào.', 'Nothing is staged.');
   return now;
}

// Commits exactly what the phone showed as staged: anything staged since, or a file it could not show, stops it.
// VI: Commit đúng những gì điện thoại đã hiện là đã stage: có gì được stage thêm từ lúc đó, hay có file không hiện được, thì dừng.
export async function phoneCommit(root: string, message: string, tree: unknown) {
   const now = await readyToCommit(root);
   if (!now.tree || now.tree !== tree) {
      throw new Problem('Phần đã stage vừa thay đổi. Hãy xem lại rồi commit.', 'What is staged just changed. Look at it again, then commit.');
   }
   await commit(root, message);
   return phoneChanges(root);
}

// A commit message from what is staged, never from a file the phone does not show. VI: Nội dung commit viết từ phần đã stage, không bao giờ từ file mà điện thoại không hiện.
export async function phoneWriteCommit(root: string, agent: Writer) {
   await readyToCommit(root);
   return commitMessage(root, agent);
}

// Git's refusal in words a person can act on, without a sign-in that a remote's address may hold. What Git says in another way, or in
// another language, is given as it is. VI: Lời từ chối của Git bằng câu mà người dùng xử lý được, không kèm thông tin đăng nhập có thể nằm
// VI: trong địa chỉ remote. Git báo theo cách khác, hay bằng ngôn ngữ khác, thì đưa nguyên văn.
function refused(cause: unknown): never {
   if (cause instanceof Problem) throw cause;
   const said = String((cause as Error).message).replace(/\/\/[^@/\s]+@/g, '//');
   if (/protected branch|GH006|GH013|TF402455|hook declined/i.test(said)) {
      throw new Problem('Remote không cho push thẳng lên nhánh này. Hãy push một nhánh khác rồi mở pull request.', 'The remote does not take pushes to this branch. Push another branch and open a pull request.');
   }
   if (/non-fast-forward|fetch first|\[rejected\]/i.test(said)) {
      throw new Problem('Remote có commit mà máy này chưa có. Hãy pull trước rồi push lại. Commit của bạn vẫn còn.', 'The remote has commits this computer does not. Pull first, then push again. Your commits are kept.');
   }
   if (/Authentication failed|could not read (Username|Password)|permission (to .* )?denied|access denied|error: 40[13]|publickey|not have permission/i.test(said)) {
      throw new Problem('Remote không nhận tài khoản Git của máy tính. Hãy đăng nhập lại trên máy tính. Commit của bạn vẫn còn.', 'The remote did not accept the Git account of the computer. Sign in again on the computer. Your commits are kept.');
   }
   if (/could not resolve host|failed to connect|timed out|connection (was )?(reset|refused|closed)|network is unreachable/i.test(said)) {
      throw new Problem('Máy tính không tới được remote. Hãy kiểm tra mạng hoặc VPN của máy tính. Commit của bạn vẫn còn.', 'The computer cannot reach the remote. Check its network or VPN. Your commits are kept.');
   }
   if (/would be overwritten/i.test(said)) {
      throw new Problem('Có thay đổi chưa commit ở đúng các file sắp được kéo về. Hãy commit trước rồi pull.', 'Changes that are not committed touch the files about to be pulled. Commit them, then pull.');
   }
   if (/does not appear to be a git repository|no such remote/i.test(said)) {
      throw new Problem('Repository này chưa có remote origin.', 'This repository has no remote named origin.');
   }
   const last = said.split('\n').filter((line) => line.trim() && !/^(hint|To) /.test(line)).slice(-3).join('\n').slice(0, 500);
   throw new Problem(last, last);
}

// Pushes or pulls the branch the phone shows, as long as it still stands where the phone saw it (DTD-2168). Nothing else is taken from
// the phone, and there is no force push. VI: Push hoặc pull nhánh mà điện thoại đang hiện, khi nhánh vẫn đứng đúng chỗ điện thoại đã thấy
// VI: (DTD-2168). Không nhận gì khác từ điện thoại, và không có force push.
export async function phoneSync(root: string, how: 'push' | 'pull', branch: unknown, head: unknown) {
   const [now, at] = await Promise.all([git(root, 'branch', '--show-current'), git(root, 'rev-parse', '--verify', '-q', 'HEAD').catch(() => '')]);
   if (!now) throw new Problem('Worktree này không đứng trên nhánh nào.', 'This worktree is not on a branch.');
   if (!at) throw new Problem('Nhánh này chưa có commit nào.', 'This branch has no commits yet.');
   if (now !== branch || at !== head) throw new Problem('Nhánh vừa thay đổi. Hãy xem lại rồi làm tiếp.', 'The branch just changed. Look at it again, then go on.');
   await (how === 'push' ? push : pull)(root).catch(refused);
   return phoneChanges(root);
}

// The branch's pull request (DTD-2169), without what only the computer needs. VI: Pull request của nhánh (DTD-2169), bỏ những gì chỉ máy tính cần.
export async function phonePull(root: string, read: typeof pullRequestOf = pullRequestOf): Promise<PhonePull> {
   const branch = await git(root, 'branch', '--show-current');
   const { pr, problem } = await read(root, branch);
   return { branch, problem, pr: pr && { ...pr, checks: pr.checks.map(({ name, state, url, rerun, tookMs }) => ({ name, state, url, tookMs, again: !!rerun })), reviews: pr.reviews ?? [] } };
}

export const phoneRerun = (root: string) => phonePull(root, rerunFailed);

// Merges only the branch and commit the phone showed, once every check passed. VI: Chỉ merge đúng nhánh và commit mà điện thoại đã hiện, khi mọi check đã qua.
export async function phoneMerge(root: string, branch: unknown, head: unknown, how: unknown) {
   if (how !== 'merge' && how !== 'squash' && how !== 'rebase') throw new Error('Not a way to merge');
   return phonePull(root, (_, now) => {
      if (!now || now !== branch) throw new Problem('Nhánh vừa thay đổi. Hãy xem lại rồi làm tiếp.', 'The branch just changed. Look at it again, then go on.');
      return mergePullRequest(root, now, String(head ?? ''), how, true);
   });
}

// The repositories whose runs a worktree's Checks page shows: its own, then the others of its project, then those linked to the same Flowie
// project (DTD-2306), which is no reason to share a desk.
// VI: Các repository mà trang Checks của một worktree hiện lượt chạy: của chính nó, rồi các repo khác trong dự án, rồi những repo liên kết với cùng
// VI: dự án Flowie (DTD-2306); chỉ liên kết thôi thì không dùng chung bàn.
export function reposBeside<One extends Pick<Repo, 'id' | 'path' | 'project'> & { kind?: string; flowie?: Pick<NonNullable<Repo['flowie']>, 'address' | 'projectId'> }>(repos: One[], own: string): One[] {
   const mine = repos.find(({ id }) => id === own);
   const { address, projectId } = mine?.flowie ?? {};
   const desks = desksOfRepos(repos);
   const others = repos.filter(({ id, kind }) => id !== own && kind === 'git');
   const grouped = others.filter(({ id }) => desks[id] === desks[own]);
   return [...(mine ? [mine] : []), ...grouped, ...others.filter((one) => !grouped.includes(one) && !!projectId && one.flowie?.projectId === projectId && one.flowie.address === address)];
}

const MOST_RUNS = 200;
export async function phoneRuns(root: string, most: unknown): Promise<Omit<PhoneRuns, 'repos'>> {
   const [branch, hosting] = await Promise.all([git(root, 'branch', '--show-current').catch(() => ''), hostingOf(root)]);
   const top = Math.min(MOST_RUNS, Math.max(1, Math.floor(Number(most)) || 25));
   const { runs, more, problem } = await pipelinesOf(root, top).then(
      (found) => ({ ...found, problem: undefined }),
      (cause: Error & { vi?: string; en?: string }) => ({ runs: [], more: false, problem: { vi: unplaced(cause.vi ?? cause.message), en: unplaced(cause.en ?? cause.message) } })
   );
   return { branch, hosting, runs, more: more && top < MOST_RUNS, problem };
}

export const phoneRunSteps = async (root: string, project: unknown, run: unknown): Promise<PhoneRunStep[]> =>
   (await pipelineSteps(root, String(project ?? ''), Number(run))).map(({ ref: _ref, ...step }) => step);

// A phone gets the end of a long log, and of a long line its start. VI: Điện thoại nhận phần cuối của log dài, và phần đầu của dòng dài.
const MOST_LOG_LINES = 2000;
const LONGEST_LINE = 1000;
export async function phoneRunLog(root: string, project: unknown, run: unknown, log: unknown, step: unknown): Promise<PhoneRunLog> {
   const { lines, cut } = await pipelineLog(root, String(project ?? ''), Number(run), Number(log), String(step ?? '').slice(0, 300));
   return { lines: lines.slice(-MOST_LOG_LINES).map((line) => (line.length > LONGEST_LINE ? `${line.slice(0, LONGEST_LINE)}…` : line)), cut: cut || lines.length > MOST_LOG_LINES };
}

// The name of the script a program such as Node.js runs, and nothing else of its command line, which may hold a key. It is the first word
// after the program; once an option came before it, or it is a path, only a word that ends like a script counts, as it may be the option's
// value or a piece of a folder with a space in its name.
// VI: Tên file mà một chương trình như Node.js đang chạy, và không gì khác của dòng lệnh, vì dòng lệnh có thể chứa khoá. Đó là chữ đầu tiên sau tên
// VI: chương trình; khi trước nó đã có một tuỳ chọn, hoặc nó là đường dẫn, thì chỉ tính chữ kết thúc như một file mã, vì nó có thể là giá trị của
// VI: tuỳ chọn hoặc một mẩu của thư mục có dấu cách trong tên.
const RUNS_SCRIPTS = /^(node|electron|bun|deno|python[\d.]*w?|py|ruby|perl|php)$/i;
const SCRIPT = /\.([cm]?[jt]sx?|py|rb|pl|php)$/i;
export function scriptOf(name: string, detail: string): string | undefined {
   if (!RUNS_SCRIPTS.test(name)) return undefined;
   const words = (detail.match(/"[^"]*"|\S+/g) ?? []).map((word) => word.replace(/^"|"$/g, ''));
   let unsure = false;
   for (const [at, word] of words.entries()) {
      if (word === '-m' && /^py/i.test(name)) return /^[\w.]{1,60}$/.exec(words[at + 1] ?? '')?.[0];
      if (word.startsWith('-')) {
         unsure ||= !word.includes('=');
         continue;
      }
      const file = word.split(/[\\/]/).at(-1)!;
      if ((SCRIPT.test(file) || (!unsure && file === word)) && /^[\w@.+-]{1,60}$/.test(file)) return file.replace(SCRIPT, '');
      unsure = true;
   }
   return undefined;
}

// When a program started, in the words of its system: Windows counts tenths of a microsecond from 1601, `ps` writes the date in UTC.
// VI: Lúc chương trình bắt đầu, theo cách ghi của hệ thống: Windows đếm phần mười micro giây từ năm 1601, `ps` ghi ngày giờ UTC.
const begunAt = (startedAt: string) => (/^\d+$/.test(startedAt) ? Number(startedAt) / 10_000 - 11_644_473_600_000 : Date.parse(`${startedAt} UTC`));

export function phoneProcesses({ rows, totalMemory }: ProcessList, mayStop: boolean, now = Date.now()): PhoneProcesses {
   const programs = new Set(rows.filter(({ own }) => !own).map(({ pid }) => pid));
   // The first program of a chat is its agent, that of a terminal its shell; an agent typed into a terminal goes by its name.
   // VI: Chương trình đầu tiên của chat là agent, của terminal là shell; agent được gõ trong terminal thì nhận theo tên.
   const what = ({ ppid, ptyId, chatId, agent, name }: ProcessRow) =>
      agent && name.toLowerCase() === agent ? 'agent' : programs.has(ppid) ? undefined : chatId ? 'agent' : ptyId ? 'shell' : undefined;
   return {
      totalMemory,
      mayStop,
      rows: rows.map((row) => ({
         pid: row.pid,
         startedAt: row.startedAt,
         name: row.name,
         cpu: Math.round(row.cpu * 10) / 10,
         memory: row.memory,
         forMs: Math.max(0, now - begunAt(row.startedAt)) || 0,
         ...(row.own
            ? { own: true }
            : { file: scriptOf(row.name, row.detail), in: programs.has(row.ppid) ? row.ppid : undefined, what: what(row), worktreeId: row.worktreeId, chatId: row.chatId, ptyId: row.ptyId, agent: row.agent }),
      })),
   };
}

// The commits of the branch the worktree is on, newest first (DTD-2057). VI: Các commit của nhánh worktree đang mở, mới nhất trước (DTD-2057).
export async function phoneCommits(root: string, most: unknown): Promise<PhoneCommits> {
   const { commits = [], more = false } = await history(root, Math.min(2000, Math.max(1, Math.floor(Number(most)) || 50)), undefined, []);
   const rows = graphOf(commits);
   return { commits: commits.map(({ hash, author, at, subject, refs }, index) => ({ hash, author, at, subject, refs: refs.map(({ name }) => name), row: rows[index] })), more };
}

// A file that may hold secrets, by its name now or the one it had, is only counted.
// VI: File có thể chứa bí mật, theo tên hiện tại hay tên cũ, chỉ được đếm.
async function shownCommit(root: string, hash: string) {
   const commit = await commitDetails(root, hash);
   const files = commit.files.filter(({ path, from }) => !isSecret(path) && !(from && isSecret(from)));
   return { ...commit, files, hidden: commit.files.length - files.length };
}

export async function phoneCommitDetails(root: string, given: string): Promise<PhoneCommitDetails> {
   const { hash, author, at, message, files, hidden } = await shownCommit(root, given);
   return {
      hash,
      author,
      at,
      message,
      files: files.slice(0, MOST_CHANGES).map(({ path, status, added, removed }) => ({ path, status, added, removed })),
      hidden,
      more: files.length > MOST_CHANGES || undefined,
   };
}

// Only a file the commit shows, so a folder never brings in one that was left out.
// VI: Chỉ file mà commit có hiện, nên một thư mục không bao giờ kéo theo file đã bị bỏ ra.
export async function phoneCommitDiff(root: string, hash: string, path: string) {
   const file = (await shownCommit(root, hash)).files.find((one) => one.path === path);
   if (!file) throw new Problem('Commit này không có file đó.', 'This commit has no such file.');
   const text = await commitDiff(root, hash, path, file.from);
   if (text.length > MOST_DIFF) throw new Problem('Thay đổi quá lớn để xem trên điện thoại.', 'This change is too large to show on a phone.');
   return text;
}

// A tab opened or closed from a phone (DTD-2079). The window owns the tabs, so Flowie must be open on the computer: it
// is told to add the tab of what is started here, and to close one. `folder` knows only the shared desk and listed
// worktrees.
// VI: Tab mở hay đóng từ điện thoại (DTD-2079). Tab thuộc cửa sổ app, nên Flowie phải đang mở trên máy tính: cửa sổ được
// VI: báo để thêm tab cho phiên vừa mở ở đây, và để đóng tab. `folder` chỉ biết Bàn chung và các worktree được liệt kê.
export type TabHost = {
   attached(): boolean;
   folder(place: string): string | undefined | Promise<string | undefined>;
   startTerminal(place: string, folder: string, paneKey: string): Promise<string>;
   startChat(place: string, folder: string, chatId: string, agent: string): void;
   agents(): Promise<PhoneOpenOptions['agents']>;
   tell(channel: 'ai:orch:open' | 'ai:orch:close' | 'ai:tab:rename', value: Record<string, unknown>): void;
};

export const needApp = (host: Pick<TabHost, 'attached'>) => {
   if (!host.attached()) throw new Problem('Hãy mở Flowie trên máy tính để làm việc này.', 'Open Flowie on the computer to do this.');
};

export async function phoneOpenTab(host: TabHost, place: unknown, kind: unknown) {
   needApp(host);
   const at = String(place);
   const folder = await host.folder(at);
   if (!folder) throw new Problem('Không có worktree này.', 'There is no such worktree.');
   if (kind === 'terminal') {
      const tabId = randomUUID();
      const ptyId = await host.startTerminal(at, folder, `${tabId}:main`);
      host.tell('ai:orch:open', { worktreeId: at, tabId, ptyId });
      return { ptyId };
   }
   const agent = (await host.agents()).find(({ id }) => id === kind)?.id;
   if (!agent) throw new Problem('Agent này chưa dùng được trên máy tính.', 'This agent is not available on the computer.');
   const chatId = randomUUID();
   host.startChat(at, folder, chatId, agent);
   host.tell('ai:orch:open', { worktreeId: at, chatId, agent });
   return { chatId };
}

// Which open session has each task, of the chats and terminals a phone can open: the one at work on it first, otherwise the latest, as
// the Tasks tile picks it. VI: Phiên đang mở nào giữ từng task, trong các chat và terminal mà điện thoại mở được: phiên đang làm nó đứng trước,
// VI: không thì phiên mới nhất, đúng cách ô Tasks chọn.
const FIRST: ChatTask['state'][] = ['working', 'asks', 'queued'];
export function taskSessions(open: { chatId?: string; ptyId?: string; tasks: ChatTask[] }[]) {
   const found = new Map<string, PhoneTaskSession & { at: number }>();
   const rank = (state: ChatTask['state']) => (FIRST.indexOf(state) + 4) % 4;
   for (const { chatId, ptyId, tasks } of open) {
      for (const { id, state, at = 0 } of tasks) {
         const known = found.get(id);
         if (!known || (rank(known.state) - rank(state) || at - known.at) > 0) found.set(id, { chatId, ptyId, state, at });
      }
   }
   return found;
}

const MOST_BRANCHES = 200;
export async function phoneBranches(root: string, base: string): Promise<PhoneBranches> {
   return { names: [...new Set([base, ...(await branchesOf(root, base)).names])].slice(0, MOST_BRANCHES) };
}

// A worktree of the same project with a branch of its own, and an agent or a terminal opened in it (DTD-2168). The name goes to Git, so
// one that Git reads as an option or a place in its history is refused here, and `base` must be a branch the computer offered.
// VI: Một worktree của cùng dự án với nhánh riêng, và một agent hoặc terminal được mở trong đó (DTD-2168). Tên này được đưa cho Git, nên
// VI: tên mà Git hiểu là tuỳ chọn hay một chỗ trong lịch sử bị từ chối ngay ở đây, và `base` phải là nhánh mà máy tính đã đưa ra.
// With `here` the branch starts where the worktree is now and nothing opens in it, for a chat that is to move there. With a `name` instead of a
// branch the computer names it, starts it at the newest of the usual branch, and sends `message` once the folder is ready, so the message still
// goes when the phone is put away meanwhile (DTD-2403). A message that could not go is given back, as the chat is open by then. With `again` a branch
// there is gets a folder once more, for a chat whose folder is gone.
// VI: Có `here` thì nhánh tách từ chỗ worktree đang đứng và không mở gì trong đó, cho chat sắp chuyển sang. Có `name` thay cho tên nhánh thì máy
// VI: tính tự đặt tên, tách từ bản mới nhất của nhánh thường dùng, và gửi `message` khi thư mục đã sẵn sàng, nên tin vẫn đi khi điện thoại bị cất
// VI: đi giữa chừng (DTD-2403). Tin không gửi được thì trả lại, vì lúc đó chat đã mở. Có `again` thì một
// VI: nhánh đang có được tạo lại thư mục, cho chat bị mất thư mục.
type Made = { id: string; path: string; branch: string; setup?: string; behind?: string };
export async function phoneNewWorktree(
   host: TabHost & {
      bases(): Promise<PhoneBranches>;
      create(request: { name: string; branch?: string; base?: string; start?: string; fresh?: boolean; again?: boolean }): Promise<Made>;
      head(): Promise<string>;
      branch(): Promise<string>;
      ready(made: Made): Promise<void>;
      message(chatId: string, text: string): Promise<unknown>;
   },
   options: unknown
): Promise<PhoneNewWorktree> {
   needApp(host);
   const { branch: given, base, kind, here, again, name, message } = (options ?? {}) as Record<string, unknown>;
   const knowsAgent = async () => {
      if (!(await host.agents()).some(({ id }) => id === kind)) throw new Problem('Agent này chưa dùng được trên máy tính.', 'This agent is not available on the computer.');
   };
   if (given === undefined && typeof name === 'string' && name.trim()) {
      await knowsAgent();
      // In the words a new chat on the computer gets its branch by. VI: Theo cách đặt tên nhánh của chat mới trên máy tính.
      const made = await host.create({ name: nameOfTask(name.slice(0, 200)).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, ''), fresh: true });
      await host.ready(made);
      const opened = await phoneOpenTab({ ...host, folder: () => made.path }, made.id, kind);
      const done: PhoneNewWorktree = { worktreeId: made.id, branch: made.branch, ...(made.behind && { behind: made.behind }), ...opened };
      if (typeof message === 'string' && message.trim() && opened.chatId) {
         try {
            await host.message(opened.chatId, message);
         } catch (cause) {
            const en = cause instanceof Error ? cause.message : String(cause);
            done.unsent = { en, vi: (cause as { vi?: string }).vi ?? en };
         }
      }
      return done;
   }
   const branch = String(given ?? '').trim();
   if (!branch || branch.length > 200 || /^-|@\{|\/-/.test(branch) || !(await isValidBranchName(branch))) {
      throw new Problem(`Tên nhánh không hợp lệ: ${branch.slice(0, 80)}`, `Not a valid branch name: ${branch.slice(0, 80)}`);
   }
   if (here === true) {
      const [at, from] = await Promise.all([host.head(), host.branch()]);
      const made = await host.create({ name: branch, branch, start: at });
      await host.ready(made);
      return { worktreeId: made.id, branch: made.branch, made: { branch: made.branch, at, from } };
   }
   if (again === true) {
      if (!(await host.bases()).names.includes(branch)) throw new Problem(`Không còn nhánh ${branch}.`, `The branch ${branch} is gone.`);
      const made = await host.create({ name: branch.split('/').at(-1)!, branch, again });
      await host.ready(made);
      return { worktreeId: made.id, branch: made.branch };
   }
   if (typeof base !== 'string' || !(await host.bases()).names.includes(base)) throw new Problem('Không có nhánh gốc này.', 'There is no such branch to start from.');
   if (kind !== 'terminal') await knowsAgent();
   const made = await host.create({ name: branch.split('/').at(-1)!, branch, base });
   return { worktreeId: made.id, branch: made.branch, ...(await phoneOpenTab({ ...host, folder: () => made.path }, made.id, kind)) };
}

// Where a chat may go: the branch it is on, and of the others those this app made or that are the project's own folder, unless their work is
// done, as the branch menu of the computer shows them. VI: Chat có thể sang đâu: nhánh nó đang ở, và trong các nhánh khác là những nhánh app này tạo
// VI: hoặc thư mục chính của dự án, trừ nhánh đã xong việc, đúng như menu nhánh trên máy tính.
export function phonePlaces(
   listed: { id: string; name: string; branch?: string; main?: true; discovered?: true }[],
   merged: { id: string }[],
   { now, repos, pr }: { now: string; repos: { id: string; displayName: string }[]; pr(id: string): string | undefined }
): PhoneMovePlace[] {
   const over = new Set(merged.map(({ id }) => id));
   return listed
      .filter(({ id, main, discovered }) => id === now || main || !(discovered || over.has(id) || pr(id) === 'merged'))
      .map(({ id, name, branch, main }) => ({ id, repo: repos.find((repo) => repo.id === id.split('::')[0])?.displayName ?? '', branch: branch || name, ...(main && { main }) }));
}

// Brings a tab to the front on the computer, for someone who walks back to it. VI: Đưa một tab lên trước trên máy tính, cho người đang quay lại máy.
export function phoneFront(host: Pick<TabHost, 'attached'>, trees: OverviewWorktree[], place: unknown, tabId: unknown) {
   needApp(host);
   const tree = trees.find(({ id }) => id === place);
   const tab = tree?.tabs.find(({ id }) => id === tabId);
   if (!tree || !tab) throw new Problem('Tab này không còn nữa.', 'This tab is gone.');
   return { worktreeId: tree.id, tabId: tab.id };
}

export function phoneCloseTab(host: Pick<TabHost, 'attached' | 'tell'>, tabs: OverviewTab[], tabId: unknown) {
   needApp(host);
   const tab = tabs.find(({ id }) => id === tabId);
   if (!tab) throw new Problem('Tab này không còn nữa.', 'This tab is gone.');
   host.tell('ai:orch:close', { tabId: tab.id, chatId: tab.chatId });
   return tab.id;
}

// As long as Desktop's own box lets a name be; an empty one gives the automatic name back. VI: Dài tối đa như ô nhập của Desktop; để trống thì trả lại tên tự động.
export function phoneRenameTab(host: Pick<TabHost, 'attached' | 'tell'>, tabs: OverviewTab[], tabId: unknown, name: unknown) {
   needApp(host);
   if (!tabs.some(({ id }) => id === tabId)) throw new Problem('Tab này không còn nữa.', 'This tab is gone.');
   if (typeof name !== 'string') throw new Problem('Tên không hợp lệ.', 'That is not a name.');
   host.tell('ai:tab:rename', { tabId, name: name.replace(/\s+/g, ' ').trim().slice(0, 80) });
}

// Automations without their prompts or what their runs said. VI: Các automation, không kèm prompt hay lời của các lần chạy.
export const phoneAutomations = (automations: AutomationView[]): AutomationSummary[] =>
   automations.map((automation) => {
      const { id, name, describe, enabled, nextRunAt, lastRunAt, agent, runs } = automation;
      return { id, name, describe: describe.en, describeVi: describe.vi, enabled, nextRunAt, lastRunAt, agent, place: placeName(automation), ...(runs[0] && { lastRun: { at: runs[0].at, status: runs[0].status } }) };
   });

const EVERY = new Set(['daily', 'weekdays', 'hourly']);

// An automation made from the phone's form: a name, a prompt, one of three schedules, and where it runs and with which
// agent when the form says so, nothing else; the answer carries only its id.
// VI: Automation tạo từ form của điện thoại: tên, prompt, một trong ba lịch, cùng nơi chạy và agent nếu form có nêu, không gì
// VI: khác; câu trả lời chỉ có id.
export async function phoneCreateAutomation(automations: Pick<Automations, 'create'>, given: unknown) {
   const form = (given ?? {}) as Record<string, unknown>;
   const { id } = await automations.create({ name: form.name, prompt: form.prompt, ...scheduleOf(form), ...whereOf(form) });
   return { id };
}
function scheduleOf({ every, time }: Record<string, unknown>) {
   if (!EVERY.has(String(every))) throw new Problem('Lịch không hợp lệ.', 'The schedule is not valid.');
   return { every, time: typeof time === 'string' ? time : undefined, minute: 0 };
}
const whereOf = ({ project, agent }: Record<string, unknown>) => ({
   ...(typeof project === 'string' ? { project } : {}),
   ...(typeof agent === 'string' ? { agent } : {}),
});

// One automation as its sheet and form on the phone need it: the prompt, its schedule when it is one the form has, and how
// the newest run went, with why it failed and the chat to read.
// VI: Một automation theo nhu cầu của bảng và form trên điện thoại: prompt, lịch của nó khi là loại form có, và lần chạy mới
// VI: nhất ra sao, kèm vì sao bị lỗi và chat để đọc.
export function phoneAutomation(automations: Pick<Automations, 'list'>, id: unknown): PhoneAutomation {
   const found = automations.list().find((one) => one.id === id);
   if (!found) throw new Problem('Không có automation này.', 'There is no such automation.');
   const { prompt, schedule, problem, runs: [run] } = found;
   return {
      prompt,
      problem,
      ...(EVERY.has(schedule.kind) && { every: schedule.kind as PhoneAutomation['every'] }),
      ...('time' in schedule && { time: schedule.time }),
      ...(run && { run: { at: run.at, status: run.status, error: run.error, errorVi: run.errorVi, chatId: run.chatId, worktreeId: run.worktreeId } }),
   };
}

// Changes only what the form gives; its permissions stay. VI: Chỉ đổi những gì form gửi; quyền của nó giữ nguyên.
export async function phoneChangeAutomation(automations: Pick<Automations, 'update'>, id: unknown, given: unknown) {
   const form = (given ?? {}) as Record<string, unknown>;
   await automations.update(String(id), {
      ...(typeof form.name === 'string' ? { name: form.name } : {}),
      ...(typeof form.prompt === 'string' ? { prompt: form.prompt } : {}),
      ...(form.every === undefined ? {} : scheduleOf(form)),
      ...whereOf(form),
   });
}

// Turns an automation on or off, and nothing else; the answer has no prompt.
// VI: Bật hoặc tắt một automation, không làm gì khác; câu trả lời không có prompt.
export async function phoneSetAutomation(automations: Pick<Automations, 'update'>, id: unknown, enabled: unknown) {
   if (typeof enabled !== 'boolean') throw new Problem('Giá trị bật tắt không hợp lệ.', 'On or off must be true or false.');
   const automation = await automations.update(String(id), { enabled });
   return { id: automation.id, enabled: automation.enabled, nextRunAt: automation.nextRunAt };
}
