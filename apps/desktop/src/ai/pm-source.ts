// The code the PM of a project reads (DTD-2444): a copy in the app's own folder, at the newest commit of the branch its bots begin from, so
// the PM neither sees nor touches the folder the person works in. The copy has no history of its own, as it borrows the objects of the
// project's repository (git's alternates), and it is no worktree of that repository, so nothing new shows up there. Only the project's record
// of the remote branch is brought up to date, by the project's own git with its own sign-in. What could not be done is said in `why`.
// VI: Code mà PM của một dự án đọc (DTD-2444): một bản trong thư mục riêng của app, ở commit mới nhất của nhánh mà các bot bắt đầu từ đó, nên PM
// VI: không thấy và không đụng thư mục người dùng đang làm. Bản này không có lịch sử riêng, vì nó mượn object của repository dự án (alternates
// VI: của git), và nó không phải worktree của repository đó, nên ở đó không hiện thêm gì. Chỉ bản ghi của dự án về nhánh trên remote được cập
// VI: nhật, bằng git của chính dự án với đăng nhập của chính nó. Điều không làm được thì nói ở `why`.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type { PmSource } from './flow-plan';
import { defaultBaseRef, git, gitWork, SIGN_IN } from './git';
import { linuxOf } from './wsl';

const FRESH = 30_000;
// A server that did not answer is not asked again at each turn, which would wait for it each time. VI: Máy chủ không trả lời thì không hỏi lại ở mỗi lượt, vì lượt nào cũng phải chờ.
const AWAY = 2 * 60_000;
// A turn of the PM waits this long for the remote; the fetch itself goes on, and the next turn has it.
// VI: Một lượt của PM chờ remote tối đa chừng này; lần fetch vẫn chạy tiếp, và lượt sau sẽ có nó.
const PATIENCE = 20_000;
// The server answered and does not let this account read. Looked at first, as git words that as "unable to access" too.
// VI: Máy chủ có trả lời và không cho tài khoản này đọc. Xét trước, vì git cũng báo trường hợp đó là "unable to access".
const DENIED = /returned error: 40[13]\b|permission to \S+ denied|TF401019/i;
const OFFLINE = /could not resolve|unable to access|failed to connect|connection (?:refused|reset|timed out|closed)|timed out|network is unreachable|does not appear to be a git repository|could not read from remote/i;
// Nothing of the project runs while its files are written: no hook, no watcher, no download of large files.
// VI: Không gì của dự án chạy trong lúc ghi file của nó: không hook, không trình theo dõi, không tải file lớn.
const QUIET = ['core.fsmonitor=false', 'core.longpaths=true', 'filter.lfs.smudge=', 'filter.lfs.process=', 'filter.lfs.required=false'];

export type SourceRepo = { id: string; path: string; worktreeBaseRef?: string };
// `folder` is where the PM reads. VI: `folder` là nơi PM đọc.
export type Source = PmSource & { folder: string };
type Note = { commit: string; branch: string; at?: number };

export class PmSources {
   private readonly running = new Map<string, Promise<Source>>();
   private readonly fetching = new Map<string, Promise<PmSource['why']>>();
   private readonly last = new Map<string, { source: Source; until: number }>();
   // A fetch that a turn did not wait for. VI: Lần lấy mà một lượt đã không chờ nữa.
   private readonly late = new Map<string, Promise<PmSource['why']>>();

   constructor(
      private readonly root: string,
      private readonly patience = PATIENCE
   ) {}

   private nameOf = (id: string) => createHash('sha256').update(id).digest('hex').slice(0, 32);

   // The folder of a copy that was finished before, whatever its age: the note is written last. VI: Thư mục của một bản đã làm xong trước đây, dù cũ tới đâu: ghi chú được ghi sau cùng.
   copyOf({ id, path }: SourceRepo) {
      const folder = join(this.root, this.nameOf(id));
      return !linuxOf(path) && this.noteOf(folder) ? folder : undefined;
   }

   // Brings the copy up to date. Never throws: what fails leaves the PM with what there is, and says so. The caller sees to it that no turn
   // of the PM is under way, as files change here. VI: Cập nhật bản riêng. Không bao giờ ném lỗi: hỏng thì PM dùng những gì đang có, và nói rõ. Bên gọi
   // VI: bảo đảm không có lượt nào của PM đang chạy, vì file ở đây thay đổi.
   // `again`: the person asked for it. VI: `again`: người dùng yêu cầu.
   of(repo: SourceRepo, again = false): Promise<Source> {
      // First, as its files are being written. VI: Xét trước, vì file của nó đang được ghi.
      const now = this.running.get(repo.id);
      if (now) return now;
      const last = this.last.get(repo.id);
      if (!again && last && last.until > Date.now()) return Promise.resolve(last.source);
      const work = this.refresh(repo)
         .catch((cause: unknown) => {
            console.error('[daemon] the code the PM reads:', cause);
            return this.ownFolder(repo);
         })
         .then((source) => {
            const kept = { source, until: Date.now() + (source.why === 'offline' ? AWAY : FRESH) };
            this.last.set(repo.id, kept);
            // What came after all is read by the next turn. VI: Thứ cuối cùng cũng về thì lượt sau đọc.
            void this.late.get(repo.id)?.then((why) => !why && this.last.get(repo.id) === kept && this.last.delete(repo.id));
            this.late.delete(repo.id);
            return source;
         })
         .finally(() => this.running.delete(repo.id));
      this.running.set(repo.id, work);
      return work;
   }

   // Where the bots begin, and its name on this computer. VI: Nơi các bot bắt đầu, và tên của nó trên máy này.
   async baseOf({ path, worktreeBaseRef }: SourceRepo) {
      const base = worktreeBaseRef ?? (await defaultBaseRef(path));
      const [remote = '', ...rest] = base.split('/');
      const far = rest.length > 0 && (await git(path, 'remote')).split('\n').includes(remote);
      return { base, remote, far, ref: far ? `refs/remotes/${base}` : base, branch: far ? rest.join('/') : base === 'HEAD' ? await git(path, 'rev-parse', '--abbrev-ref', 'HEAD') : base };
   }

   // The PM reads the folder of the project itself. The bots still begin from the base branch, and the person merges into it.
   // VI: PM đọc chính thư mục của dự án. Các bot vẫn bắt đầu từ nhánh gốc, và người dùng gộp vào nó.
   private async ownFolder(repo: SourceRepo): Promise<Source> {
      const at = await this.baseOf(repo).catch(() => undefined);
      const behind = at && Number(await git(repo.path, 'rev-list', '--count', `HEAD..${at.ref}`).catch(() => 0));
      return { folder: repo.path, branch: at?.branch ?? '', why: 'folder', ...(behind && { behind }) };
   }

   private async refresh(repo: SourceRepo): Promise<Source> {
      const { id, path } = repo;
      // shortcut: a project inside WSL is read in its own folder, as two gits would share one store; make the copy inside that Linux when asked for.
      // VI: shortcut: dự án trong WSL được đọc ngay ở thư mục của nó, vì hai git sẽ dùng chung một kho; khi cần thì tạo bản riêng bên trong Linux đó.
      if (linuxOf(path)) return this.ownFolder(repo);
      const { base, remote, far, ref, branch } = await this.baseOf(repo);
      const fetched = far ? this.fetch(id, path, remote, branch) : undefined;
      const first = fetched ? await Promise.race([fetched, delay(this.patience, 'slow' as const, { ref: false })]) : ('local' as const);
      // Only a fetch that is still under way is late. VI: Chỉ lần lấy còn đang chạy mới là đến muộn.
      if (first === 'slow') this.late.set(id, fetched!);
      const why = first === 'slow' ? 'offline' : first;
      const commit = (await git(path, 'rev-parse', '--verify', '--quiet', `${ref}^{commit}`)).trim();
      const folder = join(this.root, this.nameOf(id));
      const was = this.noteOf(folder);
      // Known only for what this copy fetched itself. VI: Chỉ biết được với những gì bản này tự lấy về.
      const at = why ? (was?.commit === commit && was.branch === branch ? was.at : undefined) : Date.now();
      await this.put(folder, path, commit, was);
      writeFileSync(join(folder, '.git', 'flowie.json'), JSON.stringify({ commit, branch, ...(at && { at }) } satisfies Note));
      return { folder, branch, commit, ...(at && { at }), ...(why && { why }) };
   }

   // Its FETCH_HEAD is the person's: they may be about to merge it. VI: FETCH_HEAD là của người dùng: có thể họ sắp gộp nó.
   // One at a time for a project. Nobody is there to sign in, so no window for that is opened either (`credential.interactive`).
   // VI: Mỗi dự án một lần một lúc. Không có ai ở đó để đăng nhập, nên cũng không mở cửa sổ đăng nhập nào (`credential.interactive`).
   private fetch(id: string, path: string, remote: string, branch: string) {
      const now = this.fetching.get(id);
      if (now) return now;
      const run = (...more: string[]) => gitWork(path, ['-c', 'credential.interactive=false', 'fetch', '--quiet', ...more, '--no-tags', '--no-recurse-submodules', remote, `+refs/heads/${branch}:refs/remotes/${remote}/${branch}`]);
      // Git before 2.29 cannot leave FETCH_HEAD alone, as in fetchBase (git.ts). VI: Git trước 2.29 không chừa FETCH_HEAD ra được, như ở fetchBase (git.ts).
      const work = run('--no-write-fetch-head')
         .then((got) => (!got.ok && /unknown option/.test(got.said) ? run() : got))
         .then(({ ok, said }): PmSource['why'] => (ok ? undefined : SIGN_IN.test(said) ? 'signin' : DENIED.test(said) ? 'denied' : OFFLINE.test(said) ? 'offline' : 'failed'))
         .finally(() => this.fetching.delete(id));
      this.fetching.set(id, work);
      return work;
   }

   private noteOf(folder: string): Note | undefined {
      try {
         return JSON.parse(readFileSync(join(folder, '.git', 'flowie.json'), 'utf8')) as Note;
      } catch {
         return undefined;
      }
   }

   private async put(folder: string, path: string, commit: string, was?: Note) {
      // Named outright: in a damaged copy git would look for a repository in the folders above, and clean that one.
      // VI: Chỉ đích danh: trong một bản bị hỏng, git sẽ tìm repository ở các thư mục bên trên, rồi dọn nhầm chỗ đó.
      const own = (...args: string[]) => git(folder, `--git-dir=${join(folder, '.git')}`, `--work-tree=${folder}`, ...[...QUIET, `core.hooksPath=${join(folder, '.git', 'none')}`].flatMap((one) => ['-c', one]), ...args);
      const fill = async () => {
         // The store may have moved with the project. VI: Kho có thể đã dời chỗ cùng dự án.
         const [objects, shallow] = (await git(path, 'rev-parse', '--git-path', 'objects', '--git-path', 'shallow')).split('\n').map((one) => resolve(path, one.trim()));
         const info = join(folder, '.git', 'objects', 'info');
         mkdirSync(info, { recursive: true });
         writeFileSync(join(info, 'alternates'), `${objects!.replaceAll('\\', '/')}\n`);
         rmSync(join(folder, '.git', 'shallow'), { force: true });
         if (existsSync(shallow!)) writeFileSync(join(folder, '.git', 'shallow'), readFileSync(shallow!));
         // Nobody else writes here, so a lock is from a start that was cut off. VI: Không ai khác ghi ở đây, nên khoá còn lại là của lần bị cắt ngang.
         rmSync(join(folder, '.git', 'index.lock'), { force: true });
         await own('checkout', '--quiet', '--detach', '--force', commit);
         await own('clean', '-ffdxq');
      };
      if (was) {
         try {
            return await fill();
         } catch (cause) {
            console.error('[daemon] the copy the PM reads is made again:', cause);
         }
      }
      await rm(folder, { recursive: true, force: true, maxRetries: 3 });
      mkdirSync(folder, { recursive: true });
      await git(folder, 'init', '--quiet', `--object-format=${(await git(path, 'rev-parse', '--show-object-format')).trim()}`);
      await fill();
   }

   // Copies of projects that are no longer in Flowie. One still held open goes the next time. VI: Bản của dự án không còn trong Flowie. Bản còn đang bị giữ mở thì xoá ở lần sau.
   async prune(ids: string[]) {
      const kept = new Set([...ids, ...this.running.keys()].map(this.nameOf));
      for (const id of this.last.keys()) if (!kept.has(this.nameOf(id))) this.last.delete(id);
      if (!existsSync(this.root)) return;
      const gone = readdirSync(this.root).filter((name) => /^[0-9a-f]{32}$/.test(name) && !kept.has(name));
      await Promise.all(gone.map((name) => rm(join(this.root, name), { recursive: true, force: true }).catch(() => {})));
   }
}
