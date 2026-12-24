// The phone app's screens, as the prototype on the UI Map (DTD-1688) draws them: the paired computers,
// pairing, a computer's home (what needs you, worktrees, activity, bots), a worktree's chats and
// terminals, a bot, and settings.
// VI: Các màn của app điện thoại, đúng như prototype trên UI Map (DTD-1688): các máy đã ghép đôi, ghép đôi, trang
// VI: chính của một máy (việc cần bạn, worktree, activity, bot), chat và terminal của một worktree, bot, và cài đặt.
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useEffect, useRef, useState } from 'react';
import { Alert, AppState, FlatList, Linking, Platform, Pressable, RefreshControl, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import { expo } from '../app.json';
import { BotPicture, botMood, MOODS, type Mood } from './bot-picture';
import { Chat } from './chat';
import { TabsButton } from './drawer';
import { asText, clearErrors, errors, shareErrors } from './errors';
import { LOCK_AFTER, turnLock } from './lock';
import { Markdown } from './markdown';
import { NeedRow } from './needs';
import { needKey, type BotSummary, type NeedItem, type OverviewWorktree } from './protocol';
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
   rename,
   replace,
   setSettings,
   toast,
   useStore,
   type Route,
} from './store';
import { arrange, botRequests, isActive, treeState, WORKSPACE_OPTIONS, type WorkspaceOptions } from './places';
import { AgentRow, Agents, AutomationsTab, groupOf, NewAutomationSheet, NewChatSheet, Nothing, SearchBar, UsageTab, useEverything, useOnline } from './tabs';
import { Terminal } from './terminal';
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
} from './ui';

const statusLine = (status?: string) =>
   status === 'online' ? 'Online' : status === 'connecting' ? 'Connecting…' : status === 'refused' ? 'Access revoked' : 'Offline';
const statusColor = (status?: string) =>
   status === 'online' ? STATE.done : status === 'refused' ? STATE.failed : status === 'connecting' ? STATE.working : STATE.idle;

const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`;

type RootTab = NonNullable<Extract<Route, { name: 'hosts' }>['tab']>;

// The app's tabs as Orca's: Feed, Bots, Agents, Usage and Automations of every computer online. Bots counts
// the bots' questions and Agents the permission requests waiting for you.
// VI: Các tab của app như Orca: Feed, Bots, Agents, Usage và Automations của mọi máy đang online. Bots đếm câu hỏi
// VI: của bot, Agents đếm yêu cầu cấp quyền đang chờ bạn.
function RootTabs({ tab, bots, needs }: { tab: RootTab; bots: number; needs: number }) {
   const { colors } = useColors();
   const items: [RootTab, IconName, string, number][] = [
      ['feed', 'LayoutList', 'Feed', 0],
      ['bots', 'Bot', 'Bots', bots],
      ['agents', 'SquareTerminal', 'Agents', needs],
      ['usage', 'Gauge', 'Usage', 0],
      ['automations', 'Zap', 'Automations', 0],
   ];
   return (
      <View style={{ flexDirection: 'row', borderTopWidth: 1, borderColor: colors.border, backgroundColor: colors.card }}>
         {items.map(([key, icon, label, count]) => {
            const active = key === tab;
            return (
               <Pressable
                  android_ripple={{ color: colors.border }}
                  key={key}
                  accessibilityRole="tab"
                  accessibilityLabel={count ? `${label}, ${count} waiting` : label}
                  accessibilityState={{ selected: active }}
                  onPress={() => !active && replace({ name: 'hosts', tab: key })}
                  style={{ flex: 1, alignItems: 'center', paddingTop: 10, paddingBottom: 6, gap: 3 }}
               >
                  <View>
                     <Icon name={icon} size={24} color={active ? colors.text : colors.muted} />
                     <View style={{ position: 'absolute', top: -6, left: 16 }}>
                        <Badge count={count} />
                     </View>
                  </View>
                  <Text numberOfLines={1} style={{ fontSize: 11, fontWeight: active ? '700' : '500', color: active ? colors.text : colors.muted }}>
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
            borderRadius: 16,
            backgroundColor: colors.card,
         }}
      >
         <Icon name="ArrowDownToLine" size={20} color={colors.text} />
         <Text style={{ flex: 1, color: colors.text, fontSize: 15, lineHeight: 20, fontWeight: '600' }}>Flowie AI {found.version} is available</Text>
         <Button variant="secondary" label="Update" onPress={() => download(found.url)} style={{ borderRadius: 22, paddingHorizontal: 16 }} />
         <IconButton name="X" label="Hide this update" size={18} quiet onPress={() => void dismissUpdate()} />
      </View>
   );
}

// The browser downloads the APK and Android asks before installing it. VI: Trình duyệt tải APK và Android hỏi trước khi cài.
const download = (url: string) => void Linking.openURL(url).catch((cause: Error) => toast(`Could not open the download: ${cause.message}`));

// What Orca opens with: who can be asked, what waits for you, what is being worked on, and the computers.
// VI: Màn mở đầu như Orca: có thể hỏi ai, việc gì đang chờ bạn, việc gì đang chạy, và các máy.
function Feed({ reload, newChat }: { reload: () => void; newChat: () => void }) {
   const { colors } = useColors();
   const hosts = useStore((state) => state.hosts);
   const status = useStore((state) => state.status);
   const homes = useStore((state) => state.homes);
   const { online, needs, chats } = useEverything();
   const bots = online.flatMap(({ hostId, name, view }) => view.bots.map((bot) => ({ hostId, name, bot })));
   const working = chats.filter((chat) => groupOf(chat.state) === 'working');
   const coming = !online.length && hosts.some(({ id }) => status[id] === 'online' || status[id] === 'connecting');
   return (
      <View style={{ flex: 1 }}>
         <ScrollView contentContainerStyle={{ paddingBottom: 96 }} refreshControl={<RefreshControl refreshing={false} onRefresh={reload} />}>
            <UpdateCard />
            {!!bots.length && (
               <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 8, paddingTop: 12, paddingBottom: 4 }}>
                  {bots.map(({ hostId, name, bot }) => {
                     const requests = botRequests(bot);
                     return (
                        <Pressable
                           key={hostId + ':' + bot.id}
                           accessibilityRole="button"
                           accessibilityLabel={`${bot.name}${online.length > 1 ? ` on ${name}` : ''}, ${requests ? `${requests} waiting` : MOODS[botMood(bot)][0]}`}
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
            {!!needs.length && <Heading list attention title="Needs you" count={needs.length} />}
            {needs.map(({ hostId, need, place }) => (
               <NeedRow key={`${hostId}:${needKey(need)}`} hostId={hostId} need={need} place={place} />
            ))}
            {!!working.length && (
               <Heading
                  list
                  title="Working"
                  count={working.length}
                  right={
                     <Pressable accessibilityRole="button" accessibilityLabel="See all agents" hitSlop={8} onPress={() => replace({ name: 'hosts', tab: 'agents' })}>
                        <Text style={{ color: colors.link, fontSize: 15, fontWeight: '500' }}>See all</Text>
                     </Pressable>
                  }
               />
            )}
            {working.slice(0, 3).map((chat) => (
               <AgentRow key={chat.key} chat={chat} />
            ))}
            <Heading list title="Computers" />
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
                           ? `${plural(view.worktrees.length, 'workspace')} · ${view.worktrees.filter(isActive).length} active`
                           : statusLine(status[host.id]) + (!on && host.lastSeen ? ' · Last seen ' + ago(host.lastSeen) : '')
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
               <Text style={{ fontSize: 17, fontWeight: '500', color: colors.link }}>Pair a computer</Text>
            </Pressable>
            {!hosts.length && (
               <Text style={{ paddingHorizontal: 16, paddingTop: 8, color: colors.muted, fontSize: 15, lineHeight: 20 }}>
                  Open Flowie → AI Workspace → Mobile on your computer to show the QR code. End-to-end encrypted: only paired devices can connect.
               </Text>
            )}
         </ScrollView>
         {!!bots.length && <Fab float accessibilityLabel="New chat" onPress={newChat} />}
      </View>
   );
}

function Bots({ reload }: { reload: () => void }) {
   const online = useOnline();
   const bots = online.flatMap(({ hostId, name, view }) => view.bots.map((bot) => ({ hostId, name, bot })));
   type Row = { key: string } & ({ kind: 'title'; title: string; count: number; attention: boolean } | { kind: 'bot'; hostId: string; bot: BotSummary; place?: string });
   const rows: Row[] = [];
   for (const group of ['waiting', 'working', 'idle'] as const) {
      const these = bots.filter(({ bot }) => {
         const mood = botMood(bot);
         return group === (mood === 'thinking' ? 'working' : mood === 'done' || mood === 'failed' ? 'idle' : mood);
      });
      if (!these.length) continue;
      rows.push({ kind: 'title', key: 'title:' + group, title: { waiting: 'Needs you', working: 'Working', idle: 'Idle' }[group], count: these.length, attention: group === 'waiting' });
      for (const { hostId, name, bot } of these) rows.push({ kind: 'bot', key: `bot:${hostId}:${bot.id}`, hostId, bot, place: online.length > 1 ? name : undefined });
   }
   return (
      <FlatList
         data={rows}
         renderItem={({ item }) =>
            item.kind === 'title' ? (
               <Heading list title={item.title} count={item.count} attention={item.attention} />
            ) : (
               <>
                  <BotLine hostId={item.hostId} bot={item.bot} place={item.place} />
                  <BotSessions hostId={item.hostId} bot={item.bot} />
               </>
            )
         }
         contentContainerStyle={{ paddingBottom: 16 }}
         refreshControl={<RefreshControl refreshing={false} onRefresh={reload} />}
         ListEmptyComponent={
            <Nothing online={online}>
               <Empty title="No bots yet">Create a bot in AI Workspace on your computer.</Empty>
            </Nothing>
         }
      />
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
   const reload = (asked = false) => {
      for (const id of ids) {
         refresh(id, 0);
         if (tab === 'agents') void loadActivity(id).catch(() => {});
         if (tab === 'usage') void loadUsage(id, asked);
      }
   };
   useEffect(() => reload(), [ids.join(' '), tab]);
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
            return <Bots reload={reload} />;
         default:
            return <Feed reload={reload} newChat={() => setMaking('chat')} />;
      }
   };
   return (
      <Screen
         large
         title={{ feed: 'Feed', bots: 'Bots', agents: 'Agents', usage: 'Usage', automations: 'Automations' }[tab]}
         right={
            tab === 'usage' ? (
               <IconButton name="RefreshCw" label="Refresh usage" onPress={() => reload(true)} />
            ) : (
               <IconButton name="Settings" label="Settings" onPress={() => navigate({ name: 'settings' })} />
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
         <NewChatSheet open={making === 'chat'} close={() => setMaking(undefined)} />
         <NewAutomationSheet open={making === 'automation'} close={() => setMaking(undefined)} />
      </Screen>
   );
}

// ---- Pairing. VI: Ghép đôi.

export function Pair({ code: given = '' }: { code?: string }) {
   const { colors } = useColors();
   const [permission, ask] = useCameraPermissions();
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
      <Screen center title="Pair a computer" right={<View style={{ width: 44 }} />} onBack={back}>
         <ScrollView contentContainerStyle={{ padding: 16, gap: 16 }} keyboardShouldPersistTaps="handled">
            <Section>On your computer</Section>
            <Group>
               {['Open Flowie → AI Workspace → Mobile.', 'Choose Local network or Tailscale.', 'Show the one-time QR code.'].map(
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
               <Button wide variant="primary" label="Scan QR code" onPress={() => void ask()} />
            )}
            <Section>Or paste a pairing code</Section>
            <TextInput
               accessibilityLabel="Pairing code"
               value={code}
               onChangeText={setCode}
               autoCapitalize="none"
               autoCorrect={false}
               placeholder="flowie://pair?code=…"
               placeholderTextColor={colors.muted}
               style={{
                  borderWidth: 1,
                  borderColor: problem ? STATE.failed : colors.border,
                  borderRadius: 14,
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
               label={busy ? 'Pairing…' : 'Pair computer'}
               busy={busy}
               disabled={!code.trim()}
               onPress={() => use(code)}
            />
            <Text style={{ color: colors.muted, fontSize: 13, lineHeight: 18 }}>
               Valid for 10 minutes. Never share this code. The computer can revoke access at any time.
            </Text>
            <Disclosure label="Trouble connecting?">
               <Text style={{ color: colors.text, fontSize: 15, lineHeight: 20 }}>
                  Use the same Wi-Fi or enable Tailscale. Allow Flowie through the firewall. Generate a fresh code if the previous one
                  was used or expired.
               </Text>
            </Disclosure>
         </ScrollView>
      </Screen>
   );
}

// Says that the computer cannot be reached, above everything that needs it; a tap tries again at once.
// VI: Báo không tới được máy tính, nằm trên mọi phần cần đến máy; bấm vào thì thử lại ngay.
function Connection({ hostId }: { hostId: string }) {
   const { colors } = useColors();
   const status = useStore((state) => state.status[hostId]);
   if (status === 'online') return null;
   return (
      <Pressable
         android_ripple={{ color: colors.border }}
         accessibilityRole="button"
         onPress={() => reconnect(hostId)}
         style={{
            marginHorizontal: 16,
            marginBottom: 8,
            paddingHorizontal: 14,
            paddingVertical: 12,
            borderRadius: 14,
            backgroundColor: colors.subtle,
            overflow: 'hidden',
         }}
      >
         <Text style={{ color: colors.text, fontSize: 15, lineHeight: 20 }}>
            {status === 'refused'
               ? 'This computer revoked access. Pair it again.'
               : 'Computer offline. Reconnecting automatically. Tap to retry now.'}
         </Text>
      </Pressable>
   );
}

// ---- A computer, as Orca's: what needs you, its bots and its projects with their worktrees, and a search.
// VI: ---- Một máy, như của Orca: việc cần bạn, các bot và các project kèm worktree của nó, và ô tìm kiếm.

// A bot in a list: what waits for you, else what it last said. VI: Một bot trong danh sách: việc chờ bạn, nếu không thì câu cuối của nó.
function BotLine({ hostId, bot, place }: { hostId: string; bot: BotSummary; place?: string }) {
   const mood = botMood(bot);
   const requests = botRequests(bot);
   const text = requests ? `${requests} ${requests === 1 ? 'needs' : 'need'} you` : mood === 'working' || mood === 'thinking' ? MOODS[mood][0] : bot.lastText || MOODS[mood][0];
   return (
      <LineRow
         lead={<BotPicture bot={bot} size={32} />}
         title={bot.name}
         text={place ? `${place} · ${text}` : text}
         attention={!!requests}
         dot={mood === 'working' || mood === 'thinking' || mood === 'failed' ? MOODS[mood][1] : undefined}
         age={ago(bot.lastActivityAt)}
         onPress={() => navigate({ name: 'botPage', hostId, botId: bot.id })}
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
               accessibilityLabel={`${bot.name}: ${plural(chats, 'chat')}, ${open ? 'hide' : 'show'}`}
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
                     title={plural(bot.suggestions.length, 'suggestion')}
                     onPress={() => navigate({ name: 'botPage', hostId, botId: bot.id })}
                  />
               )}
               <LineRow
                  lead={<Icon name="House" size={20} color={colors.muted} />}
                  title="Home Chat"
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
   const tabs = [chats && plural(chats, 'chat'), terminals && plural(terminals, 'terminal')].filter(Boolean).join(', ');
   const parts = [
      state === 'waiting' ? 'Needs you' : state === 'failed' ? 'Failed' : '',
      tree.pr && `PR ${tree.pr.number}${tree.pr.state === 'open' ? '' : ` ${tree.pr.state}`}`,
      tabs || 'Nothing open',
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
      project: [['', 'All projects'], ...repos.map((repo) => [repo, repo])],
      groupBy: [['project', 'Project'], ['none', 'None']],
      sortBy: [['recent', 'Recent'], ['name', 'Name']],
      projectOrder: [['computer', 'As on the computer'], ['name', 'Name'], ['recent', 'Recent']],
   } as Record<Choice, [string, string][]>;
   const label = (key: Choice) => choices[key].find(([value]) => value === options[key])?.[1] ?? options[key];
   const toggle = (key: 'sleeping' | 'defaultBranch' | 'noBranch', title: string, first?: boolean) => (
      <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 56, paddingHorizontal: 16, borderTopWidth: first ? 0 : 1, borderColor: colors.border }}>
         <Text style={{ flex: 1, fontSize: 17, color: colors.text }}>{title}</Text>
         <Switch
            accessibilityLabel={title}
            value={options[key]}
            onValueChange={(on) => change({ [key]: on })}
            trackColor={{ false: colors.border, true: colors.primary }}
            thumbColor={colors.card}
         />
      </View>
   );
   return (
      <Sheet
         title={choosing ? { project: 'Projects', groupBy: 'Group by', sortBy: 'Sort by', projectOrder: 'Project order' }[choosing] : 'Workspace options'}
         open={open}
         close={() => (choosing ? setChoosing(undefined) : close())}
         left={!choosing && <Button variant="ghost" label="Reset" onPress={() => void setSettings({ workspace: WORKSPACE_OPTIONS })} />}
         right={!choosing && <Button variant="ghost" label="Done" onPress={close} />}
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
                  <OptionRow first label="Projects" value={label('project')} onPress={() => setChoosing('project')} />
               </Group>
               <Group>
                  <OptionRow first label="Group by" value={label('groupBy')} onPress={() => setChoosing('groupBy')} />
                  <OptionRow label="Sort by" value={label('sortBy')} onPress={() => setChoosing('sortBy')} />
                  <OptionRow label="Project order" value={label('projectOrder')} onPress={() => setChoosing('projectOrder')} />
               </Group>
               <Heading title="Show" />
               <Group>
                  {toggle('sleeping', 'Sleeping', true)}
                  {toggle('defaultBranch', 'Default branch')}
                  {toggle('noBranch', 'No branch')}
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
      Alert.alert('Forget ' + hostName(host) + '?', 'This removes the pairing key. Scan a new code to reconnect.', [
         { text: 'Cancel', style: 'cancel' },
         {
            text: 'Forget',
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
               <Text style={{ color: colors.muted, fontSize: 15, lineHeight: 20, textAlign: 'center' }}>
                  {host.label ? host.name + ' · ' : ''}Paired {new Date(host.pairedAt).toLocaleDateString('en-US')}
               </Text>
               {name === undefined ? (
                  <Group>
                     <SheetRow icon={<Icon name="Pencil" color={colors.text} />} label="Rename" onPress={() => setName(hostName(host))} />
                     <SheetRow
                        icon={<Icon name="RefreshCw" color={colors.text} />}
                        label="Reconnect"
                        onPress={() => {
                           close();
                           reconnect(host.id);
                        }}
                     />
                     <SheetRow icon={<Icon name="X" color={colors.error} />} label="Forget…" ink={colors.error} onPress={remove} />
                  </Group>
               ) : (
                  <>
                     <TextInput
                        autoFocus
                        accessibilityLabel="Computer name"
                        value={name}
                        onChangeText={setName}
                        onSubmitEditing={save}
                        placeholder={host.name}
                        placeholderTextColor={colors.muted}
                        style={{ minHeight: 48, paddingHorizontal: 14, borderRadius: 14, fontSize: 16, color: colors.text, backgroundColor: colors.card }}
                     />
                     <Button wide variant="primary" label="Save" onPress={save} />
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
   const [query, setQuery] = useState('');
   const [folded, setFolded] = useState<string[]>([]);
   const [sheet, setSheet] = useState<'options' | 'chat' | 'menu'>();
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
   const repos = [...new Set((view?.worktrees ?? []).map(({ repo }) => repo))];
   const groups = arrange(
      (view?.worktrees ?? []).filter((tree) => has(tree.repo) || has(tree.name) || has(tree.branch ?? '')),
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
      | { kind: 'bot'; bot: BotSummary }
      | { kind: 'tree'; tree: OverviewWorktree }
   );
   const isOpen = (id: string) => !!words || !folded.includes(id);
   const rows: Row[] = [];
   if (needs.length) rows.push({ kind: 'title', key: 'title:needs', title: 'Needs you', count: needs.length });
   for (const need of needs) rows.push({ kind: 'need', key: 'need:' + needKey(need), need });
   if (bots.length) rows.push({ kind: 'title', key: 'bots', id: 'bots', title: 'Bots', count: bots.length });
   if (isOpen('bots')) for (const bot of bots) rows.push({ kind: 'bot', key: 'bot:' + bot.id, bot });
   for (const [repo, trees] of groups) {
      const id = 'project:' + repo;
      rows.push({ kind: 'title', key: id, id, title: repo || 'Worktrees', count: trees.length });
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
         case 'bot':
            return <HostBot hostId={hostId} bot={item.bot} />;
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
         right={<IconButton name="Ellipsis" label="Computer options" onPress={() => setSheet('menu')} />}
         subtitle={(status === 'online' && view?.machine) || statusLine(status)}
         footer={
            <SearchBar
               value={query}
               onChange={setQuery}
               placeholder="Search"
               filter={() => setSheet('options')}
               filtered={changed}
               add={() => setSheet('chat')}
               addLabel="New chat"
            />
         }
      >
         <Connection hostId={hostId} />
         <FlatList
            data={rows}
            renderItem={renderRow}
            contentContainerStyle={{ paddingBottom: 16 }}
            keyboardShouldPersistTaps="handled"
            refreshControl={<RefreshControl refreshing={false} onRefresh={() => refresh(hostId, 0)} />}
            ListEmptyComponent={
               status !== 'online' ? undefined : !view ? (
                  <Skeleton />
               ) : words || changed ? (
                  <Empty title="Nothing matches" />
               ) : (
                  <Empty title="No sessions yet">Open a worktree or create a bot in AI Workspace on your computer.</Empty>
               )
            }
         />
         <WorkspaceSheet open={sheet === 'options'} close={() => setSheet(undefined)} repos={repos} />
         <NewChatSheet open={sheet === 'chat'} close={() => setSheet(undefined)} hostId={hostId} />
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
               title={session.title || 'Chat'}
               text={MOODS[state][0]}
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
   const title = current?.label || session?.title || AGENT_NAMES[agent ?? ''] || 'Chat';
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
         subtitle={worktree ? `${worktree.branch || worktree.name} · ${worktree.repo}` : owner?.name}
         right={<TabsButton hostId={hostId} bot={owner} tree={worktree} chatId={chatId} items={owner && (() => navigate({ name: 'botPage', hostId, botId: owner.id }))} />}
      >
         <Connection hostId={hostId} />
         {from && (
            <Pressable
               android_ripple={{ color: colors.border }}
               accessibilityRole="button"
               accessibilityLabel={`Worker of ${from.coordinator}`}
               disabled={!from.chatId}
               onPress={() => openPlace(hostId, from.worktreeId ?? '', from.chatId)}
               style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, paddingHorizontal: 16, borderBottomWidth: 1, borderColor: colors.border }}
            >
               <Icon name="Bot" size={16} color={colors.muted} />
               <Text numberOfLines={1} style={{ flex: 1, color: colors.muted, fontSize: 14 }}>
                  Worker of <Text style={{ color: colors.text, fontWeight: '600' }}>{from.coordinator}</Text>
                  {from.waitsFor ? ` · Waits for ${from.waitsFor.join(', ')}` : fromPlace ? ` · ${fromPlace}` : ''}
               </Text>
               {!!from.chatId && <Icon name="ChevronRight" size={16} color={colors.muted} />}
            </Pressable>
         )}
         {chatId ? (
            <Chat key={chatId} hostId={hostId} chatId={chatId} worktreeId={worktreeId} agent={agent} draft={draft} />
         ) : (
            <Empty title="No chats in this worktree">Open a terminal from the tab list above.</Empty>
         )}
      </Screen>
   );
}

export function TerminalScreen({ hostId, ptyId, title }: { hostId: string; ptyId: string; title: string }) {
   const host = useStore((state) => state.hosts.find(({ id }) => id === hostId));
   const tree = useStore((state) => state.homes[hostId]?.worktrees.find(({ tabs }) => tabs.some((tab) => tab.ptyId === ptyId)));
   return (
      <Screen onBack={back} center title="Terminal" right={tree ? <TabsButton hostId={hostId} tree={tree} /> : <View style={{ width: 44 }} />} subtitle={`${title} · ${hostName(host)}`}>
         <Connection hostId={hostId} />
         <Terminal hostId={hostId} ptyId={ptyId} />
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
         <Screen onBack={back} center page title="Bot">
            <Empty title="Bot not found" />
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
         subtitle={`Home · ${MOODS[botMood(bot)][0]}`}
         right={
            <>
               <IconButton name="ListChecks" label={mine.length ? `Items, ${mine.length} need you` : 'Items'} count={mine.length} onPress={items} />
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
      ? 'Checking…'
      : found
        ? `Version ${found.version} is available`
        : failed
          ? 'Could not check. Try again when you are online.'
          : checkedAt
            ? `Up to date · Checked ${ago(checkedAt) === 'now' ? 'just now' : `${ago(checkedAt)} ago`}`
            : 'Not checked yet';
   return (
      <View style={{ gap: 8 }}>
         <Section>App update</Section>
         <Group>
            <View style={{ minHeight: 60, justifyContent: 'center', paddingHorizontal: 16, paddingVertical: 8 }}>
               <Text style={{ color: colors.text, fontSize: 17, lineHeight: 22 }}>Flowie AI {expo.version}</Text>
               <Text accessibilityLiveRegion="polite" style={{ color: colors.muted, fontSize: 15, lineHeight: 20 }}>
                  {state}
               </Text>
            </View>
            {found && (
               <>
                  {!!found.notes && <OptionRow label={`What's new in ${found.version}`} onPress={() => setNotes(true)} />}
                  <LinkRow label="Download update" onPress={() => download(found.url)} />
               </>
            )}
            <LinkRow label="Check for updates" disabled={checking} onPress={() => void checkUpdate(true)} />
         </Group>
         <Sheet title={`Flowie AI ${found?.version ?? ''}`} open={notes && !!found} close={() => setNotes(false)}>
            <View style={{ paddingHorizontal: 16 }}>{found && <Markdown text={found.notes} />}</View>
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
         <Text style={{ color: colors.link, fontSize: 17, lineHeight: 22 }}>{label}</Text>
      </Pressable>
   );
}

function SwitchRow({ title, hint, value, onChange, first }: { title: string; hint?: string; value: boolean; onChange: (on: boolean) => void; first?: boolean }) {
   const { colors } = useColors();
   return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingHorizontal: 16, paddingVertical: 6, borderTopWidth: first ? 0 : 1, borderColor: colors.border }}>
         <View style={{ flex: 1 }}>
            <Text style={{ color: colors.text, fontSize: 17, lineHeight: 22 }}>{title}</Text>
            {!!hint && <Text style={{ color: colors.muted, fontSize: 13, lineHeight: 18 }}>{hint}</Text>}
         </View>
         <Switch accessibilityLabel={title} value={value} onValueChange={onChange} trackColor={{ false: colors.border, true: colors.primary }} thumbColor={colors.card} />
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
         <Section>Problems</Section>
         <Group>
            <OptionRow first label="Recorded errors" value={String(all.length)} onPress={() => (all.length ? setOpen(true) : toast('No errors recorded.'))} />
         </Group>
         <Text style={{ paddingHorizontal: 4, color: colors.muted, fontSize: 13, lineHeight: 18 }}>Kept on this phone. You choose when to share them.</Text>
         <Sheet open={open} close={() => setOpen(false)} title="Recorded errors">
            <View style={{ gap: 12, paddingHorizontal: 16 }}>
               <Text style={{ color: colors.muted, fontSize: 14, lineHeight: 19 }}>This is all that is shared. Read it first: an error can quote a name or a path.</Text>
               <Text style={{ color: colors.text, fontFamily: MONO, fontSize: 11, lineHeight: 16 }}>{asText(all)}</Text>
               <Button wide variant="primary" label="Share" onPress={() => void shareErrors(all).catch(() => {})} />
               <Button
                  wide
                  variant="secondary"
                  label="Delete"
                  onPress={() => {
                     setOpen(false);
                     setAll([]);
                     void clearErrors();
                  }}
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
      <Screen onBack={back} center title="Settings" right={<View style={{ width: 44 }} />}>
         <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 8, gap: 24 }}>
            <AppUpdate />
            <View style={{ gap: 8 }}>
               <Section>Paired computers</Section>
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
                        <Text numberOfLines={1} style={{ flex: 1, color: colors.text, fontSize: 17, lineHeight: 22 }}>
                           {hostName(host)}
                        </Text>
                        <Icon name="ChevronRight" size={18} color={colors.muted} />
                     </Pressable>
                  ))}
                  <LinkRow first={!hosts.length} label="Pair a computer" onPress={() => navigate({ name: 'pair' })} />
               </Group>
            </View>
            <View style={{ gap: 8 }}>
               <Section>Security</Section>
               <Group>
                  <SwitchRow first title="Lock the app" hint="Fingerprint, face or the phone’s code" value={settings.lock.on} onChange={(on) => void turnLock(on)} />
                  {settings.lock.on && <OptionRow label="Lock after" value={LOCK_AFTER.find(([minutes]) => minutes === settings.lock.after)?.[1]} onPress={() => setAfter(true)} />}
               </Group>
               {settings.lock.on && (
                  <Text style={{ paddingHorizontal: 4, color: colors.muted, fontSize: 13, lineHeight: 18 }}>
                     Screenshots of the app are off while the lock is on. Notifications still show what an agent asks.
                  </Text>
               )}
            </View>
            <View style={{ gap: 8 }}>
               <Section>Notifications</Section>
               <Group>
                  {(
                     [
                        ['needs', 'Agent needs you', 'Permissions, questions and plans'],
                        ['done', 'Agent finished', ''],
                        ['failed', 'Turn failed', ''],
                        ['quiet', 'Quiet while I use the computer', 'Tells you 2 minutes after you leave it, if something still waits'],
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
                  {Platform.OS === 'android' && <LinkRow label="Allow in the background" onPress={() => void Linking.openSettings()} />}
               </Group>
               <Text style={{ paddingHorizontal: 4, color: colors.muted, fontSize: 13, lineHeight: 18 }}>
                  Tap a notification to open its chat. Notifications require the app to be running, even in the background.
                  {Platform.OS === 'android' && ' Newer Android versions cut its connection seconds after you leave it: under “Allow in the background”, open Battery and choose Unrestricted.'}
               </Text>
            </View>
            <View style={{ gap: 8 }}>
               <Section>Appearance</Section>
               <Segments>
                  {(
                     [
                        ['system', 'System'],
                        ['light', 'Light'],
                        ['dark', 'Dark'],
                     ] as const
                  ).map(([value, label]) => (
                     <Chip key={value} selected={settings.theme === value} onPress={() => void setSettings({ theme: value })}>
                        {label}
                     </Chip>
                  ))}
               </Segments>
            </View>
            <Problems />
         </ScrollView>
         <HostMenu hostId={menu} open={asking} close={() => setAsking(false)} />
         <Sheet open={after} close={() => setAfter(false)} title="Lock after">
            {LOCK_AFTER.map(([minutes, label]) => (
               <SheetRow
                  key={minutes}
                  icon={null}
                  label={label}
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
