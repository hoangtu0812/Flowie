// The phone app's colours, from Flowie's design kit (the UI Map's tokens) for light and the desktop's
// dark theme for dark, so the phone looks like the rest of Flowie.
// VI: Màu của app điện thoại, lấy từ kit giao diện của Flowie (token của UI Map) cho nền sáng và theme tối của
// VI: desktop cho nền tối, để điện thoại trông giống phần còn lại của Flowie.
import { Platform, useColorScheme } from 'react-native';
import { useStore } from './store';

const light = {
   bg: '#f4f4f6',
   // Behind a chat, as Orca's: plain, so words stand out. VI: Nền của chat như Orca: trơn, để chữ nổi rõ.
   page: '#ffffff',
   card: '#ffffff',
   text: '#09090b',
   muted: '#60606b',
   border: '#e4e4e7',
   subtle: '#ebebef',
   primary: '#18181b',
   onPrimary: '#fafafa',
   destructive: '#b42318',
   attention: '#a34400',
   link: '#1d5bd8',
   error: '#b42318',
   terminal: '#0b0b0c',
   terminalText: '#ececee',
};
const dark: typeof light = {
   bg: '#0b0b0c',
   page: '#0b0b0c',
   card: '#17171a',
   text: '#ececee',
   muted: '#adadb8',
   border: '#26262b',
   subtle: '#242428',
   primary: '#ececee',
   onPrimary: '#0b0b0c',
   destructive: '#b42318',
   attention: '#ffb468',
   link: '#7aa7ff',
   error: '#ff9287',
   terminal: '#0b0b0c',
   terminalText: '#ececee',
};

// Agent and work states, the same on both themes (the kit's status colours).
// VI: Trạng thái agent và công việc, giống nhau ở hai theme (màu trạng thái của kit).
export const STATE = {
   needs: '#ea580c',
   working: '#eab308',
   done: '#10b981',
   failed: '#eb5757',
   idle: '#95a2b3',
};

export const MONO = Platform.OS === 'ios' ? 'Menlo' : 'monospace';

export type Colors = typeof light;

export function useColors() {
   const system = useColorScheme();
   const chosen = useStore((state) => state.settings.theme);
   const scheme = chosen === 'system' ? system : chosen;
   return { colors: scheme === 'dark' ? dark : light, dark: scheme === 'dark' };
}
