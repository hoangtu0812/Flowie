// Images another app shared with this one: the person picks a chat, and they wait in its message box, not sent yet. Drawn with
// the screens, so while the app is locked they wait behind the lock.
// VI: Ảnh app khác chia sẻ vào app này: người dùng chọn chat, rồi ảnh nằm chờ trong ô nhập của chat đó, chưa gửi. Được vẽ cùng
// VI: các màn, nên khi app đang khoá thì ảnh chờ sau khoá.
import { Image, ScrollView, View } from 'react-native';
import { addShared, MOST_IMAGES } from './images';
import { drawerSections } from './places';
import { endSharing, hostName, show, useStore } from './store';
import { TabLine } from './tab-line';
import { Text } from './text';
import { useColors } from './theme';
import { Heading, Sheet } from './ui';
import { t } from './words';

const NONE = new Map();

export function ShareSheet() {
   const { colors } = useColors();
   const shared = useStore((state) => state.shared);
   const uris = shared?.slice(0, MOST_IMAGES);
   const hosts = useStore((state) => state.hosts);
   const status = useStore((state) => state.status);
   const homes = useStore((state) => state.homes);
   const online = hosts.filter(({ id }) => status[id] === 'online' && homes[id]);
   // Only chats take images: group chats and terminals do not. VI: Chỉ chat nhận ảnh: group chat và terminal thì không.
   const places = online
      .filter(({ id }) => homes[id]!.images)
      .flatMap((host) =>
         drawerSections(host.id, homes[host.id]!, NONE).map(({ key, title, rows }) => ({
            key: `${host.id}:${key}`,
            hostId: host.id,
            title: hosts.length > 1 ? `${title} · ${hostName(host)}` : title,
            rows: rows.filter(({ route }) => route.name === 'bot' || route.name === 'session'),
         }))
      )
      .filter(({ rows }) => rows.length);
   return (
      <Sheet title={t('Send to a chat')} open={!!shared} close={endSharing}>
         <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 16, paddingBottom: 8 }}>
            {uris?.map((uri, index) => (
               <Image
                  key={uri}
                  accessible
                  accessibilityRole="image"
                  accessibilityLabel={t('Image {0}', index + 1)}
                  source={{ uri }}
                  resizeMethod="resize"
                  style={{ width: 76, height: 76, borderRadius: 10, backgroundColor: colors.subtle }}
               />
            ))}
         </ScrollView>
         {!!shared && shared.length > MOST_IMAGES && <Text style={{ color: colors.muted, fontSize: 14, lineHeight: 19, paddingHorizontal: 16, paddingBottom: 8 }}>{t('A message takes at most {0} images, so only the first {0} are here.', MOST_IMAGES)}</Text>}
         {places.map(({ key, hostId, title, rows }) => (
            <View key={key}>
               <Heading list title={title} />
               <View style={{ paddingHorizontal: 8 }}>
                  {rows.map((row) => (
                     <TabLine
                        key={row.key}
                        hostId={hostId}
                        row={{ ...row, under: false }}
                        live
                        onPress={() => {
                           endSharing();
                           show(row.route);
                           if (uris) void addShared(hostId, row, uris);
                        }}
                     />
                  ))}
               </View>
            </View>
         ))}
         {!places.length && (
            <Text style={{ color: colors.muted, fontSize: 15, lineHeight: 20, textAlign: 'center', paddingHorizontal: 16, paddingVertical: 8 }}>
               {!hosts.length
                  ? t('Pair a computer first, then share the image again.')
                  : !online.length
                    ? t('Your chats show here once a computer is connected.')
                    : online.some(({ id }) => homes[id]!.images)
                      ? t('No chat is open. Open one, then share the image again.')
                      : t('Update Flowie Desktop to send images.')}
            </Text>
         )}
      </Sheet>
   );
}
