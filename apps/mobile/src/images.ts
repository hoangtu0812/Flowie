// Images for a chat: picked from the library or taken with the camera, made smaller on the phone, kept on
// the computer before the message goes, and the small copies of images already in a chat. A draft (its
// words and images) lives in the store, so leaving the chat or losing the connection does not lose it.
// VI: Ảnh cho chat: chọn từ thư viện hoặc chụp bằng camera, được thu nhỏ trên điện thoại, được máy tính giữ trước khi
// VI: tin nhắn đi, và bản thu nhỏ của ảnh đã có trong chat. Bản nháp (chữ và ảnh) nằm trong store, nên rời chat hay mất
// VI: kết nối không làm mất nó.
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { Alert, Linking } from 'react-native';
import type { DrawerRow } from './places';
import type { PhoneAttachment } from './protocol';
import { call, changeDraft, getState, type DraftImage, toast } from './store';
import { t } from './words';

export const MOST_IMAGES = 5;
// Enough to read a full page or a screenshot; the agents' models scale larger images down themselves.
// VI: Đủ để đọc một trang giấy hay ảnh chụp màn hình; model của agent tự thu nhỏ ảnh lớn hơn.
const LONGEST = 2048;
// Sealing a frame holds the screen, so an image goes in parts of this many letters, each a short moment.
// VI: Niêm một khung làm màn hình đứng, nên ảnh đi theo từng phần chừng này ký tự, mỗi phần chỉ một thoáng.
const PART = 64 * 1024;
const PATIENCE = 60_000;

// A JPEG drawn anew: upright, at most LONGEST on its long side, without the photo's EXIF (place, device).
// VI: Một JPEG được vẽ lại: đúng chiều, cạnh dài tối đa LONGEST, không còn EXIF của ảnh (vị trí, thiết bị).
async function shrink(uri: string) {
   const context = ImageManipulator.manipulate(uri, { maxWidth: LONGEST, maxHeight: LONGEST });
   const image = await context.renderAsync();
   try {
      const { base64 } = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.75, base64: true });
      if (!base64) throw new Error();
      return base64;
   } finally {
      image.release();
      context.release();
   }
}

// A connection that died quietly never answers. VI: Kết nối chết lặng lẽ thì không bao giờ trả lời.
function answered<T>(asked: Promise<T>) {
   return new Promise<T>((done, fail) => {
      const timer = setTimeout(() => fail(new Error(t('The computer did not answer.'))), PATIENCE);
      void asked.then(done, fail).finally(() => clearTimeout(timer));
   });
}

export const changeImage = (hostId: string, chatId: string, id: string, change: Partial<DraftImage>) =>
   changeDraft(hostId, chatId, ({ images }) => ({ images: images.map((one) => (one.id === id ? { ...one, ...change } : one)) }));

// One image at a time, so five photos never fill the memory together. VI: Mỗi lúc một ảnh, để năm ảnh không cùng chiếm bộ nhớ.
let line = Promise.resolve();
export function upload(hostId: string, chatId: string, { id, uri, name }: DraftImage) {
   changeImage(hostId, chatId, id, { state: 'sending', problem: undefined, lost: false });
   line = line.then(async () => {
      // Removed while it waited its turn. VI: Đã bị bỏ trong lúc chờ tới lượt.
      if (!getState().drafts[`${hostId}:${chatId}`]?.images.some((one) => one.id === id)) return;
      let base64: string;
      try {
         base64 = await shrink(uri);
      } catch {
         return changeImage(hostId, chatId, id, { state: 'failed', unreadable: true });
      }
      try {
         const attempt = `${id}-${Date.now()}`;
         let kept: PhoneAttachment | null = null;
         for (let at = 0; at < base64.length; at += PART) {
            kept = await answered(
               call<PhoneAttachment | null>(
                  hostId,
                  'chat.attach',
                  chatId,
                  name,
                  attempt,
                  base64.slice(at, at + PART),
                  at + PART >= base64.length
               )
            );
         }
         changeImage(hostId, chatId, id, { state: 'ready', ref: kept?.ref });
      } catch (cause) {
         changeImage(hostId, chatId, id, {
            state: 'failed',
            problem: (cause as Error).message,
            lost: getState().status[hostId] !== 'online',
         });
      }
   });
}

export async function addImages(hostId: string, chatId: string, from: 'library' | 'camera') {
   const held = getState().drafts[`${hostId}:${chatId}`]?.images.length ?? 0;
   const room = MOST_IMAGES - held;
   let result: ImagePicker.ImagePickerResult;
   try {
      if (from === 'camera') {
         if (!(await ImagePicker.requestCameraPermissionsAsync()).granted) {
            return Alert.alert(t('Camera is off for Flowie AI'), t('Allow the camera in the system settings to take a photo.'), [
               { text: t('Cancel'), style: 'cancel' },
               { text: t('Open settings'), onPress: () => void Linking.openSettings() },
            ]);
         }
         result = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'] });
      } else {
         result = await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ['images'],
            allowsMultipleSelection: room > 1,
            selectionLimit: room,
            orderedSelection: true,
         });
      }
   } catch (cause) {
      return toast(`${from === 'camera' ? t('Could not take a photo') : t('Could not open the photo library')}: ${(cause as Error).message}`);
   }
   // An old Android picker ignores the limit. VI: Bộ chọn ảnh của Android cũ bỏ qua giới hạn.
   for (const image of waiting(hostId, chatId, (result.assets ?? []).slice(0, room))) upload(hostId, chatId, image);
}

// Puts images in a chat's message box, on their way to the computer. VI: Đặt ảnh vào ô nhập của một chat, đang trên đường tới máy tính.
function waiting(hostId: string, chatId: string, given: { uri: string; fileName?: string | null }[]) {
   const added = given.map(({ uri, fileName }, index): DraftImage => ({
      id: `${Date.now()}-${index}`,
      uri,
      name: `${(fileName ?? 'photo').replace(/\.\w+$/, '')}.jpg`,
      state: 'sending',
   }));
   changeDraft(hostId, chatId, ({ images }) => ({ images: [...images, ...added] }));
   return added;
}

// Images shared from another app. The computer takes images only for a chat that is open there, and this one may not be yet;
// when it cannot be opened, each image says why. VI: Ảnh chia sẻ từ app khác. Máy tính chỉ nhận ảnh cho chat đang mở ở đó, mà
// VI: chat này có thể chưa mở; không mở được thì từng ảnh ghi lý do.
export async function addShared(hostId: string, { route, chatId, agent, bot }: DrawerRow, uris: string[]) {
   const worktreeId = bot ? 'bot::' + bot.folder : route.name === 'session' ? route.worktreeId : undefined;
   if (!chatId || !worktreeId) return;
   const added = waiting(hostId, chatId, uris.map((uri) => ({ uri })));
   await call(hostId, 'chat.open', chatId, worktreeId, agent ?? bot?.agent ?? 'claude').catch(() => {});
   for (const image of added) upload(hostId, chatId, image);
}

// The images of an earlier message, for the box or to be sent again: the computer has them already. One without a small copy here
// has no picture yet. VI: Ảnh của một tin cũ, để đưa vào ô nhập hoặc gửi lại: máy tính đã có chúng. Ảnh chưa có bản thu nhỏ ở đây
// VI: thì chưa có hình.
export const keptImages = (hostId: string, chatId: string, attachments: PhoneAttachment[] = []) =>
   attachments.map(({ ref, name }, index): DraftImage => ({ id: `${Date.now()}-${index}`, uri: heldThumbnail(hostId, chatId, ref!) ?? '', name, state: 'ready', ref }));

// Images the connection dropped go again once it is back. VI: Ảnh hỏng do rớt mạng được gửi lại khi có kết nối.
export function retryLost(hostId: string, chatId: string) {
   for (const image of getState().drafts[`${hostId}:${chatId}`]?.images ?? []) if (image.lost) upload(hostId, chatId, image);
}

// Small copies already fetched, the oldest let go first; '' means the computer has none to show.
// VI: Các bản thu nhỏ đã tải, bản cũ nhất bị bỏ trước; '' nghĩa là máy tính không có ảnh để hiện.
const MOST_THUMBNAILS = 80;
const thumbnails = new Map<string, string | Promise<string>>();
const keyOf = (hostId: string, chatId: string, ref: string) => `${hostId}:${chatId}:${ref}`;
export function heldThumbnail(hostId: string, chatId: string, ref: string) {
   const held = thumbnails.get(keyOf(hostId, chatId, ref));
   return typeof held === 'string' ? held : undefined;
}
export function thumbnail(hostId: string, chatId: string, ref: string): Promise<string> {
   const key = keyOf(hostId, chatId, ref);
   const held = thumbnails.get(key);
   if (held !== undefined) return Promise.resolve(held);
   const asked = call<string>(hostId, 'chat.attachment', chatId, ref).then(
      (url) => {
         const image = /^data:image\/(png|jpeg|gif|webp);base64,/.test(url) ? url : '';
         thumbnails.set(key, image);
         return image;
      },
      (cause) => {
         thumbnails.delete(key);
         throw cause;
      }
   );
   thumbnails.set(key, asked);
   if (thumbnails.size > MOST_THUMBNAILS) thumbnails.delete(thumbnails.keys().next().value!);
   return asked;
}
