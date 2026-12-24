// The phone app's colours: the same palette as Flowie Desktop (its styles.css), after Tern's near-white and near-black
// surfaces, so a chat looks the same on both.
// VI: Màu của app điện thoại: cùng bảng màu với Flowie Desktop (styles.css), theo các nền gần trắng và gần đen của Tern, để
// VI: một chat trông như nhau ở cả hai nơi.
import { useColorScheme } from 'react-native';
import { useStore } from './store';

const light = {
   bg: '#f4f4f2',
   // Behind a chat: plain, so words stand out. VI: Nền của chat: trơn, để chữ nổi rõ.
   page: '#fbfbfa',
   card: '#ffffff',
   text: '#1b1c20',
   muted: '#5f6169',
   border: '#e3e3e4',
   // A flat fill for quiet buttons, chips and fields. VI: Nền phẳng cho nút phụ, chip và ô nhập.
   subtle: '#ebebea',
   // The part of a segment bar that is chosen, over `subtle`. VI: Phần đang chọn của thanh chọn, nằm trên `subtle`.
   chosen: '#ffffff',
   switchOff: '#c9c9cb',
   switchOn: '#1b1c20',
   primary: '#1b1c20',
   onPrimary: '#fbfbfa',
   destructive: '#c4262e',
   attention: '#b93c0b',
   link: '#2a5be0',
   error: '#c4262e',
   added: '#15784b',
   removed: '#c4262e',
   addedFill: '#1f8f5f1f',
   removedFill: '#c4262e1a',
   terminal: '#fbfbfa',
   terminalText: '#1b1c20',
};
const dark: typeof light = {
   bg: '#070709',
   page: '#0f0f12',
   card: '#17171a',
   text: '#ededed',
   muted: '#a1a1a1',
   border: '#27272a',
   subtle: '#1d1d20',
   chosen: '#3a3a3f',
   switchOff: '#3a3a3f',
   switchOn: '#8e8e93',
   primary: '#ededed',
   onPrimary: '#17171a',
   destructive: '#ff7b7f',
   attention: '#ff8a3d',
   link: '#7aa2ff',
   error: '#ff7b7f',
   added: '#3ecf8e',
   removed: '#ff7b7f',
   addedFill: '#3ecf8e24',
   removedFill: '#ff7b7f24',
   terminal: '#0f0f12',
   terminalText: '#ededed',
};

// Agent and work states, the same on both themes (Desktop's status colours).
// VI: Trạng thái agent và công việc, giống nhau ở hai theme (màu trạng thái của Desktop).
export const STATE = {
   needs: '#cf4410',
   thinking: '#3b82f6',
   working: '#eab308',
   done: '#2fa673',
   failed: '#e5484d',
   idle: '#95a2b3',
};

// Code and terminals, as on Desktop. VI: Mã và terminal, như trên Desktop.
export const MONO = 'Ioskeley Mono Term';

export type Colors = typeof light;

export function useColors() {
   const system = useColorScheme();
   const chosen = useStore((state) => state.settings.theme);
   const scheme = chosen === 'system' ? system : chosen;
   return { colors: scheme === 'dark' ? dark : light, dark: scheme === 'dark' };
}
