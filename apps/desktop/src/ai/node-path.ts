// Which Node runs a script, by its full path on Windows: there, a bare `node` may first be looked for in the folder
// the command runs in, which is a repository other people write to. Elsewhere only PATH is searched. Without a Node on
// PATH the bare name is given back, so starting it fails as "not found".
// VI: Node nào chạy một script, bằng đường dẫn đầy đủ trên Windows: ở đó, tên `node` trần có thể được tìm trước tiên trong thư
// VI: mục đang chạy lệnh, tức một repository có người khác ghi vào. Hệ khác chỉ tìm trong PATH. Không có Node trong PATH thì trả
// VI: lại tên trần, để việc mở nó báo lỗi "không tìm thấy".
import { existsSync } from 'node:fs';
import { delimiter, isAbsolute, join } from 'node:path';

export function nodeOn(PATH = process.env.PATH ?? '') {
   if (process.platform !== 'win32') return 'node';
   const folders = PATH.split(delimiter).map((folder) => folder.replace(/^"|"$/g, ''));
   return folders.filter(isAbsolute).map((folder) => join(folder, 'node.exe')).find((file) => existsSync(file)) ?? 'node';
}
