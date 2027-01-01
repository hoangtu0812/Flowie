// The page of a project's desk (DTD-2403): everything open on it, by branch, with the chats that ended a day ago folded, and a wide button for a new
// chat. A phone shows it over the first screen; on a tablet it takes the place of the list beside the tiles of that desk (`close`).
// VI: Trang của bàn một dự án (DTD-2403): mọi thứ đang mở trên đó, theo nhánh, các chat đã xong từ một ngày trước được gấp lại, và một nút rộng để mở
// VI: chat mới. Điện thoại hiện nó trên màn đầu tiên; trên máy tính bảng nó thay chỗ danh sách cạnh các ô của bàn đó (`close`).
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DeskRow, FlowRow, PmRow, useGit } from './desk-rows';
import { useDesks } from './desks';
import { runsByDesk } from './flows';
import { List, useLift, useSteps } from './home';
import { branchesOf, branchWords, DESK, groupOf, isOver, pageRows, problemText, routeName, rowsOf, spotOf, type Row } from './places';
import { Pressable } from './press';
import type { OverviewWorktree } from './protocol';
import { roomOf } from './room';
import { back, navigate, openNew, openTab, refresh, reload, toast, useStore, useTablet } from './store';
import { Lift } from './tab-row';
import { Text } from './text';
import { useColors } from './theme';
import { Button, Connection, Empty, Icon, IconButton, NeedsButton, Sheet, SheetRow, useBottom, usePull, useTop, type IconName } from './ui';
import { many, t } from './words';

function BranchChip({ name, icon, chosen, press }: { name: string; icon?: boolean; chosen: boolean; press: () => void }) {
   const { colors } = useColors();
   const ink = chosen ? colors.onPrimary : colors.text;
   return (
      <Pressable
         accessibilityRole="tab"
         accessibilityState={{ selected: chosen }}
         onPress={press}
         hitSlop={{ top: 4, bottom: 4 }}
         style={{ flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 36, maxWidth: 260, paddingHorizontal: 13, borderRadius: 999, borderWidth: 1, borderColor: chosen ? colors.primary : colors.border, backgroundColor: chosen ? colors.primary : colors.card }}
      >
         {icon && <Icon name="GitBranch" size={13} color={ink} />}
         <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 13, lineHeight: 18, color: ink }}>{name}</Text>
      </Pressable>
   );
}

// What the chosen branch has that is not committed, and its pull request; it leads to its Git page. VI: Nhánh đang chọn còn gì chưa commit, và pull
// VI: request của nó; chạm vào thì tới trang Git của nhánh.
function BranchCard({ hostId, tree, live }: { hostId: string; tree: OverviewWorktree; live: boolean }) {
   const { colors } = useColors();
   const changed = useGit(hostId, tree.gone ? undefined : tree.id, live);
   const say = [tree.gone ? t('The folder of this branch is gone') : changed, tree.pr && `#${tree.pr.number}`].filter(Boolean).join(' · ');
   return (
      <Pressable
         android_ripple={{ color: colors.border }}
         accessibilityRole="button"
         disabled={tree.gone}
         onPress={() => navigate({ name: 'changes', hostId, worktreeId: tree.id })}
         style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, marginBottom: 8, paddingHorizontal: 14, borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, overflow: 'hidden' }}
      >
         <Icon name="FileDiff" size={17} color={colors.muted} />
         <Text numberOfLines={2} style={{ flex: 1, fontSize: 14, lineHeight: 20, color: colors.text }}>{say || t('Changes and commits')}</Text>
         {!tree.gone && <Icon name="ChevronRight" size={16} color={colors.muted} />}
      </Pressable>
   );
}

export function ProjectPage({ hostId, desk: id, close }: { hostId: string; desk: string; close?: () => void }) {
   const { colors } = useColors();
   const insets = useSafeAreaInsets();
   const bottom = useBottom();
   const top = useTop();
   const live = !!close || top;
   const tablet = useTablet();
   const view = useStore((state) => state.homes[hostId]);
   const online = useStore((state) => state.status[hostId] === 'online');
   const panes = useStore((state) => state.board.panes);
   const carrying = useStore((state) => !!state.drag);
   const desks = useDesks(hostId);
   const { lift, handlers } = useLift(!!close);
   const [picked, setPicked] = useState<string>();
   const [folded, setFolded] = useState(true);
   const [more, setMore] = useState(false);
   const pull = usePull(() => reload(hostId));
   const project = view?.projects?.find((one) => one.id === id);
   // With nothing open it is on no list of desks, but its page is there all the same. VI: Khi không mở gì thì nó không có trong danh sách bàn, nhưng
   // VI: trang của nó vẫn có.
   const desk = desks.find((one) => one.id === id) ?? { id, name: project?.name ?? '', note: '', repos: project?.repos ?? [], shown: false, tiled: false, cards: [], more: [] };
   const branches = view ? branchesOf(desk, view) : [];
   const chosen = branches.find(({ tree }) => tree.id === picked);
   // The chosen one stands first, so its whole name is seen. VI: Nhánh đang chọn đứng đầu để thấy đủ tên.
   const chips = chosen ? [chosen, ...branches.filter((one) => one !== chosen)] : branches;
   const strip = useRef<ComponentRef<typeof ScrollView>>(null);
   const pick = (tree?: string) => {
      setPicked(tree);
      strip.current?.scrollTo({ x: 0, animated: false });
   };
   const every = rowsOf([desk]);
   const works = every.some(({ state }) => groupOf(state) === 'working');
   useSteps(hostId, live && works);
   useEffect(() => {
      if (live && online) refresh(hostId, 0);
   }, [live, online, hostId]);
   const now = Date.now();
   const rows = pageRows(desk, chosen?.tree.id);
   const over = rows.filter((row) => isOver(row, desk, now));
   const open = rows.filter((row) => !over.includes(row));
   const runs = (runsByDesk(view?.flows?.runs, desks, now).get(id) ?? []).filter((run) => !chosen || run.worktreeId === chosen.tree.id);
   // The whole project's, so it is left out while one branch is chosen. VI: Là của cả dự án, nên không hiện khi đang chọn một nhánh.
   const room = roomOf(view, id);
   const here = tablet ? panes.flatMap(({ stack }) => spotOf(desks, stack[stack.length - 1], view)?.row.key ?? []) : undefined;
   const list = (some: Row[]) => some.map((row) => <DeskRow key={row.key} hostId={hostId} row={row} live={live} front={desk.shown && desk.front === row.tab?.id} here={here} />);
   const count = branches.filter((one) => one.count).length;
   const { title } = routeName({ name: 'project', hostId, desk: id }, view);

   // Where the ⋯ works: the chosen branch, else the project's own folder. VI: Nút ⋯ tác động vào đâu: nhánh đang chọn, không thì thư mục chính của dự án.
   const at = chosen?.tree ?? view?.worktrees.find((tree) => tree.id === id);
   const where = at && at.id !== DESK ? branchWords(at, desk) : undefined;
   const hasFolder = !!at && at.id !== DESK && !at.gone;
   const acts: { icon: IconName; label: string; onPress: () => void; off?: boolean }[] = [
      { icon: 'SquareTerminal', label: t('New terminal'), off: !!at?.gone, onPress: () => void openTab(hostId, at?.id ?? DESK, 'terminal', title).catch((cause) => toast(problemText(cause))) },
      ...(hasFolder
         ? [
              ...(view?.changes ? [{ icon: 'GitBranch' as const, label: t('Git'), onPress: () => navigate({ name: 'changes', hostId, worktreeId: at.id }) }] : []),
              { icon: 'Folder' as const, label: t('Files'), onPress: () => navigate({ name: 'files', hostId, worktreeId: at.id }) },
              ...(view?.tasks ? [{ icon: 'SquareKanban' as const, label: t('Tasks'), onPress: () => navigate({ name: 'tasks', hostId, worktreeId: at.id }) }] : []),
              ...(view?.git ? [{ icon: 'Plus' as const, label: t('New branch…'), onPress: () => openNew(at.id, true) }] : []),
           ]
         : []),
   ];
   return (
      <Lift.Provider value={lift}>
      <View {...handlers} style={{ flex: 1, paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right, backgroundColor: colors.bg }}>
         <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 60, paddingHorizontal: 8 }}>
            <IconButton name="ChevronLeft" size={24} label={t('Back')} onPress={close ?? back} />
            <View accessible accessibilityRole="header" style={{ flex: 1, paddingHorizontal: 8 }}>
               <Text numberOfLines={1} style={{ fontSize: 17, lineHeight: 22, fontWeight: '600', color: colors.text }}>{title}</Text>
               <Text numberOfLines={1} style={{ fontSize: 13, lineHeight: 18, color: colors.muted }}>{[many(every.length, 'tab'), count > 1 && t('{0} branches', count)].filter(Boolean).join(' · ')}</Text>
            </View>
            {!close && <NeedsButton />}
            <IconButton name="Ellipsis" label={t('More for {0}', title)} onPress={() => setMore(true)} />
         </View>
         {branches.length > 1 && (
            <ScrollView ref={strip} horizontal showsHorizontalScrollIndicator={false} accessibilityRole="tablist" style={{ flexGrow: 0, flexShrink: 0 }} contentContainerStyle={{ gap: 6, paddingHorizontal: 16, paddingBottom: 10 }}>
               <BranchChip name={t('Every branch')} chosen={!chosen} press={() => pick()} />
               {chips.map(({ tree, name }) => <BranchChip key={tree.id} icon name={name} chosen={tree.id === chosen?.tree.id} press={() => pick(tree.id === picked ? undefined : tree.id)} />)}
            </ScrollView>
         )}
         <Connection hostId={hostId} />
         <ScrollView scrollEnabled={!carrying} refreshControl={pull} contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 2, paddingBottom: 16 }}>
            {chosen && <BranchCard key={chosen.tree.id} hostId={hostId} tree={chosen.tree} live={live} />}
            {open.length || runs.length || (room && !chosen) ? (
               <List>
                  {room && !chosen && <PmRow key="pm" hostId={hostId} room={room} />}
                  {!room && !!runs.length && <FlowRow key="flow" hostId={hostId} runs={runs} byBranch />}
                  {list(open)}
               </List>
            ) : (
               !over.length && <Empty title={chosen ? t('Nothing is open on this branch') : t('Nothing is open on this desk')}>{t('Start a chat below. It opens on the computer too.')}</Empty>
            )}
            {!!over.length && (
               <View style={{ marginTop: 4 }}>
                  <Pressable accessibilityRole="button" accessibilityState={{ expanded: !folded }} onPress={() => setFolded(!folded)} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, paddingHorizontal: 4 }}>
                     <Icon name={folded ? 'ChevronRight' : 'ChevronDown'} size={16} color={colors.muted} />
                     <Text style={{ fontSize: 14, color: colors.muted }}>{over.length === 1 ? t('1 finished chat') : t('{0} finished chats', over.length)}</Text>
                  </Pressable>
                  {!folded && <List>{list(over)}</List>}
               </View>
            )}
         </ScrollView>
         <View style={{ paddingHorizontal: 14, paddingTop: 8, paddingBottom: bottom + 8 }}>
            <Button wide variant="primary" icon="Plus" label={t('New chat')} disabled={!!chosen?.tree.gone} onPress={() => navigate({ name: 'new', hostId, desk: id, tree: chosen?.tree.id })} />
         </View>
         <Sheet title={where ? `${title} · ${where}` : title} open={more} close={() => setMore(false)}>
            {acts.map(({ icon, label, off, onPress }) => (
               <SheetRow
                  key={label}
                  icon={<Icon name={icon} color={colors.text} />}
                  label={label}
                  disabled={off}
                  onPress={() => {
                     setMore(false);
                     onPress();
                  }}
               />
            ))}
         </Sheet>
      </View>
      </Lift.Provider>
   );
}
