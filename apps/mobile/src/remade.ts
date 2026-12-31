// Android makes the whole screen anew when a phone that folds turns to its other screen and that one draws at another size. Handling the change
// in the app instead leaves words measured for the old size, cut short. So what the screen held is handed to the new one here: only when the size
// did change, and right away; a screen opened again later starts as it always did.
// VI: Android tạo lại cả màn hình khi máy gập chuyển sang màn kia mà màn đó vẽ ở mức phóng to khác. Nếu app tự xử lý thay đổi này thì chữ vẫn được
// VI: đo theo cỡ cũ và bị cắt. Vì vậy những gì màn hình đang giữ được chuyển cho màn mới ở đây: chỉ khi mức phóng to thật sự đổi, và ngay lúc đó;
// VI: màn hình mở lại sau này vẫn bắt đầu như trước nay.
import { useLayoutEffect, useRef, useState } from 'react';
import { PixelRatio } from 'react-native';

const RIGHT_AWAY = 10_000;
const held = new Map<string, { scale: number; at: number; value: unknown }>();

export function useRemade<T>(key: string, hold: () => T | undefined): T | undefined {
   const [before] = useState(() => {
      const last = held.get(key);
      return last && last.scale !== PixelRatio.get() && Date.now() - last.at < RIGHT_AWAY ? (last.value as T | undefined) : undefined;
   });
   const now = useRef(hold);
   now.current = hold;
   useLayoutEffect(() => {
      const scale = PixelRatio.get();
      return () => void held.set(key, { scale, at: Date.now(), value: now.current() });
   }, [key]);
   return before;
}
