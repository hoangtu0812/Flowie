// Source control and files of one worktree: changes split into
// staged and not staged, their diffs, staging, discarding, committing, pushing, the commits on the
// branch, and the worktree's files.
// VI: Quản lý mã nguồn và file của một worktree: thay đổi chia thành đã stage
// VI: và chưa, diff của chúng, stage, huỷ thay đổi, commit, push, các commit trên nhánh, và file của
// VI: worktree.
import { readdir, readFile, rm, stat } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { asLinux, git, gitDiffWithText, isWslLink, looking, Problem, refuseInWsl, refuseWslLinks } from './git';
import type { Change, GitHead, SourceStatus } from './types';
import { linuxOf } from './wsl';

const MOST_FILES = 2000;
export const MOST_BYTES = 1_000_000;

// A file named by the interface must stay inside the worktree. VI: File giao diện nêu phải nằm trong worktree.
export function inside(root: string, file: string) {
   const full = resolve(root, file);
   const away = relative(root, full);
   if (!file || away.startsWith('..') || isAbsolute(away)) {
      throw new Problem('File này nằm ngoài worktree.', 'This file is outside the worktree.');
   }
   return full;
}

// What tells one content of a changed file from the next. VI: Thứ phân biệt nội dung này của file thay đổi với nội dung kế.
export const fileMark = (full: string) =>
   stat(full).then(({ mtimeMs, size }) => `${mtimeMs}:${size}`, () => 'gone');
export const workMark = (root: string, file: string) => fileMark(join(root, file));
// ":mode mode old new letter" then the path. VI: ":mode mode cũ mới chữ" rồi tới đường dẫn.
const stagedMarks = async (root: string, ...files: string[]) => {
   const raw = (await git(root, '--literal-pathspecs', 'diff', '--cached', '--raw', '--no-renames', '-z', '--', ...files).catch(() => '')).split('\0');
   return new Map(raw.flatMap((one, index) => (one.startsWith(':') ? [[raw[index + 1], one.split(' ').slice(2, 4).join()] as const] : [])));
};
export const markOf = async (root: string, file: string, staged: boolean) =>
   staged ? ((await stagedMarks(root, file)).get(file) ?? '') : workMark(root, file);

const linesOf = async (full: string) => {
   const { size } = await stat(full).catch(() => ({ size: MOST_BYTES + 1 }));
   const content = size > MOST_BYTES ? undefined : await readFile(full, 'latin1').catch(() => undefined);
   // As git does for a file with a zero byte: not text. VI: Như git làm với file có byte 0: không phải chữ.
   return !content || content.includes('\0') ? undefined : content.split('\n').length - Number(content.endsWith('\n'));
};

function numstat(text: string) {
   const counts = new Map<string, [number, number]>();
   for (const line of text.split('\n').filter(Boolean)) {
      const [added, removed, ...name] = line.split('\t');
      counts.set(
         name
            .join('\t')
            .replace(/^.*=> /, '')
            .replace(/[{}]/g, ''),
         [Number(added) || 0, Number(removed) || 0]
      );
   }
   return counts;
}

// The branch and the counts alone, in one run of git, for what is on screen all the time; the whole state takes over ten.
// VI: Chỉ nhánh và các con số, trong một lần chạy git, cho thứ luôn hiện trên màn hình; đọc cả trạng thái phải chạy hơn mười lần.
export async function headOf(root: string): Promise<GitHead> {
   const head: GitHead = { branch: '', ahead: 0, behind: 0, changed: 0 };
   const linux = linuxOf(root);
   const maybe: string[] = [];
   const entries = (await git(root, ...looking(root), 'status', '--porcelain=v2', '--branch', '--untracked-files=all', '-z')).split('\0');
   for (let index = 0; index < entries.length; index++) {
      const entry = entries[index];
      const [, branch] = /^# branch\.head (.*)$/.exec(entry) ?? [];
      const [, ahead, behind] = /^# branch\.ab \+(\d+) -(\d+)$/.exec(entry) ?? [];
      if (branch) head.branch = branch === '(detached)' ? '' : branch;
      else if (ahead) [head.ahead, head.behind] = [Number(ahead), Number(behind)];
      else if (/^[12u?] /.test(entry)) {
         head.changed++;
         // Changed only in the folder, or new: the path is what stands after "? " or after eight words. VI: Chỉ đổi trong thư mục, hoặc mới: đường dẫn đứng sau "? " hoặc sau tám từ.
         if (linux && /^(\? |1 \.)/.test(entry)) maybe.push(entry[0] === '?' ? entry.slice(2) : entry.split(' ').slice(8).join(' '));
      }
      // A rename carries its old name as the next entry. VI: Đổi tên mang tên cũ ở mục kế tiếp.
      if (entry.startsWith('2 ')) index++;
   }
   head.changed -= (await Promise.all(maybe.map((path) => isWslLink(root, path)))).filter(Boolean).length;
   return head;
}

// The changed files alone, asked at once: a table of git status in a terminal waits for them. `counted` also says how many lines each file
// has that git does not follow: every one of them is read for it, so only who shows that asks.
// VI: Chỉ các file đã đổi, hỏi cùng một lượt: bảng git status trong terminal đang chờ chúng. `counted` cho biết thêm số dòng của từng file
// VI: git chưa theo dõi: phải đọc hết các file đó, nên chỉ nơi nào hiện số này mới hỏi.
export async function changesOf(root: string, counted = false): Promise<Pick<SourceStatus, 'staged' | 'unstaged'>> {
   const staged: Change[] = [];
   const unstaged: Change[] = [];
   const [porcelain, cachedStat, workStat, marks] = await Promise.all([
      git(root, ...looking(root), 'status', '--porcelain=v1', '-z', '--untracked-files=all'),
      git(root, 'diff', '--cached', '--numstat').catch(() => ''),
      git(root, ...looking(root), 'diff', '--numstat').catch(() => ''),
      stagedMarks(root),
   ]);
   const entries = porcelain.split('\0').filter(Boolean);
   const cached = numstat(cachedStat);
   const work = numstat(workStat);
   for (
      let index = 0;
      index < entries.length && staged.length + unstaged.length < MOST_FILES;
      index++
   ) {
      const entry = entries[index];
      const x = entry[0];
      const y = entry[1];
      const path = entry.slice(3);
      // A rename carries its old name as the next entry. VI: Đổi tên mang tên cũ ở mục kế tiếp.
      if (x === 'R' || x === 'C') index++;
      if (x === '?') {
         unstaged.push({ path, status: '?', added: 0, removed: 0, mark: '' });
         continue;
      }
      if (x !== ' ') {
         const [added, removed] = cached.get(path) ?? [0, 0];
         staged.push({ path, status: x, added, removed, mark: marks.get(path) ?? '' });
      }
      if (y !== ' ') {
         const [added, removed] = work.get(path) ?? [0, 0];
         unstaged.push({ path, status: y, added, removed, mark: '' });
      }
   }
   await Promise.all(
      unstaged.map(async (change) => {
         change.mark = await workMark(root, change.path);
         if (counted && change.status === '?') change.lines = await linesOf(join(root, change.path));
      })
   );
   const links = await Promise.all(unstaged.map(({ path }) => isWslLink(root, path)));
   return { staged, unstaged: unstaged.filter((_one, index) => !links[index]) };
}

export async function sourceStatus(root: string, base: string): Promise<SourceStatus> {
   const { staged, unstaged } = await changesOf(root);
   const branch = await git(root, 'branch', '--show-current').catch(() => '');
   const counts = await git(
      root,
      'rev-list',
      '--left-right',
      '--count',
      '@{upstream}...HEAD'
   ).catch(() => '');
   const [behind, ahead] = counts ? counts.split(/\s+/).map(Number) : [0, 0];
   const mergeBase = await git(root, 'merge-base', base, 'HEAD').catch(() => '');
   let branchAdded = 0;
   let branchRemoved = 0;
   let commits: SourceStatus['commits'] = [];
   if (mergeBase) {
      for (const [path, [added, removed]] of numstat(await git(root, ...looking(root), 'diff', '--numstat', mergeBase))) {
         if (await isWslLink(root, path)) continue;
         branchAdded += added;
         branchRemoved += removed;
      }
      commits = (await git(root, 'log', '--format=%H%x1f%s', '-n', '50', `${mergeBase}..HEAD`))
         .split('\n')
         .filter(Boolean)
         .map((line) => {
            const [hash, subject] = line.split('\x1f');
            return { hash, subject };
         });
   }
   return {
      branch,
      base,
      ahead: ahead || 0,
      behind: behind || 0,
      hasUpstream: !!counts,
      staged,
      unstaged,
      branchAdded,
      branchRemoved,
      commits,
   };
}

// What an unsaved text changes in the file on disk. VI: Chữ chưa lưu thay đổi gì so với file trên đĩa.
export async function diffWithText(root: string, file: string, text: string) {
   inside(root, file);
   const there = await stat(join(root, file)).then(() => true, () => false);
   return gitDiffWithText(root, there ? file : '/dev/null', text);
}

async function readText(full: string) {
   const { size } = await stat(full);
   if (size > MOST_BYTES) {
      throw new Problem('File quá lớn để xem ở đây.', 'This file is too large to show here.');
   }
   const bytes = await readFile(full);
   if (bytes.subarray(0, 8000).includes(0)) {
      throw new Problem('File nhị phân, không hiện được.', 'This is a binary file.');
   }
   return bytes.toString('utf8');
}

export const readWorktreeFile = (root: string, file: string) => readText(inside(root, file));

const names = (root: string, files: string[]) =>
   files.map((file) => relative(root, inside(root, file)));

// Names are taken letter by letter: `[id].tsx` is one file, not a pattern that also matches `i.tsx`.
// VI: Tên được hiểu đúng từng chữ: `[id].tsx` là một file, không phải mẫu khớp cả `i.tsx`.
export async function stage(root: string, files: string[]) {
   await refuseWslLinks(root, names(root, files));
   await git(root, ...asLinux(root), '--literal-pathspecs', 'add', '--', ...names(root, files));
}

export const unstage = (root: string, files: string[]) =>
   git(root, '--literal-pathspecs', 'restore', '--staged', '--', ...names(root, files));

// Tracked files go back to their last commit; new files are deleted.
// VI: File đã theo dõi trở về commit gần nhất; file mới thì bị xoá.
export async function discard(root: string, files: string[]) {
   refuseInWsl(root);
   for (const file of names(root, files)) {
      const tracked = await git(root, '--literal-pathspecs', 'ls-files', '--error-unmatch', '--', file).then(
         () => true,
         () => false
      );
      if (tracked) await git(root, '--literal-pathspecs', 'restore', '--worktree', '--', file);
      else await rm(join(root, file), { force: true, recursive: true });
   }
}

export async function commit(root: string, message: string) {
   if (!message.trim()) throw new Problem('Hãy viết nội dung commit.', 'Write a commit message.');
   await git(root, 'commit', '-m', message);
}

// A branch without an upstream is published to origin under the same name.
// VI: Nhánh chưa có upstream được đẩy lên origin cùng tên.
export async function push(root: string) {
   const upstream = await git(root, 'rev-parse', '--abbrev-ref', '@{upstream}').catch(() => '');
   if (upstream) await git(root, 'push');
   else await git(root, 'push', '-u', 'origin', 'HEAD');
}

// The folder's files for `@` mentions, relative with `/`: git's tracked and untracked-but-not-ignored files,
// or, in a folder outside git, every file under it without the dot folders.
// VI: Các file của thư mục cho `@` nhắc file, đường dẫn tương đối dùng `/`: file git theo dõi và file mới không bị
// VI: ignore, hoặc, ở thư mục ngoài git, mọi file bên trong trừ các thư mục bắt đầu bằng dấu chấm.
export async function listFiles(root: string) {
   const listed = await git(root, 'ls-files', '-co', '--exclude-standard', '-z').catch(async () => {
      const entries = await readdir(root, { recursive: true, withFileTypes: true });
      return entries
         .filter((entry) => entry.isFile())
         .map((entry) => relative(root, join(entry.parentPath, entry.name)).replaceAll('\\', '/'))
         .filter((file) => !file.split('/').some((part) => part.startsWith('.')))
         .join('\0');
   });
   return listed.split('\0').filter(Boolean).slice(0, 50_000);
}
