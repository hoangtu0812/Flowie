// The app's tabs after Orca's Feed and Bots: Agents (every chat of every computer online, by state), Usage
// (each agent's plan), Automations (every bot's schedules), and the sheets their + buttons open.
// VI: Các tab của app sau Feed và Bots của Orca: Agents (mọi chat của mọi máy online, theo trạng thái), Usage (gói của
// VI: từng agent), Automations (lịch của mọi bot), và các bảng mà nút + của chúng mở.
import { useEffect, useState } from 'react';
import { Alert, FlatList, Pressable, RefreshControl, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import { BotPicture, botMood, MOODS } from './bot-picture';
import { chatState } from './places';
import { needKey, type BotSummary, type HomeView, type NeedItem } from './protocol';
import { NeedCard, openPlace } from './screens';
import { call, hostName, isOld, navigate, refresh, useStore } from './store';
import { STATE, useColors } from './theme';
import { AgentIcon, ago, Button, Chip, Dot, Empty, Fab, Group, Heading, Icon, IconButton, Meter, Segments, Sheet, SheetRow, stateColor } from './ui';

type Online = { hostId: string; name: string; view: HomeView };

// Every computer online whose home came, with the name it shows. VI: Mọi máy online đã có trang chính, kèm tên hiển thị.
export function useOnline(): Online[] {
   const hosts = useStore((state) => state.hosts);
   const status = useStore((state) => state.status);
   const homes = useStore((state) => state.homes);
   return hosts.flatMap((host) => {
      const view = homes[host.id];
      return status[host.id] === 'online' && view ? [{ hostId: host.id, name: hostName(host), view }] : [];
   });
}

// The computers a tab reads, as Orca's line under the title: a dot and each name.
// VI: Các máy mà tab đang đọc, như dòng dưới tiêu đề của Orca: chấm và tên từng máy.
function Computers({ online }: { online: Online[] }) {
   const { colors } = useColors();
   return (
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12, paddingHorizontal: 4, paddingBottom: 8 }}>
         {online.map(({ hostId, name }) => (
            <View key={hostId} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
               <Dot color={STATE.done} size={9} />
               <Text style={{ color: colors.muted, fontSize: 15 }}>{name}</Text>
            </View>
         ))}
      </View>
   );
}

// ---- Agents. VI: Agents.

// One chat as the Agents tab lists it. VI: Một chat như tab Agents liệt kê.
type AgentChat = {
   key: string;
   hostId: string;
   worktreeId: string;
   chatId: string;
   title: string;
   state: string;
   at?: number;
   text?: string;
   agent?: string;
   bot?: BotSummary;
   source: string;
};

// The groups of the Agents tab, most urgent first. VI: Các nhóm của tab Agents, cấp bách nhất trước.
const GROUPS = [
   ['waiting', 'Needs you'],
   ['working', 'Working'],
   ['failed', 'Failed'],
   ['done', 'Done'],
   ['idle', 'Idle'],
] as const;
type Group = (typeof GROUPS)[number][0];
const groupOf = (state: string): Group =>
   state === 'waiting' ? 'waiting' : ['working', 'thinking', 'starting', 'running'].includes(state) ? 'working' : state === 'failed' ? 'failed' : state === 'done' ? 'done' : 'idle';

// Every chat of a computer: worktree chats, each bot's Home Chat, its other chats and its workers; one row per
// chat. The last words come from the turns Activity keeps, or the bot's own last message for a Home Chat.
// VI: Mọi chat của một máy: chat của worktree, Home Chat của từng bot, các chat khác và worker của nó; mỗi chat một
// VI: dòng. Câu cuối lấy từ các lượt Activity giữ, hoặc tin cuối của bot với Home Chat.
export function agentChats(hostId: string, view: HomeView, said: Map<string, { text: string; at: number; failed: boolean }>): AgentChat[] {
   const found = new Map<string, AgentChat>();
   const add = (chat: Omit<AgentChat, 'key' | 'hostId'>) => {
      if (!found.has(chat.chatId)) found.set(chat.chatId, { ...chat, key: `${hostId}:${chat.chatId}`, hostId, text: chat.text ?? said.get(chat.chatId)?.text, at: said.get(chat.chatId)?.at ?? chat.at });
   };
   for (const bot of view.bots) {
      add({ worktreeId: 'bot::' + bot.folder, chatId: bot.homeChatId, title: 'Home', state: botMood(bot), at: bot.lastActivityAt, text: bot.lastText || undefined, bot, source: bot.name });
      for (const session of bot.sessions ?? []) {
         add({ worktreeId: session.worktreeId, chatId: session.chatId, title: session.title || 'Chat', state: session.state, at: session.at, agent: session.agent, source: session.worker ? `${bot.name} · worker` : bot.name, bot: session.worker ? undefined : bot });
      }
   }
   for (const tree of view.worktrees) {
      for (const tab of tree.tabs) {
         if (tab.kind !== 'chat' || !tab.chatId) continue;
         const last = said.get(tab.chatId);
         add({ worktreeId: tree.id, chatId: tab.chatId, title: tab.label || tree.name, state: chatState(tab.status, last), at: tree.at, agent: tab.agent, source: tree.branch || tree.name });
      }
   }
   return [...found.values()];
}

export function Agents({ newChat }: { newChat: () => void }) {
   const { colors } = useColors();
   const online = useOnline();
   const activity = useStore((state) => state.activity);
   const [query, setQuery] = useState('');
   const [only, setOnly] = useState<Group | 'all'>('all');
   const [filtering, setFiltering] = useState(false);
   const many = online.length > 1;
   const words = query.trim().toLowerCase();
   const chats = online.flatMap(({ hostId, name, view }) => {
      const said = new Map<string, { text: string; at: number; failed: boolean }>();
      for (const result of [...(activity[hostId]?.earlier ?? [])].reverse()) said.set(result.chatId, { text: result.text, at: result.at, failed: result.failed });
      return agentChats(hostId, view, said).map((chat) => (many ? { ...chat, source: `${chat.source} · ${name}` } : chat));
   });
   const shown = chats
      .filter((chat) => only === 'all' || groupOf(chat.state) === only)
      .filter((chat) => !words || [chat.title, chat.text ?? '', chat.source].some((one) => one.toLowerCase().includes(words)))
      .sort((a, b) => (b.at ?? 0) - (a.at ?? 0));
   // Permission requests and terminal agents are answered here, as Activity's To do did; a bot's questions
   // are on its page.
   // VI: Yêu cầu cấp quyền và agent terminal được trả lời tại đây, như To do của Activity trước đây; câu hỏi của bot
   // VI: nằm trên trang của bot.
   const needs = words || (only !== 'all' && only !== 'waiting') ? [] : online.flatMap(({ hostId, name, view }) =>
      view.needs.filter((need) => need.kind !== 'bot').map((need) => ({ hostId, need, place: many ? name : undefined }))
   );
   type Row = { key: string } & ({ kind: 'need'; hostId: string; need: NeedItem; place?: string } | { kind: 'group'; group: Group; chats: AgentChat[] });
   const rows: Row[] = needs.map(({ hostId, need, place }) => ({ kind: 'need', key: `need:${hostId}:${needKey(need)}`, hostId, need, place }));
   for (const [group] of GROUPS) {
      const these = shown.filter((chat) => groupOf(chat.state) === group);
      if (these.length) rows.push({ kind: 'group', key: 'group:' + group, group, chats: these });
   }
   const reload = () => online.forEach(({ hostId }) => refresh(hostId, 0));
   return (
      <View style={{ flex: 1 }}>
         <FlatList
            data={rows}
            contentContainerStyle={{ padding: 16, paddingTop: 4, gap: 10 }}
            keyboardShouldPersistTaps="handled"
            refreshControl={<RefreshControl refreshing={false} onRefresh={reload} />}
            renderItem={({ item }) =>
               item.kind === 'need' ? (
                  <NeedCard hostId={item.hostId} need={item.need} place={item.place} />
               ) : (
                  <View style={{ gap: 6 }}>
                     <Heading title={GROUPS.find(([key]) => key === item.group)![1]} count={item.chats.length} />
                     <Group>
                        {item.chats.map((chat, index) => (
                           <AgentRow key={chat.key} chat={chat} first={!index} />
                        ))}
                     </Group>
                  </View>
               )
            }
            ListEmptyComponent={
               !online.length ? (
                  <Empty title="No computer online">Open Flowie on your computer, or pair one from the Feed.</Empty>
               ) : (
                  <Empty title={words || only !== 'all' ? 'No matching agents' : 'No agents yet'} />
               )
            }
         />
         <SearchBar value={query} onChange={setQuery} placeholder="Search agents" filter={() => setFiltering(true)} filtered={only !== 'all'} add={newChat} addLabel="New chat" />
         <Sheet title="Show" open={filtering} close={() => setFiltering(false)}>
            {([['all', 'All agents'], ...GROUPS] as const).map(([value, label]) => (
               <SheetRow
                  key={value}
                  icon={<Dot color={value === 'all' ? colors.muted : stateColor(value)} size={10} />}
                  label={label}
                  checked={only === value}
                  onPress={() => {
                     setOnly(value);
                     setFiltering(false);
                  }}
               />
            ))}
         </Sheet>
      </View>
   );
}

// A chat in the Agents tab: its dot, title, time, last words and where it runs.
// VI: Một chat trong tab Agents: chấm, tiêu đề, thời gian, câu cuối và nơi nó chạy.
function AgentRow({ chat, first }: { chat: AgentChat; first: boolean }) {
   const { colors } = useColors();
   return (
      <Pressable
         android_ripple={{ color: colors.border }}
         accessibilityRole="button"
         onPress={() => openPlace(chat.hostId, chat.worktreeId, chat.chatId)}
         style={{ flexDirection: 'row', gap: 14, paddingLeft: 16 }}
      >
         <View style={{ paddingTop: 21 }}>
            <Dot color={stateColor(chat.state)} size={10} />
         </View>
         {/* The line between rows starts at the text, as Orca's. VI: Đường kẻ giữa các dòng bắt đầu từ phần chữ, như Orca. */}
         <View style={{ flex: 1, gap: 3, paddingVertical: 14, paddingRight: 16, borderTopWidth: first ? 0 : 1, borderColor: colors.border }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
               <Text numberOfLines={1} style={{ flex: 1, color: colors.text, fontSize: 17, fontWeight: '600' }}>
                  {chat.title}
               </Text>
               <Text style={{ color: colors.muted, fontSize: 14 }}>{ago(chat.at)}</Text>
            </View>
            {!!chat.text && (
               <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 15 }}>
                  {chat.text}
               </Text>
            )}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
               {chat.bot ? <BotPicture bot={chat.bot} size={18} /> : <AgentIcon agent={chat.agent} size={16} />}
               <Text numberOfLines={1} style={{ flex: 1, color: colors.muted, fontSize: 14 }}>
                  {chat.source}
               </Text>
            </View>
         </View>
      </Pressable>
   );
}

// Orca's bottom bar of a list: the options button, a search pill and the round +.
// VI: Thanh dưới của danh sách như Orca: nút tuỳ chọn, ô tìm kiếm dạng viên thuốc và nút + tròn.
export function SearchBar({
   value,
   onChange,
   placeholder,
   filter,
   filtered,
   add,
   addLabel,
}: {
   value: string;
   onChange: (value: string) => void;
   placeholder: string;
   filter: () => void;
   filtered?: boolean;
   add: () => void;
   addLabel: string;
}) {
   const { colors } = useColors();
   return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 10 }}>
         <Pressable
            accessibilityRole="button"
            accessibilityLabel={filtered ? 'Options, some hidden' : 'Options'}
            onPress={filter}
            style={({ pressed }) => ({
               width: 56,
               height: 56,
               borderRadius: 28,
               alignItems: 'center',
               justifyContent: 'center',
               backgroundColor: filtered ? colors.primary : colors.subtle,
               opacity: pressed ? 0.7 : 1,
            })}
         >
            <Icon name="SlidersHorizontal" size={24} color={filtered ? colors.onPrimary : colors.text} />
         </Pressable>
         <View
            style={{
               flex: 1,
               flexDirection: 'row',
               alignItems: 'center',
               gap: 8,
               height: 56,
               paddingLeft: 18,
               borderRadius: 28,
               borderWidth: 1,
               borderColor: colors.border,
               backgroundColor: colors.subtle,
            }}
         >
            <Icon name="Search" size={20} color={colors.muted} />
            <TextInput
               accessibilityLabel={placeholder}
               value={value}
               onChangeText={onChange}
               placeholder={placeholder}
               placeholderTextColor={colors.muted}
               autoCorrect={false}
               style={{ flex: 1, fontSize: 17, color: colors.text, paddingVertical: 8 }}
            />
            {!!value && <IconButton name="X" label="Clear search" onPress={() => onChange('')} />}
         </View>
         <Fab accessibilityLabel={addLabel} onPress={add} />
      </View>
   );
}

// ---- Usage. VI: Usage.

const AGENT_TITLES: Record<string, string> = { claude: 'Claude', codex: 'Codex', antigravity: 'Antigravity', opencode: 'OpenCode' };
const PROBLEMS: Record<string, string> = {
   'not-signed-in': 'Not signed in',
   expired: 'Sign-in expired',
   network: 'Could not reach the service',
   'rate-limited': 'Checked too often, trying later',
   unavailable: 'Usage unavailable',
};
// Desktop's window names as Orca's short ones: "5 hours" is 5h, "Weekly" 7d, a model's week its model.
// VI: Tên cửa sổ của Desktop thành tên ngắn như Orca: "5 hours" là 5h, "Weekly" là 7d, tuần của model là tên model.
const shortWindow = (label: string) => label.replace(/^5 hours?$/i, '5h').replace(/^Weekly$/i, '7d').replace(/^Weekly · /i, '');

// "3h 22m", "5d 16h" until a time. VI: "3h 22m", "5d 16h" tới một thời điểm.
export function until(at?: number) {
   if (!at) return '';
   const minutes = Math.max(0, Math.round((at - Date.now()) / 60_000));
   const hours = Math.floor(minutes / 60);
   const days = Math.floor(hours / 24);
   return days ? `${days}d ${hours % 24}h` : hours ? `${hours}h ${minutes % 60}m` : `${minutes}m`;
}

export function UsageTab() {
   const { colors } = useColors();
   const online = useOnline();
   const usage = useStore((state) => state.usage);
   return (
      <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 0, gap: 10 }}>
         {!online.length && <Empty title="No computer online">Open Flowie on your computer, or pair one from the Feed.</Empty>}
         {online.map(({ hostId, name }) => {
            const list = usage[hostId];
            return (
               <View key={hostId} style={{ gap: 10 }}>
                  <Computers online={[{ hostId, name } as Online]} />
                  {list === 'old' ? (
                     <Empty title="Update Flowie Desktop">This computer's Flowie Desktop is too old to show usage on the phone.</Empty>
                  ) : !list ? (
                     <Empty title="Loading…" />
                  ) : !list.length ? (
                     <Empty title="No agents to show">Turn on usage for an agent in Flowie Desktop's Usage settings.</Empty>
                  ) : (
                     list.map((one) => (
                        <View key={one.agent} style={{ gap: 6 }}>
                           <Heading
                              title={AGENT_TITLES[one.agent] ?? one.agent}
                              right={
                                 <Text style={{ color: colors.muted, fontSize: 14 }}>{one.checkedAt ? `Updated ${ago(one.checkedAt)} ago` : 'Not checked'}</Text>
                              }
                           />
                           <Group>
                              <View style={{ padding: 16, gap: 14 }}>
                                 <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                                    <View style={{ width: 40, height: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.subtle }}>
                                       <AgentIcon agent={one.agent} size={22} />
                                    </View>
                                    <View style={{ flex: 1 }}>
                                       <Text style={{ color: colors.text, fontSize: 17 }}>{one.plan ?? 'System default'}</Text>
                                       <Text style={{ color: colors.muted, fontSize: 14 }}>
                                          {one.problem ? PROBLEMS[one.problem] ?? one.problem : "Use the agent's own login"}
                                       </Text>
                                    </View>
                                    {!one.problem && (
                                       <View style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, backgroundColor: colors.subtle }}>
                                          <Text style={{ color: colors.link, fontSize: 14 }}>Active</Text>
                                       </View>
                                    )}
                                 </View>
                                 {one.windows.map((window) => (
                                    <View key={window.key} style={{ gap: 4 }}>
                                       <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                                          <Text numberOfLines={1} style={{ width: 64, color: colors.text, fontSize: 15 }}>
                                             {shortWindow(window.label)}
                                          </Text>
                                          <Meter percent={window.usedPercent} />
                                          <Text style={{ width: 48, textAlign: 'right', color: colors.text, fontSize: 15 }}>{Math.round(window.usedPercent)}%</Text>
                                       </View>
                                       {!!window.resetsAt && <Text style={{ marginLeft: 76, color: colors.muted, fontSize: 13 }}>Resets in {until(window.resetsAt)}</Text>}
                                    </View>
                                 ))}
                                 {!one.windows.length && !one.problem && <Text style={{ color: colors.muted, fontSize: 13 }}>Reading usage…</Text>}
                              </View>
                           </Group>
                        </View>
                     ))
                  )}
               </View>
            );
         })}
      </ScrollView>
   );
}

// ---- Automations. VI: Automations.

export function AutomationsTab({ add }: { add: () => void }) {
   const { colors } = useColors();
   const online = useOnline();
   const all = online.flatMap(({ hostId, name, view }) =>
      view.bots.flatMap((bot) => (bot.automations ?? []).map((automation) => ({ hostId, name, bot, automation })))
   );
   const old = online.length > 0 && online.every(({ view }) => view.bots.length > 0 && view.bots.every((bot) => !bot.automations));
   return (
      <View style={{ flex: 1 }}>
         <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 0, gap: 10, paddingBottom: 96 }}>
            <Computers online={online} />
            {old ? (
               <Empty title="Update Flowie Desktop">This computer's Flowie Desktop is too old to show automations on the phone.</Empty>
            ) : !all.length ? (
               <View style={{ alignItems: 'center', gap: 10, paddingTop: 48, paddingHorizontal: 32 }}>
                  <Icon name="CalendarClock" size={40} color={colors.muted} />
                  <Text style={{ color: colors.text, fontSize: 20, fontWeight: '700' }}>No automations yet</Text>
                  <Text style={{ color: colors.muted, fontSize: 16, textAlign: 'center' }}>Schedule an agent to work on this computer.</Text>
               </View>
            ) : (
               <Group>
                  {all.map(({ hostId, name, bot, automation }, index) => (
                     <AutomationRow
                        key={`${hostId}:${automation.id}`}
                        hostId={hostId}
                        bot={bot}
                        automation={automation}
                        first={!index}
                        place={online.length > 1 ? name : undefined}
                     />
                  ))}
               </Group>
            )}
         </ScrollView>
         {online.length > 0 && !old && <Fab float accessibilityLabel="New automation" onPress={add} />}
      </View>
   );
}

// An automation with its schedule and switch; the switch turns it on or off on the computer.
// VI: Một automation kèm lịch và công tắc; công tắc bật hoặc tắt nó trên máy tính.
export function AutomationRow({
   hostId,
   bot,
   automation,
   first,
   place,
}: {
   hostId: string;
   bot?: BotSummary;
   automation: NonNullable<BotSummary['automations']>[number];
   first: boolean;
   place?: string;
}) {
   const { colors } = useColors();
   const [busy, setBusy] = useState(false);
   const toggle = (on: boolean) => {
      setBusy(true);
      void call(hostId, 'mobile.setAutomation', automation.id, on)
         .then(
            () => refresh(hostId, 0),
            (cause: Error) => Alert.alert('Could not change the automation', isOld(cause) ? 'Update Flowie Desktop on this computer.' : cause.message)
         )
         .finally(() => setBusy(false));
   };
   return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderTopWidth: first ? 0 : 1, borderColor: colors.border }}>
         {bot ? <BotPicture bot={bot} size={36} /> : <Icon name="Zap" color={colors.muted} />}
         <View style={{ flex: 1, gap: 2 }}>
            <Text numberOfLines={1} style={{ color: colors.text, fontSize: 16, fontWeight: '600' }}>
               {automation.name}
            </Text>
            <Text numberOfLines={2} style={{ color: colors.muted, fontSize: 14 }}>
               {automation.describe}
               {automation.enabled && automation.nextRunAt ? ` · next in ${until(automation.nextRunAt)}` : ''}
               {bot ? ` · ${bot.name}` : ''}
               {place ? ` · ${place}` : ''}
            </Text>
         </View>
         <Switch
            accessibilityLabel={place ? `${automation.name}, ${place}` : automation.name}
            value={automation.enabled}
            disabled={busy}
            onValueChange={toggle}
            trackColor={{ false: colors.border, true: colors.primary }}
            thumbColor={colors.card}
         />
      </View>
   );
}

// ---- New chat and new automation. VI: Chat mới và automation mới.

// The bots a + can start a chat with: every bot online, or one computer's. VI: Các bot mà nút + có thể mở chat: mọi bot online, hoặc của một máy.
export function NewChatSheet({ open, close, hostId }: { open: boolean; close: () => void; hostId?: string }) {
   const { colors } = useColors();
   const online = useOnline().filter((one) => !hostId || one.hostId === hostId);
   const many = online.length > 1;
   const start = (host: string, bot: BotSummary) => {
      close();
      void startChat(host, bot);
   };
   return (
      <Sheet title="New chat" open={open} close={close}>
         {online.flatMap(({ hostId: host, name, view }) =>
            view.bots.map((bot) => (
               <SheetRow
                  key={`${host}:${bot.id}`}
                  icon={<BotPicture bot={bot} size={32} />}
                  label={`New chat with ${bot.name}`}
                  about={many ? name : MOODS[botMood(bot)][0]}
                  onPress={() => start(host, bot)}
               />
            ))
         )}
         {!online.some(({ view }) => view.bots.length) && (
            <Text style={{ color: colors.muted, padding: 16 }}>Create a bot in AI Workspace on your computer to start chats from the phone.</Text>
         )}
      </Sheet>
   );
}

// Starts a new chat of a bot on its computer and opens it. VI: Mở một chat mới của bot trên máy của nó và vào chat đó.
export async function startChat(hostId: string, bot: BotSummary) {
   try {
      const chat = await call<{ chatId: string }>(hostId, 'mobile.newChat', bot.id);
      refresh(hostId, 0);
      navigate({ name: 'session', hostId, worktreeId: 'bot::' + bot.folder, tabId: chat.chatId });
   } catch (cause) {
      Alert.alert('Could not start a chat', isOld(cause) ? 'Update Flowie Desktop on this computer to start chats from the phone.' : (cause as Error).message);
   }
}

const EVERY = [
   ['daily', 'Every day'],
   ['weekdays', 'Weekdays'],
   ['hourly', 'Every hour'],
] as const;

// Orca's new automation: which bot, a name, what to ask and when. The computer checks the schedule.
// VI: Automation mới như Orca: bot nào, tên, yêu cầu gì và khi nào. Máy tính kiểm tra lịch.
export function NewAutomationSheet({ open, close, hostId, botId }: { open: boolean; close: () => void; hostId?: string; botId?: string }) {
   const { colors } = useColors();
   const online = useOnline().filter((one) => !hostId || one.hostId === hostId);
   // With two computers online a bot is named with its computer, so a schedule never lands on the wrong one.
   // VI: Khi có hai máy online, bot được ghi kèm tên máy, để lịch không bao giờ đặt nhầm máy.
   const bots = online.flatMap(({ hostId: host, name: place, view }) => view.bots.map((bot) => ({ host, bot, place })));
   const many = online.length > 1;
   const [chosen, setChosen] = useState<string>();
   const [name, setName] = useState('');
   const [prompt, setPrompt] = useState('');
   const [every, setEvery] = useState<(typeof EVERY)[number][0]>('daily');
   const [time, setTime] = useState('09:00');
   const [busy, setBusy] = useState(false);
   useEffect(() => {
      if (open) setChosen(botId ? `${hostId}:${botId}` : bots[0] && `${bots[0].host}:${bots[0].bot.id}`);
   }, [open]);
   const target = bots.find(({ host, bot }) => `${host}:${bot.id}` === chosen);
   const ready = !!target && !!name.trim() && !!prompt.trim() && (every === 'hourly' || /^([01]?\d|2[0-3]):[0-5]\d$/.test(time));
   const save = () => {
      if (!target) return;
      setBusy(true);
      void call(target.host, 'mobile.createAutomation', target.bot.id, { name: name.trim(), prompt: prompt.trim(), every, time })
         .then(
            () => {
               refresh(target.host, 0);
               setName('');
               setPrompt('');
               close();
            },
            (cause: Error) => Alert.alert('Could not create the automation', isOld(cause) ? 'Update Flowie Desktop on this computer.' : cause.message)
         )
         .finally(() => setBusy(false));
   };
   const field = { borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 12, fontSize: 15, color: colors.text, backgroundColor: colors.subtle };
   return (
      <Sheet
         title="New automation"
         open={open}
         close={close}
         footer={
            <View style={{ padding: 16 }}>
               <Button variant="primary" label="Create" busy={busy} disabled={!ready} onPress={save} />
            </View>
         }
      >
         <View style={{ gap: 10, paddingHorizontal: 16 }}>
            {(bots.length > 1 || many) && (
               <Segments>
                  {bots.map(({ host, bot, place }) => (
                     <Chip key={`${host}:${bot.id}`} selected={chosen === `${host}:${bot.id}`} onPress={() => setChosen(`${host}:${bot.id}`)}>
                        {many ? `${bot.name} · ${place}` : bot.name}
                     </Chip>
                  ))}
               </Segments>
            )}
            {!bots.length && <Text style={{ color: colors.muted }}>Create a bot in AI Workspace on your computer first.</Text>}
            <TextInput accessibilityLabel="Name" placeholder="Name" placeholderTextColor={colors.muted} value={name} onChangeText={setName} style={field} />
            <TextInput
               accessibilityLabel="What the bot does"
               placeholder="What should the bot do?"
               placeholderTextColor={colors.muted}
               value={prompt}
               onChangeText={setPrompt}
               multiline
               style={[field, { minHeight: 96, textAlignVertical: 'top' }]}
            />
            <Segments>
               {EVERY.map(([value, label]) => (
                  <Chip key={value} selected={every === value} onPress={() => setEvery(value)}>
                     {label}
                  </Chip>
               ))}
            </Segments>
            {every !== 'hourly' && (
               <TextInput accessibilityLabel="Time, hours and minutes" placeholder="09:00" placeholderTextColor={colors.muted} value={time} onChangeText={setTime} style={field} />
            )}
         </View>
      </Sheet>
   );
}
