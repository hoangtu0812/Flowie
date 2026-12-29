// The shortcuts of a real keyboard on a tablet, and the sheet that lists them. VI: Phím tắt của bàn phím thật trên máy tính bảng, và bảng liệt kê chúng.
import { Platform, View } from 'react-native';
import { leaveBox, moveCaret, ownCaret } from './keyboard';
import { caretAfter } from './keys';
import { askAll, chooseTile, find, getState, showKeys, toggleList, useStore, zoomTile } from './store';
import { Text } from './text';
import { MONO, useColors } from './theme';
import { Sheet } from './ui';
import { t, w } from './words';

const isApple = Platform.OS === 'ios';
const KEYS = [
   ['B', w('Hide or show the list')],
   ['K', w('Search tabs, sessions and files')],
   ['J', w('Needs you')],
   ['1 … 4', w('Go to that tile')],
   ['Enter', w('Enlarge the chosen tile')],
   ['/', w('This list')],
] as const;

export function shortcut(name: string) {
   const { board, keys } = getState();
   const caret = caretAfter(name, board.at, board.panes.length);
   if (caret === 'own') return ownCaret();
   moveCaret(caret);
   if (name === 'list') return toggleList();
   if (name === 'zoom') return zoomTile();
   if (name === 'find') return find();
   if (name === 'needs') return askAll();
   if (name === 'keys') return showKeys(!keys);
   if (caret === 'stays') return;
   // The box left behind would go on taking the letters. VI: Ô nhập vừa rời sẽ vẫn nhận chữ nếu không thôi gõ ở đó.
   leaveBox();
   chooseTile(Number(name) - 1);
}

export function KeysSheet() {
   const { colors } = useColors();
   const open = useStore((state) => !!state.keys);
   return (
      <Sheet title={t('Keyboard shortcuts')} open={open} close={() => showKeys()}>
         <View style={{ gap: 4, paddingHorizontal: 16 }}>
            {KEYS.map(([key, name]) => (
               <View key={key} accessible style={{ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 40 }}>
                  <View style={{ minWidth: 104, alignItems: 'center', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8, backgroundColor: colors.subtle }}>
                     <Text style={{ fontFamily: MONO, fontSize: 14, lineHeight: 20, color: colors.text }}>{`${isApple ? '⌘' : 'Ctrl'} ${key}`}</Text>
                  </View>
                  <Text style={{ flex: 1, fontSize: 14, lineHeight: 20, color: colors.text }}>{t(name)}</Text>
               </View>
            ))}
            <Text style={{ paddingTop: 8, fontSize: 14, lineHeight: 20, color: colors.muted }}>{isApple ? t('In a terminal, Ctrl K and the like belong to the shell. ⌘ C and V copy and paste, and the right Option key types signs.') : t('While you type in a terminal, hold Shift too: there Ctrl K and the like belong to the shell. Ctrl Shift C and V copy and paste.')}</Text>
         </View>
      </Sheet>
   );
}
