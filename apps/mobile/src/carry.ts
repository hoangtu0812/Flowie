// What the finger carries over the tiles of a tablet, and which tile is under it. The place moves with every touch, so it is no part of the store.
// VI: Thứ ngón tay mang qua các ô của máy tính bảng, và ô nào đang ở dưới nó. Vị trí đổi theo từng cú chạm, nên không nằm trong store.
import { Animated } from 'react-native';
import { tileAt, type Box } from './board';
import { getState, setDrag } from './store';

// The tiles in view and where the first corner is in the window. VI: Các ô đang thấy và góc đầu tiên nằm ở đâu trong cửa sổ.
export const ground: { boxes: Box[]; left: number; top: number } = { boxes: [], left: 0, top: 0 };
export const carried = new Animated.ValueXY();
export function carry(x: number, y: number) {
   carried.setValue({ x, y });
   const { drag } = getState();
   const over = tileAt(ground.boxes, x - ground.left, y - ground.top);
   if (drag && drag.over !== over) setDrag({ ...drag, over });
}
