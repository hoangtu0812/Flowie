// Lines added and removed in a unified diff. VI: Số dòng thêm và bớt trong một unified diff.
export function diffCounts(diff: string) {
   let added = 0;
   let removed = 0;
   for (const line of diff.split('\n')) {
      if (line.startsWith('+') && !line.startsWith('+++')) added += 1;
      else if (line.startsWith('-') && !line.startsWith('---')) removed += 1;
   }
   return { added, removed };
}

// A longer change keeps only its words, which the chat already has. VI: Thay đổi dài hơn thì chỉ giữ phần chữ, vốn chat đã có.
const MOST_PATCH = 60_000;

// The hunks Claude Code hands over with the result of an edit. VI: Các hunk Claude Code gửi kèm kết quả của một lần sửa.
export function patchText(hunks: unknown): string | undefined {
   if (!Array.isArray(hunks) || !hunks.length) return undefined;
   const parts: string[] = [];
   for (const { oldStart, oldLines, newStart, newLines, lines } of hunks as Record<string, unknown>[]) {
      if (![oldStart, oldLines, newStart, newLines].every(Number.isInteger) || !Array.isArray(lines)) return undefined;
      parts.push(`@@ -${oldStart},${oldLines} +${newStart},${newLines} @@`, ...lines.map(String));
   }
   const text = parts.join('\n');
   return text.length > MOST_PATCH ? undefined : text;
}

// One edit as a hunk, from the file as it is right after it: the lines both sides begin and end with are not part of the change.
// Undefined when the new words are not in the file, or in more than one place, since the numbers would be a guess.
// VI: Một lần sửa dưới dạng hunk, dựa vào file ngay sau khi sửa: những dòng đầu và cuối giống nhau ở hai phía không thuộc phần thay
// VI: đổi. Undefined khi chữ mới không có trong file, hoặc có ở nhiều chỗ, vì khi đó số dòng chỉ là đoán.
export function hunkOf(file: string, before: string, after: string): string | undefined {
   const [whole, old, now] = [file, before, after].map((text) => text.replace(/\r\n/g, '\n')) as [string, string, string];
   const at = now ? whole.indexOf(now) : -1;
   if (at < 0 || whole.indexOf(now, at + 1) >= 0) return undefined;
   // The file around the edit, so an edit inside a line shows the whole line. VI: Phần file quanh lần sửa, để lần sửa giữa dòng hiện cả dòng.
   const start = whole.lastIndexOf('\n', at - 1) + 1;
   const end = at + now.length;
   const stop = whole.indexOf('\n', now.endsWith('\n') ? end - 1 : end);
   const [head, tail] = [at ? whole.slice(start, at) : '', whole.slice(end, stop < 0 ? undefined : Math.max(stop, end))];
   const side = (text: string) => {
      const all = head + text + tail;
      return all === '' ? [] : all.replace(/\n$/, '').split('\n');
   };
   const [removed, added] = [side(old), side(now)];
   const first = at ? whole.slice(0, start).split('\n').length : 1;
   let same = 0;
   while (same < added.length && same < removed.length && added[same] === removed[same]) same++;
   let last = 0;
   while (last < added.length - same && last < removed.length - same && added.at(-1 - last) === removed.at(-1 - last)) last++;
   // One line of what stays on either side. VI: Mỗi phía một dòng của phần giữ nguyên.
   const lead = added.slice(Math.max(0, same - 1), same);
   const rest = last ? [added[added.length - last]!] : [];
   const [gone, come] = [removed.slice(same, removed.length - last), added.slice(same, added.length - last)];
   if (!gone.length && !come.length) return undefined;
   const from = first + same - lead.length;
   const text = [
      `@@ -${from},${lead.length + gone.length + rest.length} +${from},${lead.length + come.length + rest.length} @@`,
      ...lead.map((line) => ` ${line}`), ...gone.map((line) => `-${line}`), ...come.map((line) => `+${line}`), ...rest.map((line) => ` ${line}`),
   ].join('\n');
   return text.length > MOST_PATCH ? undefined : text;
}
