// The merge of a job on this computer, for a project on neither GitHub nor Azure DevOps (DTD-2460). Only the person's press gets here. The merge
// commit is made beside the folder, so a conflict is known before any file is touched; the folder then goes to it in one step, and is put
// back as it was when that step breaks off. Nothing is pushed.
// VI: Việc gộp một việc ngay trên máy này, cho dự án không có GitHub hay Azure DevOps (DTD-2460). Chỉ lần bấm của người dùng mới tới được đây.
// VI: Commit gộp được tạo ngoài thư mục, nên biết có xung đột trước khi đụng tới file nào; sau đó thư mục chuyển sang commit ấy trong một bước, và
// VI: được trả về như cũ khi bước đó hỏng giữa chừng. Không đẩy gì đi đâu.
import { existsSync } from 'node:fs';
import { rm, rmdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { clashesOf, git, gitBytes, gitWork, Problem } from './git';

const no = (vi: string, en: string) => new Problem(`Chưa gộp gì. ${vi}`, `Nothing was merged. ${en}`);
const some = (files: string[]) => files.slice(0, 3).join(', ') + (files.length > 3 ? '…' : '');
// Changes and new files, staged or not, whatever the person's own settings hide. VI: Thay đổi và file mới, đã stage hay chưa, bất kể cài đặt của người dùng ẩn gì.
const dirty = async (folder: string) => (await git(folder, '-c', 'status.renames=false', 'status', '--porcelain', '-z', '--untracked-files=all')).split('\0').filter(Boolean).map((line) => line.slice(3));

// `main`: the branch the work goes into, which has to be the one the folder is on. Gives the commit the branch is at then.
// VI: `main`: nhánh sẽ nhận phần việc, và thư mục phải đang ở đúng nhánh đó. Trả về commit của nhánh sau khi gộp.
export const mergeHere = (folder: string, main: string, commit: string, message: string) =>
   merge(folder, main, commit, message).catch((cause: unknown) => {
      const said = String((cause as Error).message ?? cause).slice(0, 600);
      throw cause instanceof Problem ? cause : no(`Git báo: ${said}`, `Git said: ${said}`);
   });
async function merge(folder: string, main: string, commit: string, message: string): Promise<string> {
   const read = (...args: string[]) => git(folder, ...args).then((text) => text.trim());
   const known = (name: string) => read('rev-parse', '--verify', '--quiet', `${name}^{commit}`).catch(() => '');
   const on = await read('symbolic-ref', '--quiet', '--short', 'HEAD').catch(() => '');
   if (!on) throw no('Thư mục của dự án không ở nhánh nào, có thể đang rebase dở. Hãy kết thúc việc đó rồi bấm lại.', 'The folder of the project is on no branch, perhaps in the middle of a rebase. Finish that, then press again.');
   if (on !== main) throw no(`Thư mục của dự án đang ở nhánh ${on}. Hãy chuyển sang ${main} rồi bấm lại.`, `The folder of the project is on the branch ${on}. Switch to ${main}, then press again.`);
   for (const open of ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD']) if (await known(open)) throw no('Thư mục của dự án còn một lần gộp dở dang. Hãy kết thúc hoặc huỷ nó rồi bấm lại.', 'A merge is still open in the folder of the project. Finish it or give it up, then press again.');
   const changed = await dirty(folder);
   if (changed.length) throw no(`Thư mục của dự án có thay đổi chưa commit: ${some(changed)}. Hãy commit hoặc cất đi rồi bấm lại.`, `The folder of the project has changes that are not committed: ${some(changed)}. Commit them or put them away, then press again.`);

   const [before, work] = [await known('HEAD'), await known(commit)];
   if (!before || !work) throw no('Không còn thấy commit của việc này.', 'The commit of this job is no longer there.');
   const within = (one: string, other: string) => git(folder, 'merge-base', '--is-ancestor', one, other).then(() => true, () => false);
   if (await within(work, before)) return before;
   let tree = `${work}^{tree}`;
   if (!(await within(before, work))) {
      const clash = await clashesOf(folder, before, work);
      if (!clash) throw no(`${main} đã có commit khác, và git trên máy này không xem trước được xung đột. Hãy cập nhật Git lên 2.38 trở lên.`, `${main} has other commits since, and the git of this computer cannot look for conflicts beforehand. Update Git to 2.38 or later.`);
      if (clash.length) throw no(`${main} đã đổi cùng chỗ với việc này ở ${some(clash)}. Hãy nhờ PM làm lại trên ${main} mới nhất, hoặc tự gộp nhánh.`, `${main} changed the same lines as this job in ${some(clash)}. Ask the PM to do it again on the newest ${main}, or merge the branch yourself.`);
      tree = await read('merge-tree', '--write-tree', before, work);
   }
   // shortcut: the commit is not signed and runs no commit hook, as the work went through those on its own branch; use `git commit` when a project asks for it.
   // VI: shortcut: commit này không ký và không chạy hook commit, vì phần việc đã qua các hook đó trên nhánh của nó; khi có dự án cần thì dùng `git commit`.
   const merged = await read('commit-tree', tree, '-p', before, '-p', work, '-m', message);

   const files = await between(folder, before, merged);
   const added = files.filter(({ how }) => how === 'A').map(({ file }) => file);
   // A file git ignores here would be written over. One that only changes the case of its name is the same file on Windows and macOS.
   // VI: File mà git đang bỏ qua ở đây sẽ bị ghi đè. File chỉ đổi chữ hoa chữ thường trong tên thì trên Windows và macOS vẫn là một file.
   const gone = files.filter(({ how }) => how === 'D').map(({ file }) => file.toLowerCase());
   const there = added.filter((file) => existsSync(join(folder, file)) && !gone.includes(file.toLowerCase()));
   if (there.length) throw no(`Thư mục của dự án đã có sẵn ${some(there)}, không nằm trong git, và lần gộp sẽ ghi đè lên. Hãy dời hoặc đổi tên rồi bấm lại.`, `The folder of the project already has ${some(there)}, which is not in git and would be written over. Move or rename it, then press again.`);
   const fresh = [...new Set(added.flatMap(parents))].filter((one) => !existsSync(join(folder, one)));

   const ran = await gitWork(folder, ['merge', '--ff-only', '--no-overwrite-ignore', merged]);
   // A hook that fails after the folder went over changes nothing about it. VI: Hook hỏng sau khi thư mục đã chuyển xong thì không thay đổi kết quả.
   if ((await known('HEAD')) === merged) return merged;
   const left = await undo(folder, before, files, fresh).catch((cause: unknown) => String((cause as Error).message ?? cause));
   const why = ran.said.slice(-600) || 'git merge';
   if (left) throw no(`Thư mục của dự án còn khác trước ở: ${left}. Hãy xem các file đó. Git báo: ${why}`, `The folder of the project still differs in: ${left}. Look at those files. Git said: ${why}`);
   throw no(`Thư mục của dự án vẫn như trước. Git báo: ${why}`, `The folder of the project is as it was. Git said: ${why}`);
}

type Change = { file: string; how: string; blob: string };
async function between(folder: string, one: string, other: string): Promise<Change[]> {
   const parts = (await git(folder, 'diff', '--raw', '--no-renames', '--no-abbrev', '-z', one, other)).split('\0').filter(Boolean);
   return parts.flatMap((head, at) => (at % 2 ? [] : [{ file: parts[at + 1]!, how: head.split(' ')[4]!, blob: head.split(' ')[3]! }]));
}

function parents(file: string): string[] {
   const up = dirname(file);
   return up === '.' ? [] : [up, ...parents(up)];
}

// Puts back what the merge wrote before it broke off: a file that is missing, or that holds just what the merge brings. Anything else in the folder
// was written by the person meanwhile, which may be why git refused, and is left alone. Says what still differs.
// VI: Trả lại những gì lần gộp đã kịp ghi: file bị mất, hoặc file đang chứa đúng nội dung mà lần gộp mang tới. Mọi thứ khác trong thư mục là do người
// VI: dùng vừa ghi, cũng có thể vì thế mà git từ chối, nên được giữ nguyên. Trả về những gì vẫn còn khác.
async function undo(folder: string, before: string, files: Change[], fresh: string[]) {
   const now = new Set(await dirty(folder));
   if (!now.size) return '';
   const inDisk = files.filter(({ file }) => existsSync(join(folder, file)));
   const hashes = inDisk.length ? (await gitBytes(folder, ['hash-object', '--stdin-paths'], Buffer.from(inDisk.map(({ file }) => `${file}\n`).join('')))).toString().split('\n') : [];
   const ours = new Set(inDisk.filter(({ blob }, at) => hashes[at] === blob).map(({ file }) => file));
   for (const { file, how } of files) if (how === 'A' && ours.has(file)) await rm(join(folder, file), { force: true });
   const old = files.filter(({ file, how }) => how !== 'A' && now.has(file) && (ours.has(file) || !existsSync(join(folder, file)))).map(({ file }) => file);
   if (old.length) await gitBytes(folder, ['--literal-pathspecs', 'checkout', '--quiet', '--force', '--pathspec-from-file=-', '--pathspec-file-nul', before, '--'], Buffer.from(`${old.join('\0')}\0`));
   for (const one of fresh.toSorted((a, b) => b.length - a.length)) await rmdir(join(folder, one)).catch(() => {});
   return some(await dirty(folder));
}
