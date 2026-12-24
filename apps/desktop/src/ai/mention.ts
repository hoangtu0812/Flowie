// Where a text names somebody with `@`: a whole name in any case, the longest one that fits, so "@Soát PR" is not taken
// for a bot named "Soát", and never part of an address or a path. Shared by the daemon, which wakes the bots named in a
// group chat, and the pane, which draws them in colour.
// VI: Chỗ một văn bản nhắc ai đó bằng `@`: trọn tên, không phân biệt hoa thường, tên dài nhất khớp, nên "@Soát PR" không bị hiểu
// VI: là bot tên "Soát", và không bao giờ là một phần của địa chỉ hay đường dẫn. Dùng chung cho daemon, nơi đánh thức các bot
// VI: được nhắc trong group chat, và cho pane, nơi tô màu chúng.
export function mentionsAt(text: string, names: string[]): { start: number; end: number; name: string }[] {
   const longest = names.map((name) => ({ name, key: name.normalize('NFC').toLowerCase() })).sort((one, other) => other.key.length - one.key.length);
   const found: { start: number; end: number; name: string }[] = [];
   for (let at = text.indexOf('@'); at >= 0; at = text.indexOf('@', at + 1)) {
      if (at > 0 && /[\p{L}\p{N}_/.@]/u.test(text[at - 1])) continue;
      const one = longest.find(({ key }) => text.slice(at + 1, at + 1 + key.length).toLowerCase() === key && !/^[\p{L}\p{N}_/\\]/u.test(text.slice(at + 1 + key.length)));
      if (one) found.push({ start: at, end: at + 1 + one.key.length, name: one.name });
   }
   return found;
}
