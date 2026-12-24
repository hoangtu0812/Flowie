// The app's tabs after Orca's Feed and Bots: Agents (every chat of every computer online, by state), Usage
// (each agent's plan), Automations (every bot's schedules), and the sheets their + buttons open.
// VI: Các tab của app sau Feed và Bots của Orca: Agents (mọi chat của mọi máy online, theo trạng thái), Usage (gói của
// VI: từng agent), Automations (lịch của mọi bot), và các bảng mà nút + của chúng mở.
import { useEffect, useState, type ReactNode } from 'react';
import { FlatList, Pressable, RefreshControl, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import { BotPicture, botMood, MOODS } from './bot-picture';
import { NeedRow } from './needs';
import { chatState, clearedAt, doingLine, isCleared, tabTitle } from './places';
import { needKey, type BotSummary, type HomeView, type NeedItem, type ResultItem } from './protocol';
import { call, hostName, isOld, navigate, openPlace, refresh, setSettings, toast, useStore } from './store';
import { STATE, useColors } from './theme';
import { AgentIcon, ago, Button, Chip, Dot, Empty, Fab, Group, Heading, Icon, IconButton, LineRow, Meter, Segments, Sheet, SheetRow, Skeleton, stateColor } from './ui';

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
export type AgentChat = {
   key: string;
   hostId: string;
   worktreeId: string;
   chatId: string;
   title: string;
   state: string;
   at?: number;
   text?: string;
   // The step running now. VI: Bước đang chạy.
   doing?: string;
   agent?: string;
   bot?: BotSummary;
   source: string;
   place?: string;
};

// The groups of the Agents tab, most urgent first. VI: Các nhóm của tab Agents, cấp bách nhất trước.
export const GROUPS = [
   ['waiting', 'Needs you'],
   ['working', 'Working'],
   ['failed', 'Failed'],
   ['done', 'Done'],
   ['idle', 'Idle'],
] as const;
type Group = (typeof GROUPS)[number][0];
export const groupOf = (state: string): Group =>
   state === 'waiting' ? 'waiting' : ['working', 'thinking', 'starting', 'running'].includes(state) ? 'working' : state === 'failed' ? 'failed' : state === 'done' ? 'done' : 'idle';

// Every chat of a computer: worktree chats, each bot's Home Chat, its other chats and its workers; one row per
// chat. The last words come from the turns Activity keeps, or the bot's own last message for a Home Chat.
// VI: Mọi chat của một máy: chat của worktree, Home Chat của từng bot, các chat khác và worker của nó; mỗi chat một
// VI: dòng. Câu cuối lấy từ các lượt Activity giữ, hoặc tin cuối của bot với Home Chat.
export function agentChats(hostId: string, view: HomeView, said: Map<string, { text: string; at: number; failed: boolean }>): AgentChat[] {
   const found = new Map<string, AgentChat>();
   const add = (chat: Omit<AgentChat, 'key' | 'hostId'>) => {
      // A worker with no task yet says whom it waits for. VI: Worker chưa có việc thì nói nó đang chờ ai.
      const waits = view.workers?.[chat.chatId]?.waitsFor;
      if (!found.has(chat.chatId)) found.set(chat.chatId, { ...chat, key: `${hostId}:${chat.chatId}`, hostId, doing: doingLine(view.doing?.[chat.chatId]), text: waits ? `Waits for ${waits.join(', ')}` : chat.text ?? said.get(chat.chatId)?.text, at: said.get(chat.chatId)?.at ?? chat.at });
   };
   for (const bot of view.bots) {
      add({ worktreeId: 'bot::' + bot.folder, chatId: bot.homeChatId, title: bot.name, state: botMood(bot), at: bot.lastActivityAt, text: bot.lastText || undefined, bot, source: 'Home' });
      for (const session of bot.sessions ?? []) {
         add({ worktreeId: session.worktreeId, chatId: session.chatId, title: session.title || 'Chat', state: session.state, at: session.at, agent: session.agent, source: bot.name });
      }
   }
   for (const tree of view.worktrees) {
      for (const tab of tree.tabs) {
         if (tab.kind !== 'chat' || !tab.chatId) continue;
         const last = said.get(tab.chatId);
         add({ worktreeId: tree.id, chatId: tab.chatId, title: tabTitle(tab) ?? (tree.branch || tree.name), state: chatState(tab.status, last), at: tree.at, agent: tab.agent, source: tabTitle(tab) ? tree.branch || tree.name : tree.repo });
      }
   }
   return [...found.values()];
}

// What each chat of a computer last said, from the turns Activity keeps. VI: Câu cuối của từng chat trên một máy, từ các lượt Activity giữ.
export function lastWords(earlier: ResultItem[] = []) {
   return new Map([...earlier].reverse().map(({ chatId, text, at, failed }) => [chatId, { text, at, failed }]));
}

// Every chat of every computer online, newest first, and the requests waiting there; the computer's name comes first
// when there are two. A chat whose request is listed is not listed again as waiting.
// VI: Mọi chat của mọi máy online, mới nhất trước, và các yêu cầu đang chờ ở đó; có hai máy thì ghi tên máy trước. Chat đã
// VI: có yêu cầu trong danh sách thì không liệt kê lại ở mục chờ.
export function useEverything() {
   const online = useOnline();
   const activity = useStore((state) => state.activity);
   const many = online.length > 1;
   const needs = online.flatMap(({ hostId, name, view }) => view.needs.map((need) => ({ hostId, need, place: many ? name : undefined })));
   const asking = new Set(needs.map(({ hostId, need }) => `${hostId}:${need.kind === 'terminal' ? need.ptyId : need.chatId}`));
   const chats = online
      .flatMap(({ hostId, name, view }) =>
         agentChats(hostId, view, lastWords(activity[hostId]?.earlier)).map((chat) => (many ? { ...chat, place: name } : chat))
      )
      .filter((chat) => groupOf(chat.state) !== 'waiting' || !asking.has(chat.key))
      .sort((a, b) => (b.at ?? 0) - (a.at ?? 0));
   return { online, needs, chats };
}

export function Agents({ newChat }: { newChat: () => void }) {
   const { colors } = useColors();
   const { online, needs: waiting, chats } = useEverything();
   const [query, setQuery] = useState('');
   const [only, setOnly] = useState<Group | 'all'>('all');
   const [filtering, setFiltering] = useState(false);
   const cleared = useStore((state) => state.settings.cleared);
   const words = query.trim().toLowerCase();
   const isDone = (chat: AgentChat) => groupOf(chat.state) === 'done';
   const shown = chats
      // Cleared chats still come up in a search and when only Done is shown.
      // VI: Chat đã xoá khỏi danh sách vẫn hiện khi tìm kiếm và khi chỉ xem Done.
      .filter((chat) => words || only === 'done' || !isDone(chat) || !isCleared(chat, cleared))
      .filter((chat) => only === 'all' || groupOf(chat.state) === only)
      .filter((chat) => !words || [chat.title, chat.text ?? '', chat.doing ?? '', chat.source].some((one) => one.toLowerCase().includes(words)));
   const needs = words || (only !== 'all' && only !== 'waiting') ? [] : waiting;
   type Row = { key: string } & (
      | { kind: 'title'; title: string; count: number; attention?: boolean }
      | { kind: 'need'; hostId: string; need: NeedItem; place?: string }
      | { kind: 'chat'; chat: AgentChat }
   );
   const rows: Row[] = [];
   for (const [group, title] of GROUPS) {
      const these = shown.filter((chat) => groupOf(chat.state) === group);
      const asked = group === 'waiting' ? needs : [];
      if (!these.length && !asked.length) continue;
      rows.push({ kind: 'title', key: 'title:' + group, title, count: these.length + asked.length, attention: group === 'waiting' });
      for (const one of asked) rows.push({ kind: 'need', key: `need:${one.hostId}:${needKey(one.need)}`, ...one });
      for (const chat of these) rows.push({ kind: 'chat', key: chat.key, chat });
   }
   const clear = () => {
      void setSettings({ cleared: clearedAt(chats.filter(isDone), cleared) });
      toast('Cleared. Choose Done in Options to see them again.');
   };
   const reload = () => online.forEach(({ hostId }) => refresh(hostId, 0));
   return (
      <View style={{ flex: 1 }}>
         <FlatList
            data={rows}
            contentContainerStyle={{ paddingBottom: 16 }}
            keyboardShouldPersistTaps="handled"
            refreshControl={<RefreshControl refreshing={false} onRefresh={reload} />}
            renderItem={({ item }) =>
               item.kind === 'title' ? (
                  <Heading
                     list
                     title={item.title}
                     count={item.count}
                     attention={item.attention}
                     right={item.key === 'title:done' && only === 'all' && !words && <Button small variant="ghost" label="Clear" accessibilityLabel="Clear finished agents" onPress={clear} />}
                  />
               ) : item.kind === 'need' ? (
                  <NeedRow hostId={item.hostId} need={item.need} place={item.place} />
               ) : (
                  <AgentRow chat={item.chat} />
               )
            }
            ListEmptyComponent={
               <Nothing online={online}>
                  <Empty title={words || only !== 'all' ? 'No matching agents' : chats.length ? 'Nothing new since Clear' : 'No agents yet'} />
               </Nothing>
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

// What an empty tab says: a computer is being reached or read, none is online, or `children`.
// VI: Tab trống thì nói gì: đang kết nối hoặc đang đọc một máy, không máy nào online, hoặc `children`.
export function Nothing({ online, children }: { online: Online[]; children: ReactNode }) {
   const coming = useStore((state) => state.hosts.some(({ id }) => state.status[id] === 'connecting' || (state.status[id] === 'online' && !state.homes[id])));
   if (!online.length && coming) return <Skeleton />;
   if (!online.length) return <Empty title="No computer online">Open Flowie on your computer, or pair one from the Feed.</Empty>;
   return children;
}

// A chat in a list: who, then what it does now or last said. VI: Một chat trong danh sách: là ai, rồi đang làm gì hoặc vừa nói gì.
export function AgentRow({ chat, current, onPress }: { chat: AgentChat; current?: boolean; onPress?: () => void }) {
   const group = groupOf(chat.state);
   const text = group === 'working' ? `${chat.doing || 'Working'} · ${chat.source}` : chat.text || chat.source;
   return (
      <LineRow
         lead={chat.bot ? <BotPicture bot={chat.bot} size={32} /> : <AgentIcon agent={chat.agent} size={22} />}
         title={chat.title}
         text={chat.place ? `${chat.place} · ${text}` : text}
         dot={group === 'working' || group === 'failed' ? stateColor(chat.state) : undefined}
         age={ago(chat.at)}
         current={current}
         onPress={onPress ?? (() => openPlace(chat.hostId, chat.worktreeId, chat.chatId))}
      />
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
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 8 }}>
         <Pressable
            accessibilityRole="button"
            accessibilityLabel={filtered ? 'Options, some hidden' : 'Options'}
            onPress={filter}
            style={({ pressed }) => ({
               width: 44,
               height: 44,
               borderRadius: 22,
               alignItems: 'center',
               justifyContent: 'center',
               backgroundColor: filtered ? colors.primary : colors.subtle,
               opacity: pressed ? 0.7 : 1,
            })}
         >
            <Icon name="SlidersHorizontal" size={22} color={filtered ? colors.onPrimary : colors.text} />
         </Pressable>
         <View
            style={{
               flex: 1,
               flexDirection: 'row',
               alignItems: 'center',
               gap: 8,
               height: 44,
               paddingLeft: 14,
               borderRadius: 22,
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
               style={{ flex: 1, fontSize: 16, color: colors.text, paddingVertical: 6 }}
            />
            {!!value && <IconButton name="X" label="Clear search" onPress={() => onChange('')} />}
         </View>
         <IconButton name="Plus" label={addLabel} round primary onPress={add} />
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
         {!online.length && <Nothing online={online}>{null}</Nothing>}
         {online.map(({ hostId, name }) => {
            const list = usage[hostId];
            return (
               <View key={hostId} style={{ gap: 10 }}>
                  <Computers online={[{ hostId, name } as Online]} />
                  {list === 'old' ? (
                     <Empty title="Update Flowie Desktop">This computer's Flowie Desktop is too old to show usage on the phone.</Empty>
                  ) : !list ? (
                     <Skeleton rows={2} />
                  ) : !list.length ? (
                     <Empty title="No agents to show">Turn on usage for an agent in Flowie Desktop's Usage settings.</Empty>
                  ) : (
                     list.map((one) => (
                        <View key={one.agent} style={{ gap: 6 }}>
                           <Heading
                              title={AGENT_TITLES[one.agent] ?? one.agent}
                              right={
                                 <Text style={{ color: colors.muted, fontSize: 14 }}>{!one.checkedAt ? 'Not checked' : ago(one.checkedAt) === 'now' ? 'Updated just now' : `Updated ${ago(one.checkedAt)} ago`}</Text>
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
                                 {one.windows.map((window) => {
                                    const label = shortWindow(window.label);
                                    // A name too long for the column goes above its bar, so two windows never read the same.
                                    // VI: Tên dài hơn cột thì đặt trên thanh, để hai cửa sổ không bao giờ đọc giống nhau.
                                    const long = label.length > 7;
                                    return (
                                       <View key={window.key} style={{ gap: 4 }}>
                                          {long && <Text style={{ color: colors.text, fontSize: 15 }}>{label}</Text>}
                                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                                             {!long && (
                                                <Text numberOfLines={1} style={{ width: 64, color: colors.text, fontSize: 15 }}>
                                                   {label}
                                                </Text>
                                             )}
                                             <Meter percent={window.usedPercent} />
                                             <Text style={{ width: 48, textAlign: 'right', color: colors.text, fontSize: 15 }}>{Math.round(window.usedPercent)}%</Text>
                                          </View>
                                          {!!window.resetsAt && <Text style={{ marginLeft: long ? 0 : 76, color: colors.muted, fontSize: 13 }}>Resets in {until(window.resetsAt)}</Text>}
                                       </View>
                                    );
                                 })}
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
            (cause: Error) => toast(isOld(cause) ? 'Update Flowie Desktop on this computer to change automations.' : `Could not change the automation: ${cause.message}`)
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
                  label={bot.name}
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
      toast(isOld(cause) ? 'Update Flowie Desktop on this computer to start chats from the phone.' : `Could not start a chat: ${(cause as Error).message}`);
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
   const [problem, setProblem] = useState('');
   useEffect(() => {
      if (open) setChosen(botId ? `${hostId}:${botId}` : bots[0] && `${bots[0].host}:${bots[0].bot.id}`);
   }, [open]);
   const target = bots.find(({ host, bot }) => `${host}:${bot.id}` === chosen);
   const ready = !!target && !!name.trim() && !!prompt.trim() && (every === 'hourly' || /^([01]?\d|2[0-3]):[0-5]\d$/.test(time));
   const save = () => {
      if (!target) return;
      setProblem('');
      setBusy(true);
      void call(target.host, 'mobile.createAutomation', target.bot.id, { name: name.trim(), prompt: prompt.trim(), every, time })
         .then(
            () => {
               refresh(target.host, 0);
               setName('');
               setPrompt('');
               close();
            },
            (cause: Error) => setProblem(isOld(cause) ? 'Update Flowie Desktop on this computer to create automations.' : `Could not create the automation: ${cause.message}`)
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
            <View style={{ padding: 16, paddingBottom: 4, gap: 8 }}>
               {/* An open panel covers the message at the top. VI: Bảng đang mở che dòng thông báo ở trên. */}
               {!!problem && <Text accessibilityLiveRegion="polite" style={{ color: colors.error, fontSize: 15 }}>{problem}</Text>}
               <Button wide variant="primary" label="Create" busy={busy} disabled={!ready} onPress={save} />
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
