// Undoing the last git operation done from the app in a worktree (DTD-2012): what git and the files were before is kept, and
// put back only while they are still what the operation left, so nothing done since is ever lost.
// VI: Hoàn tác thao tác git gần nhất làm từ app trong một worktree (DTD-2012): trạng thái git và file trước đó được giữ, và chỉ
// VI: trả lại khi chúng vẫn đúng như thao tác để lại, nên không bao giờ mất việc làm sau đó.
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { isFile, modesOf, remove, setMode } from './disk';
import { git, gitBytes, gitPaths, Problem } from './git';
import { writeWhole } from './whole-file';
import type { Undoable } from './types';
import { linuxOf } from './wsl';

type Shot = { head: string; index: string; files: Map<string, { blob: string; mode: number } | undefined> };
type Kept = Undoable & { before: Shot; after: Shot };
// shortcut: one step per worktree, for this run of the app; keep a list when someone needs to go back further.
const last = new Map<string, Kept>();

// The state, or undefined where it cannot be put back: a merge in progress, or something other than a plain file.
// VI: Trạng thái, hoặc undefined khi không trả lại được: đang merge dở, hoặc không phải file thường.
async function shotOf(root: string, files: string[]): Promise<Shot | undefined> {
   // Names Linux allows and Windows cannot write: such a file could not be put back. VI: Tên mà Linux cho phép nhưng Windows không ghi được: file như vậy không trả lại được.
   if (linuxOf(root) && files.some((file) => /[\\:*?"<>|\x00-\x1f]/.test(file))) return undefined;
   try {
      const [head, index] = await Promise.all([git(root, 'rev-parse', '--verify', '-q', 'HEAD').catch(() => ''), git(root, 'write-tree')]);
      const kept: Shot['files'] = new Map();
      const there = [...(await modesOf(root, files))];
      if (!there.every(([, mode]) => isFile(mode))) return undefined;
      for (const file of files) kept.set(file, undefined);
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

// A commit that ends a merge, a cherry-pick, a revert or a step of a rebase: git forgets what it was in the middle of, and that cannot be put back.
// VI: Commit kết thúc một lần merge, cherry-pick, revert hay một bước rebase: git quên việc đang làm dở, và không trả lại được điều đó.
const endsMore = async (root: string) =>
   (await gitPaths(root, 'MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'rebase-merge', 'rebase-apply', 'sequencer')).some((path) => existsSync(path));

export async function undoable<Result>(root: string, about: Undoable, files: string[], work: () => Promise<Result>) {
   const before = about.kind === 'commit' && (await endsMore(root)) ? undefined : await shotOf(root, files);
   last.delete(root);
   const result = await work();
   const after = before && (await shotOf(root, files));
   if (before && after && !same(before, after)) last.set(root, { ...about, before, after });
   return result;
}

// Not offered once another commit was made elsewhere, as in a terminal. VI: Không mời nữa khi đã có commit khác làm ở nơi khác, như trong terminal.
export const undoOf = async (root: string): Promise<Undoable | undefined> => {
   const kept = last.get(root);
   const head = kept && (await git(root, 'rev-parse', '--verify', '-q', 'HEAD').catch(() => ''));
   return kept?.after.head === head && kept ? { kind: kept.kind, what: kept.what } : undefined;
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
   } else if (kept.kind === 'pull') {
      // Git goes by the time of a file here, so one changed and put back would count as changed. VI: Ở đây Git xét theo giờ của file, nên file sửa rồi trả lại như cũ sẽ bị coi là đã đổi.
      await git(root, 'update-index', '-q', '--refresh').catch(() => {});
      await git(root, 'reset', '--keep', before.head).catch((error: Error) => {
         // Another git at work, as an agent's, is no change of the person's. VI: Git khác đang chạy, như của agent, không phải là thay đổi của người dùng.
         if (error.message.includes('index.lock')) throw error;
         throw new Problem('Chưa hoàn tác lần pull: file bạn đã sửa sau đó cũng là file mà lần pull đã đổi. Commit hoặc cất thay đổi đó đi rồi thử lại. Chưa đổi gì.', 'The pull was not undone: you have since changed a file that it changed too. Commit or put away that change, then try again. Nothing was changed.');
      });
   }
   if (before.index !== after.index && kept.kind !== 'pull') {
      await git(root, 'read-tree', before.index);
      await git(root, 'update-index', '-q', '--refresh').catch(() => {});
   }
   for (const [file, was] of before.files) {
      const full = join(root, file);
      if (was?.blob === after.files.get(file)?.blob) continue;
      if (!was) await remove(root, file);
      else {
         await mkdir(dirname(full), { recursive: true });
         writeWhole(full, await gitBytes(root, ['cat-file', 'blob', was.blob]));
         await setMode(root, file, was.mode);
      }
   }
   last.delete(root);
}
