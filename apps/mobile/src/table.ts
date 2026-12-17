// Keep escaped pipes and single-backtick code inside a cell. Only a matching separator
// commits a streamed header to a table. Limit columns to avoid expanding short rows excessively.
// VI: Giữ dấu gạch đứng đã thoát và mã trong cặp dấu nháy ngược trong cùng ô. Chỉ nhận bảng khi
// dòng phân cách khớp tiêu đề đang nhận. Giới hạn số cột để tránh mở rộng quá mức các dòng ngắn.
function cells(line: string) {
   const parts = line.trim().match(/\x60[^\x60]*\x60|\\\||\||[^\x60|\\]+|./g) ?? [];
   if (parts[0] === '|') parts.shift();
   if (parts.at(-1) === '|') parts.pop();
   const row = [''];
   for (const part of parts) {
      if (part === '|') row.push('');
      else row[row.length - 1] += part === '\\|' ? '|' : part;
   }
   return row.map((cell) => cell.trim());
}

export function tableHeader(line: string, separator?: string) {
   if (!line.includes('|') || !separator?.includes('|')) return;
   const header = cells(line);
   const rules = cells(separator);
   if (header.length <= 32 && rules.length === header.length && rules.every((rule) => /^:?-{3,}:?$/.test(rule))) return header;
}

export function tableRow(line: string, header: string[]) {
   const values = cells(line);
   return header.map((_, index) => values[index] ?? '');
}
