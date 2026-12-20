export type ChatFile = { path: string; line?: number; column?: number };

// Drive letters belong to paths, but scheme URLs, device paths and UNC shares never reach the file opener.
// VI: Ký tự ổ đĩa thuộc đường dẫn, nhưng URL có scheme, đường dẫn thiết bị và UNC không đến trình mở file.
const drive = /^[a-z]:[\\/]/i;
const scheme = /^[a-z][a-z\d+.-]*:/i;
const controls = /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/;

export function chatWebUrl(text: string) {
   if (!/^https?:\/\//i.test(text) || controls.test(text) || !URL.canParse(text)) return;
   const url = new URL(text);
   if (!url.username && !url.password) return url;
}

// Prose is full of dotted words and slashes that are not files ("e.g", "Node.js", "console.log", "example.com",
// "and/or", "TCP/IP", "1/2"). Without an explicit Markdown link, a bare name links only with an extension from this
// list, and a relative path with a separator only with a ./, ../ or ~/ prefix or an extension on its last part. A
// :line suffix does not relax this, so "localhost:3000", "127.0.0.1:8080" and "10:30" stay text. Rooted paths always
// link. "log" and "com" are left out because "console.log" and "example.com" are words.
// shortcut: decided from the text alone, so a bare "App.js", "server.log" or "Makefile:4" is not linked; upgrade to
// an existence check through main if people miss them.
// VI: Văn bản có nhiều từ có dấu chấm và gạch chéo không phải file ("e.g", "Node.js", "console.log", "example.com",
// VI: "and/or", "TCP/IP", "1/2"). Không có link Markdown, tên trần chỉ thành link khi có phần mở rộng trong danh sách
// VI: này, và đường dẫn tương đối có gạch chéo chỉ khi bắt đầu bằng ./, ../ hay ~/ hoặc phần cuối có phần mở rộng.
// VI: Hậu tố :dòng không nới quy tắc này, nên "localhost:3000", "127.0.0.1:8080" và "10:30" vẫn là chữ. Đường dẫn
// VI: tuyệt đối luôn là link. Bỏ "log" và "com" vì "console.log" và "example.com" là từ thường.
const known = /\.(?:md|mdx|txt|json|jsonc|ya?ml|toml|ini|cfg|conf|env|csv|tsv|xml|html?|css|scss|less|[cm]?[jt]sx?|py|ipynb|rb|go|rs|java|kts?|swift|c|h|cpp|hpp|cc|cs|php|sh|bash|zsh|ps1|psm1|bat|cmd|sql|prisma|graphql|proto|vue|svelte|dart|lua|lock|patch|diff|pdf|docx?|xlsx?|pptx?|png|jpe?g|gif|svg|webp|ico|bmp|mp[34]|wav|webm|zip|gz|tar|exe|msi|dll)$/i;
// Library names written like files: "Node.js", "Next.js", "Vue.js". VI: Tên thư viện viết như file: "Node.js", "Next.js".
const library = /^[A-Z][a-z]+\.js$/;

export function chatFileOf(text: string, explicit = false): ChatFile | undefined {
   const match = /^(.*?)(?::([1-9]\d*)(?::([1-9]\d*))?)?$/.exec(text.trim());
   if (!match) return;
   const [, path, row, col] = match;
   if (
      !path || /^[\\/]{2}|^\\|^#|^~(?![\\/])/.test(path) ||
      (!drive.test(path) && scheme.test(path)) ||
      /[<>|?*"]/.test(path) || controls.test(path) ||
      (drive.test(path) ? path.slice(2) : path).includes(':') ||
      /[\\/]$/.test(path) || /(?:^|[\\/])\.{1,2}$/.test(path)
   ) return;
   const line = row ? Number(row) : undefined;
   const column = col ? Number(col) : undefined;
   if ((line && !Number.isSafeInteger(line)) || (column && !Number.isSafeInteger(column))) return;
   if (!explicit && !drive.test(path) && !/^(?:\/|~[\\/]|\.{1,2}[\\/])/.test(path)) {
      const name = path.split(/[\\/]/).at(-1) ?? '';
      const named = /[\\/]/.test(path)
         ? /[\p{L}\p{N}_-]\.[\p{L}][\p{L}\d]{0,11}$/u.test(name)
         : known.test(name) && !library.test(name) && /^[\p{L}\p{N}_.-]+$/u.test(name);
      if (!named) return;
   }
   return { path, line, column };
}

// A Markdown link to a local file:/// URL, as older bot items wrote, becomes the same path the opener resolves.
// file://host/ (a network share) is left as is and refused like any other scheme.
// VI: Link Markdown tới URL file:/// cục bộ, như các item bot cũ đã viết, thành đúng đường dẫn mà trình mở phân giải.
// VI: file://host/ (thư mục mạng) giữ nguyên và bị từ chối như mọi scheme khác.
export function chatHrefFile(href: string) {
   return href.replace(/^file:\/\/\/(?=[a-z]:[\\/])/i, '').replace(/^file:\/\/(?=\/)/i, '');
}

// In prose a whitespace-delimited path can be extensionless. For paths with spaces, a quoted or inline-code
// path supplies its own boundary. An unquoted rooted path can also use a filename extension as its boundary.
// VI: Trong văn bản, đường dẫn ngăn cách bằng khoảng trắng có thể không có phần mở rộng. Với đường dẫn có
// VI: khoảng trắng, dấu nháy hoặc code nội tuyến xác định ranh giới. Đường dẫn tuyệt đối không có dấu nháy
// VI: cũng có thể dùng phần mở rộng của tên file để xác định ranh giới.
// The folders repeat lazily, so the path ends at the first file name with an extension and a following
// "and updated docs/x.md" is not swallowed into it.
// VI: Phần thư mục lặp kiểu lazy, nên đường dẫn dừng ở tên file đầu tiên có phần mở rộng và đoạn
// VI: "and updated docs/x.md" phía sau không bị nuốt vào.
const rootedWithSpaces = /^(?:[a-z]:[\\/]|~?\/)(?![\\/])(?:[\p{L}\p{N}_.@+-]+(?: [\p{L}\p{N}_.@+-]+)*[\\/])*?[\p{L}\p{N}_.@+-]+(?: [\p{L}\p{N}_.@+-]+)*\.[a-z][a-z\d]{0,11}(?::[1-9]\d*(?::[1-9]\d*)?)?(?=$|[\s,;!.)\]}])/iu;

export function* chatTextLinks(text: string) {
   const tokens = /(^|[\s(\[{<])(?:(["“‘'])([^"”’'\r\n]+)["”’']|([^\s<>"“”‘’'(\[{]+))/gu;
   let end = 0;
   for (const match of text.matchAll(tokens)) {
      const quoted = match[3];
      const start = match.index + match[1].length + (quoted ? 1 : 0);
      if (start < end) continue;
      const rooted = !quoted && rootedWithSpaces.exec(text.slice(start))?.[0];
      const target = quoted ?? (rooted || match[4].replace(/[,;!?)}\].]+$/, '').replace(/:$/, ''));
      if (!chatWebUrl(target) && !chatFileOf(target)) continue;
      end = start + target.length;
      yield { start, target };
   }
}
