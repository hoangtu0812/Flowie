// A real keyboard beside the device (DTD-2144): whether there is one, its shortcuts, and the keys a box cannot tell about. The keys come from
// the module `flowie-keys`, which is on Android only; without it there is simply no such keyboard.
// VI: Bàn phím thật đi kèm thiết bị (DTD-2144): có hay không, các phím tắt của nó, và những phím mà ô nhập không cho biết. Phím đến từ module
// VI: `flowie-keys`, chỉ có trên Android; không có module thì coi như không có bàn phím như vậy.
import { requireOptionalNativeModule } from 'expo';
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { useWindowDimensions } from 'react-native';
import { isTablet } from './board';

export type HardKey = { shortcut?: string | null; key?: string | null; ctrl: boolean; alt: boolean; shift: boolean };
type Mode = '' | 'terminal' | 'message';
type Native = {
   hasKeyboard: () => boolean;
   listen: (mode: Mode, shortcuts: boolean) => void;
   addListener: ((name: 'onKey', heard: (key: HardKey) => void) => { remove: () => void }) & ((name: 'onKeyboard', heard: (now: { on: boolean }) => void) => { remove: () => void });
};
const native = requireOptionalNativeModule<Native>('FlowieKeys');

let there = native?.hasKeyboard() ?? false;
const told = new Set<() => void>();
native?.addListener('onKeyboard', ({ on }) => {
   if (on === there) return;
   there = on;
   told.forEach((one) => one());
});
// Only at the size of a tablet: a phone keeps its rows of keys, also when it reports a keyboard that nobody can type on.
// VI: Chỉ ở cỡ máy tính bảng: điện thoại giữ các hàng phím, kể cả khi nó khai có một bàn phím mà không ai gõ được.
export function useHardKeyboard() {
   const tablet = isTablet(useWindowDimensions());
   const on = useSyncExternalStore(
      (one) => {
         told.add(one);
         return () => void told.delete(one);
      },
      () => there
   );
   return on && tablet;
}

let mode: Mode = '';
let owner: object | undefined;
let shortcuts = false;
const tell = () => native?.listen(mode, shortcuts);

// Takes the keys of a box while it is typed in. VI: Nhận phím của một ô nhập trong lúc nó đang được gõ.
export function useKeysOf(kind: Exclude<Mode, ''>, on: boolean, heard: (key: HardKey) => void) {
   const now = useRef(heard);
   now.current = heard;
   useEffect(() => {
      if (!on) return;
      const me = {};
      owner = me;
      mode = kind;
      tell();
      const ear = native?.addListener('onKey', (key) => key.shortcut || now.current(key));
      return () => {
         ear?.remove();
         // The next box may have begun already. VI: Ô kế tiếp có thể đã bắt đầu rồi.
         if (owner !== me) return;
         mode = '';
         tell();
      };
   }, [on, kind]);
}
export function useShortcuts(on: boolean, heard: (shortcut: string) => void) {
   const now = useRef(heard);
   now.current = heard;
   useEffect(() => {
      if (!on) return;
      shortcuts = true;
      tell();
      const ear = native?.addListener('onKey', (key) => void (key.shortcut && now.current(key.shortcut)));
      return () => {
         ear?.remove();
         shortcuts = false;
         tell();
      };
   }, [on]);
}
