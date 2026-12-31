// What a file tab shows and saves (DTD-2015): text with what is needed to write it back as it was (its encoding and
// line endings), and pictures. A save never goes over a file that changed since it was read, and never leaves the worktree.
// VI: Những gì tab file hiện và lưu (DTD-2015): chữ kèm thứ cần để ghi lại đúng như cũ (bảng mã và kiểu xuống dòng), và ảnh.
// VI: Lưu không bao giờ đè lên file đã đổi kể từ lúc đọc, và không bao giờ ra ngoài worktree.
import { createHash } from 'node:crypto';
import { lstat, readFile, realpath, stat } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { fileInChatRoot } from './chat-file';
import { modesOf, setMode } from './disk';
import { Problem } from './git';
import { inside, MOST_BYTES } from './source';
import type { OpenedFile, SavedFile } from './types';
import { writeWhole } from './whole-file';

const MOST_PICTURE = 20_000_000;
const PICTURES: Record<string, string> = {
   png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
   bmp: 'image/bmp', ico: 'image/x-icon', svg: 'image/svg+xml',
};
const ending = (file: string) => /\.([a-z\d]+)$/i.exec(file)?.[1]?.toLowerCase() ?? '';
const hashOf = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

// The real place of a file the interface names; a link inside the worktree must not lead out of it.
// VI: Vị trí thật của file giao diện nêu; liên kết trong worktree không được dẫn ra ngoài.
export async function realInside(root: string, file: string) {
   const named = inside(root, file);
   const [realRoot, folder] = await Promise.all([realpath(root), realpath(dirname(named))]);
   // A file that is gone has no real path of its own, its folder does. VI: File đã mất không còn đường dẫn thật, thư mục của nó thì còn.
   const gone = await lstat(named).then(() => false, (cause) => cause.code === 'ENOENT');
   const full = gone ? join(folder, basename(named)) : await realpath(named);
   if (!fileInChatRoot(realRoot, full)) throw new Problem('File này nằm ngoài worktree.', 'This file is outside the worktree.');
   return full;
}

// UTF-8 with or without its mark, and UTF-16 with one. Other bytes are shown as well as they can be, and not edited:
// writing them back would change them.
// VI: UTF-8 có hoặc không có dấu đầu file, và UTF-16 có dấu. Byte khác được hiện tốt nhất có thể và không cho sửa: ghi lại
// VI: sẽ làm chúng thay đổi.
type Encoding = 'utf8' | 'utf8-bom' | 'utf16le';
function decode(bytes: Buffer): { text: string; encoding?: Encoding } {
   if (bytes[0] === 0xff && bytes[1] === 0xfe) return { text: bytes.subarray(2).toString('utf16le'), encoding: bytes.length % 2 ? undefined : 'utf16le' };
   if (bytes.subarray(0, 8000).includes(0)) throw new Problem('File nhị phân, không hiện được.', 'This is a binary file.');
   const marked = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
   const body = marked ? bytes.subarray(3) : bytes;
   const text = body.toString('utf8');
   return { text, encoding: Buffer.from(text).equals(body) ? (marked ? 'utf8-bom' : 'utf8') : undefined };
}
const encode = (text: string, encoding: Encoding) =>
   encoding === 'utf16le' ? Buffer.from(`\ufeff${text}`, 'utf16le') : Buffer.from(encoding === 'utf8-bom' ? `\ufeff${text}` : text);

// The editor knows only `\n`. Lines before and after what was changed keep their own endings; new lines take the most used.
// VI: Ô sửa chỉ biết `\n`. Các dòng trước và sau phần đã sửa giữ kiểu xuống dòng của mình; dòng mới lấy kiểu dùng nhiều nhất.
export function withEndings(before: string, edited: string) {
   const split = (text: string) => text.split(/(?<=\n)/);
   const old = split(before);
   const now = split(edited.replace(/\r\n/g, '\n'));
   const same = (a: string, b: string) => a.replace(/\r\n$/, '\n') === b;
   const windows = old.filter((line) => line.endsWith('\r\n')).length * 2 > old.filter((line) => line.endsWith('\n')).length;
   let start = 0;
   while (start < old.length && start < now.length && same(old[start]!, now[start]!)) start += 1;
   let end = 0;
   while (end < old.length - start && end < now.length - start && same(old[old.length - 1 - end]!, now[now.length - 1 - end]!)) end += 1;
   // As many lines as before: each keeps the ending of the one it stands for, also in a file that mixes both.
   // A last line had none to keep. VI: Vẫn bằng ấy dòng: mỗi dòng giữ kiểu xuống dòng của dòng mà nó thay, kể cả trong file lẫn cả hai kiểu.
   // VI: Dòng cuối thì không có kiểu nào để giữ.
   const was = old.length === now.length ? old : [];
   return [
      ...old.slice(0, start),
      ...now.slice(start, now.length - end).map((line, index) => ((was[start + index]?.endsWith('\n') ? was[start + index]!.endsWith('\r\n') : windows) ? line.replace(/\n$/, '\r\n') : line)),
      ...old.slice(old.length - end),
   ].join('');
}

const endingsOf = (text: string) => {
   const windows = text.includes('\r\n');
   return /(?<!\r)\n/.test(text) ? (windows ? 'mixed' : 'lf') : windows ? 'crlf' : undefined;
};

export async function openFile(root: string, file: string, asText = false): Promise<OpenedFile> {
   const full = await realInside(root, file);
   const info = await stat(full);
   if (!info.isFile()) throw new Problem('Đây không phải một file.', 'This is not a file.');
   const { size } = info;
   const kind = ending(file);
   if (kind === 'pdf') return { kind: 'pdf', size };
   if (PICTURES[kind] && !asText) {
      if (size > MOST_PICTURE) return { kind: 'large', size };
      return { kind: 'picture', size, data: `data:${PICTURES[kind]};base64,${(await readFile(full)).toString('base64')}` };
   }
   if (size > MOST_BYTES) return { kind: 'large', size };
   const bytes = await readFile(full);
   const { text, encoding } = decode(bytes);
   // A text box turns a lone \r into \n, so such a file is only shown. VI: Ô nhập đổi \r đứng riêng thành \n, nên file như vậy chỉ xem.
   return { kind: 'text', size, text: text.replace(/\r\n/g, '\n'), endings: endingsOf(text), version: hashOf(bytes), editable: !!encoding && !/\r(?!\n)/.test(text) };
}

// `version` is the file as it was read when the edit began. VI: `version` là file như lúc đọc khi bắt đầu sửa.
export async function saveFile(root: string, file: string, text: string, version: string): Promise<SavedFile> {
   const full = await realInside(root, file);
   const bytes = await readFile(full).catch((cause) => {
      if (cause.code === 'ENOENT') return undefined;
      throw cause;
   });
   const found = bytes ? hashOf(bytes) : '';
   if (found !== version) return { version: found, conflict: true };
   const before = bytes ? decode(bytes) : { text: '', encoding: 'utf8' as const };
   if (!before.encoding) throw new Problem('File này không phải UTF-8 nên không sửa được ở đây.', 'This file is not UTF-8, so it cannot be edited here.');
   const next = encode(withEndings(before.text, text), before.encoding);
   if (next.length > MOST_BYTES * 2) throw new Problem('File quá lớn để lưu ở đây.', 'This file is too large to save here.');
   const [folder, name] = [dirname(full), basename(full)];
   const mode = (await modesOf(folder, [name])).get(name);
   writeWhole(full, next, mode === undefined ? {} : { mode: mode & 0o7777 });
   if (mode !== undefined) await setMode(folder, name, mode & 0o7777);
   return { version: hashOf(next) };
}
