// Conflicts in a worktree (DTD-2274): what git is in the middle of, the files it could not put together, taking a side for one
// place or a whole file, and ending or giving up a merge. All of it is read from git each time, so a merge begun in a terminal or
// by `git pull` is the same as one begun here.
// VI: Xung đột trong một worktree (DTD-2274): git đang làm dở việc gì, các file nó không tự ghép được, chọn bên cho một chỗ hay cả
// VI: file, và kết thúc hoặc bỏ một lần merge. Mọi thứ đọc từ git mỗi lần, nên merge bắt đầu trong terminal hay do `git pull` cũng
// VI: như merge bắt đầu ở đây.
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { chmod, lstat, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { git, isValidBranchName, Problem, refuseInWsl } from './git';
import { inside, MOST_BYTES, workMark } from './source';
import type { ConflictSide, ConflictView, MergeState } from './types';
import { writeWhole } from './whole-file';

// In this order: a rebase that puts a merge back has MERGE_HEAD too. VI: Theo thứ tự này: rebase đang dựng lại một merge cũng có MERGE_HEAD.
const SIGNS: [string, MergeState['kind']][] = [
   ['rebase-merge', 'rebase'],
   ['rebase-apply', 'rebase'],
   ['MERGE_HEAD', 'merge'],
   ['CHERRY_PICK_HEAD', 'cherry-pick'],
   ['REVERT_HEAD', 'revert'],
];
const pathsOf = async (root: string, ...names: string[]) =>
   (await git(root, 'rev-parse', ...names.flatMap((name) => ['--git-path', name]))).split('\n').map((path) => resolve(root, path.trim()));
async function kindOf(root: string) {
   const paths = await pathsOf(root, ...SIGNS.map(([name]) => name));
   return SIGNS.find((_, index) => existsSync(paths[index]))?.[1];
}

// Each file git could not put together: what the branch has of it (stage 2) and what the other side has (stage 3).
// VI: Từng file git không tự ghép được: nhánh này có gì (stage 2) và bên kia có gì (stage 3).
type Entry = { path: string; stages: Map<string, { mode: string; blob: string }> };
async function unmerged(root: string, ...only: string[]) {
   const entries = new Map<string, Entry>();
   for (const line of (await git(root, '--literal-pathspecs', 'ls-files', '-u', '-z', '--', ...only)).split('\0').filter(Boolean)) {
      const [about, path] = [line.slice(0, line.indexOf('\t')), line.slice(line.indexOf('\t') + 1)];
      const [mode, blob, stage] = about.split(' ');
      const entry = entries.get(path) ?? { path, stages: new Map() };
      entry.stages.set(stage, { mode, blob });
      entries.set(path, entry);
   }
   return [...entries.values()];
}

const short = (root: string, ref: string) => git(root, 'rev-parse', '--short', '--verify', '-q', ref).catch(() => '');

export async function mergeOf(root: string): Promise<MergeState | undefined> {
   const [kind, entries] = await Promise.all([kindOf(root), unmerged(root)]);
   if (!kind && !entries.length) return undefined;
   const said = kind === 'merge' ? await readFile((await pathsOf(root, 'MERGE_MSG'))[0], 'utf8').catch(() => '') : '';
   return {
      kind: kind ?? 'other',
      ours: (await git(root, 'branch', '--show-current').catch(() => '')) || (await short(root, 'HEAD')),
      theirs: kind !== 'merge' ? '' : (/^Merge (?:remote-tracking )?(?:branch|tag|commit) '([^']+)'/.exec(said)?.[1] ?? (await short(root, 'MERGE_HEAD'))),
      files: await Promise.all(
         entries.map(async ({ path, stages }) => ({ path, ours: stages.has('2'), theirs: stages.has('3'), mark: await workMark(root, path) }))
      ),
   };
}

// A file's lines, with the conflicts among them, or undefined where the marks do not pair up. Bytes stay as they are: the text is
// latin1, one letter a byte. In the diff3 style the common version stands between ||||||| and =======, and belongs to neither side.
// VI: Các dòng của file, lẫn trong đó là các chỗ xung đột, hoặc undefined khi các dấu không khớp nhau. Byte giữ nguyên: chữ ở dạng
// VI: latin1, mỗi chữ một byte. Ở kiểu diff3, bản chung nằm giữa ||||||| và =======, và không thuộc bên nào.
type Clash = { ours: string; theirs: string; whole: string; line: number };
export function clashesIn(text: string): (string | Clash)[] | undefined {
   const found: (string | Clash)[] = [];
   let clash: Clash | undefined;
   let at: 'ours' | 'base' | 'theirs' = 'ours';
   for (const [index, line] of (text.match(/[^\n]*\n|[^\n]+$/g) ?? []).entries()) {
      const mark = /^(<{7}|\|{7}|>{7})(?: .*)?\r?\n?$|^(={7})\r?\n?$/.exec(line)?.slice(1).find(Boolean)?.[0];
      if (!clash) {
         if (mark === '<') [clash, at] = [{ ours: '', theirs: '', whole: line, line: index + 1 }, 'ours'];
         else if (mark === '>') return undefined;
         else found.push(line);
         continue;
      }
      clash.whole += line;
      if (mark === '|' && at === 'ours') at = 'base';
      else if (mark === '=' && at !== 'theirs') at = 'theirs';
      else if (mark === '>' && at === 'theirs') {
         found.push(clash);
         clash = undefined;
      } else if (mark) return undefined;
      else if (at !== 'base') clash[at] += line;
   }
   return clash ? undefined : found;
}

async function readConflict(root: string, file: string) {
   const full = inside(root, file);
   const [entry] = await unmerged(root, file);
   if (!entry) throw new Problem('File này không còn xung đột.', 'This file no longer has a conflict.');
   const about = await lstat(full).catch(() => undefined);
   const bytes = about?.isFile() && about.size <= MOST_BYTES ? await readFile(full) : undefined;
   const modes = [...entry.stages.values()].map(({ mode }) => mode);
   const version = createHash('sha1').update(JSON.stringify([...entry.stages, await workMark(root, file)])).update(bytes ?? '').digest('hex');
   const both = entry.stages.has('2') && entry.stages.has('3');
   const why: ConflictView['why'] =
      modes.includes('160000') ? 'module'
      : !both ? 'gone'
      : modes.includes('120000') ? 'link'
      : about && !bytes ? 'big'
      : bytes?.subarray(0, 8000).includes(0) ? 'binary'
      : undefined;
   const rows = !why && bytes ? clashesIn(bytes.toString('latin1')) : undefined;
   return { full, entry, version, mode: about?.mode, rows, why: why ?? (rows ? undefined : ('marks' as const)) };
}

const MOST_SHOWN = 8000;
const shown = (text: string) => {
   const whole = Buffer.from(text, 'latin1').toString('utf8');
   return whole.length > MOST_SHOWN ? `${whole.slice(0, MOST_SHOWN)}\n…` : whole;
};
export async function conflictOf(root: string, file: string): Promise<ConflictView> {
   const { version, why, rows } = await readConflict(root, file);
   return {
      version,
      why,
      parts: rows?.flatMap((row) => (typeof row === 'string' ? [] : [{ line: row.line, ours: shown(row.ours), theirs: shown(row.theirs) }])),
   };
}

// Takes a side: for one place (`part`), or for the whole file. `version` is the file the person was looking at; another one is left
// alone. `done` says the person has put the file right by hand. The file is staged once no conflict is left in it.
// VI: Chọn bên: cho một chỗ (`part`), hoặc cho cả file. `version` là bản file người dùng đang xem; bản khác thì để nguyên. `done` nghĩa
// VI: là người dùng đã tự sửa xong. File được stage khi không còn chỗ xung đột nào.
export async function resolveConflict(root: string, file: string, side: ConflictSide, version: string, part?: number) {
   refuseInWsl(root);
   if ((await kindOf(root)) !== 'merge') throw new Problem('Ở đây chỉ chọn bên được khi đang merge.', 'A side can be chosen here only during a merge.');
   const now = await readConflict(root, file);
   if (now.version !== version) throw new Problem('File đã đổi từ lúc hiện ra. Chưa ghi gì: xem lại rồi chọn.', 'The file has changed since it was shown. Nothing was written: look again, then choose.');
   const { full, entry, rows, why } = now;
   if (why === 'module') throw new Problem('Submodule thì phải xử lý trong terminal.', 'A submodule has to be put right in a terminal.');
   const stage = () => git(root, '--literal-pathspecs', 'add', '-f', '--', entry.path);
   const clashes = rows?.filter((row) => typeof row !== 'string') ?? [];
   if (side === 'done') {
      if (!rows || clashes.length) throw new Problem('File vẫn còn chỗ xung đột.', 'The file still has conflicts.');
      return void (await stage());
   }
   if (part !== undefined) {
      const chosen = clashes[part];
      if (!chosen) throw new Problem('Không có chỗ xung đột này.', 'There is no such conflict.');
      const text = rows!.map((row) => (typeof row === 'string' ? row : row !== chosen ? row.whole : side === 'both' ? row.ours + row.theirs : row[side])).join('');
      writeWhole(full, Buffer.from(text, 'latin1'));
      await chmod(full, now.mode!);
      if (clashes.length === 1) await stage();
      return;
   }
   if (side === 'both') throw new Problem('Cả file thì chỉ lấy được một bên.', 'A whole file can only come from one side.');
   if (entry.stages.has(side === 'ours' ? '2' : '3')) {
      await git(root, '--literal-pathspecs', 'checkout', `--${side}`, '--', entry.path);
      await stage();
   } else await git(root, '--literal-pathspecs', 'rm', '-q', '-f', '--', entry.path);
}

// Merges the newest `branch` of origin into the branch open here. Conflicts are no failure: they are what `mergeOf` then tells.
// VI: Merge bản mới nhất của `branch` trên origin vào nhánh đang mở. Xung đột không phải là lỗi: `mergeOf` sẽ cho biết chúng.
export async function bringIn(root: string, branch: string) {
   refuseInWsl(root);
   if (!(await isValidBranchName(branch))) throw new Problem(`Tên nhánh không hợp lệ: ${branch}`, `Not a valid branch name: ${branch}`);
   const state = await mergeOf(root);
   if (state) {
      throw state.kind === 'other'
         ? new Problem('Worktree đang có file xung đột. Xử lý xong rồi thử lại.', 'The worktree has files in conflict. Put them right, then try again.')
         : new Problem(`Worktree đang ${state.kind} dở. Hoàn tất hoặc huỷ rồi thử lại.`, `A ${state.kind} is in progress here. Finish it or give it up, then try again.`);
   }
   const changed = (await git(root, 'status', '--porcelain', '--untracked-files=no')).split('\n').filter(Boolean).length;
   if (changed) {
      throw new Problem(
         `Còn ${changed} file chưa commit nên chưa merge gì. Hãy commit hoặc bỏ thay đổi rồi thử lại.`,
         `${changed} ${changed === 1 ? 'file is' : 'files are'} not committed, so nothing was merged. Commit or discard the changes, then try again.`
      );
   }
   const ref = `refs/remotes/origin/${branch}`;
   await git(root, 'fetch', 'origin', `+refs/heads/${branch}:${ref}`);
   if (await git(root, 'merge-base', '--is-ancestor', ref, 'HEAD').then(() => true, () => false)) {
      throw new Problem(`Nhánh này đã có đủ ${branch} mới nhất. Hãy push để pull request được cập nhật.`, `This branch already has the newest ${branch}. Push it, so the pull request is updated.`);
   }
   // The message git writes for the short name; the full one is what cannot be mistaken for a branch here. VI: Nội dung như git viết cho tên ngắn; tên đầy đủ thì không lẫn được với nhánh ở đây.
   const into = await git(root, 'branch', '--show-current');
   await git(root, 'merge', '--ff', '-m', `Merge remote-tracking branch 'origin/${branch}' into ${into || 'HEAD'}`, ref).catch(async (cause) => {
      if (!(await unmerged(root)).length) throw cause;
   });
}

const merging = async (root: string) => {
   if ((await kindOf(root)) !== 'merge') throw new Problem('Không còn lần merge nào dở.', 'No merge is in progress any more.');
};

export async function finishMerge(root: string) {
   await merging(root);
   const left = (await unmerged(root)).length;
   if (left) throw new Problem(`Còn ${left} file xung đột.`, `${left} ${left === 1 ? 'file is' : 'files are'} still in conflict.`);
   // A file that came with such marks from one side, as a test's sample, is not in both lists. VI: File vốn có sẵn dấu này từ một bên, như file mẫu của test, thì không có trong cả hai danh sách.
   const [mine, its] = await Promise.all(
      ['HEAD', 'MERGE_HEAD'].map(async (side) => (await git(root, 'diff', '--cached', '--name-only', '--no-renames', '-z', '-G^<<<<<<< ', side)).split('\0').filter(Boolean))
   );
   const marked = mine.filter((file) => its.includes(file));
   if (marked.length) {
      const names = marked.slice(0, 5).join(', ');
      throw new Problem(`Dấu xung đột vẫn còn trong ${names}. Sửa và stage lại rồi hoàn tất.`, `Conflict marks are still in ${names}. Put that right and stage it again, then finish.`);
   }
   // `strip` leaves out the "# Conflicts:" lines git put in the message. VI: `strip` bỏ các dòng "# Conflicts:" mà git ghi vào nội dung.
   await git(root, 'commit', '--no-edit', '--cleanup=strip');
}

// Back to before the merge. Git refuses while a staged file has newer changes in the folder, so those are staged first: they go too,
// as the person was told. VI: Trở về trước khi merge. Git từ chối khi file đã stage còn thay đổi mới hơn trong thư mục, nên chúng được
// VI: stage trước: chúng cũng mất, đúng như đã báo người dùng.
export async function abortMerge(root: string) {
   refuseInWsl(root);
   await merging(root);
   const listed = async (...more: string[]) => (await git(root, 'diff', '--name-only', '--no-renames', '--diff-filter=u', '-z', ...more)).split('\0').filter(Boolean);
   const [work, staged] = await Promise.all([listed(), listed('--cached', 'HEAD')]);
   const both = work.filter((file) => staged.includes(file));
   if (both.length) await git(root, '--literal-pathspecs', 'add', '-f', '--', ...both);
   await git(root, 'merge', '--abort');
}
