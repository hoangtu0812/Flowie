// Finds the TeX in a chat answer. Agents write it as `$…$`, `$$…$$`, `\(…\)` or `\[…\]`, among prices ("$5 and $10"),
// shell variables ("$HOME") and escaped brackets, which have to stay text.
// VI: Tìm công thức TeX trong câu trả lời của chat. Agent viết nó dạng `$…$`, `$$…$$`, `\(…\)` hoặc `\[…\]`, lẫn với giá tiền
// VI: ("$5 and $10"), biến shell ("$HOME") và dấu ngoặc được thoát, những thứ phải giữ là chữ.
// This file has no Node or DOM dependency: the interface and the tests both load it.
// VI: File này không phụ thuộc Node hay DOM: cả giao diện lẫn test đều nạp nó.

// TeX has a command, a sub- or superscript or an equation, or is one letter.
// VI: TeX có lệnh, chỉ số trên hoặc dưới, hay đẳng thức, hoặc là một chữ cái.
const isTex = (text: string) => /\\[a-z]+|[\^_=]/i.test(text) || /^\s*[a-z]\s*$/i.test(text);

// A fenced block (closed or still being written) or code in a line, which are passed over whole.
// VI: Khối có rào (đã đóng hoặc còn đang viết) hoặc code trong dòng, được bỏ qua nguyên khối.
const CODE = /(?<=^|\n)[ \t>]*(`{3,}|~{3,})[\s\S]*?(?:\n[ \t>]*\1|$)|(?<!`)(`+)(?!`)[\s\S]*?[^`]\2(?!`)/;
// What a pair holds, without an empty line. The limit keeps an answer with many openings and no end quick to read.
// VI: Phần nằm trong một cặp, không có dòng trống. Giới hạn giúp câu trả lời có nhiều dấu mở mà không đóng vẫn đọc nhanh.
const INSIDE = /((?:(?!\n\s*\n)[\s\S]){1,2000}?)/;
const PAIRS = new RegExp(
   [CODE, /\\\(/.source + INSIDE.source + /\\\)/.source, /\\\[/.source + INSIDE.source + /\\\]/.source, /\$\$/.source + INSIDE.source + /\$\$/.source]
      .map((part) => (typeof part === 'string' ? part : part.source))
      .join('|'),
   'g'
);
const SINGLE = new RegExp(`${CODE.source}|${/(?<![\\$\w])\$(?![\s$])([^$\n]*[^\s$\\])\$(?![\w$])/.source}`, 'g');

// `text` is the answer with its TeX brackets written as `$$`, which is as long, so places in it stay the same. `single`
// says that a single `$` starts TeX in this answer.
// VI: `text` là câu trả lời với ngoặc TeX viết thành `$$`, dài bằng nhau nên vị trí trong đó không đổi. `single` nói rằng một
// VI: dấu `$` mở đầu TeX trong câu trả lời này.
export function mathOf(answer: string) {
   const text = answer.replace(
      PAIRS,
      (all: string, _fence?: string, _ticks?: string, round?: string, square?: string, dollars?: string, at = 0) => {
         const inside = round ?? square ?? dollars;
         if (inside === undefined || !isTex(inside)) return all;
         // `$$` makes a block only alone on its lines. Anywhere else a line break would open a block that never ends, with
         // the rest of the answer in it.
         // VI: `$$` chỉ tạo khối khi đứng một mình trên dòng. Ở chỗ khác, dấu xuống dòng sẽ mở một khối không bao giờ đóng,
         // VI: nuốt luôn phần còn lại của câu trả lời.
         const alone =
            /^[ \t]*\n[\s\S]*\n[ \t>]*$/.test(inside) &&
            /^[ \t>]*$/.test(answer.slice(answer.lastIndexOf('\n', at - 1) + 1, at)) &&
            /^[ \t]*(?:\n|$)/.test(answer.slice(at + all.length));
         return `$$${alone ? inside : inside.replaceAll('\n', ' ')}$$`;
      }
   );
   const single = [...text.matchAll(SINGLE)].some(([, , , inside]) => inside !== undefined && isTex(inside));
   return { text, single };
}
