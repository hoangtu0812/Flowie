// Where an edit landed, for the agents that only say what it changed (DTD-2155): the file is read right after the edit.
// VI: Lần sửa nằm ở đâu, cho các agent chỉ nói đã đổi chữ gì (DTD-2155): file được đọc ngay sau lần sửa.
import { readFile, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { hunkOf } from './diff';

const MOST_BYTES = 2_000_000;

export async function editPatch(root: string, { file_path: path, old_string: before, new_string: after }: Record<string, unknown>) {
   if (typeof path !== 'string' || !path || typeof before !== 'string' || typeof after !== 'string') return undefined;
   try {
      const file = resolve(root, path);
      if ((await stat(file)).size > MOST_BYTES) return undefined;
      return hunkOf(await readFile(file, 'utf8'), before, after);
   } catch {
      // Gone or not readable: the card shows the words without numbers. VI: Đã mất hoặc không đọc được: thẻ hiện chữ mà không có số dòng.
      return undefined;
   }
}
