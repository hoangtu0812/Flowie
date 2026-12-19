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
import { lstat, realpath, rm, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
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

// Folders a workspace must not go in: the system's own and a drive's root.
// VI: Thư mục không được đặt workspace vào: thư mục của hệ thống và gốc ổ đĩa.
function systemFolders() {
   if (process.platform === 'win32') {
      const { SystemRoot, ProgramFiles, ProgramData } = process.env;
      return [SystemRoot, ProgramFiles, process.env['ProgramFiles(x86)'], ProgramData].filter(
         (one): one is string => !!one
      );
   }
   return ['/bin', '/sbin', '/usr', '/etc', '/boot', '/dev', '/proc', '/sys', '/System', '/Library', '/Applications'];
}

const same = (a: string, b: string) =>
   process.platform === 'linux' ? a === b : a.toLowerCase() === b.toLowerCase();
const inside = (path: string, folder: string) => {
   const steps = relative(folder, path);
   return steps === '' || (!steps.startsWith('..') && !isAbsolute(steps) && !steps.split(sep).includes('..'));
};
const within = (path: string, folder: string) =>
   process.platform === 'linux' ? inside(path, folder) : inside(path.toLowerCase(), folder.toLowerCase());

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
   const stat = await lstat(folder).catch(() => undefined);
   if (!stat?.isDirectory() || stat.isSymbolicLink() || !same(await realpath(folder), folder)) {
      refuse(
         'Thư mục workspace phải là một thư mục thật đã có, không phải liên kết.',
         'The workspace folder must be an existing real folder, not a link.'
      );
   }
   if (dirname(folder) === folder || systemFolders().some((system) => within(folder, system))) {
      refuse(
         'Không đặt workspace ở gốc ổ đĩa hay trong thư mục hệ thống.',
         'The workspace folder cannot be a drive’s root or inside a system folder.'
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
