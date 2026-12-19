// The checks a settings change from the pane passes before it is saved (ipc.ts `settings:set`). Every value is taken
// exactly as sent or the whole change is refused, with the reason in both languages: nothing is coerced, trimmed or
// defaulted, so what is saved is what the person chose. Unknown keys are refused too. The settings that were there
// before this check (default agent, usage, orchestration, notifications) keep the shape their own setters give them.
// VI: Các bước kiểm tra một thay đổi cài đặt từ pane phải qua trước khi được lưu (ipc.ts `settings:set`). Mọi giá trị
// VI: được lấy đúng như gửi, hoặc cả thay đổi bị từ chối kèm lý do bằng hai ngôn ngữ: không ép kiểu, không cắt khoảng
// VI: trắng, không tự điền mặc định, nên thứ được lưu là đúng thứ người dùng chọn. Khoá lạ cũng bị từ chối. Các cài đặt có
// VI: từ trước bước kiểm tra này (agent mặc định, usage, điều phối, thông báo) giữ dạng mà setter của chúng tạo ra.
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { lstat, mkdir, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { Problem } from './git';
import type { Settings } from './types';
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
   const prefix = out.branchPrefix ?? current.branchPrefix;
   const custom = out.branchPrefixCustom ?? current.branchPrefixCustom;
   if (prefix === 'custom' && !custom) {
      refuse('Nhập tiền tố nhánh trước khi chọn Tuỳ chỉnh.', 'Type a branch prefix before choosing Custom.');
   }
   return out;
}

// Where the next worktree's folder goes, checked when it is made: the workspaces folder as saved (the default one is
// made on first use; any other must still exist) passes the same checks as when it was chosen, and the project's
// folder inside it, when there is one, is a real folder whose real path is right under the real workspaces folder. So
// a link put in place after the folder was chosen cannot send git elsewhere: nothing is created before this passes.
// VI: Thư mục của worktree kế tiếp đặt ở đâu, kiểm tra lúc tạo: thư mục workspaces đã lưu (thư mục mặc định được tạo ở lần
// VI: dùng đầu; thư mục khác phải vẫn còn) qua cùng các bước kiểm tra như lúc được chọn, và thư mục dự án bên trong, nếu
// VI: có, là thư mục thật có đường dẫn thật nằm ngay dưới thư mục workspaces thật. Nhờ vậy link đặt vào sau khi chọn thư mục
// VI: không đưa được git đi nơi khác: không tạo gì trước khi qua bước này.
export async function worktreeParent(root: string, project: string | undefined, defaultRoot: string) {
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
   // The project's folder is `<project>`, or `<project>-2`, `-3`… when that name is taken by something that is not a
   // project folder: a checkout or worktree (a flat worktree named like the project, made while Folder per project was
   // off) or any other folder with things of its own. The same name is found again every time, so a project's worktrees
   // stay together. A link or a file under the name is refused, never stepped around.
   // VI: Thư mục dự án là `<project>`, hoặc `<project>-2`, `-3`… khi tên đó đã bị thứ không phải thư mục dự án chiếm: một
   // VI: checkout hay worktree (worktree phẳng trùng tên dự án, tạo lúc tắt Thư mục theo dự án) hay thư mục khác có nội dung
   // VI: riêng. Lần nào cũng ra cùng một tên, nên các worktree của một dự án ở cùng chỗ. Link hay file mang tên đó thì bị từ
   // VI: chối, không bao giờ bị lách qua.
   for (let tier = 1; tier < 100; tier += 1) {
      const name = tier === 1 ? project : `${project}-${tier}`;
      const parent = join(root, name);
      const stat = await lstat(parent).catch(() => undefined);
      if (stat && (!stat.isDirectory() || stat.isSymbolicLink())) {
         refuse(
            `Thư mục dự án ${name} là liên kết hoặc không phải thư mục; Flowie không tạo worktree qua nó.`,
            `The project folder ${name} is a link or not a folder; Flowie does not make worktrees through it.`
         );
      }
      if (stat && !(await isProjectFolder(parent))) continue;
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

// A project folder as Flowie makes it: no checkout of its own (no `.git`), and nothing in it but worktree folders
// (each with its `.git`), or nothing at all.
// VI: Thư mục dự án đúng như Flowie tạo: tự nó không phải checkout (không có `.git`), và bên trong chỉ có thư mục worktree
// VI: (mỗi thư mục có `.git`), hoặc không có gì.
async function isProjectFolder(folder: string) {
   if (existsSync(join(folder, '.git'))) return false;
   const entries = await readdir(folder, { withFileTypes: true });
   return entries.every((entry) => entry.isDirectory() && existsSync(join(folder, entry.name, '.git')));
}
