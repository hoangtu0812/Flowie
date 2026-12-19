// Repos and their worktrees, after Orca (src/main/ipc/repos, src/main/ipc/worktrees): adding a repo,
// listing the worktrees git knows with the ones shown and hidden, creating and removing worktrees.
// VI: Repo và worktree của nó, theo Orca: thêm repo, liệt kê worktree git biết cùng các worktree hiện và
// VI: ẩn, tạo và xoá worktree.
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { lstat, mkdir, realpath } from 'node:fs/promises';
import { basename, dirname, join, resolve, sep } from 'node:path';
import {
   addWorktree,
   branchExists,
   commonDir,
   defaultBaseRef,
   deleteBranchIfMerged,
   git,
   githubOwner,
   fetchedDefault,
   isValidBranchName,
   keptContent,
   listWorktrees,
   mergedHead,
   Problem,
   removeWorktree,
   repoRoot,
   unsavedWork,
   userName,
} from './git';
import { whoHolds } from './holders';
import { branchFor, sanitizeBranchName, sanitizeWorktreeName, suggestName } from './naming';
import type { Store } from './store';
import type {
   CreateWorktreeRequest,
   RemoveCheck,
   Repo,
   RepoListing,
   Worktree,
   WorktreeMeta,
} from './types';

// How often the merged check fetches the default branch of a project again.
// VI: Bao lâu thì kiểm tra đã merge mới fetch lại nhánh mặc định của một dự án.
const FETCH_EVERY = 5 * 60_000;

const BADGES = ['#3b82f6', '#f59e0b', '#10b981', '#ec4899', '#8b5cf6', '#06b6d4', '#ef4444'];

export const worktreeId = (repoId: string, path: string) => `${repoId}::${path}`;
const samePath = (one: string, other: string) =>
   resolve(one).toLowerCase() === resolve(other).toLowerCase();

// Flags every worktree that is neither the main checkout nor made by this app as discovered, and drops
// the ones the person chose to keep hidden. Paths once imported by the old "Show" button are ignored, so
// those worktrees go back behind the discovered row.
// VI: Đánh dấu là tìm thấy mọi worktree không phải bản checkout chính và không do app này tạo, và bỏ các
// VI: worktree người dùng chọn giữ ẩn. Đường dẫn từng được nút "Hiện" cũ đưa vào bị bỏ qua, nên các
// VI: worktree đó quay lại sau dòng worktree tìm thấy.
export function splitFound(all: Worktree[], hiddenPaths: string[] = []): Worktree[] {
   return all.flatMap((worktree) =>
      worktree.isMainWorktree || worktree.flowieCreatedAt
         ? [worktree]
         : hiddenPaths.some((path) => samePath(path, worktree.path))
           ? []
           : [{ ...worktree, discovered: true as const }]
   );
}

// The project a CLI command makes a worktree in: the worktree it ran in, then the one --parent names,
// then the project attached to the bot (by its name or folder). A bot's home belongs to no project, so
// it is the last two that lead a bot's command.
// VI: Dự án mà lệnh CLI tạo worktree trong đó: worktree nơi lệnh chạy, rồi worktree --parent chỉ, rồi dự án
// VI: gắn với bot (theo tên hoặc thư mục). Nhà của bot không thuộc dự án nào, nên với lệnh của bot là hai
// VI: cái sau dẫn đường.
export function originRepo(
   known: Worktree[],
   repos: Repo[],
   { from, parent, project }: { from?: string; parent?: string; project?: string }
): string | undefined {
   for (const id of [from, parent]) {
      const found = id ? known.find((one) => one.id === id) : undefined;
      if (found) return found.repoId;
   }
   const name = project?.trim().toLowerCase();
   if (!name) return undefined;
   return repos.find(
      ({ displayName, path }) => displayName.toLowerCase() === name || samePath(path, name)
   )?.id;
}

export class Workspaces {
   private readonly defaults = new Map<string, { at: number; base?: { ref: string; commit: string } }>();

   constructor(private readonly store: Store) {}

   repos() {
      return this.store.get().repos;
   }

   repo(repoId: string) {
      const found = this.repos().find(({ id }) => id === repoId);
      if (!found) throw new Problem('Dự án này không còn nữa.', 'This project is gone.');
      return found;
   }

   // A folder inside a repo, or a linked worktree of one, leads to that repo; the same repo is never
   // added twice.
   // VI: Thư mục con của repo, hay worktree liên kết của nó, đều dẫn về đúng repo đó; một repo không bao
   // VI: giờ được thêm hai lần.
   async addRepo(folder: string): Promise<Repo> {
      let path = folder;
      let kind: Repo['kind'] = 'folder';
      try {
         const common = await commonDir(folder);
         path = basename(common) === '.git' ? dirname(common) : await repoRoot(folder);
         kind = 'git';
      } catch {
         // Not git: Orca lets a plain folder be a project too. VI: Không phải git: Orca vẫn cho thư mục
         // VI: thường làm dự án.
      }
      const known = this.repos().find((repo) => samePath(repo.path, path));
      if (known) return known;
      const repo: Repo = {
         id: randomUUID(),
         path: path.replaceAll('\\', '/'),
         displayName: basename(path),
         badgeColor: BADGES[this.repos().length % BADGES.length],
         addedAt: Date.now(),
         kind,
      };
      this.store.update((state) => state.repos.push(repo));
      return repo;
   }

   removeRepo(repoId: string) {
      this.store.update((state) => {
         state.repos = state.repos.filter(({ id }) => id !== repoId);
      });
   }

   private meta(id: string): WorktreeMeta {
      return this.store.get().worktreeMeta[id] ?? {};
   }

   updateMeta(id: string, change: Partial<WorktreeMeta>) {
      this.store.update((state) => {
         state.worktreeMeta[id] = { ...state.worktreeMeta[id], ...change };
      });
   }

   // The worktrees git lists. In Orca's rules the main checkout and the ones this app made are shown;
   // the others are flagged discovered, and the ones the person chose to keep hidden are left out.
   // VI: Các worktree git liệt kê. Theo quy tắc của Orca, bản checkout chính và worktree app này tạo được
   // VI: hiện; các worktree khác được đánh dấu là tìm thấy, còn worktree người dùng chọn giữ ẩn thì bỏ ra.
   async list(): Promise<RepoListing[]> {
      return Promise.all(
         this.repos().map(async (repo) => {
            if (repo.kind === 'folder') {
               const id = worktreeId(repo.id, repo.path);
               const main: Worktree = {
                  ...this.meta(id),
                  id,
                  repoId: repo.id,
                  path: repo.path,
                  head: '',
                  branch: '',
                  isMainWorktree: true,
                  name: repo.displayName,
               };
               return { repo, worktrees: existsSync(repo.path) ? [main] : [] };
            }
            try {
               const [listed, origin] = await Promise.all([
                  listWorktrees(repo.path),
                  git(repo.path, 'remote', 'get-url', 'origin').catch(() => ''),
               ]);
               const found = listed.filter(({ isBare }) => !isBare);
               const all = found.map((git): Worktree => {
                  const id = worktreeId(repo.id, git.path);
                  return {
                     ...this.meta(id),
                     ...git,
                     id,
                     repoId: repo.id,
                     name: git.isMainWorktree ? repo.displayName : basename(git.path),
                     parentWorktreeId: this.lineage()[id]?.parentWorktreeId,
                  };
               });
               return {
                  repo,
                  worktrees: splitFound(all, repo.hiddenWorktreePaths).filter(
                     ({ isArchived }) => !isArchived
                  ),
                  githubOwner: githubOwner(origin),
               };
            } catch (error) {
               return { repo, worktrees: [], error: (error as Error).message };
            }
         })
      );
   }

   // "Keep hidden": the worktrees found now stop being listed or counted.
   // VI: "Giữ ẩn": các worktree tìm thấy lúc này không còn được liệt kê hay đếm nữa.
   async hideFound(repoId: string) {
      const repo = this.repo(repoId);
      const paths = (await listWorktrees(repo.path))
         .filter(({ isMainWorktree, isBare }) => !isMainWorktree && !isBare)
         .map(({ path }) => path);
      this.store.update(() => {
         repo.hiddenWorktreePaths = paths;
      });
   }

   // A worker still works in a worktree the person chose to keep hidden: that one path is listed again.
   // The other hidden worktrees stay hidden.
   // VI: Một worker vẫn đang làm trong worktree mà người dùng chọn giữ ẩn: chỉ đường dẫn đó được liệt kê
   // VI: lại. Các worktree ẩn khác vẫn ẩn.
   reveal(worktreeId: string) {
      const [repoId] = worktreeId.split('::');
      const path = worktreeId.slice(repoId.length + 2);
      const repo = this.repo(repoId);
      if (!repo.hiddenWorktreePaths?.some((hidden) => samePath(hidden, path))) return;
      this.store.update(() => {
         repo.hiddenWorktreePaths = repo.hiddenWorktreePaths!.filter((hidden) => !samePath(hidden, path));
      });
   }

   lineage() {
      return this.store.get().worktreeLineageById;
   }

   children(id: string) {
      return Object.values(this.lineage())
         .filter(({ parentWorktreeId }) => parentWorktreeId === id)
         .map(({ worktreeId: child }) => child);
   }

   // Sets or clears a worktree's parent, as Orca's "Set Parent Worktree…". A worktree cannot be its own
   // ancestor, and both must be in the same project.
   // VI: Đặt hoặc bỏ worktree cha, như "Set Parent Worktree…" của Orca. Worktree không thể là tổ tiên của chính
   // VI: nó, và cả hai phải cùng dự án.
   setParent(id: string, parentId: string | null) {
      if (parentId) {
         if (parentId.split('::')[0] !== id.split('::')[0]) {
            throw new Problem(
               'Worktree cha phải cùng dự án.',
               'The parent must be in the same project.'
            );
         }
         for (
            let at: string | undefined = parentId;
            at;
            at = this.lineage()[at]?.parentWorktreeId
         ) {
            if (at === id) {
               throw new Problem(
                  'Không thể đặt worktree con làm cha.',
                  'A worktree cannot be under its own child.'
               );
            }
         }
      }
      this.store.update((state) => {
         if (!parentId) delete state.worktreeLineageById[id];
         else
            state.worktreeLineageById[id] = {
               worktreeId: id,
               parentWorktreeId: parentId,
               origin: 'manual',
               createdAt: Date.now(),
            };
      });
   }

   async suggestName(repoId: string) {
      const repo = this.repo(repoId);
      const used = [
         ...(this.store.get().retiredWorktreeNamesByRepo[repoId] ?? []),
         ...(repo.kind === 'git' ? await listWorktrees(repo.path) : []).map(({ path }) =>
            basename(path)
         ),
      ];
      return suggestName(used);
   }

   async baseRefs(repoId: string) {
      const repo = this.repo(repoId);
      return { default: repo.worktreeBaseRef ?? (await defaultBaseRef(repo.path)) };
   }

   // Orca's creation: a safe name, a branch `<prefix>/<name>` (or one that exists), a folder
   // `<workspaceDir>/<repo>/<name>`, `git worktree add`, then the meta that marks it as made here.
   // VI: Cách Orca tạo: tên an toàn, nhánh `<tiền tố>/<tên>` (hoặc nhánh có sẵn), thư mục
   // VI: `<workspaceDir>/<repo>/<tên>`, `git worktree add`, rồi meta đánh dấu do app này tạo.
   async create(request: CreateWorktreeRequest): Promise<Worktree> {
      const repo = this.repo(request.repoId);
      if (repo.kind !== 'git') {
         throw new Problem(
            'Thư mục không phải git thì không tạo được worktree.',
            'A folder that is not git cannot have worktrees.'
         );
      }
      const { settings } = this.store.get();
      const name = sanitizeWorktreeName(request.name ?? '') || (await this.suggestName(repo.id));
      const existing = request.branchMode === 'existing';
      let branch = request.branch ? sanitizeBranchName(request.branch) : '';
      if (!branch) {
         const prefix =
            settings.branchPrefix === 'none'
               ? ''
               : settings.branchPrefix === 'custom'
                 ? settings.branchPrefixCustom
                 : await userName(repo.path);
         branch = branchFor(name, prefix);
      }
      if (!(await isValidBranchName(branch))) {
         throw new Problem(
            `Tên nhánh không hợp lệ: ${branch}`,
            `Not a valid branch name: ${branch}`
         );
      }
      if (existing && !(await branchExists(repo.path, branch))) {
         throw new Problem(`Chưa có nhánh ${branch}.`, `There is no branch ${branch}.`);
      }
      if (!existing) {
         for (let tier = 2; await branchExists(repo.path, branch); tier += 1) {
            branch = `${branch.replace(/-\d+$/, '')}-${tier}`;
         }
      }
      const root = settings.nestWorkspaces
         ? join(settings.workspaceDir, sanitizeWorktreeName(repo.displayName) || 'repo')
         : settings.workspaceDir;
      let path = join(root, name);
      for (let tier = 2; existsSync(path); tier += 1) path = join(root, `${name}-${tier}`);
      await mkdir(dirname(path), { recursive: true });
      const base = request.baseRef?.trim() || (await this.baseRefs(repo.id)).default;
      await addWorktree(repo.path, path, branch, { existing, base });

      const created = (await listWorktrees(repo.path)).find((one) => samePath(one.path, path));
      if (!created) throw new Error(`git did not list ${path}`);
      const id = worktreeId(repo.id, created.path);
      const now = Date.now();
      this.store.update((state) => {
         state.worktreeMeta[id] = {
            flowieCreatedAt: now,
            createdAt: now,
            lastActivityAt: now,
            baseRef: base,
            createdWithAgent: request.agent ?? undefined,
         };
         if (request.parentWorktreeId) {
            state.worktreeLineageById[id] = {
               worktreeId: id,
               parentWorktreeId: request.parentWorktreeId,
               origin: 'manual',
               createdAt: now,
            };
         }
      });
      return {
         ...this.meta(id),
         ...created,
         id,
         repoId: repo.id,
         name: basename(created.path),
      };
   }

   // The worktree git registered at exactly the id's path. VI: Worktree git đăng ký tại đúng đường dẫn của id.
   private async find(id: string) {
      const [repoId] = id.split('::');
      const repo = this.repo(repoId);
      const path = id.slice(repoId.length + 2);
      const found =
         repo.kind === 'git'
            ? (await listWorktrees(repo.path)).find((one) => one.path === path)
            : undefined;
      return { repo, path, found };
   }

   async checkRemoval(id: string, runningTerminals: number): Promise<RemoveCheck> {
      const { path, found } = await this.find(id);
      const { files, commits } = found ? await unsavedWork(path) : { files: 0, commits: 0 };
      return {
         dirtyFiles: files,
         unpushedCommits: commits,
         locked: !!found?.locked,
         children: this.children(id),
         runningTerminals,
         isMainWorktree: !!found?.isMainWorktree,
      };
   }

   // origin's default branch and its commit (git.ts `fetchedDefault`). The sidebar's mark may reuse a result
   // up to FETCH_EVERY old; a removal always fetches again and gets nothing when that fetch fails.
   // VI: Nhánh mặc định của origin và commit của nó (`fetchedDefault` trong git.ts). Dấu ở sidebar được dùng lại kết quả
   // VI: cũ tối đa FETCH_EVERY; việc xoá luôn fetch lại và không có gì khi lần fetch đó thất bại.
   private async originDefault(repo: Repo, fresh: boolean) {
      if (repo.kind !== 'git') return undefined;
      const cached = this.defaults.get(repo.id);
      if (!fresh && cached && Date.now() - cached.at < FETCH_EVERY) return cached.base;
      const base = await fetchedDefault(repo.path);
      this.defaults.set(repo.id, { at: Date.now(), base });
      return base;
   }

   // The merged cleanup's rule for one worktree, apart from workers and the caller (the daemon's to say):
   // listed, made by Flowie, not main, not locked or prunable; a real directory (not a link or junction)
   // whose canonical path is inside the canonical workspaces folder; HEAD and branch tip in origin's
   // freshly fetched default branch (`mergedHead`); and nothing `keptContent` would lose. When in doubt,
   // not merged. git itself checks changed and untracked files and the lock again when it removes.
   // VI: Quy tắc dọn worktree đã merge cho một worktree, trừ phần worker và người gọi (do daemon trả lời): được liệt kê, do
   // VI: Flowie tạo, không phải worktree chính, không bị khoá hay prunable; là thư mục thật (không phải liên kết hay
   // VI: junction) có đường dẫn chuẩn nằm trong thư mục workspaces chuẩn; HEAD và đầu nhánh nằm trong nhánh mặc định vừa fetch
   // VI: của origin (`mergedHead`); và không có gì `keptContent` sẽ làm mất. Khi nghi ngờ thì không tính là đã merge. Chính
   // VI: git kiểm tra lại file đã đổi, chưa theo dõi và khoá khi nó xoá.
   private async isMergedWorktree(repo: Repo, worktree: Worktree, fresh: boolean) {
      if (worktree.isMainWorktree || worktree.discovered || worktree.locked || worktree.prunable) return false;
      if (!worktree.flowieCreatedAt) return false;
      try {
         const stat = await lstat(worktree.path);
         const root = await realpath(this.store.get().settings.workspaceDir);
         const real = await realpath(worktree.path);
         const key = (path: string) => (process.platform === 'linux' ? path : path.toLowerCase());
         if (!stat.isDirectory() || stat.isSymbolicLink() || !key(real).startsWith(key(root) + sep)) return false;
         const base = await this.originDefault(repo, fresh);
         if (!base || !(await mergedHead(worktree.path, base.commit, worktree.branch))) return false;
         return !(await keptContent(worktree.path)).length;
      } catch {
         return false;
      }
   }

   async merged(): Promise<Worktree[]> {
      const listings = await this.list();
      const found = await Promise.all(
         listings.map(async ({ repo, worktrees }) => {
            const merged = await Promise.all(worktrees.map((one) => this.isMergedWorktree(repo, one, false)));
            return worktrees.filter((_, at) => merged[at]);
         })
      );
      return found.flat();
   }

   // Checked with a fresh fetch, before a cleanup stops anything and again right before git removes it.
   // VI: Kiểm tra với lần fetch mới, trước khi dọn dừng bất cứ gì và lại ngay trước khi git xoá.
   async isMerged(id: string) {
      const listing = (await this.list()).find(({ worktrees }) => worktrees.some((one) => one.id === id));
      const worktree = listing?.worktrees.find((one) => one.id === id);
      return !!listing && !!worktree && this.isMergedWorktree(listing.repo, worktree, true);
   }

   // Removes a worktree with `git worktree remove` (git.ts `removeWorktree`): git checks changed and untracked
   // files and the lock itself and deletes the folder and its own record; Flowie deletes no file and stops no
   // process. The main checkout never goes. `merged` (the cleanup) never forces and checks the whole merged
   // rule again first. On Windows, whatever runs from the folder or holds a file in it refuses the removal
   // before git starts, as git would otherwise delete part of the folder and forget the worktree; the error
   // names it. If git fails anyway, its words are shown with whoever holds the folder. Unmerged branches are
   // kept and said so.
   // VI: Xoá worktree bằng `git worktree remove` (`removeWorktree` trong git.ts): git tự kiểm tra file đã đổi, chưa theo dõi
   // VI: và khoá, rồi xoá thư mục cùng bản ghi của chính nó; Flowie không xoá file nào và không dừng tiến trình nào. Bản
   // VI: checkout chính không bao giờ bị xoá. `merged` (việc dọn) không bao giờ ép và kiểm tra lại toàn bộ quy tắc đã merge
   // VI: trước. Trên Windows, thứ gì chạy từ thư mục hay giữ một file trong đó sẽ chặn việc xoá trước khi git chạy, vì nếu
   // VI: không git sẽ xoá một phần thư mục rồi quên worktree; lỗi nêu tên nó. Nếu git vẫn lỗi, lời của git được hiện cùng
   // VI: thứ đang giữ thư mục. Nhánh chưa merge được giữ lại và báo ra.
   async remove(id: string, force: boolean, { merged = false }: { merged?: boolean } = {}) {
      const { repo, path, found } = await this.find(id);
      if (found?.isMainWorktree) {
         throw new Problem(
            'Không xoá được worktree chính.',
            'The main worktree cannot be removed.'
         );
      }
      if (merged && !(await this.isMerged(id))) {
         throw new Problem(
            'Worktree này không còn đã merge và sạch; không xoá.',
            'This worktree is no longer merged and clean; it was not deleted.'
         );
      }
      if (found) {
         const held = existsSync(path) ? await whoHolds(path) : [];
         if (held.length) {
            throw new Problem(
               `Không xoá ${path}: ${held.join(', ')} đang dùng nó. Hãy đóng chương trình đó rồi xoá lại; worktree vẫn còn nguyên.`,
               `Did not delete ${path}: ${held.join(', ')} is using it. Close it and delete again; the worktree is intact.`
            );
         }
         try {
            await removeWorktree(repo.path, path, force && !merged);
         } catch (error) {
            const holders = existsSync(path) ? await whoHolds(path) : [];
            const who = holders.length ? ` (${holders.join(', ')})` : '';
            throw new Problem(
               `Git không xoá được worktree${who}: ${(error as Error).message}`,
               `Git could not remove the worktree${who}: ${(error as Error).message}`
            );
         }
      }
      const branchKept = found?.branch
         ? !(await deleteBranchIfMerged(repo.path, found.branch))
         : false;
      this.store.update((state) => {
         delete state.worktreeMeta[id];
         delete state.worktreeLineageById[id];
         const retired = (state.retiredWorktreeNamesByRepo[repo.id] ??= []);
         retired.push(basename(path));
      });
      return { branchKept: branchKept ? found!.branch : undefined };
   }
}
