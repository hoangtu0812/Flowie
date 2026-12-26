// One open tab as a row, for lists, searches and the workers under a chat: what it is, what it says, and how it stands. Beside it
// the question before a tab is closed.
// VI: Một tab đang mở thành một dòng, cho danh sách, tìm kiếm và các worker dưới một chat: là gì, đang nói gì, và ra sao. Bên cạnh là câu
// VI: hỏi trước khi đóng một tab.
import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { groupOf, placeName, sayOf, type Row } from './places';
import { askClose, closeTab, endTab, hostName, useStore } from './store';
import { Text } from './text';
import { useColors } from './theme';
import { ago, Button, closingOf, Dot, KindIcon, Ran, Sheet, stateColor } from './ui';
import { t } from './words';

// How a tab stands, at the end of its row. VI: Tình trạng của tab, ở cuối dòng của nó.
function Standing({ hostId, row }: { hostId: string; row: Row }) {
   const { colors } = useColors();
   const since = useStore((state) => state.started[hostId]?.[row.chatId ?? '']);
   const group = groupOf(row.state);
   const word = row.state === 'ended' ? t('Ended') : ago(row.at);
   return (
      <>
         {row.kind === 'chat' || row.kind === 'terminal' ? <Dot color={stateColor(row.state)} live={group === 'working'} /> : null}
         {group === 'working' ? !!since && <Ran since={since} /> : !!word && <Text style={{ fontSize: 13, color: colors.muted }}>{word}</Text>}
      </>
   );
}

// `place` goes before what it says, for a list of tabs of several places; `small` is for the workers in a card.
// VI: `place` đứng trước nội dung, cho danh sách tab ở nhiều nơi; `small` dành cho các worker trong một thẻ.
export function TabRow({ hostId, row, place, small, onPress }: { hostId: string; row: Row; place?: string; small?: boolean; onPress: () => void }) {
   const view = useStore((state) => state.homes[hostId]);
   const { text, step, asks } = sayOf(row, view);
   const closing = closingOf(hostId, row);
   return (
      <ListRow
         small={small}
         icon={<KindIcon row={row} size={small ? 18 : 22} />}
         title={row.title}
         about={[place, step ?? text].filter(Boolean).join(' · ')}
         attention={asks}
         right={<Standing hostId={hostId} row={row} />}
         onPress={onPress}
         onLongPress={closing && (() => askClose(closing))}
         close={closing && (() => closeTab(closing))}
      />
   );
}

export function ListRow({ icon, title, about, attention, small, right, onPress, onLongPress, close }: { icon: ReactNode; title: string; about?: string; attention?: boolean; small?: boolean; right?: ReactNode; onPress?: () => void; onLongPress?: () => void; close?: () => void }) {
   const { colors } = useColors();
   return (
      <Pressable
         android_ripple={{ color: colors.border }}
         accessibilityRole={onPress && 'button'}
         accessibilityActions={close && [{ name: 'close', label: t('Close {0}', title) }]}
         onAccessibilityAction={close}
         disabled={!onPress}
         onPress={onPress}
         onLongPress={onLongPress}
         style={{ flexDirection: 'row', alignItems: 'center', gap: small ? 10 : 12, minHeight: small ? 48 : 56, paddingHorizontal: 10, paddingVertical: small ? 5 : 8, borderRadius: 14, overflow: 'hidden' }}
      >
         {icon}
         <View style={{ flex: 1 }}>
            <Text numberOfLines={1} style={{ fontSize: small ? 14.5 : 16, lineHeight: small ? 19 : 21, fontWeight: small ? '500' : '600', color: colors.text }}>
               {title}
            </Text>
            {!!about && (
               <Text numberOfLines={1} style={{ fontSize: small ? 13 : 13.5, lineHeight: small ? 17 : 19, color: attention ? colors.attention : colors.muted }}>
                  {about}
               </Text>
            )}
         </View>
         {right}
      </Pressable>
   );
}

// The question before a tab is closed. VI: Câu hỏi trước khi đóng một tab.
export function CloseSheet() {
   const { colors } = useColors();
   const closing = useStore((state) => state.closing);
   const host = useStore((state) => state.hosts.find(({ id }) => id === closing?.hostId));
   const tree = useStore((state) => state.homes[closing?.hostId ?? '']?.worktrees.find(({ id }) => id === closing?.tree));
   return (
      <Sheet title={closing?.tab.kind === 'terminal' ? t('Close this terminal?') : t('Close this chat?')} open={!!closing} close={() => askClose()}>
         <View style={{ gap: 12, paddingHorizontal: 16 }}>
            <View style={{ backgroundColor: colors.subtle, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 10 }}>
               <Text numberOfLines={2} style={{ color: colors.text, fontSize: 15, lineHeight: 20, fontWeight: '600' }}>
                  {closing?.title}
               </Text>
               {tree && (
                  <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 14, lineHeight: 20 }}>
                     {placeName(tree)}
                  </Text>
               )}
            </View>
            <Text style={{ color: colors.muted, fontSize: 15, lineHeight: 21 }}>
               {closing?.busy ? t('What is running in it on {0} stops. The tab closes on the computer too.', hostName(host)) : t('The tab closes on the computer too.')}
            </Text>
            <Button wide variant="destructive" label={closing?.busy ? t('Stop and close') : t('Close tab')} onPress={() => closing && void endTab(closing)} />
            <Button wide label={t('Cancel')} onPress={() => askClose()} />
         </View>
      </Sheet>
   );
}
