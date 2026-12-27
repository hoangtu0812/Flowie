// The shortcuts of a real keyboard on a tablet, and the sheet that lists them. VI: Phím tắt của bàn phím thật trên máy tính bảng, và bảng liệt kê chúng.
import { Keyboard, View } from 'react-native';
import { askAll, chooseTile, find, getState, showKeys, toggleList, useStore, zoomTile } from './store';
import { Text } from './text';
import { MONO, useColors } from './theme';
import { Sheet } from './ui';
import { t, w } from './words';

const KEYS = [
   ['B', w('Hide or show the list')],
   ['K', w('Search tabs, sessions and files')],
   ['J', w('Needs you')],
   ['1 … 4', w('Go to that tile')],
   ['Enter', w('Enlarge the chosen tile')],
   ['/', w('This list')],
] as const;

export function shortcut(name: string) {
   if (name === 'list') return toggleList();
   if (name === 'find') return find();
   if (name === 'needs') return askAll();
   if (name === 'zoom') return zoomTile();
   if (name === 'keys') return showKeys(!getState().keys);
   // The box left behind would go on taking the letters. VI: Ô nhập vừa rời sẽ vẫn nhận chữ nếu không thôi gõ ở đó.
   if (Number(name) - 1 !== getState().board.at) Keyboard.dismiss();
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
                     <Text style={{ fontFamily: MONO, fontSize: 14, lineHeight: 20, color: colors.text }}>{`Ctrl ${key}`}</Text>
                  </View>
                  <Text style={{ flex: 1, fontSize: 14, lineHeight: 20, color: colors.text }}>{t(name)}</Text>
               </View>
            ))}
            <Text style={{ paddingTop: 8, fontSize: 14, lineHeight: 20, color: colors.muted }}>{t('While you type in a terminal, hold Shift too: there Ctrl K and the like belong to the shell. Ctrl Shift C and V copy and paste.')}</Text>
         </View>
      </Sheet>
   );
}
