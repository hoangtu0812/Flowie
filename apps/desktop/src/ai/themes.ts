// The themes of AI Workspace on disk (DTD-1783), owned by the session daemon so the `flowie theme` CLI and
// Settings change the same thing. Custom themes are `<root>/<id>.json`, the theme in use is named in
// `<root>/active.json`, and no active.json means "follow the Flowie page" as before. The root is ~/.flowie/themes,
// or FLOWIE_THEMES_DIR for tests.
// VI: Theme của AI Workspace trên đĩa (DTD-1783), do daemon phiên quản lý để CLI `flowie theme` và Settings đổi cùng
// VI: một thứ. Theme tự tạo là `<root>/<id>.json`, theme đang dùng được ghi trong `<root>/active.json`, và không có
// VI: active.json nghĩa là "theo trang Flowie" như trước. Root là ~/.flowie/themes, hoặc
// VI: FLOWIE_THEMES_DIR khi test.
import { randomBytes } from 'node:crypto';
import {
   closeSync,
   constants,
   fstatSync,
   lstatSync,
   mkdirSync,
   openSync,
   readdirSync,
   readSync,
   renameSync,
   rmSync,
   writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { extname, join } from 'node:path';
import { watchFolder } from '../watch-folder';
import { Problem } from './git';
import { checkTheme, isThemeId, PRESETS, shown, THEME_LIMITS, type ActiveTheme, type Theme, type ThemeEntry } from './theme-format';

export const themesRoot = () => process.env.FLOWIE_THEMES_DIR || join(homedir(), '.flowie', 'themes');

const MIME: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };
const LINKED = new Problem(
   'File theme là link hoặc không phải file thường; Flowie không đọc hay ghi qua nó.',
   'The theme file is a link or not a plain file; Flowie does not read or write through it.'
);
const missing = (cause: unknown) => (cause as NodeJS.ErrnoException).code === 'ENOENT';
// On Windows a file another program has open (a reader, an editor, a virus scanner, the daemon's own watcher) cannot
// be replaced for a moment: rename fails with one of these. The waits add up to about 1.6 s.
// VI: Trên Windows, file đang được chương trình khác mở (một trình đọc, trình soạn thảo, phần mềm diệt virus, chính watcher
// VI: của daemon) tạm thời không thay được: rename báo một trong các lỗi này. Các lần chờ cộng lại khoảng 1,6 giây.
const BUSY = new Set(['EPERM', 'EBUSY', 'EACCES']);
const RETRY_MS = [25, 50, 100, 200, 400, 800];
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Reads a plain file of the themes folder, at most `limit` bytes. A symbolic link, a junction, a hard link (more than
// one name for the file, so a write would also change a file elsewhere) or anything not a regular file is refused,
// and the file opened must be the one checked, so a swap in between is refused too. The size is checked on the
// opened file and only that many bytes are read.
// VI: Đọc một file thường của thư mục theme, tối đa `limit` byte. Symbolic link, junction, hard link (file có hơn một tên,
// VI: nên ghi vào sẽ đổi cả một file nơi khác) hay thứ gì không phải file thường đều bị từ chối, và file được mở phải đúng
// VI: là file đã kiểm tra, nên tráo file ở giữa cũng bị từ chối. Kích thước được kiểm trên file đã mở và chỉ đọc chừng ấy byte.
function readPlain(file: string, limit: number, tooBig: Problem): Buffer {
   const checked = lstatSync(file);
   if (!checked.isFile() || checked.nlink > 1) throw LINKED;
   const handle = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
   try {
      const opened = fstatSync(handle);
      if (opened.ino !== checked.ino || opened.dev !== checked.dev || !opened.isFile() || opened.nlink > 1) throw LINKED;
      if (opened.size > limit) throw tooBig;
      const bytes = Buffer.alloc(opened.size);
      let done = 0;
      while (done < bytes.length) {
         const read = readSync(handle, bytes, done, bytes.length - done, done);
         if (!read) break;
         done += read;
      }
      return bytes.subarray(0, done);
   } finally {
      closeSync(handle);
   }
}
const TOO_BIG = new Problem('File lớn hơn 64 KiB.', 'The file is larger than 64 KiB.');

export class ThemeStore {
   private watched = false;
   private timer?: NodeJS.Timeout;
   // Only the daemon watches (it calls watch()); a store made elsewhere, such as in a test, holds no handle on the
   // folder, so the folder can be deleted and the process ends.
   // VI: Chỉ daemon theo dõi (nó gọi watch()); store tạo ở nơi khác, như trong test, không giữ handle nào trên thư mục,
   // VI: nên thư mục xoá được và tiến trình kết thúc được.
   private watching = false;
   // Every change (save, apply, reset, remove, and `theme set --apply` as one) waits for the one before it, from
   // reading and checking to the last write. Without this a write waiting for a busy file on Windows could land after
   // a newer change and undo it, or point active.json at a theme removed meanwhile. A change that fails does not stop
   // the ones after it.
   // VI: Mọi thay đổi (lưu, áp dụng, về mặc định, xoá, và `theme set --apply` như một) chờ thay đổi trước nó, từ lúc đọc và
   // VI: kiểm tra tới lần ghi cuối. Không có điều này, một lần ghi đang chờ file bận trên Windows có thể rơi xuống sau một thay
   // VI: đổi mới hơn và xoá mất nó, hay trỏ active.json tới theme vừa bị xoá. Thay đổi bị lỗi không chặn các thay đổi sau nó.
   private queue: Promise<unknown> = Promise.resolve();

   private serial<T>(work: () => T | Promise<T>): Promise<T> {
      const next = this.queue.then(work, work);
      this.queue = next.catch(() => {});
      return next;
   }

   // `changed` runs after every change made here and after a hand edit in the folder, so the pane repaints.
   // VI: `changed` chạy sau mỗi thay đổi làm ở đây và sau khi folder bị sửa tay, để pane vẽ lại.
   constructor(
      private readonly root: string,
      private readonly changed: () => void
   ) {}

   // Reads a custom theme's file: too big, not JSON or not a valid theme is a problem.
   // VI: Đọc file của một theme tự tạo: quá lớn, không phải JSON hay theme sai đều là lỗi.
   private readCustom(id: string): { theme?: Theme; problems: string[] } {
      try {
         this.checkRoot();
         const text = readPlain(join(this.root, `${id}.json`), THEME_LIMITS.bytes, TOO_BIG).toString('utf8');
         return checkTheme(JSON.parse(text), id, true);
      } catch (cause) {
         if (missing(cause)) return { problems: ['There is no such theme.'] };
         if (cause instanceof Problem) return { problems: [cause.en] };
         return { problems: [`Not valid JSON: ${shown((cause as Error).message)}`] };
      }
   }

   // Whether the themes folder holds a file for this id. Such a file always wins over a built-in of the same id: a
   // built-in added in a later version (Winter, DTD-1795) must never hide, replace or take the selection of a theme
   // someone already had, so that built-in is simply not offered while the file is there.
   // VI: Thư mục theme có file cho id này không. File như vậy luôn thắng theme dựng sẵn trùng id: theme dựng sẵn thêm ở bản
   // VI: sau (Winter, DTD-1795) không bao giờ được che, thay hay chiếm lựa chọn của theme người dùng đã có, nên theme dựng
   // VI: sẵn đó đơn giản là không được đưa ra khi file còn đó.
   private hasFile(id: string) {
      if (!isThemeId(id)) return false;
      try {
         this.checkRoot();
         lstatSync(join(this.root, `${id}.json`));
         return true;
      } catch {
         return false;
      }
   }

   private activeId(): string | undefined {
      try {
         this.checkRoot();
         const text = readPlain(join(this.root, 'active.json'), 1024, TOO_BIG).toString('utf8');
         const { id } = JSON.parse(text) as { id?: unknown };
         return typeof id === 'string' ? id : undefined;
      } catch {
         return undefined;
      }
   }

   // The themes folder must be a real folder, not a link or junction to somewhere else, before anything in it is read,
   // written or removed: a folder redirected elsewhere would let a theme land outside ~/.flowie/themes. `make` creates
   // it first, for a write. No folder yet, for a read, is ENOENT as for any missing file.
   // VI: Thư mục theme phải là thư mục thật, không phải link hay junction tới nơi khác, trước khi đọc, ghi hay xoá gì trong
   // VI: đó: thư mục bị chuyển hướng sẽ để theme rơi ra ngoài ~/.flowie/themes. `make` tạo nó trước, khi ghi. Khi đọc mà
   // VI: chưa có thư mục thì là ENOENT như mọi file thiếu.
   private checkRoot(make = false) {
      if (make) mkdirSync(this.root, { recursive: true });
      const stat = lstatSync(this.root);
      if (!stat.isDirectory() || stat.isSymbolicLink()) {
         throw new Problem(
            'Thư mục theme là link hoặc không phải thư mục; Flowie không đọc hay ghi qua nó.',
            `The themes folder ${shown(this.root)} is a link or not a folder; Flowie does not read or write through it.`
         );
      }
   }

   // Writes a file of the themes folder without ever writing through an existing name: the text goes to a new file
   // that must not exist yet ('wx'), which then replaces the target in one rename. A target that is a link or not a
   // plain file is refused rather than replaced, so a link someone made is never silently swapped. A target held open
   // by another program is tried again a few times without blocking the daemon; if it stays busy, the temporary file
   // goes and the target keeps its old bytes. A link put in place meanwhile is replaced as a name by the rename, never
   // written through.
   // VI: Ghi một file của thư mục theme mà không bao giờ ghi xuyên qua một tên có sẵn: chữ được ghi vào file mới chưa được tồn
   // VI: tại ('wx'), rồi file này thay file đích bằng một lần đổi tên. Đích là link hay không phải file thường thì bị từ chối
   // VI: thay vì bị thay, nên link ai đó tạo không bao giờ bị tráo mà không báo. Đích đang bị chương trình khác mở thì được thử
   // VI: lại vài lần mà không chặn daemon; nếu vẫn bận, file tạm bị xoá và đích giữ nguyên nội dung cũ. Link được đặt vào trong
   // VI: lúc chờ thì bị rename thay như một tên, không bao giờ bị ghi xuyên qua.
   // `still`, when given, throws when the write must no longer happen; it is asked before every rename attempt.
   // VI: `still`, nếu có, ném lỗi khi không được ghi nữa; nó được hỏi trước mỗi lần thử rename.
   private async writePlain(name: string, text: string, still?: () => void) {
      this.folder();
      const target = join(this.root, name);
      try {
         const stat = lstatSync(target);
         if (!stat.isFile() || stat.nlink > 1) throw LINKED;
      } catch (cause) {
         if (!missing(cause)) throw cause;
      }
      const temporary = join(this.root, `.${name}.${randomBytes(6).toString('hex')}.tmp`);
      writeFileSync(temporary, text, { flag: 'wx' });
      for (let attempt = 0; ; attempt += 1) {
         try {
            still?.();
            renameSync(temporary, target);
            return;
         } catch (cause) {
            if (cause instanceof Problem) {
               rmSync(temporary, { force: true });
               throw cause;
            }
            const busy = BUSY.has(String((cause as NodeJS.ErrnoException).code));
            if (busy && attempt < RETRY_MS.length) {
               await pause(RETRY_MS[attempt]);
               continue;
            }
            rmSync(temporary, { force: true });
            if (!busy) throw cause;
            throw new Problem(
               `File ${name} trong thư mục theme đang được chương trình khác mở nên vẫn giữ nguyên. Đóng nó rồi thử lại.`,
               `The file ${name} in the themes folder is in use by another program, so it was left as it was. Close it and try again.`
            );
         }
      }
   }

   list(): ThemeEntry[] {
      if (this.watching) this.watch();
      const active = this.activeId();
      const entries: ThemeEntry[] = PRESETS.filter((theme) => !this.hasFile(theme.id)).map((theme) => ({
         id: theme.id,
         label: theme.label,
         base: theme.base,
         source: 'built-in',
         active: theme.id === active,
         theme,
      }));
      let names: string[] = [];
      try {
         this.checkRoot();
         names = readdirSync(this.root).filter((name) => name.endsWith('.json') && name !== 'active.json');
      } catch {
         // No folder yet, or one Flowie does not read through: only the presets.
         // VI: Chưa có thư mục, hoặc thư mục Flowie không đọc xuyên qua: chỉ có preset.
      }
      for (const name of names.sort()) {
         const id = name.slice(0, -5);
         if (!isThemeId(id)) continue;
         const { theme, problems } = this.readCustom(id);
         entries.push({
            id,
            label: theme?.label ?? id,
            base: theme?.base ?? 'dark',
            source: 'custom',
            active: id === active,
            ...(theme ? { theme } : { problems }),
         });
      }
      return entries;
   }

   get(id: string): Theme {
      const preset = PRESETS.find((theme) => theme.id === id);
      if (preset && !this.hasFile(id)) return preset;
      if (!isThemeId(id)) throw new Problem('Không có theme này.', `There is no theme "${shown(id)}".`);
      const { theme, problems } = this.readCustom(id);
      if (!theme) throw new Problem(`Theme "${id}" không dùng được: ${problems.join(' ')}`, `Theme "${id}" cannot be used: ${problems.join(' ')}`);
      return theme;
   }

   // Saves a custom theme from JSON text or an object, refusing it whole with every problem listed.
   // VI: Lưu một theme tự tạo từ chữ JSON hay object, từ chối cả theme kèm danh sách mọi lỗi.
   save(id: string, given: unknown): Promise<Theme> {
      return this.serial(() => this.saveNow(id, given));
   }

   private async saveNow(id: string, given: unknown): Promise<Theme> {
      let value = given;
      if (typeof given === 'string') {
         if (Buffer.byteLength(given) > THEME_LIMITS.bytes) throw new Problem('Theme lớn hơn 64 KiB.', 'The theme is larger than 64 KiB.');
         try {
            value = JSON.parse(given);
         } catch (cause) {
            const message = shown((cause as Error).message);
            throw new Problem(`Theme không phải JSON hợp lệ: ${message}`, `The theme is not valid JSON: ${message}`);
         }
      }
      // Saving over the person's own file of a built-in id edits that file; a new file may not take a built-in id.
      // VI: Lưu đè file của chính người dùng mang id dựng sẵn là sửa file đó; file mới không được lấy id dựng sẵn.
      const { theme, problems } = checkTheme(value, id || undefined, !!id && this.hasFile(id));
      if (!theme) {
         const list = problems.map((problem) => `- ${problem}`).join('\n');
         throw new Problem(`Theme không hợp lệ:\n${list}`, `The theme is not valid:\n${list}`);
      }
      await this.writePlain(`${theme.id}.json`, `${JSON.stringify(theme, null, 3)}\n`);
      if (this.activeId() === theme.id) this.changed();
      return theme;
   }

   apply(id: string): Promise<Theme> {
      return this.serial(() => this.applyNow(id));
   }

   // A custom theme deleted by hand while active.json waits for a busy file is not activated.
   // VI: Theme tự tạo bị xoá tay trong lúc active.json chờ file bận thì không được kích hoạt.
   private async applyNow(id: string): Promise<Theme> {
      const theme = this.get(id);
      const custom = this.hasFile(theme.id);
      const still = () => {
         if (!custom) return;
         try {
            lstatSync(join(this.root, `${theme.id}.json`));
         } catch (cause) {
            if (!missing(cause)) throw cause;
            throw new Problem(
               `Theme "${theme.id}" đã bị xoá trong lúc đang áp dụng; không đổi gì.`,
               `Theme "${theme.id}" was removed while it was being applied; nothing was changed.`
            );
         }
      };
      await this.writePlain('active.json', `${JSON.stringify({ id: theme.id })}\n`, still);
      this.changed();
      return theme;
   }

   // Back to following the Flowie page. VI: Quay lại theo trang Flowie.
   // A link is removed as a name, never followed, but only inside a real themes folder.
   // VI: Link bị xoá như một tên, không bao giờ bị đi theo, nhưng chỉ trong một thư mục theme thật.
   reset(): Promise<void> {
      return this.serial(() => this.resetNow());
   }

   private resetNow() {
      try {
         this.checkRoot();
      } catch (cause) {
         if (missing(cause)) return this.changed();
         throw cause;
      }
      rmSync(join(this.root, 'active.json'), { force: true });
      this.changed();
   }

   remove(id: string): Promise<void> {
      return this.serial(() => this.removeNow(id));
   }

   private removeNow(id: string) {
      if (PRESETS.some((theme) => theme.id === id) && !this.hasFile(id)) throw new Problem('Không xoá được theme dựng sẵn.', 'A built-in theme cannot be removed.');
      if (!isThemeId(id)) throw new Problem('Không có theme này.', `There is no theme "${shown(id)}".`);
      const wasActive = this.activeId() === id;
      try {
         this.checkRoot();
      } catch (cause) {
         if (missing(cause)) return;
         throw cause;
      }
      rmSync(join(this.root, `${id}.json`), { force: true });
      if (wasActive) this.resetNow();
   }

   // The theme in use with its wallpaper read, or null to follow the page. A theme that has become invalid, or a
   // wallpaper that is missing, too big, a link or not a picture, falls back without it instead of failing the pane.
   // VI: Theme đang dùng kèm hình nền đã đọc, hoặc null để theo trang. Theme đã thành sai thì quay về theo trang; hình nền
   // VI: thiếu, quá lớn, là link hay không phải ảnh thì bỏ hình nền, thay vì làm hỏng pane.
   active(): ActiveTheme | null {
      if (this.watching) this.watch();
      const id = this.activeId();
      if (!id) return null;
      let theme: Theme;
      try {
         theme = this.get(id);
      } catch {
         return null;
      }
      if (!theme.wallpaper) return theme;
      const file = join(this.root, theme.wallpaper.file);
      const mime = MIME[extname(file).toLowerCase()];
      if (!mime) return theme;
      try {
         const picture = readPlain(file, THEME_LIMITS.wallpaperBytes, TOO_BIG);
         return { ...theme, wallpaperUrl: `data:${mime};base64,${picture.toString('base64')}` };
      } catch {
         return theme;
      }
   }

   // Makes the folder on the first save or apply and watches it from then on. VI: Tạo thư mục ở lần lưu hay áp dụng đầu tiên và theo dõi nó từ đó.
   private folder() {
      this.checkRoot(true);
      if (this.watching) this.watch();
   }

   // A hand edit of a theme file reaches the pane without applying it again, as Antigravity reloads its theme
   // files. Quiet for a moment first: an editor writes a file in several steps. Nothing is watched, or made, while
   // the folder does not exist, so a daemon start leaves ~/.flowie alone. A folder that was deleted is watched again,
   // once it is back, from the next time the themes are read.
   // VI: Sửa tay file theme tới được pane mà không cần áp dụng lại, như Antigravity nạp lại file theme. Đợi yên một chút
   // VI: trước: trình soạn thảo ghi file qua nhiều bước. Khi thư mục chưa có thì không theo dõi hay tạo gì, nên daemon khởi
   // VI: động không đụng tới ~/.flowie. Thư mục đã bị xoá, khi có lại, được theo dõi lại từ lần đọc theme kế tiếp.
   watch() {
      this.watching = true;
      if (this.watched) return;
      const told = () => {
         clearTimeout(this.timer);
         this.timer = setTimeout(this.changed, 200);
      };
      try {
         watchFolder(this.root, told, () => {
            this.watched = false;
            told();
         });
         this.watched = true;
      } catch {
         // No folder yet, or no watching on this file system; the CLI and Settings still repaint.
         // VI: Chưa có thư mục, hoặc không theo dõi được trên hệ thống file này; CLI và Settings vẫn vẽ lại.
      }
   }

   // `flowie theme …`. VI: `flowie theme …`.
   async run(command: string, options: Record<string, unknown>) {
      const id = typeof options.id === 'string' ? options.id : '';
      switch (command) {
         case 'theme.list':
            return this.list().map(({ id: name, label, base, source, active, problems }) => ({
               id: name,
               label,
               base,
               source,
               active,
               ...(problems ? { problems } : {}),
            }));
         case 'theme.show': {
            if (id) return this.get(id);
            // The theme as written, without the wallpaper's picture data. VI: Theme như đã viết, không kèm dữ liệu ảnh nền.
            const { wallpaperUrl: _picture, ...theme } = this.active() ?? { following: 'the Flowie page (no theme applied)' };
            return theme;
         }
         case 'theme.set': {
            if (typeof options.content !== 'string') {
               throw new Problem('Cần --file <theme.json>.', 'Give the theme with --file <theme.json>.');
            }
            const content = options.content;
            return this.serial(async () => {
               const theme = await this.saveNow(id, content);
               if (options.apply !== true) return theme;
               // The save stands even when applying fails, and the answer says so. VI: Việc lưu vẫn giữ dù áp dụng hỏng, và câu trả lời nói rõ.
               try {
                  await this.applyNow(theme.id);
               } catch (cause) {
                  const why = cause instanceof Problem ? cause : { vi: shown(String(cause)), en: shown(String(cause)) };
                  throw new Problem(
                     `Đã lưu theme "${theme.id}" nhưng chưa áp dụng: ${why.vi}`,
                     `Theme "${theme.id}" was saved but not applied: ${why.en}`
                  );
               }
               return theme;
            });
         }
         case 'theme.apply':
            return this.apply(id);
         case 'theme.reset':
            await this.reset();
            return { following: 'the Flowie page (no theme applied)' };
         case 'theme.remove':
            await this.remove(id);
            return { removed: id };
         default:
            throw new Problem('Không có lệnh này.', 'There is no such command.');
      }
   }
}
