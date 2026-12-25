// The drawer under the window: the computer, one search for tabs, files and actions, what needs you, then everything open on
// it, each a tap away. A tab is closed by swiping its line to the left, or by a long press.
// VI: Ngăn kéo nằm dưới cửa sổ: máy tính, một ô tìm cho tab, file và thao tác, việc cần bạn, rồi mọi thứ đang mở trên máy, mỗi thứ
// VI: cách một lần chạm. Đóng tab bằng cách vuốt dòng của nó sang trái, hoặc nhấn giữ.
import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, AppState, BackHandler, FlatList, Keyboard, KeyboardAvoidingView, Linking, PanResponder, Platform, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FileSheet, openFile, type OpenFile } from './file-sheet';
import { FileRow, useFound } from './files';
import { NeedRow } from './needs';
import { glide } from './overlay';
import { drawerSections, filePlace, foundRows, groupOf, isRowOf, lastWords, matches, type DrawerRow, type DrawerSection, placeName } from './places';
import { needKey, type HomeView } from './protocol';
import { askAll, askClose, closeTab, dismissUpdate, endTab, hostName, hostOf, loadActivity, loadUsage, navigate, openNew, refresh, reload, show, showHost, toast, useNeeds, useStore, useWide, type Closing } from './store';
import { TabLine } from './tab-line';
import { Text } from './text';
import { STATE, useColors } from './theme';
import { ago, Button, Connection, Dot, Empty, Heading, Icon, IconButton, isBusy, SearchField, Sheet, SheetRow, Skeleton, usePull, type IconName } from './ui';
import { usageLine } from './usage';
import { t, w } from './words';

export const statusLine = (status?: string) =>
   status === 'online' ? t('Online') : status === 'connecting' ? t('Connecting…') : status === 'refused' ? t('Access revoked') : t('Offline');
export const statusColor = (status?: string) =>
   status === 'online' ? STATE.done : status === 'refused' ? STATE.failed : status === 'connecting' ? STATE.working : STATE.idle;

// The browser downloads the APK and Android asks before installing it. VI: Trình duyệt tải APK và Android hỏi trước khi cài.
export const download = (url: string) => void Linking.openURL(url).catch((cause: Error) => toast(t('Could not open the download: {0}', cause.message)));

// A newer version of the app, until the person closes the card. VI: Bản app mới hơn, cho tới khi người dùng đóng thẻ.
function UpdateCard() {
   const { colors } = useColors();
   const { found, dismissed } = useStore((state) => state.update);
   if (!found || found.version === dismissed) return null;
   return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 8, marginBottom: 8, paddingLeft: 14, paddingVertical: 4, borderRadius: 14, backgroundColor: colors.card }}>
         <Text style={{ flex: 1, color: colors.text, fontSize: 14, lineHeight: 19, fontWeight: '600' }}>{t('Flowie AI {0} is available', found.version)}</Text>
         <Button small variant="secondary" label={t('Update')} onPress={() => download(found.url)} style={{ borderRadius: 22 }} />
         <IconButton name="X" label={t('Hide this update')} size={18} quiet onPress={() => void dismissUpdate()} />
      </View>
   );
}

// A line that follows the finger to the left and stays open on its Close button; a swipe over most of its width closes the
// tab at once. Past the button it gives way less, so its end is felt. Only one line is open at a time.
// VI: Dòng đi theo ngón tay sang trái rồi dừng ở nút Đóng; vuốt qua phần lớn bề rộng thì đóng tab ngay. Quá nút thì dòng nặng
// VI: hơn, để cảm nhận được điểm cuối. Mỗi lúc chỉ một dòng mở.
const ACTION = 84;
const DRAG = 0.35;
let opened: (() => void) | undefined;
function Swipe({ label, close, children }: { label: string; close: () => void; children: ReactNode }) {
   const { colors } = useColors();
   const [at] = useState(() => new Animated.Value(0));
   const [open, setOpen] = useState(false);
   const now = useRef({ close, open, width: 1 });
   now.current = { ...now.current, close, open };
   const [shut] = useState(() => () => {
      setOpen(false);
      glide(at, 0);
   });
   useEffect(() => () => void (opened === shut && (opened = undefined)), []);
   const [pan] = useState(() =>
      PanResponder.create({
         onMoveShouldSetPanResponder: (_, { dx, dy }) => Math.abs(dx) > 8 && Math.abs(dx) > 2 * Math.abs(dy) && (dx < 0 || now.current.open),
         onPanResponderTerminationRequest: () => false,
         onPanResponderGrant: () => {
            if (opened !== shut) opened?.();
            opened = shut;
         },
         onPanResponderMove: (_, { dx }) => {
            const to = Math.min(0, dx - (now.current.open ? ACTION : 0));
            at.setValue(to < -ACTION ? -ACTION + (to + ACTION) * DRAG : to);
         },
         onPanResponderRelease: (_, { dx, vx }) => {
            const to = dx - (now.current.open ? ACTION : 0);
            if (to < -0.6 * now.current.width) {
               shut();
               now.current.close();
            } else if (vx < -0.35 || (vx < 0.35 && to < -ACTION / 2)) {
               setOpen(true);
               glide(at, -ACTION);
            } else shut();
         },
         onPanResponderTerminate: shut,
      })
   );
   return (
      <View onLayout={({ nativeEvent }) => void (now.current.width = nativeEvent.layout.width)} {...pan.panHandlers}>
         <View style={{ position: 'absolute', top: 1, bottom: 1, right: 0, width: '60%', borderRadius: 12, backgroundColor: colors.destructive }}>
            <Pressable
               accessible={open}
               accessibilityRole="button"
               accessibilityLabel={label}
               importantForAccessibility={open ? 'yes' : 'no-hide-descendants'}
               onPress={() => {
                  shut();
                  close();
               }}
               style={{ position: 'absolute', top: 0, bottom: 0, right: 0, width: ACTION, alignItems: 'center', justifyContent: 'center' }}
            >
               <Text style={{ color: colors.onPrimary, fontSize: 14, fontWeight: '600' }}>{t('Close')}</Text>
            </Pressable>
         </View>
         <Animated.View style={{ transform: [{ translateX: at }] }}>{children}</Animated.View>
      </View>
   );
}

const Line = memo(function Line({ hostId, row, current, live }: { hostId: string; row: DrawerRow; current: boolean; live: boolean }) {
   const { tree, tab } = row;
   const open = () => {
      opened?.();
      show(row.route);
   };
   if (!tree || !tab) return <TabLine hostId={hostId} row={row} current={current} live={live} onPress={open} />;
   const closing: Closing = { hostId, tree, tab, title: row.title, busy: isBusy(tab.status) };
   const label = t('Close {0}', row.title);
   return (
      <Swipe label={label} close={() => closeTab(closing)}>
         <TabLine
            hostId={hostId}
            row={row}
            current={current}
            live={live}
            onPress={open}
            onLongPress={() => askClose(closing)}
            actions={[{ name: 'close', label }]}
            onAction={() => closeTab(closing)}
         />
      </Swipe>
   );
});

// The question before a tab is closed. VI: Câu hỏi trước khi đóng một tab.
export function CloseSheet() {
   const { colors } = useColors();
   const closing = useStore((state) => state.closing);
   const host = useStore((state) => state.hosts.find(({ id }) => id === closing?.hostId));
   const tree = useStore((state) => state.homes[closing?.hostId ?? '']?.worktrees.find(({ id }) => id === closing?.tree));
   const last = useStore((state) => state.activity[closing?.hostId ?? '']?.earlier.find(({ chatId }) => chatId === closing?.tab.chatId))?.text;
   return (
      <Sheet title={closing?.tab.kind === 'terminal' ? t('Close this terminal?') : t('Close this chat?')} open={!!closing} close={() => askClose()}>
         <View style={{ gap: 12, paddingHorizontal: 16 }}>
            <View style={{ backgroundColor: colors.subtle, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10 }}>
               <Text numberOfLines={2} style={{ color: colors.text, fontSize: 15, lineHeight: 20, fontWeight: '600' }}>
                  {closing?.title}
               </Text>
               <Text numberOfLines={2} style={{ color: colors.muted, fontSize: 14, lineHeight: 20 }}>
                  {[tree && placeName(tree), last].filter(Boolean).join(' · ')}
               </Text>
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

// The paired computers, to go to another one or pair a new one. VI: Các máy đã ghép, để sang máy khác hoặc ghép máy mới.
function HostsSheet({ open, close, current }: { open: boolean; close: () => void; current: string }) {
   const { colors } = useColors();
   const hosts = useStore((state) => state.hosts);
   const status = useStore((state) => state.status);
   const needs = useNeeds();
   const go = (then: () => void) => {
      close();
      then();
   };
   return (
      <Sheet title={t('Computers')} open={open} close={close}>
         {hosts.map((host) => {
            const waiting = needs.filter(({ hostId }) => hostId === host.id).length;
            return (
               <SheetRow
                  key={host.id}
                  icon={<View style={{ width: 24, alignItems: 'center' }}><Dot color={statusColor(status[host.id])} size={10} /></View>}
                  label={hostName(host)}
                  about={[statusLine(status[host.id]), status[host.id] !== 'online' && host.lastSeen && t('Last seen {0} ago', ago(host.lastSeen)), waiting && t(waiting === 1 ? w('{0} needs you') : w('{0} need you'), waiting)].filter(Boolean).join(' · ')}
                  checked={host.id === current}
                  onPress={() => go(() => host.id !== current && showHost(host.id))}
               />
            );
         })}
         <SheetRow icon={<View style={{ width: 24, alignItems: 'center' }}><Icon name="Plus" color={colors.text} /></View>} label={t('Pair a computer')} onPress={() => go(() => navigate({ name: 'pair' }))} />
      </Sheet>
   );
}

// While something shown works, its computer is asked again this often, so the step it is at stays true.
// VI: Khi thứ đang hiện có việc đang chạy, máy của nó được hỏi lại theo nhịp này để bước đang làm luôn đúng.
const STEP_MS = 8000;
export function useSteps(hostId: string, on: boolean) {
   useEffect(() => {
      if (!on) return;
      const timer = setInterval(() => AppState.currentState === 'active' && refresh(hostId, 0), STEP_MS);
      return () => clearInterval(timer);
   }, [on, hostId]);
}

type Action = { icon: IconName; label: string; about?: string; run: () => void };
type Item = { key: string } & (
   | { kind: 'title'; section: DrawerSection; folded: boolean }
   | { kind: 'row'; row: DrawerRow }
   | { kind: 'heading'; title: string }
   | { kind: 'found'; row: DrawerRow; place: string }
   | { kind: 'file'; path: string }
   | { kind: 'action'; action: Action }
);
const MOST_FILES = 8;

export function Drawer() {
   const { colors } = useColors();
   const insets = useSafeAreaInsets();
   const wide = useWide();
   const open = useStore((state) => !!state.drawer) || wide;
   const root = useStore((state) => state.stack[0]);
   const hostId = useStore(hostOf) ?? '';
   const hosts = useStore((state) => state.hosts);
   const host = hosts.find(({ id }) => id === hostId);
   const status = useStore((state) => state.status[hostId]);
   const view: HomeView | undefined = useStore((state) => state.homes[hostId]);
   const earlier = useStore((state) => state.activity[hostId]?.earlier);
   const usage = useStore((state) => state.usage[hostId]);
   const needs = useNeeds();
   const [folded, setFolded] = useState<string[]>([]);
   const [choosing, setChoosing] = useState(false);
   const [query, setQuery] = useState('');
   const [file, setFile] = useState<OpenFile>();
   const words = query.trim();
   const place = filePlace(root, view);
   const files = useFound(hostId, words ? place?.id : undefined, words);
   const endSearch = () => {
      setQuery('');
      Keyboard.dismiss();
   };
   // Back takes the search away before it does anything else. VI: Back bỏ phần tìm kiếm trước khi làm việc gì khác.
   useEffect(() => {
      if (!words || !open) return;
      const handler = BackHandler.addEventListener('hardwareBackPress', () => {
         endSearch();
         return true;
      });
      return () => handler.remove();
   }, [!words, open]);
   useEffect(() => {
      if (!open) endSearch();
   }, [open]);
   const more = () => Promise.all([loadActivity(hostId).catch(() => {}), loadUsage(hostId)]);
   const pull = usePull(() => Promise.all([reload(hostId), more()]));
   useEffect(() => {
      if (!open) return opened?.();
      if (status !== 'online') return;
      refresh(hostId, 0);
      void more();
   }, [open, status, hostId]);
   const sections = useMemo(() => (view ? drawerSections(hostId, view, lastWords(earlier)) : []), [hostId, view, earlier]);
   const works = sections.some(({ rows }) => rows.some(({ state }) => groupOf(state) === 'working'));
   useSteps(hostId, open && works);
   const actions: Action[] = [
      ...(needs.length ? [{ icon: 'Bell' as const, label: t('Needs you'), about: t('Answer what waits for you'), run: askAll }] : []),
      { icon: 'Plus', label: t('Open new'), about: t('Agent, terminal, bot or group chat'), run: () => openNew() },
      ...(place && !place.id.startsWith('bot::') && view?.changes ? [{ icon: 'GitBranch' as const, label: t('Changes and commits'), about: place.name, run: () => show({ name: 'changes', hostId, worktreeId: place.id }) }] : []),
      ...(place ? [{ icon: 'Folder' as const, label: t('Project files'), about: place.name, run: () => show({ name: 'files', hostId, worktreeId: place.id }) }] : []),
      ...hosts.filter(({ id }) => id !== hostId).map((one) => ({ icon: 'Monitor' as const, label: t('Go to {0}', hostName(one)), about: t('Computer'), run: () => showHost(one.id) })),
      { icon: 'QrCode', label: t('Pair a computer'), run: () => navigate({ name: 'pair' }) },
      { icon: 'Gauge', label: t('Usage'), run: () => navigate({ name: 'usage', hostId }) },
      { icon: 'Settings', label: t('Settings'), run: () => navigate({ name: 'settings' }) },
   ];
   const group = (key: string, title: string, rows: Item[]): Item[] => (rows.length ? [{ kind: 'heading', key: 'heading:' + key, title }, ...rows] : []);
   const items = words
      ? [
           ...group('open', t('Open now'), foundRows(sections, words).map(({ row, place: at }) => ({ kind: 'found', key: row.key, row, place: at }))),
           ...group('files', t('Files in {0}', place?.name), (Array.isArray(files) ? files : []).slice(0, MOST_FILES).map((path) => ({ kind: 'file', key: 'file:' + path, path }))),
           ...group('actions', t('Actions'), actions.filter(({ label, about }) => matches(words, label, about)).map((action, index) => ({ kind: 'action', key: 'action:' + index, action }))),
        ]
      : sections.flatMap((section): Item[] => {
           const shut = folded.includes(section.key);
           return [{ kind: 'title', key: 'title:' + section.key, section, folded: shut }, ...(shut ? [] : section.rows.map((row): Item => ({ kind: 'row', key: row.key, row })))];
        });
   const go = (run: () => void) => {
      endSearch();
      run();
   };
   // Opened, it shows what needs you, else the tab on screen, however long the list is. VI: Khi mở ra, ngăn kéo hiện việc cần bạn, không có thì hiện đúng tab đang xem, dù danh sách dài.
   const list = useRef<FlatList<Item>>(null);
   // The list may have become shorter by a second try. VI: Tới lần thử lại, danh sách có thể đã ngắn đi.
   const count = useRef(0);
   count.current = items.length;
   const goTo = (index: number) => index < count.current && list.current?.scrollToIndex({ index, viewPosition: 0.5, animated: false });
   useEffect(() => {
      if (open && needs.length) return list.current?.scrollToOffset({ offset: 0, animated: false });
      const index = open ? items.findIndex((item) => item.kind === 'row' && isRowOf(item.row, root, view)) : -1;
      if (index >= 0) goTo(index);
   }, [open]);
   if (!host) return null;
   return (
      <KeyboardAvoidingView enabled={Platform.OS === 'android'} behavior="padding" style={{ flex: 1, paddingTop: insets.top + 4, paddingLeft: insets.left, backgroundColor: colors.bg }}>
         <Pressable
            android_ripple={{ color: colors.border }}
            accessibilityRole="button"
            accessibilityLabel={`${hostName(host)}, ${statusLine(status)}`}
            accessibilityHint={t('Switches to another computer')}
            onPress={() => setChoosing(true)}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, marginHorizontal: 8, paddingHorizontal: 10, borderRadius: 14, overflow: 'hidden' }}
         >
            <View style={{ width: 36, height: 36, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary }}>
               <Text style={{ color: colors.onPrimary, fontSize: 16, fontWeight: '700' }}>{hostName(host).charAt(0).toUpperCase()}</Text>
            </View>
            <View style={{ flex: 1 }}>
               <Text numberOfLines={1} style={{ fontSize: 17, lineHeight: 22, fontWeight: '600', color: colors.text }}>
                  {hostName(host)}
               </Text>
               <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Dot color={statusColor(status)} size={7} />
                  <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 13, lineHeight: 18, color: colors.muted }}>
                     {(status === 'online' && view?.machine) || statusLine(status)}
                  </Text>
               </View>
            </View>
            <Icon name="ChevronDown" size={18} color={colors.muted} />
         </Pressable>
         <View style={{ paddingHorizontal: 12, paddingVertical: 6 }}>
            <SearchField label={t('Search tabs, files, actions')} value={query} change={setQuery} />
         </View>
         <FlatList
            ref={list}
            style={{ flex: 1 }}
            data={items}
            onScrollToIndexFailed={({ index, averageItemLength }) => {
               list.current?.scrollToOffset({ offset: index * averageItemLength, animated: false });
               setTimeout(() => goTo(index), 50);
            }}
            refreshControl={pull}
            keyboardShouldPersistTaps="handled"
            onScrollBeginDrag={() => opened?.()}
            contentContainerStyle={{ paddingHorizontal: 8, paddingBottom: 16 }}
            ListHeaderComponent={
               words ? undefined : <>
                  <View style={{ marginHorizontal: -8 }}>
                     <UpdateCard />
                     {status !== 'connecting' && <Connection hostId={hostId} />}
                  </View>
                  {!!needs.length && (
                     <View style={{ marginTop: 4, borderRadius: 16, overflow: 'hidden', backgroundColor: colors.attention + '1a' }}>
                        <View style={{ paddingHorizontal: 12, paddingTop: 2 }}>
                           <Heading attention title={t('Needs you')} count={needs.length} />
                        </View>
                        {needs.map(({ hostId: from, need, place }) => (
                           <NeedRow key={`${from}:${needKey(need)}`} hostId={from} need={need} place={place} />
                        ))}
                     </View>
                  )}
               </>
            }
            ListFooterComponent={
               view && !words && !!items.length && !view.bots.length && !view.rooms?.length ? (
                  <Text style={{ padding: 16, fontSize: 14, lineHeight: 20, color: colors.muted }}>{t('Bots and group chats you create in AI Workspace on your computer show here too.')}</Text>
               ) : undefined
            }
            ListEmptyComponent={
               words ? files || !place ? <Text style={{ padding: 16, fontSize: 15, color: colors.muted }}>{place ? t('Nothing found, nor a file in {0}', place.name) : t('Nothing found')}</Text> : <Skeleton rows={2} /> : view ? <Empty title={t('No sessions yet')}>{t('Open a worktree or create a bot in AI Workspace on your computer.')}</Empty> : status === 'online' || status === 'connecting' ? <Skeleton /> : undefined
            }
            renderItem={({ item }) =>
               item.kind === 'heading' ? (
                  <View style={{ marginTop: 6, paddingHorizontal: 6 }}>
                     <Heading title={item.title} />
                  </View>
               ) : item.kind === 'found' ? (
                  <TabLine hostId={hostId} row={item.row} place={item.place} current={isRowOf(item.row, root, view)} live={open} onPress={() => go(() => show(item.row.route))} />
               ) : item.kind === 'file' ? (
                  <FileRow path={item.path} onPress={() => place && openFile(hostId, place.id, item.path, setFile)} />
               ) : item.kind === 'action' ? (
                  <SheetRow icon={<Icon name={item.action.icon} color={colors.muted} />} label={item.action.label} about={item.action.about} onPress={() => go(item.action.run)} />
               ) : item.kind === 'title' ? (
                  <View style={{ marginTop: 10, paddingHorizontal: 6 }}>
                     <Heading
                        title={item.section.note ? `${item.section.title} · ${item.section.note}` : item.section.title}
                        open={!item.folded}
                        toggle={() => setFolded(item.folded ? folded.filter((one) => one !== item.section.key) : [...folded, item.section.key])}
                     />
                  </View>
               ) : (
                  <Line hostId={hostId} row={item.row} current={isRowOf(item.row, root, view)} live={open} />
               )
            }
         />
         <View style={{ flexDirection: 'row', alignItems: 'center', paddingLeft: 8, paddingRight: 8, paddingTop: 4, paddingBottom: insets.bottom + 4 }}>
            <Pressable
               android_ripple={{ color: colors.border }}
               accessibilityRole="button"
               onPress={() => navigate({ name: 'usage', hostId })}
               style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, paddingHorizontal: 10, borderRadius: 12, overflow: 'hidden' }}
            >
               <Icon name="Gauge" size={18} color={colors.muted} />
               <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 14, color: colors.muted }}>
                  {usageLine(usage)}
               </Text>
            </Pressable>
            <IconButton name="Settings" label={t('Settings')} onPress={() => navigate({ name: 'settings' })} />
         </View>
         <HostsSheet open={choosing} close={() => setChoosing(false)} current={hostId} />
         <FileSheet file={file} close={() => setFile(undefined)} />
      </KeyboardAvoidingView>
   );
}
