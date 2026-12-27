// One line of code in the colours the computer gave it (`PhoneCode`), or plain from an older Flowie Desktop.
// VI: Một dòng code với màu mà máy tính gửi (`PhoneCode`), hoặc chữ thường khi Flowie Desktop cũ hơn.
import type { PhoneCode } from './protocol';
import { Text } from './text';
import { useColors } from './theme';

export const codeOf = (reply: string | PhoneCode): PhoneCode => (typeof reply === 'string' ? { text: reply } : reply);

export function Inked({ text, runs }: { text: string; runs?: number[] }) {
   const { colors } = useColors();
   if (!runs?.length || !text) return text || ' ';
   const pieces = [];
   let from = 0;
   for (let at = 0; at < runs.length; at += 2) {
      const piece = text.slice(from, (from += runs[at]));
      pieces.push(runs[at + 1] ? <Text key={at} style={{ color: colors.code[runs[at + 1] - 1] }}>{piece}</Text> : piece);
   }
   return [...pieces, text.slice(from)];
}
