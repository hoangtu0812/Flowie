// One open tab as a row, for lists, searches and the workers under a chat: what it is, what it says, and how it stands. Beside it
// the question before a tab is closed.
// VI: Một tab đang mở thành một dòng, cho danh sách, tìm kiếm và các worker dưới một chat: là gì, đang nói gì, và ra sao. Bên cạnh là câu
// VI: hỏi trước khi đóng một tab.
import { createContext, useContext, type ReactNode } from 'react';
import { View } from 'react-native';
import { Ring } from './effects';
import { groupOf, placeName, ranFor, sayOf, type Row } from './places';
import { Pressable } from './press';
import { askClose, closeTab, endTab, hostName, useStore } from './store';
import { Text } from './text';
import { STATE, useColors } from './theme';
import { ago, Button, closingOf, KindIcon, Ran, Sheet } from './ui';
import { t } from './words';

// How a tab stands, in a word. VI: Tình trạng của tab, bằng một từ.
export function standing({ kind, state }: Row) {
   const group = groupOf(state);
   if (group !== 'idle') return { waiting: t('Needs you'), working: t('Working'), failed: t('Failed'), done: t('Done') }[group];
   return state === 'ended' ? t('Ended') : kind === 'terminal' ? t('Running') : '';
}

function Standing({ hostId, row }: { hostId: string; row: Row }) {
   const { colors } = useColors();
   const since = useStore((state) => state.started[hostId]?.[row.chatId ?? '']);
   const group = groupOf(row.state);
   const word = standing(row);
   // A worker says how long it worked. VI: Worker cho biết đã làm bao lâu.
   const when = row.startedAt && row.doneAt ? ranFor(row.doneAt - row.startedAt) : ago(row.at);
   return (
      <View style={{ alignItems: 'flex-end' }}>
         {group === 'working' ? !!(row.startedAt ?? since) && <Ran since={(row.startedAt ?? since)!} /> : !!when && <Text style={{ fontSize: 13, lineHeight: 17, color: colors.muted }}>{when}</Text>}
         {!!word && <Text style={{ fontSize: 13, lineHeight: 17, color: { waiting: colors.attention, working: colors.caution, failed: colors.error, done: colors.added, idle: colors.muted }[group] }}>{word}</Text>}
      </View>
   );
}

// The icon of a tab in a small tile, with light going round it while it works and a still ring while it needs the person.
// VI: Icon của tab trong một ô nhỏ, có vệt sáng chạy quanh khi đang làm việc và viền đứng yên khi cần người dùng.
function Tile({ row, small }: { row: Row; small?: boolean }) {
   const { colors } = useColors();
   const group = groupOf(row.state);
   const size = small ? 26 : 32;
   return (
      <View style={{ width: size, height: size, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.subtle, borderWidth: group === 'waiting' ? 1.5 : 0, borderColor: colors.attention }}>
         {group === 'working' && <Ring kind="work" color={STATE.working} radius={8} fill={colors.subtle} />}
         <KindIcon row={row} size={small ? 16 : 19} />
      </View>
   );
}

// Takes a row off a list that lies beside the tiles of a tablet, to carry it into one of them; without it holding a row asks to close it.
// VI: Nhấc một dòng khỏi danh sách nằm cạnh các ô của máy tính bảng để mang vào một ô; không có nó thì giữ lâu một dòng là hỏi đóng tab.
export const Lift = createContext<((row: Row, close?: () => void) => void) | undefined>(undefined);

// `place` goes before what it says, for a list of tabs of several places; `small` is for the workers under a chat; `say` takes the place of
// what the tab says; `front` marks the tile in front on the computer and `here` the one open beside the list.
// VI: `place` đứng trước nội dung, cho danh sách tab ở nhiều nơi; `small` dành cho các worker dưới một chat; `say` thay cho câu của tab; `front`
// VI: đánh dấu ô đang ở trước trên máy tính, còn `here` là ô đang mở bên cạnh danh sách.
export function TabRow({ hostId, row, place, small, say, front, here, onPress }: { hostId: string; row: Row; place?: string; small?: boolean; say?: string; front?: boolean; here?: boolean; onPress: () => void }) {
   const { colors } = useColors();
   const view = useStore((state) => state.homes[hostId]);
   const { text, step, asks } = sayOf(row, view);
   const closing = closingOf(hostId, row);
   const ask = closing && (() => askClose(closing));
   const lift = useContext(Lift);
   return (
      <View style={[{ borderRadius: 12 }, small && { marginLeft: 22 + 16 * Math.min(row.depth ?? 0, 3) }, here && { backgroundColor: colors.subtle }]}>
         <ListRow
            small={small}
            icon={<Tile row={row} small={small} />}
            title={row.title}
            about={[place, step ?? ((!asks && say) || text)].filter(Boolean).join(' · ')}
            attention={asks}
            hint={front ? t('In front on the computer') : undefined}
            right={<Standing hostId={hostId} row={row} />}
            onPress={onPress}
            onLongPress={lift ? () => lift(row, ask) : ask}
            close={closing && (() => closeTab(closing))}
         />
         {front && <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 14, bottom: 14, width: 3, borderRadius: 999, backgroundColor: colors.link }} />}
      </View>
   );
}

export function ListRow({ icon, title, lines = 1, about, attention, small, right, hint, here, onPress, onLongPress, close }: { icon: ReactNode; title: string; lines?: number; about?: string; attention?: boolean; small?: boolean; right?: ReactNode; hint?: string; here?: boolean; onPress?: () => void; onLongPress?: () => void; close?: () => void }) {
   const { colors } = useColors();
   return (
      <Pressable
         android_ripple={{ color: colors.border }}
         accessibilityRole={onPress && 'button'}
         accessibilityHint={hint}
         accessibilityActions={close && [{ name: 'close', label: t('Close {0}', title) }]}
         onAccessibilityAction={close}
         disabled={!onPress}
         onPress={onPress}
         onLongPress={onLongPress}
         style={{ flexDirection: 'row', alignItems: 'center', gap: small ? 10 : 12, minHeight: small ? 48 : 58, paddingHorizontal: 10, paddingVertical: small ? 5 : 8, borderRadius: 12, overflow: 'hidden', backgroundColor: here ? colors.subtle : undefined }}
      >
         {icon}
         <View style={{ flex: 1 }}>
            <Text numberOfLines={lines} style={{ fontSize: small ? 14 : 16, lineHeight: small ? 19 : 21, fontWeight: small ? '500' : '600', color: colors.text }}>
               {title}
            </Text>
            {!!about && (
               <Text numberOfLines={1} style={{ fontSize: 13, lineHeight: small ? 17 : 19, color: attention ? colors.attention : colors.muted }}>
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
            <View style={{ backgroundColor: colors.subtle, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10 }}>
               <Text numberOfLines={2} style={{ color: colors.text, fontSize: 14, lineHeight: 20, fontWeight: '600' }}>
                  {closing?.title}
               </Text>
               {tree && (
                  <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 14, lineHeight: 20 }}>
                     {placeName(tree)}
                  </Text>
               )}
            </View>
            <Text style={{ color: colors.muted, fontSize: 14, lineHeight: 21 }}>
               {closing?.busy ? t('What is running in it on {0} stops. The tab closes on the computer too.', hostName(host)) : t('The tab closes on the computer too.')}
            </Text>
            <Button wide variant="destructive" label={closing?.busy ? t('Stop and close') : t('Close tab')} onPress={() => closing && void endTab(closing)} />
            <Button wide label={t('Cancel')} onPress={() => askClose()} />
         </View>
      </Sheet>
   );
}
