// A question in the system's own box. The only way to open one (scripts/check-places.mjs), so none of them can be answered past the app lock.
// VI: Hộp thoại hỏi của hệ thống. Đây là cách duy nhất để mở hộp thoại (scripts/check-places.mjs), nên không hộp nào trả lời được khi app đang khoá.
import { Alert, type AlertButton } from 'react-native';
import { unlessLocked } from './places';
import { getState } from './store';

type Button = Pick<AlertButton, 'text' | 'style'> & { onPress?: () => void };
// Android's Back and a press beside the box close it like its first button, which does nothing. VI: Nút Back của Android và chạm ra ngoài đóng hộp thoại như
// VI: nút đầu tiên của nó, vốn không làm gì.
export const question = (title: string, text: string, buttons: Button[]) => Alert.alert(title, text, unlessLocked(buttons, () => !!getState().locked), { cancelable: true });
