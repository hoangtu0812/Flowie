// One open tab as a row, for lists, searches and the workers under a chat: what it is, what it says, and how it stands. Beside it
// what holding a tab offers, and the question before one is closed.
// VI: Một tab đang mở thành một dòng, cho danh sách, tìm kiếm và các worker dưới một chat: là gì, đang nói gì, và ra sao. Bên cạnh là
// VI: những gì có khi giữ một tab, và câu hỏi trước khi đóng một tab.
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { Ring } from './effects';
import { groupOf, placeName, ranFor, sayOf, type Row } from './places';
import { Pressable } from './press';
import { askClose, closeTab, endTab, holdTab, hostName, letTabGo, renameTab, useStore } from './store';
import { Text, TextInput } from './text';
import { STATE, useColors } from './theme';
import { ago, Button, closingOf, Icon, KindIcon, Ran, Sheet, SheetRow } from './ui';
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

// Takes a row off a list that lies beside the tiles of a tablet, to carry it into one of them; without it holding a row opens its sheet.
// VI: Nhấc một dòng khỏi danh sách nằm cạnh các ô của máy tính bảng để mang vào một ô; không có nó thì giữ lâu một dòng là mở bảng của dòng đó.
export const Lift = createContext<((row: Row, offer?: () => void) => void) | undefined>(undefined);

// `place` goes before what it says, for a list of tabs of several places; `small` is for the workers under a chat; `say` takes the place of
// what the tab says; `front` marks the tile in front on the computer and `here` the one open beside the list. On a desk that holds several
// branches a row says its branch instead (DTD-2403).
// VI: `place` đứng trước nội dung, cho danh sách tab ở nhiều nơi; `small` dành cho các worker dưới một chat; `say` thay cho câu của tab; `front`
// VI: đánh dấu ô đang ở trước trên máy tính, còn `here` là ô đang mở bên cạnh danh sách. Trên bàn chứa nhiều nhánh thì dòng nêu nhánh của nó thay cho
// VI: phần đó (DTD-2403).
export function TabRow({ hostId, row, place, small, say, front, here, onPress }: { hostId: string; row: Row; place?: string; small?: boolean; say?: string; front?: boolean; here?: boolean; onPress: () => void }) {
   const { colors } = useColors();
   const view = useStore((state) => state.homes[hostId]);
   const { text, step, asks } = sayOf(row, view);
   const closing = closingOf(hostId, row);
   const ask = closing && (() => holdTab(closing));
   const lift = useContext(Lift);
   return (
      <View style={[{ borderRadius: 12 }, small && { marginLeft: 22 + 16 * Math.min(row.depth ?? 0, 3) }, here && { backgroundColor: colors.subtle }]}>
         <ListRow
            small={small}
            icon={<Tile row={row} small={small} />}
            title={row.title}
            about={row.branch ? <BranchLine before={place} branch={row.branch} shared={!!row.near} pr={row.pr?.number} small={small} /> : [place, step ?? ((!asks && say) || text)].filter(Boolean).join(' · ')}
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

// Where a tab works: its branch and the branch's pull request, with `before` ahead of them. The branch gives way when there is little room.
// VI: Tab làm việc ở đâu: nhánh của nó và pull request của nhánh, với `before` đứng trước. Khi hẹp thì phần tên nhánh được cắt bớt.
export function BranchLine({ before, branch, shared, pr, small }: { before?: string; branch?: string; shared?: boolean; pr?: number; small?: boolean }) {
   const { colors } = useColors();
   const style = { fontSize: 13, lineHeight: small ? 17 : 19, color: colors.muted } as const;
   return (
      <View accessible accessibilityLabel={[before, branch && t('Branch {0}', branch), shared && t('another agent works there too'), pr && `#${pr}`].filter(Boolean).join(', ')} style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
         {!!before && <Text numberOfLines={1} style={[style, { flexShrink: branch ? 0 : 1, maxWidth: branch ? '55%' : undefined }]}>{branch ? `${before} ·` : before}</Text>}
         {!!branch && <Icon name="GitBranch" size={13} color={shared ? colors.attention : colors.muted} />}
         {!!branch && <Text numberOfLines={1} style={[style, { flexShrink: 1 }, shared && { color: colors.attention }]}>{branch}</Text>}
         {!!pr && <Text style={style}>{`· #${pr}`}</Text>}
      </View>
   );
}

export function ListRow({ icon, title, lines = 1, about, attention, small, right, hint, here, onPress, onLongPress, close }: { icon: ReactNode; title: string; lines?: number; about?: ReactNode; attention?: boolean; small?: boolean; right?: ReactNode; hint?: string; here?: boolean; onPress?: () => void; onLongPress?: () => void; close?: () => void }) {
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
            {typeof about !== 'string' ? about : !!about && (
               <Text numberOfLines={1} style={{ fontSize: 13, lineHeight: small ? 17 : 19, color: attention ? colors.attention : colors.muted }}>
                  {about}
               </Text>
            )}
         </View>
         {right}
      </Pressable>
   );
}

// What holding a tab offers, and the box for its name. VI: Những gì có khi giữ một tab, và ô nhập tên của nó.
export function TabSheet() {
   const { colors } = useColors();
   const held = useStore((state) => state.held);
   const [name, setName] = useState<string>();
   useEffect(() => setName(held?.naming ? held.title : undefined), [held]);
   const save = () => {
      if (held && name !== undefined && name.trim() !== held.title) void renameTab(held, name);
      letTabGo();
   };
   return (
      <Sheet title={held?.title ?? ''} open={!!held} close={letTabGo}>
         {held && name === undefined && !held.naming && (
            <>
               <SheetRow icon={<Icon name="Pencil" color={colors.text} />} label={t('Rename')} onPress={() => setName(held.title)} />
               <SheetRow
                  icon={<Icon name="X" color={colors.error} />}
                  label={t('Close on the computer')}
                  ink={colors.error}
                  onPress={() => {
                     letTabGo();
                     closeTab(held);
                  }}
               />
            </>
         )}
         {name !== undefined && (
            <View style={{ gap: 10, paddingHorizontal: 16 }}>
               <TextInput
                  autoFocus
                  selectTextOnFocus
                  accessibilityLabel={t('Name')}
                  value={name}
                  onChangeText={setName}
                  onSubmitEditing={save}
                  maxLength={80}
                  placeholder={t('Automatic name')}
                  placeholderTextColor={colors.muted}
                  style={{ minHeight: 48, paddingHorizontal: 14, borderRadius: 12, fontSize: 16, color: colors.text, backgroundColor: colors.subtle }}
               />
               <Text style={{ color: colors.muted, fontSize: 14, lineHeight: 20 }}>{t('The name changes on the computer too. Leave it empty for the automatic name.')}</Text>
               <Button wide variant="primary" label={t('Save')} onPress={save} />
            </View>
         )}
      </Sheet>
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
