// The phone app's screens, as the prototype on the UI Map (DTD-1688) draws them: the paired computers,
// pairing, a computer's home (what needs you, worktrees, activity, bots), a worktree's chats and
// terminals, a bot, and settings.
// VI: Các màn của app điện thoại, đúng như prototype trên UI Map (DTD-1688): các máy đã ghép đôi, ghép đôi, trang
// VI: chính của một máy (việc cần bạn, worktree, activity, bot), chat và terminal của một worktree, bot, và cài đặt.
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useEffect, useRef, useState } from 'react';
import { Alert, AppState, FlatList, Linking, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { expo } from '../app.json';
import { BotPicture, botMood, MOODS, moodWord, type Mood } from './bot-picture';
import { Chat } from './chat';
import { TabsButton, TerminalRow } from './drawer';
import { OpenSheet } from './open';
import { RoomRow } from './room';
import { asText, clearErrors, errors, shareErrors } from './errors';
import { LOCK_AFTER, turnLock } from './lock';
import { Markdown } from './markdown';
import { NeedRow } from './needs';
import { needKey, type BotSummary, type NeedItem, type OverviewTab, type OverviewWorktree, type PhoneRoom } from './protocol';
import {
   back,
   checkUpdate,
   dismissUpdate,
   forget,
   home,
   hostName,
   loadActivity,
   loadUsage,
   navigate,
   openPlace,
   pair,
   reconnect,
   refresh,
   reload,
   rename,
   replace,
   setSettings,
   toast,
   useStore,
   type Route,
} from './store';
import { arrange, botRequests, DESK, isActive, treeState, WORKSPACE_OPTIONS, type WorkspaceOptions } from './places';
import { agentChats, AgentRow, Agents, AutomationsTab, Connection, groupOf, lastWords, NewAutomationSheet, NewChatSheet, Nothing, Offline, SearchBar, UsageTab, useEverything, useOnline, usePullAll, type AgentChat } from './tabs';
import { Terminal } from './terminal';
import { Text, TextInput } from './text';
import { MONO, STATE, useColors } from './theme';
import {
   Badge,
   Fab,
   Heading,
   OptionRow,
   styles,
   Icon,
   IconButton,
   type IconName,
   Group,
   LineRow,
   Segments,
   AgentIcon,
   ago,
   AGENT_NAMES,
   Button,
   Chip,
   Dot,
   Empty,
   Disclosure,
   Screen,
   Sheet,
   SheetRow,
   Skeleton,
   Section,
   stateColor,
   usePull,
   Toggle,
} from './ui';
import { language, locale, many, t, w } from './words';

const statusLine = (status?: string) =>
   status === 'online' ? t('Online') : status === 'connecting' ? t('Connecting…') : status === 'refused' ? t('Access revoked') : t('Offline');
const statusColor = (status?: string) =>
   status === 'online' ? STATE.done : status === 'refused' ? STATE.failed : status === 'connecting' ? STATE.working : STATE.idle;

type RootTab = NonNullable<Extract<Route, { name: 'hosts' }>['tab']>;

// The app's tabs as Orca's: Feed, Bots, Agents, Usage and Automations of every computer online. Bots counts
// the bots' questions and Agents the permission requests waiting for you.
// VI: Các tab của app như Orca: Feed, Bots, Agents, Usage và Automations của mọi máy đang online. Bots đếm câu hỏi
// VI: của bot, Agents đếm yêu cầu cấp quyền đang chờ bạn.
function RootTabs({ tab, bots, needs }: { tab: RootTab; bots: number; needs: number }) {
   const { colors } = useColors();
   const items: [RootTab, IconName, string, number][] = [
      ['feed', 'LayoutList', t('Feed'), 0],
      ['bots', 'Bot', t('Bots'), bots],
      ['agents', 'SquareTerminal', t('Agents'), needs],
      ['usage', 'Gauge', t('Usage'), 0],
      ['automations', 'Zap', t('Automations'), 0],
   ];
   return (
      <View style={{ flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border, backgroundColor: colors.card }}>
         {items.map(([key, icon, label, count]) => {
            const active = key === tab;
            return (
               <Pressable
                  android_ripple={{ color: colors.border }}
                  key={key}
                  accessibilityRole="tab"
                  accessibilityLabel={count ? t('{0}, {1} waiting', label, count) : label}
                  accessibilityState={{ selected: active }}
                  onPress={() => !active && replace({ name: 'hosts', tab: key })}
                  style={{ flex: 1, alignItems: 'center', paddingTop: 10, paddingBottom: 6, gap: 4 }}
               >
                  <View>
                     <Icon name={icon} size={22} color={active ? colors.text : colors.muted} />
                     <View style={{ position: 'absolute', top: -6, left: 16 }}>
                        <Badge count={count} />
                     </View>
                  </View>
                  <Text numberOfLines={1} style={{ fontSize: 11, fontWeight: active ? '600' : '500', color: active ? colors.text : colors.muted }}>
                     {label}
                  </Text>
               </Pressable>
            );
         })}
      </View>
   );
}

// A newer version of the app, until the person closes the card. VI: Bản app mới hơn, cho tới khi người dùng đóng thẻ.
function UpdateCard() {
   const { colors } = useColors();
   const { found, dismissed } = useStore((state) => state.update);
   if (!found || found.version === dismissed) return null;
   return (
      <View
         style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 12,
            marginHorizontal: 16,
            paddingLeft: 16,
            paddingRight: 4,
            paddingVertical: 6,
            borderRadius: 12,
            backgroundColor: colors.card,
         }}
      >
         <Icon name="ArrowDownToLine" size={20} color={colors.text} />
         <Text style={{ flex: 1, color: colors.text, fontSize: 15, lineHeight: 20, fontWeight: '600' }}>{t('Flowie AI {0} is available', found.version)}</Text>
         <Button variant="secondary" label={t('Update')} onPress={() => download(found.url)} style={{ borderRadius: 22, paddingHorizontal: 16 }} />
         <IconButton name="X" label={t('Hide this update')} size={18} quiet onPress={() => void dismissUpdate()} />
      </View>
   );
}

// The browser downloads the APK and Android asks before installing it. VI: Trình duyệt tải APK và Android hỏi trước khi cài.
const download = (url: string) => void Linking.openURL(url).catch((cause: Error) => toast(t('Could not open the download: {0}', cause.message)));

// What Orca opens with: who can be asked, what waits for you, what is being worked on, and the computers.
// VI: Màn mở đầu như Orca: có thể hỏi ai, việc gì đang chờ bạn, việc gì đang chạy, và các máy.
function Feed({ newChat }: { newChat: () => void }) {
   const { colors } = useColors();
   const pull = usePullAll();
   const hosts = useStore((state) => state.hosts);
   const status = useStore((state) => state.status);
   const homes = useStore((state) => state.homes);
   const { online, needs, chats } = useEverything();
   const bots = online.flatMap(({ hostId, name, view }) => view.bots.map((bot) => ({ hostId, name, bot })));
   const working = chats.filter((chat) => groupOf(chat.state) === 'working');
   const coming = !online.length && hosts.some(({ id }) => status[id] === 'online' || status[id] === 'connecting');
   return (
      <View style={{ flex: 1 }}>
         <ScrollView contentContainerStyle={{ paddingBottom: 96 }} refreshControl={pull}>
            <UpdateCard />
            {!!bots.length && (
               <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 8, paddingTop: 12, paddingBottom: 4 }}>
                  {bots.map(({ hostId, name, bot }) => {
                     const requests = botRequests(bot);
                     return (
                        <Pressable
                           key={hostId + ':' + bot.id}
                           accessibilityRole="button"
                           accessibilityLabel={`${bot.name}${online.length > 1 ? t(' on {0}', name) : ''}, ${requests ? t('{0} waiting', requests) : moodWord(botMood(bot))}`}
                           onPress={() => navigate({ name: 'bot', hostId, botId: bot.id })}
                           style={({ pressed }) => ({ width: 80, alignItems: 'center', gap: 6, opacity: pressed ? 0.6 : 1 })}
                        >
                           <View>
                              <BotPicture bot={bot} size={52} />
                              <View style={{ position: 'absolute', top: -4, right: -8 }}>
                                 <Badge count={requests} />
                              </View>
                           </View>
                           <Text numberOfLines={1} style={{ maxWidth: 76, color: colors.text, fontSize: 13, lineHeight: 18 }}>
                              {bot.name}
                           </Text>
                        </Pressable>
                     );
                  })}
               </ScrollView>
            )}
            {coming && <Skeleton rows={3} />}
            {!!needs.length && <Heading list attention title={t('Needs you')} count={needs.length} />}
            {needs.map(({ hostId, need, place }) => (
               <NeedRow key={`${hostId}:${needKey(need)}`} hostId={hostId} need={need} place={place} />
            ))}
            {!!working.length && (
               <Heading
                  list
                  title={t('Working')}
                  count={working.length}
                  right={
                     <Pressable accessibilityRole="button" accessibilityLabel={t('See all agents')} hitSlop={8} onPress={() => replace({ name: 'hosts', tab: 'agents' })}>
                        <Text style={{ color: colors.link, fontSize: 15, fontWeight: '500' }}>{t('See all')}</Text>
                     </Pressable>
                  }
               />
            )}
            {working.slice(0, 3).map((chat) => (
               <AgentRow key={chat.key} chat={chat} />
            ))}
            <Heading list title={t('Computers')} />
            {hosts.map((host) => {
               const view = homes[host.id];
               const on = status[host.id] === 'online';
               return (
                  <LineRow
                     key={host.id}
                     lead={<Dot color={statusColor(status[host.id])} size={10} />}
                     title={hostName(host)}
                     text={
                        on && view
                           ? t('{0} · {1} active', many(view.worktrees.filter(({ id }) => id !== DESK).length, 'workspace'), view.worktrees.filter((tree) => tree.id !== DESK && isActive(tree)).length)
                           : statusLine(status[host.id]) + (!on && host.lastSeen ? ' · ' + t('Last seen {0} ago', ago(host.lastSeen)) : '')
                     }
                     right={<Icon name="ChevronRight" size={18} color={colors.muted} />}
                     onPress={() => navigate({ name: 'host', hostId: host.id })}
                  />
               );
            })}
            <Pressable
               android_ripple={{ color: colors.border }}
               accessibilityRole="button"
               onPress={() => navigate({ name: 'pair' })}
               style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, paddingHorizontal: 16 }}
            >
               <View style={{ width: 32, alignItems: 'center' }}>
                  <Icon name="Plus" size={20} color={colors.link} />
               </View>
               <Text style={{ fontSize: 16, fontWeight: '500', color: colors.link }}>{t('Pair a computer')}</Text>
            </Pressable>
            {!hosts.length && (
               <Text style={{ paddingHorizontal: 16, paddingTop: 8, color: colors.muted, fontSize: 15, lineHeight: 20 }}>{t('Open Flowie → AI Workspace → Mobile on your computer to show the QR code. End-to-end encrypted: only paired devices can connect.')}</Text>
            )}
         </ScrollView>
         {!!bots.length && <Fab float accessibilityLabel={t('New chat')} onPress={newChat} />}
      </View>
   );
}

function Bots() {
   const online = useOnline();
   const pull = usePullAll();
   const bots = online.flatMap(({ hostId, name, view }) => view.bots.map((bot) => ({ hostId, name, bot })));
   type Row = { key: string } & ({ kind: 'title'; title: string; count: number; attention: boolean } | { kind: 'bot'; hostId: string; bot: BotSummary; place?: string } | { kind: 'room'; hostId: string; room: PhoneRoom; bots: BotSummary[]; place?: string });
   const rows: Row[] = [];
   const rooms = online.flatMap(({ hostId, name, view }) => (view.rooms ?? []).map((room) => ({ hostId, name, room, bots: view.bots })));
   if (rooms.length) rows.push({ kind: 'title', key: 'title:rooms', title: t('Group chats'), count: rooms.length, attention: false });
   for (const { hostId, name, room, bots } of rooms) rows.push({ kind: 'room', key: `room:${hostId}:${room.id}`, hostId, room, bots, place: online.length > 1 ? name : undefined });
   for (const group of ['waiting', 'working', 'idle'] as const) {
      const these = bots.filter(({ bot }) => {
         const mood = botMood(bot);
         return group === (mood === 'thinking' ? 'working' : mood === 'done' || mood === 'failed' ? 'idle' : mood);
      });
      if (!these.length) continue;
      rows.push({ kind: 'title', key: 'title:' + group, title: { waiting: t('Needs you'), working: t('Working'), idle: t('Idle') }[group], count: these.length, attention: group === 'waiting' });
      for (const { hostId, name, bot } of these) rows.push({ kind: 'bot', key: `bot:${hostId}:${bot.id}`, hostId, bot, place: online.length > 1 ? name : undefined });
   }
   return (
      <FlatList
         data={rows}
         renderItem={({ item }) =>
            item.kind === 'title' ? (
               <Heading list title={item.title} count={item.count} attention={item.attention} />
            ) : item.kind === 'room' ? (
               <RoomRow hostId={item.hostId} room={item.room} bots={item.bots} place={item.place} />
            ) : (
               <>
                  <BotLine hostId={item.hostId} bot={item.bot} place={item.place} />
                  <BotSessions hostId={item.hostId} bot={item.bot} />
               </>
            )
         }
         contentContainerStyle={{ paddingBottom: 16 }}
         refreshControl={pull}
         ListFooterComponent={rooms.length || !bots.length ? undefined : <RoomsHint old={online.some(({ view }) => !view.rooms)} />}
         ListEmptyComponent={
            <Nothing online={online}>
               <Empty title={t('No bots yet')}>{t('Create a bot in AI Workspace on your computer.')}</Empty>
            </Nothing>
         }
      />
   );
}

// Where group chats are made, or that the computer is too old to send them. VI: Tạo group chat ở đâu, hoặc máy tính quá cũ nên chưa gửi được.
function RoomsHint({ old }: { old: boolean }) {
   const { colors } = useColors();
   return (
      <>
         <Heading list title={t('Group chats')} />
         <Text style={{ paddingHorizontal: 16, color: colors.muted, fontSize: 15, lineHeight: 20 }}>
            {old ? t('Update Flowie Desktop on your computer to use group chats here.') : t('Create a group chat in AI Workspace on your computer to talk to several bots at once.')}
         </Text>
      </>
   );
}

// While something works in view, the lists ask again this often, so a row's step stays true.
// VI: Khi có việc đang chạy trong danh sách đang xem, app hỏi lại theo nhịp này để bước của từng dòng luôn đúng.
const STEP_MS = 8000;

export function Hosts({ tab = 'feed' }: { tab?: RootTab }) {
   const { colors } = useColors();
   const [making, setMaking] = useState<'chat' | 'automation'>();
   // A tab once opened stays, so its search and its place in the list are kept. VI: Tab đã mở thì giữ lại, để còn ô tìm và vị trí trong danh sách.
   const [visited, setVisited] = useState<RootTab[]>([tab]);
   if (!visited.includes(tab)) setVisited([...visited, tab]);
   const { online, needs, chats } = useEverything();
   const ids = online.map(({ hostId }) => hostId);
   const front = useStore((state) => state.stack.length === 1);
   const look = (asked = false) => {
      for (const id of ids) {
         refresh(id, 0);
         if (tab === 'agents') void loadActivity(id).catch(() => {});
         if (tab === 'usage') void loadUsage(id, asked);
      }
   };
   useEffect(() => look(), [ids.join(' '), tab]);
   const watching = front && (tab === 'feed' || tab === 'agents') && chats.some((chat) => groupOf(chat.state) === 'working');
   useEffect(() => {
      if (!watching) return;
      const timer = setInterval(() => AppState.currentState === 'active' && ids.forEach((id) => refresh(id, 0)), STEP_MS);
      return () => clearInterval(timer);
   }, [watching, ids.join(' ')]);
   const bodyOf = (one: RootTab) => {
      switch (one) {
         case 'agents':
            return <Agents newChat={() => setMaking('chat')} />;
         case 'usage':
            return <UsageTab />;
         case 'automations':
            return <AutomationsTab add={() => setMaking('automation')} />;
         case 'bots':
            return <Bots />;
         default:
            return <Feed newChat={() => setMaking('chat')} />;
      }
   };
   return (
      <Screen
         large
         title={{ feed: t('Feed'), bots: t('Bots'), agents: t('Agents'), usage: t('Usage'), automations: t('Automations') }[tab]}
         right={
            tab === 'usage' ? (
               <IconButton name="RefreshCw" label={t('Refresh usage')} onPress={() => look(true)} />
            ) : (
               <IconButton name="Settings" label={t('Settings')} onPress={() => navigate({ name: 'settings' })} />
            )
         }
         footer={
            <RootTabs
               tab={tab}
               bots={online.reduce((sum, { view }) => sum + view.bots.reduce((all, bot) => all + botRequests(bot), 0), 0)}
               needs={needs.filter(({ need }) => need.kind !== 'bot').length}
            />
         }
      >
         {tab !== 'feed' && <Offline />}
         <View style={styles.fill}>
         {visited.map((one) => (
            <View
               key={one}
               pointerEvents={one === tab ? 'auto' : 'none'}
               importantForAccessibility={one === tab ? 'auto' : 'no-hide-descendants'}
               style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, opacity: one === tab ? 1 : 0, zIndex: one === tab ? 1 : 0, backgroundColor: colors.bg }}
            >
               {bodyOf(one)}
            </View>
         ))}
         </View>
         <NewChatSheet open={making === 'chat'} close={() => setMaking(undefined)} />
         <NewAutomationSheet open={making === 'automation'} close={() => setMaking(undefined)} />
      </Screen>
   );
}

// ---- Pairing. VI: Ghép đôi.

export function Pair({ code: given = '' }: { code?: string }) {
   const { colors } = useColors();
   const [permission, ask, look] = useCameraPermissions();
   // Android no longer asks once the camera was refused twice: only its settings turn it on, and coming back looks again.
   // VI: Android không hỏi nữa khi camera đã bị từ chối hai lần: chỉ bật được trong cài đặt, và khi quay lại thì xem lại quyền.
   const blocked = !!permission && !permission.granted && !permission.canAskAgain;
   useEffect(() => {
      const front = AppState.addEventListener('change', (now) => now === 'active' && void look());
      return () => front.remove();
   }, []);
   const [code, setCode] = useState(given);
   const [problem, setProblem] = useState('');
   const [busy, setBusy] = useState(false);
   const lock = useRef(false);
   const use = (value: string) => {
      if (lock.current || !value.trim()) return;
      lock.current = true;
      setBusy(true);
      setProblem('');
      void pair(value)
         .then(({ hostId, problem: why }) => {
            if (hostId) replace({ name: 'host', hostId });
            else setProblem(why ?? '');
         })
         .finally(() => {
            lock.current = false;
            setBusy(false);
         });
   };
   return (
      <Screen center title={t('Pair a computer')} right={<View style={{ width: 44 }} />} onBack={back}>
         <ScrollView contentContainerStyle={{ padding: 16, gap: 16 }} keyboardShouldPersistTaps="handled">
            <Section>{t('On your computer')}</Section>
            <Group>
               {[t('Open Flowie → AI Workspace → Mobile.'), t('Choose Local network or Tailscale.'), t('Show the one-time QR code.')].map(
                  (step, index) => (
                     <View
                        key={step}
                        style={{
                           flexDirection: 'row',
                           gap: 12,
                           padding: 16,
                           borderTopWidth: index ? 1 : 0,
                           borderColor: colors.border,
                        }}
                     >
                        <Text style={{ color: colors.muted, fontSize: 16, lineHeight: 22 }}>{index + 1}</Text>
                        <Text style={{ flex: 1, fontSize: 16, lineHeight: 22, color: colors.text }}>{step}</Text>
                     </View>
                  )
               )}
            </Group>
            {permission?.granted ? (
               <View style={{ height: 280, borderRadius: 12, overflow: 'hidden', backgroundColor: colors.terminal }}>
                  <CameraView
                     style={{ flex: 1 }}
                     barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
                     onBarcodeScanned={({ data }) => use(data)}
                  />
               </View>
            ) : (
               <>
                  <Button wide variant="primary" label={blocked ? t('Open settings') : t('Scan QR code')} onPress={() => void (blocked ? Linking.openSettings() : ask())} />
                  {blocked && (
                     <Text style={{ color: colors.muted, fontSize: 13, lineHeight: 18 }}>{t('The camera is off for Flowie AI. Allow it in the phone’s settings to scan, or paste the code below.')}</Text>
                  )}
               </>
            )}
            <Section>{t('Or paste a pairing code')}</Section>
            <TextInput
               accessibilityLabel={t('Pairing code')}
               value={code}
               onChangeText={setCode}
               autoCapitalize="none"
               autoCorrect={false}
               placeholder="flowie://pair?code=…"
               placeholderTextColor={colors.muted}
               style={{
                  borderWidth: 1,
                  borderColor: problem ? STATE.failed : colors.border,
                  borderRadius: 10,
                  paddingHorizontal: 14,
                  minHeight: 48,
                  backgroundColor: colors.card,
                  color: colors.text,
                  fontSize: 16,
               }}
            />
            {!!problem && <Text accessibilityLiveRegion="polite" style={{ color: colors.error, fontSize: 15, lineHeight: 20 }}>{problem}</Text>}
            <Button
               wide
               variant="primary"
               label={busy ? t('Pairing…') : t('Pair computer')}
               busy={busy}
               disabled={!code.trim()}
               onPress={() => use(code)}
            />
            <Text style={{ color: colors.muted, fontSize: 13, lineHeight: 18 }}>{t('Valid for 10 minutes. Never share this code. The computer can revoke access at any time.')}</Text>
            <Disclosure label={t('Trouble connecting?')}>
               <Text style={{ color: colors.text, fontSize: 15, lineHeight: 20 }}>{t('Use the same Wi-Fi or enable Tailscale. Allow Flowie through the firewall. Generate a fresh code if the previous one was used or expired.')}</Text>
            </Disclosure>
         </ScrollView>
      </Screen>
   );
}

// ---- A computer, as Orca's: what needs you, its bots and its projects with their worktrees, and a search.
// VI: ---- Một máy, như của Orca: việc cần bạn, các bot và các project kèm worktree của nó, và ô tìm kiếm.

// A bot in a list: what waits for you, else what it last said. VI: Một bot trong danh sách: việc chờ bạn, nếu không thì câu cuối của nó.
function BotLine({ hostId, bot, place }: { hostId: string; bot: BotSummary; place?: string }) {
   const mood = botMood(bot);
   const requests = botRequests(bot);
   const text = requests ? t(requests === 1 ? w('{0} needs you') : w('{0} need you'), requests) : mood === 'working' || mood === 'thinking' ? moodWord(mood) : bot.lastText || moodWord(mood);
   return (
      <LineRow
         lead={<BotPicture bot={bot} size={32} />}
         title={bot.name}
         text={place ? `${place} · ${text}` : text}
         attention={!!requests}
         dot={mood === 'working' || mood === 'thinking' || mood === 'failed' ? MOODS[mood][1] : undefined}
         age={ago(bot.lastActivityAt)}
         onPress={() => navigate({ name: 'bot', hostId, botId: bot.id })}
      />
   );
}

// A bot on its computer; the chevron shows its suggestions, its Home Chat and its other chats, a tap anywhere else
// opens the bot.
// VI: Một bot trên máy của nó; mũi tên hiện gợi ý, Home Chat và các chat khác, bấm chỗ khác thì mở bot.
function HostBot({ hostId, bot }: { hostId: string; bot: BotSummary }) {
   const { colors } = useColors();
   const [open, setOpen] = useState(false);
   const chats = 1 + (bot.sessions ?? []).length;
   return (
      <View>
         <View style={{ flexDirection: 'row', alignItems: 'center', paddingRight: 4 }}>
            <View style={{ flex: 1 }}>
               <BotLine hostId={hostId} bot={bot} />
            </View>
            <Pressable
               accessibilityRole="button"
               accessibilityLabel={`${bot.name}: ${many(chats, 'chat')}, ${open ? t('hide') : t('show')}`}
               accessibilityState={{ expanded: open }}
               onPress={() => setOpen(!open)}
               style={({ pressed }) => ({ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}
            >
               <Icon name={open ? 'ChevronDown' : 'ChevronRight'} size={18} color={colors.muted} />
            </Pressable>
         </View>
         {open && (
            <>
               {!!bot.suggestions.length && (
                  <LineRow
                     lead={<Icon name="Lightbulb" size={20} color={colors.muted} />}
                     title={many(bot.suggestions.length, 'suggestion')}
                     onPress={() => navigate({ name: 'botPage', hostId, botId: bot.id })}
                  />
               )}
               <LineRow
                  lead={<Icon name="House" size={20} color={colors.muted} />}
                  title={t('Home Chat')}
                  age={ago(bot.lastActivityAt)}
                  onPress={() => navigate({ name: 'bot', hostId, botId: bot.id })}
               />
               <BotSessions hostId={hostId} bot={bot} />
            </>
         )}
      </View>
   );
}

// A worktree with the dot of its most urgent tab, its branch (the folder on an older desktop), its pull request and
// what is open in it. A lone terminal opens itself, a lone chat its chat, more tabs the worktree at its first chat.
// VI: Một worktree kèm chấm của tab cấp bách nhất, nhánh của nó (thư mục với desktop cũ), pull request và những gì đang
// VI: mở trong đó. Chỉ có một terminal thì mở terminal, một chat thì mở chat đó, nhiều tab thì mở worktree ở chat đầu.
function TreeRow({ hostId, tree }: { hostId: string; tree: OverviewWorktree }) {
   const state = treeState(tree);
   const chats = tree.tabs.filter(({ kind }) => kind === 'chat').length;
   const terminals = tree.tabs.length - chats;
   const tabs = [chats && many(chats, 'chat'), terminals && many(terminals, 'terminal')].filter(Boolean).join(', ');
   const parts = [
      state === 'waiting' ? t('Needs you') : state === 'failed' ? t('Failed') : '',
      tree.pr && `PR ${tree.pr.number}${tree.pr.state === 'open' ? '' : ` ${tree.pr.state}`}`,
      tabs || t('Nothing open'),
   ];
   const show = () => {
      const [only, ...more] = tree.tabs;
      if (only && !more.length && only.kind === 'terminal' && only.ptyId) {
         return navigate({ name: 'terminal', hostId, ptyId: only.ptyId, title: tree.name });
      }
      navigate({ name: 'session', hostId, worktreeId: tree.id, tabId: more.length ? undefined : only?.chatId });
   };
   return (
      <LineRow
         lead={<Dot color={stateColor(state)} size={10} />}
         title={tree.branch || tree.name}
         text={parts.filter(Boolean).join(' · ')}
         attention={state === 'waiting'}
         age={ago(tree.at)}
         onPress={show}
      />
   );
}

// Orca's Workspace options: which project, how worktrees group and sort, and which show. Kept on the phone for
// every computer; Reset puts them back.
// VI: Workspace options của Orca: project nào, worktree nhóm và sắp xếp ra sao, và cái nào hiện. Lưu trên điện thoại
// VI: cho mọi máy; Reset đưa về mặc định.
type Choice = 'project' | 'groupBy' | 'sortBy' | 'projectOrder';
function WorkspaceSheet({ open, close, repos }: { open: boolean; close: () => void; repos: string[] }) {
   const { colors } = useColors();
   const options = useStore((state) => state.settings.workspace);
   const [choosing, setChoosing] = useState<Choice>();
   const change = (part: Partial<WorkspaceOptions>) => void setSettings({ workspace: { ...options, ...part } });
   const choices = {
      project: [['', t('All projects')], ...repos.map((repo) => [repo, repo])],
      groupBy: [['project', t('Project')], ['none', t('None')]],
      sortBy: [['recent', t('Recent')], ['name', t('Name')]],
      projectOrder: [['computer', t('As on the computer')], ['name', t('Name')], ['recent', t('Recent')]],
   } as Record<Choice, [string, string][]>;
   const label = (key: Choice) => choices[key].find(([value]) => value === options[key])?.[1] ?? options[key];
   const toggle = (key: 'sleeping' | 'defaultBranch' | 'noBranch', title: string, first?: boolean) => (
      <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 56, paddingHorizontal: 16, borderTopWidth: first ? 0 : 1, borderColor: colors.border }}>
         <Text style={{ flex: 1, fontSize: 16, color: colors.text }}>{title}</Text>
         <Toggle accessibilityLabel={title} value={options[key]} onValueChange={(on) => change({ [key]: on })} />
      </View>
   );
   return (
      <Sheet
         title={choosing ? { project: t('Projects'), groupBy: t('Group by'), sortBy: t('Sort by'), projectOrder: t('Project order') }[choosing] : t('Workspace options')}
         open={open}
         close={() => (choosing ? setChoosing(undefined) : close())}
         left={!choosing && <Button variant="ghost" label={t('Reset')} onPress={() => void setSettings({ workspace: WORKSPACE_OPTIONS })} />}
         right={!choosing && <Button variant="ghost" label={t('Done')} onPress={close} />}
      >
         {choosing ? (
            choices[choosing].map(([value, text]) => (
               <SheetRow
                  key={value || 'all'}
                  icon={<View style={{ width: 4 }} />}
                  label={text}
                  checked={options[choosing] === value}
                  onPress={() => {
                     change({ [choosing]: value });
                     setChoosing(undefined);
                  }}
               />
            ))
         ) : (
            <View style={{ gap: 14, paddingHorizontal: 16 }}>
               <Group>
                  <OptionRow first label={t('Projects')} value={label('project')} onPress={() => setChoosing('project')} />
               </Group>
               <Group>
                  <OptionRow first label={t('Group by')} value={label('groupBy')} onPress={() => setChoosing('groupBy')} />
                  <OptionRow label={t('Sort by')} value={label('sortBy')} onPress={() => setChoosing('sortBy')} />
                  <OptionRow label={t('Project order')} value={label('projectOrder')} onPress={() => setChoosing('projectOrder')} />
               </Group>
               <Heading title={t('Show')} />
               <Group>
                  {toggle('sleeping', t('Sleeping'), true)}
                  {toggle('defaultBranch', t('Default branch'))}
                  {toggle('noBranch', t('No branch'))}
               </Group>
            </View>
         )}
      </Sheet>
   );
}

// What can be done with a paired computer: its name on this phone, trying the link again, and forgetting it.
// VI: Những gì làm được với một máy đã ghép: tên của nó trên điện thoại này, thử kết nối lại, và quên máy.
function HostMenu({ hostId, open, close }: { hostId?: string; open: boolean; close: () => void }) {
   const { colors } = useColors();
   const host = useStore((state) => state.hosts.find(({ id }) => id === hostId));
   const inside = useStore((state) => state.stack.some((route) => 'hostId' in route && route.hostId === hostId));
   const [name, setName] = useState<string>();
   useEffect(() => setName(undefined), [open]);
   const save = () => {
      if (host && name !== undefined) void rename(host.id, name);
      close();
   };
   const remove = () => {
      close();
      if (!host) return;
      Alert.alert(t('Forget {0}?', hostName(host)), t('This removes the pairing key. Scan a new code to reconnect.'), [
         { text: t('Cancel'), style: 'cancel' },
         {
            text: t('Forget'),
            style: 'destructive',
            onPress: () => {
               if (inside) home();
               void forget(host.id);
            },
         },
      ]);
   };
   return (
      <Sheet title={host ? hostName(host) : ''} open={open && !!host} close={close}>
         {host && (
            <View style={{ gap: 10, paddingHorizontal: 16 }}>
               <Text style={{ color: colors.muted, fontSize: 15, lineHeight: 20, textAlign: 'center' }}>{(host.label ? host.name + ' · ' : '') + t('Paired {0}', new Date(host.pairedAt).toLocaleDateString(locale()))}</Text>
               {name === undefined ? (
                  <Group>
                     <SheetRow icon={<Icon name="Pencil" color={colors.text} />} label={t('Rename')} onPress={() => setName(hostName(host))} />
                     <SheetRow
                        icon={<Icon name="RefreshCw" color={colors.text} />}
                        label={t('Reconnect')}
                        onPress={() => {
                           close();
                           reconnect(host.id);
                        }}
                     />
                     <SheetRow icon={<Icon name="X" color={colors.error} />} label={t('Forget…')} ink={colors.error} onPress={remove} />
                  </Group>
               ) : (
                  <>
                     <TextInput
                        autoFocus
                        accessibilityLabel={t('Computer name')}
                        value={name}
                        onChangeText={setName}
                        onSubmitEditing={save}
                        placeholder={host.name}
                        placeholderTextColor={colors.muted}
                        style={{ minHeight: 48, paddingHorizontal: 14, borderRadius: 10, fontSize: 16, color: colors.text, backgroundColor: colors.card }}
                     />
                     <Button wide variant="primary" label={t('Save')} onPress={save} />
                  </>
               )}
            </View>
         )}
      </Sheet>
   );
}

export function Host({ hostId }: { hostId: string }) {
   const { colors } = useColors();
   const host = useStore((state) => state.hosts.find(({ id }) => id === hostId));
   const status = useStore((state) => state.status[hostId]);
   const view = useStore((state) => state.homes[hostId]);
   const options = useStore((state) => state.settings.workspace);
   const earlier = useStore((state) => state.activity[hostId]?.earlier);
   const [query, setQuery] = useState('');
   const [folded, setFolded] = useState<string[]>([]);
   const [sheet, setSheet] = useState<'options' | 'chat' | 'menu'>();
   const pull = usePull(() => Promise.resolve(reload(hostId)));
   useEffect(() => {
      if (status === 'online') refresh(hostId, 0);
   }, [status]);
   if (!host) return null;
   // The search keeps bots, projects and worktrees whose name or branch has the words; a matching project keeps
   // all its worktrees, and while searching nothing is folded. The options choose and order the rest.
   // VI: Ô tìm giữ bot, project và worktree có tên hoặc nhánh chứa chữ đã gõ; project khớp thì giữ mọi worktree của nó,
   // VI: và khi đang tìm thì không mục nào bị gập. Tuỳ chọn quyết định và sắp xếp phần còn lại.
   const words = query.trim().toLowerCase();
   const has = (name: string) => name.toLowerCase().includes(words);
   const bots = (view?.bots ?? []).filter((bot) => has(bot.name));
   const rooms = (view?.rooms ?? []).filter((room) => has(room.name));
   const trees = (view?.worktrees ?? []).filter(({ id }) => id !== DESK);
   const desk = view?.worktrees.find(({ id }) => id === DESK);
   // The shared desk has no branch to group by: each of its agents and terminals is a row of its own.
   // VI: Bàn chung không có nhánh để nhóm: mỗi agent và terminal của nó là một dòng riêng.
   const atDesk = view && desk ? agentChats(hostId, { ...view, bots: [], worktrees: [desk] }, lastWords(earlier)).filter((chat) => has(chat.title)) : [];
   const deskTerminals = desk?.tabs.filter((tab) => tab.kind === 'terminal' && tab.ptyId && has(tab.label || t('Terminal'))) ?? [];
   const repos = [...new Set(trees.map(({ repo }) => repo))];
   const groups = arrange(
      trees.filter((tree) => has(tree.repo) || has(tree.name) || has(tree.branch ?? '')),
      options
   );
   const changed = JSON.stringify(options) !== JSON.stringify(WORKSPACE_OPTIONS);
   // A bot's questions are on its row and its page; permission cards and terminal agents are answered here.
   // VI: Câu hỏi của bot nằm ở dòng bot và trang của nó; thẻ xin quyền và agent terminal được trả lời tại đây.
   const needs = words ? [] : (view?.needs ?? []).filter((need) => need.kind !== 'bot');
   // One row per card, bot and worktree, each with a stable key, so a long computer scrolls in a FlatList.
   // VI: Mỗi thẻ, bot và worktree là một dòng có key ổn định, để máy có danh sách dài cuộn bằng FlatList.
   type Row = { key: string } & (
      | { kind: 'title'; title: string; count: number; id?: string }
      | { kind: 'need'; need: NeedItem }
      | { kind: 'desk'; chat: AgentChat }
      | { kind: 'deskTerminal'; tab: OverviewTab }
      | { kind: 'bot'; bot: BotSummary }
      | { kind: 'room'; room: PhoneRoom }
      | { kind: 'tree'; tree: OverviewWorktree }
   );
   const isOpen = (id: string) => !!words || !folded.includes(id);
   const rows: Row[] = [];
   if (needs.length) rows.push({ kind: 'title', key: 'title:needs', title: t('Needs you'), count: needs.length });
   for (const need of needs) rows.push({ kind: 'need', key: 'need:' + needKey(need), need });
   const onDesk = atDesk.length + deskTerminals.length;
   if (onDesk) rows.push({ kind: 'title', key: 'desk', id: 'desk', title: t('Shared desk'), count: onDesk });
   if (isOpen('desk')) {
      for (const chat of atDesk) rows.push({ kind: 'desk', key: 'desk:' + chat.key, chat: { ...chat, source: '~' } });
      for (const tab of deskTerminals) rows.push({ kind: 'deskTerminal', key: 'desk:' + tab.id, tab });
   }
   if (bots.length) rows.push({ kind: 'title', key: 'bots', id: 'bots', title: t('Bots'), count: bots.length });
   if (isOpen('bots')) for (const bot of bots) rows.push({ kind: 'bot', key: 'bot:' + bot.id, bot });
   if (rooms.length) rows.push({ kind: 'title', key: 'rooms', id: 'rooms', title: t('Group chats'), count: rooms.length });
   if (isOpen('rooms')) for (const room of rooms) rows.push({ kind: 'room', key: 'room:' + room.id, room });
   for (const [repo, trees] of groups) {
      const id = 'project:' + repo;
      rows.push({ kind: 'title', key: id, id, title: repo || t('Worktrees'), count: trees.length });
      if (isOpen(id)) for (const tree of trees) rows.push({ kind: 'tree', key: 'tree:' + tree.id, tree });
   }
   const renderRow = ({ item }: { item: Row }) => {
      switch (item.kind) {
         case 'title': {
            const { id } = item;
            return (
               <Heading
                  list
                  title={item.title}
                  count={item.count}
                  attention={!id}
                  open={id && !words ? isOpen(id) : undefined}
                  toggle={id && !words ? () => setFolded(isOpen(id) ? [...folded, id] : folded.filter((one) => one !== id)) : undefined}
               />
            );
         }
         case 'need':
            return <NeedRow hostId={hostId} need={item.need} />;
         case 'desk':
            return <AgentRow chat={item.chat} />;
         case 'deskTerminal':
            return <TerminalRow tab={item.tab} onPress={() => navigate({ name: 'terminal', hostId, ptyId: item.tab.ptyId!, title: t('Shared desk') })} />;
         case 'bot':
            return <HostBot hostId={hostId} bot={item.bot} />;
         case 'room':
            return <RoomRow hostId={hostId} room={item.room} bots={view!.bots} />;
         case 'tree':
            return <TreeRow hostId={hostId} tree={item.tree} />;
      }
   };
   return (
      <Screen
         onBack={back}
         center
         page
         title={
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 }}>
               <Dot color={statusColor(status)} size={9} />
               <Text numberOfLines={1} style={[styles.title, { flexShrink: 1, color: colors.text }]}>
                  {hostName(host)}
               </Text>
            </View>
         }
         right={<IconButton name="Ellipsis" label={t('Computer options')} onPress={() => setSheet('menu')} />}
         subtitle={(status === 'online' && view?.machine) || statusLine(status)}
         footer={
            <SearchBar
               value={query}
               onChange={setQuery}
               placeholder={t('Search')}
               filter={() => setSheet('options')}
               filtered={changed}
               add={() => setSheet('chat')}
               addLabel={t('Open new')}
            />
         }
      >
         <Connection hostId={hostId} />
         <FlatList
            data={rows}
            renderItem={renderRow}
            contentContainerStyle={{ paddingBottom: 16 }}
            keyboardShouldPersistTaps="handled"
            refreshControl={pull}
            ListEmptyComponent={
               status !== 'online' ? undefined : !view ? (
                  <Skeleton />
               ) : words || changed ? (
                  <Empty title={t('Nothing matches')} />
               ) : (
                  <Empty title={t('No sessions yet')}>{t('Open a worktree or create a bot in AI Workspace on your computer.')}</Empty>
               )
            }
         />
         <WorkspaceSheet open={sheet === 'options'} close={() => setSheet(undefined)} repos={repos} />
         <OpenSheet open={sheet === 'chat'} close={() => setSheet(undefined)} hostId={hostId} />
         <HostMenu open={sheet === 'menu'} close={() => setSheet(undefined)} hostId={hostId} />
      </Screen>
   );
}

// The chats a bot started and the workers they started, as Desktop's sidebar lists them; each opens its chat.
// VI: Các chat của bot và worker chúng mở, như sidebar Desktop liệt kê; bấm mở đúng chat đó.
function BotSessions({ hostId, bot }: { hostId: string; bot: BotSummary }) {
   return (bot.sessions ?? []).map((session) => {
      const state = session.state in MOODS ? (session.state as Mood) : 'idle';
      return (
         <View key={session.chatId} style={{ paddingLeft: session.worker ? 40 : 20 }}>
            <LineRow
               lead={<AgentIcon agent={session.agent} size={20} />}
               title={session.title || t('Chat')}
               text={moodWord(state)}
               attention={state === 'waiting'}
               dot={state === 'idle' || state === 'done' ? undefined : MOODS[state][1]}
               age={ago(session.at)}
               onPress={() => openPlace(hostId, session.worktreeId, session.chatId)}
            />
         </View>
      );
   });
}

// ---- A worktree: its chats and terminals. VI: Một worktree: các chat và terminal của nó.

// A worktree's chat as Orca's: the chat's name with its agent's mark in the middle and the branch under it; the
// worktree's other chats and terminals are behind the tab count. A worker of a bot whose worktree has no open
// tab still names itself from the bot's list.
// VI: Chat của worktree như Orca: tên chat kèm dấu agent ở giữa và nhánh bên dưới; các chat và terminal khác của
// VI: worktree nằm sau nút số tab. Worker của bot mà worktree không có tab mở vẫn lấy tên từ danh sách của bot.
export function Session({ hostId, worktreeId, tabId, draft }: { hostId: string; worktreeId: string; tabId?: string; draft?: string }) {
   const { colors } = useColors();
   const worktree = useStore((state) => state.homes[hostId]?.worktrees.find(({ id }) => id === worktreeId));
   const bots = useStore((state) => state.homes[hostId]?.bots);
   const tabs = worktree?.tabs ?? [];
   const chats = tabs.filter(({ kind }) => kind === 'chat');
   // A chat opened from Activity may have no tab any more: it still opens, not the first tab in its place.
   // VI: Chat mở từ Activity có thể không còn tab: vẫn mở đúng chat đó, không thay bằng tab đầu tiên.
   const current = tabId ? chats.find(({ chatId }) => chatId === tabId) : chats[0];
   const chatId = current?.chatId ?? tabId;
   const session = (bots ?? []).flatMap((bot) => bot.sessions ?? []).find((one) => one.chatId === chatId);
   // A bot's chat not listed yet (one just started from the phone) runs with its bot's agent.
   // VI: Chat của bot chưa có trong danh sách (vừa mở từ điện thoại) chạy bằng agent của bot.
   const owner = (bots ?? []).find(({ folder }) => worktreeId === 'bot::' + folder);
   const agent = current?.agent ?? session?.agent ?? owner?.agent;
   const title = current?.label || session?.title || AGENT_NAMES[agent ?? ''] || t('Chat');
   // The chat that gave a worker its work, one tap away. VI: Chat đã giao việc cho worker, chạm một lần là tới.
   const from = useStore((state) => (chatId ? state.homes[hostId]?.workers?.[chatId] : undefined));
   const fromPlace = useStore((state) => state.homes[hostId]?.worktrees.find(({ id }) => id === from?.worktreeId)?.name);
   return (
      <Screen
         onBack={back}
         center
         page
         title={
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
               <AgentIcon agent={agent} size={18} />
               <Text numberOfLines={1} style={[styles.title, { flexShrink: 1, color: colors.text }]}>
                  {title}
               </Text>
            </View>
         }
         subtitle={worktreeId === DESK ? t('Shared desk') : worktree ? `${worktree.branch || worktree.name} · ${worktree.repo}` : owner?.name}
         right={
            <>
               {worktree && worktreeId !== DESK && <GitButton hostId={hostId} worktreeId={worktreeId} chatId={chatId} />}
               <TabsButton hostId={hostId} bot={owner} tree={worktree} chatId={chatId} items={owner && (() => navigate({ name: 'botPage', hostId, botId: owner.id }))} />
            </>
         }
      >
         <Connection hostId={hostId} />
         {from && (
            <Pressable
               android_ripple={{ color: colors.border }}
               accessibilityRole="button"
               accessibilityLabel={t('Worker of {0}', from.coordinator)}
               disabled={!from.chatId}
               onPress={() => openPlace(hostId, from.worktreeId ?? '', from.chatId)}
               style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, paddingHorizontal: 16, borderBottomWidth: 1, borderColor: colors.border }}
            >
               <Icon name="Bot" size={16} color={colors.muted} />
               <Text numberOfLines={1} style={{ flex: 1, color: colors.muted, fontSize: 14 }}>
                  {t('Worker of')} <Text style={{ color: colors.text, fontWeight: '600' }}>{from.coordinator}</Text>
                  {from.waitsFor ? ` · ${t('Waits for {0}', from.waitsFor.join(', '))}` : fromPlace ? ` · ${fromPlace}` : ''}
               </Text>
               {!!from.chatId && <Icon name="ChevronRight" size={16} color={colors.muted} />}
            </Pressable>
         )}
         {chatId ? (
            <Chat key={chatId} hostId={hostId} chatId={chatId} worktreeId={worktreeId} agent={agent} draft={draft} />
         ) : (
            <Empty title={t('No chats in this worktree')}>{t('Open a terminal from the tab list above.')}</Empty>
         )}
      </Screen>
   );
}

// The worktree's changes and commits, one tap from its chats and terminals. VI: Thay đổi và commit của worktree, cách chat và terminal của nó một lần chạm.
function GitButton({ hostId, worktreeId, chatId }: { hostId: string; worktreeId: string; chatId?: string }) {
   return <IconButton name="GitBranch" label={t('Changes and commits')} onPress={() => navigate({ name: 'changes', hostId, worktreeId, chatId })} />;
}

export function TerminalScreen({ hostId, ptyId, title }: { hostId: string; ptyId: string; title: string }) {
   const [finding, setFinding] = useState(false);
   const host = useStore((state) => state.hosts.find(({ id }) => id === hostId));
   const tree = useStore((state) => state.homes[hostId]?.worktrees.find(({ tabs }) => tabs.some((tab) => tab.ptyId === ptyId)));
   return (
      <Screen
         onBack={back}
         center
         title={t('Terminal')}
         right={
            <>
               <IconButton name="Search" label={t('Find in output')} onPress={() => setFinding(!finding)} />
               {tree && tree.id !== DESK && <GitButton hostId={hostId} worktreeId={tree.id} />}
               {tree && <TabsButton hostId={hostId} tree={tree} ptyId={ptyId} />}
            </>
         }
         subtitle={`${title} · ${hostName(host)}`}
      >
         <Connection hostId={hostId} />
         <Terminal hostId={hostId} ptyId={ptyId} worktreeId={tree && tree.id !== DESK ? tree.id : undefined} finding={finding} closeFind={() => setFinding(false)} />
      </Screen>
   );
}

// ---- A bot. VI: Một bot.

export function Bot({ hostId, botId, draft }: { hostId: string; botId: string; draft?: string }) {
   const { colors } = useColors();
   const bot = useStore((state) => state.homes[hostId]?.bots.find(({ id }) => id === botId));
   const needs = useStore((state) => state.homes[hostId]?.needs);
   if (!bot) {
      return (
         <Screen onBack={back} center page title={t('Bot')}>
            <Empty title={t('Bot not found')} />
         </Screen>
      );
   }
   const mine = (needs ?? []).filter((need) => need.kind === 'bot' && need.botId === botId);
   const items = () => navigate({ name: 'botPage', hostId, botId });
   // As Orca's chat header: the bot and its state in the middle; on the right its Items with what needs you counted,
   // and its tabs.
   // VI: Như header chat của Orca: bot và trạng thái ở giữa; bên phải là Items của bot kèm số việc cần bạn, và các tab
   // VI: của nó.
   return (
      <Screen
         onBack={back}
         center
         page
         title={
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
               <BotPicture bot={bot} size={20} />
               <Text numberOfLines={1} style={[styles.title, { flexShrink: 1, color: colors.text }]}>
                  {bot.name}
               </Text>
            </View>
         }
         subtitle={t('Home · {0}', moodWord(botMood(bot)))}
         right={
            <>
               <IconButton name="ListChecks" label={mine.length ? t('Items, {0} need you', mine.length) : t('Items')} count={mine.length} onPress={items} />
               <TabsButton hostId={hostId} bot={bot} chatId={bot.homeChatId} items={items} />
            </>
         }
      >
         <Connection hostId={hostId} />
         <Chat
            key={bot.homeChatId + ':' + (draft ?? '')}
            hostId={hostId}
            chatId={bot.homeChatId}
            worktreeId={'bot::' + bot.folder}
            agent={bot.agent}
            draft={draft}
            bot={bot}
         />
      </Screen>
   );
}

// ---- Settings. VI: Cài đặt.

// Which version is here, whether there is a newer one, and what it brings. VI: Đang dùng bản nào, có bản mới hơn không, và bản đó có gì mới.
function AppUpdate() {
   const { colors } = useColors();
   const { found, checkedAt, failed } = useStore((state) => state.update);
   const checking = useStore((state) => state.checking);
   const [notes, setNotes] = useState(false);
   const state = checking
      ? t('Checking…')
      : found
        ? t('Version {0} is available', found.version)
        : failed
          ? t('Could not check. Try again when you are online.')
          : checkedAt
            ? Date.now() - checkedAt < 60_000 ? t('Up to date · Checked just now') : t('Up to date · Checked {0} ago', ago(checkedAt))
            : t('Not checked yet');
   return (
      <View style={{ gap: 8 }}>
         <Section>{t('App update')}</Section>
         <Group>
            <View style={{ minHeight: 60, justifyContent: 'center', paddingHorizontal: 16, paddingVertical: 8 }}>
               <Text style={{ color: colors.text, fontSize: 16, lineHeight: 22 }}>{`Flowie AI ${expo.version}`}</Text>
               <Text accessibilityLiveRegion="polite" style={{ color: colors.muted, fontSize: 15, lineHeight: 20 }}>
                  {state}
               </Text>
            </View>
            {found && (
               <>
                  {!!found.notes && <OptionRow label={t("What's new in {0}", found.version)} onPress={() => setNotes(true)} />}
                  <LinkRow label={t('Download update')} onPress={() => download(found.url)} />
               </>
            )}
            <LinkRow label={t('Check for updates')} disabled={checking} onPress={() => void checkUpdate(true)} />
         </Group>
         <Sheet title={`Flowie AI ${found?.version ?? ''}`} open={notes && !!found} close={() => setNotes(false)}>
            <View style={{ paddingHorizontal: 16 }}>{found && <Markdown text={(language() === 'vi' && found.vi) || found.notes} />}</View>
         </Sheet>
      </View>
   );
}

// A row of a group that does something at once. VI: Một dòng trong nhóm, bấm là làm ngay.
function LinkRow({ label, onPress, disabled, first }: { label: string; onPress: () => void; disabled?: boolean; first?: boolean }) {
   const { colors } = useColors();
   return (
      <Pressable
         android_ripple={{ color: colors.border }}
         accessibilityRole="button"
         accessibilityState={{ disabled: !!disabled }}
         disabled={disabled}
         onPress={onPress}
         style={{ minHeight: 56, justifyContent: 'center', paddingHorizontal: 16, borderTopWidth: first ? 0 : 1, borderColor: colors.border, opacity: disabled ? 0.5 : 1 }}
      >
         <Text style={{ color: colors.link, fontSize: 16, lineHeight: 22 }}>{label}</Text>
      </Pressable>
   );
}

function SwitchRow({ title, hint, value, onChange, first }: { title: string; hint?: string; value: boolean; onChange: (on: boolean) => void; first?: boolean }) {
   const { colors } = useColors();
   return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingHorizontal: 16, paddingVertical: 6, borderTopWidth: first ? 0 : 1, borderColor: colors.border }}>
         <View style={{ flex: 1 }}>
            <Text style={{ color: colors.text, fontSize: 16, lineHeight: 22 }}>{title}</Text>
            {!!hint && <Text style={{ color: colors.muted, fontSize: 13, lineHeight: 18 }}>{hint}</Text>}
         </View>
         <Toggle accessibilityLabel={title} value={value} onValueChange={onChange} />
      </View>
   );
}

// The errors this phone kept, to read, share or delete. VI: Các lỗi điện thoại này đã giữ, để đọc, chia sẻ hoặc xoá.
function Problems() {
   const { colors } = useColors();
   const [all, setAll] = useState(errors);
   const [open, setOpen] = useState(false);
   return (
      <View style={{ gap: 8 }}>
         <Section>{t('Problems')}</Section>
         <Group>
            <OptionRow first label={t('Recorded errors')} value={String(all.length)} onPress={() => (all.length ? setOpen(true) : toast(t('No errors recorded.')))} />
         </Group>
         <Text style={{ paddingHorizontal: 4, color: colors.muted, fontSize: 13, lineHeight: 18 }}>{t('Kept on this phone. You choose when to share them.')}</Text>
         <Sheet open={open} close={() => setOpen(false)} title={t('Recorded errors')}>
            <View style={{ gap: 12, paddingHorizontal: 16 }}>
               <Text style={{ color: colors.muted, fontSize: 14, lineHeight: 19 }}>{t('This is all that is shared. Read it first: an error can quote a name or a path.')}</Text>
               <Text style={{ color: colors.text, fontFamily: MONO, fontSize: 11, lineHeight: 16 }}>{asText(all)}</Text>
               <Button wide variant="primary" label={t('Share')} onPress={() => void shareErrors(all).catch(() => {})} />
               <Button
                  wide
                  variant="secondary"
                  label={t('Delete')}
                  onPress={() =>
                     Alert.alert(t('Delete recorded errors?'), t('They cannot be brought back.'), [
                        { text: t('Cancel'), style: 'cancel' },
                        {
                           text: t('Delete'),
                           style: 'destructive',
                           onPress: () => {
                              setOpen(false);
                              setAll([]);
                              void clearErrors();
                           },
                        },
                     ])
                  }
               />
            </View>
         </Sheet>
      </View>
   );
}

export function Settings() {
   const { colors } = useColors();
   const hosts = useStore((state) => state.hosts);
   const status = useStore((state) => state.status);
   const settings = useStore((state) => state.settings);
   const [menu, setMenu] = useState<string>();
   const [asking, setAsking] = useState(false);
   const [after, setAfter] = useState(false);
   return (
      <Screen onBack={back} center title={t('Settings')} right={<View style={{ width: 44 }} />}>
         <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 8, gap: 24 }}>
            <AppUpdate />
            <View style={{ gap: 8 }}>
               <Section>{t('Paired computers')}</Section>
               <Group>
                  {hosts.map((host, index) => (
                     <Pressable
                        key={host.id}
                        android_ripple={{ color: colors.border }}
                        accessibilityRole="button"
                        accessibilityLabel={`${hostName(host)}, ${statusLine(status[host.id])}`}
                        onPress={() => {
                           setMenu(host.id);
                           setAsking(true);
                        }}
                        style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingHorizontal: 16, borderTopWidth: index ? 1 : 0, borderColor: colors.border }}
                     >
                        <Dot color={statusColor(status[host.id])} size={9} />
                        <Text numberOfLines={1} style={{ flex: 1, color: colors.text, fontSize: 16, lineHeight: 22 }}>
                           {hostName(host)}
                        </Text>
                        <Icon name="ChevronRight" size={18} color={colors.muted} />
                     </Pressable>
                  ))}
                  <LinkRow first={!hosts.length} label={t('Pair a computer')} onPress={() => navigate({ name: 'pair' })} />
               </Group>
            </View>
            <View style={{ gap: 8 }}>
               <Section>{t('Security')}</Section>
               <Group>
                  <SwitchRow first title={t('Lock the app')} hint={t('Fingerprint, face or the phone’s code')} value={settings.lock.on} onChange={(on) => void turnLock(on)} />
                  {settings.lock.on && <OptionRow label={t('Lock after')} value={t(LOCK_AFTER.find(([minutes]) => minutes === settings.lock.after)?.[1] ?? '')} onPress={() => setAfter(true)} />}
               </Group>
               {settings.lock.on && (
                  <Text style={{ paddingHorizontal: 4, color: colors.muted, fontSize: 13, lineHeight: 18 }}>{t('Screenshots of the app are off while the lock is on. Notifications still show what an agent asks.')}</Text>
               )}
            </View>
            <View style={{ gap: 8 }}>
               <Section>{t('Notifications')}</Section>
               <Group>
                  {(
                     [
                        ['needs', t('Agent needs you'), t('Permissions, questions and plans')],
                        ['done', t('Agent finished'), ''],
                        ['failed', t('Turn failed'), ''],
                        ['quiet', t('Quiet while I use the computer'), t('Tells you 2 minutes after you leave it, if something still waits')],
                     ] as const
                  ).map(([key, title, hint], index) => (
                     <SwitchRow
                        key={key}
                        first={!index}
                        title={title}
                        hint={hint}
                        value={settings.notify[key]}
                        onChange={(on) => void setSettings({ notify: { ...settings.notify, [key]: on } })}
                     />
                  ))}
                  {Platform.OS === 'android' && <LinkRow label={t('Allow in the background')} onPress={() => void Linking.openSettings()} />}
               </Group>
               <Text style={{ paddingHorizontal: 4, color: colors.muted, fontSize: 13, lineHeight: 18 }}>{t('Tap a notification to open its chat. A command to run has Allow and Deny on it while the app lock is off. Notifications require the app to be running, even in the background.')}
                  {Platform.OS === 'android' &&
                     ' ' + t('Newer Android versions cut its connection seconds after you leave it: under “Allow in the background”, open Battery and choose Unrestricted.')}
</Text>
            </View>
            <View style={{ gap: 8 }}>
               <Section>{t('Appearance')}</Section>
               <Segments>
                  {(
                     [
                        ['system', t('System')],
                        ['light', t('Light')],
                        ['dark', t('Dark')],
                     ] as const
                  ).map(([value, label]) => (
                     <Chip key={value} selected={settings.theme === value} onPress={() => void setSettings({ theme: value })}>
                        {label}
                     </Chip>
                  ))}
               </Segments>
            </View>
            <View style={{ gap: 8 }}>
               <Section>{t('Language')}</Section>
               <Segments>
                  {(
                     [
                        ['en', 'English'],
                        ['vi', 'Tiếng Việt'],
                     ] as const
                  ).map(([value, label]) => (
                     <Chip key={value} selected={settings.language === value} onPress={() => void setSettings({ language: value })}>
                        {label}
                     </Chip>
                  ))}
               </Segments>
               <Text style={{ paddingHorizontal: 4, color: colors.muted, fontSize: 13, lineHeight: 18 }}>{t('For this app only. What agents write and what the computer answers stay as they are.')}</Text>
            </View>
            <Problems />
         </ScrollView>
         <HostMenu hostId={menu} open={asking} close={() => setAsking(false)} />
         <Sheet open={after} close={() => setAfter(false)} title={t('Lock after')}>
            {LOCK_AFTER.map(([minutes, label]) => (
               <SheetRow
                  key={minutes}
                  icon={null}
                  label={t(label)}
                  checked={settings.lock.after === minutes}
                  onPress={() => {
                     void setSettings({ lock: { ...settings.lock, after: minutes } });
                     setAfter(false);
                  }}
               />
            ))}
         </Sheet>
      </Screen>
   );
}
