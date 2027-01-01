// The commits of a repository and what one of them changed (DTD-2012), and fetching and pulling.
// VI: Các commit của một repository và nội dung một commit thay đổi (DTD-2012), cùng fetch và pull.
import { createHash } from 'node:crypto';
import { git, gitBytes, isValidBranchName, Problem } from './git';
import type { Branches, Commit, CommitDetails, CommitRef, History } from './types';

// The person's own branches first. VI: Nhánh của người dùng đứng trước.
const ORDER: CommitRef['kind'][] = ['head', 'branch', 'tag', 'remote'];
const refOf = (name: string): CommitRef | undefined => {
   const current = name.startsWith('HEAD -> ');
   const full = name.replace(/^HEAD -> |^tag: /, '');
   if (full === 'HEAD') return { name: 'HEAD', kind: 'head' };
   if (full.startsWith('refs/heads/')) return { name: full.slice(11), kind: current ? 'head' : 'branch' };
   if (full.startsWith('refs/tags/')) return { name: full.slice(10), kind: 'tag' };
   if (full.startsWith('refs/remotes/') && !full.endsWith('/HEAD')) return { name: full.slice(13), kind: 'remote' };
   return undefined;
};

// Branches, remote branches, tags and HEAD, in the order `git log --graph` uses. With `known`, the version read last, the
// commits are left out while nothing changed.
// VI: Nhánh, nhánh remote, tag và HEAD, theo thứ tự của `git log --graph`. Với `known`, phiên bản đọc lần trước, thì khi chưa
// VI: có gì đổi sẽ không trả commit.
// `from` is where the commits are read from besides HEAD. VI: `from` là nơi đọc commit ngoài HEAD.
export async function history(root: string, most: number, known?: string, from = ['--branches', '--remotes', '--tags']): Promise<History> {
   const born = await git(root, 'rev-parse', '--verify', '-q', 'HEAD').then(() => ['HEAD'], () => []);
   if (!from.length && !born.length) return { version: '', commits: [] };
   const out = await gitBytes(root, [
      'log', '--topo-order', '--decorate=full', '-z', '--format=%H%x1f%P%x1f%aN%x1f%at%x1f%D%x1f%s', '-n', String(most + 1),
      ...from, ...born,
   ]).catch((cause) => {
      if (!born.length) return Buffer.alloc(0);
      throw cause;
   });
   const version = createHash('sha256').update(out).digest('hex');
   if (version === known) return { version };
   const commits = out.toString('utf8').split('\0').filter(Boolean).map((one): Commit => {
      const [hash, parents, author, at, refs, ...subject] = one.split('\x1f');
      return {
         hash,
         parents: parents.split(' ').filter(Boolean),
         author,
         at: Number(at) * 1000,
         refs: refs.split(', ').filter(Boolean).flatMap((ref) => refOf(ref) ?? []).sort((one, other) => ORDER.indexOf(one.kind) - ORDER.indexOf(other.kind)),
         subject: subject.join('\x1f'),
      };
   });
   return { version, commits: commits.slice(0, most), more: commits.length > most };
}

const checked = (hash: string) => {
   if (!/^[\da-f]{7,64}$/.test(hash)) throw new Problem('Commit không hợp lệ.', 'Not a commit.');
   return hash;
};
// A merge is shown against its first parent: what it brought in. VI: Commit merge hiện so với cha đầu tiên: những gì nó mang vào.
const SHOW = ['show', '-m', '--first-parent', '--format=', '--no-ext-diff', '--no-color', '-M'];

export async function commitDetails(root: string, hash: string): Promise<CommitDetails> {
   const [about, names, counts] = await Promise.all([
      gitBytes(root, ['log', '-1', '--format=%H%x1f%P%x1f%aN%x1f%aE%x1f%at%x1f%B', checked(hash), '--']),
      gitBytes(root, [...SHOW, '--name-status', '-z', hash, '--']),
      gitBytes(root, [...SHOW, '--numstat', '-z', hash, '--']),
   ]);
   const [full, parents, author, email, at, ...message] = about.toString('utf8').split('\x1f');
   return { hash: full, parents: parents.split(' ').filter(Boolean), author, email, at: Number(at) * 1000, message: message.join('\x1f').trim(), files: changedFiles(names.toString('utf8'), counts.toString('utf8')) };
}

// The files of a change, from `--name-status -z` and `--numstat -z` of one and the same diff. VI: Các file của một thay đổi, từ `--name-status -z` và `--numstat -z` của cùng một diff.
export function changedFiles(names: string, counts: string) {
   const status = names.split('\0').filter(Boolean);
   const files: CommitDetails['files'] = [];
   for (let index = 0; index < status.length; ) {
      const letter = status[index++][0];
      const from = letter === 'R' || letter === 'C' ? status[index++] : undefined;
      files.push({ status: letter, path: status[index++], ...(from && { from }), added: 0, removed: 0 });
   }
   // "added TAB removed TAB path", or an empty path followed by the old and the new one. VI: "thêm TAB bớt TAB đường dẫn", hoặc đường dẫn trống rồi tới tên cũ và tên mới.
   const byPath = new Map(files.map((file) => [file.path, file]));
   const stats = counts.split('\0');
   for (let index = 0; index < stats.length; index++) {
      const [added, removed, ...name] = stats[index].split('\t');
      if (removed === undefined) continue;
      let path = name.join('\t');
      if (!path) path = stats[(index += 2)];
      const file = byPath.get(path);
      if (file) Object.assign(file, { added: Number(added) || 0, removed: Number(removed) || 0 });
   }
   return files;
}

export const commitDiff = async (root: string, hash: string, path: string, from?: string) =>
   (await gitBytes(root, ['--literal-pathspecs', ...SHOW, checked(hash), '--', ...(from ? [from] : []), path])).toString('utf8');

export const fetchAll = (root: string) => git(root, 'fetch');

// The branches of the repository, the one worked on last first. `base` is where new work starts, and `main` its local name.
// VI: Các nhánh của repository, nhánh làm gần nhất đứng trước. `base` là nơi việc mới bắt đầu, và `main` là tên ở máy của nó.
export async function branchesOf(root: string, base: string): Promise<Branches> {
   const [names, remote] = await Promise.all([
      git(root, 'for-each-ref', '--sort=-committerdate', '--format=%(refname)', 'refs/heads'),
      git(root, 'rev-parse', '--verify', '--quiet', `refs/remotes/${base}`).then(() => true, () => false),
   ]);
   return { base, main: remote ? base.slice(base.indexOf('/') + 1) : base, names: names.split('\n').filter(Boolean).map((name) => name.slice(11)) };
}

// Puts another branch in this folder: the main one at its newest, any other as it is, or a new one from the newest `base`.
// With changes not committed nothing happens, so none of them lands on a branch it was not made for.
// VI: Đưa nhánh khác vào thư mục này: nhánh chính ở bản mới nhất, nhánh khác giữ nguyên như đang có, hoặc nhánh mới từ `base` mới
// VI: nhất. Còn thay đổi chưa commit thì không làm gì, để không thay đổi nào rơi vào nhánh không phải của nó.
export async function switchBranch(root: string, name: string, base: string, create: boolean) {
   if (!(await isValidBranchName(name, root))) throw new Problem(`Tên nhánh không hợp lệ: ${name}`, `Not a valid branch name: ${name}`);
   const changed = (await git(root, 'status', '--porcelain', '--untracked-files=no')).split('\n').filter(Boolean).length;
   if (changed) {
      throw new Problem(
         `Còn ${changed} file chưa commit. Hãy commit hoặc bỏ thay đổi rồi chuyển nhánh.`,
         `${changed} ${changed === 1 ? 'file is' : 'files are'} not committed. Commit or discard the changes, then switch.`
      );
   }
   const { main } = await branchesOf(root, base);
   if (create) {
      if (main !== base) await git(root, 'fetch');
      await git(root, 'switch', '--no-track', '-c', name, base);
      return;
   }
   await git(root, 'switch', name);
   if (name === main && main !== base) await pull(root);
}

// Only forward: a branch that moved on both sides is left for the person or an agent to merge.
// VI: Chỉ tiến tới: nhánh đã đổi ở cả hai phía thì để người dùng hoặc agent tự merge.
export async function pull(root: string) {
   await git(root, 'rev-parse', '--abbrev-ref', '@{upstream}').catch(() => {
      throw new Problem('Nhánh này chưa có nhánh trên remote để pull.', 'This branch has no remote branch to pull from.');
   });
   await git(root, 'fetch');
   const [behind, ahead] = (await git(root, 'rev-list', '--left-right', '--count', '@{upstream}...HEAD')).split(/\s+/).map(Number);
   if (!behind) return;
   if (ahead) {
      throw new Problem(
         `Nhánh có ${ahead} commit chưa push và ${behind} commit mới trên remote, nên không pull thẳng được. Hãy merge hoặc rebase trong terminal, hoặc nhờ agent.`,
         `The branch has ${ahead} commits not pushed and ${behind} new ones on the remote, so it cannot be fast-forwarded. Merge or rebase in a terminal, or ask an agent.`
      );
   }
   await git(root, 'merge', '--ff-only', '@{upstream}');
}
