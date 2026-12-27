// The light tap of the phone's motor: an answer given, a message sent, an agent that needs one. Off in Settings › Appearance.
// VI: Cú rung nhẹ của điện thoại: khi trả lời, khi gửi tin, khi một agent cần bạn. Tắt được trong Cài đặt › Giao diện.
import { ImpactFeedbackStyle, impactAsync } from 'expo-haptics';
import { AppState } from 'react-native';
import { getState } from './store';

export const buzz = () => void (getState().settings.haptics && AppState.currentState === 'active' && impactAsync(ImpactFeedbackStyle.Light).catch(() => {}));
