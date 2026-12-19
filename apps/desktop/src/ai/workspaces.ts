// Repos and their worktrees, after Orca (src/main/ipc/repos, src/main/ipc/worktrees): adding a repo,
// listing the worktrees git knows with the ones shown and hidden, creating and removing worktrees.
// VI: Repo và worktree của nó, theo Orca: thêm repo, liệt kê worktree git biết cùng các worktree hiện và
// VI: ẩn, tạo và xoá worktree.
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { lstat, mkdir, realpath, rm } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import {
   addWorktree,
   branchExists,
   commonDir,
   defaultBaseRef,
   deleteBranchIfMerged,
   git,
   githubOwner,
   adminDirOf,
   fetchedDefault,
   hasChanges,
   isValidBranchName,
   keptContent,
   listWorktrees,
   mergedHead,
   Problem,
   repoRoot,
   sameFile,
   unsavedWork,
   userName,
} from './git';
import { removeWorktreeFolder } from './remove-folder';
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

   // origin's default branch and its pinned commit (git.ts `fetchedDefault`). The sidebar's mark may reuse a
   // result up to FETCH_EVERY old; a removal always fetches again and gets nothing when that fetch fails.
   // VI: Nhánh mặc định của origin và commit được ghim của nó (`fetchedDefault` trong git.ts). Dấu ở sidebar được dùng
   // VI: lại kết quả cũ tối đa FETCH_EVERY; việc xoá luôn fetch lại và không có gì khi lần fetch đó thất bại.
   private async originDefault(repo: Repo, fresh: boolean) {
      if (repo.kind !== 'git') return undefined;
      const cached = this.defaults.get(repo.id);
      if (!fresh && cached && Date.now() - cached.at < FETCH_EVERY) return cached.base;
      const base = await fetchedDefault(repo.path);
      this.defaults.set(repo.id, { at: Date.now(), base });
      return base;
   }

   // Proves a worktree folder is the linked checkout git registered at exactly this path: a real directory
   // (not a link or junction), whose own `.git` leads to the admin record under this repo's common folder,
   // which points back at it. `strict`, for the merged cleanup, also wants it made by Flowie and canonically
   // inside the canonical workspaces folder, so a redirected ancestor fails. Answers the admin folder.
   // VI: Chứng minh thư mục worktree đúng là bản checkout liên kết mà git đăng ký tại chính đường dẫn này: thư mục thật
   // VI: (không phải liên kết hay junction), có `.git` dẫn tới bản ghi quản trị trong thư mục chung của repo này, và bản ghi
   // VI: đó trỏ ngược về nó. `strict`, cho việc dọn worktree đã merge, còn yêu cầu worktree do Flowie tạo và nằm (theo
   // VI: đường dẫn chuẩn) trong thư mục workspaces chuẩn, để tổ tiên bị chuyển hướng không qua được. Trả về thư mục quản trị.
   private async identity(repo: Repo, worktree: { id: string; path: string }, strict: boolean) {
      const refuse = () =>
         new Problem(
            'Thư mục này không phải đúng worktree git đã đăng ký; không xoá.',
            'This folder is not the worktree git registered there; it was not deleted.'
         );
      const { path } = worktree;
      const stat = await lstat(path).catch(() => undefined);
      if (!stat?.isDirectory() || stat.isSymbolicLink()) throw refuse();
      const admin = await adminDirOf(repo.path, path);
      const own = await git(path, 'rev-parse', '--absolute-git-dir').catch(() => '');
      if (!admin || !own || !sameFile(own, admin)) throw refuse();
      if (strict) {
         const root = await realpath(this.store.get().settings.workspaceDir).catch(() => '');
         const real = await realpath(path).catch(() => '');
         const below = root && real && !sameFile(real, root) && sameFile(real.slice(0, root.length), root);
         if (!below || !'\\/'.includes(real[root.length]) || !this.meta(worktree.id).flowieCreatedAt) {
            throw refuse();
         }
      }
      return admin;
   }

   // The merged cleanup's rule for one worktree, apart from workers (the daemon's to say): listed, made by
   // Flowie inside the workspaces folder, not main, not locked, its identity proven, HEAD and branch tip in
   // origin's freshly fetched default branch (`mergedHead`), and nothing `keptContent` would lose. Answers
   // the HEAD it verified and the pinned base, or undefined: when in doubt, not merged.
   // VI: Quy tắc dọn worktree đã merge cho một worktree, trừ phần worker (do daemon trả lời): được liệt kê, do Flowie tạo
   // VI: trong thư mục workspaces, không phải worktree chính, không bị khoá, đã chứng minh đúng danh tính, HEAD và đầu nhánh
   // VI: nằm trong nhánh mặc định vừa fetch của origin (`mergedHead`), và không có gì `keptContent` sẽ làm mất. Trả về HEAD
   // VI: đã xác minh và commit gốc được ghim, hoặc undefined: khi nghi ngờ thì không tính là đã merge.
   private async mergedState(repo: Repo, worktree: Worktree, fresh: boolean) {
      if (worktree.isMainWorktree || worktree.discovered || worktree.locked || worktree.prunable) return undefined;
      try {
         await this.identity(repo, worktree, true);
         const base = await this.originDefault(repo, fresh);
         const head = base && (await mergedHead(worktree.path, base.commit, worktree.branch));
         if (!base || !head || (await keptContent(worktree.path)).length) return undefined;
         return { head, base: base.commit };
      } catch {
         return undefined;
      }
   }

   async merged(): Promise<Worktree[]> {
      const listings = await this.list();
      const found = await Promise.all(
         listings.map(async ({ repo, worktrees }) => {
            const merged = await Promise.all(worktrees.map((one) => this.mergedState(repo, one, false)));
            return worktrees.filter((_, at) => merged[at]);
         })
      );
      return found.flat();
   }

   // Checked with a fresh fetch, before a cleanup stops anything. VI: Kiểm tra với lần fetch mới, trước khi dọn dừng bất cứ gì.
   async isMerged(id: string) {
      const listing = (await this.list()).find(({ worktrees }) => worktrees.some((one) => one.id === id));
      const worktree = listing?.worktrees.find((one) => one.id === id);
      return !!listing && !!worktree && !!(await this.mergedState(listing.repo, worktree, true));
   }

   // Removes a worktree. The main checkout never goes; the path must be exactly the one git registered and
   // pass `identity` (`merged` adds the strict part and the whole merged rule, with a fresh fetch). Without
   // `force`, a lock or changed or untracked files refuse. The folder is deleted by `removeWorktreeFolder`,
   // which moves it aside and runs the same checks again there (same HEAD for `merged`) before deleting;
   // git's record is removed last, by deleting the admin folder `identity` proved, never by a git command
   // on a path that could have been made again meanwhile. A registration whose folder is gone is only
   // forgotten; a folder standing at such a registration is never deleted. `spare` names processes inside
   // that must not be stopped (the session daemon). Unmerged branches are kept and said so.
   // VI: Xoá một worktree. Bản checkout chính không bao giờ bị xoá; đường dẫn phải đúng là đường dẫn git đã đăng ký và qua
   // VI: `identity` (`merged` thêm phần nghiêm ngặt và toàn bộ quy tắc đã merge, với lần fetch mới). Không có `force` thì khoá
   // VI: hoặc file đã đổi hay chưa theo dõi sẽ từ chối. Thư mục được xoá bởi `removeWorktreeFolder`, hàm này dời nó sang bên
   // VI: và chạy lại cùng các kiểm tra ở đó (cùng HEAD với `merged`) trước khi xoá; bản ghi của git bị xoá sau cùng, bằng
   // VI: cách xoá thư mục quản trị mà `identity` đã chứng minh, không bao giờ bằng lệnh git trên một đường dẫn có thể vừa
   // VI: được tạo lại. Đăng ký mà thư mục đã mất thì chỉ bị quên; thư mục nằm ở đăng ký như vậy không bao giờ bị xoá.
   // VI: `spare` là các tiến trình bên trong không được dừng (daemon phiên). Nhánh chưa merge được giữ lại và báo ra.
   async remove(id: string, force: boolean, { merged = false, spare = [] }: { merged?: boolean; spare?: number[] } = {}) {
      const { repo, path, found } = await this.find(id);
      if (found?.isMainWorktree) {
         throw new Problem(
            'Không xoá được worktree chính.',
            'The main worktree cannot be removed.'
         );
      }
      if (found?.prunable || (found && !existsSync(path))) {
         if (existsSync(path) || merged) {
            throw new Problem(
               'Thư mục ở đường dẫn này không còn là worktree đã đăng ký; không xoá.',
               'The folder at this path is no longer the registered worktree; it was not deleted.'
            );
         }
         const admin = await adminDirOf(repo.path, path);
         if (admin) await rm(admin, { recursive: true, force: true });
      } else if (found) {
         if (!force && found.locked) {
            throw new Problem('Worktree đang bị khoá; không xoá.', 'The worktree is locked; it was not deleted.');
         }
         const worktree = (await this.list())
            .flatMap(({ worktrees }) => worktrees)
            .find((one) => one.id === id);
         const verified = merged && worktree ? await this.mergedState(repo, worktree, true) : undefined;
         if (merged && !verified) {
            throw new Problem(
               'Worktree này không còn đã merge và sạch; không xoá.',
               'This worktree is no longer merged and clean; it was not deleted.'
            );
         }
         const admin = await this.identity(repo, { id, path }, merged);
         const unchanged = async (at: string) => {
            if (!sameFile(await git(at, 'rev-parse', '--absolute-git-dir'), admin)) throw new Error('moved');
            if (verified) {
               const head = await mergedHead(at, verified.base, found.branch);
               if (head !== verified.head || (await keptContent(at)).length) throw new Error('changed');
            } else if (!force && (await hasChanges(at))) {
               throw new Error('changed');
            }
         };
         await unchanged(path).catch(() => {
            throw new Problem(
               'Worktree có file chưa commit hay chưa theo dõi (untracked), hoặc vừa thay đổi; không xoá.',
               'The worktree has uncommitted or untracked files, or just changed; it was not deleted.'
            );
         });
         await removeWorktreeFolder(path, {
            spare,
            recheck: (moved) =>
               unchanged(moved).catch(() => {
                  throw new Problem(
                     'Worktree vừa thay đổi trong lúc xoá; đã để nguyên.',
                     'The worktree changed while it was being deleted; it was left as it was.'
                  );
               }),
         });
         await rm(admin, { recursive: true, force: true });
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
