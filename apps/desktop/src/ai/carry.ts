// Takes files that are not committed from one worktree to another of the same repository, for a chat that moves there (DTD-2402). What a
// file holds goes from one side only after the other side was read again and has it, and a journal on disk, with the contents kept in
// git's own store, lets a move the app did not finish be put back. Where one file does not fit, nothing changes on either side.
// VI: Mang file chưa commit từ worktree này sang worktree khác của cùng repository, cho một chat chuyển sang đó (DTD-2402). Nội dung một
// VI: file chỉ rời một bên sau khi bên kia đã được đọc lại và có nội dung đó; nhật ký trên đĩa, với nội dung giữ trong kho của chính git,
// VI: cho phép trả lại một lần chuyển mà app chưa làm xong. Chỉ cần một file không khớp thì không bên nào thay đổi.
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readFileSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { isFile, isFolder, modesOf, remove, setMode } from './disk';
import { git, gitBytes, gitPaths, LOOKING, Problem } from './git';
import { inside } from './source';
import type { MoveMisfit, Undoable } from './types';
import { undoable } from './undo';
import { writeWhole } from './whole-file';
import { linuxOf, linuxPath } from './wsl';

// A file as git keeps it (the last commit, what is staged), and as it lies on the disk, byte for byte.
// VI: Một file như git giữ (commit gần nhất, phần đã stage), và như đang nằm trên đĩa, đúng từng byte.
type Entry = { mode: string; blob: string };
type Work = { mode: number; blob: string };
type Side = { index?: Entry; work?: Work };
// Where it is left it goes from `from` to `left`; where it arrives, from `before` to `after`.
// VI: Ở nơi đi, file đổi từ `from` sang `left`; ở nơi đến, từ `before` sang `after`.
// `named`: only its name was staged (`git add -N`); it arrives as a new file. VI: `named`: chỉ mới stage tên của nó (`git add -N`); nó tới nơi như một file mới.
type Carried = { path: string; from: Side; left: Side; before: Side; after: Side; named?: true };
export type Carry = { from: string; to: string; fromHead: string; toHead: string; files: Carried[] };

export type Uncommitted = { path: string; status: string; was?: string };

const MOST_BYTES = 2 ** 26;
const AT_ONCE = 8;

async function each<Item, Result>(items: Item[], work: (item: Item) => Promise<Result>) {
   const all: Result[] = [];
   for (let at = 0; at < items.length; at += AT_ONCE) all.push(...(await Promise.all(items.slice(at, at + AT_ONCE).map(work))));
   return all;
}

// Windows takes a command of 32,000 letters at most. VI: Windows chỉ nhận lệnh dài tối đa 32.000 ký tự.
async function named(root: string, args: string[], files: string[]) {
   const said: string[] = [];
   for (let at = 0; at < files.length; ) {
      const some: string[] = [];
      for (let size = 0; at < files.length && (!some.length || size + files[at].length < 20_000); at += 1) size += some.push(files[at]) && files[at].length + 3;
      said.push(...(await git(root, '--literal-pathspecs', ...args, '--', ...some)).split('\0').filter(Boolean));
   }
   return said;
}

// Everything that is not committed. A renamed file names the one it was: both go together, or the old name would come back.
// VI: Mọi thứ chưa commit. File đổi tên cho biết tên cũ: cả hai luôn đi cùng nhau, nếu không tên cũ sẽ hiện lại.
export async function uncommitted(root: string): Promise<Uncommitted[]> {
   const entries = (await git(root, ...LOOKING, 'status', '--porcelain=v1', '-z', '--untracked-files=all')).split('\0').filter(Boolean);
   const files: Uncommitted[] = [];
   for (let index = 0; index < entries.length; index += 1) {
      const [x, y] = entries[index];
      const file: Uncommitted = { path: entries[index].slice(3), status: x === '?' || y === ' ' ? x : y === 'D' ? 'D' : x === ' ' ? y : x };
      if ('RC'.includes(x) || 'RC'.includes(y)) {
         index += 1;
         if (x === 'R' || y === 'R') file.was = entries[index];
      }
      files.push(file);
   }
   return files;
}

export const headOf = (root: string) => git(root, 'rev-parse', '--verify', '-q', 'HEAD').catch(() => '');
const store = (root: string, bytes: Buffer) => gitBytes(root, ['hash-object', '-w', '--no-filters', '--stdin'], bytes).then((out) => out.toString().trim());
const bytesOf = (root: string, blob: string) => gitBytes(root, ['cat-file', 'blob', blob]);
// Git does not wait for the disk to have a loose object unless it is told to, and the journal relies on these. The second name is the
// setting of git before 2.36. VI: Git không chờ đĩa ghi xong object rời trừ khi được bảo, mà nhật ký dựa vào chúng. Tên thứ hai là cài
// VI: đặt của git trước 2.36.
const TO_DISK = ['-c', 'core.fsync=loose-object', '-c', 'core.fsyncObjectFiles=true'];
const hashed = async (root: string, files: string[], raw: boolean) =>
   files.length
      ? (await gitBytes(root, [...TO_DISK, 'hash-object', '-w', ...(raw ? ['--no-filters'] : []), '--stdin-paths'], Buffer.from(files.map((file) => `${file}\n`).join('')))).toString().split('\n')
      : [];

// Whether this computer sees that a file can be run. VI: Máy này có thấy được quyền chạy của file hay không.
const seesRun = (root: string) => process.platform !== 'win32' || !!linuxOf(root);
const runs = (mode: number) => (mode & 0o100) !== 0;
const gitMode = (mode: number) => (runs(mode) ? '100755' : '100644');
const isPlain = (entry?: Entry) => !entry || /^100/.test(entry.mode);
const sameEntry = (one?: Entry, other?: Entry) => one?.blob === other?.blob && one?.mode === other?.mode;
const sameWork = (one?: Work, other?: Work) => one?.blob === other?.blob && (!one || !other || runs(one.mode) === runs(other.mode));

type Seen = { head?: Entry; index?: Entry; work?: Work; clean?: Entry; why?: MoveMisfit['why'] };
// What git and the disk have of these files. `clean` is the file on the disk as git would commit it.
// VI: Git và đĩa đang có gì về các file này. `clean` là file trên đĩa theo dạng git sẽ commit.
async function look(root: string, files: string[]): Promise<Map<string, Seen>> {
   const seen = new Map<string, Seen>(files.map((file) => [file, {}]));
   const odd = (file: string) => file.endsWith('/') || /[\n\r]/.test(file) || (!!linuxOf(root) && /[\\:*?"<>|\x00-\x1f]/.test(file));
   for (const [file, one] of seen) if (odd(file)) one.why = 'kind';
   const fine = files.filter((file) => !odd(file));
   // A folder on the way that is a link would take the write somewhere else. VI: Thư mục trên đường đi mà là liên kết sẽ đưa việc ghi sang nơi khác.
   const above = new Set(fine.flatMap((file) => file.split('/').slice(0, -1).map((_, at, parts) => parts.slice(0, at + 1).join('/'))));
   const [heads, indexed, modes] = await Promise.all([
      headOf(root).then((head) => (head ? named(root, ['ls-tree', '-z', 'HEAD'], fine) : [])),
      named(root, ['ls-files', '-s', '-z'], fine),
      modesOf(root, [...new Set([...fine, ...above])]),
   ]);
   for (const line of heads) {
      const [, mode, blob, file] = /^(\d+) \w+ (\w+)\t([^]*)$/.exec(line) ?? [];
      if (seen.has(file)) seen.get(file)!.head = { mode, blob };
   }
   for (const line of indexed) {
      const [, mode, blob, stage, file] = /^(\d+) (\w+) (\d)\t([^]*)$/.exec(line) ?? [];
      const one = seen.get(file);
      if (!one) continue;
      if (stage === '0') one.index = { mode, blob };
      else one.why = 'kind';
   }
   const there: string[] = [];
   for (const file of fine) {
      const one = seen.get(file)!;
      const mode = modes.get(file);
      const parts = file.split('/').slice(0, -1);
      if (parts.some((_, at) => { const up = modes.get(parts.slice(0, at + 1).join('/')); return up !== undefined && !isFolder(up); })) one.why ??= 'taken';
      else if (mode !== undefined && !isFile(mode)) one.why ??= isFolder(mode) ? 'taken' : 'kind';
      else if (mode !== undefined) there.push(file);
      if (!isPlain(one.head) || !isPlain(one.index)) one.why ??= 'kind';
   }
   const [raw, clean] = await Promise.all([hashed(root, there, true), hashed(root, there, false)]);
   there.forEach((file, at) => {
      const one = seen.get(file)!;
      const mode = modes.get(file)!;
      one.work = { mode, blob: raw[at] };
      one.clean = { mode: seesRun(root) ? gitMode(mode) : ((one.index ?? one.head)?.mode ?? '100644'), blob: clean[at] };
   });
   return seen;
}

// The contents of a file with the changes of `theirs` since `base` put on `ours`; undefined where both changed the same place, or
// where it is not text. The three lie in the worktree's own git folder, which the git of a Linux inside WSL reaches too.
// VI: Nội dung file khi đặt các thay đổi của `theirs` so với `base` lên `ours`; undefined khi hai bên sửa cùng chỗ, hoặc không phải văn
// VI: bản. Ba bản nằm trong thư mục git của chính worktree, nơi git của Linux trong WSL cũng tới được.
async function blended(root: string, ours: string, base: string, theirs: string) {
   const folder = await mkdtemp(join((await gitPaths(root, 'flowie-carry-'))[0]));
   try {
      const paths = ['ours', 'base', 'theirs'].map((name) => join(folder, name));
      await Promise.all([ours, base, theirs].map(async (blob, at) => writeFile(paths[at], await bytesOf(root, blob))));
      const out = await gitBytes(root, ['merge-file', '-p', '-q', ...paths.map((path) => (linuxOf(root) ? linuxPath(path) : path))]).catch(() => undefined);
      return out && (await store(root, out));
   } finally {
      await rm(folder, { recursive: true, force: true });
   }
}

const CONFLICT = Symbol('conflict');
async function merged(root: string, ours: Entry | undefined, base: Entry | undefined, theirs: Entry | undefined) {
   if (sameEntry(theirs, base) || sameEntry(theirs, ours)) return ours;
   if (sameEntry(ours, base)) return theirs;
   if (!ours || !base || !theirs) return CONFLICT;
   const blob = theirs.blob === base.blob || theirs.blob === ours.blob ? ours.blob : ours.blob === base.blob ? theirs.blob : await blended(root, ours.blob, base.blob, theirs.blob);
   return blob ? { mode: theirs.mode === base.mode ? ours.mode : theirs.mode, blob } : CONFLICT;
}

// How git would write `entry` to the disk of this worktree, keeping the other permissions of the file that `like` was.
// VI: Git sẽ ghi `entry` ra đĩa của worktree này như thế nào, giữ các quyền còn lại của file mà `like` là.
async function laid(root: string, file: string, entry: Entry, like?: Work): Promise<Work> {
   const bytes = await gitBytes(root, ['cat-file', '--filters', `--path=${file}`, entry.blob]);
   const was = like?.mode ?? 0o100644;
   return { blob: await store(root, bytes), mode: entry.mode === '100755' ? was | 0o111 : was & ~0o111 };
}

const inTheMiddle = async (root: string) =>
   (await gitPaths(root, 'MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'rebase-merge', 'rebase-apply', 'sequencer')).some((path) => existsSync(path));

// Works out what each file will be on both sides and changes nothing: git only gets contents to keep, which it drops by itself later.
// VI: Tính trước mỗi file sẽ ra sao ở cả hai bên và không đổi gì: git chỉ nhận thêm nội dung để giữ, về sau tự bỏ.
export async function plan(from: string, to: string, chosen: string[]): Promise<{ carry: Carry; misfits: MoveMisfit[] }> {
   for (const root of [from, to]) {
      if (await inTheMiddle(root)) {
         throw new Problem(`${root} đang merge hoặc rebase dở, nên chưa mang file theo được. Hãy làm xong việc đó, hoặc để file lại.`, `${root} is in the middle of a merge or a rebase, so files cannot be taken along. Finish that first, or leave the files.`);
      }
   }
   const changed = await uncommitted(from);
   const wanted = new Set(chosen);
   const files = [...new Set(changed.filter(({ path }) => wanted.has(path)).flatMap(({ path, was }) => (was ? [was, path] : [path])))];
   for (const file of files) inside(from, file);
   const [fromHead, toHead, here, there, status, hidden, onlyNames] = await Promise.all([
      headOf(from),
      headOf(to),
      look(from, files),
      look(to, files),
      named(to, ['status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=all'], files),
      named(to, ['ls-files', '-v', '-z'], files),
      named(from, ['diff', '--name-only', '-z', '--no-renames', '--diff-filter=A'], files),
   ]);
   const dirty = new Set(status.map((line) => line.slice(3)));
   // Files git was told not to look at (`assume-unchanged`, a sparse checkout): it would not say that they changed.
   // VI: File mà git được bảo là đừng xem (`assume-unchanged`, sparse checkout): git sẽ không báo khi chúng thay đổi.
   for (const line of hidden) if (/^[a-zS] /.test(line)) dirty.add(line.slice(2));
   const blobs = [...new Set([...here.values(), ...there.values()].flatMap(({ why, head, index, work }) => (why ? [] : [head, index, work].flatMap((one) => (one ? [one.blob] : [])))))];
   const sizes = blobs.length ? (await gitBytes(from, ['cat-file', '--batch-check=%(objectname) %(objectsize)'], Buffer.from(`${blobs.join('\n')}\n`))).toString().split('\n') : [];
   const big = new Set(sizes.map((line) => line.split(' ')).filter(([, size]) => Number(size) >= MOST_BYTES).map(([blob]) => blob));
   const names = new Map<string, number>();
   for (const file of files) names.set(file.toLowerCase(), (names.get(file.toLowerCase()) ?? 0) + 1);
   const misfits: MoveMisfit[] = [];
   const carried = await each(files, async (path): Promise<Carried | undefined> => {
      const one = here.get(path)!;
      const other = there.get(path)!;
      const not = (why: MoveMisfit['why']) => void misfits.push({ path, why });
      if (one.why) return not('kind');
      // A name changed only in its capitals is one file on most Windows and Mac disks. VI: Tên chỉ đổi chữ hoa là cùng một file trên hầu hết đĩa của Windows và Mac.
      if (names.get(path.toLowerCase())! > 1) return not('kind');
      if (other.why) return not(other.why);
      if (!other.head && other.work) return not('taken');
      if (dirty.has(path) || (other.head && !other.work)) return not('dirty');
      if ([one.head, one.index, one.work, other.head].some((some) => some && big.has(some.blob))) return not('big');
      // Git keeps an empty file under a name staged alone. VI: Git giữ một file rỗng dưới cái tên chỉ mới stage tên.
      const justNamed = onlyNames.includes(path);
      const index = justNamed ? other.head : await merged(to, other.head, one.head, one.index);
      const work = !justNamed && sameEntry(one.clean, one.index) ? index : await merged(to, other.head, one.head, one.clean);
      if (index === CONFLICT || work === CONFLICT) return not('conflict');
      try {
         const left = sameEntry(one.clean, one.head) ? one.work : one.head && (await laid(from, path, one.head, one.work));
         const after = sameEntry(work, other.head) ? other.work : sameEntry(work, one.clean) && sameEntry(one.head, other.head) ? one.work : work && (await laid(to, path, work, other.work ?? one.work));
         return { path, from: { index: one.index, work: one.work }, left: { index: one.head, work: left }, before: { index: other.index, work: other.work }, after: { index, work: after }, ...(justNamed && { named: true as const }) };
      } catch {
         // Git could not write out what it keeps, as a large file it has yet to download. VI: Git không ghi ra được bản nó giữ, như file lớn còn phải tải về.
         return not('kind');
      }
   });
   return { carry: { from, to, fromHead, toHead, files: carried.filter((one) => one !== undefined) }, misfits };
}

// The name git gives to the contents a file has right now, read in one step with the write that follows; undefined when it is not there.
// VI: Tên git đặt cho nội dung hiện có của một file, đọc liền một bước với lần ghi ngay sau; undefined khi không có file.
function blobNow(full: string, like: string) {
   try {
      if (!lstatSync(full).isFile()) return '?';
      const bytes = readFileSync(full);
      return createHash(like.length === 64 ? 'sha256' : 'sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
   } catch (cause) {
      if (['ENOENT', 'ENOTDIR'].includes((cause as NodeJS.ErrnoException).code ?? '')) return undefined;
      throw cause;
   }
}

const changedNow = (path: string) =>
   new Problem(`${path} vừa thay đổi đúng lúc đang chuyển, nên đã dừng lại. Hãy thử lại.`, `${path} changed while it was being moved, so the move stopped. Try again.`);

type Step = { path: string; was: Side; now: Side; named?: boolean };
// `begins` hears of a file right before it is changed, so one that failed halfway is never taken for one that was not touched.
// VI: `begins` được báo về một file ngay trước khi file bị đổi, nên file hỏng giữa chừng không bao giờ bị coi là chưa đụng tới.
async function writeWork(root: string, steps: Step[], begins?: (path: string) => void) {
   const todo = steps.filter(({ was, now }) => !sameWork(was.work, now.work));
   for (let at = 0; at < todo.length; at += AT_ONCE) {
      const some = todo.slice(at, at + AT_ONCE);
      const contents = await Promise.all(some.map(({ now }) => now.work && bytesOf(root, now.work.blob)));
      for (const [index, { path, was, now }] of some.entries()) {
         const full = inside(root, path);
         const guard = () => {
            if (blobNow(full, (was.work ?? now.work)!.blob) !== was.work?.blob) throw changedNow(path);
            begins?.(path);
         };
         if (now.work) {
            await mkdir(dirname(full), { recursive: true });
            if (was.work?.blob !== now.work.blob) writeWhole(full, contents[index]!, { guard, flush: true, mode: 0o600 });
            else guard();
            await setMode(root, path, now.work.mode);
         } else {
            guard();
            await remove(root, path);
         }
      }
   }
}

// An entry that stays the same is written again where the file was: git takes a file of another size than it noted for a changed one
// without reading it, and other line ends give another size.
// VI: Mục không đổi vẫn được ghi lại nếu file của nó đã được ghi: git coi file có cỡ khác lúc ghi nhận là đã đổi mà không đọc, và kiểu
// VI: xuống dòng khác thì cỡ khác.
async function writeIndex(root: string, steps: Step[]) {
   const todo = steps.filter(({ was, now }) => (was.index || now.index) && !(sameEntry(was.index, now.index) && sameWork(was.work, now.work)));
   if (todo.length) {
      const lines = todo.map(({ path, was, now, named }) => {
         const entry = named ? undefined : now.index;
         return `${entry?.mode ?? '0'} ${entry?.blob ?? '0'.repeat((was.index ?? now.index)!.blob.length)}\t${path}\0`;
      });
      await gitBytes(root, ['update-index', '-z', '--index-info'], Buffer.from(lines.join('')));
      const names = todo.filter(({ named }) => named).map(({ path }) => path);
      if (names.length) await gitBytes(root, ['--literal-pathspecs', 'add', '-f', '--intent-to-add', '--pathspec-from-file=-', '--pathspec-file-nul'], Buffer.from(names.join('\0')));
   }
   await git(root, 'update-index', '-q', '--refresh').catch(() => {});
}

const stands = (now: Seen | undefined, side: Side) => !!now && !now.why && sameEntry(now.index, side.index) && sameWork(now.work, side.work);
async function mustStand(root: string, head: string, files: Carried[], side: 'from' | 'left' | 'before' | 'after') {
   if ((await headOf(root)) !== head) throw new Problem('Vừa có commit mới đúng lúc đang chuyển, nên đã dừng lại. Hãy thử lại.', 'A commit was made while the files were being moved, so the move stopped. Try again.');
   const now = await look(root, files.map(({ path }) => path));
   for (const file of files) if (!stands(now.get(file.path), file[side])) throw changedNow(file.path);
}

// Carries the plan out. A failure on the way puts everything back before it is reported. The journal must be on disk by now.
// VI: Thực hiện kế hoạch. Lỗi giữa chừng thì trả lại mọi thứ rồi mới báo. Lúc này nhật ký phải đã nằm trên đĩa.
export async function carryOut({ from, to, fromHead, toHead, files }: Carry) {
   const cleaned = new Set<string>();
   try {
      await Promise.all([mustStand(from, fromHead, files, 'from'), mustStand(to, toHead, files, 'before')]);
      const arrive = files.map(({ path, before, after }) => ({ path, was: before, now: after }));
      await writeWork(to, arrive);
      await writeIndex(to, arrive);
      await Promise.all([mustStand(to, toHead, files, 'after'), mustStand(from, fromHead, files, 'from')]);
      const leave = files.map(({ path, from: was, left }) => ({ path, was, now: left }));
      await writeWork(from, leave, (path) => cleaned.add(path));
      // The index is written for all of them at once. VI: Index được ghi một lần cho mọi file.
      for (const { path } of leave) cleaned.add(path);
      await writeIndex(from, leave);
   } catch (cause) {
      const untouched = new Set(files.map(({ path }) => path).filter((path) => !cleaned.has(path)));
      const stuck = await putBack({ from, to, fromHead, toHead, files }, untouched).catch((worse) => {
         throw new Unfinished(cause, worse);
      });
      if (stuck.length) throw new Stuck(stuck, cause);
      throw cause;
   }
}

export const wordsOf = (cause: unknown): [string, string] => (cause instanceof Problem ? [cause.vi, cause.en] : [String((cause as Error)?.message ?? cause), String((cause as Error)?.message ?? cause)]);
// Putting back failed too, as on a full disk: the journal stays, and it is tried again (chat-move.ts).
// VI: Việc trả lại cũng hỏng, như khi đĩa đầy: nhật ký được giữ và việc đó được thử lại (chat-move.ts).
export class Unfinished extends Problem {
   constructor(cause: unknown, worse: unknown) {
      super(
         `${wordsOf(cause)[0]}\nFlowie chưa trả lại hết file (${wordsOf(worse)[0]}).`,
         `${wordsOf(cause)[1]}\nFlowie has not put every file back yet (${wordsOf(worse)[1]}).`
      );
   }
}
export class Stuck extends Problem {
   constructor(
      readonly files: string[],
      cause: unknown
   ) {
      const [vi, en] = wordsOf(cause);
      super(`${vi}\nCác file sau đã bị sửa tiếp nên được giữ nguyên ở cả hai worktree: ${files.join(', ')}`, `${en}\nThese files were changed since, so they were left as they are in both worktrees: ${files.join(', ')}`);
   }
}

// Puts both sides back to what they were: where the files came from first, and only then, for the files that are there again, the copies
// at the other side. A file someone changed since stays as it is on both sides and is named in the answer. `untouched` are files known
// to be still where they came from. Can be run again after it was cut short.
// VI: Trả cả hai bên về như cũ: nơi đi trước, rồi mới tới bản chép ở nơi đến, và chỉ với file đã có lại ở nơi đi. File bị ai đó sửa tiếp thì
// VI: giữ nguyên ở cả hai bên và được nêu tên trong kết quả. `untouched` là các file biết chắc vẫn ở nơi đi. Chạy lại được khi bị cắt ngang.
export async function putBack({ from, to, fromHead, toHead, files }: Carry, untouched = new Set<string>()) {
   const stuck = new Set<string>();
   const paths = files.map(({ path }) => path);
   // One component at a time, and the index only while the branch is still at the same commit: it is written down as the difference to it.
   // VI: Từng phần một, và index chỉ khi nhánh vẫn ở đúng commit đó: index được hiểu là phần khác với commit ấy.
   const restore = async (root: string, head: string, some: Carried[], was: 'left' | 'after', now: 'from' | 'before') => {
      const [seen, same] = [await look(root, paths), (await headOf(root)) === head];
      const work: Step[] = [];
      const index: Step[] = [];
      for (const file of some) {
         const one = seen.get(file.path)!;
         const step = { path: file.path, was: file[was], now: file[now], named: file.named && now === 'from' };
         const at = (side: Side) => sameWork(one.work, side.work);
         const staged = (side: Side) => sameEntry(one.index, side.index);
         if (one.why) stuck.add(file.path);
         else if (at(file[was]) && !at(file[now])) work.push(step);
         else if (!at(file[now])) stuck.add(file.path);
         if (one.why) continue;
         if (same && (staged(file[was]) || staged(file[now]))) index.push(step);
         else if (!staged(file[now])) stuck.add(file.path);
      }
      await writeWork(root, work);
      if (index.length) await writeIndex(root, index);
   };
   if (existsSync(from)) await restore(from, fromHead, files.filter(({ path }) => !untouched.has(path)), 'left', 'from');
   else return paths;
   if (!existsSync(to)) return [...stuck];
   const back = await look(from, paths);
   const home = files.filter((file) => untouched.has(file.path) || stands(back.get(file.path), file.from));
   for (const { path } of files) if (!home.some((file) => file.path === path)) stuck.add(path);
   await restore(to, toHead, home, 'after', 'before');
   return [...stuck];
}

// Undoes a finished move, and only while nothing of it changed on either side. VI: Hoàn tác một lần chuyển đã xong, và chỉ khi chưa có gì của nó thay đổi ở bên nào.
export async function takeBack(carry: Carry, begun: () => void) {
   try {
      await Promise.all([mustStand(carry.from, carry.fromHead, carry.files, 'left'), mustStand(carry.to, carry.toHead, carry.files, 'after')]);
   } catch {
      throw new Problem('Đã có thay đổi khác sau khi chuyển, nên không hoàn tác nữa. Chưa đổi gì.', 'Something else changed since the move, so it is no longer undone. Nothing was changed.');
   }
   begun();
   return putBack(carry);
}

// Commits these files alone, whole; what else was staged stays staged and is not in the commit.
// VI: Commit riêng các file này, nguyên cả file; phần khác đã stage vẫn là đã stage và không nằm trong commit.
export async function commitOnly(root: string, chosen: string[], message: string): Promise<Undoable | undefined> {
   const wanted = new Set(chosen);
   const changed = (await uncommitted(root)).filter(({ path }) => wanted.has(path));
   const files = changed.flatMap(({ path, was }) => (was ? [was, path] : [path]));
   if (!files.length) return undefined;
   for (const file of files) inside(root, file);
   const listed = Buffer.from(files.join('\0'));
   const fresh = Buffer.from(changed.filter(({ status }) => status === '?').map(({ path }) => path).join('\0'));
   const from = ['--pathspec-from-file=-', '--pathspec-file-nul'];
   const about: Undoable = { kind: 'commit', what: message.split('\n')[0].slice(0, 80) };
   await undoable(root, about, [], async () => {
      if (fresh.length) await gitBytes(root, ['--literal-pathspecs', 'add', '--intent-to-add', ...from], fresh);
      try {
         await gitBytes(root, ['--literal-pathspecs', 'commit', '--only', '-m', message, ...from], listed);
      } catch (cause) {
         // Refused, as by a hook: the new files are as they were. VI: Bị từ chối, như bởi hook: các file mới trở lại như trước.
         if (fresh.length) await gitBytes(root, ['--literal-pathspecs', 'reset', '-q', ...from], fresh).catch(() => {});
         throw cause;
      }
   });
   return about;
}
