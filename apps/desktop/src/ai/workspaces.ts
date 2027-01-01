// Repos and their worktrees: adding a repo,
// listing the worktrees git knows with the ones shown and hidden, creating and removing worktrees.
// VI: Repo và worktree của nó: thêm repo, liệt kê worktree git biết cùng các worktree hiện và
// VI: ẩn, tạo và xoá worktree.
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { lstat, readFile, realpath, writeFile } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import {
   addWorktree,
   branchExists,
   commonDir,
   defaultBaseRef,
   deleteBranchIfMerged,
   git,
   githubOwner,
   fetchBase,
   fetchedDefault,
   isValidBranchName,
   keptContent,
   listWorktrees,
   mergedHead,
   NoLinux,
   NotOwned,
   Problem,
   reflogInside,
   removeWorktree,
   recordOf,
   repoRoot,
   samePath,
   unsavedWork,
   userName,
} from './git';
import { modesOf, removeEmpty } from './disk';
import { whoHolds } from './holders';
import { branchFor, sanitizeBranchName, sanitizeWorktreeName, suggestName } from './naming';
import { defaultSettings, type Store } from './store';
import { checkedPrepare, Preparations, unchangedCopies } from './prepare';
import { isTaken, worktreeParent, worktreesBeside } from './settings-check';
import { linuxOf } from './wsl';
import { isAsleep, isRunning } from './wsl-program';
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
// How long after a check that failed the same worktree is asked about once more. VI: Sau một lần kiểm bị lỗi bao lâu thì hỏi lại đúng worktree đó một lần.
const MERGED_RETRY_MS = Number(process.env.FLOWIE_MERGED_RETRY_MS) || 3000;
// The kind of failure alone: git's words hold addresses, folders and branches. VI: Chỉ loại lỗi: lời của git có địa chỉ, thư mục và nhánh.
const kindOf = (cause: unknown) => {
   const { message = '', code, cause: under } = cause as { message?: string; code?: unknown; cause?: { code?: unknown } };
   if (/cannot lock ref|\.lock'?: File exists/i.test(message)) return 'REF_LOCKED';
   if (/resolve host|unable to access|could not read from remote|does not appear to be a git repository/i.test(message)) return 'NO_REMOTE';
   return ([code, under?.code].find((one) => typeof one === 'string' && /^[A-Z]+$/.test(one)) as string | undefined) ?? 'GIT_FAILED';
};
// How often, and how far apart, a folder found in use is checked again before a removal is refused.
// VI: Thư mục đang bị dùng được kiểm tra lại bao nhiêu lần, cách nhau bao lâu, trước khi việc xoá bị từ chối.
const HOLDER_RETRIES = 3;
const HOLDER_RETRY_MS = Number(process.env.FLOWIE_HOLDER_RETRY_MS) || 1000;

const BADGES = ['#3b82f6', '#f59e0b', '#10b981', '#ec4899', '#8b5cf6', '#06b6d4', '#ef4444'];

export const worktreeId = (repoId: string, path: string) => `${repoId}::${path}`;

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

// The project a CLI command makes a worktree in: that of the worktree it ran in, then of the one --parent names.
// VI: Dự án mà lệnh CLI tạo worktree trong đó: của worktree nơi lệnh chạy, rồi của worktree --parent chỉ.
export const originRepo = (known: Worktree[], { from, parent }: { from?: string; parent?: string }) =>
   (known.find(({ id }) => id === from) ?? known.find(({ id }) => id === parent))?.repoId;

// As a person says it: origin/main is main. VI: Như cách người ta gọi: origin/main là main.
const shortBase = (base: string) => base.replace(/^origin\//, '');

export class Workspaces {
   private readonly defaults = new Map<string, { at: number; result: Promise<{ base: Awaited<ReturnType<typeof fetchedDefault>>; cause?: unknown }> }>();

   // Told the kind of failure, once for each, when whether a worktree is merged could not be checked.
   // VI: Được báo loại lỗi, mỗi loại một lần, khi không kiểm được một worktree đã merge hay chưa.
   unchecked?: (kind: string) => void;
   private readonly told = new Set<string>();
   private readonly failed = (cause: unknown) => {
      const kind = kindOf(cause);
      if (!this.told.has(kind)) this.unchecked?.(kind);
      this.told.add(kind);
   };

   // Told after a worktree was removed. VI: Được báo sau khi một worktree bị xóa.
   removed?: (id: string) => Promise<unknown>;

   readonly preparing: Preparations;

   constructor(private readonly store: Store) {
      this.preparing = new Preparations(store);
   }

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
   // Whether git knows this folder, by the name its project would have. VI: Git có biết thư mục này không, theo tên mà dự án của nó sẽ mang.
   async gitName(folder: string) {
      const common = await commonDir(folder).catch(() => undefined);
      return common && basename(basename(common) === '.git' ? dirname(common) : await repoRoot(folder).catch(() => folder));
   }

   // `forFlow`: only a Git project with a commit is taken, as a flow makes worktrees and reviews by commit; anything else is refused and not added.
   // VI: `forFlow`: chỉ nhận dự án Git đã có commit, vì quy trình tách worktree và review theo commit; thứ khác bị từ chối và không được thêm.
   async addRepo(folder: string, forFlow = false): Promise<Repo> {
      let path = folder;
      let kind: Repo['kind'] = 'folder';
      try {
         const common = await commonDir(folder);
         path = basename(common) === '.git' ? dirname(common) : await repoRoot(folder);
         kind = 'git';
      } catch (cause) {
         // A repository git will not open yet: as a plain folder it would silently have no git at all.
         // VI: Một repository mà git chưa chịu mở: thêm như thư mục thường thì nó lặng lẽ mất hết phần git.
         if (cause instanceof NotOwned || cause instanceof NoLinux) throw cause;
         // Not git: a plain folder may be a project too. VI: Không phải git: thư mục
         // VI: thường cũng làm dự án được.
      }
      if (forFlow && kind !== 'git')
         throw new Problem(`${basename(path)} không phải dự án Git. Quy trình cần Git để tách worktree và review theo commit.`, `${basename(path)} is not a Git project. A flow needs Git for its worktree and to review by commit.`);
      if (forFlow && !(await git(path, 'rev-parse', '--verify', '-q', 'HEAD').catch(() => '')))
         throw new Problem(`${basename(path)} chưa có commit nào. Tạo commit đầu tiên rồi chọn lại.`, `${basename(path)} has no commit yet. Make the first commit, then pick it again.`);
      const known = this.repos().find((repo) => samePath(repo.path, path));
      // Added as a plain folder, and made a repository since. VI: Từng được thêm như thư mục thường, về sau mới thành repository.
      if (known?.kind === 'folder' && kind === 'git') this.store.update(() => void (known.kind = 'git'));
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
         this.leave(repoId);
         state.repos = state.repos.filter(({ id }) => id !== repoId);
      });
   }

   // Puts a repository into the project of another, or, with none named, makes it a project of its own again. Those that went by it come along
   // when it joins; when it leaves, the first of them takes its place.
   // VI: Đưa một repository vào dự án của repository khác, hoặc, khi không nêu repository nào, cho nó thành dự án riêng trở lại. Khi nó gia nhập
   // VI: thì các repository đang theo nó đi cùng; khi nó rời đi thì repository đầu tiên trong số đó lên thay.
   setProject(repoId: string, of?: string) {
      const repo = this.repo(repoId);
      const lead = of === undefined ? undefined : this.repo(of);
      const to = lead && (this.repos().find(({ id }) => id === lead.project)?.id ?? lead.id);
      if (to === repo.id || (to && to === repo.project)) return;
      this.store.update((state) => {
         if (!to) return this.leave(repoId);
         for (const one of state.repos) if (one.id === repoId || one.project === repoId) one.project = to;
      });
   }
   private leave(repoId: string) {
      const [next, ...rest] = this.repos().filter(({ project }) => project === repoId);
      delete next?.project;
      for (const one of rest) one.project = next!.id;
      delete this.repos().find(({ id }) => id === repoId)?.project;
   }

   // What new worktrees of a project get (prepare.ts); nothing named turns it off. VI: Worktree mới của dự án được chuẩn bị gì (prepare.ts); không nêu gì là tắt.
   setPrepare(repoId: string, files: string[], command: string) {
      const repo = this.repo(repoId);
      const prepare = checkedPrepare(files, command);
      this.store.update(() => {
         if (prepare) repo.prepare = prepare;
         else delete repo.prepare;
      });
   }

   async prepareAgain(id: string) {
      const { repo, path, found } = await this.find(id);
      if (!found || found.isMainWorktree) throw new Problem('Worktree này không còn nữa.', 'This worktree is gone.');
      await this.preparing.again(id, repo, path);
   }

   private meta(id: string): WorktreeMeta {
      return this.store.get().worktreeMeta[id] ?? {};
   }

   updateMeta(id: string, change: Partial<WorktreeMeta>) {
      this.store.update((state) => {
         state.worktreeMeta[id] = { ...state.worktreeMeta[id], ...change };
      });
   }

   // What was last read of each project inside WSL. Reading one starts its Linux when that is off and keeps it from going off, so it is
   // read again only for work on that very project (`wanted`, the id of one of its worktrees), or, for a look at all of them, while the
   // Linux runs anyway. The first read of this run of the app is always made. One that failed is kept too: whatever is
   // wrong is put right inside that Linux, which then runs.
   // VI: Kết quả đọc gần nhất của từng dự án trong WSL. Đọc một dự án sẽ bật bản Linux của nó khi đang tắt và khiến nó không tắt được, nên chỉ
   // VI: đọc lại cho việc trên chính dự án đó (`wanted`, id một worktree của nó), hoặc, khi xem tất cả, lúc bản Linux đang chạy sẵn. Lần đọc
   // VI: đầu tiên của lần chạy app này thì luôn đọc. Lần đọc hỏng cũng được giữ: có gì sai thì người dùng sửa trong
   // VI: chính bản Linux đó, và khi ấy nó đang chạy.
   private readonly lastRead = new Map<string, Promise<unknown>>();
   private async sparing<T>(repo: Repo, wanted: string, read: () => Promise<T>): Promise<T> {
      const distro = linuxOf(repo.path);
      if (!distro) return read();
      const last = this.lastRead.get(repo.id);
      if (last && !wanted.startsWith(worktreeId(repo.id, '')) && (wanted || !(await isRunning(distro)))) return last as Promise<T>;
      const now = read();
      this.lastRead.set(repo.id, now);
      return now;
   }

   // The worktrees git lists. The main checkout and the ones this app made are shown;
   // the others are flagged discovered, and the ones the person chose to keep hidden are left out.
   // VI: Các worktree git liệt kê. Bản checkout chính và worktree app này tạo được
   // VI: hiện; các worktree khác được đánh dấu là tìm thấy, còn worktree người dùng chọn giữ ẩn thì bỏ ra.
   async list(wanted = ''): Promise<RepoListing[]> {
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
               return { repo, worktrees: (await this.sparing(repo, wanted, async () => existsSync(repo.path))) ? [main] : [] };
            }
            try {
               const [listed, origin] = await this.sparing(repo, wanted, () =>
                  Promise.all([listWorktrees(repo.path), git(repo.path, 'remote', 'get-url', 'origin').catch(() => '')])
               );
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
               return { repo, worktrees: [], error: (error as Error).message, errorVi: (error as Problem).vi };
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

   // How many worktrees from other tools the person chose to keep hidden, over every project (Settings › General).
   // VI: Số worktree từ công cụ khác mà người dùng chọn giữ ẩn, trên mọi dự án (Settings › General).
   hiddenCount() {
      return this.store.get().repos.reduce((sum, repo) => sum + (repo.hiddenWorktreePaths?.length ?? 0), 0);
   }

   // Shows them all again: they go back behind each project's "discovered" row, as when first found.
   // VI: Hiện lại tất cả: chúng quay về sau dòng "discovered" của từng dự án, như lúc mới tìm thấy.
   showHidden() {
      this.store.update((state) => {
         for (const repo of state.repos) delete repo.hiddenWorktreePaths;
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

   // Sets or clears a worktree's parent. A worktree cannot be its own
   // ancestor, and both must be in the same project.
   // VI: Đặt hoặc bỏ worktree cha. Worktree không thể là tổ tiên của chính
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

   // Makes a worktree: a safe name, a branch `<prefix>/<name>` (or one that exists), a folder
   // `<workspaceDir>/<repo>/<name>` (inside WSL `<project>-worktrees/<name>` beside the project), `git worktree add`, then the
   // meta that marks it as made here.
   // VI: Tạo một worktree: tên an toàn, nhánh `<tiền tố>/<tên>` (hoặc nhánh có sẵn), thư mục
   // VI: `<workspaceDir>/<repo>/<tên>` (trong WSL là `<dự án>-worktrees/<tên>` cạnh dự án), `git worktree add`, rồi meta đánh
   // VI: dấu do app này tạo.
   async create(request: CreateWorktreeRequest): Promise<Worktree> {
      const repo = this.repo(request.repoId);
      // Before its turn, so a server that does not answer holds up no other worktree of the project, and not longer than `fetchWait`: the
      // branch then starts at the newest this computer has, and `behind` says so.
      // VI: Làm trước khi tới lượt, để máy chủ không trả lời không giữ chân worktree khác của dự án, và không chờ quá `fetchWait`: khi đó nhánh bắt
      // VI: đầu từ bản mới nhất máy này có, và `behind` cho biết điều đó.
      const wanted = request.fresh && repo.kind === 'git' ? request.baseRef?.trim() || (await this.baseRefs(repo.id)).default : undefined;
      const newest = !wanted || (await Promise.race([fetchBase(repo.path, wanted), delay(this.fetchWait, false, { ref: false })]));
      const { path, base } = await this.inTurn(repo.id, () => this.add(repo, request));
      const created = (await listWorktrees(repo.path)).find((one) => samePath(one.path, path));
      if (!created) throw new Error(`git did not list ${path}`);
      const id = worktreeId(repo.id, created.path);
      const now = Date.now();
      const flowieMark = randomUUID();
      await writeFile(join(await recordOf(created.path), 'flowie-mark'), flowieMark);
      this.store.update((state) => {
         state.worktreeMeta[id] = {
            flowieMark,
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
      if (repo.prepare) await this.preparing.start(id, repo, created.path, request.agent ? { agent: request.agent, prompt: request.prompt } : undefined);
      return {
         ...this.meta(id),
         ...created,
         id,
         repoId: repo.id,
         name: basename(created.path),
         ...(!newest && { behind: shortBase(wanted!) }),
      };
   }
   fetchWait = 15_000;

   // What a new worktree of that name would get: the branch, and the one it starts from. VI: Worktree mới mang tên đó sẽ có gì: nhánh nào, và bắt đầu từ nhánh nào.
   async planned(repoId: string, name: string) {
      const repo = this.repo(repoId);
      const clean = sanitizeWorktreeName(name);
      const base = (await this.baseRefs(repoId)).default;
      return { branch: clean && (await this.freeBranch(repo, await this.branchOf(repo, clean))), base: shortBase(base === 'HEAD' ? (await git(repo.path, 'branch', '--show-current')) || base : base) };
   }
   private async branchOf(repo: Repo, name: string) {
      const { branchPrefix, branchPrefixCustom } = this.store.get().settings;
      return branchFor(name, branchPrefix === 'none' ? '' : branchPrefix === 'custom' ? branchPrefixCustom : await userName(repo.path));
   }
   private async freeBranch(repo: Repo, wanted: string) {
      let branch = wanted;
      for (let tier = 2; await branchExists(repo.path, branch); tier += 1) branch = `${branch.replace(/-\d+$/, '')}-${tier}`;
      return branch;
   }

   // One at a time for a project: two that choose at the same moment would take the same folder, name or branch, and `tidy` could remove
   // a folder just chosen. One that failed holds up no other.
   // VI: Mỗi dự án làm từng việc một: hai việc chọn cùng lúc sẽ lấy trùng thư mục, tên hoặc nhánh, và `tidy` có thể xoá thư mục vừa được
   // VI: chọn. Việc hỏng không giữ chân việc sau.
   private readonly turns = new Map<string, Promise<unknown>>();
   private inTurn<T>(repoId: string, work: () => Promise<T>): Promise<T> {
      const now = (this.turns.get(repoId) ?? Promise.resolve()).then(work);
      this.turns.set(repoId, now.catch(() => {}));
      return now;
   }

   // Everything about a new worktree that depends on what is there already, up to git making it.
   // VI: Mọi phần của một worktree mới phụ thuộc vào những gì đã có, cho tới khi git tạo xong nó.
   private async add(repo: Repo, request: CreateWorktreeRequest) {
      if (repo.kind !== 'git') {
         throw new Problem(
            'Thư mục không phải git thì không tạo được worktree.',
            'A folder that is not git cannot have worktrees.'
         );
      }
      const { settings } = this.store.get();
      // Asked first: a Linux that cannot be used is said here, before a check that would call the branch name wrong.
      // VI: Hỏi trước tiên: bản Linux không dùng được thì báo ngay ở đây, trước phép kiểm sẽ nói nhầm là tên nhánh sai.
      const trees = await listWorktrees(repo.path);
      let taken = trees.map(({ path }) => path);
      const name = sanitizeWorktreeName(request.name ?? '') || (await this.suggestName(repo.id));
      const existing = request.branchMode === 'existing';
      let branch = request.branch ? sanitizeBranchName(request.branch) : '';
      if (!branch) branch = await this.branchOf(repo, name);
      if (!(await isValidBranchName(branch, repo.path))) {
         throw new Problem(
            `Tên nhánh không hợp lệ: ${branch}`,
            `Not a valid branch name: ${branch}`
         );
      }
      if (existing && !(await branchExists(repo.path, branch))) {
         throw new Problem(`Chưa có nhánh ${branch}.`, `There is no branch ${branch}.`);
      }
      if (!existing) branch = await this.freeBranch(repo, branch);
      // Checked before git runs: a link, a folder gone since it was chosen, or a place inside any checkout makes nothing
      // anywhere. Every worktree git lists for the repository counts, locked and prunable ones too, and the main checkout.
      // VI: Kiểm tra trước khi git chạy: link, thư mục đã mất sau khi được chọn, hay chỗ nằm trong một checkout bất kỳ đều
      // VI: không tạo ra gì ở đâu cả. Mọi worktree git liệt kê cho repo đều tính, kể cả worktree bị khoá hay chờ dọn, và
      // VI: checkout chính.
      const remembered = settings.projectFolders?.[repo.id];
      const inWsl = !!linuxOf(repo.path);
      const root = inWsl
         ? await worktreesBeside(repo.path, remembered)
         : await worktreeParent({
              root: settings.workspaceDir,
              project: settings.nestWorkspaces ? sanitizeWorktreeName(repo.displayName) || 'repo' : undefined,
              defaultRoot: defaultSettings().workspaceDir,
              remembered,
              taken,
           });
      // The project's folder is remembered once chosen, so later worktrees go in the same one.
      // VI: Thư mục của dự án được ghi nhớ khi đã chọn, để các worktree sau vào cùng thư mục đó.
      if ((inWsl || settings.nestWorkspaces) && remembered !== root) {
         this.store.update((state) => {
            state.settings.projectFolders = { ...state.settings.projectFolders, [repo.id]: root };
         });
      }
      let folder = name;
      for (let tier = 2; (await modesOf(root, [folder])).size; tier += 1) folder = `${name}-${tier}`;
      let path = inWsl ? `${root}/${folder}` : join(root, folder);
      // Of a folder deleted by hand git keeps the record, and gives the branch no other. The record of this very branch goes and the folder comes back where
      // it was, which may be a place someone else chose; not when the folder around it is not there either, as that may be a drive that is away.
      // VI: Thư mục bị xoá tay thì git vẫn giữ bản ghi và không cho nhánh thư mục khác. Bản ghi của đúng nhánh này được bỏ và thư mục trở lại chỗ cũ, có
      // VI: thể là chỗ do người khác chọn; nhưng thư mục chứa nó cũng không thấy thì thôi, vì có thể đó là ổ đĩa chưa cắm.
      const lost = existing && trees.find((one) => one.branch === branch && !one.isMainWorktree);
      const there = lost && (await modesOf(dirname(lost.path), ['.', basename(lost.path)]));
      if (there && !there.has(basename(lost.path)) && (there.has('.') || samePath(lost.path, path))) {
         path = lost.path;
         if (lost.locked) {
            throw new Problem(
               `Worktree cũ của nhánh ${branch} đang bị khoá trong git. Mở khoá bằng \`git worktree unlock\` rồi thử lại.`,
               `The old worktree of ${branch} is locked in git. Unlock it with \`git worktree unlock\`, then try again.`
            );
         }
         await removeWorktree(repo.path, lost.path, false);
         taken = taken.filter((one) => one !== lost.path);
      }
      if (!inWsl && isTaken(path, taken)) {
         throw new Problem(
            'Worktree mới sẽ nằm trong một checkout có sẵn; Flowie không tạo nó ở đó.',
            'The new worktree would be inside an existing checkout; Flowie does not make it there.'
         );
      }
      const base = request.baseRef?.trim() || (await this.baseRefs(repo.id)).default;
      await addWorktree(repo.path, path, branch, { existing, base: request.start ?? base }).catch(async (cause) => {
         await this.tidy(repo);
         throw cause;
      });

      return { path, base };
   }

   // The folder Flowie made beside a project inside WSL goes with the last thing in it, and is then no longer remembered as Flowie's.
   // VI: Thư mục Flowie tạo cạnh dự án trong WSL được xoá khi không còn gì bên trong, và từ đó không còn được nhớ là của Flowie.
   private async tidy(repo: Repo) {
      const folder = this.store.get().settings.projectFolders?.[repo.id];
      if (!folder || !linuxOf(folder) || !(await removeEmpty(folder))) return;
      this.store.update(({ settings }) => void delete settings.projectFolders![repo.id]);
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
   // up to FETCH_EVERY old, and one still under way: a project's worktrees are asked about at once. A removal always
   // fetches again and gets nothing when that fetch fails. Git refuses a fetch into a ref another one is writing, so
   // each waits for the one before it to end. One that gave nothing is not kept for the next question.
   // VI: Nhánh mặc định của origin và commit của nó (`fetchedDefault` trong git.ts). Dấu ở sidebar được dùng lại kết quả
   // VI: cũ tối đa FETCH_EVERY, và cả lần đang chạy: các worktree của một dự án được hỏi cùng lúc. Việc xoá luôn fetch
   // VI: lại và không có gì khi lần fetch đó thất bại. Git từ chối fetch vào ref đang được lần khác ghi, nên mỗi lần chờ
   // VI: lần trước nó xong. Lần không cho kết quả thì không được giữ cho câu hỏi sau.
   private async originDefault(repo: Repo, fresh: boolean) {
      if (repo.kind !== 'git') return { base: undefined };
      const last = this.defaults.get(repo.id);
      if (!fresh && last && Date.now() - last.at < FETCH_EVERY) return last.result;
      const fetching = async () => {
         await last?.result;
         let cause: unknown;
         const base = await fetchedDefault(repo.path, (why) => (cause = why));
         if (!base && this.defaults.get(repo.id) === entry) this.defaults.delete(repo.id);
         return { base, cause };
      };
      const entry = { at: Date.now(), result: fetching() };
      this.defaults.set(repo.id, entry);
      return entry.result;
   }

   // The merged cleanup's rule for one worktree, apart from workers and the caller (the daemon's to say). When
   // in doubt, not merged:
   // - registered in this repo's `git worktree list` at exactly this path, not main, locked, prunable or
   //   found-only, and the very checkout Flowie made: git's record of it holds the mark stored at creation;
   // - the path and every folder between it and the workspaces folder is a real directory, not a link or
   //   junction, and the canonical path is that same path under the canonical workspaces folder;
   // - HEAD and the branch tip are in origin's freshly fetched default branch (`mergedHead`), and so is every
   //   commit the worktree's HEAD reflog and the branch reflog name (`reflogInside`), so no commit made there
   //   and left behind (detached, amended, reset) is lost;
   // - it is not being prepared (prepare.ts), and nothing `keptContent` would lose, apart from the project's copied files
   //   that are still as they are in the main worktree.
   // git itself checks changed and untracked files and the lock again when it removes.
   // VI: Quy tắc dọn worktree đã merge cho một worktree, trừ phần worker và người gọi (do daemon trả lời). Khi nghi ngờ thì
   // VI: không tính là đã merge:
   // VI: - được đăng ký trong `git worktree list` của repo này đúng tại đường dẫn này, không phải worktree chính, không bị
   // VI:   khoá, prunable hay chỉ là tìm thấy, và đúng là checkout Flowie đã tạo: bản ghi của git về nó có dấu lưu lúc tạo;
   // VI: - đường dẫn và mọi thư mục giữa nó và thư mục workspaces đều là thư mục thật, không phải liên kết hay junction, và
   // VI:   đường dẫn chuẩn chính là đường dẫn đó dưới thư mục workspaces chuẩn;
   // VI: - HEAD và đầu nhánh nằm trong nhánh mặc định vừa fetch của origin (`mergedHead`), và mọi commit mà reflog HEAD của
   // VI:   worktree và reflog của nhánh nêu cũng vậy (`reflogInside`), để không commit nào làm ở đó rồi bỏ lại (detached,
   // VI:   amend, reset) bị mất;
   // VI: - nó không đang được chuẩn bị (prepare.ts), và không có gì `keptContent` sẽ làm mất, trừ các file dự án đã chép vào mà
   // VI:   vẫn y như ở worktree chính.
   // VI: Chính git kiểm tra lại file đã đổi, chưa theo dõi và khoá khi nó xoá.
   private async isMergedWorktree(repo: Repo, worktree: Worktree, fresh: boolean, failed = this.failed) {
      if (worktree.isMainWorktree || worktree.discovered || worktree.locked || worktree.prunable) return false;
      if (!worktree.flowieCreatedAt || !worktree.flowieMark || worktree.prepared?.state === 'running') return false;
      try {
         const listed = (await listWorktrees(repo.path)).some((one) => one.path === worktree.path);
         if (!listed || !(await this.realDirectoryUnderRoot(repo, worktree.path))) return false;
         const admin = await recordOf(worktree.path);
         if ((await readFile(join(admin, 'flowie-mark'), 'utf8').catch(() => '')) !== worktree.flowieMark) return false;
         const { base, cause } = await this.originDefault(repo, fresh);
         if (cause) failed(cause);
         if (!base || !(await mergedHead(worktree.path, base.commit, worktree.branch, failed))) return false;
         if (!(await reflogInside(worktree.path, base.commit, worktree.branch, failed))) return false;
         return !(await keptContent(worktree.path, await unchangedCopies(repo.path, worktree.path, repo.prepare?.files))).length;
      } catch (cause) {
         failed(cause);
         return false;
      }
   }

   // Whether `path` and every folder from the workspaces folder down to it is a real directory (lstat: not a
   // link or junction) and its canonical path is the same path under the canonical workspaces folder.
   // VI: `path` và mọi thư mục từ thư mục workspaces xuống tới nó có phải thư mục thật không (lstat: không phải liên kết hay
   // VI: junction), và đường dẫn chuẩn của nó có đúng là đường dẫn đó dưới thư mục workspaces chuẩn không.
   // For a project inside WSL that folder is the one beside it, which holds the folder Flowie made.
   // VI: Với dự án trong WSL thì đó là thư mục cạnh dự án, nơi chứa thư mục Flowie đã tạo.
   private async realDirectoryUnderRoot(repo: Repo, path: string) {
      const { workspaceDir, projectFolders } = this.store.get().settings;
      const own = linuxOf(path) && projectFolders?.[repo.id];
      if (own && !path.startsWith(`${own}/`)) return false;
      const root = resolve(own ? dirname(own) : workspaceDir);
      const steps = relative(root, resolve(path)).split(/[\\/]/).filter(Boolean);
      if (!steps.length || steps[0] === '..' || isAbsolute(steps.join(sep))) return false;
      for (let at = 1; at <= steps.length; at += 1) {
         const stat = await lstat(join(root, ...steps.slice(0, at)));
         if (!stat.isDirectory() || stat.isSymbolicLink()) return false;
      }
      const key = (one: string) => (process.platform === 'linux' ? one : one.toLowerCase());
      return key(await realpath(path)) === key(join(await realpath(root), ...steps));
   }

   async merged(): Promise<Worktree[]> {
      // Work on no project in particular, so none is read for it. VI: Không phải việc của dự án nào, nên không đọc lại dự án nào vì nó.
      const listings = await this.list('merged');
      const found = await Promise.all(
         listings.map(async ({ repo, worktrees }) => {
            // Asked every few minutes: with its Linux off, nothing counts as merged. VI: Được hỏi vài phút một lần: bản Linux đang tắt thì không gì tính là đã merge.
            if (await isAsleep(repo.path)) return [];
            const missed = new Set<Worktree>();
            const check = (one: Worktree) => this.isMergedWorktree(repo, one, false, (cause) => (missed.add(one), this.failed(cause)));
            const merged = new Map(await Promise.all(worktrees.map(async (one) => [one, await check(one)] as const)));
            // Failing is not "no": those alone are asked about once more, then wait for the next check like the rest.
            // VI: Lỗi không phải là "không": riêng các worktree đó được hỏi lại một lần, rồi chờ lần kiểm sau như các worktree khác.
            if (missed.size) {
               await delay(MERGED_RETRY_MS);
               await Promise.all([...missed].map(async (one) => merged.set(one, await check(one))));
            }
            return worktrees.filter((one) => merged.get(one));
         })
      );
      return found.flat();
   }

   // Checked with a fresh fetch, before a cleanup stops anything and again right before git removes it.
   // VI: Kiểm tra với lần fetch mới, trước khi dọn dừng bất cứ gì và lại ngay trước khi git xoá.
   async isMerged(id: string, fresh = true) {
      const listing = (await this.list(id)).find(({ worktrees }) => worktrees.some((one) => one.id === id));
      const worktree = listing?.worktrees.find((one) => one.id === id);
      return !!listing && !!worktree && this.isMergedWorktree(listing.repo, worktree, fresh);
   }

   // Removes a worktree with `git worktree remove` (git.ts `removeWorktree`): git checks changed and untracked
   // files and the lock itself and deletes the folder and its own record; Flowie deletes no file and stops no
   // process. The main checkout never goes. `merged` (the cleanup) never forces and checks the whole merged
   // rule before anything else. On Windows, git deletes its record of the worktree even when deleting a file
   // fails, so first `whoHolds` must find nothing: no program running from the folder or naming it, and no
   // file or folder in it that could not be deleted right now; a check that cannot finish refuses too. Then
   // the merged rule runs once more, as the files may have changed during that scan, and git runs straight
   // after. Between that last check and git a change can still slip in; that short window is accepted (TDS).
   // If git fails anyway, the error says which files remain and whether git still lists the worktree; nothing
   // is registered again. Unmerged branches are kept and said so.
   // VI: Xoá worktree bằng `git worktree remove` (`removeWorktree` trong git.ts): git tự kiểm tra file đã đổi, chưa theo dõi
   // VI: và khoá, rồi xoá thư mục cùng bản ghi của chính nó; Flowie không xoá file nào và không dừng tiến trình nào. Bản
   // VI: checkout chính không bao giờ bị xoá. `merged` (việc dọn) không bao giờ ép và kiểm tra toàn bộ quy tắc đã merge trước
   // VI: hết. Trên Windows, git xoá bản ghi worktree kể cả khi xoá file thất bại, nên trước tiên `whoHolds` phải không thấy
   // VI: gì: không chương trình nào chạy từ thư mục hay nêu nó, và không file hay thư mục nào trong đó lúc này không xoá
   // VI: được; kiểm tra không làm xong cũng từ chối. Sau đó quy tắc đã merge chạy lại lần nữa, vì file có thể đổi trong lúc
   // VI: quét, rồi git chạy ngay. Giữa lần kiểm tra cuối và git vẫn có thể lọt một thay đổi; khoảng ngắn đó được chấp nhận
   // VI: (TDS). Nếu git vẫn lỗi, lỗi nói file nào còn lại và git còn liệt kê worktree không; không đăng ký lại gì. Nhánh
   // VI: chưa merge được giữ lại và báo ra.
   // `goOn` throws once the cleanup is stopped, which `stopped` tells: what only reads is then not waited for.
   // VI: `goOn` ném lỗi khi việc dọn đã bị dừng, điều mà `stopped` báo: khi đó việc chỉ đọc không được chờ nữa.
   async remove(
      id: string,
      force: boolean,
      { merged = false, stopped = new Promise<void>(() => {}), goOn }: { merged?: boolean; stopped?: Promise<void>; goOn?: () => void } = {}
   ) {
      const read = async <T>(work: Promise<T>) => {
         const found = await Promise.race([work, stopped]);
         goOn?.();
         return found as T;
      };
      const { repo, path, found } = await this.find(id);
      if (found?.isMainWorktree) {
         throw new Problem(
            'Không xoá được worktree chính.',
            'The main worktree cannot be removed.'
         );
      }
      const notMerged = () =>
         new Problem(
            'Worktree này không còn đã merge và sạch; không xoá.',
            'This worktree is no longer merged and clean; it was not deleted.'
         );
      if (merged && !(await read(this.isMerged(id, true)))) throw notMerged();
      await this.preparing.stop(id);
      if (found) {
         // A terminal stopped just before may take a moment to let go of the folder, so a busy answer is asked
         // again a few times, a second apart, before it refuses; the refusal itself is never relaxed.
         // VI: Terminal vừa bị dừng có thể cần một lúc mới buông thư mục, nên câu trả lời "đang bận" được hỏi lại vài
         // VI: lần, cách nhau một giây, trước khi từ chối; bản thân việc từ chối không bao giờ được nới lỏng.
         const check = () =>
            existsSync(path)
               ? whoHolds(path).catch((error: Error & Partial<Problem>) => {
                    throw new Problem(
                       `Không kiểm tra hết được ${path} nên không xoá. ${error.vi ?? error.message}`,
                       `Could not check all of ${path}, so it was not deleted. ${error.message}`
                    );
                 })
               : Promise.resolve({ programs: [] as string[], busy: [] as string[], holders: [] as string[] });
         let held = await read(check());
         for (let retry = 0; retry < HOLDER_RETRIES && held.programs.length + held.busy.length > 0; retry += 1) {
            await read(new Promise((resolve) => setTimeout(resolve, HOLDER_RETRY_MS)));
            held = await read(check());
         }
         const users = [...held.programs, ...held.holders];
         if (users.length || held.busy.length) {
            const what = [...users, ...held.busy.slice(0, 3)].join(', ');
            throw new Problem(
               `Không xoá ${path}: ${what} đang dùng nó. Hãy đóng chương trình đó rồi xoá lại; worktree vẫn còn nguyên.`,
               `Did not delete ${path}: ${what} is in use. Close the program using it and delete again; the worktree is intact.`
            );
         }
         if (merged && !(await read(this.isMerged(id, false)))) throw notMerged();
         // The last point a cleanup can still be stopped at: it throws. VI: Điểm cuối còn dừng được việc dọn: nó ném lỗi.
         goOn?.();
         try {
            await removeWorktree(repo.path, path, force && !merged);
         } catch (error) {
            const left = existsSync(path);
            const listed = (await listWorktrees(repo.path).catch(() => [])).some((one) => one.path === path);
            throw new Problem(
               `Git không xoá được worktree: ${(error as Error).message}. ${left ? `File vẫn còn trong ${path}. ` : ''}${listed ? 'Git vẫn liệt kê worktree này.' : 'Git không còn liệt kê worktree này; hãy xoá phần còn lại bằng tay.'}`,
               `Git could not remove the worktree: ${(error as Error).message}. ${left ? `Files remain in ${path}. ` : ''}${listed ? 'Git still lists the worktree.' : 'Git no longer lists the worktree; delete what remains by hand.'}`
            );
         }
      }
      await this.inTurn(repo.id, () => this.tidy(repo));
      const branchKept = found?.branch
         ? !(await deleteBranchIfMerged(repo.path, found.branch))
         : false;
      this.store.update((state) => {
         delete state.worktreeMeta[id];
         delete state.worktreeLineageById[id];
         const retired = (state.retiredWorktreeNamesByRepo[repo.id] ??= []);
         retired.push(basename(path));
      });
      // The worktree is gone either way. VI: Worktree đằng nào cũng đã xóa.
      await this.removed?.(id).catch((cause) => console.error('[worktree]', cause));
      return { branchKept: branchKept ? found!.branch : undefined };
   }
}
