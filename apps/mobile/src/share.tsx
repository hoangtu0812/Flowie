// Images another app shared with this one: the person picks a chat, and they wait in its message box, not sent yet. Drawn with
// the screens, so while the app is locked they wait behind the lock.
// VI: Ảnh app khác chia sẻ vào app này: người dùng chọn chat, rồi ảnh nằm chờ trong ô nhập của chat đó, chưa gửi. Được vẽ cùng
// VI: các màn, nên khi app đang khoá thì ảnh chờ sau khoá.
import type { ReactNode } from 'react';
import { Image, ScrollView, View } from 'react-native';
import { addShared, MOST_IMAGES } from './images';
import { desksOf, oldChats, rowsOf, type Row } from './places';
import type { HomeView } from './protocol';
import { endSharing, hostName, show, useStore } from './store';
import { TabRow } from './tab-row';
import { Text } from './text';
import { useColors } from './theme';
import { Heading, Sheet } from './ui';
import { t } from './words';

// The chats of the computers that are connected, to give one of them something; `children` shows what. VI: Các chat của những máy đang kết nối, để đưa một thứ cho một chat; `children` cho thấy đó là gì.
export function ChatPicker({ title, open, close, pick, takes = () => true, none, children }: { title: string; open: boolean; close: () => void; pick: (hostId: string, row: Row) => void; takes?: (view: HomeView) => boolean; none: string; children?: ReactNode }) {
   const { colors } = useColors();
   const hosts = useStore((state) => state.hosts);
   const status = useStore((state) => state.status);
   const homes = useStore((state) => state.homes);
   const places = hosts.flatMap((host) => {
      const view = homes[host.id];
      if (status[host.id] !== 'online' || !view || !takes(view)) return [];
      // Only chats: a terminal does not take it. VI: Chỉ chat: terminal không nhận.
      const rows = [...rowsOf(desksOf(host.id, view)), ...oldChats(host.id, view)].filter(({ route, chatId }) => route.name === 'session' && chatId);
      return rows.length ? [{ hostId: host.id, title: hostName(host), rows }] : [];
   });
   return (
      <Sheet title={title} open={open} close={close}>
         {children}
         {places.map(({ hostId, title: name, rows }) => (
            <View key={hostId}>
               {hosts.length > 1 && <Heading list title={name} />}
               <View style={{ paddingHorizontal: 8 }}>
                  {rows.map((row) => (
                     <TabRow
                        key={row.key}
                        hostId={hostId}
                        row={row}
                        place={row.place}
                        onPress={() => {
                           close();
                           show(row.route);
                           pick(hostId, row);
                        }}
                     />
                  ))}
               </View>
            </View>
         ))}
         {!places.length && <Text style={{ color: colors.muted, fontSize: 14, lineHeight: 20, textAlign: 'center', paddingHorizontal: 16, paddingVertical: 8 }}>{none}</Text>}
      </Sheet>
   );
}

export function ShareSheet() {
   const { colors } = useColors();
   const shared = useStore((state) => state.shared);
   const uris = shared?.slice(0, MOST_IMAGES);
   const hosts = useStore((state) => state.hosts);
   const status = useStore((state) => state.status);
   const homes = useStore((state) => state.homes);
   const online = hosts.filter(({ id }) => status[id] === 'online' && homes[id]);
   return (
      <ChatPicker
         title={t('Send to a chat')}
         open={!!shared}
         close={endSharing}
         takes={(view) => !!view.images}
         pick={(hostId, row) => void (uris && addShared(hostId, row, uris))}
         none={
            !hosts.length
               ? t('Pair a computer first, then share the image again.')
               : !online.length
                 ? t('Your chats show here once a computer is connected.')
                 : online.some(({ id }) => homes[id]!.images)
                   ? t('No chat is open. Open one, then share the image again.')
                   : t('Update Flowie Desktop to send images.')
         }
      >
         <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 16, paddingBottom: 8 }}>
            {uris?.map((uri, index) => (
               <Image
                  key={uri}
                  accessible
                  accessibilityRole="image"
                  accessibilityLabel={t('Image {0}', index + 1)}
                  source={{ uri }}
                  resizeMethod="resize"
                  style={{ width: 76, height: 76, borderRadius: 12, backgroundColor: colors.subtle }}
               />
            ))}
         </ScrollView>
         {!!shared && shared.length > MOST_IMAGES && <Text style={{ color: colors.muted, fontSize: 14, lineHeight: 19, paddingHorizontal: 16, paddingBottom: 8 }}>{t('A message takes at most {0} images, so only the first {0} are here.', MOST_IMAGES)}</Text>}
      </ChatPicker>
   );
}
