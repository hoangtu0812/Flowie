// The checks a settings change from the pane passes before it is saved (ipc.ts `settings:set`). Every value is taken
// exactly as sent or the whole change is refused, with the reason in both languages: nothing is coerced, trimmed or
// defaulted, so what is saved is what the person chose. Unknown keys are refused too. The settings that were there
// before this check (default agent, usage, orchestration, notifications) keep the shape their own setters give them.
// VI: Các bước kiểm tra một thay đổi cài đặt từ pane phải qua trước khi được lưu (ipc.ts `settings:set`). Mọi giá trị
// VI: được lấy đúng như gửi, hoặc cả thay đổi bị từ chối kèm lý do bằng hai ngôn ngữ: không ép kiểu, không cắt khoảng
// VI: trắng, không tự điền mặc định, nên thứ được lưu là đúng thứ người dùng chọn. Khoá lạ cũng bị từ chối. Các cài đặt có
// VI: từ trước bước kiểm tra này (agent mặc định, usage, điều phối, thông báo) giữ dạng mà setter của chúng tạo ra.
import { randomBytes } from 'node:crypto';
import { existsSync, type Stats } from 'node:fs';
import { lstat, mkdir, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, posix, relative, resolve } from 'node:path';
import { isCustom, isCustomAgent, MOST_CUSTOM, type CustomAgent } from './custom-agent';
import { AGENTS_DEFAULTS, AWAKE, CLI_UPDATES, OPENS, START_PERMISSIONS } from './agent-settings';
import { isFolder, makeFolder, modesOf } from './disk';
import { git, Problem } from './git';
import { KINDS } from './readable';
import type { Settings } from './types';
import { linuxPath, windowsPath } from './wsl';
import { UPDATE_BEHAVIORS, UPDATE_DELAYS } from '../update-policy';

const KNOWN = new Set<string>([
   'workspaceDir',
   'nestWorkspaces',
   'branchPrefix',
   'branchPrefixCustom',
   'updates',
   'defaultAgent',
   'usage',
   'orchestration',
   'notifications',
   'effects',
   'readable',
   'prompt',
   'agents',
   'linkHosts',
]);
const PREFIXES = new Set(['git-username', 'custom', 'none']);
// A branch prefix becomes the first part of `<prefix>/<name>`: letters, digits, dot, dash and underscore, starting with a
// letter or digit, at most 40, and none of the forms git refuses in a ref (`..`, a trailing `.` or `.lock`).
// VI: Tiền tố nhánh thành phần đầu của `<tiền tố>/<tên>`: chữ, số, chấm, gạch ngang và gạch dưới, bắt đầu bằng chữ hoặc
// VI: số, tối đa 40 ký tự, và không có dạng git từ chối trong ref (`..`, kết thúc bằng `.` hoặc `.lock`).
export const PREFIX_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/;

const refuse = (vi: string, en: string): never => {
   throw new Problem(vi, en);
};

// What lstat says something is, for the log: no name and no path. VI: lstat nói đó là gì, để ghi log: không có tên hay đường dẫn.
const kindOf = (stat: Stats) =>
   `${stat.isSymbolicLink() ? 'link' : stat.isDirectory() ? 'folder' : stat.isFile() ? 'file' : 'other'}, mode ${stat.mode.toString(8)}`;

export function checkBranchPrefix(prefix: unknown) {
   if (
      typeof prefix !== 'string' ||
      !PREFIX_PATTERN.test(prefix) ||
      prefix.includes('..') ||
      prefix.endsWith('.') ||
      prefix.toLowerCase().endsWith('.lock')
   ) {
      refuse(
         'Tiền tố nhánh chỉ gồm chữ, số, dấu chấm, gạch ngang, gạch dưới (tối đa 40, bắt đầu bằng chữ hoặc số).',
         'A branch prefix holds only letters, digits, dot, dash and underscore (up to 40, starting with a letter or digit).'
      );
   }
   return prefix as string;
}

const key = (path: string) => (process.platform === 'linux' ? path : path.toLowerCase());
const same = (a: string, b: string) => key(a) === key(b);

// Whether `path` is `folder` or inside it, by whole path components on case-normalised paths: `..example` is a child
// name, only `..` itself leaves the folder.
// VI: `path` có phải là `folder` hoặc nằm trong nó không, so từng thành phần đường dẫn trên đường dẫn đã chuẩn hoá chữ hoa
// VI: thường: `..example` là tên con, chỉ đúng `..` mới ra khỏi thư mục.
export function isWithin(path: string, folder: string) {
   const steps = relative(key(folder), key(path));
   if (!steps) return true;
   return !isAbsolute(steps) && steps.split(/[\\/]/)[0] !== '..';
}

// Folders a workspace must not go in, with everything inside them: the system's own. And folders it must not be, though
// it may go inside them: the home folder and the folder of all homes. Each as its real path when it exists.
// VI: Thư mục không được đặt workspace vào, kể cả mọi thứ bên trong: thư mục của hệ thống. Và thư mục không được là chính
// VI: nó, dù được nằm bên trong: thư mục home và thư mục chứa mọi home. Mỗi thư mục lấy đường dẫn thật nếu có.
async function forbidden() {
   const real = (path: string) => realpath(path).catch(() => path);
   const inside =
      process.platform === 'win32'
         ? [
              process.env.SystemRoot,
              process.env.ProgramFiles,
              process.env['ProgramFiles(x86)'],
              process.env.ProgramW6432,
              process.env.ProgramData,
           ].filter((one): one is string => !!one)
         : ['/bin', '/sbin', '/usr', '/etc', '/boot', '/dev', '/proc', '/sys', '/opt', '/System', '/Library', '/Applications'];
   const exactly = [homedir(), dirname(homedir())];
   return { inside: await Promise.all(inside.map(real)), exactly: await Promise.all(exactly.map(real)) };
}

// The workspaces folder: an absolute path to a folder that already exists, is itself a real folder (not a link or
// junction, and its canonical path is the path given), can be written to, is not a drive's root or inside a system
// folder, and is not inside a git checkout (its worktrees would show up as files of that repo).
// VI: Thư mục workspaces: đường dẫn tuyệt đối tới thư mục đã có, chính nó là thư mục thật (không phải link hay junction,
// VI: và đường dẫn chuẩn đúng là đường dẫn đã cho), ghi được, không phải gốc ổ đĩa hay nằm trong thư mục hệ thống, và
// VI: không nằm trong một checkout git (worktree của nó sẽ hiện như file của repo đó).
export async function checkWorkspaceDir(path: unknown) {
   if (typeof path !== 'string' || !path || path.length > 400 || !isAbsolute(path) || resolve(path) !== path) {
      refuse('Thư mục workspace phải là đường dẫn tuyệt đối.', 'The workspace folder must be an absolute path.');
   }
   const folder = path as string;
   // A share or device path is not a folder of this computer, and is refused before anything is read from it.
   // VI: Đường dẫn share hay thiết bị không phải thư mục của máy này, và bị từ chối trước khi đọc gì từ nó.
   if (process.platform === 'win32' && /^[\\/]{2}/.test(folder)) {
      refuse('Thư mục workspace phải nằm trên máy này.', 'The workspace folder must be on this computer.');
   }
   const stat = await lstat(folder).catch(() => undefined);
   if (!stat?.isDirectory() || stat.isSymbolicLink() || !same(await realpath(folder), folder)) {
      refuse(
         'Thư mục workspace phải là một thư mục thật đã có, không phải liên kết.',
         'The workspace folder must be an existing real folder, not a link.'
      );
   }
   const system = await forbidden();
   if (
      dirname(folder) === folder ||
      system.inside.some((one) => isWithin(folder, one)) ||
      system.exactly.some((one) => same(folder, one))
   ) {
      refuse(
         'Không đặt workspace ở gốc ổ đĩa, trong thư mục hệ thống, hay ngay tại thư mục home.',
         'The workspace folder cannot be a drive’s root, inside a system folder, or the home folder itself.'
      );
   }
   for (let at = folder; ; at = dirname(at)) {
      if (existsSync(join(at, '.git'))) {
         refuse(
            'Thư mục workspace không được nằm trong một repo git.',
            'The workspace folder cannot be inside a git repository.'
         );
      }
      if (dirname(at) === at) break;
   }
   const probe = join(folder, `.flowie-write-${randomBytes(6).toString('hex')}`);
   try {
      await writeFile(probe, '', { flag: 'wx' });
   } catch {
      refuse('Không ghi được vào thư mục workspace này.', 'Flowie cannot write to this workspace folder.');
   }
   await rm(probe, { force: true });
   return folder;
}

function checkUpdates(value: unknown) {
   const policy = value as Record<string, unknown> | null;
   const keys = policy && typeof policy === 'object' ? Object.keys(policy).sort().join() : '';
   if (
      keys !== 'behavior,delayDays' ||
      !UPDATE_BEHAVIORS.includes(policy!.behavior as never) ||
      !UPDATE_DELAYS.includes(policy!.delayDays as never)
   ) {
      refuse(
         'Cài đặt cập nhật không hợp lệ (Off, Check hoặc Install; chờ 0, 1, 3 hoặc 7 ngày).',
         'Update settings are not valid (Off, Check or Install; a delay of 0, 1, 3 or 7 days).'
      );
   }
   return policy as unknown as NonNullable<Settings['updates']>;
}

const AGENTS = new Set(['claude', 'codex', 'antigravity', 'opencode']);
const oneOf = (list: readonly string[], value: unknown) => list.includes(value as string);

// Settings › Agents, whole: every key, each with a value it may take. Full access is refused as a starting permission.
// VI: Settings › Agent, trọn vẹn: đủ mọi khóa, mỗi khóa mang giá trị được phép. Full access không được làm quyền ban đầu.
function checkAgents(value: unknown) {
   const given = value as Record<string, unknown> | null;
   const choice = (one: unknown) =>
      !!one && typeof one === 'object' && !Array.isArray(one) &&
      Object.entries(one).every(([key, set]) =>
         key === 'off' ? typeof set === 'boolean'
         : key === 'opens' ? oneOf(OPENS, set)
         : key === 'permission' ? oneOf(START_PERMISSIONS, set)
         : key === 'model' ? typeof set === 'string' && !!set && set.length <= 200
         : key === 'effort' ? typeof set === 'string' && /^[a-z]{1,20}$/.test(set)
         : false
      );
   const each = given?.each;
   if (
      !given || typeof given !== 'object' ||
      Object.keys(given).sort().join() !== Object.keys(AGENTS_DEFAULTS).sort().join() ||
      !oneOf(OPENS, given.opens) || !oneOf(START_PERMISSIONS, given.permission) || !oneOf(CLI_UPDATES, given.updates) || !oneOf(AWAKE, given.awake) ||
      [given.deleteChats, given.screen, given.hooks, given.nameTabs, given.cacheTimer, given.soundNeeds, given.soundDone].some((one) => typeof one !== 'boolean') ||
      !each || typeof each !== 'object' || Object.entries(each).some(([id, one]) => !(AGENTS.has(id) || isCustom(id)) || !choice(one)) ||
      !Array.isArray(given.custom) || given.custom.length > MOST_CUSTOM || !given.custom.every(isCustomAgent) ||
      new Set(given.custom.map(({ id }: CustomAgent) => id)).size !== given.custom.length
   ) {
      refuse('Cài đặt agent không hợp lệ.', 'These agent settings are not valid.');
   }
}

// Checks a change against the settings it lands on and gives back what may be saved.
// VI: Kiểm tra một thay đổi so với cài đặt nó sẽ đè lên, và trả lại phần được phép lưu.
export async function checkSettingsChange(change: unknown, current: Settings): Promise<Partial<Settings>> {
   if (!change || typeof change !== 'object' || Array.isArray(change)) {
      refuse('Thay đổi cài đặt không hợp lệ.', 'This settings change is not valid.');
   }
   const given = change as Record<string, unknown>;
   const unknown = Object.keys(given).filter((key) => !KNOWN.has(key));
   if (unknown.length) refuse(`Cài đặt lạ: ${unknown.join(', ')}.`, `Unknown settings: ${unknown.join(', ')}.`);
   const out: Partial<Settings> = { ...(given as Partial<Settings>) };
   if ('workspaceDir' in given) out.workspaceDir = await checkWorkspaceDir(given.workspaceDir);
   if ('nestWorkspaces' in given && typeof given.nestWorkspaces !== 'boolean') {
      refuse('"Thư mục theo dự án" phải là bật hoặc tắt.', '“Folder per project” must be on or off.');
   }
   if ('branchPrefix' in given && !PREFIXES.has(given.branchPrefix as string)) {
      refuse('Kiểu tiền tố nhánh không hợp lệ.', 'This kind of branch prefix is not valid.');
   }
   if ('branchPrefixCustom' in given && given.branchPrefixCustom !== '') checkBranchPrefix(given.branchPrefixCustom);
   if ('updates' in given) out.updates = checkUpdates(given.updates);
   if ('effects' in given && typeof given.effects !== 'boolean') {
      refuse('Hiệu ứng theme phải là bật hoặc tắt.', 'Theme effects must be on or off.');
   }
   if ('readable' in given) {
      const kinds: unknown = given.readable;
      if (!kinds || typeof kinds !== 'object' || Object.entries(kinds).some(([kind, on]) => !(KINDS as readonly string[]).includes(kind) || typeof on !== 'boolean')) {
         refuse('Mỗi loại kết quả lệnh phải là bật hoặc tắt.', 'Each kind of command result must be on or off.');
      }
   }
   if ('prompt' in given && !['flowie', 'plain', 'mine'].includes(given.prompt as string)) {
      refuse('Kiểu dấu nhắc không hợp lệ.', 'This kind of prompt is not valid.');
   }
   // Hosts are added only by the app's own question (main.ts); here they can only be taken away.
   // VI: Host chỉ được thêm từ chính câu hỏi của app (main.ts); ở đây chỉ bỏ đi được.
   if ('linkHosts' in given && !(Array.isArray(given.linkHosts) && given.linkHosts.every((host) => current.linkHosts?.includes(host as string)))) {
      refuse('Danh sách trang luôn mở chỉ bớt đi được.', 'Sites that always open can only be removed here.');
   }
   if ('agents' in given) checkAgents(given.agents);
   const prefix = out.branchPrefix ?? current.branchPrefix;
   const custom = out.branchPrefixCustom ?? current.branchPrefixCustom;
   if (prefix === 'custom' && !custom) {
      refuse('Nhập tiền tố nhánh trước khi chọn Tuỳ chỉnh.', 'Type a branch prefix before choosing Custom.');
   }
   return out;
}

// Where the next worktree's folder goes, checked when it is made, before git creates anything.
// - The workspaces folder as saved passes the same checks as when it was chosen. The default one is made on first use;
//   any other must still exist.
// - With Folder per project, the project's folder is chosen once and then remembered (`remembered`, kept per project
//   in the settings), so a cleanup that removes a checkout, or a restart, never moves a project's worktrees elsewhere.
//   The first time it is `<project>`, or `<project>-2`, `-3`… when that name is taken. A remembered folder that can no
//   longer be used is refused rather than replaced.
// - Taken means: a path git lists as a worktree of the repository (locked and prunable ones too), the main checkout, a
//   folder inside one of them, or a folder holding a `.git` of its own. An existing folder is otherwise used only if it
//   holds nothing but worktree folders (a project folder from before the choice was remembered).
// - A link or a file under the name is refused, and the folder's real path must be right under the real workspaces
//   folder.
// VI: Thư mục của worktree kế tiếp đặt ở đâu, kiểm tra lúc tạo, trước khi git tạo bất cứ thứ gì.
// VI: - Thư mục workspaces đã lưu qua cùng các bước kiểm tra như lúc được chọn. Thư mục mặc định được tạo ở lần dùng đầu;
// VI:   thư mục khác phải vẫn còn.
// VI: - Khi bật Thư mục theo dự án, thư mục của dự án được chọn một lần rồi ghi nhớ (`remembered`, lưu theo dự án trong
// VI:   cài đặt), nên việc dọn một checkout, hay khởi động lại, không bao giờ chuyển worktree của dự án đi nơi khác. Lần đầu
// VI:   là `<project>`, hoặc `<project>-2`, `-3`… khi tên đó đã bị chiếm. Thư mục đã nhớ mà không dùng được nữa thì bị từ
// VI:   chối chứ không bị thay.
// VI: - Bị chiếm nghĩa là: đường dẫn git liệt kê là worktree của repo (kể cả worktree bị khoá hay chờ dọn), checkout
// VI:   chính, thư mục nằm trong một trong số đó, hoặc thư mục có `.git` riêng. Ngoài ra, thư mục có sẵn chỉ được dùng khi
// VI:   bên trong chỉ có thư mục worktree (thư mục dự án từ trước khi lựa chọn được ghi nhớ).
// VI: - Link hay file mang tên đó bị từ chối, và đường dẫn thật của thư mục phải nằm ngay dưới thư mục workspaces thật.
export async function worktreeParent(place: {
   root: string;
   project?: string;
   defaultRoot: string;
   remembered?: string;
   taken: string[];
}) {
   const { root, project, defaultRoot, remembered, taken } = place;
   if (same(root, defaultRoot) && !existsSync(root)) await mkdir(root, { recursive: true });
   if (!existsSync(root)) {
      refuse(
         'Thư mục workspace không còn nữa; chọn lại trong Settings › General.',
         'The workspace folder is gone; choose it again in Settings › General.'
      );
   }
   await checkWorkspaceDir(root);
   if (!project) return root;
   const realRoot = await realpath(root);
   const kept = remembered && same(dirname(remembered), root) ? basename(remembered) : undefined;
   const names = kept ? [kept] : Array.from({ length: 99 }, (_, at) => (at ? `${project}-${at + 1}` : project));
   for (const name of names) {
      const parent = join(root, name);
      const stat = await lstat(parent).catch(() => undefined);
      if (stat && (!stat.isDirectory() || stat.isSymbolicLink())) {
         // Windows was seen to refuse a folder Flowie had just made (DTD-2474). The second look only tells the log whether that passes; the answer stays no.
         // VI: Windows từng từ chối thư mục Flowie vừa tạo (DTD-2474). Lần xem thứ hai chỉ để log biết trạng thái đó có thoáng qua không; câu trả lời vẫn là không.
         console.error(`[worktree] project folder refused: ${kindOf(stat)}; asked again: ${await lstat(parent).then(kindOf, (cause) => cause.code)}`);
         refuse(
            `Thư mục dự án ${name} là liên kết hoặc không phải thư mục; Flowie không tạo worktree qua nó.`,
            `The project folder ${name} is a link or not a folder; Flowie does not make worktrees through it.`
         );
      }
      const free =
         !isTaken(parent, taken) && (!stat || kept !== undefined || (await holdsOnlyWorktrees(parent)));
      if (!free) {
         if (kept) {
            refuse(
               `Thư mục dự án ${name} giờ là một checkout; Flowie không tạo worktree trong đó.`,
               `The project folder ${name} is now a checkout; Flowie does not make worktrees inside it.`
            );
         }
         continue;
      }
      if (!stat) await mkdir(parent);
      if (!same(await realpath(parent), join(realRoot, name))) {
         refuse(
            `Thư mục dự án ${name} dẫn ra ngoài thư mục workspace.`,
            `The project folder ${name} leads outside the workspace folder.`
         );
      }
      return parent;
   }
   return refuse(
      `Không còn tên trống cho thư mục dự án ${project} trong thư mục workspace.`,
      `No free name is left for the project folder ${project} in the workspace folder.`
   );
}

// Where the next worktree of a project inside WSL goes: `<project>-worktrees` beside the project, in its Linux, since git there takes
// a worktree on a Windows drive for gone. Everything is looked at and made in Linux, where letter case counts and links are seen.
// - `remembered` is the folder Flowie made for this project before. It is used again, or made again when it is gone.
// - Whatever else has the name (a folder, a file, a link) is not Flowie's and is left alone: the next is `-worktrees-2`, `-3`…
// - A place inside another repository is refused before anything is made, as its git would list the worktrees as new files.
// VI: Worktree kế tiếp của dự án trong WSL đặt ở đâu: `<dự án>-worktrees` cạnh dự án, trong bản Linux của nó, vì git ở đó coi worktree trên ổ
// VI: của Windows là đã mất. Mọi thứ được xem và tạo trong Linux, nơi phân biệt chữ hoa chữ thường và thấy được symlink.
// VI: - `remembered` là thư mục Flowie đã tạo cho dự án này. Nó được dùng lại, hoặc tạo lại khi đã mất.
// VI: - Thứ khác mang tên đó (thư mục, file, symlink) không phải của Flowie và được để yên: tên kế tiếp là `-worktrees-2`, `-3`…
// VI: - Chỗ nằm trong một repository khác bị từ chối trước khi tạo gì, vì git của nó sẽ liệt kê các worktree như file mới.
export async function worktreesBeside(project: string, remembered = '') {
   const own = linuxPath(project);
   const beside = windowsPath(project, posix.dirname(own));
   const at = (name: string) => windowsPath(project, posix.join(posix.dirname(own), name));
   const names = Array.from({ length: 99 }, (_, count) => `${posix.basename(own)}-worktrees${count ? `-${count + 1}` : ''}`);
   const kept = names.find((name) => at(name) === remembered);
   for (const name of kept ? [kept, ...names] : names) {
      const parent = at(name);
      const mode = (await modesOf(beside, [name])).get(name);
      if (mode !== undefined && !(name === kept && isFolder(mode))) continue;
      const other = await git(mode === undefined ? beside : parent, 'rev-parse', '--show-toplevel').catch(() => '');
      if (other) {
         refuse(
            `Worktree của dự án trong WSL nằm cạnh dự án, nhưng chỗ đó thuộc một repository khác (${other}). Flowie chưa tạo gì.`,
            `Worktrees of a project inside WSL go beside it, but that place belongs to another repository (${other}). Nothing was made.`
         );
      }
      if (mode === undefined) {
         await makeFolder(parent).catch((cause: Problem) =>
            refuse(
               `Worktree của dự án trong WSL nằm trong ${linuxPath(parent)}, nhưng chưa tạo được thư mục đó. ${cause.vi}`,
               `Worktrees of a project inside WSL go in ${linuxPath(parent)}, but that folder could not be made. ${cause.en}`
            )
         );
      }
      return parent;
   }
   return refuse(`Không còn tên trống cho thư mục worktree cạnh ${own}.`, `No free name is left for a folder of worktrees beside ${own}.`);
}

// Whether a folder is, or is inside, a checkout: a path in `taken` (git's worktrees and the main checkout), or a
// folder with a `.git` of its own.
// VI: Thư mục có phải, hoặc nằm trong, một checkout không: một đường dẫn trong `taken` (worktree của git và checkout chính),
// VI: hoặc thư mục có `.git` riêng.
export function isTaken(folder: string, taken: string[]) {
   return existsSync(join(folder, '.git')) || taken.some((one) => isWithin(folder, one));
}

// An existing folder that holds nothing but worktree folders (each with its `.git`), or nothing at all.
// VI: Thư mục có sẵn mà bên trong chỉ có thư mục worktree (mỗi thư mục có `.git`), hoặc không có gì.
async function holdsOnlyWorktrees(folder: string) {
   const entries = await readdir(folder, { withFileTypes: true });
   return entries.every((entry) => entry.isDirectory() && existsSync(join(folder, entry.name, '.git')));
}
