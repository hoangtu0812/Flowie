// The first screen of a computer (DTD-2120): what needs you, every desk with something open and its tiles as rows, the sessions to go on
// with, and at the end the projects with nothing open. Everything open is one tap away. A search takes the place of all that.
// VI: Màn đầu tiên của một máy (DTD-2120): việc cần bạn, mọi bàn có thứ đang mở với các ô của nó thành từng dòng, các phiên để làm tiếp, và cuối cùng
// VI: là các dự án không có gì đang mở. Mọi thứ đang mở đều cách một lần chạm. Khi tìm kiếm thì kết quả thay chỗ tất cả.
import { cloneElement, useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { AppState, BackHandler, Keyboard, PanResponder, ScrollView, View, type TextInput as PlainInput } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { carried, carry } from './carry';
import { buzz } from './haptics';
import { DeskRow, FlowRow, PmRow } from './desk-rows';
import { useDesks } from './desks';
import { FileRow, useFound } from './files';
import { HostsSheet, statusColor, statusLine, UpdateCard } from './hosts';
import { AwayNeeds, NeedList } from './needs';
import { OverKeyboard } from './overlay';
import { usePeople } from './people.generated';
import { Unread } from './people-face';
import { Pressable } from './press';
import { PULL_STATES } from './pulls';
import { moveCaret, settled } from './keyboard';
import { commandsFor, filePlace, firstRows, groupOf, matches, placeName, projectsOf, projectWords, rowsOf, runningOf, spotOf, unasked, unopened, worksOf, AGENT_NAMES, type Desk, type Row } from './places';
import { isBroken, runsByDesk } from './flows';
import { type OverviewWorktree, type PhoneFlowRun, type PhoneSession } from './protocol';
import { call, drop, found as endFinding, getState, hostName, isOld, loadActivity, loadSessions, loadUsage, navigate, openNew, openProject, setSettings, refresh, reload, setDrag, show, touch, useNeeds, useSide, useStore, useTablet } from './store';
import { roomOf, tallyOf } from './room';
import { Rows } from './rows';
import { openSession, SessionRow } from './sessions';
import { Lift, ListRow, TabRow } from './tab-row';
import { Text } from './text';
import { Falling, Hat, Landscape, Lights } from './effects';
import { STATE, useColors } from './theme';
import { Button, Chip, Connection, Dot, Icon, IconButton, NeedsButton, SearchField, Segments, Skeleton, TooOld, useBottom, usePull } from './ui';
import { t } from './words';

const MOST_SESSIONS = 4;
const MOST_FOUND = 8;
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

// The way to the chat between people, with what is not read of it. VI: Lối sang chat giữa người với người, kèm số tin chưa đọc.
function ChatButton() {
   const unread = usePeople((state) => state.unread);
   // Shown to everyone once there is a way to sign in. VI: Hiện cho mọi người khi đã có cách đăng nhập.
   const off = usePeople(({ state }) => state.stage === 'off');
   if (off) return null;
   return (
      <View>
         <IconButton name="MessagesSquare" label={unread ? t('Chat with people, {0} unread', unread) : t('Chat with people')} onPress={() => navigate({ name: 'people' })} />
         <View pointerEvents="none" style={{ position: 'absolute', top: -2, right: -2 }}><Unread count={unread} /></View>
      </View>
   );
}

// `press` opens the page of what it names. VI: `press` mở trang của thứ mà nó nêu tên.
function Title({ name, note, right, press }: { name: string; note?: string; right?: ReactNode; press?: () => void }) {
   const { colors } = useColors();
   return (
      <Pressable disabled={!press} accessibilityRole={press && 'button'} accessibilityLabel={press && name} accessibilityHint={press && t('Shows everything open there')} accessible={!!press} onPress={press} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, marginTop: 12, paddingHorizontal: 4, paddingTop: 6 }}>
         <Text accessibilityRole={press ? undefined : 'header'} numberOfLines={1} style={{ flex: 1, fontSize: 16, lineHeight: 22, fontWeight: '600', color: colors.text }}>
            {name}
            {!!note && <Text style={{ fontWeight: '400', color: colors.muted }}>{'  ' + note}</Text>}
         </Text>
         {right}
         {press && <Icon name="ChevronRight" size={18} color={colors.muted} />}
      </Pressable>
   );
}

// `still` for what a search finds, which changes with every letter. VI: `still` cho kết quả tìm, vốn đổi theo từng chữ gõ.
export function List({ children, still }: { children: ReactNode; still?: boolean }) {
   const { colors } = useColors();
   const style = { padding: 4, borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card } as const;
   return still ? <View style={style}>{children}</View> : <Rows style={style}>{children}</Rows>;
}

// The rows of a desk that are at work, or have a worker that is. VI: Các dòng của một bàn đang làm việc, hoặc có worker đang làm việc.
const atWork = ({ cards, more }: Desk) => [...cards, ...more].filter((row) => [row, ...row.crew].some(({ state }) => groupOf(state) === 'working'));

// One desk: its tiles, then a line that opens the tabs that are in no tile. An empty one says how to begin. `working` leaves only what is at work.
// The desk of a project has a page of its own, so here are its tiles and what waits or works, and a way there.
// VI: Một bàn: các ô của nó, rồi một dòng mở ra các tab không nằm trong ô nào. Bàn trống thì chỉ cách bắt đầu. `working` chỉ để lại thứ đang làm việc.
// VI: Bàn của một dự án có trang riêng, nên ở đây chỉ có các ô của nó cùng thứ đang chờ hoặc đang làm việc, và lối sang trang đó.
function DeskPart({ hostId, desk, runs = [], live, here, working: only }: { hostId: string; desk: Desk; runs?: PhoneFlowRun[]; live: boolean; here?: string[]; working: boolean }) {
   const { colors } = useColors();
   const [all, setAll] = useState(false);
   const working = worksOf(desk.more);
   const page = desk.repos && (() => openProject(hostId, desk.id));
   const first = desk.repos ? firstRows(desk) : { rows: desk.cards, rest: 0 };
   const rows = only ? atWork(desk) : first.rows;
   // The PM stands where the flow did; a computer or a project without one keeps the flow. VI: PM đứng ở chỗ của Quy trình; máy hoặc dự án chưa có PM thì giữ dòng Quy trình.
   const view = useStore((state) => state.homes[hostId]);
   const room = desk.repos && roomOf(view, desk.id);
   return (
      <Rows>
         <Title
            key="name"
            name={desk.name}
            note={desk.note}
            press={page}
            right={
               <>
                  {desk.pr && (
                     <Text style={{ fontSize: 13, color: { open: colors.added, draft: colors.muted, merged: colors.link, closed: colors.error }[desk.pr.state] }}>
                        {`#${desk.pr.number} ${t(PULL_STATES[desk.pr.state])}`}
                     </Text>
                  )}
                  {desk.shown && (
                     <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                        <Icon name="Monitor" size={14} color={colors.added} />
                        <Text style={{ fontSize: 13, fontWeight: '600', color: colors.added }}>{t('On its screen')}</Text>
                     </View>
                  )}
               </>
            }
         />
         {rows.length || runs.length || room ? (
            <List key="tiles">
               {room && (!only || tallyOf([room]).run > 0) && <PmRow key="pm" hostId={hostId} room={room} />}
               {!room && !!runs.length && (!only || runs.some((run) => run.state === 'run' && !isBroken(run))) && <FlowRow key="flow" hostId={hostId} runs={runs} byBranch={!!desk.repos} />}
               {rows.map((row) => (
                  <DeskRow key={row.key} hostId={hostId} row={row} live={live} front={desk.shown && desk.front === row.tab?.id} here={here} working={only} />
               ))}
            </List>
         ) : (
            <View key="empty" style={{ gap: 12, paddingHorizontal: 16, paddingVertical: 18, borderRadius: 16, borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.border }}>
               <View>
                  <Text style={{ fontSize: 16, lineHeight: 22, fontWeight: '600', color: colors.text }}>{t('Nothing is open on this desk')}</Text>
                  <Text style={{ fontSize: 14, lineHeight: 21, color: colors.muted }}>{t('Go on with a session below, or open something new. It opens on the computer too.')}</Text>
               </View>
               <Button wide variant="primary" label={t('Open new')} onPress={() => openNew(desk.id)} />
            </View>
         )}
         {!only && !!first.rest && (
            <Pressable key="rest" accessibilityRole="button" onPress={page} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, paddingHorizontal: 4 }}>
               <Text style={{ fontSize: 14, color: colors.muted }}>{first.rest === 1 ? t('1 more tab') : t('{0} more tabs', first.rest)}</Text>
               <Icon name="ChevronRight" size={16} color={colors.muted} />
            </Pressable>
         )}
         {!only && !desk.repos && !!desk.more.length && (
            <Rows key="more">
               <Pressable accessibilityRole="button" accessibilityState={{ expanded: all }} onPress={() => setAll(!all)} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, paddingHorizontal: 4 }}>
                  <Text style={{ fontSize: 14, color: colors.muted }}>{desk.more.length === 1 ? t('1 more tab, not in a tile') : t('{0} more tabs, not in a tile', desk.more.length)}</Text>
                  {!!working && (
                     <>
                        <Dot color={STATE.working} live={live} />
                        <Text style={{ fontSize: 14, color: colors.text }}>{t('{0} working', working)}</Text>
                     </>
                  )}
                  <Icon name={all ? 'ChevronDown' : 'ChevronRight'} size={16} color={colors.muted} />
               </Pressable>
               {all && (
                  <List>
                     {desk.more.map((row) => (
                        <DeskRow key={row.key} hostId={hostId} row={row} live={live} here={here} />
                     ))}
                  </List>
               )}
            </Rows>
         )}
      </Rows>
   );
}

// `project` is the desk of a project with nothing open, which its row opens. VI: `project` là bàn của một dự án không mở gì, dòng này mở trang của nó.
function ProjectRow({ hostId, tree, hasGit, project }: { hostId: string; tree: OverviewWorktree; hasGit: boolean; project?: string }) {
   const name = placeName(tree);
   const at = { hostId, worktreeId: tree.id };
   const [title, about] = projectWords(tree);
   return (
      <ListRow
         icon={null}
         title={project ?? title}
         about={project ? undefined : about}
         onPress={project ? () => openProject(hostId, tree.id) : undefined}
         right={
            <View style={{ flexDirection: 'row' }}>
               {hasGit && <IconButton name="GitBranch" quiet label={`${t('Git')}, ${name}`} onPress={() => navigate({ name: 'changes', ...at })} />}
               <IconButton name="Folder" quiet label={`${t('Files')}, ${name}`} onPress={() => navigate({ name: 'files', ...at })} />
               <IconButton name="Plus" quiet label={t('Open new in {0}', name)} onPress={() => (project ? navigate({ name: 'new', hostId, desk: tree.id }) : openNew(tree.id))} />
            </View>
         }
      />
   );
}

// The sessions a search finds, asked when the typing rests; undefined while on their way. VI: Các phiên mà lần tìm thấy, hỏi khi ngừng gõ; là undefined khi đang tải.
function useFoundSessions(hostId: string, words: string) {
   const [found, setFound] = useState<{ words: string; list: PhoneSession[] }>();
   useEffect(() => {
      if (!words) return;
      let mine = true;
      const timer = setTimeout(
         () =>
            call<PhoneSession[]>(hostId, 'mobile.sessions', words).then(
               (list) => mine && setFound({ words, list }),
               (cause) => mine && isOld(cause) && setFound({ words, list: [] })
            ),
         250
      );
      return () => {
         mine = false;
         clearTimeout(timer);
      };
   }, [hostId, words]);
   return found?.words === words ? found.list : undefined;
}

// A row held long enough goes with the finger into a tile; let go where it is, it offers what holding a row does on a phone.
// VI: Dòng được giữ đủ lâu thì đi theo ngón tay vào một ô; thả ngay tại chỗ thì mở bảng như khi giữ một dòng trên điện thoại.
export function useLift(tablet: boolean) {
   const held = useRef<{ offer?: () => void }>(undefined);
   const [pan] = useState(() =>
      PanResponder.create({
         // What is opened from here lies over the first page of its tile. VI: Thứ được mở từ đây nằm trên trang đầu của ô.
         onStartShouldSetPanResponderCapture: () => (touch(), false),
         onMoveShouldSetPanResponderCapture: (_, { dx, dy }) => !!held.current && Math.hypot(dx, dy) > 8,
         onPanResponderTerminationRequest: () => false,
         onPanResponderMove: (_, { moveX, moveY }) => carry(moveX, moveY),
         onPanResponderRelease: () => {
            held.current = undefined;
            drop();
         },
         onPanResponderTerminate: () => {
            held.current = undefined;
            setDrag();
         },
      })
   );
   const [lift] = useState(() => (row: Row, offer?: () => void) => {
      held.current = { offer };
      carried.setValue({ x: -999, y: -999 });
      setDrag({ title: row.title, tab: row.route });
      buzz();
   });
   const [end] = useState(() => () => {
      // The gesture that carried it has its own end, told after this one. VI: Cử chỉ mang nó đi có phần kết thúc riêng, được báo sau hàm này.
      setTimeout(() => {
         const one = held.current;
         if (!one) return;
         held.current = undefined;
         const still = getState().drag;
         setDrag();
         if (still) one.offer?.();
      });
   });
   return tablet ? { lift, handlers: { ...pan.panHandlers, onTouchEnd: end } } : { lift: undefined, handlers: undefined };
}

export function Home({ hostId, live }: { hostId: string; live: boolean }) {
   const { colors, fall, seasonal } = useColors();
   const tablet = useTablet();
   const front = useStore((state) => state.stack.length === 1) || tablet;
   const insets = useSafeAreaInsets();
   const bottom = useBottom();
   const host = useStore((state) => state.hosts.find(({ id }) => id === hostId));
   const status = useStore((state) => state.status[hostId]);
   const view = useStore((state) => state.homes[hostId]);
   const tooOld = useStore((state) => !!state.tooOld[hostId]);
   const kept = useStore((state) => state.sessions[hostId]);
   const toldProjects = useStore((state) => state.settings.toldProjects);
   const needs = useNeeds();
   const desks = useDesks(hostId);
   // The tabs in the tiles of a tablet are marked in the list. VI: Các tab đang nằm trong ô của máy tính bảng được đánh dấu trong danh sách.
   const panes = useStore((state) => state.board.panes);
   const here = tablet ? panes.flatMap(({ stack }) => spotOf(desks, stack[stack.length - 1], view)?.row.key ?? []) : undefined;
   const carrying = useStore((state) => !!state.drag);
   const { lift, handlers } = useLift(tablet);
   const side = useSide();
   const [choosing, setChoosing] = useState(false);
   const [query, setQuery] = useState('');
   const [only, setOnly] = useState<'all' | 'working' | 'needs'>('all');
   const [unfolded, setUnfolded] = useState<boolean>();
   const words = query.trim();
   const online = status === 'online';
   // The trying goes on by itself, so what is said about it stays while it does. VI: Việc thử lại tự tiếp diễn, nên phần nói về nó ở lại trong lúc đó.
   const lost = useRef(false);
   lost.current = status === 'offline' || (lost.current && status === 'connecting');
   const more = () => Promise.all([loadActivity(hostId).catch(() => {}), loadSessions(hostId), loadUsage(hostId)]);
   const pull = usePull(() => Promise.all([reload(hostId), more()]));
   useEffect(() => {
      if (!live || !online) return;
      refresh(hostId, 0);
      void more();
   }, [live, online, hostId]);
   const running = runningOf(hostId, view);
   const loose = unasked(running, view?.needs);
   const open = [...running, ...rowsOf(desks)];
   const working = open.filter(({ state }) => groupOf(state) === 'working').length;
   const works = !!working;
   useSteps(hostId, live && works);
   const endSearch = () => {
      setQuery('');
      Keyboard.dismiss();
   };
   // Back takes the search away, then the filter, before it leaves the app. VI: Back bỏ phần tìm kiếm, rồi tới bộ lọc, trước khi rời app.
   useEffect(() => {
      if ((!query && only === 'all') || !live) return;
      const handler = BackHandler.addEventListener('hardwareBackPress', () => {
         if (query) endSearch();
         else setOnly('all');
         return true;
      });
      return () => handler.remove();
   }, [!query, only, live]);

   const finding = useStore((state) => live && state.finding);
   const box = useRef<ComponentRef<typeof PlainInput>>(null);
   useEffect(() => {
      if (!finding) return;
      // What is typed right after the shortcut is searched for. VI: Chữ gõ ngay sau phím tắt là chữ để tìm.
      moveCaret(box.current?.isFocused() ? 'stays' : 'searching', box.current);
      box.current?.focus();
      settled();
      endFinding();
   }, [finding]);
   // What Enter in the search opens: the first thing found. VI: Thứ được mở khi nhấn Enter ở ô tìm: kết quả đầu tiên.
   const first = useRef<() => void>(undefined);

   const place = filePlace(view, desks);
   const files = useFound(hostId, words ? place?.id : undefined, words);
   const foundSessions = useFoundSessions(hostId, words);
   const sessions = !tooOld && Array.isArray(kept) ? kept : [];
   // Those not shown above. One that goes on in a terminal outside Flowie comes first, whatever its folder. VI: Các phiên chưa hiện ở trên. Phiên đang chạy trong terminal ngoài Flowie đứng trước, bất kể thư mục nào.
   const notIn = (rows: Row[]) => {
      const ids = new Set(rows.map(({ chatId, tab }) => chatId ?? tab?.ptyId));
      return (one: PhoneSession) => !one.open || !ids.has(one.open.chatId ?? one.open.ptyId);
   };
   const isPast = notIn(open);
   const recent = [...sessions.filter((one) => one.live && isPast(one)), ...sessions.filter((one) => one.known && !one.live && isPast(one))].slice(0, MOST_SESSIONS);
   const projects = view ? projectsOf(view) : [];
   // Not before the sessions came, or the list would fold again under the finger. VI: Không tính trước khi các phiên tới, kẻo danh sách lại gập ngay dưới ngón tay.
   const isEmpty = !!view && !!kept && !open.length && !recent.length;
   const isOpen = unfolded ?? isEmpty;
   const projectRows = (list: OverviewWorktree[], byName?: boolean) =>
      list.map((tree) => <ProjectRow key={tree.id} hostId={hostId} tree={tree} hasGit={!!view?.changes} project={byName ? view?.projects?.find(({ id }) => id === tree.id)?.name : undefined} />);

   const found = () => {
      const deskName = new Map(desks.flatMap((desk) => rowsOf([desk]).map((row): [Row, string] => [row, desk.name])));
      const tabs = open.filter((row) => matches(words, row.title, row.place, row.pr && `#${row.pr.number}`, deskName.get(row), AGENT_NAMES[row.agent ?? '']));
      // One that is open but was found by what was said in it, not by its name, is listed too. VI: Phiên đang mở mà tìm thấy nhờ nội dung đã nói, không phải nhờ tên, cũng được liệt kê.
      const others = (foundSessions ?? []).filter(notIn(tabs)).slice(0, MOST_FOUND);
      // A branch is found by its name, also when nothing is open on it. VI: Nhánh được tìm theo tên, kể cả khi không mở gì ở đó.
      const trees = (view ? unopened(view) : []).filter((tree) => matches(words, placeName(tree), tree.name)).slice(0, MOST_FOUND);
      const paths = (Array.isArray(files) ? files : []).slice(0, MOST_FOUND);
      const commands = commandsFor(words, hostId, view).slice(0, MOST_FOUND);
      const run = ({ go }: (typeof commands)[number]) => {
         endSearch();
         if (go === 'new' || go === 'tree') openNew(undefined, go === 'tree');
         else navigate(go);
      };
      first.current = [
         ...tabs.map((row) => () => (endSearch(), show(row.route))),
         ...commands.map((one) => () => run(one)),
         ...others.map((session) => () => (endSearch(), openSession(hostId, session))),
         ...paths.map((path) => () => place && (endSearch(), navigate({ name: 'file', hostId, worktreeId: place.id, path }))),
      ][0];
      const isAsking = online && (!foundSessions || (!!place && !files));
      const part = (title: string, rows: ReactNode[]) =>
         !!rows.length && (
            <View>
               <Title name={title} />
               <List still>{rows}</List>
            </View>
         );
      return (
         <>
            {part(t('Open now'), tabs.map((row) => <TabRow key={row.key} hostId={hostId} row={row} place={row.branch ? deskName.get(row) : row.place} onPress={() => (endSearch(), show(row.route))} />))}
            {part(t('Commands'), commands.map((one) => <ListRow key={one.key} small icon={<Icon name="ChevronsRight" size={20} color={colors.muted} />} title={one.label} about={one.about} onPress={() => run(one)} />))}
            {part(t('Sessions'), others.map((one) => <SessionRow key={one.key} hostId={hostId} session={one} />))}
            {part(view?.projects ? t('Projects and branches') : t('Projects'), projectRows(trees))}
            {part(t('Files in {0}', place?.name), paths.map((path) => <FileRow key={path} path={path} onPress={() => place && navigate({ name: 'file', hostId, worktreeId: place.id, path })} />))}
            {isAsking ? <Skeleton rows={2} /> : !tabs.length && !commands.length && !others.length && !trees.length && !paths.length && nothing(t('Nothing found'))}
         </>
      );
   };

   const needsList = [
      <NeedList key="needs" above={`${status} ${only}`} more={only === 'all' ? () => setOnly('needs') : undefined} />,
      <AwayNeeds key="away" />,
   ];
   const nothing = (title: string) => <Text key="nothing" style={{ paddingHorizontal: 6, paddingVertical: 24, fontSize: 14, color: colors.muted }}>{title}</Text>;
   const looseRows = loose.length > 0 && (
      <Rows key="loose">
         <Title name={t('Running without a tab')} />
         <List>
            {loose.map((row) => (
               <TabRow key={row.key} hostId={hostId} row={row} place={row.place} onPress={() => show(row.route)} />
            ))}
         </List>
      </Rows>
   );
   // On its side the list goes on in a second column. VI: Khi nằm ngang, danh sách nối tiếp sang cột thứ hai.
   const halfOf = (list: Desk[]) => (side ? Math.ceil(list.length / 2) : list.length);
   const half = halfOf(desks);
   const columns = (first: ReactNode, second: ReactNode) =>
      side ? (
         <View style={{ flexDirection: 'row', gap: 14 }}>
            <View style={{ flex: 1 }}>{first}</View>
            <View style={{ flex: 1 }}>{second}</View>
         </View>
      ) : (
         first
      );
   const flowRuns = runsByDesk(view?.flows?.runs, desks, Date.now());
   const deskParts = (some: Desk[], working: boolean) => some.map((desk) => <DeskPart key={desk.id} hostId={hostId} desk={desk} runs={flowRuns.get(desk.id)} live={live} here={here} working={working} />);
   const atWorkNow = desks.filter((desk) => atWork(desk).length);
   const some = () => (
      <Rows key={only}>
         <View key="connection" style={{ marginHorizontal: -16 }}>
            <Connection hostId={hostId} />
         </View>
         {only === 'needs'
            ? [...needsList, !needs.length && nothing(t('Nothing needs you'))]
            : [
                 looseRows,
                 columns(deskParts(atWorkNow.slice(0, halfOf(atWorkNow)), true), deskParts(atWorkNow.slice(halfOf(atWorkNow)), true)),
                 !working && nothing(t('Nothing is working')),
              ]}
      </Rows>
   );

   // Once, for who knew a desk for each branch. VI: Chỉ một lần, cho người đã quen mỗi nhánh một bàn.
   const told = !!view?.projects && !toldProjects && (
      <View key="told" style={{ gap: 6, marginTop: 8, padding: 16, borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card }}>
         <Text accessibilityRole="header" style={{ fontSize: 16, lineHeight: 22, fontWeight: '600', color: colors.text }}>{t('Desks now go by project')}</Text>
         <Text style={{ fontSize: 14, lineHeight: 21, color: colors.muted }}>{t('The branch is under the name of each chat. No chat is lost: tap the name of a project to see them all, or type a branch in the search box.')}</Text>
         <View style={{ flexDirection: 'row', marginTop: 4 }}>
            <Button label={t('Got it')} onPress={() => void setSettings({ toldProjects: true })} />
         </View>
      </View>
   );

   const everything = () => {
      const end = [
         !!sessions.length && (
            <Rows key="sessions">
               <Title
                  name={t('Recent sessions')}
                  right={
                     sessions.length > recent.length && (
                        <Pressable accessibilityRole="button" accessibilityLabel={t('All sessions')} onPress={() => navigate({ name: 'sessions', hostId })} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 44, paddingHorizontal: 6, marginVertical: -8 }}>
                           <Text style={{ fontSize: 14, fontWeight: '500', color: colors.muted }}>{t('All')}</Text>
                           <Icon name="ChevronRight" size={16} color={colors.muted} />
                        </Pressable>
                     )
                  }
               />
               {!!recent.length && (
                  <List>
                     {recent.map((one) => (
                        <SessionRow key={one.key} hostId={hostId} session={one} />
                     ))}
                  </List>
               )}
            </Rows>
         ),
         !!projects.length && (
            <Rows key="projects">
               <Pressable accessibilityRole="button" accessibilityState={{ expanded: isOpen }} onPress={() => setUnfolded(!isOpen)} style={{ flexDirection: 'row', alignItems: 'center', minHeight: 48, marginTop: 12, paddingHorizontal: 4 }}>
                  <Text style={{ flex: 1, fontSize: 16, lineHeight: 22, fontWeight: '600', color: colors.text }}>
                     {t('Projects')}
                     <Text style={{ fontWeight: '400', color: colors.muted }}>{'  ' + projects.length}</Text>
                  </Text>
                  <Icon name={isOpen ? 'ChevronDown' : 'ChevronRight'} size={18} color={colors.muted} />
               </Pressable>
               {isOpen && <List>{projectRows(projects, true)}</List>}
            </Rows>
         ),
      ];
      return columns(
         <Rows key="all">
            <UpdateCard key="update" />
            {told}
            {(status !== 'connecting' || lost.current) && (
               <View key="connection" style={{ marginHorizontal: -16 }}>
                  <Connection hostId={hostId} />
               </View>
            )}
            {needsList}
            {tooOld ? <TooOld key="old" /> : !view && (status === 'connecting' || online) && !lost.current && <Skeleton key="loading" />}
            {looseRows}
            {deskParts(desks.slice(0, half), false)}
            {!side && end}
         </Rows>,
         <Rows key="more">
            {deskParts(desks.slice(half), false)}
            {end}
         </Rows>
      );
   };
   const filters = !words && !!view && (
      <Segments>
         {(
            [
               ['all', t('All'), open.length],
               ['working', t('Working'), working],
               ['needs', t('Needs you'), needs.length],
            ] as const
         ).map(([value, label, count]) => (
            <Chip key={value} selected={only === value} label={`${label}, ${count}`} onPress={() => setOnly(value)}>
               {label} {count}
            </Chip>
         ))}
      </Segments>
   );
   const seek = (
      <>
         <View style={{ flex: 1 }}>
            <SearchField label={side ? t('Search') : view?.projects ? t('Search: branch, task, chat') : t('Search, or run a command')} value={query} change={setQuery} box={box} enter={() => words && first.current?.()} />
         </View>
         <IconButton round primary name="Plus" size={23} label={t('Open new')} onPress={() => openNew()} />
      </>
   );

   const list = useRef<ComponentRef<typeof ScrollView>>(null);
   // How far down the list is, as a part of its height: one column and two are not as high, and turning the phone back leads to the same place.
   // VI: Danh sách đang cuộn tới đâu, tính theo phần của chiều cao: một cột và hai cột cao khác nhau, và xoay máy lại thì về đúng chỗ cũ.
   const spot = useRef({ side, part: 0, height: 1 });
   useEffect(() => list.current?.scrollTo({ y: 0, animated: false }), [!words, only]);
   if (!host) return null;
   return (
      <Lift.Provider value={lift}>
      <OverKeyboard {...handlers} style={{ flex: 1, paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right, backgroundColor: colors.bg }}>
         {fall && front && <Falling fall={fall} />}
         <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: side ? 52 : 60, gap: side ? 8 : 0, paddingHorizontal: 8 }}>
            <Landscape live={live && works} color={colors.muted} ground={colors.bg} />
            <Pressable
               android_ripple={{ color: colors.border }}
               accessibilityRole="button"
               accessibilityLabel={`${hostName(host)}, ${statusLine(status)}`}
               accessibilityHint={t('Computers, usage and settings')}
               onPress={() => setChoosing(true)}
               style={{ flexGrow: side ? 0 : 1, flexShrink: 1, flexBasis: side ? 'auto' : 0, width: side ? 200 : undefined, flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, paddingHorizontal: 6, borderRadius: 12, overflow: 'hidden' }}
            >
               <View style={{ width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary }}>
                  <Text style={{ color: colors.onPrimary, fontSize: 17, fontWeight: '600' }}>{hostName(host).charAt(0).toUpperCase()}</Text>
                  {seasonal?.hat && <Hat />}
               </View>
               <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                     <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 17, lineHeight: 22, fontWeight: '600', color: colors.text }}>
                        {hostName(host)}
                     </Text>
                     <Icon name="ChevronDown" size={16} color={colors.muted} />
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                     <Dot color={statusColor(status)} size={7} live={status === 'connecting'} />
                     <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 13, lineHeight: 18, color: colors.muted }}>
                        {statusLine(status)}
                     </Text>
                  </View>
               </View>
            </Pressable>
            {side && filters && <View style={{ maxWidth: '45%' }}>{filters}</View>}
            {side && seek}
            <ChatButton />
            <NeedsButton />
         </View>
         {(!!seasonal?.lights || !!seasonal?.sleigh) && <Lights seasonal={seasonal} />}
         {!side && filters && <View style={{ paddingHorizontal: 14, paddingTop: 2, paddingBottom: 8 }}>{filters}</View>}
         <ScrollView
            ref={list}
            scrollEnabled={!carrying}
            scrollEventThrottle={64}
            onScroll={({ nativeEvent }) => {
               if (spot.current.side === side) spot.current.part = nativeEvent.contentOffset.y / spot.current.height;
            }}
            onContentSizeChange={(_, height) => {
               if (spot.current.side !== side) list.current?.scrollTo({ y: spot.current.part * height, animated: false });
               Object.assign(spot.current, { side, height });
            }}
            style={{ flex: 1 }}
            refreshControl={cloneElement(pull, { enabled: !carrying })}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ paddingHorizontal: 14, paddingBottom: 16 + (side ? bottom : 0) }}
         >
            {words ? found() : only === 'all' ? everything() : some()}
         </ScrollView>
         {/* Within reach of the thumb; on its side there is room for it in the header only. VI: Trong tầm ngón cái; khi nằm ngang thì chỉ còn chỗ ở đầu trang. */}
         {!side && <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingTop: 8, paddingBottom: bottom + 8 }}>{seek}</View>}
         <HostsSheet open={choosing} close={() => setChoosing(false)} current={hostId} />
      </OverKeyboard>
      </Lift.Provider>
   );
}
