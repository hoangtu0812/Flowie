// The phone app's screens, as the prototype on the UI Map (DTD-1688) draws them: the paired computers,
// pairing, a computer's home (what needs you, worktrees, activity, bots), a worktree's chats and
// terminals, a bot, and settings.
// VI: Các màn của app điện thoại, đúng như prototype trên UI Map (DTD-1688): các máy đã ghép đôi, ghép đôi, trang
// VI: chính của một máy (việc cần bạn, worktree, activity, bot), chat và terminal của một worktree, bot, và cài đặt.
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useEffect, useRef, useState } from 'react';
import { Alert, Pressable, RefreshControl, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import { expo } from '../app.json';
import { Chat } from './chat';
import { needKey, type BotSummary, type NeedItem, type OverviewTab, type OverviewWorktree } from './protocol';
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
import { ago, AGENT_NAMES, Button, Card, Chip, Dot, Empty, Letter, Screen, Section, stateColor } from './ui';

const statusLine = (status?: string) =>
   status === 'online' ? 'Trực tuyến' : status === 'connecting' ? 'Đang kết nối…' : status === 'refused' ? 'Đã bị thu hồi' : 'Ngoại tuyến';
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
         title="Flowie AI"
         right={
            <Pressable accessibilityLabel="Cài đặt" onPress={() => navigate({ name: 'settings' })} hitSlop={12}>
               <Text style={{ color: colors.text, fontSize: 20 }}>⚙</Text>
            </Pressable>
         }
      >
         {hosts.length ? (
            <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }}>
               <Section>Máy tính đã ghép đôi</Section>
               {hosts.map((host) => {
                  const view = homes[host.id];
                  const online = status[host.id] === 'online';
                  return (
                     <Card key={host.id} onPress={() => navigate({ name: 'host', hostId: host.id, tab: 'worktrees' })}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                           <View style={{ alignItems: 'center' }}>
                              <View style={{ width: 21, height: 14, borderWidth: 2, borderColor: colors.muted, borderRadius: 3 }} />
                              <View style={{ width: 2, height: 3, backgroundColor: colors.muted }} />
                              <View style={{ width: 11, height: 2, backgroundColor: colors.muted }} />
                           </View>
                           <View style={{ flex: 1 }}>
                              <Text numberOfLines={1} style={{ color: colors.text, fontWeight: '600', fontSize: 15 }}>
                                 {hostName(host)}
                              </Text>
                              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                 <Dot color={statusColor(status[host.id])} size={7} />
                                 <Text style={{ color: colors.muted, fontSize: 12 }}>
                                    {statusLine(status[host.id])}
                                    {!online && host.lastSeen ? ` · thấy lần cuối ${ago(host.lastSeen)} trước` : ''}
                                 </Text>
                              </View>
                           </View>
                           <Text style={{ color: colors.muted, fontSize: 20 }}>›</Text>
                        </View>
                        {online && view && (
                           <View style={{ flexDirection: 'row', gap: 8 }}>
                              {!!view.needs.length && <Chip dot={STATE.needs}>{view.needs.length} cần bạn</Chip>}
                              <Chip dot={STATE.working}>{view.sessions} phiên đang chạy</Chip>
                           </View>
                        )}
                     </Card>
                  );
               })}
               <Button variant="primary" label="Ghép máy mới" onPress={() => navigate({ name: 'pair' })} style={{ marginTop: 6 }} />
               <Text style={{ color: colors.muted, fontSize: 12, textAlign: 'center' }}>
                  Mọi dữ liệu giữa điện thoại và máy tính được mã hoá đầu cuối.
               </Text>
            </ScrollView>
         ) : (
            <Empty title="Chưa ghép đôi máy nào">
               <Text style={{ color: colors.muted, textAlign: 'center' }}>
                  Trên máy tính, mở Flowie › AI Workspace › Mobile để hiện mã QR.
               </Text>
               <Button variant="primary" label="Ghép với máy tính" onPress={() => navigate({ name: 'pair' })} style={{ marginTop: 10 }} />
            </Empty>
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
            if (hostId) replace({ name: 'host', hostId, tab: 'worktrees' });
            else setProblem(why ?? '');
         })
         .finally(() => {
            lock.current = false;
            setBusy(false);
         });
   };
   return (
      <Screen title="Ghép với máy tính" onBack={back}>
         <ScrollView contentContainerStyle={{ padding: 16, gap: 14 }} keyboardShouldPersistTaps="handled">
            <View style={{ gap: 3 }}>
               {[
                  'Trên máy tính mở Flowie › AI Workspace › Mobile.',
                  'Chọn Cùng mạng hoặc Tailscale.',
                  'Quét mã QR hiện trên màn hình.',
               ].map((step, index) => (
                  <Text key={step} style={{ color: colors.text, fontSize: 14 }}>
                     {index + 1}. {step}
                  </Text>
               ))}
            </View>
            {permission?.granted ? (
               <View style={{ height: 280, borderRadius: 12, overflow: 'hidden', backgroundColor: colors.terminal }}>
                  <CameraView style={{ flex: 1 }} barcodeScannerSettings={{ barcodeTypes: ['qr'] }} onBarcodeScanned={({ data }) => use(data)} />
               </View>
            ) : (
               <Button label="Dùng camera để quét" onPress={() => void ask()} />
            )}
            <Text style={{ color: colors.muted, textAlign: 'center', fontSize: 12 }}>hoặc dán mã</Text>
            <TextInput
               value={code}
               onChangeText={setCode}
               autoCapitalize="none"
               autoCorrect={false}
               placeholder="flowie://pair?code=…"
               placeholderTextColor={colors.muted}
               style={{ borderWidth: 1, borderColor: problem ? STATE.failed : colors.border, borderRadius: 8, paddingHorizontal: 11, minHeight: 42, color: colors.text }}
            />
            {!!problem && <Text style={{ color: colors.error, fontSize: 13 }}>{problem}</Text>}
            <Button variant="primary" label={busy ? 'Đang ghép đôi…' : 'Ghép đôi'} busy={busy} disabled={!code.trim()} onPress={() => use(code)} />
            <Text style={{ color: colors.muted, fontSize: 12 }}>
               Mã chỉ dùng một lần. Khoá của điện thoại được giữ trong kho khoá của máy; máy tính có thể thu hồi bất cứ lúc nào.
            </Text>
         </ScrollView>
      </Screen>
   );
}

// ---- A computer's home. VI: Trang chính của một máy.

function Tabs({ hostId, tab }: { hostId: string; tab: string }) {
   const { colors } = useColors();
   const items: [Extract<Route, { name: 'host' }>['tab'] | 'settings', string, string][] = [
      ['worktrees', '⎇', 'Worktrees'],
      ['activity', '', 'Activity'],
      ['bots', '✦', 'Bots'],
      ['settings', '⚙', 'Settings'],
   ];
   return (
      <View style={{ flexDirection: 'row', borderTopWidth: 1, borderColor: colors.border, backgroundColor: colors.card }}>
         {items.map(([key, icon, label]) => (
            <Pressable
               key={key}
               style={{ flex: 1, alignItems: 'center', paddingVertical: 8, gap: 2 }}
               onPress={() => (key === 'settings' ? navigate({ name: 'settings' }) : replace({ name: 'host', hostId, tab: key }))}
            >
               <View style={{ minHeight: 21, alignItems: 'center', justifyContent: 'center' }}>
                  {key === 'activity' ? (
                     <>
                        <View style={{ width: 13, height: 13, borderWidth: 1.5, borderBottomWidth: 0, borderTopLeftRadius: 7, borderTopRightRadius: 7, borderColor: key === tab ? colors.text : colors.muted }} />
                        <View style={{ width: 17, height: 1.5, backgroundColor: key === tab ? colors.text : colors.muted }} />
                        <View style={{ width: 4, height: 2, marginTop: 1, borderRadius: 1, backgroundColor: key === tab ? colors.text : colors.muted }} />
                     </>
                  ) : (
                     <Text style={{ fontSize: 16, color: key === tab ? colors.text : colors.muted }}>{icon}</Text>
                  )}
               </View>
               <Text style={{ fontSize: 11, color: key === tab ? colors.text : colors.muted }}>{label}</Text>
            </Pressable>
         ))}
      </View>
   );
}

// One thing that needs the person, answered where it is. VI: Một việc cần người dùng, trả lời ngay tại chỗ.
function NeedCard({ hostId, need }: { hostId: string; need: NeedItem }) {
   const { colors } = useColors();
   const [busy, setBusy] = useState(false);
   const act = (job: Promise<unknown>) => {
      setBusy(true);
      void job.then(
         () => refresh(hostId, 0),
         (cause: Error) => Alert.alert('Không gửi được', cause.message)
      ).finally(() => setBusy(false));
   };
   if (need.kind === 'approval') {
      return (
         <Card accent={STATE.needs}>
            <Text style={{ color: colors.muted, fontSize: 12 }}>
               {AGENT_NAMES[need.agent] ?? need.agent} · {need.worktree}
            </Text>
            <Text style={{ color: colors.text, fontWeight: '600' }}>
               {need.tool === 'Bash' ? 'Chạy lệnh?' : need.tool === 'ExitPlanMode' ? 'Kế hoạch chờ duyệt' : need.tool === 'AskUserQuestion' ? 'Agent hỏi bạn' : `Dùng ${need.tool}?`}
            </Text>
            {!!need.detail && (
               <Text numberOfLines={3} style={{ fontFamily: MONO, fontSize: 12, color: colors.text, backgroundColor: colors.subtle, borderRadius: 6, padding: 7 }}>
                  {need.detail}
               </Text>
            )}
            <View style={{ flexDirection: 'row', gap: 7 }}>
               {need.tool !== 'AskUserQuestion' && need.tool !== 'ExitPlanMode' && (
                  <>
                     <Button small variant="primary" label="Allow" disabled={busy} onPress={() => act(call(hostId, 'chat.answer', need.chatId, need.approvalId, { decision: 'allow' }))} />
                     <Button small label="Deny" disabled={busy} onPress={() => act(call(hostId, 'chat.answer', need.chatId, need.approvalId, { decision: 'deny' }))} />
                  </>
               )}
               <View style={{ flex: 1 }} />
               <Button small variant="ghost" label="Mở chat" onPress={() => openPlace(hostId, need.worktreeId, need.chatId)} />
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
            <Text style={{ color: colors.text, fontWeight: '600' }}>Agent trong terminal chờ duyệt</Text>
            {!!need.detail && (
               <Text numberOfLines={3} style={{ fontFamily: MONO, fontSize: 12, color: colors.text, backgroundColor: colors.subtle, borderRadius: 6, padding: 7 }}>
                  {need.detail}
               </Text>
            )}
            <View style={{ flexDirection: 'row', gap: 7 }}>
               <View style={{ flex: 1 }} />
               <Button small variant="primary" label="Mở terminal" onPress={() => navigate({ name: 'terminal', hostId, ptyId: need.ptyId, title: need.worktree })} />
            </View>
         </Card>
      );
   }
   return (
      <Card accent={STATE.needs}>
         <Text style={{ color: colors.muted, fontSize: 12 }}>
            {need.bot} · #{need.number} {need.title}
         </Text>
         <Text style={{ color: colors.text, fontWeight: '600' }}>{need.ask}</Text>
         <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>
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
            <View style={{ flex: 1 }} />
            <Button small variant="ghost" label="Mở bot" onPress={() => navigate({ name: 'bot', hostId, botId: need.botId })} />
         </View>
      </Card>
   );
}

function WorktreeCard({ hostId, worktree }: { hostId: string; worktree: OverviewWorktree }) {
   const { colors } = useColors();
   const order = ['waiting', 'failed', 'working', 'starting', 'running'];
   const tabs = worktree.tabs.map(withAgentState);
   const top = [...tabs].sort((a, b) => (order.indexOf(a.status) + 1 || 9) - (order.indexOf(b.status) + 1 || 9))[0];
   const open = (tab: OverviewTab) =>
      tab.kind === 'terminal' && tab.ptyId
         ? navigate({ name: 'terminal', hostId, ptyId: tab.ptyId, title: worktree.name })
         : navigate({ name: 'session', hostId, worktreeId: worktree.id, tabId: tab.chatId });
   return (
      <Card onPress={() => (worktree.tabs.length === 1 ? open(worktree.tabs[0]) : navigate({ name: 'session', hostId, worktreeId: worktree.id }))}>
         <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Dot color={stateColor(top?.status)} />
            <Text numberOfLines={1} style={{ flex: 1, color: colors.text, fontWeight: '600', fontSize: 15 }}>
               {worktree.name}
            </Text>
         </View>
         {tabs.map((tab) => (
            <View key={tab.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
               {tab.kind === 'chat' ? <Letter letter={AGENT_NAMES[tab.agent ?? ''] ?? 'C'} /> : <Text style={{ color: colors.muted, width: 20, textAlign: 'center' }}>›_</Text>}
               <Text numberOfLines={1} style={{ flex: 1, color: colors.text, fontSize: 13 }}>
                  {tab.kind === 'chat' ? AGENT_NAMES[tab.agent ?? ''] ?? 'Chat' : 'Terminal'} · {tab.label}
               </Text>
               <Text style={{ color: tab.status === 'waiting' ? colors.attention : colors.muted, fontSize: 12 }}>
                  {tab.status === 'waiting' ? 'chờ bạn' : tab.status === 'working' || tab.status === 'starting' ? 'đang làm' : tab.status === 'running' ? 'đang chạy' : tab.status === 'failed' ? 'lỗi' : tab.status === 'ended' ? 'đã dừng' : 'xong'}
               </Text>
            </View>
         ))}
      </Card>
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
   return (
      <Screen
         onBack={() => replace({ name: 'hosts' })}
         title={hostName(host)}
         subtitle={
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
               <Dot color={statusColor(status)} size={7} />
               <Text style={{ color: colors.muted, fontSize: 12 }}>{statusLine(status)}</Text>
            </View>
         }
         footer={<Tabs hostId={hostId} tab={tab} />}
      >
         {status !== 'online' && (
            <Pressable onPress={() => reconnect(hostId)} style={{ margin: 12, padding: 11, borderRadius: 10, borderWidth: 1, borderColor: colors.border }}>
               <Text style={{ color: colors.text, fontSize: 13 }}>
                  {status === 'refused'
                     ? 'Máy tính đã thu hồi điện thoại này. Hãy ghép đôi lại.'
                     : 'Không tới được máy tính. Điện thoại sẽ tự thử lại; bấm để thử ngay.'}
               </Text>
            </Pressable>
         )}
         <ScrollView contentContainerStyle={{ padding: 14, gap: 12 }} refreshControl={<RefreshControl refreshing={false} onRefresh={reload} />}>
            {tab === 'worktrees' && (
               <>
                  {!!view?.needs.length && (
                     <>
                        <Section color={colors.attention}>Cần bạn · {view.needs.length}</Section>
                        {view.needs.map((need) => (
                           <NeedCard key={needKey(need)} hostId={hostId} need={need} />
                        ))}
                     </>
                  )}
                  {[...byRepo].map(([repo, worktrees]) => (
                     <View key={repo} style={{ gap: 8 }}>
                        <Section>{repo}</Section>
                        {worktrees.map((worktree) => (
                           <WorktreeCard key={worktree.id} hostId={hostId} worktree={worktree} />
                        ))}
                     </View>
                  ))}
                  {view && !view.worktrees.length && (
                     <Empty title="Chưa có chat hay terminal nào đang mở">Mở một worktree trong AI Workspace trên máy tính.</Empty>
                  )}
               </>
            )}
            {tab === 'activity' && (
               <>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                     {(
                        [
                           ['all', 'All'],
                           ['needs', `Needs you ${activity?.todo.length ?? 0}`],
                           ['done', 'Done'],
                           ['failed', 'Failed'],
                        ] as const
                     ).map(([key, label]) => (
                        <Chip key={key} selected={filter === key} onPress={() => setFilter(key)}>
                           {label}
                        </Chip>
                     ))}
                  </ScrollView>
                  {(filter === 'all' || filter === 'needs') && !!activity?.todo.length && (
                     <>
                        <Section>To do</Section>
                        {activity.todo.map((need) => (
                           <NeedCard key={needKey(need)} hostId={hostId} need={need} />
                        ))}
                     </>
                  )}
                  {filter !== 'needs' && (
                     <>
                        <Section>Earlier</Section>
                        {(activity?.earlier ?? [])
                           .filter(({ failed }) => filter === 'all' || (filter === 'failed') === failed)
                           .map((result) => (
                              <Card key={`${result.chatId}-${result.at}`} onPress={() => openPlace(hostId, result.worktreeId, result.chatId)}>
                                 <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                                    <Dot color={result.failed ? STATE.failed : STATE.done} />
                                    <Text numberOfLines={1} style={{ flex: 1, color: colors.text, fontWeight: '600' }}>
                                       {AGENT_NAMES[result.agent] ?? result.agent} {result.failed ? '· Last turn failed' : 'finished'} · {result.worktree}
                                    </Text>
                                    <Text style={{ color: colors.muted, fontSize: 12 }}>{ago(result.at)}</Text>
                                 </View>
                                 {!!result.text && (
                                    <Text numberOfLines={2} style={{ color: colors.muted, fontSize: 13 }}>
                                       {result.text}
                                    </Text>
                                 )}
                              </Card>
                           ))}
                        {!activity?.earlier.length && <Text style={{ color: colors.muted }}>Chưa có lượt nào kết thúc từ khi máy tính mở Flowie.</Text>}
                     </>
                  )}
               </>
            )}
            {tab === 'bots' && (
               <>
                  {(view?.bots ?? []).map((bot) => (
                     <BotCard key={bot.id} hostId={hostId} bot={bot} />
                  ))}
                  {view && !view.bots.length && <Empty title="Chưa có bot nào">Tạo bot trong AI Workspace trên máy tính (Bots › +).</Empty>}
               </>
            )}
         </ScrollView>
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
            {[bot.needsYou ? `${bot.needsYou} needs you` : '', bot.working ? `${bot.working} working` : '', bot.lastText].filter(Boolean).join(' · ') || 'Chưa có gì'}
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
         <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, borderBottomWidth: 1, borderColor: colors.border }} contentContainerStyle={{ gap: 6, padding: 8 }}>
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
                  {tab.kind === 'chat' ? AGENT_NAMES[tab.agent ?? ''] ?? tab.label : `Terminal · ${tab.label}`}
               </Chip>
            ))}
         </ScrollView>
         {chatId ? (
            <Chat key={chatId} hostId={hostId} chatId={chatId} worktreeId={worktreeId} agent={current?.agent} draft={draft} />
         ) : (
            <Empty title="Worktree này chưa có chat">Mở terminal ở dải tab phía trên.</Empty>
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
            <Empty title="Không thấy bot này" />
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
                     <View style={{ flexDirection: 'row', gap: 7 }}>
                        <Button
                           small
                           variant="primary"
                           label="Start"
                           onPress={() =>
                              void call(hostId, 'bots.startSuggestion', suggestion.id).then(
                                 () => refresh(hostId, 0),
                                 (cause: Error) => Alert.alert('Không gửi được', cause.message)
                              )
                           }
                        />
                        <Button small label="Dismiss" onPress={() => void call(hostId, 'bots.dismissSuggestion', suggestion.id).then(() => refresh(hostId, 0))} />
                     </View>
                  </Card>
               ))}
            </ScrollView>
         )}
         <Chat key={`${bot.homeChatId}:${text ?? ''}`} hostId={hostId} chatId={bot.homeChatId} worktreeId={`bot::${bot.folder}`} agent={bot.agent} draft={text} />
      </Screen>
   );
}

// ---- Settings. VI: Cài đặt.

export function Settings() {
   const { colors } = useColors();
   const hosts = useStore((state) => state.hosts);
   const settings = useStore((state) => state.settings);
   const [naming, setNaming] = useState<{ id: string; label: string }>();
   const row = { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 10, padding: 12 };
   return (
      <Screen onBack={back} title="Settings">
         <ScrollView contentContainerStyle={{ padding: 16, gap: 18 }} keyboardShouldPersistTaps="handled">
            <View style={{ gap: 8 }}>
               <Section>Máy tính đã ghép đôi</Section>
               {hosts.map((host) => (
                  <Card key={host.id}>
                     {naming?.id === host.id ? (
                        <View style={{ flexDirection: 'row', gap: 8 }}>
                           <TextInput
                              autoFocus
                              value={naming.label}
                              onChangeText={(label) => setNaming({ id: host.id, label })}
                              style={{ flex: 1, borderWidth: 1, borderColor: colors.border, borderRadius: 8, paddingHorizontal: 10, color: colors.text, minHeight: 36 }}
                           />
                           <Button small variant="primary" label="Lưu" onPress={() => void rename(host.id, naming.label).then(() => setNaming(undefined))} />
                        </View>
                     ) : (
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                           <View style={{ flex: 1 }}>
                              <Text style={{ color: colors.text, fontWeight: '600' }}>{hostName(host)}</Text>
                              <Text style={{ color: colors.muted, fontSize: 12 }}>
                                 {host.label ? `${host.name} · ` : ''}ghép ngày {new Date(host.pairedAt).toLocaleDateString('vi-VN')}
                              </Text>
                           </View>
                           <Button small variant="ghost" label="Đổi tên" onPress={() => setNaming({ id: host.id, label: hostName(host) })} />
                           <Button
                              small
                              variant="ghost"
                              label="Quên…"
                              onPress={() =>
                                 Alert.alert(`Quên ${hostName(host)}?`, 'Điện thoại xoá khoá ghép đôi với máy này. Muốn dùng lại phải quét mã mới.', [
                                    { text: 'Huỷ', style: 'cancel' },
                                    { text: 'Quên', style: 'destructive', onPress: () => void forget(host.id) },
                                 ])
                              }
                           />
                        </View>
                     )}
                  </Card>
               ))}
               <Button label="Ghép máy mới" onPress={() => navigate({ name: 'pair' })} />
            </View>
            <View style={{ gap: 8 }}>
               <Section>Thông báo</Section>
               <View style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 12, backgroundColor: colors.card }}>
                  {(
                     [
                        ['needs', 'Agent cần bạn', 'Xin quyền, câu hỏi, kế hoạch chờ duyệt, câu hỏi của bot'],
                        ['done', 'Agent đã xong', ''],
                        ['failed', 'Lượt bị lỗi', ''],
                     ] as const
                  ).map(([key, title, hint], index) => (
                     <View key={key} style={[row, index > 0 && { borderTopWidth: 1, borderColor: colors.border }]}>
                        <View style={{ flex: 1 }}>
                           <Text style={{ color: colors.text }}>{title}</Text>
                           {!!hint && <Text style={{ color: colors.muted, fontSize: 12 }}>{hint}</Text>}
                        </View>
                        <Switch value={settings.notify[key]} onValueChange={(on) => void setSettings({ notify: { ...settings.notify, [key]: on } })} />
                     </View>
                  ))}
               </View>
               <Text style={{ color: colors.muted, fontSize: 12 }}>
                  Bấm vào thông báo thì mở đúng chat. Thông báo đến khi app còn chạy, kể cả ở nền; nếu hệ điều hành đã dừng app thì mở lại app để xem.
               </Text>
            </View>
            <View style={{ gap: 8 }}>
               <Section>Giao diện</Section>
               <View style={{ flexDirection: 'row', gap: 6 }}>
                  {(
                     [
                        ['system', 'Theo hệ thống'],
                        ['light', 'Sáng'],
                        ['dark', 'Tối'],
                     ] as const
                  ).map(([value, label]) => (
                     <Chip key={value} selected={settings.theme === value} onPress={() => void setSettings({ theme: value })}>
                        {label}
                     </Chip>
                  ))}
               </View>
            </View>
            <Text style={{ color: colors.muted, fontSize: 12, textAlign: 'center' }}>Flowie AI {expo.version} · giao thức 1 · {getState().hosts.length} máy</Text>
         </ScrollView>
      </Screen>
   );
}
