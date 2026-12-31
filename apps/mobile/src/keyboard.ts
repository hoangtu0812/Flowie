// A real keyboard beside the device (DTD-2144): whether there is one, its shortcuts, and the keys a box cannot tell about. The keys come from
// the module `flowie-keys`; without it there is simply no such keyboard.
// VI: Bàn phím thật đi kèm thiết bị (DTD-2144): có hay không, các phím tắt của nó, và những phím mà ô nhập không cho biết. Phím đến từ module
// VI: `flowie-keys`; không có module thì coi như không có bàn phím như vậy.
import { requireNativeView, requireOptionalNativeModule } from 'expo';
import { useEffect, useRef, useState, useSyncExternalStore, type ComponentType, type RefObject } from 'react';
import { AppState, findNodeHandle, Keyboard as OnScreen, TextInput, useWindowDimensions, View, type GestureResponderEvent, type TextInputKeyPressEvent, type ViewProps } from 'react-native';
import { isTablet } from './board';
import type { caretAfter } from './keys';
import { toast } from './store';
import { t } from './words';

export type HardKey = { key: string; ctrl: boolean; alt: boolean; shift: boolean };
// The key press of a box, when it is one the module took. VI: Phím nhấn của một ô nhập, khi đó là phím module đã lấy.
export const hardKey = (pressed: object) => ('ctrl' in pressed ? (pressed as HardKey) : undefined);
type Box = { focus: () => void; isFocused: () => boolean };
type Mode = '' | 'terminal' | 'message';
type Keyboard = '' | 'own' | 'apart';
// What a shortcut did to the caret: nothing, put it in another tile's box or in the search, took it away, or covered it with a sheet. The keys typed
// meanwhile go where it is, and never into the box that was left. VI: Phím tắt đã làm gì với con trỏ: không gì cả, đưa vào ô nhập của ô khác hoặc ô tìm, lấy
// VI: đi, hay che bằng một bảng. Các phím gõ trong lúc đó tới nơi có con trỏ, và không bao giờ vào ô vừa rời.
type Caret = Exclude<ReturnType<typeof caretAfter>, 'own'> | 'placed' | 'searching';
type Native = {
   keyboard: () => Keyboard;
   listen: (mode: Mode, shortcuts: boolean) => void;
   settled: (caret: Caret, tag: number, turn: number) => void;
   leave: () => void;
   addListener: ((name: 'onKey', heard: (key: { shortcut: string; turn: number }) => void) => { remove: () => void }) & ((name: 'onKeyboard', heard: (now: { kind: Keyboard }) => void) => { remove: () => void }) & ((name: 'onDropped', heard: () => void) => { remove: () => void });
   empty: () => Promise<boolean>;
   closeSystemScreens: () => void;
};
const native = requireOptionalNativeModule<Native>('FlowieKeys');

// The photo library and the like on iOS, and the app's own questions on both, which stand over anything the app draws. VI: Thư viện ảnh và tương tự trên
// VI: iOS, và hộp thoại hỏi của app trên cả hai, những thứ đứng trên mọi thứ app vẽ.
export const closeSystemScreens = () => native?.closeSystemScreens();

// What a box typed in does as its words are sent: the module empties it at once, and `act` runs when the box tells of that, after the letters typed
// before. Emptied by drawing alone, it comes so late that the input method goes on with the old word. `heard` in its `onChangeText` says whether a
// change was that. One due act for each time.
// VI: Việc một ô đang gõ làm khi gửi chữ của nó: module làm trống ô ngay, và `act` chạy khi ô báo việc đó, sau các chữ gõ trước. Nếu chỉ làm trống qua
// VI: lần vẽ thì quá muộn, bộ gõ viết tiếp vào từ cũ. `heard` trong `onChangeText` cho biết thay đổi có phải là việc đó không. Mỗi lần ứng với một việc
// VI: đang chờ.
export function useEmptied() {
   const due = useRef<(() => void)[]>([]);
   const next = () => due.current.shift()?.();
   return {
      emptied: (act: () => void) => {
         if (!native) return act();
         due.current.push(act);
         native.empty().then((had) => had || next(), next);
      },
      heard: (words: string) => {
         if (words || !due.current.length) return false;
         next();
         return true;
      },
   };
}

// Goes around the whole app: the module meets the keys there before the input method does. VI: Bao quanh cả app: ở đó module gặp các phím trước bộ gõ.
export const KeysView: ComponentType<ViewProps> = native ? requireNativeView<ViewProps>('FlowieKeys') : View;

let there = native?.keyboard() ?? '';
const told = new Set<() => void>();
native?.addListener('onKeyboard', ({ kind }) => {
   if (kind === there) return;
   there = kind;
   told.forEach((one) => one());
});
// Letters that had no box to go to, as when another tile was touched before they were in theirs. VI: Chữ không có ô nào để vào, như khi chạm ô khác trước lúc chúng vào được ô của mình.
native?.addListener('onDropped', () => toast(t('Some of what you just typed could not be entered. Check it and type it again.')));
// On a phone only a keyboard joined to it counts: some report one of their own that nobody can type on, and those keep their rows of keys.
// VI: Trên điện thoại chỉ tính bàn phím được nối vào: vài máy khai có sẵn một bàn phím mà không ai gõ được, và những máy đó giữ các hàng phím.
export function useHardKeyboard() {
   const tablet = isTablet(useWindowDimensions());
   const kind = useSyncExternalStore(
      (one) => {
         told.add(one);
         return () => void told.delete(one);
      },
      () => there
   );
   return kind === 'apart' || (!!kind && tablet);
}

// Whether the app is in front. Android takes the caret away as it is left. VI: App có đang ở trước không. Android lấy con trỏ đi khi app bị rời.
export function useFront() {
   const [front, setFront] = useState(AppState.currentState !== 'background');
   useEffect(() => {
      const change = AppState.addEventListener('change', (now) => setFront(now !== 'background'));
      return () => change.remove();
   }, []);
   return front;
}

let mode: Mode = '';
let owner: object | undefined;
let shortcuts = false;
const tell = () => native?.listen(mode, shortcuts);

// Takes the keys of a box while it is typed in; they come to its `onKeyPress`, see `hardKey`.
// VI: Nhận phím của một ô nhập trong lúc nó đang được gõ; phím tới `onKeyPress` của ô, xem `hardKey`.
export function useKeysOf(kind: Exclude<Mode, ''>, on: boolean) {
   useEffect(() => {
      if (!on) return;
      const me = {};
      owner = me;
      mode = kind;
      tell();
      return () => {
         // The next box may have begun already. VI: Ô kế tiếp có thể đã bắt đầu rồi.
         if (owner !== me) return;
         mode = '';
         tell();
      };
   }, [on, kind]);
}
// For a box whose words are sent: with a real keyboard Enter sends, and with Shift it begins a line. An Enter the input method
// keeps for itself, as to choose a word, is not told of here. The keyboard on the screen is left as it is. These go on the box.
// VI: Cho ô mà chữ trong đó được gửi đi: có bàn phím thật thì Enter gửi, kèm Shift thì xuống dòng. Phím Enter mà bộ gõ giữ lại cho nó, như
// VI: để chọn từ, không được báo tới đây. Bàn phím ảo giữ nguyên như cũ. Các thuộc tính này đặt lên ô nhập.
export function useEnter(send: () => void) {
   const hard = useHardKeyboard();
   const [focused, setFocused] = useState(false);
   useKeysOf('message', hard && focused);
   const onKeyPress = ({ nativeEvent }: TextInputKeyPressEvent) => {
      if (!hardKey(nativeEvent)) return;
      send();
      settled();
   };
   return { hard, focused, box: { onKeyPress, onFocus: () => setFocused(true), onBlur: () => setFocused(false) } };
}
// After a shortcut or a sent message the module keeps the next keys until the caret is where it goes and the box is empty; this tells it so.
// VI: Sau một phím tắt hoặc một tin vừa gửi, module giữ các phím kế tiếp tới khi con trỏ đã tới nơi và ô đã trống; hàm này báo cho nó biết.
let carets = 0;
let caret: Caret = 'stays';
let tag = 0;
let turn = 0;
// Takes the caret out of a box, in one step: with none in between, a key would go to the input method alone and be lost.
// VI: Lấy con trỏ ra khỏi ô nhập trong một bước: nếu có lúc không nơi nào giữ nó, phím sẽ chỉ tới bộ gõ và bị mất.
export const leaveBox = () => (native ? native.leave() : OnScreen.dismiss());
const tagOf = (box?: Box | null) => (box && findNodeHandle(box as never)) || 0;
export function moveCaret(to: Caret, box?: Box | null) {
   caret = to;
   tag = tagOf(box);
}
// Whether the box `target` has the caret because it was given it here, asked once for each time. Android tells of it late, when another tile may be the
// chosen one. A box that has the caret already is not told of again, so it is not waited for.
// VI: Ô nhập `target` có con trỏ vì được trao ở đây hay không, mỗi lần chỉ hỏi một lần. Android báo việc này muộn, lúc ô được chọn có thể đã là ô khác.
// VI: Ô đang có sẵn con trỏ thì không được báo lại, nên không chờ nó.
const given = new Set<number>();
export const wasGiven = (target: number) => given.delete(target);
export function giveCaret(box: Box | null) {
   if (box && !box.isFocused()) given.add(tagOf(box));
   box?.focus();
}
// The chosen tile's box takes the caret back, as from the search; a tile with no box leaves it where it is.
// VI: Ô nhập của ô đang chọn lấy lại con trỏ, như từ ô tìm; ô không có ô nhập thì để con trỏ ở nguyên chỗ cũ.
let own: (() => void) | undefined;
export const ownCaret = () => (own ? own() : moveCaret('stays'));
let timer: ReturnType<typeof setTimeout> | undefined;
export const settled = () => {
   clearTimeout(timer);
   timer = setTimeout(() => {
      if (carets) return;
      // A touch or a scroll beside the chosen tile's box took the caret out of it. VI: Một cú chạm hoặc vuốt cạnh ô nhập của ô đang chọn đã lấy con trỏ ra khỏi đó.
      if (caret === 'stays' && !TextInput.State.currentlyFocusedInput()) own?.();
      native?.settled(caret, tag, turn);
      caret = 'stays';
   }, 100);
};

// Any touch of the app, once what it does is done; the module keeps the keys that follow it as it does after a shortcut.
// VI: Mọi cú chạm vào app, khi việc của nó đã xong; module giữ các phím theo sau như sau một phím tắt.
export function touched({ nativeEvent }: GestureResponderEvent) {
   if (nativeEvent.touches.length !== 1) return;
   turn = nativeEvent.timestamp;
   settled();
}

// Puts the caret in a box while `on`, for a real keyboard. A moment late on purpose: React Native carries out a focus before the changes drawn with
// it, so a box that was only just made ready would refuse the caret, be taken for focused all the same, and never be asked again.
// VI: Đưa con trỏ vào một ô nhập khi `on`, cho bàn phím thật. Cố ý chậm một chút: React Native thực hiện lệnh này trước các thay đổi vẽ cùng lúc, nên ô
// VI: vừa mới sẵn sàng sẽ từ chối con trỏ, mà vẫn bị coi là đã nhận, và không bao giờ được hỏi lại.
export function useCaret(box: RefObject<Box | null>, on: boolean) {
   const front = useFront();
   useEffect(() => {
      if (!on || !front) return;
      carets++;
      let isDue = true;
      const end = () => {
         if (!isDue) return;
         isDue = false;
         carets--;
         settled();
      };
      const place = () => {
         giveCaret(box.current);
         moveCaret('placed', box.current);
      };
      const timer = setTimeout(() => {
         own = place;
         place();
         end();
      }, 100);
      return () => {
         if (own === place) own = undefined;
         clearTimeout(timer);
         end();
      };
   }, [on, front]);
}
export function useShortcuts(on: boolean, heard: (shortcut: string) => void) {
   const now = useRef(heard);
   now.current = heard;
   useEffect(() => {
      if (!on) return;
      shortcuts = true;
      tell();
      const ear = native?.addListener('onKey', ({ shortcut, turn: next }) => {
         turn = next;
         now.current(shortcut);
         settled();
      });
      return () => {
         ear?.remove();
         shortcuts = false;
         tell();
      };
   }, [on]);
}
