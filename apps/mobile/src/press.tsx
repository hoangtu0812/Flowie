// Every button and row of the app: React Native's own Pressable, drawn at 97% while a finger is on it and springing back in 160 ms. A list
// that is scrolled does not shrink the row under the finger, so that waits a moment; a quick tap still shows it.
// VI: Mọi nút và dòng của app: Pressable của React Native, thu còn 97% khi ngón tay đang chạm và bật lại trong 160 ms. Cuộn danh sách thì
// VI: dòng dưới ngón tay không co lại, nên việc đó chờ một chút; chạm nhanh thì vẫn thấy.
import { useState } from 'react';
import { Animated, Pressable as Plain, type PressableProps } from 'react-native';
import { mayMove, run, SETTLE, SPRING } from './motion';

const Moving = Animated.createAnimatedComponent(Plain);
export function Pressable({ style, onPressIn, onPressOut, ...rest }: Omit<PressableProps, 'ref'>) {
   const [scale] = useState(() => new Animated.Value(1));
   const [pressed, setPressed] = useState(false);
   const isFn = typeof style === 'function';
   return (
      <Moving
         unstable_pressDelay={60}
         {...rest}
         onPress={(event) => {
            ((globalThis as any).felt ??= []).push(['press', rest.accessibilityLabel, Date.now()]);
            rest.onPress?.(event);
         }}
         onPressIn={(event) => {
            ((globalThis as any).felt ??= []).push(['in', rest.accessibilityLabel, Date.now()]);
            if (isFn) setPressed(true);
            if (mayMove()) run(scale, 0.97, 60, SETTLE);
            onPressIn?.(event);
         }}
         onPressOut={(event) => {
            ((globalThis as any).felt ??= []).push(['out', rest.accessibilityLabel, Date.now()]);
            if (isFn) setPressed(false);
            // After the way down, which a quick tap would cut off. VI: Sau khi co xong, vì chạm nhanh sẽ cắt ngang lúc co.
            if (mayMove()) run(scale, 0.97, 40, SETTLE, () => run(scale, 1, 160, SPRING));
            else scale.setValue(1);
            onPressOut?.(event);
         }}
         style={[isFn ? style({ pressed }) : style, { transform: [{ scale }] }]}
      />
   );
}
