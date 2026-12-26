// The words of a worker or of a task as they were written: every line, star, tag and space stays where it is, and only what is plainly
// a mark (a heading, a fenced block, `code`, **bold**) becomes its look. Full Markdown joins lines and takes stars and tags away.
// VI: Lời của worker hoặc của task đúng như đã viết: mọi dòng, dấu sao, thẻ và khoảng trắng ở nguyên chỗ, chỉ thứ rõ ràng là ký hiệu
// VI: (tiêu đề, khối có rào, `code`, **đậm**) mới thành định dạng. Markdown đầy đủ sẽ nối dòng và bỏ mất dấu sao, thẻ.
export type Written = string | { as: 'block' | 'code'; text: string } | { as: 'bold'; parts: Written[] };

const MARKS = /^```[^\n`]*\n([\s\S]*?)\n?^```[ \t]*$\n?|^#{1,6}[ \t]+(\S.*)$|(?<!`)`([^`\n]+)`(?!`)|(?<![\w*/])\*\*(?=[^\s*])([^*\n]*[^\s*])\*\*(?![\w*/])/gm;

export function written(text: string): Written[] {
   const parts: Written[] = [];
   let end = 0;
   for (const found of text.matchAll(MARKS)) {
      const [all, block, heading, code, bold] = found;
      if (found.index > end) parts.push(text.slice(end, found.index));
      end = found.index + all.length;
      if (block !== undefined) parts.push({ as: 'block', text: block });
      else if (code !== undefined) parts.push({ as: 'code', text: code });
      else parts.push({ as: 'bold', parts: written((heading ?? bold)!) });
   }
   if (end < text.length) parts.push(text.slice(end));
   return parts;
}
