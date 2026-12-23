// `@bot` in a bot's chat (DTD-1873): finding a bot or file while typing, and which picked bots the text still names.
// Bots are kept by id, so a name that repeats, holds spaces and accents or equals a file's name stays the one picked.
// VI: `@bot` trong chat của bot (DTD-1873): tìm bot hay file khi đang gõ, và những bot đã chọn mà chữ vẫn còn nhắc. Bot được
// VI: giữ theo id, nên tên trùng nhau, có khoảng trắng, có dấu hay giống tên file vẫn đúng bot đã chọn.
import type { Mention } from '../../ai/types';

// Without accents or case, so "soat" finds "Soát PR". VI: Bỏ dấu và hoa thường, để "soat" tìm ra "Soát PR".
export const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase();

// The text cut at each picked bot's name: the longest name wins, so "@Soát PR" is never taken for a bot named "Soát".
// VI: Chữ được cắt ở tên từng bot đã chọn: tên dài nhất thắng, nên "@Soát PR" không bao giờ bị hiểu là bot tên "Soát".
export function splitMentions(text: string, bots: Mention[]): { text: string; name?: string }[] {
   const names = [...new Set(bots.map(({ name }) => name))].sort((a, b) => b.length - a.length);
   const parts: { text: string; name?: string }[] = [];
   let from = 0;
   for (let at = text.indexOf('@'); at >= 0; at = text.indexOf('@', at + 1)) {
      if (at > 0 && !/\s/.test(text[at - 1])) continue;
      const name = names.find((one) => text.startsWith(one, at + 1) && !/^[\p{L}\p{N}_/\\]/u.test(text.slice(at + 1 + one.length)));
      if (!name) continue;
      if (at > from) parts.push({ text: text.slice(from, at) });
      from = at + 1 + name.length;
      parts.push({ text: text.slice(at, from), name });
      at = from - 1;
   }
   if (from < text.length) parts.push({ text: text.slice(from) });
   return parts;
}

// The picked bots the text still names; of two with one name, the later picks stay. VI: Các bot đã chọn mà chữ còn nhắc;
// VI: hai bot cùng tên thì giữ các lần chọn sau.
export function stillNamed(text: string, picked: Mention[]) {
   const left = new Map<string, number>();
   for (const { name } of splitMentions(text, picked)) if (name) left.set(name, (left.get(name) ?? 0) + 1);
   return picked
      .toReversed()
      .filter(({ name }) => {
         const count = left.get(name) ?? 0;
         left.set(name, count - 1);
         return count > 0;
      })
      .toReversed();
}
