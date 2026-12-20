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
   if (!explicit && !/[\\/]/.test(path) && !/(?:^\.|[\p{L}\p{N}_-]\.)[\p{L}][\p{L}\d]{0,11}$/u.test(path) && !line) return;
   return { path, line, column };
}

// In prose a whitespace-delimited path can be extensionless. For paths with spaces, a quoted or inline-code
// path supplies its own boundary. An unquoted rooted path can also use a filename extension as its boundary.
// VI: Trong văn bản, đường dẫn ngăn cách bằng khoảng trắng có thể không có phần mở rộng. Với đường dẫn có
// VI: khoảng trắng, dấu nháy hoặc code nội tuyến xác định ranh giới. Đường dẫn tuyệt đối không có dấu nháy
// VI: cũng có thể dùng phần mở rộng của tên file để xác định ranh giới.
const rootedWithSpaces = /^(?:[a-z]:[\\/]|~?\/)(?![\\/])(?:[\p{L}\p{N}_.@+-]+(?: [\p{L}\p{N}_.@+-]+)*[\\/])*[\p{L}\p{N}_.@+-]+(?: [\p{L}\p{N}_.@+-]+)*\.[a-z][a-z\d]{0,11}(?::[1-9]\d*(?::[1-9]\d*)?)?(?=$|[\s,;!.)\]}])/iu;

export function* chatTextLinks(text: string) {
   const tokens = /(^|[\s(\[{<])(?:(["“'])([^"”'\r\n]+)["”']|([^\s<>"“”'(\[{]+))/gu;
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
