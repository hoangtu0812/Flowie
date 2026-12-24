// The Markdown agents write, drawn natively: headings, paragraphs, bullet and numbered lists, tables, fenced
// code, quotes, and inline bold, italics, code and links. Anything else shows as plain text.
// VI: Markdown mà agent viết, vẽ bằng thành phần gốc: tiêu đề, đoạn văn, danh sách gạch đầu dòng và đánh số, bảng, khối
// VI: mã, trích dẫn, cùng chữ đậm, nghiêng, mã và liên kết trong dòng. Phần còn lại hiện như chữ thường.
// `selectable` lets words be selected in place; in a chat a long press opens the message's sheet instead.
// VI: `selectable` cho chọn chữ ngay tại chỗ; trong chat thì nhấn giữ mở bảng của tin nhắn.
import { Linking, ScrollView, Text, View } from 'react-native';
import { Diagram } from './diagram';
import { tableHeader, tableRow } from './table';
import { MONO, useColors } from './theme';

type Block =
   | { kind: 'table'; rows: string[][] }
   | { kind: 'heading'; level: number; text: string }
   | { kind: 'paragraph'; text: string }
   | { kind: 'list'; ordered: boolean; items: string[] }
   | { kind: 'code'; text: string; diagram?: boolean }
   | { kind: 'quote'; text: string };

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
      if (/^\s*([-*+]|\d+[.)])\s+/.test(line)) {
         const ordered = /^\s*\d+[.)]/.test(line);
         const items: string[] = [];
         while (at < lines.length && /^\s*([-*+]|\d+[.)])\s+/.test(lines[at])) {
            items.push(lines[at].replace(/^\s*([-*+]|\d+[.)])\s+/, ''));
            at += 1;
         }
         blocks.push({ kind: 'list', ordered, items });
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

function Inline({ text, color, selectable }: { text: string; color: string; selectable?: boolean }) {
   const { colors } = useColors();
   const parts = text.split(/(`[^`]+`|\*\*[^*]+\*\*|\*[^*\s][^*]*\*|\[[^\]]+\]\([^)]+\))/g);
   return (
      <Text style={{ color, fontSize: 16, lineHeight: 24 }} selectable={selectable}>
         {parts.map((part, index) => {
            if (/^`[^`]+`$/.test(part)) {
               return (
                  <Text key={index} style={{ fontFamily: MONO, fontSize: 14, backgroundColor: colors.subtle }}>
                     {part.slice(1, -1)}
                  </Text>
               );
            }
            if (/^\*\*[^*]+\*\*$/.test(part)) {
               return (
                  <Text key={index} style={{ fontWeight: '700' }}>
                     {part.slice(2, -2)}
                  </Text>
               );
            }
            if (/^\*[^*]+\*$/.test(part)) {
               return (
                  <Text key={index} style={{ fontStyle: 'italic' }}>
                     {part.slice(1, -1)}
                  </Text>
               );
            }
            const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part);
            if (link) {
               return (
                  <Text key={index} style={{ textDecorationLine: 'underline' }} onPress={() => void Linking.openURL(link[2])}>
                     {link[1]}
                  </Text>
               );
            }
            return part;
         })}
      </Text>
   );
}

export function Markdown({ text, selectable }: { text: string; selectable?: boolean }) {
   const { colors } = useColors();
   return (
      <View style={{ gap: 10 }}>
         {blocksOf(text).map((block, index) => {
            switch (block.kind) {
               case 'heading':
                  return (
                     <Text key={index} style={{ color: colors.text, fontWeight: '700', fontSize: block.level <= 2 ? 20 : 17, lineHeight: block.level <= 2 ? 26 : 24 }}>
                        {block.text}
                     </Text>
                  );
               case 'list':
                  return (
                     <View key={index} style={{ gap: 4 }}>
                        {block.items.map((item, at) => (
                           <View key={at} style={{ flexDirection: 'row', gap: 8, paddingRight: 8 }}>
                              <Text style={{ color: colors.muted, fontSize: 16, lineHeight: 24, minWidth: 14 }}>
                                 {block.ordered ? `${at + 1}.` : '•'}
                              </Text>
                              <View style={{ flex: 1 }}>
                                 <Inline text={item} color={colors.text} selectable={selectable} />
                              </View>
                           </View>
                        ))}
                     </View>
                  );
               case 'table': {
                  const widths = block.rows[0].map((_, column) =>
                     block.rows.reduce((width, row) => Math.max(width, Math.min(230, 24 + row[column].length * 9)), 88)
                  );
                  return (
                     <ScrollView key={index} horizontal showsHorizontalScrollIndicator={false}>
                        <View style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 8, overflow: 'hidden' }}>
                           {block.rows.map((row, r) => (
                              <View key={r} style={{ flexDirection: 'row', backgroundColor: r ? colors.card : colors.subtle, borderTopWidth: r ? 1 : 0, borderColor: colors.border }}>
                                 {row.map((cell, c) => (
                                    <View key={c} style={{ width: widths[c], padding: 8, borderLeftWidth: c ? 1 : 0, borderColor: colors.border }}>
                                       <Inline text={cell} color={colors.text} selectable={selectable} />
                                    </View>
                                 ))}
                              </View>
                           ))}
                        </View>
                     </ScrollView>
                  );
               }
               case 'code': {
                  const source = (
                     <ScrollView key={index} horizontal showsHorizontalScrollIndicator={false} style={{ backgroundColor: colors.subtle, borderRadius: 12 }} contentContainerStyle={{ padding: 12 }}>
                        <Text style={{ fontFamily: MONO, fontSize: 13, lineHeight: 19, color: colors.text }} selectable={selectable}>
                           {block.text}
                        </Text>
                     </ScrollView>
                  );
                  return block.diagram ? <Diagram key={index} code={block.text} source={source} /> : source;
               }
               case 'quote':
                  return (
                     <View key={index} style={{ borderLeftWidth: 3, borderColor: colors.border, paddingLeft: 10 }}>
                        <Inline text={block.text} color={colors.muted} selectable={selectable} />
                     </View>
                  );
               default:
                  return <Inline key={index} text={block.text} color={colors.text} selectable={selectable} />;
            }
         })}
      </View>
   );
}
