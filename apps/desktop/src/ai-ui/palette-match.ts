// What the command palette lists for what was typed: every word must be in the entry, and entries whose name, or own `word`,
// starts with it come first, then those with it in the name, then the rest, each in its own order.
// VI: Bảng lệnh liệt kê gì cho chữ đã gõ: mọi từ đều phải có trong mục; mục có tên, hoặc `word` riêng, bắt đầu bằng chữ đó đứng trước, rồi mục có
// VI: chữ đó trong tên, rồi phần còn lại, mỗi nhóm giữ thứ tự sẵn có.
export function matching<Entry extends { name: string; more?: string; word?: string }>(entries: Entry[], query: string, most = Infinity): Entry[] {
   const words = query.toLowerCase().split(/\s+/).filter(Boolean);
   if (!words.length) return entries.slice(0, most);
   const ranked: Entry[][] = [[], [], []];
   for (const entry of entries) {
      const name = entry.name.toLowerCase();
      const all = `${name} ${entry.more?.toLowerCase() ?? ''}`;
      if (!words.every((word) => all.includes(word))) continue;
      ranked[name.startsWith(words[0]) || entry.word?.toLowerCase().startsWith(words[0]) ? 0 : words.every((word) => name.includes(word)) ? 1 : 2].push(entry);
   }
   return ranked.flat().slice(0, most);
}
