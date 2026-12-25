// Undoing the last git operation done from the app in a worktree (DTD-2012): what git and the files were before is kept, and
// put back only while they are still what the operation left, so nothing done since is ever lost.
// VI: Hoàn tác thao tác git gần nhất làm từ app trong một worktree (DTD-2012): trạng thái git và file trước đó được giữ, và chỉ
// VI: trả lại khi chúng vẫn đúng như thao tác để lại, nên không bao giờ mất việc làm sau đó.
import { chmod, lstat, mkdir, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { git, gitBytes, Problem } from './git';
import { writeWhole } from './whole-file';
import type { Undoable } from './types';

type Shot = { head: string; index: string; files: Map<string, { blob: string; mode: number } | undefined> };
type Kept = Undoable & { before: Shot; after: Shot };
// shortcut: one step per worktree, for this run of the app; keep a list when someone needs to go back further.
const last = new Map<string, Kept>();

// The state, or undefined where it cannot be put back: a merge in progress, or something other than a plain file.
// VI: Trạng thái, hoặc undefined khi không trả lại được: đang merge dở, hoặc không phải file thường.
async function shotOf(root: string, files: string[]): Promise<Shot | undefined> {
   try {
      const [head, index] = await Promise.all([git(root, 'rev-parse', '--verify', '-q', 'HEAD').catch(() => ''), git(root, 'write-tree')]);
      const kept: Shot['files'] = new Map();
      const there: [string, number][] = [];
      for (const file of files) {
         const about = await lstat(join(root, file)).catch(() => undefined);
         if (about && !about.isFile()) return undefined;
         kept.set(file, undefined);
         if (about) there.push([file, about.mode]);
      }
      if (there.length) {
         const blobs = (await gitBytes(root, ['hash-object', '-w', '--no-filters', '--stdin-paths'], Buffer.from(there.map(([file]) => `${file}\n`).join('')))).toString().split('\n');
         there.forEach(([file, mode], index) => kept.set(file, { blob: blobs[index], mode }));
      }
      return { head, index, files: kept };
   } catch {
      return undefined;
   }
}

const same = (one: Shot, other: Shot) =>
   one.head === other.head && one.index === other.index && [...one.files].every(([file, kept]) => kept?.blob === other.files.get(file)?.blob);

export async function undoable<Result>(root: string, about: Undoable, files: string[], work: () => Promise<Result>) {
   const before = await shotOf(root, files);
   last.delete(root);
   const result = await work();
   const after = before && (await shotOf(root, files));
   if (before && after && !same(before, after)) last.set(root, { ...about, before, after });
   return result;
}

export const undoOf = (root: string): Undoable | undefined => {
   const kept = last.get(root);
   return kept && { kind: kept.kind, what: kept.what };
};

// `said` is what the person was told would be undone: another operation done since is not undone in its place.
// VI: `said` là điều người dùng đã được báo sẽ hoàn tác: thao tác khác làm sau đó thì không bị hoàn tác thay.
export async function undoLast(root: string, said: { kind: unknown; what: unknown }) {
   const kept = last.get(root);
   if (!kept || kept.kind !== said.kind || kept.what !== said.what) throw new Problem('Không có gì để hoàn tác.', 'There is nothing to undo.');
   const { before, after } = kept;
   const now = await shotOf(root, [...after.files.keys()]);
   if (!now || !same(now, after)) {
      last.delete(root);
      throw new Problem('Đã có thay đổi khác sau thao tác đó, nên không hoàn tác nữa. Chưa đổi gì.', 'Something else changed since then, so it is no longer undone. Nothing was changed.');
   }
   if (kept.kind === 'commit') {
      if (await git(root, 'branch', '-r', '--contains', after.head)) {
         throw new Problem('Commit này đã được push, nên không hoàn tác ở đây.', 'This commit has been pushed, so it is not undone here.');
      }
      if (before.head) await git(root, 'update-ref', '-m', 'flowie: undo commit', 'HEAD', before.head, after.head);
      else await git(root, 'update-ref', '-d', 'HEAD', after.head);
   } else if (kept.kind === 'pull') await git(root, 'reset', '--keep', before.head);
   if (before.index !== after.index && kept.kind !== 'pull') {
      await git(root, 'read-tree', before.index);
      await git(root, 'update-index', '-q', '--refresh').catch(() => {});
   }
   for (const [file, was] of before.files) {
      const full = join(root, file);
      if (was?.blob === after.files.get(file)?.blob) continue;
      if (!was) await rm(full, { force: true });
      else {
         await mkdir(dirname(full), { recursive: true });
         writeWhole(full, await gitBytes(root, ['cat-file', 'blob', was.blob]));
         await chmod(full, was.mode);
      }
   }
   last.delete(root);
}
