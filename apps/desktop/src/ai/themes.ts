// The themes of AI Workspace on disk (DTD-1783), owned by the session daemon so the `flowie theme` CLI and
// Settings change the same thing. Custom themes are `<root>/<id>.json`, the theme in use is named in
// `<root>/active.json`, and no active.json means "follow the Flowie page" as before. The root is ~/.flowie/themes,
// beside the bots in ~/.flowie/bots, or FLOWIE_THEMES_DIR for tests.
// VI: Theme của AI Workspace trên đĩa (DTD-1783), do daemon phiên quản lý để CLI `flowie theme` và Settings đổi cùng
// VI: một thứ. Theme tự tạo là `<root>/<id>.json`, theme đang dùng được ghi trong `<root>/active.json`, và không có
// VI: active.json nghĩa là "theo trang Flowie" như trước. Root là ~/.flowie/themes, cạnh bot ở ~/.flowie/bots, hoặc
// VI: FLOWIE_THEMES_DIR khi test.
import { lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, watch, writeFileSync, type FSWatcher } from 'node:fs';
import { homedir } from 'node:os';
import { extname, join } from 'node:path';
import { Problem } from './git';
import { checkTheme, PRESETS, THEME_ID, THEME_LIMITS, type ActiveTheme, type Theme, type ThemeEntry } from './theme-format';

export const themesRoot = () => process.env.FLOWIE_THEMES_DIR || join(homedir(), '.flowie', 'themes');

const MIME: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };

export class ThemeStore {
   private watcher?: FSWatcher;
   private timer?: NodeJS.Timeout;
   // Only the daemon watches (it calls watch()); a store made elsewhere, such as in a test, holds no handle on the
   // folder, so the folder can be deleted and the process ends.
   // VI: Chỉ daemon theo dõi (nó gọi watch()); store tạo ở nơi khác, như trong test, không giữ handle nào trên thư mục,
   // VI: nên thư mục xoá được và tiến trình kết thúc được.
   private watching = false;

   // `changed` runs after every change made here and after a hand edit in the folder, so the pane repaints.
   // VI: `changed` chạy sau mỗi thay đổi làm ở đây và sau khi folder bị sửa tay, để pane vẽ lại.
   constructor(
      private readonly root: string,
      private readonly changed: () => void
   ) {}

   // Reads a custom theme's file: too big, not JSON or not a valid theme is a problem.
   // VI: Đọc file của một theme tự tạo: quá lớn, không phải JSON hay theme sai đều là lỗi.
   private readCustom(id: string): { theme?: Theme; problems: string[] } {
      const file = join(this.root, `${id}.json`);
      try {
         if (lstatSync(file).size > THEME_LIMITS.bytes) return { problems: ['The file is larger than 64 KiB.'] };
         return checkTheme(JSON.parse(readFileSync(file, 'utf8')), id);
      } catch (cause) {
         const code = (cause as NodeJS.ErrnoException).code;
         return { problems: [code === 'ENOENT' ? 'There is no such theme.' : `Not valid JSON: ${(cause as Error).message}`] };
      }
   }

   private activeId(): string | undefined {
      try {
         const { id } = JSON.parse(readFileSync(join(this.root, 'active.json'), 'utf8')) as { id?: unknown };
         return typeof id === 'string' ? id : undefined;
      } catch {
         return undefined;
      }
   }

   list(): ThemeEntry[] {
      const active = this.activeId();
      const entries: ThemeEntry[] = PRESETS.map((theme) => ({
         id: theme.id,
         label: theme.label,
         base: theme.base,
         source: 'built-in',
         active: theme.id === active,
         theme,
      }));
      let names: string[] = [];
      try {
         names = readdirSync(this.root).filter((name) => name.endsWith('.json') && name !== 'active.json');
      } catch {
         // No folder yet: only the presets. VI: Chưa có thư mục: chỉ có preset.
      }
      for (const name of names.sort()) {
         const id = name.slice(0, -5);
         if (!THEME_ID.test(id)) continue;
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
      if (preset) return preset;
      if (!THEME_ID.test(id)) throw new Problem('Không có theme này.', `There is no theme "${id}".`);
      const { theme, problems } = this.readCustom(id);
      if (!theme) throw new Problem(`Theme "${id}" không dùng được: ${problems.join(' ')}`, `Theme "${id}" cannot be used: ${problems.join(' ')}`);
      return theme;
   }

   // Saves a custom theme from JSON text or an object, refusing it whole with every problem listed.
   // VI: Lưu một theme tự tạo từ chữ JSON hay object, từ chối cả theme kèm danh sách mọi lỗi.
   save(id: string, given: unknown): Theme {
      let value = given;
      if (typeof given === 'string') {
         if (Buffer.byteLength(given) > THEME_LIMITS.bytes) throw new Problem('Theme lớn hơn 64 KiB.', 'The theme is larger than 64 KiB.');
         try {
            value = JSON.parse(given);
         } catch (cause) {
            throw new Problem(`Theme không phải JSON hợp lệ: ${(cause as Error).message}`, `The theme is not valid JSON: ${(cause as Error).message}`);
         }
      }
      const { theme, problems } = checkTheme(value, id || undefined);
      if (!theme) {
         const list = problems.map((problem) => `- ${problem}`).join('\n');
         throw new Problem(`Theme không hợp lệ:\n${list}`, `The theme is not valid:\n${list}`);
      }
      this.folder();
      writeFileSync(join(this.root, `${theme.id}.json`), `${JSON.stringify(theme, null, 3)}\n`);
      if (this.activeId() === theme.id) this.changed();
      return theme;
   }

   apply(id: string): Theme {
      const theme = this.get(id);
      this.folder();
      writeFileSync(join(this.root, 'active.json'), `${JSON.stringify({ id: theme.id })}\n`);
      this.changed();
      return theme;
   }

   // Back to following the Flowie page. VI: Quay lại theo trang Flowie.
   reset() {
      rmSync(join(this.root, 'active.json'), { force: true });
      this.changed();
   }

   remove(id: string) {
      if (PRESETS.some((theme) => theme.id === id)) throw new Problem('Không xoá được theme dựng sẵn.', 'A built-in theme cannot be removed.');
      if (!THEME_ID.test(id)) throw new Problem('Không có theme này.', `There is no theme "${id}".`);
      const wasActive = this.activeId() === id;
      rmSync(join(this.root, `${id}.json`), { force: true });
      if (wasActive) this.reset();
   }

   // The theme in use with its wallpaper read, or null to follow the page. A theme that has become invalid, or a
   // wallpaper that is missing, too big, a link or not a picture, falls back without it instead of failing the pane.
   // VI: Theme đang dùng kèm hình nền đã đọc, hoặc null để theo trang. Theme đã thành sai thì quay về theo trang; hình nền
   // VI: thiếu, quá lớn, là link hay không phải ảnh thì bỏ hình nền, thay vì làm hỏng pane.
   active(): ActiveTheme | null {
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
      try {
         const stat = lstatSync(file);
         const mime = MIME[extname(file).toLowerCase()];
         if (!stat.isFile() || stat.size > THEME_LIMITS.wallpaperBytes || !mime) return theme;
         return { ...theme, wallpaperUrl: `data:${mime};base64,${readFileSync(file).toString('base64')}` };
      } catch {
         return theme;
      }
   }

   // Makes the folder on the first save or apply and watches it from then on. VI: Tạo thư mục ở lần lưu hay áp dụng đầu tiên và theo dõi nó từ đó.
   private folder() {
      mkdirSync(this.root, { recursive: true });
      if (this.watching) this.watch();
   }

   // A hand edit of a theme file reaches the pane without applying it again, as Antigravity reloads its theme
   // files. Quiet for a moment first: an editor writes a file in several steps. Nothing is watched, or made, while
   // the folder does not exist, so a daemon start leaves ~/.flowie alone.
   // VI: Sửa tay file theme tới được pane mà không cần áp dụng lại, như Antigravity nạp lại file theme. Đợi yên một chút
   // VI: trước: trình soạn thảo ghi file qua nhiều bước. Khi thư mục chưa có thì không theo dõi hay tạo gì, nên daemon khởi
   // VI: động không đụng tới ~/.flowie.
   watch() {
      this.watching = true;
      if (this.watcher) return;
      try {
         this.watcher = watch(this.root, { persistent: false }, () => {
            clearTimeout(this.timer);
            this.timer = setTimeout(this.changed, 200);
         });
         this.watcher.on('error', () => this.watcher?.close());
      } catch {
         // No folder yet, or no watching on this file system; the CLI and Settings still repaint.
         // VI: Chưa có thư mục, hoặc không theo dõi được trên hệ thống file này; CLI và Settings vẫn vẽ lại.
      }
   }

   // `flowie theme …`. VI: `flowie theme …`.
   run(command: string, options: Record<string, unknown>) {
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
            const theme = this.save(id, options.content);
            if (options.apply === true) this.apply(theme.id);
            return theme;
         }
         case 'theme.apply':
            return this.apply(id);
         case 'theme.reset':
            this.reset();
            return { following: 'the Flowie page (no theme applied)' };
         case 'theme.remove':
            this.remove(id);
            return { removed: id };
         default:
            throw new Problem('Không có lệnh này.', 'There is no such command.');
      }
   }
}
