// The app's own Text and TextInput: React Native's, in the letters of Flowie. The interface is set in Ioskeley Mono, or in Geist
// when the person chose it; `prose` (what agents and people write, and explanations) is always Geist. Every screen takes them
// from here, since React 19 has no default props to set the typeface once. A Text inside another keeps the outer one's face,
// so a word in a line of code stays in the code's.
// VI: Text và TextInput của app: của React Native, dùng chữ của Flowie. Giao diện dùng Ioskeley Mono, hoặc Geist khi người dùng
// VI: chọn; `prose` (điều agent và người viết, và lời giải thích) luôn là Geist. Mọi màn lấy chúng từ đây, vì React 19 không còn
// VI: default props để đặt font một lần. Text nằm trong Text khác giữ font của Text ngoài, để một từ trong dòng mã vẫn theo font
// VI: của dòng mã.
import { createContext, useContext, type ComponentProps } from 'react';
import { PixelRatio, Platform, StyleSheet, Text as PlainText, TextInput as PlainInput, type StyleProp, type TextStyle } from 'react-native';
import { useStore } from './store';
import { MONO } from './theme';

const geist = { fontFamily: 'Geist' };
const Inside = createContext<'mono' | 'other' | undefined>(undefined);

// Mono letters are wider, so they are drawn a little smaller and closer to take the room Geist does; the font has two weights.
// VI: Chữ mono rộng hơn, nên được vẽ nhỏ và sát hơn một chút để chiếm chỗ như Geist; font này có hai độ đậm.
const mono = (style: StyleProp<TextStyle>, nested = false): StyleProp<TextStyle> => {
   const { fontFamily, fontSize = nested ? undefined : 14, fontWeight, letterSpacing } = StyleSheet.flatten(style) ?? {};
   if (fontFamily) return style;
   const size = fontSize && fontSize * 0.92;
   return [
      style,
      !nested && { fontFamily: MONO },
      size !== undefined && { fontSize: size, letterSpacing: Math.min(letterSpacing ?? 0, size * -0.02) },
      fontWeight !== undefined && { fontWeight: Number(fontWeight) >= 500 || fontWeight === 'bold' ? '500' : '400' },
   ];
};
const useMono = (prose?: boolean) => useStore((state) => state.settings.face === 'mono') && !prose;

// Letters with a largest size stop growing there, but on Android their lines go on: the lines are held to the same size.
// VI: Chữ có cỡ tối đa thì ngừng to ở mức đó, nhưng trên Android dòng của nó vẫn cao thêm: giữ dòng ở cùng mức ấy.
const held = (style: StyleProp<TextStyle>, most?: number | null): StyleProp<TextStyle> => {
   const [scale, { lineHeight }] = [PixelRatio.getFontScale(), StyleSheet.flatten(style) ?? {}];
   return most && most < scale && lineHeight && Platform.OS === 'android' ? [style, { lineHeight: (lineHeight * most) / scale }] : style;
};

export function Text({ style: given, prose, ...props }: ComponentProps<typeof PlainText> & { prose?: boolean }) {
   const style = held(given, props.maxFontSizeMultiplier);
   const inside = useContext(Inside);
   const isMono = useMono(prose);
   if (inside) return <PlainText {...props} style={inside === 'mono' ? mono(style, true) : style} />;
   return (
      <Inside value={isMono && !StyleSheet.flatten(style)?.fontFamily ? 'mono' : 'other'}>
         <PlainText {...props} style={isMono ? mono(style) : [geist, style]} />
      </Inside>
   );
}

export function TextInput({ style, prose, ...props }: ComponentProps<typeof PlainInput> & { prose?: boolean }) {
   // On its side, Android would cover the app with a page of its own to type in. VI: Khi nằm ngang, Android sẽ che cả app bằng một trang gõ chữ riêng của nó.
   return <PlainInput disableFullscreenUI {...props} style={useMono(prose) ? mono(style) : [geist, style]} />;
}

// The size of prose in a chat, by what the person chose. VI: Cỡ chữ phần văn trong chat, theo lựa chọn của người dùng.
const SIZES = { small: 0.9, medium: 1, large: 1.15 };
// What stands around the prose may ask for a smaller one, as the talk of a job does. VI: Nơi chứa phần văn có thể xin cỡ nhỏ hơn, như phần trao đổi của một việc.
export const Smaller = createContext(1);
export function useReading() {
   const share = (SIZES[useStore((state) => state.settings.chatText)] ?? 1) * useContext(Smaller);
   return (size: number) => Math.round(size * share);
}
