// The phone app's screens, as the prototype on the UI Map (DTD-1688) draws them: the paired computers,
// pairing, a computer's home (what needs you, worktrees, activity, bots), a worktree's chats and
// terminals, a bot, and settings.
// VI: Các màn của app điện thoại, đúng như prototype trên UI Map (DTD-1688): các máy đã ghép đôi, ghép đôi, trang
// VI: chính của một máy (việc cần bạn, worktree, activity, bot), chat và terminal của một worktree, bot, và cài đặt.
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useEffect, useRef, useState } from 'react';
import { Alert, FlatList, Pressable, RefreshControl, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import { expo } from '../app.json';
import { Chat } from './chat';
import { needKey, type BotSummary, type NeedItem, type ResultItem, type OverviewTab, type OverviewWorktree } from './protocol';
import {
   back,
   call,
   forget,
   getState,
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
import { Terminal } from './terminal';
import { MONO, STATE, useColors } from './theme';
import {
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
   Letter,
   Screen,
   Section,
   stateColor,
} from './ui';

const statusLine = (status?: string) =>
   status === 'online' ? 'Online' : status === 'connecting' ? 'Connecting…' : status === 'refused' ? 'Access revoked' : 'Offline';
const statusColor = (status?: string) =>
   status === 'online' ? STATE.done : status === 'refused' ? STATE.failed : status === 'connecting' ? STATE.working : STATE.idle;

// Opens where a chat lives: a bot's page for a bot's chat, else the worktree on that chat.
// VI: Mở nơi chứa chat: trang bot nếu là chat của bot, nếu không thì worktree ở đúng chat đó.
// A terminal whose agent the daemon follows shows that agent's state. VI: Terminal có agent được daemon theo dõi thì hiện trạng thái agent.
const AGENT_STATUS: Record<string, string> = { blocked: 'waiting', working: 'working', failed: 'failed', done: 'done' };
const withAgentState = (tab: OverviewTab): OverviewTab =>
   tab.kind === 'terminal' && tab.status === 'running' && tab.agentState && AGENT_STATUS[tab.agentState]
      ? { ...tab, status: AGENT_STATUS[tab.agentState] }
      : tab;

export function openPlace(hostId: string, worktreeId: string, chatId?: string) {
   if (worktreeId.startsWith('bot::')) {
      const bot = getState().homes[hostId]?.bots.find(({ folder }) => `bot::${folder}` === worktreeId);
      if (bot) return navigate({ name: 'bot', hostId, botId: bot.id });
   }
   navigate({ name: 'session', hostId, worktreeId, tabId: chatId });
}

// ---- Computers. VI: Máy tính.

export function Hosts() {
   const { colors } = useColors();
   const hosts = useStore((state) => state.hosts);
   const status = useStore((state) => state.status);
   const homes = useStore((state) => state.homes);
   return (
      <Screen
         title="Computers"
         subtitle="Flowie AI"
         right={<IconButton name="Settings2" label="Settings" onPress={() => navigate({ name: 'settings' })} />}
      >
         <ScrollView contentContainerStyle={{ padding: 16, gap: 16 }}>
            {!hosts.length && (
               <Empty title="No computers yet">Open Flowie → AI Workspace → Mobile on your computer to show the QR code.</Empty>
            )}
            {[true, false].map((online) => {
               const group = hosts.filter((h) => (status[h.id] === 'online') === online);
               if (!group.length) return null;
               return (
                  <View key={String(online)} style={{ gap: 8 }}>
                     <Section>
                        {online ? 'Online' : 'Offline'} · {group.length}
                     </Section>
                     <Group>
                        {group.map((host, i) => {
                           const view = homes[host.id];
                           return (
                              <Pressable
                                 key={host.id}
                                 accessibilityRole="button"
                                 onPress={() => navigate({ name: 'host', hostId: host.id, tab: 'worktrees' })}
                                 style={{
                                    flexDirection: 'row',
                                    alignItems: 'center',
                                    gap: 12,
                                    padding: 16,
                                    borderTopWidth: i ? 1 : 0,
                                    borderColor: colors.border,
                                 }}
                              >
                                 <Icon name="Monitor" color={colors.muted} />
                                 <View style={{ flex: 1, gap: 4 }}>
                                    <Text style={{ fontSize: 15, fontWeight: '600', color: colors.text }}>{hostName(host)}</Text>
                                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                       <Dot color={statusColor(status[host.id])} />
                                       <Text style={{ flex: 1, color: colors.muted, fontSize: 13 }}>
                                          {online && view ? (
                                             <>
                                                {view.sessions} {view.sessions === 1 ? 'session' : 'sessions'} ·{' '}
                                                <Text style={{ color: view.needs.length ? colors.attention : colors.muted }}>
                                                   {view.needs.length ? view.needs.length + ' pending' : 'No requests'}
                                                </Text>
                                             </>
                                          ) : (
                                             statusLine(status[host.id])
                                          )}
                                          {!online && host.lastSeen ? ' · Last seen ' + ago(host.lastSeen) : ''}
                                       </Text>
                                    </View>
                                 </View>
                                 <Icon name="ChevronRight" color={colors.muted} />
                              </Pressable>
                           );
                        })}
                     </Group>
                  </View>
               );
            })}
            <Button variant="primary" label="＋ Pair computer" onPress={() => navigate({ name: 'pair' })} />
            <Text style={{ color: colors.muted, fontSize: 12 }}>End-to-end encrypted. Only paired devices can connect.</Text>
         </ScrollView>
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
            if (hostId) replace({ name: 'host', hostId, tab: 'worktrees' });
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
         </ScrollView>
      </Screen>
   );
}

// ---- A computer's home. VI: Trang chính của một máy.

function Tabs({ hostId, tab }: { hostId: string; tab: string }) {
   const { colors } = useColors();
   const items: [Extract<Route, { name: 'host' }>['tab'] | 'settings', IconName, string][] = [
      ['worktrees', 'Folder', 'Worktrees'],
      ['activity', 'Bell', 'Activity'],
      ['bots', 'Bot', 'Bots'],
      ['settings', 'Settings2', 'Settings'],
   ];
   return (
      <View
         style={{
            flexDirection: 'row',
            gap: 4,
            padding: 8,
            borderTopWidth: 1,
            borderColor: colors.border,
            backgroundColor: colors.card,
         }}
      >
         {items.map(([key, icon, label]) => {
            const active = key === tab;
            return (
               <Pressable
                  key={key}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  onPress={() => (key === 'settings' ? navigate({ name: 'settings' }) : replace({ name: 'host', hostId, tab: key }))}
                  style={{
                     flex: 1,
                     alignItems: 'center',
                     paddingVertical: 8,
                     gap: 4,
                     backgroundColor: active ? colors.subtle : colors.card,
                     borderRadius: 10,
                  }}
               >
                  <Icon name={icon} color={active ? colors.text : colors.muted} />
                  <Text style={{ fontSize: 11, fontWeight: active ? '700' : '500', color: active ? colors.text : colors.muted }}>
                     {label}
                  </Text>
               </Pressable>
            );
         })}
      </View>
   );
}

// One thing that needs the person, answered where it is. VI: Một việc cần người dùng, trả lời ngay tại chỗ.
function NeedCard({ hostId, need }: { hostId: string; need: NeedItem }) {
   const { colors } = useColors();
   const [busy, setBusy] = useState(false);
   const act = (job: Promise<unknown>) => {
      setBusy(true);
      void job
         .then(
            () => refresh(hostId, 0),
            (cause: Error) => Alert.alert('Could not send', cause.message)
         )
         .finally(() => setBusy(false));
   };
   if (need.kind === 'approval') {
      return (
         <Card accent={STATE.needs}>
            <Text style={{ color: colors.muted, fontSize: 12 }}>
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
                     backgroundColor: colors.subtle,
                     borderRadius: 6,
                     padding: 7,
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
                        disabled={busy}
                        onPress={() => act(call(hostId, 'chat.answer', need.chatId, need.approvalId, { decision: 'allow' }))}
                     />
                     <Button
                        small
                        label="Deny"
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
                     backgroundColor: colors.subtle,
                     borderRadius: 6,
                     padding: 7,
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
            <Text style={{ flex: 1, color: colors.attention, fontWeight: '600' }}>
               {need.bot} · #{need.number} {need.title}
            </Text>
            <Button small label="Open bot" onPress={() => navigate({ name: 'bot', hostId, botId: need.botId })} />
         </View>
         <Text style={{ color: colors.text, fontWeight: '600' }}>{need.ask}</Text>
         <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {need.options.map((option, index) => (
               <Button
                  key={option}
                  small
                  variant={need.recommended === index + 1 ? 'primary' : 'outline'}
                  label={option}
                  disabled={busy}
                  onPress={() => act(call(hostId, 'bots.answer', need.botId, need.number, option))}
               />
            ))}
         </View>
      </Card>
   );
}

function WorktreeCard({ hostId, worktree }: { hostId: string; worktree: OverviewWorktree }) {
   const { colors } = useColors();
   const tabs = worktree.tabs.map(withAgentState);
   const open = (tab: OverviewTab) =>
      tab.kind === 'terminal' && tab.ptyId
         ? navigate({ name: 'terminal', hostId, ptyId: tab.ptyId, title: worktree.name })
         : navigate({ name: 'session', hostId, worktreeId: worktree.id, tabId: tab.chatId });
   return (
      <Group>
         <Pressable
            accessibilityRole="button"
            onPress={() => (tabs.length === 1 ? open(tabs[0]) : navigate({ name: 'session', hostId, worktreeId: worktree.id }))}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, minHeight: 48 }}
         >
            <Icon name="GitBranch" color={colors.muted} size={16} />
            <Text style={{ flex: 1, fontFamily: MONO, fontSize: 13, color: colors.text }}>{worktree.name}</Text>
         </Pressable>
         {tabs.map((tab) => (
            <Pressable
               key={tab.id}
               accessibilityRole="button"
               onPress={() => open(tab)}
               style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 12,
                  padding: 12,
                  borderTopWidth: 1,
                  borderColor: colors.border,
               }}
            >
               <AgentIcon agent={tab.kind === 'chat' ? tab.agent : undefined} />
               <View style={{ flex: 1, gap: 4 }}>
                  <Text style={{ color: colors.text, fontWeight: '600' }}>
                     {tab.kind === 'chat' ? (AGENT_NAMES[tab.agent ?? ''] ?? 'Chat') : 'Terminal'} · {tab.label}
                  </Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                     <Dot color={stateColor(tab.status)} />
                     <Text style={{ color: tab.status === 'waiting' ? colors.attention : colors.muted, fontSize: 12 }}>
                        {tab.status === 'waiting' ? 'Waiting for approval' : tab.status.charAt(0).toUpperCase() + tab.status.slice(1)}
                     </Text>
                  </View>
               </View>
               <Icon name="ChevronRight" color={colors.muted} />
            </Pressable>
         ))}
      </Group>
   );
}

export function Host({ hostId, tab }: { hostId: string; tab: Extract<Route, { name: 'host' }>['tab'] }) {
   const { colors } = useColors();
   const host = useStore((state) => state.hosts.find(({ id }) => id === hostId));
   const status = useStore((state) => state.status[hostId]);
   const view = useStore((state) => state.homes[hostId]);
   const activity = useStore((state) => state.activity[hostId]);
   const [filter, setFilter] = useState<'all' | 'needs' | 'done' | 'failed'>('all');
   useEffect(() => {
      if (status === 'online') {
         refresh(hostId, 0);
         if (tab === 'activity') void loadActivity(hostId).catch(() => {});
      }
   }, [status, tab]);
   if (!host) return null;
   const byRepo = new Map<string, OverviewWorktree[]>();
   for (const worktree of view?.worktrees ?? []) byRepo.set(worktree.repo, [...(byRepo.get(worktree.repo) ?? []), worktree]);
   const reload = () => {
      refresh(hostId, 0);
      if (tab === 'activity') void loadActivity(hostId).catch(() => {});
   };
   type Row = { key: string } & (
      | { kind: 'section'; title: string }
      | { kind: 'request'; need: NeedItem }
      | { kind: 'tree'; tree: OverviewWorktree }
      | { kind: 'result'; result: ResultItem }
      | { kind: 'bot'; bot: BotSummary }
   );
   const rows: Row[] = [];
   const heading = (title: string) => rows.push({ kind: 'section', key: 'title:' + title, title });
   const requests = (list: NeedItem[], title: string) => {
      if (list.length) heading(title + ' · ' + list.length);
      for (const need of list) rows.push({ kind: 'request', key: 'need:' + needKey(need), need });
   };
   if (tab === 'worktrees' && view) {
      requests(view.needs, 'Needs you');
      for (const [repo, trees] of byRepo) {
         heading(repo);
         for (const tree of trees) rows.push({ kind: 'tree', key: 'tree:' + tree.id, tree });
      }
   } else if (tab === 'activity' && activity) {
      if (filter === 'all' || filter === 'needs') requests(activity.todo, 'To do');
      if (filter !== 'needs') {
         const earlier = activity.earlier.filter((r) => filter === 'all' || (filter === 'failed') === r.failed);
         if (earlier.length) heading('Earlier');
         earlier.forEach((result, index) =>
            rows.push({ kind: 'result', key: 'result:' + result.chatId + ':' + result.at + ':' + index, result })
         );
      }
   } else if (tab === 'bots' && view) {
      for (const bot of view.bots) rows.push({ kind: 'bot', key: 'bot:' + bot.id, bot });
   }
   const renderRow = ({ item }: { item: Row }) => {
      switch (item.kind) {
         case 'section':
            return <Section>{item.title}</Section>;
         case 'request':
            return <NeedCard hostId={hostId} need={item.need} />;
         case 'tree':
            return <WorktreeCard hostId={hostId} worktree={item.tree} />;
         case 'bot':
            return <BotCard hostId={hostId} bot={item.bot} />;
         case 'result': {
            const { result } = item;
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
                        </Text>
                     </View>
                     <Icon name="ChevronRight" color={colors.muted} />
                  </View>
               </Card>
            );
         }
      }
   };
   return (
      <Screen
         onBack={() => replace({ name: 'hosts' })}
         title={tab === 'worktrees' ? hostName(host) : tab === 'activity' ? 'Activity' : 'Bots'}
         subtitle={
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
               <Dot color={statusColor(status)} size={7} />
               <Text style={{ color: colors.muted, fontSize: 12 }}>
                  {tab !== 'worktrees' ? hostName(host) + ' · ' : ''}
                  {statusLine(status)}
               </Text>
            </View>
         }
         footer={<Tabs hostId={hostId} tab={tab} />}
      >
         {status !== 'online' && (
            <Pressable
               onPress={() => reconnect(hostId)}
               style={{ margin: 12, padding: 11, borderRadius: 10, borderWidth: 1, borderColor: colors.border }}
            >
               <Text style={{ color: colors.text, fontSize: 13 }}>
                  {status === 'refused'
                     ? 'This computer revoked access. Pair it again.'
                     : 'Computer offline. Reconnecting automatically. Tap to retry now.'}
               </Text>
            </Pressable>
         )}
         <FlatList
            key={tab}
            data={rows}
            renderItem={renderRow}
            contentContainerStyle={{ padding: 16, gap: 12 }}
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
               status !== 'online' ? undefined : !(tab === 'activity' ? activity : view) ? (
                  <Empty title="Loading…" />
               ) : tab === 'worktrees' ? (
                  <Empty title="No sessions yet">Open a worktree in AI Workspace on your computer.</Empty>
               ) : tab === 'bots' ? (
                  <Empty title="No bots yet">Create a bot in AI Workspace on your computer.</Empty>
               ) : (
                  <Empty title="No matching activity" />
               )
            }
         />
      </Screen>
   );
}

function BotCard({ hostId, bot }: { hostId: string; bot: BotSummary }) {
   const { colors } = useColors();
   return (
      <Card onPress={() => navigate({ name: 'bot', hostId, botId: bot.id })} accent={bot.needsYou ? STATE.needs : undefined}>
         <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
            <Letter letter={bot.name} />
            <Text style={{ flex: 1, color: colors.text, fontWeight: '600', fontSize: 15 }}>{bot.name}</Text>
            <Text style={{ color: colors.muted, fontSize: 12 }}>{ago(bot.lastActivityAt)}</Text>
         </View>
         <Text numberOfLines={2} style={{ color: bot.needsYou ? colors.attention : colors.muted, fontSize: 13 }}>
            {[bot.needsYou ? `${bot.needsYou} needs you` : '', bot.working ? `${bot.working} working` : '', bot.lastText]
               .filter(Boolean)
               .join(' · ') || 'No activity'}
         </Text>
      </Card>
   );
}

// ---- A worktree: its chats and terminals. VI: Một worktree: các chat và terminal của nó.

export function Session({ hostId, worktreeId, tabId, draft }: { hostId: string; worktreeId: string; tabId?: string; draft?: string }) {
   const { colors } = useColors();
   const worktree = useStore((state) => state.homes[hostId]?.worktrees.find(({ id }) => id === worktreeId));
   const tabs = worktree?.tabs ?? [];
   const chats = tabs.filter(({ kind }) => kind === 'chat');
   const [chosen, setChosen] = useState(tabId);
   const current = chats.find(({ chatId }) => chatId === chosen) ?? chats[0];
   const chatId = current?.chatId ?? chosen;
   return (
      <Screen onBack={back} title={worktree?.name ?? 'Chat'} subtitle={worktree?.repo}>
         <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={{ flexGrow: 0, borderBottomWidth: 1, borderColor: colors.border }}
            contentContainerStyle={{ gap: 6, padding: 8 }}
         >
            {tabs.map((tab) => (
               <Chip
                  key={tab.id}
                  dot={stateColor(tab.status)}
                  selected={tab.chatId === chatId}
                  onPress={() =>
                     tab.kind === 'terminal' && tab.ptyId
                        ? navigate({ name: 'terminal', hostId, ptyId: tab.ptyId, title: worktree?.name ?? 'Terminal' })
                        : setChosen(tab.chatId)
                  }
               >
                  {tab.kind === 'chat' ? (AGENT_NAMES[tab.agent ?? ''] ?? tab.label) : `Terminal · ${tab.label}`}
               </Chip>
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
   return (
      <Screen onBack={back} title={title} subtitle="Terminal">
         <Terminal hostId={hostId} ptyId={ptyId} />
      </Screen>
   );
}

// ---- A bot. VI: Một bot.

export function Bot({ hostId, botId, draft }: { hostId: string; botId: string; draft?: string }) {
   const { colors } = useColors();
   const bot = useStore((state) => state.homes[hostId]?.bots.find(({ id }) => id === botId));
   const needs = useStore((state) => state.homes[hostId]?.needs);
   const text = draft;
   if (!bot) {
      return (
         <Screen onBack={back} title="Bot">
            <Empty title="Bot not found" />
         </Screen>
      );
   }
   const mine = (needs ?? []).filter((need) => need.kind === 'bot' && need.botId === botId);
   return (
      <Screen onBack={back} title={bot.name} subtitle="Home Chat">
         {(!!mine.length || !!bot.suggestions.length) && (
            <ScrollView style={{ flexGrow: 0, maxHeight: '38%' }} contentContainerStyle={{ padding: 12, gap: 10 }}>
               {mine.map((need) => (
                  <NeedCard key={need.kind === 'bot' ? `${need.number}` : ''} hostId={hostId} need={need} />
               ))}
               {!!bot.suggestions.length && <Section>Suggestions</Section>}
               {bot.suggestions.map((suggestion) => (
                  <Card key={suggestion.id}>
                     <Text style={{ color: colors.text, fontWeight: '600' }}>{suggestion.title}</Text>
                     {!!suggestion.why && <Text style={{ color: colors.muted, fontSize: 12 }}>{suggestion.why}</Text>}
                     <View style={{ flexDirection: 'row', gap: 8 }}>
                        <Button
                           small
                           variant="primary"
                           label="Start"
                           onPress={() =>
                              void call(hostId, 'bots.startSuggestion', suggestion.id).then(
                                 () => refresh(hostId, 0),
                                 (cause: Error) => Alert.alert('Could not send', cause.message)
                              )
                           }
                        />
                        <Button
                           small
                           label="Dismiss"
                           onPress={() => void call(hostId, 'bots.dismissSuggestion', suggestion.id).then(() => refresh(hostId, 0))}
                        />
                     </View>
                  </Card>
               ))}
            </ScrollView>
         )}
         <Chat
            key={`${bot.homeChatId}:${text ?? ''}`}
            hostId={hostId}
            chatId={bot.homeChatId}
            worktreeId={`bot::${bot.folder}`}
            agent={bot.agent}
            draft={text}
         />
      </Screen>
   );
}

// ---- Settings. VI: Cài đặt.

export function Settings() {
   const { colors } = useColors();
   const hosts = useStore((state) => state.hosts);
   const settings = useStore((state) => state.settings);
   const [expanded, setExpanded] = useState<string>();
   const [naming, setNaming] = useState<{ id: string; label: string }>();
   const row = { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 10, padding: 12 };
   return (
      <Screen onBack={back} title="Settings" subtitle="Flowie AI">
         <ScrollView contentContainerStyle={{ padding: 16, gap: 18 }} keyboardShouldPersistTaps="handled">
            <View style={{ gap: 8 }}>
               <Section>Paired computers</Section>
               <Group>
                  {hosts.map((host) => (
                     <View key={host.id} style={{ paddingHorizontal: 12, borderBottomColor: colors.border, borderBottomWidth: 1 }}>
                        <Pressable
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
                                                { text: 'Forget', style: 'destructive', onPress: () => void forget(host.id) },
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
