// The Markdown agents write, drawn natively: headings, paragraphs, bullet and numbered lists, tables, fenced
// code, quotes, and inline bold, italics, code and links. Anything else shows as plain text.
// VI: Markdown mà agent viết, vẽ bằng thành phần gốc: tiêu đề, đoạn văn, danh sách gạch đầu dòng và đánh số, bảng, khối
// VI: mã, trích dẫn, cùng chữ đậm, nghiêng, mã và liên kết trong dòng. Phần còn lại hiện như chữ thường.
// `selectable` lets words be selected in place; in a chat a long press opens the message's sheet instead.
// VI: `selectable` cho chọn chữ ngay tại chỗ; trong chat thì nhấn giữ mở bảng của tin nhắn.
import { createContext, useContext } from 'react';
import { ScrollView, View } from 'react-native';
import { blocksOf, spansOf } from './blocks';
import { Diagram } from './diagram';
import { openWritten } from './links';
import { Text, useReading } from './text';
import { MONO, useColors } from './theme';

// Whose files the words speak of, so a path in them opens, and what holding a link does: a link takes the touch from the message around it.
// VI: Chữ đang nói về file của đâu, để đường dẫn trong đó mở được, và việc xảy ra khi giữ một liên kết: liên kết nhận cú chạm thay cho tin nhắn chứa nó.
export const FilesOf = createContext<{ hostId: string; worktreeId: string } | undefined>(undefined);
// Takes a link that leads to a place in the app, and says whether it did. VI: Nhận liên kết dẫn tới một chỗ trong app, và cho biết đã nhận chưa.
export const Jump = createContext<((to: string) => boolean) | undefined>(undefined);
const Hold = createContext<(() => void) | undefined>(undefined);

// `inside` a link the words are only drawn: a press goes where the link itself goes. VI: Khi nằm `inside` một liên kết thì chữ chỉ được vẽ: chạm vào là mở đích của chính liên kết đó.
export function Spans({ text, inside }: { text: string; inside?: boolean }) {
   const { colors } = useColors();
   const read = useReading();
   const files = useContext(FilesOf);
   const hold = useContext(Hold);
   const jump = useContext(Jump);
   return spansOf(text, files?.worktreeId).map(({ kind, text: words, to }, index) => {
      if (kind === 'text') return words;
      const link = !!to && !inside && ({ accessibilityRole: 'link', accessibilityLabel: words.replace(/[`*]/g, ''), onPress: () => void (jump?.(to) || openWritten(to, words, files)), onLongPress: hold } as const);
      const ink = !!to && ({ color: colors.link, textDecorationLine: 'underline' } as const);
      return kind === 'code' ? (
         <Text key={index} {...link} style={[{ fontFamily: MONO, fontSize: read(14), backgroundColor: colors.subtle }, ink]}>
            {words}
         </Text>
      ) : kind === 'link' ? (
         <Text key={index} {...link} style={ink}>
            {/* A bare address or path is its own words. VI: Địa chỉ hay đường dẫn viết trần thì chữ chính là nó. */}
            {words === to ? words : <Spans text={words} inside />}
         </Text>
      ) : (
         <Text key={index} style={kind === 'bold' ? { fontWeight: '600' } : { fontStyle: 'italic' }}>
            <Spans text={words} inside={inside} />
         </Text>
      );
   });
}

function Inline({ text, color, selectable }: { text: string; color: string; selectable?: boolean }) {
   const read = useReading();
   return (
      <Text prose style={{ color, fontSize: read(16), lineHeight: read(24) }} selectable={selectable}>
         <Spans text={text} />
      </Text>
   );
}

export function Markdown({ text, selectable, onLongPress }: { text: string; selectable?: boolean; onLongPress?: () => void }) {
   const { colors } = useColors();
   const read = useReading();
   return (
      <Hold.Provider value={onLongPress}>
      <View style={{ gap: 10 }}>
         {blocksOf(text).map((block, index) => {
            switch (block.kind) {
               case 'heading':
                  return (
                     <Text key={index} prose style={{ color: colors.text, fontWeight: '600', letterSpacing: -0.2, fontSize: read(block.level <= 2 ? 17 : 16), lineHeight: read(24) }}>
                        <Spans text={block.text} />
                     </Text>
                  );
               case 'list':
                  return (
                     <View key={index} style={{ gap: 4 }}>
                        {block.items.map((item, at) => (
                           <View key={at} style={{ flexDirection: 'row', gap: 8, paddingRight: 8, paddingLeft: item.depth * 20 }}>
                              <Text prose style={{ color: colors.muted, fontSize: read(16), lineHeight: read(24), minWidth: 14 }}>
                                 {item.mark}
                              </Text>
                              <View style={{ flex: 1 }}>
                                 <Inline text={item.text} color={colors.text} selectable={selectable} />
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
      </Hold.Provider>
   );
}
