// Images in a chat: the row waiting in the message box, and those of a message already sent.
// VI: Ảnh trong chat: hàng ảnh đang chờ ở ô soạn, và ảnh của tin nhắn đã gửi.
import { createContext, useContext, useEffect, useState } from 'react';
import { ActivityIndicator, Image, ScrollView, View } from 'react-native';
import { heldThumbnail, MOST_IMAGES, retry, thumbnail } from './images';
import { Pressable } from './press';
import { Arrive } from './rows';
import type { PhoneAttachment } from './protocol';
import { changeDraft, getState, useStore, type DraftImage, type Sending } from './store';
import { Text } from './text';
import { useColors } from './theme';
import { Icon } from './ui';
import { t } from './words';

const TILE = 76;
// The remove button's 44 dp reach past the image's corner, so a tap on the middle of the image is never a removal.
// VI: Vùng chạm 44 dp của nút bỏ ảnh nhô ra ngoài góc ảnh, để bấm vào giữa ảnh không bao giờ là bỏ ảnh.
const EDGE = 12;

// Messages on their way, until the chat has them. VI: Các tin đang được gửi, tới khi chat đã có chúng.
export function useSending(hostId: string, chatId: string, last?: { id: string; text: string }) {
   const sending = useStore((now) => now.sending[`${hostId}:${chatId}`]);
   return sending?.filter(({ text, after }) => !last || last.id === after || last.text.trim() !== text) ?? [];
}
export function SendingMessages({ messages }: { messages: Sending[] }) {
   const { colors } = useColors();
   return messages.map(({ id, text, images }) => (
      <Arrive key={id}>
      <View style={{ alignSelf: 'flex-end', alignItems: 'flex-end', maxWidth: '85%', gap: 6 }}>
         <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 6 }}>
            {images.map(({ id: image, uri }) => !!uri && <Image key={image} accessible={false} source={{ uri }} style={{ width: 56, height: 56, borderRadius: 12 }} />)}
         </View>
         {!!text && (
            <View style={{ backgroundColor: colors.subtle, borderRadius: 16, paddingHorizontal: 15, paddingVertical: 10, opacity: 0.7 }}>
               <Text style={{ color: colors.text, fontSize: 16, lineHeight: 24 }}>{text}</Text>
            </View>
         )}
         <Text accessibilityLiveRegion="polite" style={{ color: colors.muted, fontSize: 13, lineHeight: 18 }}>{t('Sending…')}</Text>
      </View>
      </Arrive>
   ));
}

export function DraftImages({ hostId, chatId, images }: { hostId: string; chatId: string; images: DraftImage[] }) {
   const { colors } = useColors();
   if (!images.length) return null;
   const failed = images.find(({ state }) => state === 'failed');
   const over = images.length - MOST_IMAGES;
   return (
      <View style={{ gap: 4, paddingHorizontal: 4, paddingBottom: 4 }}>
         <ScrollView horizontal keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false}>
            {images.map((image, index) => (
               <View key={image.id} style={{ paddingTop: EDGE, paddingRight: EDGE }}>
                  <Pressable
                     accessibilityRole={image.state === 'failed' && !image.unreadable ? 'button' : 'image'}
                     accessibilityLabel={t('Image {0}, {1}', index + 1, image.unreadable ? t('cannot be read') : image.state === 'failed' ? t('not uploaded, try again') : image.state === 'sending' ? t('uploading') : t('ready'))}
                     disabled={image.state !== 'failed' || image.unreadable}
                     onPress={() => retry(hostId, chatId, image)}
                     style={{ borderRadius: 12, overflow: 'hidden', backgroundColor: colors.subtle }}
                  >
                     <Image
                        source={{ uri: image.uri }}
                        resizeMethod="resize"
                        style={{ width: TILE, height: TILE, opacity: image.state === 'ready' ? 1 : 0.4 }}
                     />
                     {image.state !== 'ready' && !image.unreadable && (
                        <View style={{ position: 'absolute', left: 0, right: 0, bottom: 8, alignItems: 'center' }}>
                           {image.state === 'sending' ? (
                              <ActivityIndicator color={colors.text} />
                           ) : (
                              <Text
                                 style={{
                                    color: colors.error,
                                    backgroundColor: colors.card,
                                    paddingHorizontal: 6,
                                    borderRadius: 8,
                                    fontSize: 13,
                                    fontWeight: '700',
                                 }}
                              >{t('Retry')}</Text>
                           )}
                        </View>
                     )}
                  </Pressable>
                  <Pressable
                     accessibilityRole="button"
                     accessibilityLabel={t('Remove image {0}', index + 1)}
                     onPress={() => changeDraft(hostId, chatId, (now) => ({ images: now.images.filter(({ id }) => id !== image.id) }))}
                     style={{
                        position: 'absolute',
                        top: 0,
                        right: 0,
                        width: 44,
                        height: 44,
                        alignItems: 'center',
                        justifyContent: 'center',
                     }}
                  >
                     <View
                        style={{
                           width: 22,
                           height: 22,
                           borderRadius: 999,
                           backgroundColor: '#000b',
                           alignItems: 'center',
                           justifyContent: 'center',
                        }}
                     >
                        <Icon name="X" size={14} color="#fff" />
                     </View>
                  </Pressable>
               </View>
            ))}
         </ScrollView>
         {!!failed && (
            <Text style={{ color: colors.error, fontSize: 13 }}>{failed.terminal ? (failed.unreadable ? t('This image could not be read.') : failed.problem) : failed.unreadable ? t('This image could not be read. Remove it to send.') : t('Image not uploaded: {0} Tap it to try again.', failed.problem)}</Text>
         )}
         {over > 0 && (
            <Text
               style={{ color: colors.error, fontSize: 13 }}
            >{t('A message takes at most {0} images. Remove {1} to send.', MOST_IMAGES, over)}</Text>
         )}
      </View>
   );
}

// The chat the images belong to, and the rows that have been on screen: only those fetch their images. A
// context, so a row coming into view redraws its images and no other row.
// VI: Chat chứa ảnh, và các dòng đã hiện trên màn hình: chỉ những dòng đó tải ảnh. Dùng context để khi một dòng hiện ra
// VI: thì chỉ ảnh của nó được vẽ lại.
export const ImagePlace = createContext<{ hostId: string; chatId: string; seen: Set<string> }>({
   hostId: '',
   chatId: '',
   seen: new Set(),
});

// `row` is the record that must be on screen first; without it the files load at once (the open queue).
// VI: `row` là bản ghi phải hiện trên màn hình trước; không có thì file được tải ngay (hàng đợi đang mở).
export function SentFiles({ files, row }: { files: PhoneAttachment[]; row?: string }) {
   return (
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: row ? 'flex-end' : 'flex-start', gap: 6 }}>
         {files.map((file, index) => (
            <SentFile key={file.ref ?? index} file={file} row={row} />
         ))}
      </View>
   );
}

function SentFile({ file, row }: { file: PhoneAttachment; row?: string }) {
   const { colors } = useColors();
   const { hostId, chatId, seen } = useContext(ImagePlace);
   const online = useStore((now) => now.status[hostId] === 'online');
   const ref = /^image\/(png|jpeg|gif|webp)$/.test(file.mime) ? file.ref : undefined;
   const [image, setImage] = useState(() => (ref ? heldThumbnail(hostId, chatId, ref) : ''));
   const wanted = !!ref && image === undefined && online && (!row || seen.has(row));
   useEffect(() => {
      if (!wanted || !ref) return;
      let here = true;
      thumbnail(hostId, chatId, ref).then(
         (url) => here && setImage(url),
         // A dropped connection asks again when it is back. VI: Rớt kết nối thì hỏi lại khi có mạng.
         () => here && getState().status[hostId] === 'online' && setImage('')
      );
      return () => void (here = false);
   }, [wanted]);
   const size = row ? 112 : 56;
   if (image || image === undefined) {
      return (
         <View
            accessible
            accessibilityRole="image"
            accessibilityLabel={t('Image {0}', file.name)}
            style={{
               width: size,
               height: size,
               borderRadius: 12,
               overflow: 'hidden',
               backgroundColor: colors.subtle,
               justifyContent: 'center',
            }}
         >
            {image ? (
               <Image source={{ uri: image }} onError={() => setImage('')} style={{ width: size, height: size }} />
            ) : (
               wanted && <ActivityIndicator color={colors.muted} />
            )}
         </View>
      );
   }
   return (
      <View style={{ maxWidth: '100%', borderRadius: 12, paddingHorizontal: 10, paddingVertical: 8, backgroundColor: colors.subtle }}>
         <Text style={{ color: colors.text, fontSize: 13 }}>{file.name}</Text>
      </View>
   );
}
