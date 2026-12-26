// What the command palette lists for what was typed: every word must be in the entry, and entries whose name, or own `word`,
// starts with it come first, then those with it in the name, then the rest, each in its own order.
// VI: Bảng lệnh liệt kê gì cho chữ đã gõ: mọi từ đều phải có trong mục; mục có tên, hoặc `word` riêng, bắt đầu bằng chữ đó đứng trước, rồi mục có
// VI: chữ đó trong tên, rồi phần còn lại, mỗi nhóm giữ thứ tự sẵn có.
// Accents and case do not count: "giao dien" finds "Giao diện". VI: Không tính dấu và hoa thường: "giao dien" tìm ra "Giao diện".
export const plain = (text: string) =>
   text
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/đ/g, 'd');

export function matching<Entry extends { name: string; more?: string; word?: string }>(entries: Entry[], query: string, most = Infinity): Entry[] {
   const words = plain(query).split(/\s+/).filter(Boolean);
   if (!words.length) return entries.slice(0, most);
   const ranked: Entry[][] = [[], [], []];
   for (const entry of entries) {
      const name = plain(entry.name);
      const all = `${name} ${plain(entry.more ?? '')}`;
      if (!words.every((word) => all.includes(word))) continue;
      ranked[name.startsWith(words[0]) || plain(entry.word ?? '').startsWith(words[0]) ? 0 : words.every((word) => name.includes(word)) ? 1 : 2].push(entry);
   }
   return ranked.flat().slice(0, most);
}
