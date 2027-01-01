// Images for a chat: picked from the library or taken with the camera, made smaller on the phone, kept on
// the computer before the message goes, and the small copies of images already in a chat. A draft (its
// words and images) lives in the store, so leaving the chat or losing the connection does not lose it.
// VI: Ảnh cho chat: chọn từ thư viện hoặc chụp bằng camera, được thu nhỏ trên điện thoại, được máy tính giữ trước khi
// VI: tin nhắn đi, và bản thu nhỏ của ảnh đã có trong chat. Bản nháp (chữ và ảnh) nằm trong store, nên rời chat hay mất
// VI: kết nối không làm mất nó.
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { Linking } from 'react-native';
import { panelsGone } from './overlay';
import type { Row } from './places';
import type { PhoneAttachment } from './protocol';
import { question } from './question';
import { call, callOnce, changeDraft, getState, type DraftImage, toast } from './store';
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
export async function redraw(uri: string, base64 = false) {
   const context = ImageManipulator.manipulate(uri, { maxWidth: LONGEST, maxHeight: LONGEST });
   const image = await context.renderAsync();
   try {
      return await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.75, base64 });
   } finally {
      image.release();
      context.release();
   }
}

async function shrink(uri: string) {
   const { base64 } = await redraw(uri, true);
   if (!base64) throw new Error();
   return base64;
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
export function upload(hostId: string, chatId: string, image: DraftImage) {
   const { id, uri, name, terminal } = image;
   changeImage(hostId, chatId, id, { state: 'sending', problem: undefined, lost: false });
   line = line.then(async () => {
      const waiting = () => getState().drafts[`${hostId}:${chatId}`]?.images ?? [];
      // Removed while it waited its turn. VI: Đã bị bỏ trong lúc chờ tới lượt.
      const gone = () => !waiting().some((one) => one.id === id);
      if (gone()) return;
      // Each path goes into the terminal as its image arrives, so one picked earlier goes first: after it, or not while it failed.
      // VI: Đường dẫn vào terminal ngay khi ảnh tới, nên ảnh chọn trước phải đi trước: đi sau nó, hoặc không đi khi nó đang lỗi.
      const before = terminal && waiting().slice(0, waiting().findIndex((one) => one.id === id)).find((one) => !one.unreadable);
      if (before && before.state !== 'failed') return upload(hostId, chatId, image);
      if (before) return changeImage(hostId, chatId, id, { state: 'failed', problem: before.problem, lost: before.lost });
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
            if (gone()) return;
            const [part, last] = [base64.slice(at, at + PART), at + PART >= base64.length];
            // The last part puts the path in the terminal: sent again after its answer got lost, it does so only once.
            // VI: Phần cuối đặt đường dẫn vào terminal: gửi lại sau khi mất câu trả lời thì vẫn chỉ đặt một lần.
            kept = await answered<PhoneAttachment | null>(
               !terminal ? call(hostId, 'chat.attach', chatId, name, attempt, part, last)
               : last ? callOnce(hostId, `image-${id}`, 'pty.attach', chatId, attempt, part, last)
               : call(hostId, 'pty.attach', chatId, attempt, part, last)
            );
         }
         if (terminal) return changeDraft(hostId, chatId, ({ images }) => ({ images: images.filter((one) => one.id !== id) }));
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

// The photos the person chose or took, at most `room`; none when they turned back or it cannot be done, which is said here.
// VI: Các ảnh người dùng đã chọn hoặc chụp, nhiều nhất `room`; không có ảnh nào khi họ quay lại hoặc không làm được, và lý do được báo ngay ở đây.
export async function choosePhotos(from: 'library' | 'camera', room: number): Promise<ImagePicker.ImagePickerAsset[]> {
   let result: ImagePicker.ImagePickerResult;
   await panelsGone();
   try {
      if (from === 'camera') {
         if (!(await ImagePicker.requestCameraPermissionsAsync()).granted) {
            question(t('Camera is off for Flowie AI'), t('Allow the camera in the system settings to take a photo.'), [
               { text: t('Cancel'), style: 'cancel' },
               { text: t('Open settings'), onPress: () => void Linking.openSettings() },
            ]);
            return [];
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
      toast(`${from === 'camera' ? t('Could not take a photo') : t('Could not open the photo library')}: ${(cause as Error).message}`);
      return [];
   }
   // An old Android picker ignores the limit. VI: Bộ chọn ảnh của Android cũ bỏ qua giới hạn.
   return (result.assets ?? []).slice(0, room);
}

export async function addImages(hostId: string, chatId: string, from: 'library' | 'camera', terminal?: boolean) {
   const held = getState().drafts[`${hostId}:${chatId}`]?.images.length ?? 0;
   for (const image of waiting(hostId, chatId, await choosePhotos(from, MOST_IMAGES - held), terminal)) upload(hostId, chatId, image);
}

// Puts images in a chat's message box, on their way to the computer. VI: Đặt ảnh vào ô nhập của một chat, đang trên đường tới máy tính.
function waiting(hostId: string, chatId: string, given: { uri: string; fileName?: string | null }[], terminal?: boolean) {
   const added = given.map(({ uri, fileName }, index): DraftImage => ({
      id: `${Date.now()}-${index}`,
      uri,
      name: `${(fileName ?? 'photo').replace(/\.\w+$/, '')}.jpg`,
      state: 'sending',
      terminal,
   }));
   changeDraft(hostId, chatId, ({ images }) => ({ images: [...images, ...added] }));
   return added;
}

// Images shared from another app. The computer takes images only for a chat that is open there, and this one may not be yet;
// when it cannot be opened, each image says why. VI: Ảnh chia sẻ từ app khác. Máy tính chỉ nhận ảnh cho chat đang mở ở đó, mà
// VI: chat này có thể chưa mở; không mở được thì từng ảnh ghi lý do.
export async function addShared(hostId: string, { route, chatId, agent }: Row, uris: string[]) {
   if (!chatId || route.name !== 'session') return;
   const added = waiting(hostId, chatId, uris.map((uri) => ({ uri })));
   await call(hostId, 'chat.open', chatId, route.worktreeId, agent ?? 'claude').catch(() => {});
   for (const image of added) upload(hostId, chatId, image);
}

// The images of an earlier message, for the box or to be sent again: the computer has them already. One without a small copy here
// has no picture yet. VI: Ảnh của một tin cũ, để đưa vào ô nhập hoặc gửi lại: máy tính đã có chúng. Ảnh chưa có bản thu nhỏ ở đây
// VI: thì chưa có hình.
export const keptImages = (hostId: string, chatId: string, attachments: PhoneAttachment[] = []) =>
   attachments.map(({ ref, name }, index): DraftImage => ({ id: `${Date.now()}-${index}`, uri: heldThumbnail(hostId, chatId, ref!) ?? '', name, state: 'ready', ref }));

// Sends a failed image again. Those of a terminal go together, in their order, as they wait for each other.
// VI: Gửi lại một ảnh bị lỗi. Ảnh của terminal thì đi cùng nhau, đúng thứ tự, vì chúng chờ nhau.
export function retry(hostId: string, chatId: string, image: DraftImage) {
   const all = image.terminal ? (getState().drafts[`${hostId}:${chatId}`]?.images ?? []) : [image];
   for (const one of all) if (one.state === 'failed' && !one.unreadable) upload(hostId, chatId, one);
}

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
