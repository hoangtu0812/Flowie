import { realpath, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { resolve, sep } from 'node:path';
import { chatFileOf } from './chat-links';
import { Problem } from './git';

const scripts = /\.(?:app|action|apk|appinstaller|application|appref-ms|appx|appxbundle|bat|bin|cmd|com|command|cpl|desktop|dll|dmg|exe|gadget|hta|inf|ins|isp|jar|jnlp|js|jse|mjs|cjs|ksh|lnk|msc|msi|msix|msixbundle|msp|mst|osx|out|pkg|pif|ps1|ps1xml|ps2|psc1|psc2|psd1|psm1|py|pyw|rb|reg|scf|scr|sct|sh|tool|url|vb|vbe|vbs|website|workflow|ws|wsf|wsh|zsh)$/i;
// Types the default app may open. Legacy .doc, .xls, .ppt, .rtf and OpenDocument files are left out: they can carry
// macros, and a local file has no download mark, so Office would not open it in Protected View.
// VI: Các loại được mở bằng ứng dụng mặc định. Bỏ .doc, .xls, .ppt, .rtf và OpenDocument: chúng có thể chứa macro, và
// VI: file cục bộ không có dấu tải về nên Office không mở chúng ở Protected View.
const documents = /\.(?:avif|bmp|csv|docx|gif|heic|ico|jpe?g|json|log|md|mp[34]|pdf|png|pptx|tiff?|toml|tsv|txt|wav|web[mp]|xlsx|ya?ml)$/i;
// Documents the Files tab can show as text; other document and media types (a deck, a PDF, an image) open through
// the menu even inside the root, because the tab cannot draw them.
// VI: Tài liệu tab Files hiện được dạng chữ; các loại tài liệu và media khác (slide, PDF, ảnh) mở qua menu kể cả khi
// VI: nằm trong thư mục gốc, vì tab không vẽ được chúng.
const texts = /\.(?:csv|json|log|md|toml|tsv|txt|ya?ml)$/i;
const windows = process.platform === 'win32';
const drive = /^[a-z]:[\\/]/i;
const network = /^[\\/]{2}/;
const device = /^(?:CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³]|CONIN\$|CONOUT\$)(?:[. ]|$)/i;

export function missingChatFile() {
   return new Problem('Không tìm thấy file.', 'File not found.');
}

// The Files tab takes a path relative to its root. Main supplies canonical paths, so a sibling
// with the same prefix or a symlink out of the root must still stay outside the tab.
// VI: Tab Files nhận đường dẫn tương đối với thư mục gốc. Tiến trình chính dùng đường dẫn thật
// VI: nên thư mục anh em có cùng tiền tố hoặc symlink trỏ ra ngoài vẫn nằm ngoài phạm vi tab.
// A root inside WSL has the separators of Windows, but the letters of Linux: `A` and `a` are two files there.
// VI: Thư mục gốc trong WSL dùng dấu phân cách của Windows nhưng tên như Linux: ở đó `A` và `a` là hai file.
export function fileInChatRoot(root: string, file: string) {
   const windowsPath = drive.test(root);
   const normalize = (path: string) => windowsPath || network.test(root) ? path.replaceAll('\\', '/') : path;
   const prefix = normalize(root).replace(/\/+$/, '') + '/';
   const path = normalize(file);
   const compare = (path: string) => windowsPath ? path.toLowerCase() : path;
   return compare(path).startsWith(compare(prefix)) ? path.slice(prefix.length) || undefined : undefined;
}

// Resolve against a root chosen by main, and classify both the named file and its real target. Only the
// canonical path can be passed to the shell. Unknown file associations never receive a default-open action.
// VI: Phân giải theo thư mục gốc do tiến trình chính chọn và kiểm tra cả đường dẫn được nêu lẫn đích thật.
// VI: Chỉ đường dẫn thật mới được giao cho shell. Loại file chưa biết không có thao tác mở mặc định.
export async function inspectChatFile(root: string, reference: string) {
   const target = chatFileOf(reference, true);
   if (!target || (!windows && drive.test(target.path))) throw missingChatFile();
   const parts = target.path.split(/[\\/]/);
   if (windows && parts.some((part) => device.test(part) || (part !== '.' && part !== '..' && /[. ]$/.test(part)))) {
      throw missingChatFile();
   }
   const input = target.path.replaceAll('\\', sep);
   const candidate = /^~[\\/]/.test(input)
      ? resolve(homedir(), input.slice(2))
      : resolve(root, input);
   if (network.test(candidate)) throw missingChatFile();

   try {
      const [realRoot, full] = await Promise.all([realpath(root), realpath(candidate)]);
      if (network.test(full)) throw missingChatFile();
      const info = await stat(full);
      const executable = scripts.test(candidate) || scripts.test(full) || (!windows && !!(info.mode & 0o111));
      if (!info.isFile() && !info.isDirectory()) throw missingChatFile();
      const inside = fileInChatRoot(realRoot, full);
      return {
         full,
         tab: inside && info.isFile() && !executable && (texts.test(full) || !documents.test(full)) ? { ...target, path: inside } : undefined,
         openWithDefault: info.isFile() && !executable && documents.test(candidate) && documents.test(full),
      };
   } catch (cause) {
      if (['ENOENT', 'ENOTDIR', 'ELOOP'].includes((cause as NodeJS.ErrnoException).code ?? '')) throw missingChatFile();
      throw cause;
   }
}
