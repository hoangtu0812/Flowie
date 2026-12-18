// The phone app's screens, as the prototype on the UI Map (DTD-1688) draws them: the paired computers,
// pairing, a computer's home (what needs you, worktrees, activity, bots), a worktree's chats and
// terminals, a bot, and settings.
// VI: Các màn của app điện thoại, đúng như prototype trên UI Map (DTD-1688): các máy đã ghép đôi, ghép đôi, trang
// VI: chính của một máy (việc cần bạn, worktree, activity, bot), chat và terminal của một worktree, bot, và cài đặt.
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Alert, FlatList, Pressable, RefreshControl, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import { expo } from '../app.json';
import { BotPicture, botMood, MOODS, type Mood } from './bot-picture';
import { Chat } from './chat';
import { CLOSED, needKey, type BotSummary, type NeedItem, type ResultItem, type OverviewWorktree } from './protocol';
import {
   back,
   call,
   forget,
   getState,
   home,
   hostName,
   loadActivity,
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
import { botRequests, chatPlace, isActive, treeState } from './places';
import { Terminal } from './terminal';
import { MONO, STATE, useColors } from './theme';
import {
   Badge,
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

// The app's tabs as Orca's: Feed, Bots and Activity of every computer online, each with what waits for you.
// VI: Các tab của app như của Orca: Feed, Bots và Activity của mọi máy đang online, kèm số việc đang chờ bạn.
function RootTabs({ tab, bots, needs }: { tab: RootTab; bots: number; needs: number }) {
   const { colors } = useColors();
   const items: [RootTab, IconName, string, number][] = [
      ['feed', 'LayoutList', 'Feed', 0],
      ['bots', 'Bot', 'Bots', bots],
      ['activity', 'Bell', 'Activity', needs],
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
                  style={{ flex: 1, alignItems: 'center', paddingVertical: 10, gap: 4 }}
               >
                  <View>
                     <Icon name={icon} size={24} color={active ? colors.text : colors.muted} />
                     <View style={{ position: 'absolute', top: -6, left: 14 }}>
                        <Badge count={count} />
                     </View>
                  </View>
                  <Text style={{ fontSize: 12, fontWeight: active ? '700' : '500', color: active ? colors.text : colors.muted }}>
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
         onPress={() => navigate({ name: 'bot', hostId, botId: bot.id })}
         style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderTopWidth: first ? 0 : 1, borderColor: colors.border }}
      >
         <BotPicture bot={bot} size={44} />
         <View style={{ flex: 1, gap: 2 }}>
            <Text numberOfLines={1} style={{ color: colors.text, fontWeight: '600', fontSize: 16 }}>
               {bot.name}
            </Text>
            <Text numberOfLines={1} style={{ color: requests ? colors.attention : colors.muted, fontSize: 13.5 }}>
               {requests ? plural(requests, 'item') : `${MOODS[mood][0]} · ${ago(bot.lastActivityAt)}`}
               {place ? ` · ${place}` : ''}
            </Text>
         </View>
         <Badge count={requests} />
      </Pressable>
   );
}

export function Hosts({ tab = 'feed' }: { tab?: RootTab }) {
   const { colors } = useColors();
   const hosts = useStore((state) => state.hosts);
   const status = useStore((state) => state.status);
   const homes = useStore((state) => state.homes);
   const activity = useStore((state) => state.activity);
   const [filter, setFilter] = useState<'all' | 'needs' | 'done' | 'failed'>('all');
   const online = hosts.filter((host) => status[host.id] === 'online');
   const reload = () => {
      for (const { id } of online) {
         refresh(id, 0);
         if (tab === 'activity') void loadActivity(id).catch(() => {});
      }
   };
   useEffect(reload, [online.map(({ id }) => id).join(' '), tab]);
   // Every computer online, with its home once it came; the computer's name shows only when there are two.
   // VI: Mọi máy đang online, kèm trang chính khi đã về; tên máy chỉ hiện khi có từ hai máy.
   const views = online.flatMap((host) => {
      const view = homes[host.id];
      return view ? [{ host, view }] : [];
   });
   const placeOf = (hostId: string) => (online.length > 1 ? hostName(hosts.find(({ id }) => id === hostId)) : undefined);
   const bots = views.flatMap(({ host, view }) => view.bots.map((bot) => ({ host, bot })));
   const botCount = bots.reduce((sum, { bot }) => sum + botRequests(bot), 0);
   const needCount = views.reduce((sum, { view }) => sum + view.needs.length, 0);

   type Row = { key: string } & (
      | { kind: 'section'; title: string }
      | { kind: 'request'; hostId: string; need: NeedItem }
      | { kind: 'result'; hostId: string; result: ResultItem }
      | { kind: 'bot'; hostId: string; bot: BotSummary }
   );
   const rows: Row[] = [];
   const heading = (title: string) => rows.push({ kind: 'section', key: 'title:' + title, title });
   if (tab === 'bots') {
      for (const group of ['waiting', 'working', 'idle'] as const) {
         const these = bots.filter(({ bot }) => {
            const mood = botMood(bot);
            return group === (mood === 'thinking' ? 'working' : mood === 'done' || mood === 'failed' ? 'idle' : mood);
         });
         if (!these.length) continue;
         heading({ waiting: 'Needs you', working: 'Working', idle: 'Idle' }[group] + ' · ' + these.length);
         for (const { host, bot } of these) rows.push({ kind: 'bot', key: `bot:${host.id}:${bot.id}`, hostId: host.id, bot });
      }
   } else if (tab === 'activity') {
      const lists = online.flatMap((host) => {
         const list = activity[host.id];
         return list ? [{ hostId: host.id, list }] : [];
      });
      // To do is the computers' live list of needs, the same one the badge counts, so an answer given here or on
      // the computer changes both at once; only Earlier comes from the activity call.
      // VI: To do là danh sách việc cần bạn đang sống của các máy, cùng danh sách badge đếm, nên trả lời ở đây hay trên
      // VI: máy tính đều làm cả hai đổi cùng lúc; chỉ Earlier lấy từ lời gọi activity.
      if (filter === 'all' || filter === 'needs') {
         const todo = views
            .flatMap(({ host, view }) => view.needs.map((need) => ({ hostId: host.id, need })))
            .sort((a, b) => b.need.at - a.need.at);
         if (todo.length) heading('To do · ' + todo.length);
         for (const { hostId, need } of todo) rows.push({ kind: 'request', key: `need:${hostId}:${needKey(need)}`, hostId, need });
      }
      if (filter !== 'needs') {
         const earlier = lists
            .flatMap(({ hostId, list }) => list.earlier.map((result) => ({ hostId, result })))
            .filter(({ result }) => filter === 'all' || (filter === 'failed') === result.failed)
            .sort((a, b) => b.result.at - a.result.at);
         if (earlier.length) heading('Earlier');
         earlier.forEach(({ hostId, result }, index) =>
            rows.push({ kind: 'result', key: `result:${hostId}:${result.chatId}:${result.at}:${index}`, hostId, result })
         );
      }
   }
   const renderRow = ({ item }: { item: Row }) => {
      switch (item.kind) {
         case 'section':
            return <Section>{item.title}</Section>;
         case 'request':
            return <NeedCard hostId={item.hostId} need={item.need} place={placeOf(item.hostId)} />;
         case 'bot':
            return (
               <Group>
                  <BotRow hostId={item.hostId} bot={item.bot} place={placeOf(item.hostId)} first />
               </Group>
            );
         case 'result': {
            const { hostId, result } = item;
            return (
               <Card onPress={() => openPlace(hostId, result.worktreeId, result.chatId)}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                     <AgentIcon agent={result.agent} />
                     <View style={{ flex: 1, gap: 4 }}>
                        <Text style={{ fontWeight: '600', color: colors.text }}>{result.worktree}</Text>
                        {!!result.text && (
                           <Text numberOfLines={3} style={{ color: colors.text }}>
                              {result.text}
                           </Text>
                        )}
                        <Text style={{ color: result.failed ? colors.error : colors.muted, fontSize: 12 }}>
                           {AGENT_NAMES[result.agent] ?? result.agent} · {result.failed ? 'Failed' : 'Done'} · {ago(result.at)}
                           {placeOf(hostId) ? ` · ${placeOf(hostId)}` : ''}
                        </Text>
                     </View>
                     <Icon name="ChevronRight" color={colors.muted} />
                  </View>
               </Card>
            );
         }
      }
   };

   const feed = () => (
      <ScrollView
         contentContainerStyle={{ padding: 16, paddingTop: 4, gap: 10 }}
         refreshControl={<RefreshControl refreshing={false} onRefresh={reload} />}
      >
         {!!bots.length && (
            <>
               <Section>Bots · {bots.length}</Section>
               <Group>
                  {bots.map(({ host, bot }, index) => (
                     <BotCard
                        key={host.id + ':' + bot.id}
                        hostId={host.id}
                        bot={bot}
                        place={placeOf(host.id)}
                        first={!index}
                     />
                  ))}
               </Group>
               <View style={{ height: 8 }} />
            </>
         )}
         <Section>Computers</Section>
         <Group>
            {hosts.map((host, index) => {
               const view = homes[host.id];
               const on = status[host.id] === 'online';
               return (
                  <Pressable
                     android_ripple={{ color: colors.border }}
                     key={host.id}
                     accessibilityRole="button"
                     onPress={() => navigate({ name: 'host', hostId: host.id })}
                     style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 14,
                        padding: 16,
                        borderTopWidth: index ? 1 : 0,
                        borderColor: colors.border,
                     }}
                  >
                     <Dot color={statusColor(status[host.id])} size={10} />
                     <View style={{ flex: 1, gap: 2 }}>
                        <Text numberOfLines={1} style={{ fontSize: 16, fontWeight: '600', color: colors.text }}>
                           {hostName(host)}
                        </Text>
                        <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 13.5 }}>
                           {on && view ? (
                              <>
                                 {plural(view.worktrees.length, 'workspace')} · {view.worktrees.filter(isActive).length} active
                                 {!!view.needs.length && <Text style={{ color: colors.attention }}> · {view.needs.length} pending</Text>}
                              </>
                           ) : (
                              statusLine(status[host.id]) + (!on && host.lastSeen ? ' · Last seen ' + ago(host.lastSeen) : '')
                           )}
                        </Text>
                     </View>
                     <Icon name="ChevronRight" color={colors.muted} />
                  </Pressable>
               );
            })}
            <Pressable
               android_ripple={{ color: colors.border }}
               accessibilityRole="button"
               onPress={() => navigate({ name: 'pair' })}
               style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 14,
                  padding: 16,
                  borderTopWidth: hosts.length ? 1 : 0,
                  borderColor: colors.border,
               }}
            >
               <Icon name="Plus" color={colors.text} />
               <Text style={{ fontSize: 16, fontWeight: '500', color: colors.text }}>Pair a computer</Text>
            </Pressable>
         </Group>
         {!hosts.length && (
            <Text style={{ color: colors.muted, fontSize: 13 }}>Open Flowie → AI Workspace → Mobile on your computer to show the QR code.</Text>
         )}
         <Text style={{ color: colors.muted, fontSize: 12 }}>End-to-end encrypted. Only paired devices can connect.</Text>
      </ScrollView>
   );
   return (
      <Screen
         large
         title={{ feed: 'Feed', bots: 'Bots', activity: 'Activity' }[tab]}
         right={<IconButton name="Settings2" label="Settings" onPress={() => navigate({ name: 'settings' })} />}
         footer={<RootTabs tab={tab} bots={botCount} needs={needCount} />}
      >
         {tab === 'feed' ? (
            feed()
         ) : (
            <FlatList
               key={tab}
               data={rows}
               renderItem={renderRow}
               contentContainerStyle={{ padding: 16, paddingTop: 4, gap: 12 }}
               refreshControl={<RefreshControl refreshing={false} onRefresh={reload} />}
               ListHeaderComponent={
                  tab === 'activity' ? (
                     <Segments>
                        {(
                           [
                              ['all', 'All'],
                              ['needs', 'Needs you'],
                              ['done', 'Done'],
                              ['failed', 'Failed'],
                           ] as const
                        ).map(([value, label]) => (
                           <Chip key={value} selected={filter === value} onPress={() => setFilter(value)}>
                              {label}
                           </Chip>
                        ))}
                     </Segments>
                  ) : undefined
               }
               ListEmptyComponent={
                  !online.length ? (
                     <Empty title="No computer online">Open Flowie on your computer, or pair one from the Feed.</Empty>
                  ) : tab === 'bots' && views.length ? (
                     <Empty title="No bots yet">Create a bot in AI Workspace on your computer.</Empty>
                  ) : tab === 'bots' ? (
                     <Empty title="Loading…" />
                  ) : (
                     <Empty title="No matching activity" />
                  )
               }
            />
         )}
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
function NeedCard({ hostId, need, inside = false, place }: { hostId: string; need: NeedItem; inside?: boolean; place?: string }) {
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
            {bot && !inside && <BotPicture bot={bot} size={36} under={colors.wash} />}
            <Text style={{ flex: 1, color: colors.attention, fontWeight: '600' }}>
               {inside ? '' : `${where}${need.bot} · `}#{need.number} {need.title}
            </Text>
            {!inside && <Button small label="Open bot" onPress={() => navigate({ name: 'bot', hostId, botId: need.botId })} />}
         </View>
         <Text style={{ color: colors.text, fontWeight: '600' }}>{need.ask}</Text>
         <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {need.options.map((option, index) => (
               <Button
                  key={option}
                  small
                  variant={need.recommended === index + 1 ? 'primary' : 'outline'}
                  label={option}
                  accessibilityLabel={`${option}, ${where}${need.bot}`}
                  disabled={busy}
                  onPress={() => act(call(hostId, 'bots.answer', need.botId, need.number, option))}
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
               onPress={() => navigate({ name: 'bot', hostId, botId: bot.id })}
               style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 }}
            >
               <BotPicture bot={bot} size={44} />
               <View style={{ flex: 1, gap: 2 }}>
                  <Text numberOfLines={1} style={{ color: colors.text, fontWeight: '600', fontSize: 16 }}>
                     {bot.name}
                  </Text>
                  <Text numberOfLines={1} style={{ color: requests ? colors.attention : colors.muted, fontSize: 13.5 }}>
                     {requests ? `${requests} needs you` : `${MOODS[mood][0]} · ${ago(bot.lastActivityAt)}`}
                  </Text>
               </View>
               {!!bot.suggestions.length && (
                  <View
                     accessible
                     accessibilityLabel={plural(bot.suggestions.length, 'suggestion')}
                     style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}
                  >
                     <Icon name="Lightbulb" size={16} color={colors.muted} />
                     <Text style={{ color: colors.muted, fontSize: 13.5 }}>{bot.suggestions.length}</Text>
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
               <Text style={{ color: colors.muted, fontSize: 13.5 }}>{chats}</Text>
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
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44, paddingLeft: 12 }}
               >
                  <Icon name="House" color={colors.muted} />
                  <Text style={{ flex: 1, color: colors.text, fontSize: 15, fontWeight: '500' }}>Home Chat</Text>
                  <Text style={{ color: colors.muted, fontSize: 12 }}>{ago(bot.lastActivityAt)}</Text>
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
         style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52 }}
      >
         <Icon name="Folder" color={colors.muted} />
         <Text numberOfLines={1} style={{ flexShrink: 1, color: colors.text, fontSize: 16, fontWeight: '600' }}>
            {repo}
         </Text>
         <Text style={{ flex: 1, color: colors.muted, fontSize: 15 }}>{count}</Text>
         <Icon name={open ? 'ChevronDown' : 'ChevronRight'} color={colors.muted} />
      </Pressable>
   );
}

// A worktree with the dot of its most urgent tab. A lone terminal opens itself, a lone chat its chat, more tabs
// the worktree at its first chat.
// VI: Một worktree kèm chấm của tab cấp bách nhất. Chỉ có một terminal thì mở terminal, một chat thì mở chat đó,
// VI: nhiều tab thì mở worktree ở chat đầu.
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
         accessibilityLabel={`${tree.name}, ${note || state}`}
         onPress={show}
         style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, paddingLeft: 8 }}
      >
         <Dot color={stateColor(state)} size={10} />
         <Text numberOfLines={1} style={{ flexShrink: 1, color: colors.text, fontSize: 15, fontWeight: '600' }}>
            {tree.name}
         </Text>
         <Text style={{ flex: 1, color: state === 'waiting' ? colors.attention : colors.error, fontSize: 12.5 }}>{note}</Text>
      </Pressable>
   );
}

export function Host({ hostId }: { hostId: string }) {
   const { colors } = useColors();
   const host = useStore((state) => state.hosts.find(({ id }) => id === hostId));
   const status = useStore((state) => state.status[hostId]);
   const view = useStore((state) => state.homes[hostId]);
   const [query, setQuery] = useState('');
   const [botsOpen, setBotsOpen] = useState(true);
   const [opened, setOpened] = useState<string[]>([]);
   useEffect(() => {
      if (status === 'online') refresh(hostId, 0);
   }, [status]);
   if (!host) return null;
   // The search keeps bots, projects and worktrees whose name has the words; a matching project keeps all its
   // worktrees, and while searching every project is open.
   // VI: Ô tìm giữ bot, project và worktree có tên chứa chữ đã gõ; project khớp thì giữ mọi worktree của nó, và khi
   // VI: đang tìm thì mọi project đều mở.
   const words = query.trim().toLowerCase();
   const has = (name: string) => name.toLowerCase().includes(words);
   const bots = (view?.bots ?? []).filter((bot) => has(bot.name));
   const byRepo = new Map<string, OverviewWorktree[]>();
   for (const tree of view?.worktrees ?? []) {
      if (has(tree.repo) || has(tree.name)) byRepo.set(tree.repo, [...(byRepo.get(tree.repo) ?? []), tree]);
   }
   // A bot's questions are on its row and its Home sheet; permission cards and terminal agents are answered here.
   // VI: Câu hỏi của bot nằm ở dòng bot và bảng Home của nó; thẻ xin quyền và agent terminal được trả lời tại đây.
   const needs = words ? [] : (view?.needs ?? []).filter((need) => need.kind !== 'bot');
   // One row per card, bot and worktree, each with a stable key, so a long computer scrolls in a FlatList.
   // VI: Mỗi thẻ, bot và worktree là một dòng có key ổn định, để máy có danh sách dài cuộn bằng FlatList.
   type Row = { key: string } & (
      | { kind: 'title'; title: string }
      | { kind: 'need'; need: NeedItem }
      | { kind: 'bots' }
      | { kind: 'bot'; bot: BotSummary }
      | { kind: 'project'; repo: string; count: number; open: boolean }
      | { kind: 'tree'; tree: OverviewWorktree }
   );
   const rows: Row[] = [];
   if (needs.length) rows.push({ kind: 'title', key: 'title:needs', title: `Needs you · ${needs.length}` });
   for (const need of needs) rows.push({ kind: 'need', key: 'need:' + needKey(need), need });
   if (bots.length) rows.push({ kind: 'bots', key: 'bots' });
   if (botsOpen) for (const bot of bots) rows.push({ kind: 'bot', key: 'bot:' + bot.id, bot });
   if (byRepo.size) rows.push({ kind: 'title', key: 'title:projects', title: `Projects · ${byRepo.size}` });
   for (const [repo, trees] of byRepo) {
      const open = !!words || opened.includes(repo);
      rows.push({ kind: 'project', key: 'project:' + repo, repo, count: trees.length, open });
      if (open) for (const tree of trees) rows.push({ kind: 'tree', key: 'tree:' + tree.id, tree });
   }
   const renderRow = ({ item }: { item: Row }) => {
      switch (item.kind) {
         case 'title':
            return (
               <View style={{ paddingTop: 8 }}>
                  <Section>{item.title}</Section>
               </View>
            );
         case 'need':
            return <NeedCard hostId={hostId} need={item.need} />;
         case 'bots':
            return (
               <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: botsOpen }}
                  onPress={() => setBotsOpen(!botsOpen)}
                  style={{ flexDirection: 'row', alignItems: 'center', minHeight: 44, paddingTop: 8 }}
               >
                  <View style={{ flex: 1 }}>
                     <Section>Bots · {bots.length}</Section>
                  </View>
                  <Icon name={botsOpen ? 'ChevronDown' : 'ChevronRight'} color={colors.muted} />
               </Pressable>
            );
         case 'bot':
            return <HostBot hostId={hostId} bot={item.bot} />;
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
         subtitle={
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
               <Dot color={statusColor(status)} size={9} />
               <Text style={{ color: colors.muted, fontSize: 14 }}>
                  {statusLine(status)}
                  {view && status === 'online' ? ' · ' + plural(view.sessions, 'session') : ''}
               </Text>
            </View>
         }
         footer={
            <View style={{ padding: 12 }}>
               <View
                  style={{
                     flexDirection: 'row',
                     alignItems: 'center',
                     gap: 8,
                     minHeight: 48,
                     paddingLeft: 16,
                     borderRadius: 24,
                     borderWidth: 1,
                     borderColor: colors.border,
                     backgroundColor: colors.subtle,
                  }}
               >
                  <Icon name="Search" size={18} color={colors.muted} />
                  <TextInput
                     accessibilityLabel="Search bots, projects and worktrees"
                     value={query}
                     onChangeText={setQuery}
                     placeholder="Search"
                     placeholderTextColor={colors.muted}
                     autoCorrect={false}
                     style={{ flex: 1, fontSize: 16, color: colors.text, paddingVertical: 8 }}
                  />
                  {!!query && <IconButton name="X" label="Clear search" onPress={() => setQuery('')} />}
               </View>
            </View>
         }
      >
         <Connection hostId={hostId} />
         <FlatList
            data={rows}
            renderItem={renderRow}
            contentContainerStyle={{ padding: 16, paddingTop: 8, gap: 4 }}
            keyboardShouldPersistTaps="handled"
            refreshControl={<RefreshControl refreshing={false} onRefresh={() => refresh(hostId, 0)} />}
            ListEmptyComponent={
               status !== 'online' ? undefined : !view ? (
                  <Empty title="Loading…" />
               ) : words ? (
                  <Empty title="Nothing matches" />
               ) : (
                  <Empty title="No sessions yet">Open a worktree or create a bot in AI Workspace on your computer.</Empty>
               )
            }
         />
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
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, paddingRight: 12, paddingLeft: session.worker ? 80 : 64 }}
               >
                  <Dot color={MOODS[state][1]} />
                  <AgentIcon agent={session.agent} />
                  <Text numberOfLines={1} style={{ flex: 1, color: colors.text, fontSize: 13 }}>
                     {session.title || 'Chat'}
                  </Text>
                  <Text style={{ color: state === 'waiting' ? colors.attention : colors.muted, fontSize: 12 }}>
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
            onPress={() => navigate({ name: 'bot', hostId, botId: bot.id })}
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

export function Session({ hostId, worktreeId, tabId, draft }: { hostId: string; worktreeId: string; tabId?: string; draft?: string }) {
   const { colors } = useColors();
   const worktree = useStore((state) => state.homes[hostId]?.worktrees.find(({ id }) => id === worktreeId));
   const tabs = worktree?.tabs ?? [];
   const chats = tabs.filter(({ kind }) => kind === 'chat');
   const [chosen, setChosen] = useState(tabId);
   // A chat opened from Activity may have no tab any more: it still opens, not the first tab in its place.
   // VI: Chat mở từ Activity có thể không còn tab: vẫn mở đúng chat đó, không thay bằng tab đầu tiên.
   const current = chosen ? chats.find(({ chatId }) => chatId === chosen) : chats[0];
   const chatId = current?.chatId ?? chosen;
   const strip = useRef<ComponentRef<typeof ScrollView>>(null);
   const positions = useRef(new Map<string, number>());
   const reveal = (id: string) => strip.current?.scrollTo({ x: Math.max(0, (positions.current.get(id) ?? 0) - 8), animated: false });
   useEffect(() => {
      if (current) reveal(current.id);
   }, [current?.id]);
   return (
      <Screen onBack={back} center title={worktree?.name ?? 'Chat'} subtitle={worktree?.repo}>
         <Connection hostId={hostId} />
         <ScrollView
            ref={strip}
            onContentSizeChange={() => {
               if (current) reveal(current.id);
            }}
            horizontal
            showsHorizontalScrollIndicator={false}
            style={{ flexGrow: 0, margin: 12, borderRadius: 12, backgroundColor: colors.subtle }}
            contentContainerStyle={{ gap: 4, padding: 4, flexGrow: 1 }}
         >
            {tabs.map((tab) => (
               <View
                  key={tab.id}
                  style={{ flexGrow: 1, maxWidth: 160 }}
                  onLayout={(e) => {
                     positions.current.set(tab.id, e.nativeEvent.layout.x);
                     if (current?.id === tab.id) reveal(tab.id);
                  }}
               >
                  <Chip
                     dot={stateColor(tab.status)}
                     selected={tab.kind === 'chat' && tab.chatId === chatId}
                     onPress={() =>
                        tab.kind === 'terminal' && tab.ptyId
                           ? navigate({ name: 'terminal', hostId, ptyId: tab.ptyId, title: worktree?.name ?? 'Terminal' })
                           : setChosen(tab.chatId)
                     }
                  >
                     {tab.kind === 'chat' ? tab.label || AGENT_NAMES[tab.agent ?? ''] || 'Chat' : tab.label || 'Terminal'}
                  </Chip>
               </View>
            ))}
         </ScrollView>
         {chatId ? (
            <Chat key={chatId} hostId={hostId} chatId={chatId} worktreeId={worktreeId} agent={current?.agent} draft={draft} />
         ) : (
            <Empty title="No chats in this worktree">Select a terminal tab above.</Empty>
         )}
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
   const bot = useStore((state) => state.homes[hostId]?.bots.find(({ id }) => id === botId));
   const needs = useStore((state) => state.homes[hostId]?.needs);
   // Opens by itself when the bot is opened with a question for you, so the question is not hidden.
   // VI: Tự mở khi vào bot đang có câu hỏi cho bạn, để câu hỏi không bị khuất.
   const [home, setHome] = useState(() => !!needs?.some((need) => need.kind === 'bot' && need.botId === botId));
   const [drawer, setDrawer] = useState(false);
   const act = (method: string, id: string) =>
      void call(hostId, method, id).then(
         () => refresh(hostId, 0),
         (cause: Error) => Alert.alert('Could not send', cause.message)
      );
   if (!bot) {
      return (
         <Screen onBack={back} title="Bot">
            <Empty title="Bot not found" />
         </Screen>
      );
   }
   const mine = (needs ?? []).filter((need) => need.kind === 'bot' && need.botId === botId);
   const chats = 1 + (bot.sessions ?? []).length;
   // As Orca's chat header: "Home" in the middle with the bot and its state under it, the list of what needs
   // you on the right with its count.
   // VI: Như header chat của Orca: "Home" ở giữa, tên bot và trạng thái bên dưới, danh sách việc cần bạn bên phải
   // VI: kèm số đếm.
   return (
      <Screen
         onBack={back}
         center
         title="Home"
         subtitle={`${bot.name} · ${MOODS[botMood(bot)][0]}`}
         right={
            <>
               <IconButton
                  name="ListChecks"
                  label={mine.length ? `Needs you · ${mine.length}, suggestions` : 'Needs you and suggestions'}
                  round
                  count={mine.length}
                  onPress={() => setHome(true)}
               />
               <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${plural(chats, 'chat')} of ${bot.name}`}
                  onPress={() => setDrawer(true)}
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
                     <Text style={{ color: colors.text, fontSize: 12, fontWeight: '700' }}>{chats}</Text>
                  </View>
               </Pressable>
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
         {/* Desktop's Home column beside a bot's chat (BotPage.tsx), as a sheet the header opens.
             VI: Cột Home cạnh chat của bot trên Desktop (BotPage.tsx), thành bảng mở từ nút trên header. */}
         <Sheet title="Home" open={home} close={() => setHome(false)}>
            <View style={{ gap: 8, paddingHorizontal: 16 }}>
               <Section>Needs you · {mine.length}</Section>
               {mine.map((need) => (
                  <NeedCard inside key={need.kind === 'bot' ? `${need.number}` : ''} hostId={hostId} need={need} />
               ))}
               {!mine.length && <Text style={{ color: colors.muted, fontSize: 13 }}>Nothing needs you</Text>}
               <Section>Suggestions</Section>
               {bot.suggestions.map((suggestion) => (
                  <Disclosure key={suggestion.id} label={suggestion.title}>
                     {!!suggestion.why && <Text style={{ color: colors.muted, fontSize: 12 }}>{suggestion.why}</Text>}
                     <View style={{ flexDirection: 'row', gap: 8 }}>
                        <Button small variant="primary" label="Start" onPress={() => act('bots.startSuggestion', suggestion.id)} />
                        <Button small label="Dismiss" onPress={() => act('bots.dismissSuggestion', suggestion.id)} />
                     </View>
                  </Disclosure>
               ))}
               {!bot.suggestions.length && <Text style={{ color: colors.muted, fontSize: 13 }}>No suggestions</Text>}
            </View>
         </Sheet>
         {/* Orca's tab drawer of a bot: its Items, the Home Chat open here, and its other chats and workers.
             VI: Ngăn kéo tab của bot như Orca: Items, Home Chat đang mở, và các chat, worker khác của bot. */}
         <Sheet title={bot.name} open={drawer} close={() => setDrawer(false)}>
            <SheetRow
               icon={<Icon name="ListChecks" color={colors.text} />}
               label="Items"
               about={mine.length ? `${mine.length} needs you` : 'Nothing needs you'}
               onPress={() => {
                  setDrawer(false);
                  setHome(true);
               }}
            />
            <SheetRow icon={<Icon name="House" color={colors.text} />} label="Home" about={ago(bot.lastActivityAt)} checked onPress={() => setDrawer(false)} />
            {!!bot.sessions?.length && (
               <View style={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4 }}>
                  <Section>Other chats</Section>
               </View>
            )}
            {(bot.sessions ?? []).map((session) => (
               <SheetRow
                  key={session.chatId}
                  icon={<AgentIcon agent={session.agent} />}
                  label={session.title || 'Chat'}
                  about={`${MOODS[session.state in MOODS ? (session.state as Mood) : 'idle'][0]} · ${ago(session.at)}`}
                  onPress={() => {
                     setDrawer(false);
                     navigate({ name: 'session', hostId, worktreeId: session.worktreeId, tabId: session.chatId });
                  }}
               />
            ))}
         </Sheet>
      </Screen>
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
