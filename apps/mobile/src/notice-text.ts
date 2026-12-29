// The text of a licence for a narrow screen: its own lines are cut for 80 columns, so those of one paragraph run on, while lists, titles
// and copyright lines stay on theirs. No word changes. A `rule` is a line drawn with signs.
// VI: Văn bản giấy phép cho màn hẹp: dòng gốc được cắt cho 80 cột, nên các dòng của một đoạn được nối liền, còn danh sách, tiêu đề và dòng
// VI: bản quyền vẫn đứng riêng. Không đổi chữ nào. `rule` là dòng kẻ vẽ bằng ký hiệu.
export type Paragraph = { text: string; rule?: boolean };
const RULE = /^\s*[-=_*#~]{5,}\s*$/;
const OWN_LINE = /^\s*([-*•·]\s|#|\/\/|\(?[0-9a-z]{1,3}[.)]\s|copyright|\(c\)|©|files:)/i;

export function paragraphs(text: string): Paragraph[] {
   const all: Paragraph[] = [];
   let before = '';
   for (const line of text.split('\n')) {
      const last = all.at(-1);
      if (RULE.test(line)) all.push({ text: line.trim(), rule: true });
      else if (line.trim()) {
         const joined = before.trimEnd().length >= 50 && !OWN_LINE.test(line);
         // A list of hundreds of lines is cut into pieces, so that the page draws only those in sight. VI: Danh sách hàng trăm dòng được chia nhỏ, để trang chỉ vẽ phần đang nhìn thấy.
         if (!before.trim() || !last || last.rule || (!joined && last.text.length > 1500)) all.push({ text: line.trim() });
         else last.text += (joined ? ' ' : '\n') + line.trim();
      }
      before = line;
   }
   return all;
}
