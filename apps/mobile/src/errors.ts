// Errors of this app, kept on this phone only (DTD-2045): the last ten, with what the app was and where it broke. They are
// written at once, since a fatal one closes the app, and they leave the phone only when the person shares them.
// VI: Lỗi của app, chỉ giữ trên điện thoại này (DTD-2045): mười lỗi gần nhất, kèm phiên bản app và chỗ lỗi. Ghi ngay lập tức vì
// VI: lỗi nặng sẽ đóng app, và chỉ rời điện thoại khi người dùng chia sẻ.
import * as SecureStore from 'expo-secure-store';
import { Platform, Share } from 'react-native';
import { expo } from '../app.json';

export type AppError = { at: number; version: string; system: string; fatal: boolean; message: string; stack: string };
const MOST = 10;
// One key each: the phone's safe store takes about 2 KB a value. VI: Mỗi lỗi một khoá: kho an toàn của máy nhận khoảng 2 KB mỗi giá trị.
const keyOf = (index: number) => `flowie.error.${index}`;

function read(index: number): AppError | undefined {
   try {
      const text = SecureStore.getItem(keyOf(index));
      return text ? (JSON.parse(text) as AppError) : undefined;
   } catch {
      return undefined;
   }
}
export const errors = () =>
   Array.from({ length: MOST }, (_, index) => read(index))
      .filter((one) => !!one)
      .sort((a, b) => b.at - a.at);

export function record(cause: unknown, fatal: boolean) {
   try {
      const { message, stack } = cause instanceof Error ? cause : { message: String(cause), stack: '' };
      const kept = Array.from({ length: MOST }, (_, index) => read(index)?.at ?? 0);
      SecureStore.setItem(
         keyOf(kept.indexOf(Math.min(...kept))),
         JSON.stringify({
            at: Date.now(),
            version: expo.version,
            system: `${Platform.OS} ${Platform.Version}`,
            fatal,
            message: message.slice(0, 300),
            stack: (stack ?? '').slice(0, 1200),
         } satisfies AppError)
      );
   } catch {
      // Keeping an error must never cause another. VI: Việc ghi lỗi không bao giờ được gây thêm lỗi.
   }
}

export const clearErrors = () => Promise.all(Array.from({ length: MOST }, (_, index) => SecureStore.deleteItemAsync(keyOf(index))));

export const asText = (all: AppError[]) =>
   all
      .map(({ at, version, system, fatal, message, stack }) => `${new Date(at).toISOString()} · Flowie AI ${version} · ${system}${fatal ? ' · closed the app' : ''}\n${message}\n${stack}`)
      .join('\n\n');
export const shareErrors = (all: AppError[]) => Share.share({ title: 'Flowie AI errors', message: asText(all) });

type Globals = {
   ErrorUtils?: { getGlobalHandler(): (error: unknown, fatal?: boolean) => void; setGlobalHandler(handler: (error: unknown, fatal?: boolean) => void): void };
   HermesInternal?: { enablePromiseRejectionTracker?(options: { allRejections: boolean; onUnhandled(id: number, error: unknown): void }): void };
};
export function watchErrors() {
   const { ErrorUtils: utils, HermesInternal: hermes } = globalThis as unknown as Globals;
   const before = utils?.getGlobalHandler();
   utils?.setGlobalHandler((error, fatal) => {
      record(error, !!fatal);
      before?.(error, fatal);
   });
   // React Native reports these itself while developing. VI: Khi phát triển, React Native tự báo các lỗi này.
   if (!__DEV__) hermes?.enablePromiseRejectionTracker?.({ allRejections: true, onUnhandled: (_, error) => record(error, false) });
}
