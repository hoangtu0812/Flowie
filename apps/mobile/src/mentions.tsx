// The suggestions over a message box while a `/command` or an `@file` is typed, for a chat and for the page of a new one.
// VI: Gợi ý trên ô nhập khi đang gõ `/command` hoặc `@file`, cho chat và cho trang chat mới.
import { useEffect, useState } from 'react';
import { ScrollView } from 'react-native';
import { newestOnly, tokenAt } from './places';
import { Pressable } from './press';
import { call, isOld } from './store';
import { Text } from './text';
import { MONO, useColors } from './theme';
import { Icon } from './ui';
import { t } from './words';

const NONE: string[] = [];
export function useMentions({ hostId, worktreeId, text, setText, commands = NONE }: { hostId: string; worktreeId: string; text: string; setText: (words: string) => void; commands?: string[] }) {
   const { colors } = useColors();
   // `/command` and `@file` as Desktop's composer offers them: commands come with the chat, files from the computer
   // (`mobile.files`, narrowed there by the typed words, asked 150 ms after the last key). A pick replaces the
   // word with Desktop's reference ("@path " or "/command ") and puts the caret after it.
   // VI: `/command` và `@file` như ô nhập của Desktop gợi ý: lệnh đi cùng chat, file lấy từ máy tính (`mobile.files`, lọc
   // VI: trên máy theo chữ đã gõ, hỏi sau phím cuối 150 ms). Chọn một gợi ý thì thay từ đang gõ bằng tham chiếu như Desktop
   // VI: ("@path " hoặc "/command ") và đặt con trỏ sau nó.
   // Until the box reports a selection the caret counts as at the end, where typing on a phone puts it.
   // VI: Tới khi ô nhập báo vị trí chọn, con trỏ được coi là ở cuối, nơi gõ trên điện thoại đặt nó.
   const [caret, setCaret] = useState<number>();
   const [moveCaret, setMoveCaret] = useState<number>();
   const [files, setFiles] = useState<string[] | 'old'>([]);
   const at = Math.min(caret ?? text.length, text.length);
   const token = tokenAt(text, at);
   // Suggestions for the words now typed only: the list empties when they change, and a late answer to older words
   // is dropped. VI: Gợi ý chỉ cho chữ đang gõ: danh sách trống khi chữ đổi, và câu trả lời muộn cho chữ cũ bị bỏ.
   const [ask] = useState(newestOnly);
   useEffect(() => {
      setFiles([]);
      ask.drop();
      if (token?.sign !== '@') return;
      const timer = setTimeout(
         () => ask(call<string[]>(hostId, 'mobile.files', worktreeId, token.word), setFiles, (cause) => setFiles(isOld(cause) ? 'old' : [])),
         150
      );
      return () => clearTimeout(timer);
   }, [token?.sign, token?.word, worktreeId]);
   const suggestions = !token
      ? []
      : token.sign === '/'
        ? commands
             .filter((command) => command.toLowerCase().includes(token.word.toLowerCase()))
             .slice(0, 12)
             .map((command) => ({ label: `/${command}`, insert: `/${command} ` }))
        : files === 'old'
          ? []
          : files.slice(0, 12).map((file) => ({ label: file, insert: `@${file} ` }));
   const complete = (insert: string) => {
      if (!token) return;
      const after = token.start + insert.length;
      setText(text.slice(0, token.start) + insert + text.slice(at));
      setCaret(after);
      setMoveCaret(after);
   };
   const offers =
      token?.sign === '@' && files === 'old' ? (
         <Text style={{ color: colors.muted, fontSize: 14, lineHeight: 20, padding: 12 }}>{t('Update Flowie Desktop on this computer to mention files.')}</Text>
      ) : suggestions.length ? (
         <ScrollView keyboardShouldPersistTaps="always" style={{ maxHeight: 220 }}>
            {suggestions.map(({ label, insert }) => (
               <Pressable
                  key={label}
                  accessibilityRole="button"
                  accessibilityLabel={t('Insert {0}', label)}
                  android_ripple={{ color: colors.border }}
                  onPress={() => complete(insert)}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44, paddingHorizontal: 12 }}
               >
                  <Icon name={token?.sign === '/' ? 'Terminal' : 'FileCheck'} size={16} color={colors.muted} />
                  <Text numberOfLines={1} ellipsizeMode="head" style={{ flex: 1, color: colors.text, fontFamily: MONO, fontSize: 14 }}>
                     {label}
                  </Text>
               </Pressable>
            ))}
         </ScrollView>
      ) : undefined;
   return {
      above: offers,
      caret: (where: number) => {
         setCaret(where);
         setMoveCaret(undefined);
      },
      moveCaret,
   };
}
