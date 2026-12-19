// The phone app's screens, as the prototype on the UI Map (DTD-1688) draws them: the paired computers,
// pairing, a computer's home (what needs you, worktrees, activity, bots), a worktree's chats and
// terminals, a bot, and settings.
// VI: Các màn của app điện thoại, đúng như prototype trên UI Map (DTD-1688): các máy đã ghép đôi, ghép đôi, trang
// VI: chính của một máy (việc cần bạn, worktree, activity, bot), chat và terminal của một worktree, bot, và cài đặt.
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Alert, FlatList, Modal, Pressable, RefreshControl, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { expo } from '../app.json';
import { BotPicture, botMood, MOODS, type Mood } from './bot-picture';
import { Chat } from './chat';
import { CLOSED, needKey, type BotSummary, type NeedItem, type OverviewWorktree } from './protocol';
import {
   back,
   call,
   forget,
   getState,
   home,
   hostName,
   loadActivity,
   loadUsage,
   navigate,
   pair,
   reconnect,
   refresh,
   rename,
   replace,
   setSettings,
   useStore,
   type Route,
} from './store';
import { arrange, botRequests, chatPlace, isActive, treeState, WORKSPACE_OPTIONS, type WorkspaceOptions } from './places';
import { Agents, AutomationsTab, NewAutomationSheet, NewChatSheet, SearchBar, startChat, UsageTab } from './tabs';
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
   Segments,
   AgentIcon,
   ago,
   AGENT_NAMES,
   Button,
   Card,
   Chip,
   Dot,
   Empty,
   Disclosure,
   Screen,
   Sheet,
   SheetRow,
   Section,
   stateColor,
} from './ui';

const statusLine = (status?: string) =>
   status === 'online' ? 'Online' : status === 'connecting' ? 'Connecting…' : status === 'refused' ? 'Access revoked' : 'Offline';
const statusColor = (status?: string) =>
   status === 'online' ? STATE.done : status === 'refused' ? STATE.failed : status === 'connecting' ? STATE.working : STATE.idle;

// Opens where a chat lives (`chatPlace`): a bot's page for its Home Chat, else the worktree on that chat.
// VI: Mở nơi chứa chat (`chatPlace`): trang bot với Home Chat của bot, nếu không thì worktree ở đúng chat đó.
export function openPlace(hostId: string, worktreeId: string, chatId?: string) {
   const place = chatPlace(getState().homes[hostId]?.bots ?? [], worktreeId, chatId);
   navigate('botId' in place ? { name: 'bot', hostId, botId: place.botId } : { name: 'session', hostId, ...place });
}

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
                  style={{ flex: 1, alignItems: 'center', paddingTop: 10, paddingBottom: 8, gap: 4 }}
               >
                  <View>
                     <Icon name={icon} size={26} color={active ? colors.text : colors.muted} />
                     <View style={{ position: 'absolute', top: -6, left: 16 }}>
                        <Badge count={count} />
                     </View>
                  </View>
                  <Text numberOfLines={1} style={{ fontSize: 13, fontWeight: active ? '700' : '500', color: active ? colors.text : colors.muted }}>
                     {label}
                  </Text>
               </Pressable>
            );
         })}
      </View>
   );
}

// A bot on the Feed, as Orca's card: picture, name, what waits in orange, and its count.
// VI: Một bot trên Feed, như thẻ của Orca: ảnh, tên, việc đang chờ màu cam, và số đếm.
function BotCard({ hostId, bot, place, first }: { hostId: string; bot: BotSummary; place?: string; first: boolean }) {
   const { colors } = useColors();
   const mood = botMood(bot);
   const requests = botRequests(bot);
   return (
      <Pressable
         android_ripple={{ color: colors.border }}
         accessibilityRole="button"
         onPress={() => navigate({ name: 'botPage', hostId, botId: bot.id })}
         style={{ flexDirection: 'row', alignItems: 'center', gap: 16, padding: 18, borderTopWidth: first ? 0 : 1, borderColor: colors.border }}
      >
         <BotPicture bot={bot} size={48} />
         <View style={{ flex: 1, gap: 2 }}>
            <Text numberOfLines={1} style={{ color: colors.text, fontWeight: '600', fontSize: 18 }}>
               {bot.name}
            </Text>
            <Text numberOfLines={1} style={{ color: requests ? colors.attention : colors.muted, fontSize: 16 }}>
               {requests ? plural(requests, 'item') : `${MOODS[mood][0]} · ${ago(bot.lastActivityAt)}`}
               {place ? ` · ${place}` : ''}
            </Text>
         </View>
         <Badge count={requests} />
      </Pressable>
   );
}

// The model part of what the computer says it is, without its system ("HP ZBook … · Windows" → "HP ZBook …").
// VI: Phần model trong thông tin máy, bỏ hệ điều hành ("HP ZBook … · Windows" → "HP ZBook …").
const modelOf = (machine?: string) => machine?.split(' · ').slice(0, -1).join(' · ') ?? '';

export function Hosts({ tab = 'feed' }: { tab?: RootTab }) {
   const { colors } = useColors();
   const hosts = useStore((state) => state.hosts);
   const status = useStore((state) => state.status);
   const homes = useStore((state) => state.homes);
   const [making, setMaking] = useState<'chat' | 'automation'>();
   const online = hosts.filter((host) => status[host.id] === 'online');
   const reload = (asked = false) => {
      for (const { id } of online) {
         refresh(id, 0);
         if (tab === 'agents') void loadActivity(id).catch(() => {});
         if (tab === 'usage') void loadUsage(id, asked);
      }
   };
   useEffect(() => reload(), [online.map(({ id }) => id).join(' '), tab]);
   // Every computer online, with its home once it came; the computer's name shows only when there are two.
   // VI: Mọi máy đang online, kèm trang chính khi đã về; tên máy chỉ hiện khi có từ hai máy.
   const views = online.flatMap((host) => {
      const view = homes[host.id];
      return view ? [{ host, view }] : [];
   });
   const placeOf = (hostId: string) => (online.length > 1 ? hostName(hosts.find(({ id }) => id === hostId)) : undefined);
   const bots = views.flatMap(({ host, view }) => view.bots.map((bot) => ({ host, bot })));
   const botCount = bots.reduce((sum, { bot }) => sum + botRequests(bot), 0);
   const needCount = views.reduce((sum, { view }) => sum + view.needs.filter((need) => need.kind !== 'bot').length, 0);

   type Row = { key: string } & ({ kind: 'section'; title: string; count: number } | { kind: 'bot'; hostId: string; bot: BotSummary });
   const rows: Row[] = [];
   if (tab === 'bots') {
      for (const group of ['waiting', 'working', 'idle'] as const) {
         const these = bots.filter(({ bot }) => {
            const mood = botMood(bot);
            return group === (mood === 'thinking' ? 'working' : mood === 'done' || mood === 'failed' ? 'idle' : mood);
         });
         if (!these.length) continue;
         rows.push({ kind: 'section', key: 'title:' + group, title: { waiting: 'Needs you', working: 'Working', idle: 'Idle' }[group], count: these.length });
         for (const { host, bot } of these) rows.push({ kind: 'bot', key: `bot:${host.id}:${bot.id}`, hostId: host.id, bot });
      }
   }

   const feed = () => (
      <ScrollView
         contentContainerStyle={{ padding: 16, paddingTop: 4, gap: 10, paddingBottom: 96 }}
         refreshControl={<RefreshControl refreshing={false} onRefresh={() => reload()} />}
      >
         {!!bots.length && (
            <>
               <Heading title="Bots" count={bots.length} />
               <Group>
                  {bots.map(({ host, bot }, index) => (
                     <BotCard key={host.id + ':' + bot.id} hostId={host.id} bot={bot} place={placeOf(host.id)} first={!index} />
                  ))}
               </Group>
               <View style={{ height: 8 }} />
            </>
         )}
         <Heading title="Computers" />
         <Group>
            {hosts.map((host, index) => {
               const view = homes[host.id];
               const on = status[host.id] === 'online';
               const model = modelOf(view?.machine);
               return (
                  <Pressable
                     android_ripple={{ color: colors.border }}
                     key={host.id}
                     accessibilityRole="button"
                     onPress={() => navigate({ name: 'host', hostId: host.id })}
                     style={{ flexDirection: 'row', alignItems: 'center', gap: 18, paddingLeft: 24 }}
                  >
                     <Dot color={statusColor(status[host.id])} size={11} />
                     {/* The line between rows starts at the text, as Orca's. VI: Đường kẻ giữa các dòng bắt đầu từ phần chữ, như Orca. */}
                     <View
                        style={{
                           flex: 1,
                           flexDirection: 'row',
                           alignItems: 'center',
                           gap: 8,
                           paddingVertical: 16,
                           paddingRight: 16,
                           borderTopWidth: index ? 1 : 0,
                           borderColor: colors.border,
                        }}
                     >
                        <View style={{ flex: 1, gap: 2 }}>
                           <Text numberOfLines={1} style={{ fontSize: 18, fontWeight: '600', color: colors.text }}>
                              {hostName(host)}
                           </Text>
                           <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 15.5 }}>
                              {on && view ? (
                                 <>
                                    {plural(view.worktrees.length, 'workspace')} · {view.worktrees.filter(isActive).length} active
                                    {!!view.needs.length && <Text style={{ color: colors.attention }}> · {view.needs.length} pending</Text>}
                                    {model ? ` · ${model}` : ''}
                                 </>
                              ) : (
                                 statusLine(status[host.id]) + (!on && host.lastSeen ? ' · Last seen ' + ago(host.lastSeen) : '')
                              )}
                           </Text>
                        </View>
                        <Icon name="ChevronRight" color={colors.muted} />
                     </View>
                  </Pressable>
               );
            })}
            <Pressable
               android_ripple={{ color: colors.border }}
               accessibilityRole="button"
               onPress={() => navigate({ name: 'pair' })}
               style={{ flexDirection: 'row', alignItems: 'center', gap: 18, paddingLeft: 20 }}
            >
               <Icon name="Plus" size={22} color={colors.link} />
               <View style={{ flex: 1, paddingVertical: 16, borderTopWidth: hosts.length ? 1 : 0, borderColor: colors.border }}>
                  <Text style={{ fontSize: 18, color: colors.link }}>Pair a computer</Text>
               </View>
            </Pressable>
         </Group>
         {!hosts.length && (
            <Text style={{ color: colors.muted, fontSize: 13 }}>
               Open Flowie → AI Workspace → Mobile on your computer to show the QR code. End-to-end encrypted: only paired devices can connect.
            </Text>
         )}
      </ScrollView>
   );
   const body = () => {
      switch (tab) {
         case 'feed':
            return (
               <View style={{ flex: 1 }}>
                  {feed()}
                  {!!bots.length && <Fab float accessibilityLabel="New chat" onPress={() => setMaking('chat')} />}
               </View>
            );
         case 'agents':
            return <Agents newChat={() => setMaking('chat')} />;
         case 'usage':
            return <UsageTab />;
         case 'automations':
            return <AutomationsTab add={() => setMaking('automation')} />;
         default:
            return (
               <FlatList
                  key={tab}
                  data={rows}
                  renderItem={({ item }) =>
                     item.kind === 'section' ? (
                        <Heading title={item.title} count={item.count} />
                     ) : (
                        <Group>
                           <BotRow hostId={item.hostId} bot={item.bot} place={placeOf(item.hostId)} first />
                        </Group>
                     )
                  }
                  contentContainerStyle={{ padding: 16, paddingTop: 4, gap: 10 }}
                  refreshControl={<RefreshControl refreshing={false} onRefresh={() => reload()} />}
                  ListEmptyComponent={
                     !online.length ? (
                        <Empty title="No computer online">Open Flowie on your computer, or pair one from the Feed.</Empty>
                     ) : views.length ? (
                        <Empty title="No bots yet">Create a bot in AI Workspace on your computer.</Empty>
                     ) : (
                        <Empty title="Loading…" />
                     )
                  }
               />
            );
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
         footer={<RootTabs tab={tab} bots={botCount} needs={needCount} />}
      >
         {body()}
         <NewChatSheet open={making === 'chat'} close={() => setMaking(undefined)} />
         <NewAutomationSheet open={making === 'automation'} close={() => setMaking(undefined)} />
      </Screen>
   );
}

// ---- Pairing. VI: Ghép đôi.

export function Pair() {
   const { colors } = useColors();
   const [permission, ask] = useCameraPermissions();
   const [code, setCode] = useState('');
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
      <Screen title="Pair computer" subtitle="Secure connection" onBack={back}>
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
                        <Text style={{ color: colors.muted }}>{index + 1}</Text>
                        <Text style={{ flex: 1, fontWeight: '500', color: colors.text }}>{step}</Text>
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
               <Button variant="primary" label="Scan QR code" onPress={() => void ask()} />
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
                  borderRadius: 8,
                  paddingHorizontal: 11,
                  minHeight: 48,
                  backgroundColor: colors.subtle,
                  color: colors.text,
               }}
            />
            {!!problem && <Text style={{ color: colors.error, fontSize: 13 }}>{problem}</Text>}
            <Button
               variant="primary"
               label={busy ? 'Pairing…' : 'Pair computer'}
               busy={busy}
               disabled={!code.trim()}
               onPress={() => use(code)}
            />
            <Text style={{ color: colors.muted, fontSize: 12 }}>
               Valid for 10 minutes. Never share this code. The computer can revoke access at any time.
            </Text>
            <Disclosure label="Trouble connecting?">
               <Text style={{ color: colors.text }}>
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
            margin: 12,
            padding: 12,
            borderRadius: 10,
            borderWidth: 1,
            borderColor: colors.border,
            backgroundColor: colors.card,
            overflow: 'hidden',
         }}
      >
         <Text style={{ color: colors.text, fontSize: 13 }}>
            {status === 'refused'
               ? 'This computer revoked access. Pair it again.'
               : 'Computer offline. Reconnecting automatically. Tap to retry now.'}
         </Text>
      </Pressable>
   );
}

// ---- A computer, as Orca's: what needs you, its bots and its projects with their worktrees, and a search.
// VI: ---- Một máy, như của Orca: việc cần bạn, các bot và các project kèm worktree của nó, và ô tìm kiếm.

// One thing that needs the person, answered where it is. VI: Một việc cần người dùng, trả lời ngay tại chỗ.
// `place` names the computer when a list holds several, so a permission is never given on the wrong one.
// VI: `place` ghi tên máy khi danh sách có nhiều máy, để không cấp quyền nhầm máy.
export function NeedCard({ hostId, need, place }: { hostId: string; need: NeedItem; place?: string }) {
   const where = place ? `${place} · ` : '';
   const { colors } = useColors();
   const bot = useStore((state) => (need.kind === 'bot' ? state.homes[hostId]?.bots.find((b) => b.id === need.botId) : undefined));
   const [busy, setBusy] = useState(false);
   const act = (job: Promise<unknown>) => {
      setBusy(true);
      void job
         .then(
            () => refresh(hostId, 0),
            // A request answered elsewhere leaves the list on the next refresh, without an alert.
            // VI: Yêu cầu đã trả lời nơi khác rời danh sách ở lần làm mới sau, không báo lỗi.
            (cause: Error) => (cause.message === CLOSED ? refresh(hostId, 0) : Alert.alert('Could not send', cause.message))
         )
         .finally(() => setBusy(false));
   };
   if (need.kind === 'approval') {
      return (
         <Card accent={STATE.needs}>
            <Text style={{ color: colors.muted, fontSize: 12 }}>
               {where}
               {AGENT_NAMES[need.agent] ?? need.agent} · {need.worktree}
            </Text>
            <Text style={{ color: colors.text, fontWeight: '600' }}>
               {need.tool === 'Bash'
                  ? 'Run this command?'
                  : need.tool === 'ExitPlanMode'
                    ? 'Review plan'
                    : need.tool === 'AskUserQuestion'
                      ? 'Agent question'
                      : `Use ${need.tool}?`}
            </Text>
            {!!need.detail && (
               <Text
                  numberOfLines={3}
                  style={{
                     fontFamily: MONO,
                     fontSize: 12,
                     color: colors.text,
                     backgroundColor: colors.card,
                     borderRadius: 8,
                     padding: 8,
                  }}
               >
                  {need.detail}
               </Text>
            )}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
               {need.tool !== 'AskUserQuestion' && need.tool !== 'ExitPlanMode' && (
                  <>
                     <Button
                        small
                        variant="primary"
                        label="Allow"
                        accessibilityLabel={`Allow, ${where}${need.worktree}`}
                        disabled={busy}
                        onPress={() => act(call(hostId, 'chat.answer', need.chatId, need.approvalId, { decision: 'allow' }))}
                     />
                     <Button
                        small
                        label="Deny"
                        accessibilityLabel={`Deny, ${where}${need.worktree}`}
                        disabled={busy}
                        onPress={() => act(call(hostId, 'chat.answer', need.chatId, need.approvalId, { decision: 'deny' }))}
                     />
                  </>
               )}
               <View style={{ flex: 1 }} />
               <Button small variant="ghost" label="Open chat" onPress={() => openPlace(hostId, need.worktreeId, need.chatId)} />
            </View>
         </Card>
      );
   }
   // A terminal agent is answered in its terminal. VI: Agent trong terminal được trả lời ngay trong terminal.
   if (need.kind === 'terminal') {
      return (
         <Card accent={STATE.needs}>
            <Text style={{ color: colors.muted, fontSize: 12 }}>
               {where}
               {AGENT_NAMES[need.agent] ?? need.agent} · {need.worktree} · Terminal
            </Text>
            <Text style={{ color: colors.text, fontWeight: '600' }}>Terminal agent needs approval</Text>
            {!!need.detail && (
               <Text
                  numberOfLines={3}
                  style={{
                     fontFamily: MONO,
                     fontSize: 12,
                     color: colors.text,
                     backgroundColor: colors.card,
                     borderRadius: 8,
                     padding: 8,
                  }}
               >
                  {need.detail}
               </Text>
            )}
            <View style={{ flexDirection: 'row', gap: 8 }}>
               <View style={{ flex: 1 }} />
               <Button
                  small
                  variant="primary"
                  label="Open terminal"
                  onPress={() => navigate({ name: 'terminal', hostId, ptyId: need.ptyId, title: need.worktree })}
               />
            </View>
         </Card>
      );
   }
   return (
      <Card accent={STATE.needs}>
         <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            {bot && <BotPicture bot={bot} size={36} under={colors.wash} />}
            <Text style={{ flex: 1, color: colors.attention, fontWeight: '600' }}>
               {`${where}${need.bot} · `}#{need.number} {need.title}
            </Text>
            <Button small label="Open bot" onPress={() => navigate({ name: 'botPage', hostId, botId: need.botId })} />
         </View>
         <Text style={{ color: colors.text, fontWeight: '600' }}>
            {(need.questions ?? 1) > 1 ? `${(need.question ?? 0) + 1}/${need.questions} · ` : ''}
            {need.ask}
         </Text>
         <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {need.options.map((option, index) => (
               <Button
                  key={option}
                  small
                  variant={need.recommended === index + 1 ? 'primary' : 'outline'}
                  label={option}
                  accessibilityLabel={`${option}, ${where}${need.bot}`}
                  disabled={busy}
                  onPress={() => act(call(hostId, 'bots.answer', need.botId, need.number, option, need.question, need.version))}
               />
            ))}
         </View>
      </Card>
   );
}

// A bot on its computer: what waits for you, its suggestions and chats; the chevron shows the Home Chat and the
// chats under it, a tap anywhere else opens the bot.
// VI: Một bot trên máy của nó: việc chờ bạn, gợi ý và số chat; mũi tên hiện Home Chat và các chat bên dưới, bấm chỗ
// VI: khác thì mở bot.
function HostBot({ hostId, bot }: { hostId: string; bot: BotSummary }) {
   const { colors } = useColors();
   const [open, setOpen] = useState(false);
   const mood = botMood(bot);
   const requests = botRequests(bot);
   const chats = 1 + (bot.sessions ?? []).length;
   return (
      <View>
         <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Pressable
               android_ripple={{ color: colors.border }}
               accessibilityRole="button"
               onPress={() => navigate({ name: 'botPage', hostId, botId: bot.id })}
               style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 16, paddingVertical: 10 }}
            >
               <BotPicture bot={bot} size={48} />
               <View style={{ flex: 1, gap: 2 }}>
                  <Text numberOfLines={1} style={{ color: colors.text, fontWeight: '600', fontSize: 18 }}>
                     {bot.name}
                  </Text>
                  <Text numberOfLines={1} style={{ color: requests ? colors.attention : colors.muted, fontSize: 16 }}>
                     {requests ? `${requests} needs you` : `${MOODS[mood][0]} · ${ago(bot.lastActivityAt)}`}
                  </Text>
               </View>
               {!!bot.suggestions.length && (
                  <View
                     accessible
                     accessibilityLabel={plural(bot.suggestions.length, 'suggestion')}
                     style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}
                  >
                     <Icon name="Lightbulb" size={18} color={colors.muted} />
                     <Text style={{ color: colors.muted, fontSize: 16 }}>{bot.suggestions.length}</Text>
                  </View>
               )}
            </Pressable>
            <Pressable
               accessibilityRole="button"
               accessibilityLabel={`${bot.name}: ${plural(chats, 'chat')}, ${open ? 'hide' : 'show'}`}
               accessibilityState={{ expanded: open }}
               onPress={() => setOpen(!open)}
               style={({ pressed }) => ({
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 4,
                  minHeight: 48,
                  minWidth: 56,
                  justifyContent: 'flex-end',
                  opacity: pressed ? 0.6 : 1,
               })}
            >
               <Text style={{ color: colors.muted, fontSize: 16 }}>{chats}</Text>
               <Icon name={open ? 'ChevronDown' : 'ChevronRight'} color={colors.muted} />
            </Pressable>
         </View>
         {open && (
            <>
               <Pressable
                  android_ripple={{ color: colors.border }}
                  accessibilityRole="button"
                  accessibilityLabel={`Home Chat of ${bot.name}, ${ago(bot.lastActivityAt)}`}
                  onPress={() => navigate({ name: 'bot', hostId, botId: bot.id })}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 52, paddingLeft: 12, paddingRight: 8 }}
               >
                  <Icon name="House" size={22} color={colors.muted} />
                  <Text style={{ flex: 1, color: colors.text, fontSize: 17, fontWeight: '500' }}>Home Chat</Text>
                  <Text style={{ color: colors.muted, fontSize: 15 }}>{ago(bot.lastActivityAt)}</Text>
               </Pressable>
               <BotSessions hostId={hostId} bot={bot} />
            </>
         )}
      </View>
   );
}

// A project folder with how many worktrees it has; it opens and closes its worktrees below it.
// VI: Một thư mục project kèm số worktree; bấm để mở hoặc đóng các worktree bên dưới.
function ProjectHead({ repo, count, open, toggle }: { repo: string; count: number; open: boolean; toggle: () => void }) {
   const { colors } = useColors();
   return (
      <Pressable
         android_ripple={{ color: colors.border }}
         accessibilityRole="button"
         accessibilityLabel={`${repo}, ${plural(count, 'worktree')}`}
         accessibilityState={{ expanded: open }}
         onPress={toggle}
         style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56 }}
      >
         <Icon name="Folder" size={22} color={colors.muted} />
         <Text numberOfLines={1} style={{ flexShrink: 1, color: colors.text, fontSize: 17, fontWeight: '600' }}>
            {repo}
         </Text>
         <Text style={{ flex: 1, color: colors.muted, fontSize: 17 }}>{count}</Text>
         <Icon name={open ? 'ChevronDown' : 'ChevronRight'} color={colors.muted} />
      </Pressable>
   );
}

// Orca's pull request chip beside a branch: the PR mark and its number, purple while open.
// VI: Chip pull request của Orca cạnh nhánh: dấu PR và số của nó, màu tím khi đang mở.
const PR_COLORS = { open: '#8250df', draft: '#6e7781', merged: '#8250df', closed: '#cf222e' };
function PullChip({ pr }: { pr: NonNullable<OverviewWorktree['pr']> }) {
   const { colors } = useColors();
   return (
      <View
         accessible
         accessibilityLabel={`Pull request ${pr.number}, ${pr.state}`}
         style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, backgroundColor: colors.subtle }}
      >
         <Icon name="GitPullRequest" size={14} color={PR_COLORS[pr.state]} />
         <Text style={{ color: PR_COLORS[pr.state], fontSize: 14 }}>#{pr.number}</Text>
      </View>
   );
}

// A worktree with the dot of its most urgent tab, its branch (the folder on an older desktop) and its pull
// request. A lone terminal opens itself, a lone chat its chat, more tabs the worktree at its first chat.
// VI: Một worktree kèm chấm của tab cấp bách nhất, nhánh của nó (thư mục với desktop cũ) và pull request. Chỉ có
// VI: một terminal thì mở terminal, một chat thì mở chat đó, nhiều tab thì mở worktree ở chat đầu.
function TreeRow({ hostId, tree }: { hostId: string; tree: OverviewWorktree }) {
   const { colors } = useColors();
   const state = treeState(tree);
   const note = state === 'waiting' ? 'Needs you' : state === 'failed' ? 'Failed' : '';
   const show = () => {
      const [only, ...more] = tree.tabs;
      if (only && !more.length && only.kind === 'terminal' && only.ptyId) {
         return navigate({ name: 'terminal', hostId, ptyId: only.ptyId, title: tree.name });
      }
      navigate({ name: 'session', hostId, worktreeId: tree.id, tabId: more.length ? undefined : only?.chatId });
   };
   return (
      <Pressable
         android_ripple={{ color: colors.border }}
         accessibilityRole="button"
         accessibilityLabel={`${tree.branch || tree.name}, ${note || state}`}
         onPress={show}
         style={{ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 52, paddingLeft: 10 }}
      >
         <Dot color={stateColor(state)} size={11} />
         <Text numberOfLines={1} style={{ flexShrink: 1, color: colors.text, fontSize: 17, fontWeight: '600' }}>
            {tree.branch || tree.name}
         </Text>
         {tree.pr && <PullChip pr={tree.pr} />}
         <Text style={{ flex: 1, color: state === 'waiting' ? colors.attention : colors.error, fontSize: 13 }}>{note}</Text>
      </Pressable>
   );
}

// Orca's Workspace options: which project, how worktrees group and sort, and which show. Kept on the phone for
// every computer; Reset puts them back.
// VI: Workspace options của Orca: project nào, worktree nhóm và sắp xếp ra sao, và cái nào hiện. Lưu trên điện thoại
// VI: cho mọi máy; Reset đưa về mặc định.
function WorkspaceSheet({ open, close, repos }: { open: boolean; close: () => void; repos: string[] }) {
   const { colors } = useColors();
   const options = useStore((state) => state.settings.workspace);
   const [choosing, setChoosing] = useState<'project' | 'groupBy' | 'sortBy'>();
   const change = (part: Partial<WorkspaceOptions>) => void setSettings({ workspace: { ...options, ...part } });
   const choices = {
      project: [['', 'All projects'], ...repos.map((repo) => [repo, repo])],
      groupBy: [['project', 'Project'], ['none', 'None']],
      sortBy: [['recent', 'Recent'], ['name', 'Name']],
   } as Record<'project' | 'groupBy' | 'sortBy', [string, string][]>;
   const label = (key: 'project' | 'groupBy' | 'sortBy') => choices[key].find(([value]) => value === options[key])?.[1] ?? options[key];
   const toggle = (key: 'sleeping' | 'defaultBranch', title: string, first?: boolean) => (
      <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 56, paddingHorizontal: 16, borderTopWidth: first ? 0 : 1, borderColor: colors.border }}>
         <Text style={{ flex: 1, fontSize: 16, color: colors.text }}>{title}</Text>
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
         title={choosing ? { project: 'Projects', groupBy: 'Group by', sortBy: 'Sort by' }[choosing] : 'Workspace options'}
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
               </Group>
               <Heading title="Show" />
               <Group>
                  {toggle('sleeping', 'Sleeping', true)}
                  {toggle('defaultBranch', 'Default branch')}
               </Group>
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
   const [botsOpen, setBotsOpen] = useState(true);
   const [opened, setOpened] = useState<string[]>([]);
   const [sheet, setSheet] = useState<'options' | 'chat'>();
   useEffect(() => {
      if (status === 'online') refresh(hostId, 0);
   }, [status]);
   if (!host) return null;
   // The search keeps bots, projects and worktrees whose name or branch has the words; a matching project keeps
   // all its worktrees, and while searching every project is open. The options choose and order the rest.
   // VI: Ô tìm giữ bot, project và worktree có tên hoặc nhánh chứa chữ đã gõ; project khớp thì giữ mọi worktree của nó,
   // VI: và khi đang tìm thì mọi project đều mở. Tuỳ chọn quyết định và sắp xếp phần còn lại.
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
      | { kind: 'title'; title: string; count: number }
      | { kind: 'need'; need: NeedItem }
      | { kind: 'bots' }
      | { kind: 'bot'; bot: BotSummary }
      | { kind: 'gap' }
      | { kind: 'project'; repo: string; count: number; open: boolean }
      | { kind: 'tree'; tree: OverviewWorktree }
   );
   const rows: Row[] = [];
   if (needs.length) rows.push({ kind: 'title', key: 'title:needs', title: 'Needs you', count: needs.length });
   for (const need of needs) rows.push({ kind: 'need', key: 'need:' + needKey(need), need });
   if (bots.length) rows.push({ kind: 'bots', key: 'bots' });
   if (botsOpen) for (const bot of bots) rows.push({ kind: 'bot', key: 'bot:' + bot.id, bot });
   if (groups.length && rows.length) rows.push({ kind: 'gap', key: 'gap' });
   for (const [repo, trees] of groups) {
      const open = !repo || !!words || opened.includes(repo);
      if (repo) rows.push({ kind: 'project', key: 'project:' + repo, repo, count: trees.length, open });
      if (open) for (const tree of trees) rows.push({ kind: 'tree', key: 'tree:' + tree.id, tree });
   }
   const renderRow = ({ item }: { item: Row }) => {
      switch (item.kind) {
         case 'title':
            return <Heading title={item.title} count={item.count} />;
         case 'need':
            return <NeedCard hostId={hostId} need={item.need} />;
         case 'bots':
            return (
               <Heading
                  title="Bots"
                  count={bots.length}
                  right={
                     <>
                        <IconButton name="Plus" label="New chat with a bot" onPress={() => setSheet('chat')} />
                        <IconButton
                           name={botsOpen ? 'ChevronDown' : 'ChevronRight'}
                           label={botsOpen ? 'Hide bots' : 'Show bots'}
                           onPress={() => setBotsOpen(!botsOpen)}
                        />
                     </>
                  }
               />
            );
         case 'bot':
            return <HostBot hostId={hostId} bot={item.bot} />;
         case 'gap':
            return <View style={{ height: 16 }} />;
         case 'project':
            return (
               <ProjectHead
                  repo={item.repo}
                  count={item.count}
                  open={item.open}
                  toggle={() => setOpened(opened.includes(item.repo) ? opened.filter((one) => one !== item.repo) : [...opened, item.repo])}
               />
            );
         case 'tree':
            return <TreeRow hostId={hostId} tree={item.tree} />;
      }
   };
   return (
      <Screen
         onBack={back}
         large
         title={hostName(host)}
         right={<IconButton name="Ellipsis" label="Settings" round onPress={() => navigate({ name: 'settings' })} />}
         subtitle={
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
               <Dot color={statusColor(status)} size={10} />
               <Text numberOfLines={2} style={{ flex: 1, color: colors.muted, fontSize: 16 }}>
                  {status !== 'online'
                     ? statusLine(status)
                     : view?.machine ?? (view ? `${statusLine(status)} · ${plural(view.sessions, 'session')}` : statusLine(status))}
               </Text>
            </View>
         }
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
            contentContainerStyle={{ padding: 16, paddingTop: 16, gap: 2 }}
            keyboardShouldPersistTaps="handled"
            refreshControl={<RefreshControl refreshing={false} onRefresh={() => refresh(hostId, 0)} />}
            ListEmptyComponent={
               status !== 'online' ? undefined : !view ? (
                  <Empty title="Loading…" />
               ) : words || changed ? (
                  <Empty title="Nothing matches" />
               ) : (
                  <Empty title="No sessions yet">Open a worktree or create a bot in AI Workspace on your computer.</Empty>
               )
            }
         />
         <WorkspaceSheet open={sheet === 'options'} close={() => setSheet(undefined)} repos={repos} />
         <NewChatSheet open={sheet === 'chat'} close={() => setSheet(undefined)} hostId={hostId} />
      </Screen>
   );
}

// The chats a bot started and the workers they started, as Desktop's sidebar lists them; each opens its chat.
// VI: Các chat của bot và worker chúng mở, như sidebar Desktop liệt kê; bấm mở đúng chat đó.
function BotSessions({ hostId, bot }: { hostId: string; bot: BotSummary }) {
   const { colors } = useColors();
   return (
      <>
         {(bot.sessions ?? []).map((session) => {
            const state = session.state in MOODS ? (session.state as Mood) : 'idle';
            return (
               <Pressable
                  key={session.chatId}
                  android_ripple={{ color: colors.border }}
                  accessibilityRole="button"
                  onPress={() => navigate({ name: 'session', hostId, worktreeId: session.worktreeId, tabId: session.chatId })}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, paddingRight: 12, paddingLeft: session.worker ? 64 : 48 }}
               >
                  <Dot color={MOODS[state][1]} size={10} />
                  <AgentIcon agent={session.agent} size={22} />
                  <Text numberOfLines={1} style={{ flex: 1, color: colors.text, fontSize: 16, fontWeight: '500' }}>
                     {session.title || 'Chat'}
                  </Text>
                  <Text style={{ color: state === 'waiting' ? colors.attention : colors.muted, fontSize: 13 }}>
                     {MOODS[state][0]} · {ago(session.at)}
                  </Text>
               </Pressable>
            );
         })}
      </>
   );
}

function BotRow({ hostId, bot, first, place }: { hostId: string; bot: BotSummary; first: boolean; place?: string }) {
   const { colors } = useColors();
   const mood = botMood(bot);
   const requests = botRequests(bot);
   return (
      <>
         <Pressable
            android_ripple={{ color: colors.border }}
            accessibilityRole="button"
            onPress={() => navigate({ name: 'botPage', hostId, botId: bot.id })}
            style={{
               flexDirection: 'row',
               alignItems: 'center',
               gap: 12,
               padding: 12,
               borderTopWidth: first ? 0 : 1,
               borderColor: colors.border,
            }}
         >
            <BotPicture bot={bot} />
            <View style={{ flex: 1, gap: 4 }}>
               <Text style={{ color: colors.text, fontWeight: '600', fontSize: 15 }}>{bot.name}</Text>
               <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Dot color={MOODS[mood][1]} />
                  <Text style={{ flex: 1, color: mood === 'waiting' ? colors.attention : colors.muted, fontSize: 13 }}>
                     {mood === 'waiting' ? 'Waiting' : MOODS[mood][0]} · {requests} {requests === 1 ? 'request' : 'requests'} ·{' '}
                     {ago(bot.lastActivityAt)}
                     {place ? ` · ${place}` : ''}
                  </Text>
               </View>
               {!!bot.lastText && (
                  <Text numberOfLines={2} style={{ color: colors.muted, fontSize: 12 }}>
                     {bot.lastText}
                  </Text>
               )}
            </View>
            <Icon name="ChevronRight" color={colors.muted} />
         </Pressable>
         <BotSessions hostId={hostId} bot={bot} />
      </>
   );
}

// ---- A worktree: its chats and terminals. VI: Một worktree: các chat và terminal của nó.

// The round button with the number of a place's tabs, as Orca's chat headers have it.
// VI: Nút tròn ghi số tab của một nơi, như header chat của Orca.
function TabCount({ count, label, onPress }: { count: number; label: string; onPress: () => void }) {
   const { colors } = useColors();
   return (
      <Pressable
         accessibilityRole="button"
         accessibilityLabel={label}
         onPress={onPress}
         style={({ pressed }) => ({
            width: 48,
            height: 48,
            borderRadius: 24,
            borderWidth: 1,
            borderColor: colors.border,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: colors.card,
            opacity: pressed ? 0.7 : 1,
         })}
      >
         <View
            style={{
               minWidth: 22,
               height: 22,
               paddingHorizontal: 4,
               borderRadius: 6,
               borderWidth: 1.8,
               borderColor: colors.text,
               alignItems: 'center',
               justifyContent: 'center',
            }}
         >
            <Text style={{ color: colors.text, fontSize: 12, fontWeight: '700' }}>{count}</Text>
         </View>
      </Pressable>
   );
}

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
   const [chosen, setChosen] = useState(tabId);
   const [listing, setListing] = useState(false);
   // A chat opened from Activity may have no tab any more: it still opens, not the first tab in its place.
   // VI: Chat mở từ Activity có thể không còn tab: vẫn mở đúng chat đó, không thay bằng tab đầu tiên.
   const current = chosen ? chats.find(({ chatId }) => chatId === chosen) : chats[0];
   const chatId = current?.chatId ?? chosen;
   const session = (bots ?? []).flatMap((bot) => bot.sessions ?? []).find((one) => one.chatId === chatId);
   // A bot's chat not listed yet (one just started from the phone) runs with its bot's agent.
   // VI: Chat của bot chưa có trong danh sách (vừa mở từ điện thoại) chạy bằng agent của bot.
   const owner = (bots ?? []).find(({ folder }) => worktreeId === 'bot::' + folder);
   const agent = current?.agent ?? session?.agent ?? owner?.agent;
   const title = current?.label || session?.title || AGENT_NAMES[agent ?? ''] || 'Chat';
   return (
      <Screen
         onBack={back}
         center
         title={
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
               <AgentIcon agent={agent} size={18} />
               <Text numberOfLines={1} style={[styles.title, { flexShrink: 1, color: colors.text }]}>
                  {title}
               </Text>
            </View>
         }
         subtitle={worktree ? worktree.branch || worktree.name : undefined}
         right={!!tabs.length && <TabCount count={tabs.length} label={`${tabs.length} tabs in ${worktree?.name ?? 'this worktree'}`} onPress={() => setListing(true)} />}
      >
         <Connection hostId={hostId} />
         {chatId ? (
            <Chat key={chatId} hostId={hostId} chatId={chatId} worktreeId={worktreeId} agent={agent} draft={draft} />
         ) : (
            <Empty title="No chats in this worktree">Open a terminal from the tab list above.</Empty>
         )}
         <Sheet title={worktree?.branch || worktree?.name || 'Tabs'} open={listing} close={() => setListing(false)}>
            {tabs.map((tab) => (
               <SheetRow
                  key={tab.id}
                  icon={tab.kind === 'chat' ? <AgentIcon agent={tab.agent} /> : <Icon name="Terminal" color={colors.muted} />}
                  label={tab.kind === 'chat' ? tab.label || AGENT_NAMES[tab.agent ?? ''] || 'Chat' : tab.label || 'Terminal'}
                  about={tab.status}
                  checked={tab.kind === 'chat' ? tab.chatId === chatId : undefined}
                  onPress={() => {
                     setListing(false);
                     if (tab.kind === 'terminal' && tab.ptyId) navigate({ name: 'terminal', hostId, ptyId: tab.ptyId, title: worktree?.name ?? 'Terminal' });
                     else setChosen(tab.chatId);
                  }}
               />
            ))}
         </Sheet>
      </Screen>
   );
}

export function TerminalScreen({ hostId, ptyId, title }: { hostId: string; ptyId: string; title: string }) {
   const host = useStore((state) => state.hosts.find(({ id }) => id === hostId));
   return (
      <Screen onBack={back} center title="Terminal" subtitle={`${title} · ${hostName(host)}`}>
         <Connection hostId={hostId} />
         <Terminal hostId={hostId} ptyId={ptyId} />
      </Screen>
   );
}

// ---- A bot. VI: Một bot.

export function Bot({ hostId, botId, draft }: { hostId: string; botId: string; draft?: string }) {
   const { colors } = useColors();
   const insets = useSafeAreaInsets();
   const bot = useStore((state) => state.homes[hostId]?.bots.find(({ id }) => id === botId));
   const needs = useStore((state) => state.homes[hostId]?.needs);
   const online = useStore((state) => state.status[hostId] === 'online');
   const [drawer, setDrawer] = useState(false);
   if (!bot) {
      return (
         <Screen onBack={back} title="Bot">
            <Empty title="Bot not found" />
         </Screen>
      );
   }
   const mine = (needs ?? []).filter((need) => need.kind === 'bot' && need.botId === botId);
   const chats = 1 + (bot.sessions ?? []).length;
   const items = () => navigate({ name: 'botPage', hostId, botId });
   // As Orca's chat header: "Home" in the middle with the bot and its state under it; on the right the bot's
   // Items with what needs you counted, and its tabs.
   // VI: Như header chat của Orca: "Home" ở giữa, tên bot và trạng thái bên dưới; bên phải là Items của bot kèm số
   // VI: việc cần bạn, và các tab của nó.
   return (
      <Screen
         onBack={back}
         center
         title="Home"
         subtitle={`${bot.name} · ${MOODS[botMood(bot)][0]}`}
         right={
            <>
               <IconButton name="ListChecks" label={mine.length ? `Items, ${mine.length} need you` : 'Items'} round count={mine.length} onPress={items} />
               <TabCount count={chats} label={`${plural(chats, 'tab')} of ${bot.name}`} onPress={() => setDrawer(true)} />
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
         {/* Orca's tab drawer from the right: the bot and its link, its Items, the Home Chat open here, its other
             chats and workers with their age, and New tab.
             VI: Ngăn kéo tab từ bên phải như Orca: bot và kết nối, Items, Home Chat đang mở, các chat và worker khác kèm
             VI: thời gian, và New tab. */}
         <Modal transparent visible={drawer} animationType="fade" onRequestClose={() => setDrawer(false)}>
            <View style={{ flex: 1, flexDirection: 'row' }}>
               <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={() => setDrawer(false)} style={{ width: '16%', backgroundColor: '#0006' }} />
               <View style={{ flex: 1, paddingTop: insets.top + 24, paddingBottom: insets.bottom, backgroundColor: colors.bg }}>
                  <View style={{ paddingHorizontal: 24, paddingBottom: 16 }}>
                     <Text style={[styles.large, { color: colors.text, fontSize: 26 }]}>{bot.name}</Text>
                     <Text style={{ color: colors.muted, fontSize: 16 }}>{online ? 'Connected' : 'Offline'}</Text>
                  </View>
                  <ScrollView contentContainerStyle={{ paddingHorizontal: 8, gap: 4, paddingBottom: 96 }}>
                     <DrawerRow
                        icon={<Icon name="ListChecks" size={24} color={colors.text} />}
                        label="Items"
                        right={<Badge count={mine.length} />}
                        onPress={() => {
                           setDrawer(false);
                           items();
                        }}
                     />
                     <DrawerRow icon={<BotPicture bot={bot} size={28} />} label="Home" current onPress={() => setDrawer(false)} />
                     {!!bot.sessions?.length && (
                        <View style={{ paddingHorizontal: 16, paddingTop: 16, paddingBottom: 4 }}>
                           <Heading title="Other workspaces" />
                        </View>
                     )}
                     {(bot.sessions ?? []).map((session) => (
                        <DrawerRow
                           key={session.chatId}
                           icon={session.worker ? <Icon name="FolderGit2" size={24} color={colors.muted} /> : <AgentIcon agent={session.agent} size={22} />}
                           label={session.title || 'Chat'}
                           right={<Text style={{ color: colors.muted, fontSize: 15 }}>{ago(session.at)}</Text>}
                           onPress={() => {
                              setDrawer(false);
                              navigate({ name: 'session', hostId, worktreeId: session.worktreeId, tabId: session.chatId });
                           }}
                        />
                     ))}
                  </ScrollView>
                  <View style={{ position: 'absolute', right: 20, bottom: insets.bottom + 20 }}>
                     <Fab
                        label="New tab"
                        accessibilityLabel={`New chat with ${bot.name}`}
                        onPress={() => {
                           setDrawer(false);
                           void startChat(hostId, bot);
                        }}
                     />
                  </View>
               </View>
            </View>
         </Modal>
      </Screen>
   );
}

// A row of the tab drawer; the open tab sits on grey. VI: Một dòng của ngăn kéo tab; tab đang mở nằm trên nền xám.
function DrawerRow({ icon, label, right, current, onPress }: { icon: ReactNode; label: string; right?: ReactNode; current?: boolean; onPress: () => void }) {
   const { colors } = useColors();
   return (
      <Pressable
         android_ripple={{ color: colors.border }}
         accessibilityRole="button"
         accessibilityState={{ selected: current }}
         onPress={onPress}
         style={{ flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 60, paddingHorizontal: 16, borderRadius: 18, backgroundColor: current ? colors.subtle : 'transparent' }}
      >
         {icon}
         <Text numberOfLines={1} style={{ flex: 1, fontSize: 18, fontWeight: current ? '600' : '500', color: colors.text }}>
            {label}
         </Text>
         {right}
         {!current && <Icon name="ChevronRight" color={colors.muted} />}
      </Pressable>
   );
}

// ---- Settings. VI: Cài đặt.

export function Settings() {
   const { colors } = useColors();
   const hosts = useStore((state) => state.hosts);
   const settings = useStore((state) => state.settings);
   const previous = useStore((state) => state.stack.at(-2));
   const [expanded, setExpanded] = useState<string>();
   const [naming, setNaming] = useState<{ id: string; label: string }>();
   const row = { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 10, padding: 12 };
   return (
      <Screen
         onBack={back}
         title="Settings"
         subtitle="Flowie AI"
      >
         <ScrollView contentContainerStyle={{ padding: 16, gap: 18 }} keyboardShouldPersistTaps="handled">
            <View style={{ gap: 8 }}>
               <Section>Paired computers</Section>
               <Group>
                  {hosts.map((host) => (
                     <View key={host.id} style={{ paddingHorizontal: 12, borderBottomColor: colors.border, borderBottomWidth: 1 }}>
                        <Pressable
                           android_ripple={{ color: colors.border }}
                           accessibilityRole="button"
                           accessibilityState={{ expanded: expanded === host.id }}
                           style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 52, paddingVertical: 8 }}
                           onPress={() => {
                              setNaming(undefined);
                              setExpanded(expanded === host.id ? undefined : host.id);
                           }}
                        >
                           <Text style={{ flex: 1, color: colors.text, fontWeight: '600' }}>{hostName(host)}</Text>
                           <Icon name={expanded === host.id ? 'ChevronDown' : 'ChevronRight'} color={colors.muted} />
                        </Pressable>
                        {expanded === host.id && (
                           <View style={{ gap: 8, paddingBottom: 12 }}>
                              <Text style={{ color: colors.muted }}>
                                 {host.label ? host.name + ' · ' : ''}Paired {new Date(host.pairedAt).toLocaleDateString('en-US')}
                              </Text>
                              {naming?.id === host.id ? (
                                 <View style={{ flexDirection: 'row', gap: 8 }}>
                                    <TextInput
                                       autoFocus
                                       accessibilityLabel="Computer name"
                                       value={naming.label}
                                       onChangeText={(label) => setNaming({ id: host.id, label })}
                                       style={{
                                          flex: 1,
                                          color: colors.text,
                                          backgroundColor: colors.subtle,
                                          padding: 12,
                                          borderRadius: 10,
                                       }}
                                    />
                                    <Button
                                       variant="primary"
                                       label="Save"
                                       onPress={() => void rename(host.id, naming.label).then(() => setNaming(undefined))}
                                    />
                                 </View>
                              ) : (
                                 <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                                    <Button label="Rename" onPress={() => setNaming({ id: host.id, label: hostName(host) })} />
                                    <Button
                                       label="Forget…"
                                       onPress={() =>
                                          Alert.alert(
                                             'Forget ' + hostName(host) + '?',
                                             'This removes the pairing key. Scan a new code to reconnect.',
                                             [
                                                { text: 'Cancel', style: 'cancel' },
                                                {
                                                   text: 'Forget',
                                                   style: 'destructive',
                                                   onPress: () => {
                                                      if (previous?.name === 'host' && previous.hostId === host.id) home();
                                                      void forget(host.id);
                                                   },
                                                },
                                             ]
                                          )
                                       }
                                    />
                                 </View>
                              )}
                           </View>
                        )}
                     </View>
                  ))}
               </Group>
               <Button variant="primary" label="＋ Pair computer" onPress={() => navigate({ name: 'pair' })} />
            </View>
            <View style={{ gap: 8 }}>
               <Section>Notifications</Section>
               <View style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 12, backgroundColor: colors.card }}>
                  {(
                     [
                        ['needs', 'Agent needs you', 'Permissions, questions and plans'],
                        ['done', 'Agent finished', ''],
                        ['failed', 'Turn failed', ''],
                     ] as const
                  ).map(([key, title, hint], index) => (
                     <View key={key} style={[row, index > 0 && { borderTopWidth: 1, borderColor: colors.border }]}>
                        <View style={{ flex: 1 }}>
                           <Text style={{ color: colors.text }}>{title}</Text>
                           {!!hint && <Text style={{ color: colors.muted, fontSize: 12 }}>{hint}</Text>}
                        </View>
                        <Switch
                           accessibilityLabel={title}
                           value={settings.notify[key]}
                           onValueChange={(on) => void setSettings({ notify: { ...settings.notify, [key]: on } })}
                        />
                     </View>
                  ))}
               </View>
               <Text style={{ color: colors.muted, fontSize: 12 }}>
                  Tap a notification to open its chat. Notifications require the app to be running, even in the background.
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
            <Text style={{ color: colors.muted, fontSize: 12, textAlign: 'center' }}>Flowie AI {expo.version} · Protocol 1</Text>
         </ScrollView>
      </Screen>
   );
}
