// What a paired phone may do beyond the app's own methods, each narrowed to what the phone's screens need:
// list and read the files of a worktree or a bot's home without leaving it, start a bot's chat with the bot's
// agent, and create or switch an automation without reading or rewriting its prompt.
// VI: Những gì điện thoại đã ghép đôi được làm ngoài các method của app, mỗi việc thu hẹp đúng mức màn điện thoại cần:
// VI: liệt kê và đọc file của worktree hay nhà của bot mà không ra ngoài, mở chat của bot bằng agent của bot, và tạo hoặc
// VI: bật tắt automation mà không đọc hay viết lại prompt của nó.
import { randomUUID } from 'node:crypto';
import { lstat, opendir, realpath, stat } from 'node:fs/promises';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { git, ignoredGitPaths, Problem } from '../ai/git';
import type { Automations, AutomationStart } from '../ai/automations';
import type { Bots } from '../ai/bots';
import type { RoomView } from '../ai/bot-types';
import { plain } from '../ai-ui/chat/mentions';
import { placeName, type AutomationView } from '../ai/schedule';
import { commitDetails, commitDiff, history } from '../ai/history';
import { openDiff } from '../ai/patch';
import { commit, listFiles, readWorktreeFile, sourceStatus, stage, unstage } from '../ai/source';
import type { AutomationSummary, OverviewTab, OverviewWorktree, PhoneChanges, PhoneCommitDetails, PhoneCommits, PhoneFolder, PhoneOpenOptions } from './protocol';

// Bound the disk walk for both repositories and ordinary folders so a large tree cannot stall the daemon.
// VI: Giới hạn lượt duyệt đĩa cho cả repository và thư mục thường để cây thư mục lớn không làm daemon đứng.
const MOST_WALKED = 5000;
const DEEPEST = 8;
const MOST_RESULTS = 50;
const MOST_ENTRIES = 1000;

// Files that usually hold secrets are never listed or read on a phone or in a bot's Files tab: env files under any of their names
// (.env.local, prod.env, env.production, .envrc; an .example, .sample, .template, .dist or .defaults stays), keys, certificates and their
// stores, credentials and secrets kept as data (not source code such as credentials.ts, nor the words of a page in a folder of
// translations), Terraform's variables and state, the login files of
// npm, PyPI, git, netrc, PostgreSQL, Apache, Vault and Codex (auth.json at the top or in a dot folder; elsewhere it is an ordinary file), and everything inside .git (its config may hold a token), .ssh, .gnupg,
// .docker, .kube and .aws. A backup counts as the file it was made from. A folder is tested with a `/` at its end.
// VI: File thường chứa bí mật không bao giờ được liệt kê hay đọc trên điện thoại hay ở tab Files của bot: file env dưới mọi tên của nó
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
// holds secrets are left out; outside git, as in a bot's home, so are names that start with a dot. `more` says the folder has
// entries past the limit.
// VI: Một thư mục trong thư mục gốc cho cây file trên điện thoại: thư mục trước, file sau, theo tên. Bỏ các liên kết, thứ git
// VI: ignore và thứ thường chứa bí mật; ngoài git, như nhà của bot, bỏ cả tên bắt đầu bằng dấu chấm. `more` cho biết thư mục còn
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
   const [{ branch, staged, unstaged }, tree] = await Promise.all([sourceStatus(root, 'HEAD'), git(root, 'write-tree').catch(() => undefined)]);
   const shown = (list: typeof staged) =>
      list.filter(({ path }) => !isSecret(path)).slice(0, MOST_CHANGES).map(({ path, status, added, removed }) => ({ path, status, added, removed }));
   return {
      branch,
      staged: shown(staged),
      unstaged: shown(unstaged),
      hidden: staged.filter(({ path }) => isSecret(path)).length,
      more: Math.max(staged.length, unstaged.length) > MOST_CHANGES || undefined,
      tree,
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

// Commits exactly what the phone showed as staged: anything staged since, or a file it could not show, stops it.
// VI: Commit đúng những gì điện thoại đã hiện là đã stage: có gì được stage thêm từ lúc đó, hay có file không hiện được, thì dừng.
export async function phoneCommit(root: string, message: string, tree: unknown) {
   const now = await phoneChanges(root);
   if (now.hidden) {
      throw new Problem('Có file có thể chứa bí mật đã được stage. Hãy commit trên máy tính.', 'A file that may hold secrets is staged. Commit on the computer.');
   }
   if (now.more) throw new Problem('Có quá nhiều thay đổi để xem hết ở đây. Hãy commit trên máy tính.', 'There are too many changes to show here. Commit on the computer.');
   if (!now.staged.length) throw new Problem('Chưa stage file nào.', 'Nothing is staged.');
   if (!now.tree || now.tree !== tree) {
      throw new Problem('Phần đã stage vừa thay đổi. Hãy xem lại rồi commit.', 'What is staged just changed. Look at it again, then commit.');
   }
   await commit(root, message);
   return phoneChanges(root);
}

// The commits of the branch the worktree is on, newest first (DTD-2057). VI: Các commit của nhánh worktree đang mở, mới nhất trước (DTD-2057).
export async function phoneCommits(root: string, most: unknown): Promise<PhoneCommits> {
   const { commits = [], more = false } = await history(root, Math.min(2000, Math.max(1, Math.floor(Number(most)) || 50)), undefined, []);
   return { commits: commits.map(({ hash, author, at, subject, refs }) => ({ hash, author, at, subject, refs: refs.map(({ name }) => name) })), more };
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

// The files of a bot's home for Desktop's Files tab: the folder's own list without the files that usually hold
// secrets; each is then opened with phoneRead, so the tab keeps the phone's root and secret rules.
// VI: Các file trong nhà của bot cho tab Files của Desktop: danh sách của chính thư mục, bỏ các file thường chứa bí
// VI: mật; mỗi file sau đó được mở bằng phoneRead, nên tab giữ đúng quy tắc thư mục gốc và bí mật của điện thoại.
export const homeFiles = async (home: string) => (await listFiles(home)).filter((file) => !isSecret(file));

// The home a Files request may use: only the home of a bot open in the window, as the main process recorded
// them by bot id, and only when the request names that same bot ("bot::<folder>"). The folder in the request is only
// compared, never used as a path, so a window with bot A open cannot list or read bot B's home.
// VI: Thư mục nhà mà một yêu cầu Files được dùng: chỉ nhà của bot đang mở trong cửa sổ, do tiến trình chính ghi theo id
// VI: bot, và chỉ khi yêu cầu nêu đúng bot đó ("bot::<thư mục>"). Thư mục trong yêu cầu chỉ để so, không bao giờ
// VI: dùng làm đường dẫn, nên cửa sổ đang mở bot A không liệt kê hay đọc được nhà của bot B.
export function viewedBotHome(bots: { id: string; folder: string; home: string }[], viewing: string[], id: string) {
   const bot = bots.find((one) => viewing.includes(one.id) && `bot::${one.folder}` === id);
   if (!bot) {
      throw new Problem('Chỉ xem được file của bot đang mở.', "Only the files of the bot you have open can be shown.");
   }
   return bot.home;
}

// The phone's rooms list open conversations only, since it has no history of closed ones. A room with none open keeps its
// latest, so it can still be read; writing there opens it again (daemon.ts, `rooms.post`).
// VI: Phòng trên điện thoại chỉ liệt kê cuộc đang mở, vì điện thoại không có lịch sử các cuộc đã đóng. Phòng không còn cuộc nào
// VI: đang mở thì giữ cuộc mới nhất để vẫn đọc được; viết vào đó thì mở lại nó (daemon.ts, `rooms.post`).
export const phoneRooms = (rooms: RoomView[]) =>
   rooms.map((room) => {
      const open = room.talks.filter(({ ended }) => !ended);
      return { ...room, talks: open.length ? open : room.talks.toSorted((one, other) => other.at - one.at).slice(0, 1) };
   });

// A new chat of a bot, opened on the computer with the bot's agent, model and effort before the phone opens it.
// VI: Chat mới của bot, được mở trên máy với agent, model và effort của bot trước khi điện thoại mở nó.
export async function phoneNewChat(bots: Pick<Bots, 'startChat'>, botId: unknown) {
   const chat = await bots.startChat(String(botId), 'Chat');
   return { chatId: chat.chatId };
}

// A tab opened or closed from a phone (DTD-2079). The window owns the tabs, so Flowie must be open on the computer: it
// is told to add the tab of what is started here, and to close one. `folder` knows only the shared desk and listed
// worktrees.
// VI: Tab mở hay đóng từ điện thoại (DTD-2079). Tab thuộc cửa sổ app, nên Flowie phải đang mở trên máy tính: cửa sổ được
// VI: báo để thêm tab cho phiên vừa mở ở đây, và để đóng tab. `folder` chỉ biết Bàn chung và các worktree được liệt kê.
export type TabHost = {
   attached(): boolean;
   folder(place: string): string | undefined;
   startTerminal(place: string, folder: string, paneKey: string): Promise<string>;
   startChat(place: string, folder: string, chatId: string, agent: string): void;
   agents(): Promise<PhoneOpenOptions['agents']>;
   tell(channel: 'ai:orch:open' | 'ai:orch:close', value: Record<string, unknown>): void;
};

export const needApp = (host: Pick<TabHost, 'attached'>) => {
   if (!host.attached()) throw new Problem('Hãy mở Flowie trên máy tính để làm việc này.', 'Open Flowie on the computer to do this.');
};

export async function phoneOpenTab(host: TabHost, place: unknown, kind: unknown) {
   needApp(host);
   const at = String(place);
   const folder = host.folder(at);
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

// Automations without their prompts or what their runs said. VI: Các automation, không kèm prompt hay lời của các lần chạy.
export const phoneAutomations = (automations: AutomationView[]): AutomationSummary[] =>
   automations.map((automation) => {
      const { id, name, describe, enabled, nextRunAt, lastRunAt, agent, runs } = automation;
      return { id, name, describe: describe.en, describeVi: describe.vi, enabled, nextRunAt, lastRunAt, agent, place: placeName(automation), ...(runs[0] && { lastRun: { at: runs[0].at, status: runs[0].status } }) };
   });

const EVERY = new Set(['daily', 'weekdays', 'hourly']);

// An automation made from the phone's form: a name, a prompt, one of three schedules, and where it runs and with which
// agent when the form says so, nothing else; the answer carries only its id. `start` is the bot an older phone names.
// VI: Automation tạo từ form của điện thoại: tên, prompt, một trong ba lịch, cùng nơi chạy và agent nếu form có nêu, không gì
// VI: khác; câu trả lời chỉ có id. `start` là bot mà điện thoại cũ nêu.
export async function phoneCreateAutomation(automations: Pick<Automations, 'create'>, start: AutomationStart | undefined, given: unknown) {
   const form = (given ?? {}) as Record<string, unknown>;
   const every = String(form.every ?? '');
   if (!EVERY.has(every)) throw new Problem('Lịch không hợp lệ.', 'The schedule is not valid.');
   const { id } = await automations.create({
      name: form.name,
      prompt: form.prompt,
      every,
      time: typeof form.time === 'string' ? form.time : undefined,
      minute: 0,
      ...(typeof form.project === 'string' ? { project: form.project } : {}),
      ...(typeof form.agent === 'string' ? { agent: form.agent } : {}),
   }, start);
   return { id };
}

// Turns an automation on or off, and nothing else; the answer has no prompt.
// VI: Bật hoặc tắt một automation, không làm gì khác; câu trả lời không có prompt.
export async function phoneSetAutomation(automations: Pick<Automations, 'update'>, id: unknown, enabled: unknown) {
   if (typeof enabled !== 'boolean') throw new Problem('Giá trị bật tắt không hợp lệ.', 'On or off must be true or false.');
   const automation = await automations.update(String(id), { enabled });
   return { id: automation.id, enabled: automation.enabled, nextRunAt: automation.nextRunAt };
}
