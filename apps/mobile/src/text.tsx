// The app's own Text and TextInput: React Native's, set in Geist, the typeface Flowie shares with Tern. Every screen
// takes them from here, since React 19 has no default props to set the typeface once. A Text inside another keeps the
// outer one's face, so a word in a line of code stays in the code's.
// VI: Text và TextInput của app: của React Native, dùng font Geist, kiểu chữ Flowie dùng chung với Tern. Mọi màn lấy chúng
// VI: từ đây, vì React 19 không còn default props để đặt font một lần. Text nằm trong Text khác giữ font của Text ngoài, để
// VI: một từ trong dòng mã vẫn theo font của dòng mã.
import { createContext, useContext, type ComponentProps } from 'react';
import { Text as PlainText, TextInput as PlainInput } from 'react-native';

const face = { fontFamily: 'Geist' };
const Inside = createContext(false);

export function Text({ style, ...props }: ComponentProps<typeof PlainText>) {
   if (useContext(Inside)) return <PlainText {...props} style={style} />;
   return (
      <Inside value>
         <PlainText {...props} style={[face, style]} />
      </Inside>
   );
}

export const TextInput = ({ style, ...props }: ComponentProps<typeof PlainInput>) => <PlainInput {...props} style={[face, style]} />;
