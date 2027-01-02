// What Chat of Desktop does outside its window, on a phone (DTD-2336): people-does.generated.ts is a part of Desktop's own file and gets these from here.
// VI: Những gì Chat của Desktop làm bên ngoài cửa sổ, trên điện thoại (DTD-2336): people-does.generated.ts là một phần file của chính Desktop và lấy những
// VI: thứ này từ đây.
import * as Clipboard from 'expo-clipboard';
import { Linking } from 'react-native';
import { toast } from './store';
import { t } from './words';

// A page of Flowie web opens in the browser. VI: Một trang của Flowie web mở trong trình duyệt.
export const shell = { openExternal: (url: string) => void Linking.openURL(url).catch(() => toast(t('Nothing on this phone opens this link.'))) };
export const clipboard = { writeText: (words: string) => void Clipboard.setStringAsync(words).then(() => toast(t('Copied')), () => toast(t('It could not be done.'))) };
