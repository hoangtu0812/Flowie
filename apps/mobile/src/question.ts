// A question in the system's own box. The only way to open one (scripts/check-places.mjs), so none of them can be answered past the app lock.
// VI: Hộp thoại hỏi của hệ thống. Đây là cách duy nhất để mở hộp thoại (scripts/check-places.mjs), nên không hộp nào trả lời được khi app đang khoá.
import { Alert, type AlertButton } from 'react-native';
import { unlessLocked } from './places';
import { getState } from './store';

type Button = Pick<AlertButton, 'text' | 'style'> & { onPress?: () => void };
export const question = (title: string, text: string, buttons: Button[]) => Alert.alert(title, text, unlessLocked(buttons, () => !!getState().locked));
