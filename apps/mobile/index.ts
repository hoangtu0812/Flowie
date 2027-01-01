// The phone app's entry: the random source the protocol's keys need, then the app.
// VI: Lối vào của app điện thoại: nguồn ngẫu nhiên mà khoá của giao thức cần, rồi tới app.
import { getRandomValues } from 'expo-crypto';
import { registerRootComponent } from 'expo';

const crypto = (globalThis as { crypto?: { getRandomValues?: unknown } }).crypto;
if (!crypto?.getRandomValues) {
   (globalThis as { crypto: object }).crypto = { ...(crypto ?? {}), getRandomValues };
}

// Before the app, so an error while it loads is kept too. VI: Trước app, để lỗi lúc nạp app cũng được giữ.
// eslint-disable-next-line @typescript-eslint/no-require-imports
require('./src/errors').watchErrors();

// Loaded after the random source is in place. VI: Nạp sau khi đã có nguồn ngẫu nhiên.
// eslint-disable-next-line @typescript-eslint/no-require-imports
registerRootComponent(require('./src/App').App);
require('./trial-hook');
