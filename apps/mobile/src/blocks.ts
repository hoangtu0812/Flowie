// Reads the Markdown agents write into blocks for markdown.tsx to draw. Free of React Native, so
// scripts/check-blocks.mjs can test it in Node.
// VI: Đọc Markdown mà agent viết thành các khối để markdown.tsx vẽ. Không phụ thuộc React Native, để
// VI: scripts/check-blocks.mjs kiểm thử được bằng Node.
import { linkPieces } from './places.ts';
import { tableHeader, tableRow } from './table.ts';

export type ListItem = { text: string; depth: number; mark: string };
export type Block =
   | { kind: 'table'; rows: string[][] }
   | { kind: 'heading'; level: number; text: string }
   | { kind: 'paragraph'; text: string }
   | { kind: 'list'; items: ListItem[] }
   | { kind: 'code'; text: string; diagram?: boolean }
   | { kind: 'quote'; text: string };

// The words of a line by how they are drawn. Bold, italic and link words may hold code, so what draws them reads their own words again.
// VI: Chữ của một dòng theo cách vẽ. Chữ đậm, nghiêng và liên kết có thể chứa mã, nên nơi vẽ sẽ đọc tiếp chữ bên trong chúng.
export type Span = { kind: 'text' | 'code' | 'bold' | 'italic' | 'link'; text: string; to?: string };
// `to` is where a press goes: the target of a link, a bare address, or, where `worktreeId` tells whose files are meant, a path. Code has one only
// when it is nothing but an address or a path, so a command stays code.
// VI: `to` là nơi sẽ mở khi chạm: đích của liên kết, địa chỉ viết trần, hoặc đường dẫn khi `worktreeId` cho biết đó là file của đâu. Chữ mã chỉ có
// VI: `to` khi nó chỉ gồm một địa chỉ hay một đường dẫn, nên câu lệnh vẫn là chữ mã.
export const spansOf = (line: string, worktreeId?: string): Span[] =>
   line.split(/(`[^`]+`|\*\*(?:`[^`]*`|[^*`])+\*\*|\*[^*\s][^*]*\*|\[[^\]]+\]\((?:[^()]|\([^()]*\))+\))/).flatMap((text, at): Span[] => {
      if (at % 2 === 0) return linkPieces(text, worktreeId).map(({ text, isLink }) => (isLink ? { kind: 'link', text, to: text } : { kind: 'text', text }));
      if (text.startsWith('`')) {
         const code = text.slice(1, -1);
         const pieces = linkPieces(code, worktreeId);
         return [pieces.length === 1 && pieces[0].isLink ? { kind: 'code', text: code, to: code } : { kind: 'code', text: code }];
      }
      if (text.startsWith('**')) return [{ kind: 'bold', text: text.slice(2, -2) }];
      if (text.startsWith('*')) return [{ kind: 'italic', text: text.slice(1, -1) }];
      const [, words, to] = /^\[([^\]]+)\]\(([^]+)\)$/.exec(text)!;
      // A target with spaces stands in `<>`. VI: Đích có dấu cách nằm trong `<>`.
      return [{ kind: 'link', text: words, to: to.replace(/^<(.+)>$/, '$1') }];
   });

const LIST = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;

export function blocksOf(source: string): Block[] {
   const lines = source.replace(/\r/g, '').split('\n');
   const blocks: Block[] = [];
   let at = 0;
   while (at < lines.length) {
      const line = lines[at];
      if (/^```/.test(line)) {
         const body: string[] = [];
         at += 1;
         while (at < lines.length && !/^```/.test(lines[at])) body.push(lines[at++]);
         // Drawn once its fence is closed: until then an agent is still writing it. VI: Chỉ vẽ khi khối đã đóng: trước đó agent còn đang viết.
         const diagram = /^```mermaid\s*$/i.test(line) && at < lines.length;
         at += 1;
         blocks.push({ kind: 'code', text: body.join('\n'), diagram });
         continue;
      }
      const heading = /^(#{1,6})\s+(.*)$/.exec(line);
      if (heading) {
         blocks.push({ kind: 'heading', level: heading[1].length, text: heading[2] });
         at += 1;
         continue;
      }
      if (LIST.test(line)) {
         const items: ListItem[] = [];
         // The indents of the lists open now, outermost first, each with its last number.
         // VI: Độ thụt của các danh sách đang mở, ngoài cùng trước, mỗi cái kèm số cuối của nó.
         const open: { indent: number; last: number }[] = [];
         for (let item = LIST.exec(lines[at]); item; item = LIST.exec(lines[++at] ?? '')) {
            const [, space, sign, text] = item;
            const indent = space.replace(/\t/g, '    ').length;
            while (open.length > 1 && indent <= open[open.length - 2].indent) open.pop();
            // Two spaces deeper than its list starts a list inside it. VI: Thụt sâu hơn danh sách hiện tại hai dấu cách là mở danh sách con.
            if (!open.length || indent >= open[open.length - 1].indent + 2) open.push({ indent, last: 0 });
            const list = open[open.length - 1];
            // A list counts on from its first number, as Markdown does. VI: Danh sách đếm tiếp từ số đầu tiên, như Markdown.
            const number = /\d/.test(sign) ? (list.last ? list.last + 1 : parseInt(sign, 10)) : 0;
            list.last = number;
            items.push({ text, depth: open.length - 1, mark: number ? `${number}.` : '•' });
         }
         blocks.push({ kind: 'list', items });
         continue;
      }
      if (/^>\s?/.test(line)) {
         const body: string[] = [];
         while (at < lines.length && /^>\s?/.test(lines[at])) body.push(lines[at++].replace(/^>\s?/, ''));
         blocks.push({ kind: 'quote', text: body.join('\n') });
         continue;
      }
      if (!line.trim()) {
         at += 1;
         continue;
      }
      const header = tableHeader(line, lines[at + 1]);
      if (header) {
         const rows = [header];
         at += 2;
         while (lines[at]?.includes('|') && !lines[at].startsWith('```')) {
            rows.push(tableRow(lines[at++], header));
         }
         blocks.push({ kind: 'table', rows });
         continue;
      }
      const body: string[] = [];
      while (at < lines.length && lines[at].trim() && !/^(```|#{1,6}\s|\s*([-*+]|\d+[.)])\s|>)/.test(lines[at])) {
         if (body.length && tableHeader(lines[at], lines[at + 1])) break;
         body.push(lines[at++]);
      }
      blocks.push({ kind: 'paragraph', text: body.join('\n') });
   }
   return blocks;
}
