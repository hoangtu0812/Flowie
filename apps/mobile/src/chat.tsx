// A chat with an agent on the phone, after the desktop's chat pane and the prototype: the person's
// bubbles, the agent's Markdown, a line per tool (present tense while it runs), Copy and the time under each
// turn, the permission card with Allow / Allow for session / Deny or other words, the queue, and the box with
// the permission mode, the model and Stop.
// VI: Chat với agent trên điện thoại, theo khung chat của desktop và prototype: bong bóng của người dùng, Markdown
// VI: của agent, mỗi tool một dòng (thì hiện tại khi đang chạy), Copy và giờ dưới mỗi lượt, thẻ xin quyền với Allow /
// VI: Allow for session / Deny hoặc lời khác, hàng đợi, và ô nhập kèm chế độ quyền, model và Stop.
import * as Clipboard from 'expo-clipboard';
import { createContext, memo, useCallback, useContext, useMemo, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, FlatList, ScrollView, StyleSheet, useWindowDimensions, View, type FlatListProps } from 'react-native';
import { DraftImages, ImagePlace, SendingMessages, SentFiles, useSending } from './chat-images';
import { ChatChips, ChatSheets, SwitchNote, type ChatChange, type ChatMenu, type ChatOptions } from './chat-options';
import { addImages, changeImage, keptImages, MOST_IMAGES, retryLost, thumbnail } from './images';
import { LostAnswer } from './link';
import { Pressable } from './press';
import { buzz } from './haptics';
import { useBeat } from './motion';
import { FLOW_TOOL } from './flow.generated';
import { AskCard, VERDICT_MS, type Verdict } from './needs';
import { Arrive, Rows } from './rows';
import { CLOSED, type PhoneAttachment } from './protocol';
import { useRemade } from './remade';
import { openWritten } from './links';
import { FilesOf, Markdown } from './markdown';
import { DESK, noteWords, askParts, askTitle, canResend, flowChoice, hasOwnTitle, isCommand, mergeChanges, newestOnly, stepsLabel, tokenAt, toolChanges, toolLine, type FileChange, type Mood, spentWords, taskIn, type Spent } from './places';
import { call, changeDraft, EMPTY_DRAFT, getState, isOld, listen, openPlace, resynced, sendDraft, sendMessage, setSettings, toast, useSide, useTablet, useStore, watch, type Draft } from './store';
import { Text, useReading } from './text';
import { MONO, STATE, useColors } from './theme';
import { AGENT_NAMES, AgentIcon, AnswerInput, Button, Composer, Disclosure, Dot, Empty, Group, Icon, IconButton, Sheet, SheetRow, Skeleton, moodColor, moodWord, stateColor, useCalm } from './ui';
import { planOf } from './plan';
import { locale, many, t } from './words';

type Record =
   | { kind: 'user'; id: string; text: string; at: number; attachments?: PhoneAttachment[]; joined?: true }
   | { kind: 'text'; id: string; text: string; parent?: string }
   | { kind: 'thinking'; id: string; text: string; parent?: string; done?: boolean }
   | { kind: 'tool'; id: string; name: string; input: Record2; parent?: string; done?: boolean; isError?: boolean; result?: string }
   | {
        kind: 'approval';
        id: string;
        toolName: string;
        input: Record2;
        title?: string;
        description?: string;
        state: 'pending' | 'allowed' | 'denied' | 'cancelled';
     }
   | { kind: 'turn'; id: string; ms: number; isError: boolean; error?: string; at: number }
   | { kind: 'notice'; id: string; text: string; tone: 'info' | 'error' }
   | { kind: 'switch'; id: string; from: string; to: string }
   | {
        kind: 'orchestration';
        id: string;
        event: string;
        worker: string;
        agent?: string;
        text: string;
        at?: number;
        worktreeId?: string;
        chatId?: string;
     }
   // Flowie Desktop up to 0.46.1 calls a note by its older name. VI: Flowie Desktop tới 0.46.1 gọi ghi chú bằng tên cũ.
   | { kind: 'note' | 'bot'; id: string; event: string; text: string };
type Record2 = { [key: string]: unknown };
type ChatState = ChatOptions & {
   chatId: string;
   status: string;
   queued: { id: string; text: string; quiet?: boolean; attachments?: PhoneAttachment[] }[];
   // The agent's slash commands, as Desktop's composer offers them. VI: Lệnh gạch chéo của agent, như ô nhập Desktop gợi ý.
   commands?: string[];
   // What the agent guesses the person says next. VI: Điều agent đoán người dùng sẽ nói tiếp.
   suggestion?: string;
   // What its turns used together. VI: Các lượt của nó cộng lại đã dùng bao nhiêu.
   spent?: Spent;
};

const str = (value: unknown) => (typeof value === 'string' ? value : '');

// A tool in one line; a long command is cut at two lines and opens whole with a tap.
// VI: Một tool trên một dòng; lệnh dài bị cắt ở hai dòng và bấm vào thì mở đủ.
type Tool = Extract<Record, { kind: 'tool' }>;
function ToolLine({ record }: { record: Tool }) {
   const { colors } = useColors();
   const [open, setOpen] = useState(false);
   const [doing, did, target] = toolLine(record.name, record.input);
   const files = useContext(FilesOf);
   const file = files && str(record.input.file_path ?? record.input.notebook_path);
   return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
         <Dot color={!record.done ? STATE.working : record.isError ? STATE.failed : colors.muted} size={6} />
         <Text
            numberOfLines={open ? undefined : 2}
            onPress={() => setOpen(!open)}
            style={{ flex: 1, color: colors.muted, fontSize: 14, lineHeight: 20, paddingVertical: 4 }}
         >
            {record.done ? did : doing}{' '}
            <Text {...(!!file && { accessibilityRole: 'link', onPress: () => openWritten(file, file, files) } as const)} style={{ color: file ? colors.link : colors.text, fontFamily: isCommand(record.name) ? MONO : undefined, fontSize: isCommand(record.name) ? 13 : 14 }}>{target}</Text>
         </Text>
      </View>
   );
}

// How long the turn has run, ticking on its own so the chat around it does not redraw.
// VI: Lượt đã chạy bao lâu, tự đếm riêng để phần chat xung quanh không phải vẽ lại.
function Elapsed({ since }: { since: number }) {
   const [now, setNow] = useState(Date.now);
   useEffect(() => {
      const timer = setInterval(() => setNow(Date.now()), 1000);
      return () => clearInterval(timer);
   }, []);
   return spent(now - since);
}
function spent(ms: number) {
   const seconds = Math.max(0, Math.floor(ms / 1000));
   return seconds < 60 ? `${seconds}s` : t('{0}m {1}s', Math.floor(seconds / 60), seconds % 60);
}

// What the agent is at, under the last message: three dots that light up in turn, the work by name, and how long it has gone on.
// VI: Agent đang làm gì, ngay dưới tin nhắn cuối: ba chấm sáng lần lượt, tên việc, và đã chạy bao lâu.
const BEAT = [0, 0.25, 0.65, 1];
const LIT = [0.3, 1, 0.3, 0.3];
const litAt = (at: number) => {
   const after = BEAT.findIndex((one) => one >= at);
   return after < 1 ? LIT[0] : LIT[after - 1] + ((LIT[after] - LIT[after - 1]) * (at - BEAT[after - 1])) / (BEAT[after] - BEAT[after - 1]);
};
// One beat for all three, each dot 0.16 s of 1.2 s after the one before. VI: Một nhịp chung cho cả ba, mỗi chấm sau chấm trước 0,16 giây trong 1,2 giây.
const DOTS = [0, 1, 2].map((dot) => {
   const late = (dot * 0.16) / 1.2;
   const inputRange = [...new Set([0, 1, ...BEAT.map((at) => (at + late) % 1)])].sort((one, other) => one - other);
   return { inputRange, outputRange: inputRange.map((at) => litAt((at - late + 1) % 1)) };
});
function WorkLine({ name, text, color, since }: { name: string; text: string; color: string; since?: number }) {
   const beat = useBeat(1200);
   return (
      <Arrive>
         <View accessible accessibilityLabel={`${name}, ${text}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 9, paddingVertical: 8 }}>
            {DOTS.map((lit, dot) => (
               <Animated.View key={dot} style={{ width: 6, height: 6, borderRadius: 2 /* off the scale: a dot */, backgroundColor: color, opacity: beat.interpolate(lit) }} />
            ))}
            <Text numberOfLines={1} style={{ flexShrink: 1, marginLeft: 4, fontSize: 14, lineHeight: 20, color }}>{text}</Text>
            {!!since && <Text style={{ fontSize: 13, lineHeight: 20, color }}><Elapsed since={since} /></Text>}
         </View>
      </Arrive>
   );
}
const clock = (at: number) => new Date(at).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' });

const copy = (text: string) =>
   void Clipboard.setStringAsync(text).then(
      () => toast(t('Copied')),
      () => toast(t('Could not copy the message.'))
   );
// Opens the sheet of one message: Copy and Select text for its words, and with `asked`, the person's message, sending that again.
// VI: Mở bảng của một tin nhắn: Copy và Select text cho chữ của nó, và khi có `asked`, tin của người dùng, thì gửi lại tin đó.
type Asked = Pick<Extract<Record, { kind: 'user' }>, 'text' | 'attachments'>;
type Opened = { text: string; asked?: Asked };
const MessageMenu = createContext<(message: Opened) => void>(() => {});
const HOLD_MS = 350;

// Record updates replace just one object. Memoized rows retain the others, including parsed
// Markdown, while a tool group compares its member references across streamed updates.
// VI: Mỗi cập nhật chỉ thay một đối tượng. Các dòng đã ghi nhớ giữ nguyên phần còn lại, kể cả
// Markdown đã đọc, còn nhóm công cụ so sánh tham chiếu từng phần tử khi nhận dữ liệu liên tục.
const aside = { flexDirection: 'row', alignItems: 'center', gap: 8 } as const;
const Message = memo(function Message({ record }: { record: Record }) {
   const read = useReading();
   const { colors } = useColors();
   const openMenu = useContext(MessageMenu);
   switch (record.kind) {
      case 'user':
         return (
            <Pressable accessible={false} delayLongPress={HOLD_MS} onLongPress={() => openMenu({ text: record.text, asked: record })} style={{ alignSelf: 'flex-end', alignItems: 'flex-end', maxWidth: '85%', gap: 6 }}>
               {!!record.attachments?.length && <SentFiles files={record.attachments} row={record.id} />}
               {!!record.text.trim() && (
                  <View style={{ backgroundColor: colors.subtle, borderRadius: 16, paddingHorizontal: 15, paddingVertical: 10 }}>
                     <Text prose style={{ color: colors.text, fontSize: read(16), lineHeight: read(24) }}>{record.text}</Text>
                  </View>
               )}
            </Pressable>
         );
      case 'text':
         return (
            <Pressable accessible={false} delayLongPress={HOLD_MS} onLongPress={() => openMenu({ text: record.text })}>
               <Markdown text={record.text} onLongPress={() => openMenu({ text: record.text })} />
            </Pressable>
         );
      case 'tool':
         return <ToolLine record={record} />;
      case 'approval':
         return (
            <View style={aside}>
               <Icon
                  name={record.state === 'allowed' ? 'ShieldCheck' : 'ShieldX'}
                  size={15}
                  color={record.state === 'allowed' ? STATE.done : colors.muted}
               />
               <Text numberOfLines={2} style={{ flex: 1, color: colors.muted, fontSize: 14, lineHeight: 20 }}>
                  {record.state === 'allowed' ? t('Allowed') : record.state === 'denied' ? t('Denied') : t('Not answered')}{' '}
                  {toolLine(record.toolName, record.input)[2]}
               </Text>
            </View>
         );
      case 'notice':
         return (
            <View
               style={{
                  borderWidth: 1,
                  borderRadius: 12,
                  padding: 12,
                  borderColor: record.tone === 'error' ? STATE.failed : colors.border,
               }}
            >
               <Text prose style={{ color: record.tone === 'error' ? colors.error : colors.muted, fontSize: 14, lineHeight: 20 }}>{noteWords(record.text)}</Text>
            </View>
         );
      case 'switch':
         return (
            <View style={aside}>
               <View style={{ flex: 1, height: 1, backgroundColor: colors.border }} />
               <Icon name="ArrowLeftRight" size={14} color={colors.muted} />
               <Text style={{ flexShrink: 1, color: colors.muted, fontSize: 13 }}>{t('Switched from {0} to {1}', AGENT_NAMES[record.from] ?? record.from, AGENT_NAMES[record.to] ?? record.to)}</Text>
               <View style={{ flex: 1, height: 1, backgroundColor: colors.border }} />
            </View>
         );
      case 'orchestration':
         return <OrchestrationCard record={record} />;
      case 'note':
      case 'bot':
         return (
            <View style={aside}>
               <Icon name="Sparkles" size={15} color={colors.muted} />
               <Text style={{ flex: 1, color: colors.muted, fontSize: 14, lineHeight: 20 }}>
                  {record.event === 'automation'
                     ? t('Automation · {0}', record.text)
                     : record.event === 'answer'
                       ? t('You: {0}', record.text)
                       : record.text}
               </Text>
            </View>
         );
      default:
         return null;
   }
});
// Desktop's orchestration card (ChatPane.tsx): "Started worker" (with the worker's state from the computer's
// overview, and Open), "Update from worker" (its words shown), "Task from coordinator" (the task, folded).
// Records from a Desktop without `agent` or `at` leave the logo generic and the time out.
// VI: Thẻ điều phối của Desktop (ChatPane.tsx): "Started worker" (kèm trạng thái worker lấy từ overview của máy tính,
// VI: và nút Open), "Update from worker" (hiện lời của worker), "Task from coordinator" (task, gấp lại). Bản ghi từ
// VI: Desktop không có `agent` hay `at` thì hiện logo chung và không có giờ.
function OrchestrationCard({ record }: { record: Extract<Record, { kind: 'orchestration' }> }) {
   const { colors } = useColors();
   const [open, setOpen] = useState(record.event === 'update');
   // The chat's host comes from the context the chat already provides. VI: Máy của chat lấy từ context mà chat đã cung cấp.
   const { hostId } = useContext(ImagePlace);
   const worker = useStore((now) =>
      record.event === 'started' && record.chatId
         ? now.homes[hostId]?.worktrees.flatMap(({ tabs }) => tabs).find(({ chatId }) => chatId === record.chatId)
         : undefined
   );
   const waits = useStore((now) => (record.event === 'started' && record.chatId ? now.homes[hostId]?.workers?.[record.chatId]?.waitsFor : undefined));
   const label = record.event === 'started' ? t('Started worker') : record.event === 'update' ? t('Update from worker') : t('Task from coordinator');
   const title = record.event === 'task' ? record.text.split('\n')[0].slice(0, 80) : record.worker;
   const { worktreeId, chatId } = record;
   return (
      <View style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 4 }}>
         <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: open }}
            accessibilityLabel={`${label} ${title}`}
            onPress={() => setOpen(!open)}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 40 }}
         >
            <AgentIcon agent={record.agent} size={16} />
            <Text numberOfLines={1} style={{ flex: 1, color: colors.muted, fontSize: 14 }}>
               {label} <Text style={{ color: colors.text, fontWeight: '600' }}>{title}</Text>
            </Text>
            {!!record.at && (
               <Text style={{ color: colors.muted, fontSize: 13 }}>{clock(record.at)}</Text>
            )}
            <Icon name={open ? 'ChevronDown' : 'ChevronRight'} size={16} color={colors.muted} />
         </Pressable>
         {(worker || (chatId && worktreeId)) && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 32 }}>
               {worker && (
                  <>
                     <Dot color={stateColor(worker.status)} />
                     <Text style={{ flex: 1, color: worker.status === 'waiting' ? colors.attention : colors.muted, fontSize: 14 }}>
                        {waits ? t('Waits for {0}', waits.join(', ')) : worker.status === 'waiting' ? t('Waiting for you') : t(worker.status.charAt(0).toUpperCase() + worker.status.slice(1))}
                     </Text>
                  </>
               )}
               {chatId && worktreeId && (
                  <Button
                     small
                     variant="ghost"
                     label={t('Open')}
                     accessibilityLabel={t('Open {0}', record.worker)}
                     style={{ marginLeft: 'auto' }}
                     onPress={() => openPlace(hostId, worktreeId, chatId)}
                  />
               )}
            </View>
         )}
         {open && (
            <Text selectable style={{ color: colors.text, fontSize: 14, lineHeight: 22, paddingBottom: 8 }}>
               {record.text}
            </Text>
         )}
      </View>
   );
}

// What a permission would do, whole. A part longer than a phone can lay out at once says how much is left out.
// VI: Việc mà một quyền sẽ làm, đầy đủ. Phần dài hơn mức điện thoại dàn được một lúc thì ghi rõ còn thiếu bao nhiêu.
const MOST_ASKED = 20_000;
function Request({ tool, input, description }: { tool: string; input: Record2; description?: string }) {
   const { colors } = useColors();
   return askParts(tool, input, description).map(({ kind, text }, index) => (
      <View key={index} style={{ backgroundColor: { plain: colors.subtle, add: colors.addedFill, del: colors.removedFill }[kind], borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, gap: 6 }}>
         {kind !== 'plain' && <Text style={{ color: kind === 'add' ? colors.added : colors.removed, fontSize: 13, fontWeight: '600' }}>{kind === 'add' ? t('Added') : t('Removed')}</Text>}
         <Text selectable style={{ fontFamily: MONO, fontSize: 13, lineHeight: 19, color: colors.text }}>
            {text.slice(0, MOST_ASKED)}
         </Text>
         {text.length > MOST_ASKED && (
            <Text style={{ color: colors.attention, fontSize: 13, lineHeight: 18 }}>{t('{0} more characters are not shown. Read them on the computer.', text.length - MOST_ASKED)}</Text>
         )}
      </View>
   ));
}

// Asked for a flow in a chat that is in no Git project (DTD-2359): as the card of Desktop (Approval.tsx), a tap on a project is the yes.
// VI: Nhờ chạy quy trình trong một chat không thuộc dự án Git nào (DTD-2359): như thẻ của Desktop (Approval.tsx), chạm vào một dự án là đồng ý.
function FlowChoice({ title, flow, projects, unread, agent, disabled, pick }: NonNullable<ReturnType<typeof flowChoice>> & { agent: string; disabled: boolean; pick: (place: string) => void }) {
   const { colors } = useColors();
   const quiet = { color: colors.muted, fontSize: 14, lineHeight: 20 } as const;
   return (
      <>
         {!!title && <Text style={{ color: colors.text, fontSize: 16, lineHeight: 24 }}>{title}</Text>}
         {unread && <Text style={quiet}>{t('Flowie could not read the title of this task. Check its number before you run it.')}</Text>}
         <Text style={quiet}>{flow ? t('Flow: {0}', flow) : t('Flow: the default of the project')}</Text>
         <Text style={quiet}>
            {projects.length
               ? t('A flow runs in a Git project, and this chat is in none. Choose one and it runs at once: {0} leads it in a new chat there, with the access of this chat.', agent)
               : t('A flow belongs to a Git project. Add one on the computer first.')}
         </Text>
         {!!projects.length && (
            <View style={{ marginHorizontal: -16 }}>
               {projects.map(({ id, name }) => (
                  <SheetRow key={id} icon={<Icon name="FolderGit2" color={colors.muted} />} label={name} disabled={disabled} onPress={() => pick(id)} />
               ))}
            </View>
         )}
      </>
   );
}

type Turn = Extract<Record, { kind: 'turn' }>;
type Row = Exclude<Record, Turn> | { kind: 'end'; id: string; turn: Turn; text: string; asked?: Asked } | { kind: 'tools'; id: string; items: Tool[] } | { kind: 'changes'; id: string; files: FileChange[] };

// The line under a turn that edited files: "Changed N files +x −y", opening to each file's counts.
// VI: Dòng dưới một lượt có sửa file: "Changed N files +x −y", mở ra số dòng của từng file.
function Changes({ files }: { files: FileChange[] }) {
   const { colors } = useColors();
   const [open, setOpen] = useState(false);
   const added = files.reduce((sum, file) => sum + file.added, 0);
   const removed = files.reduce((sum, file) => sum + file.removed, 0);
   const counts = (plus: number, minus: number) => (
      <>
         <Text style={{ color: colors.added }}> +{plus}</Text>
         <Text style={{ color: colors.removed }}> −{minus}</Text>
      </>
   );
   return (
      <View style={{ borderTopWidth: 1, borderBottomWidth: 1, borderColor: colors.border }}>
         <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: open }}
            accessibilityLabel={t('Changed {0}, {1} lines added, {2} removed', many(files.length, 'file'), added, removed)}
            onPress={() => setOpen(!open)}
            style={{ flexDirection: 'row', alignItems: 'center', minHeight: 44 }}
         >
            <Text style={{ flex: 1, color: colors.muted, fontSize: 14 }}>
               {t('Changed {0}', many(files.length, 'file'))}
               {counts(added, removed)}
            </Text>
            <Icon name={open ? 'ChevronDown' : 'ChevronRight'} size={18} color={colors.muted} />
         </Pressable>
         {open &&
            files.map((file) => (
               <Text key={file.path} numberOfLines={1} ellipsizeMode="head" style={{ color: colors.text, fontFamily: MONO, fontSize: 13, paddingBottom: 8 }}>
                  {file.path}
                  {counts(file.added, file.removed)}
               </Text>
            ))}
      </View>
   );
}
const ToolGroup = memo(
   function ToolGroup({ items }: { items: Tool[] }) {
      const { colors } = useColors();
      const [open, setOpen] = useState(false);
      return (
         <View>
            <Pressable
               accessibilityRole="button"
               accessibilityState={{ expanded: open }}
               onPress={() => setOpen(!open)}
               style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, opacity: pressed ? 0.6 : 1 })}
            >
               <Icon name="SquareTerminal" size={16} color={colors.muted} />
               <Text numberOfLines={1} style={{ flex: 1, color: colors.muted, fontSize: 14, lineHeight: 20 }}>
                  {stepsLabel(items)}
               </Text>
               <Icon name={open ? 'ChevronDown' : 'ChevronRight'} size={18} color={colors.muted} />
            </Pressable>
            {open && items.map((record) => <Message key={record.id} record={record} />)}
         </View>
      );
   },
   (a, b) => a.items.length === b.items.length && a.items.every((r, i) => r === b.items[i])
);
// Why a turn was cut short, as the computer writes it in English: by the person, or because the session stopped. The second is known by how it
// begins, so another wording there is still translated. VI: Vì sao một lượt bị ngắt, theo tiếng Anh mà máy tính ghi: do người dùng, hoặc do phiên đã
// VI: dừng. Câu thứ hai được nhận ra qua phần đầu, để khi máy tính đổi cách viết thì vẫn dịch được.
const stopWords = (error: string) =>
   error === 'Interrupted by the user.' ? t('Interrupted by the user.') : error.startsWith('Interrupted: ') ? t('Interrupted: the session stopped before this turn ended.') : error;
// Under a finished turn: Copy for its answer, the message's sheet, how long it took and when it ended.
// VI: Dưới một lượt đã xong: Copy câu trả lời, bảng của tin nhắn, thời gian chạy và giờ kết thúc.
function TurnEnd({ turn, text, asked }: { turn: Turn; text: string; asked?: Asked }) {
   const { colors } = useColors();
   const openMenu = useContext(MessageMenu);
   return (
      <View>
         {turn.isError && !!turn.error && <Text style={{ color: colors.error, fontSize: 14, lineHeight: 20 }}>{stopWords(turn.error)}</Text>}
         {/* The icons line up with the words above. VI: Icon thẳng hàng với chữ phía trên. */}
         <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 44, marginLeft: text || asked ? -13 : 0 }}>
            {!!text && <IconButton name="Copy" label={t('Copy the answer')} size={18} quiet onPress={() => copy(text)} />}
            {(!!text || !!asked) && <IconButton name="Ellipsis" label={t('More for this answer')} size={18} quiet onPress={() => openMenu({ text, asked })} />}
            <Text style={{ color: colors.muted, fontSize: 13 }}>
               {spent(Math.max(1000, turn.ms))} · {clock(turn.at)}
            </Text>
         </View>
      </View>
   );
}
// Whether a row came while the chat was looked at, and not with it; asked once, as it is first drawn.
// VI: Dòng này tới trong lúc đang xem chat, chứ không có sẵn từ đầu; chỉ hỏi một lần, khi nó được vẽ lần đầu.
const News = createContext<(row: Row) => boolean>(() => false);
function Arriving({ row, children }: { row: Row; children: ReactNode }) {
   const isNew = useContext(News);
   const [on] = useState(() => isNew(row));
   return <Arrive on={on}>{children}</Arrive>;
}
const renderRow = ({ item }: { item: Row }) => <Arriving row={item}>{drawRow(item)}</Arriving>;
function drawRow(item: Row) {
   switch (item.kind) {
      case 'tools':
         return <ToolGroup items={item.items} />;
      case 'changes':
         return <Changes files={item.files} />;
      case 'end':
         return <TurnEnd turn={item.turn} text={item.text} asked={item.asked} />;
      default:
         return <Message record={item} />;
   }
}
// The files a turn changed, its subagents' edits included, come before its last line, and that line copies what was
// said after the last tool: the turn's answer. `asked` is the message that opened the turn, if a person sent one.
// VI: Các file một lượt đã đổi, kể cả sửa đổi của subagent, đứng trước dòng cuối của lượt, và dòng đó sao chép những gì
// VI: được nói sau tool cuối cùng: câu trả lời của lượt. `asked` là tin đã mở lượt, nếu do người dùng gửi.
function visibleRows(records: Record[]) {
   const rows: Row[] = [];
   let changed: FileChange[] = [];
   let said: string[] = [];
   let answered = false;
   let asked: Asked | undefined;
   for (const record of records) {
      if (record.kind === 'user') {
         asked ??= record;
         // One said into the running turn starts nothing anew. VI: Tin nói vào lượt đang chạy không mở lượt mới.
         if (!record.joined) {
            changed = [];
            said = [];
         }
      }
      if (record.kind === 'tool' && record.done && !record.isError) changed.push(...toolChanges(record.name, record.input));
      if (record.kind === 'turn') {
         if (changed.length) rows.push({ kind: 'changes', id: record.id + ':changes', files: mergeChanges(changed) });
         rows.push({ kind: 'end', id: record.id, turn: record, text: said.join('\n\n'), asked });
         changed = [];
         said = [];
         asked = undefined;
         continue;
      }
      if (
         ('parent' in record && record.parent) ||
         record.kind === 'thinking' ||
         (record.kind === 'approval' && record.state === 'pending') ||
         (record.kind === 'text' && record.text.trim() === '[quiet]')
      )
         continue;
      if (record.kind === 'tool') answered = true;
      if (record.kind === 'text') {
         said = answered ? [record.text] : [...said, record.text];
         answered = false;
      }
      const last = rows.at(-1);
      if (record.kind === 'tool' && record.done && !record.isError) {
         if (last?.kind === 'tools') last.items.push(record);
         else if (last?.kind === 'tool' && last.done && !last.isError)
            rows[rows.length - 1] = { kind: 'tools', id: last.id, items: [last, record] };
         else rows.push(record);
      } else rows.push(record);
   }
   return rows;
}
// Messages and commands kept on this phone to use again: a tap writes one into the box, where it can be changed before it is
// sent; the words in the box now can be kept too.
// VI: Tin nhắn và lệnh giữ trên điện thoại này để dùng lại: chạm thì đưa vào ô nhập, sửa được trước khi gửi; chữ đang có trong
// VI: ô cũng giữ lại được.
function SavedSheet({ open, close, now, use }: { open: boolean; close: () => void; now: string; use: (words: string) => void }) {
   const { colors } = useColors();
   const saved = useStore((state) => state.settings.saved);
   const keep = (list: string[]) => void setSettings({ saved: list });
   return (
      <Sheet title={t('Saved messages')} open={open} close={close}>
         <View style={{ gap: 10, paddingHorizontal: 16 }}>
            {!!now && !saved.includes(now) && <Button wide variant="secondary" label={t('Save what is in the box')} onPress={() => keep([now, ...saved])} />}
            {saved.length ? (
               <Group>
                  {saved.map((words, index) => (
                     <View key={words} style={{ flexDirection: 'row', alignItems: 'center', borderTopWidth: index ? StyleSheet.hairlineWidth : 0, borderColor: colors.border }}>
                        <Pressable
                           android_ripple={{ color: colors.border }}
                           accessibilityRole="button"
                           accessibilityHint={t('Writes it into the message box')}
                           onPress={() => use(words)}
                           style={{ flex: 1, minHeight: 52, justifyContent: 'center', paddingLeft: 16, paddingVertical: 8 }}
                        >
                           <Text numberOfLines={2} style={{ color: colors.text, fontSize: 14, lineHeight: 20 }}>
                              {words}
                           </Text>
                        </Pressable>
                        <IconButton name="X" label={t('Remove {0}', words.slice(0, 40))} size={18} quiet onPress={() => keep(saved.filter((one) => one !== words))} />
                     </View>
                  ))}
               </Group>
            ) : (
               <Text style={{ color: colors.muted, fontSize: 14, lineHeight: 19 }}>{t('Write a message you use often, then open this again to save it. Saved messages stay on this phone.')}</Text>
            )}
         </View>
      </Sheet>
   );
}

// A long chat opens with its newest rows; the older ones come when asked for. The rows shown are all
// mounted, so the end of the list is always its real end: a list that measures as it goes would crawl there.
// VI: Chat dài mở ra với các dòng mới nhất; dòng cũ hơn hiện khi người dùng yêu cầu. Mọi dòng đang hiện đều được dựng,
// VI: nên cuối danh sách luôn là cuối thật: danh sách vừa cuộn vừa đo sẽ phải nhích dần tới đó.
const FIRST_ROWS = 40;
const MORE_ROWS = 60;
// No minimum time: the list starts that count again at every piece of a reply, so a picture just sent would
// stay grey until the agent stops. VI: Không đặt thời gian tối thiểu: danh sách đếm lại từ đầu ở mỗi mẩu trả lời, nên
// VI: ảnh vừa gửi sẽ xám cho tới khi agent dừng.
const VIEWABLE = { itemVisiblePercentThreshold: 1, minimumViewTime: 0 };
const NONE = new Set<string>();
// How long the rows may take to settle after the phone is turned. VI: Thời gian để các dòng dàn xong sau khi xoay máy.
const TURN_MS = 800;
// Claude's permission request has the id of the tool it asks for. VI: Yêu cầu cấp quyền của Claude mang id của chính tool mà nó xin.
const rowKey = (record: Row) => (record.kind === 'approval' ? 'approval:' : '') + record.id;

export function Chat({
   hostId,
   chatId,
   worktreeId,
   agent,
}: {
   hostId: string;
   chatId: string;
   worktreeId: string;
   agent?: string;
}) {
   const { colors } = useColors();
   const [records, setRecords] = useState<Record[]>([]);
   const [state, setState] = useState<ChatState>();
   const { text, images } = useStore((now) => now.drafts[`${hostId}:${chatId}`]) ?? EMPTY_DRAFT;
   const setText = (words: string) => changeDraft(hostId, chatId, () => ({ text: words }));
   const [choosing, setChoosing] = useState(false);
   const [savedOpen, setSavedOpen] = useState(false);
   const [menu, setMenu] = useState<ChatMenu>();
   // The message whose sheet is open, and whether it shows its words to select.
   // VI: Tin nhắn đang mở bảng, và bảng có đang hiện chữ để chọn hay không.
   const [message, setMessage] = useState<Opened>();
   const [selecting, setSelecting] = useState(false);
   useEffect(() => {
      if (message) setSelecting(false);
   }, [message]);
   // The field for other words than Allow or Deny. VI: Ô để trả lời khác ngoài Allow hay Deny.
   const [telling, setTelling] = useState(false);
   const [note, setNote] = useState('');
   const [failed, setFailed] = useState('');
   const [attempt, setAttempt] = useState(0);
   const [busy, setBusy] = useState(false);
   // Enter can arrive twice before the next render; the second must not answer again.
   // VI: Phím Enter có thể tới hai lần trước lần vẽ sau; lần thứ hai không được trả lời lại.
   const answering = useRef(false);
   const [picked, setPicked] = useState<{ [question: string]: string[] }>({});
   const status = useStore((now) => now.status[hostId]);
   const online = status === 'online';
   // The computer could not be reached since the last time it was; each new try reads "connecting" again.
   // VI: Không tới được máy tính từ lần kết nối gần nhất; mỗi lần thử lại đều ghi "connecting".
   const [cut, setCut] = useState(false);
   useEffect(() => {
      if (online || status === 'offline' || status === 'refused') setCut(!online);
   }, [status]);
   const list = useRef<FlatList<Row>>(null);
   const follow = useRef(true);
   const place = useRef({ y: 0, view: 0, content: 0 });
   const [away, setAway] = useState(false);
   // The row at the top and how far into it the person reads, taken when a scroll by hand ends; none at the end of the chat. Rows take
   // another height when the phone is turned, so a number of pixels would lead elsewhere.
   // VI: Dòng ở trên cùng và người dùng đang đọc tới đâu trong dòng đó, ghi lại khi cuộn tay xong; không có khi ở cuối chat. Xoay máy thì các
   // VI: dòng đổi chiều cao, nên nhớ theo số điểm ảnh sẽ dẫn tới chỗ khác.
   const spot = useRef<{ row: { offsetTop: number; offsetHeight: number }; index: number; part: number }>(undefined);
   const turning = useRef(0);
   const wide = useRef(0);
   const toEnd = () => {
      follow.current = true;
      spot.current = undefined;
      again.current = undefined;
   };
   // Rows hidden above, counted from the oldest so that new ones never shift what is on screen.
   // VI: Số dòng đang ẩn phía trên, đếm từ dòng cũ nhất để dòng mới không làm xê dịch phần đang xem.
   const [hidden, setHidden] = useState<number>();
   const before = useRemade(`chat:${hostId}:${chatId}`, () => spot.current && { hidden, index: spot.current.index, part: spot.current.part });
   const again = useRef(before);

   useEffect(() => {
      if (!online) return;
      // The chat as the computer has it: at first, after a reconnect, and after records were skipped for a
      // slow connection. What is on screen stays until the answer comes.
      // VI: Chat như máy tính đang có: lúc đầu, sau khi kết nối lại, và sau khi bản ghi bị bỏ qua vì kết nối chậm. Nội
      // VI: dung đang hiện được giữ tới khi có câu trả lời.
      const load = () =>
         void call<ChatState & { records: Record[] }>(hostId, 'chat.open', chatId, worktreeId, agent ?? 'claude').then(
            ({ records: all, ...rest }) => {
               setFailed('');
               setRecords(all);
               setHidden((now) => now ?? before?.hidden ?? Math.max(0, visibleRows(all).length - FIRST_ROWS));
               setState(rest);
            },
            // Cut off, it is read again once connected. VI: Bị ngắt giữa chừng thì được đọc lại khi có kết nối.
            (cause: Error) => cause instanceof LostAnswer || setFailed(cause.message)
         );
      setFailed('');
      load();
      retryLost(hostId, chatId);
      const unwatch = watch(hostId, 'chat', chatId);
      const unlisten = listen(hostId, (channel, values) => {
         if (resynced(channel, values, `chat:${chatId}`)) return load();
         if (values[0] !== chatId) return;
         if (channel === 'ai:chat:state') setState(values[1] as ChatState);
         if (channel === 'ai:chat:record') {
            const record = values[1] as Record;
            setRecords((before) => {
               // Claude's permission request reuses its tool call's id, so a record is known by id and kind;
               // by id alone the settled request would overwrite the tool and leave its card open.
               // VI: Yêu cầu cấp quyền của Claude dùng lại id của lệnh gọi tool, nên bản ghi được nhận theo id và loại;
               // VI: chỉ theo id thì yêu cầu đã trả lời sẽ ghi đè lên tool và thẻ xin quyền vẫn mở.
               const at = before.findIndex(({ id, kind }) => id === record.id && kind === record.kind);
               return at >= 0 ? before.map((one, index) => (index === at ? record : one)) : [...before, record];
            });
         }
      });
      return () => {
         unwatch();
         unlisten();
      };
   }, [hostId, chatId, online, attempt]);

   const pending = records
      .slice()
      .reverse()
      .find((record) => record.kind === 'approval' && record.state === 'pending') as Extract<Record, { kind: 'approval' }> | undefined;
   // A picture without words has nothing to offer while a permission is asked for, or when it cannot be sent again.
   // VI: Ảnh không kèm chữ thì không có gì để chọn khi đang xin quyền, hoặc khi không gửi lại được.
   const openMenu = useCallback((one?: Opened) => (!one || one.text.trim() || (!pending && canResend(one.asked!))) && setMessage(one), [!pending]);
   const rows = useMemo(() => visibleRows(records), [records]);
   const above = Math.min(hidden ?? 0, Math.max(0, rows.length - FIRST_ROWS));
   const shown = useMemo(() => rows.slice(above), [rows, above]);
   const working = state?.status === 'working' || state?.status === 'starting' || state?.status === 'waiting';
   const name = AGENT_NAMES[state?.agent ?? agent ?? ''] ?? 'agent';
   // The request being answered: it stays on the screen until the computer has taken the answer, says how it went, and then goes.
   // VI: Yêu cầu đang được trả lời: nó ở lại màn hình tới khi máy tính nhận câu trả lời, nói kết quả, rồi mới đi.
   const [held, setHeld] = useState<{ ask: NonNullable<typeof pending>; verdict?: Verdict }>();
   const [allowedAt, setAllowedAt] = useState(0);
   const asks = held?.ask ?? pending;
   // The message box comes back once the card has gone. VI: Ô nhập trở lại khi thẻ đã đi hẳn.
   const [covers, setCovers] = useState(!!asks);
   if (asks && !covers) setCovers(true);
   useEffect(() => {
      if (!held?.verdict) return;
      const timer = setTimeout(() => setHeld(undefined), VERDICT_MS);
      return () => clearTimeout(timer);
   }, [held]);
   const answer = (decision: 'allow' | 'allow-session' | 'deny', words?: string, answers?: { [question: string]: string }, place?: string) => {
      if (!pending || held || answering.current) return;
      answering.current = true;
      buzz();
      setHeld({ ask: pending });
      setBusy(true);
      void call(hostId, 'chat.answer', chatId, pending.id, {
         decision,
         ...(words ? { message: words } : {}),
         ...(answers ? { answers } : {}),
         ...(place ? { place } : {}),
      })
         .then(
            () => {
               setNote('');
               setTelling(false);
               setPicked({});
               setHeld({ ask: pending, verdict: decision === 'deny' ? 'deny' : 'allow' });
               if (decision !== 'deny') setAllowedAt(Date.now());
            },
            (cause: Error) => {
               setHeld(undefined);
               // Answered on the computer or ended: the chat is read again and the card goes without an alert.
               // VI: Đã trả lời trên máy tính hoặc đã kết thúc: đọc lại chat và thẻ đóng mà không báo lỗi.
               if (cause.message === CLOSED) setAttempt((now) => now + 1);
               else toast(t('Could not send: {0}', cause.message));
            }
         )
         .finally(() => {
            answering.current = false;
            setBusy(false);
         });
   };
   // An earlier message back in the box, after what is being written there; its images are on the computer already.
   // VI: Đưa một tin cũ trở lại ô nhập, sau phần đang viết dở; ảnh của nó đã nằm trên máy tính.
   const edit = ({ text: words, attachments }: Asked) => {
      const again = keptImages(hostId, chatId, attachments);
      changeDraft(hostId, chatId, (now) => ({ text: [now.text.trimEnd(), words].filter(Boolean).join('\n'), images: [...now.images, ...again] }));
      for (const { id, uri, ref } of again) if (!uri) void thumbnail(hostId, chatId, ref!).then((url) => changeImage(hostId, chatId, id, { uri: url }), () => {});
   };
   // Takes a waiting message out of the queue and into the box. The computer answers the same when it has just sent that message,
   // but the chat shows it by then, so it stays out of the box. When the answer is lost the computer may have removed it, so its
   // words are kept here too. VI: Lấy một tin đang chờ khỏi hàng đợi và đưa vào ô nhập. Máy tính trả lời y như vậy khi vừa gửi tin
   // VI: đó đi, nhưng lúc ấy chat đã hiện tin, nên tin không vào ô nữa. Khi mất câu trả lời, máy tính có thể đã bỏ tin, nên chữ của
   // VI: tin cũng được giữ ở đây.
   const [taking, setTaking] = useState(false);
   const editWaiting = (one: Asked & { id: string }) => {
      let isSent = false;
      const unlisten = listen(hostId, (channel, [id, record]) => {
         if (channel === 'ai:chat:record' && id === chatId && (record as Record).kind === 'user' && (record as Asked).text === one.text) isSent = true;
      });
      setTaking(true);
      void call(hostId, 'chat.unqueue', chatId, one.id, false)
         .catch((cause: Error) => {
            if (!(cause instanceof LostAnswer)) throw cause;
            if (!isSent) toast(t('The connection dropped. This message may still wait in the queue: look there before you send it.'));
         })
         .then(
            () => (isSent ? toast(t('This message was just sent.')) : edit(one)),
            (cause: Error) => toast(t('Could not update the chat: {0}', cause.message))
         )
         .finally(() => {
            unlisten();
            setTaking(false);
         });
   };
   const run = (method: string, ...args: unknown[]) =>
      void call(hostId, method, chatId, ...args).catch((cause: Error) => toast(t('Could not update the chat: {0}', cause.message)));
   // `/command` and `@file` as Desktop's composer offers them: commands come with the chat, files from the computer
   // (`mobile.files`, narrowed there by the typed words, asked 150 ms after the last key). A pick replaces the
   // word with Desktop's reference ("@path " or "/command ") and puts the caret after it.
   // VI: `/command` và `@file` như ô nhập của Desktop gợi ý: lệnh đi cùng chat, file lấy từ máy tính (`mobile.files`, lọc
   // VI: trên máy theo chữ đã gõ, hỏi sau phím cuối 150 ms). Chọn một gợi ý thì thay từ đang gõ bằng tham chiếu như Desktop
   // VI: ("@path " hoặc "/command ") và đặt con trỏ sau nó.
   // Until the box reports a selection the caret counts as at the end, where typing on a phone puts it.
   // VI: Tới khi ô nhập báo vị trí chọn, con trỏ được coi là ở cuối, nơi gõ trên điện thoại đặt nó.
   const [caret, setCaret] = useState<number>();
   const [moveCaret, setMoveCaret] = useState<number>();
   const [files, setFiles] = useState<string[] | 'old'>([]);
   const at = Math.min(caret ?? text.length, text.length);
   const token = tokenAt(text, at);
   // Suggestions for the words now typed only: the list empties when they change, and a late answer to older words
   // is dropped. VI: Gợi ý chỉ cho chữ đang gõ: danh sách trống khi chữ đổi, và câu trả lời muộn cho chữ cũ bị bỏ.
   const [ask] = useState(newestOnly);
   useEffect(() => {
      setFiles([]);
      ask.drop();
      if (token?.sign !== '@') return;
      const timer = setTimeout(
         () => ask(call<string[]>(hostId, 'mobile.files', worktreeId, token.word), setFiles, (cause) => setFiles(isOld(cause) ? 'old' : [])),
         150
      );
      return () => clearTimeout(timer);
   }, [token?.sign, token?.word]);
   const suggestions = !token
      ? []
      : token.sign === '/'
        ? (state?.commands ?? [])
             .filter((command) => command.toLowerCase().includes(token.word.toLowerCase()))
             .slice(0, 12)
             .map((command) => ({ label: `/${command}`, insert: `/${command} ` }))
        : files === 'old'
          ? []
          : files.slice(0, 12).map((file) => ({ label: file, insert: `@${file} ` }));
   const complete = (insert: string) => {
      if (!token) return;
      const after = token.start + insert.length;
      setText(text.slice(0, token.start) + insert + text.slice(at));
      setCaret(after);
      setMoveCaret(after);
   };
   const offers =
      token?.sign === '@' && files === 'old' ? (
         <Text style={{ color: colors.muted, fontSize: 14, lineHeight: 20, padding: 12 }}>{t('Update Flowie Desktop on this computer to mention files.')}</Text>
      ) : suggestions.length ? (
         <ScrollView keyboardShouldPersistTaps="always" style={{ maxHeight: 220 }}>
            {suggestions.map(({ label, insert }) => (
               <Pressable
                  key={label}
                  accessibilityRole="button"
                  accessibilityLabel={t('Insert {0}', label)}
                  android_ripple={{ color: colors.border }}
                  onPress={() => complete(insert)}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44, paddingHorizontal: 12 }}
               >
                  <Icon name={token?.sign === '/' ? 'Terminal' : 'FileCheck'} size={16} color={colors.muted} />
                  <Text numberOfLines={1} ellipsizeMode="head" style={{ flex: 1, color: colors.text, fontFamily: MONO, fontSize: 14 }}>
                     {label}
                  </Text>
               </Pressable>
            ))}
         </ScrollView>
      ) : undefined;
   const canSend = ({ text, images }: Draft) => (!!text.trim() || !!images.length) && images.length <= MOST_IMAGES && images.every(({ state }) => state === 'ready');
   const send = () => {
      // The draft as it is now: Enter may come before the last letters are drawn. VI: Bản nháp đúng lúc này: Enter có thể tới trước khi các chữ cuối được vẽ.
      const draft = getState().drafts[`${hostId}:${chatId}`] ?? EMPTY_DRAFT;
      if (!canSend(draft)) return;
      const { text, images } = draft;
      toEnd();
      const message = text.trim();
      const refs = images.flatMap(({ ref }) => (ref ? [ref] : []));
      buzz();
      const task = taskIn(message);
      void sendDraft(hostId, chatId, asked?.id, 'chat.message', chatId, message, ...(refs.length || task ? [refs, ...(task ? [task] : [])] : []));
   };
   // Only a computer that says so takes images; an older Flowie Desktop would refuse the upload.
   // VI: Chỉ máy tính có báo hỗ trợ mới nhận ảnh; Flowie Desktop cũ hơn sẽ từ chối.
   const attach = (from: 'library' | 'camera') => {
      setChoosing(false);
      const home = getState().homes[hostId];
      if (!home) return toast(t('Connect to this computer to send images.'));
      if (!home.images) return toast(t('Update Flowie Desktop to send images.'));
      if (images.length >= MOST_IMAGES) return toast(t('A message takes at most {0} images.', MOST_IMAGES));
      void addImages(hostId, chatId, from);
   };
   const [seen, setSeen] = useState(new Set<string>());
   // Hidden until it stands at the end, so opening a long chat does not flash its first rows; never for long.
   // VI: Ẩn cho tới khi đã ở cuối, để mở chat dài không nháy các dòng đầu; không bao giờ ẩn lâu.
   const [placed, setPlaced] = useState(false);
   const isPlaced = useRef(placed);
   isPlaced.current = placed;
   const imagePlace = useMemo(() => ({ hostId, chatId, seen: placed ? seen : NONE }), [hostId, chatId, seen, placed]);
   // The shared desk has no files. VI: Bàn chung không có file.
   const filesOf = useMemo(() => (worktreeId === DESK ? undefined : { hostId, worktreeId }), [hostId, worktreeId]);
   // The list takes one handler for its whole life. Rows passed while the chat is still hidden do not count.
   // VI: Danh sách chỉ nhận một hàm xử lý trong suốt vòng đời. Các dòng lướt qua khi chat còn ẩn thì không tính.
   const onSeen = useRef<NonNullable<FlatListProps<Row>['onViewableItemsChanged']>>(({ viewableItems }) =>
      setSeen((before) => {
         const now = isPlaced.current ? before : NONE;
         const fresh = viewableItems.filter(({ item }) => item.kind === 'user' && item.attachments?.length && !now.has(item.id));
         return fresh.length ? new Set([...now, ...fresh.map(({ item }) => item.id)]) : now;
      })
   ).current;

   // New text, the keyboard and the permission card all move the end of the chat; it stays in view while the
   // person is reading there. VI: Chữ mới, bàn phím và thẻ xin quyền đều đẩy cuối chat; phần cuối vẫn hiện khi người
   // VI: dùng đang đọc ở đó.
   const filled = shown.length > 0;
   useEffect(() => {
      if (placed || !filled) return;
      const timer = setTimeout(() => setPlaced(true), 500);
      return () => clearTimeout(timer);
   }, [placed, filled]);
   const measured = useRef(false);
   const frame = useRef(0);
   useEffect(() => () => cancelAnimationFrame(frame.current), []);
   const laid = () => [...(list.current?.getNativeScrollRef()?.getInnerViewRef()?.children ?? [])].map((one) => one as unknown as { offsetTop: number; offsetHeight: number });
   const mark = () => {
      const { y } = place.current;
      const all = follow.current ? [] : laid();
      const index = all.findIndex((one) => one.offsetTop + one.offsetHeight > y);
      const row = all[index];
      spot.current = row && { row, index, part: (y - row.offsetTop) / row.offsetHeight };
   };
   const { width } = useWindowDimensions();
   useLayoutEffect(() => {
      if (!spot.current) return;
      turning.current = performance.now() + TURN_MS;
      stick();
   }, [width]);
   const stick = (tries = 30) => {
      cancelAnimationFrame(frame.current);
      if (spot.current?.row.offsetHeight && performance.now() < turning.current) {
         const { row, part } = spot.current;
         follow.current = false;
         list.current?.getNativeScrollRef()?.scrollTo({ y: row.offsetTop + part * row.offsetHeight, animated: false });
         return setAway(true);
      }
      const { y, view, content } = place.current;
      const left = content - y - view;
      setAway(!follow.current && left > 48);
      if (!follow.current) return;
      // The native scroll view knows the real end; the list's own scrollToEnd leaves out the padding.
      // It ignores the call when its rows are not laid out yet, so ask again until it reports the end.
      // VI: Khung cuộn gốc biết đúng điểm cuối; scrollToEnd của danh sách bỏ sót phần đệm.
      // VI: Nó bỏ qua lệnh khi các dòng chưa dàn xong, nên gọi lại tới khi nó báo đã ở cuối.
      list.current?.getScrollResponder()?.scrollToEnd({ animated: false });
      if (tries && left > 1) frame.current = requestAnimationFrame(() => stick(tries - 1));
      else if (measured.current) setPlaced(true);
   };
   const last = records.at(-1);
   // How the newest turn stands. VI: Lượt mới nhất đang ra sao.
   const mood: Mood =
      pending || state?.status === 'waiting'
         ? 'waiting'
         : working
           ? !last || last.kind === 'user' || last.kind === 'turn' || (last.kind === 'thinking' && !last.done)
              ? 'thinking'
              : 'working'
           : last?.kind === 'turn'
             ? last.isError && last.error && last.error !== 'Interrupted by the user.'
                ? 'failed'
                : 'done'
             : state?.status === 'failed'
               ? 'failed'
               : 'idle';
   const asked = records
      .slice()
      .reverse()
      .find((record) => record.kind === 'user') as Extract<Record, { kind: 'user' }> | undefined;
   const sending = useSending(hostId, chatId, asked);
   // A message of one's own came in as it was sent. VI: Tin của chính mình đã trượt vào lúc gửi.
   const known = useRef(new Set<string>());
   const sent = useRef(false);
   const isNew = useCallback((row: Row) => isPlaced.current && !known.current.has(rowKey(row)) && !(row.kind === 'user' && sent.current), []);
   useEffect(() => {
      rows.forEach((row) => known.current.add(rowKey(row)));
      sent.current = !!sending.length;
   });
   const running = records.findLast((record) => record.kind === 'tool' && !record.done) as Extract<Record, { kind: 'tool' }> | undefined;
   const [doing, , onWhat] = running ? toolLine(running.name, running.input) : [moodWord(mood), '', ''];
   const isAtWork = working && (!pending || !!held?.verdict);
   const queue = state?.queued.filter((q) => !q.quiet) ?? [];
   const steps = useMemo(() => planOf(records), [records]);
   const left = steps.filter(({ status }) => status !== 'done').length;
   const questions =
      asks?.toolName === 'AskUserQuestion'
         ? ((asks.input.questions as { question: string; multiSelect?: boolean; options?: { label: string }[]; secret?: boolean }[]) ?? [])
         : [];
   // One plain question is answered by the tap; several, one with many answers or one without choices wait for Answer.
   // VI: Một câu hỏi đơn thì bấm là trả lời; nhiều câu, câu chọn nhiều đáp án hoặc câu không có lựa chọn thì chờ nút Answer.
   const instant = questions.length === 1 && !questions[0].multiSelect && !!questions[0].options?.length;
   // A computer without `folders` (before 0.41.0) writes answers into its log, so a secret is not taken for it.
   // VI: Máy tính không có `folders` (trước 0.41.0) ghi câu trả lời vào nhật ký, nên không nhận thông tin bí mật cho máy đó.
   const logs = useStore((state) => !state.homes[hostId]?.folders);
   // A secret goes as it was typed, any other answer without the spaces around it; spaces alone are no answer.
   // VI: Câu trả lời bí mật được gửi đúng như đã gõ, các câu khác thì bỏ khoảng trắng ở hai đầu; chỉ có khoảng trắng thì chưa phải câu trả lời.
   const given = ({ question, secret }: (typeof questions)[number], from = picked) => {
      const words = (from[question] ?? []).join(', ');
      return secret && words.trim() ? words : words.trim();
   };
   const reply = (from = picked) => {
      if (!off && questions.every((question) => given(question, from))) answer('allow', undefined, Object.fromEntries(questions.map((question) => [question.question, given(question, from)])));
   };
   const plan = asks?.toolName === 'ExitPlanMode';
   const choice = asks?.toolName === FLOW_TOOL ? flowChoice(asks.input) : undefined;
   const calm = useCalm(`${asks?.id} ${covers}`);
   // Nothing can be answered while the computer cannot be reached. VI: Không tới được máy tính thì không trả lời được gì.
   const off = busy || !online;
   const side = useSide();
   // On a tablet, lines of about 68 letters in the middle of a wide tile. VI: Trên máy tính bảng, dòng dài khoảng 68 chữ, nằm giữa ô rộng.
   const read = useReading();
   const column = useTablet() ? ({ alignSelf: 'center', width: '100%', maxWidth: read(16) * 34 + 32 } as const) : undefined;
   const configure = (change: ChatChange) => run('chat.configure', change);
   return (
      <ImagePlace.Provider value={imagePlace}>
         <MessageMenu.Provider value={openMenu}>
         <FilesOf.Provider value={filesOf}>
         {!!state?.spent?.tokens && (
            <Text style={{ paddingHorizontal: 16, paddingBottom: 4, fontSize: 13, lineHeight: 18, color: colors.muted }}>{spentWords(state.spent)}</Text>
         )}
         <View style={{ flex: 1, minHeight: 0 }}>
            <FlatList
               ref={list}
               style={{ flex: 1, minHeight: 0, opacity: filled && !placed ? 0 : 1 }}
               data={shown}
               keyExtractor={rowKey}
               renderItem={renderRow}
               onViewableItemsChanged={onSeen}
               viewabilityConfig={VIEWABLE}
               keyboardShouldPersistTaps="handled"
               initialNumToRender={Math.max(FIRST_ROWS, shown.length)}
               maintainVisibleContentPosition={away ? { minIndexForVisible: 0 } : undefined}
               ListHeaderComponent={
                  above ? (
                     <Button
                        small
                        variant="ghost"
                        label={t('Show earlier messages')}
                        onPress={() => setHidden(Math.max(0, above - MORE_ROWS))}
                     />
                  ) : undefined
               }
               ListEmptyComponent={
                  failed ? (
                     <Empty title={t('Could not open this chat')}>
                        <Text style={{ color: colors.muted, fontSize: 14, lineHeight: 20, textAlign: 'center' }}>{failed}</Text>
                        <Button label={t('Try again')} onPress={() => setAttempt(attempt + 1)} />
                     </Empty>
                  ) : pending || sending.length ? undefined : state ? (
                     <Empty title={t('Start a conversation')}>{t('Type a message below.')}</Empty>
                  ) : cut ? (
                     <Empty title={t('Not connected')}>{t('This chat shows here once the computer can be reached.')}</Empty>
                  ) : (
                     <Skeleton rows={3} />
                  )
               }
               onScroll={({ nativeEvent: e }) => {
                  // Only moving up leaves the end: text that grows under a scroll on its way down must not.
                  // VI: Chỉ khi cuộn lên mới rời cuối: chữ dài thêm lúc đang cuộn xuống thì không.
                  const y = e.contentOffset.y;
                  const up = y < place.current.y;
                  place.current = { y, view: e.layoutMeasurement.height, content: e.contentSize.height };
                  if (performance.now() < turning.current) return;
                  if (y + e.layoutMeasurement.height >= e.contentSize.height - 48) follow.current = true;
                  else if (up) follow.current = false;
                  setAway(!follow.current);
               }}
               onScrollBeginDrag={() => (again.current = undefined)}
               onScrollEndDrag={mark}
               onMomentumScrollEnd={mark}
               contentContainerStyle={{ ...column, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 12, gap: 12 }}
               onContentSizeChange={(across, height) => {
                  place.current.content = height;
                  // The rows take their new height only now, which on a slow phone is long after it was turned or folded.
                  // VI: Tới lúc này các dòng mới có chiều cao mới; trên máy chậm, việc đó tới muộn hơn nhiều so với lúc xoay hay gập máy.
                  const row = filled && again.current && laid()[again.current.index];
                  if (row) spot.current = { row, ...again.current! };
                  if ((row || across !== wide.current) && spot.current) turning.current = performance.now() + TURN_MS;
                  wide.current = across;
                  measured.current = filled;
                  stick();
               }}
               onLayout={({ nativeEvent: e }) => {
                  place.current.view = e.layout.height;
                  stick();
               }}
               ListFooterComponent={
                  sending.length || isAtWork ? (
                     <View style={{ gap: 12 }}>
                        <SendingMessages messages={sending} />
                        {isAtWork && <WorkLine name={name} text={`${doing} ${onWhat}`.trim()} color={colors.caution} since={asked && Math.max(asked.at, allowedAt)} />}
                     </View>
                  ) : undefined
               }
            />
            {away && (
               <View style={{ position: 'absolute', right: 12, bottom: 12 }}>
                  <IconButton
                     round
                     name="ChevronDown"
                     label={t('Scroll to latest')}
                     onPress={() => {
                        toEnd();
                        stick();
                     }}
                  />
               </View>
            )}
         </View>
         <Rows up style={{ ...column, maxHeight: side ? '88%' : '72%' }} moved={() => setCovers(false)}>
         {asks && (
            <AskCard
               key={asks.id}
               {...calm}
               verdict={held?.verdict}
               words={held?.verdict === 'allow' ? (plan ? t('Approved') : questions.length ? t('Answered') : undefined) : undefined}
               style={{
                  flexShrink: 1,
                  margin: 12,
                  marginTop: 0,
                  paddingVertical: 14,
                  gap: 10,
                  elevation: 3,
               }}
            >
               <Text style={{ paddingHorizontal: 16, color: colors.text, fontWeight: '600', fontSize: 16, lineHeight: 22 }}>
                  {asks.toolName === 'AskUserQuestion'
                     ? t('{0} has a question', name)
                     : choice
                       ? t('Run the flow for {0}?', choice.task)
                     : (!hasOwnTitle(asks.toolName) && asks.title) ||
                       askTitle(asks.toolName, toolLine(asks.toolName, asks.input)[2])}
               </Text>
               {/* A long plan or command scrolls here, so the answers under it never leave the screen.
                   VI: Kế hoạch hay lệnh dài thì cuộn trong khung này, để các nút trả lời bên dưới không bao giờ ra khỏi màn hình. */}
               <ScrollView keyboardShouldPersistTaps="handled" style={{ flexGrow: 0, flexShrink: 1 }} contentContainerStyle={{ paddingHorizontal: 16, gap: 10 }}>
                  {plan ? (
                     <Markdown text={str(asks.input.plan)} />
                  ) : asks.toolName === 'AskUserQuestion' ? (
                     questions.map((question) => (
                        <View key={question.question} style={{ gap: 8 }}>
                           <Text style={{ color: colors.text, fontSize: 16, lineHeight: 24 }}>{question.question}</Text>
                           {(question.options ?? []).map((option) => (
                              <Button
                                 key={option.label}
                                 wide
                                 label={option.label}
                                 disabled={off}
                                 selected={picked[question.question]?.includes(option.label)}
                                 variant={picked[question.question]?.includes(option.label) ? 'primary' : 'secondary'}
                                 onPress={() => {
                                    if (instant) return answer('allow', undefined, { [question.question]: option.label });
                                    const now = picked[question.question] ?? [];
                                    const next = !question.multiSelect
                                       ? [option.label]
                                       : now.includes(option.label)
                                         ? now.filter((one) => one !== option.label)
                                         : [...now, option.label];
                                    setPicked({ ...picked, [question.question]: next });
                                 }}
                              />
                           ))}
                           {/* Codex may ask without choices: the answer is typed, masked when it is a secret.
                               VI: Codex có thể hỏi mà không kèm lựa chọn: câu trả lời được gõ vào, che chữ khi là bí mật. */}
                           {!question.options?.length && question.secret && logs && (
                              <Text style={{ color: colors.muted, fontSize: 14, lineHeight: 20 }}>{t('Answer this on the computer, or update Flowie Desktop there first.')}</Text>
                           )}
                           {!question.options?.length && !(question.secret && logs) && (
                              <AnswerInput
                                 send={(words) => reply({ ...picked, [question.question]: [words] })}
                                 accessibilityLabel={question.question}
                                 multiline={!question.secret}
                                 secureTextEntry={question.secret}
                                 autoCapitalize={question.secret ? 'none' : 'sentences'}
                                 editable={!off}
                                 value={picked[question.question]?.[0] ?? ''}
                                 onChangeText={(words) => setPicked({ ...picked, [question.question]: [words] })}
                                 placeholder={t('Answer…')}
                                 placeholderTextColor={colors.muted}
                                 style={{ minHeight: 44, maxHeight: 120, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 16, borderWidth: 1, borderColor: colors.border, fontSize: 16, color: colors.text }}
                              />
                           )}
                        </View>
                     ))
                  ) : choice ? (
                     <FlowChoice {...choice} agent={name} disabled={off} pick={(place) => answer('allow', undefined, undefined, place)} />
                  ) : (
                     <Request tool={asks.toolName} input={asks.input} description={asks.description} />
                  )}
               </ScrollView>
               <View style={{ paddingHorizontal: 16, gap: 8 }}>
                  {asks.toolName === 'AskUserQuestion' ? (
                     !instant &&
                     !!questions.length && (
                        <Button
                           wide
                           variant="primary"
                           label={t('Answer')}
                           disabled={off || !questions.every((question) => given(question))}
                           onPress={() => reply()}
                        />
                     )
                  ) : choice ? (
                     <Button wide variant="secondary" label={t('Do not run')} disabled={off} onPress={() => answer('deny')} />
                  ) : (
                     <>
                        {!side && <Button wide variant="primary" label={plan ? t('Start') : t('Allow')} disabled={off} onPress={() => answer('allow')} />}
                        <View style={{ flexDirection: 'row', gap: 8 }}>
                           {side && <Button wide variant="primary" label={plan ? t('Start') : t('Allow')} disabled={off} onPress={() => answer('allow')} style={{ flex: 1 }} />}
                           {!plan && (
                              <Button wide variant="secondary" label={t('Allow for session')} disabled={off} onPress={() => answer('allow-session')} style={{ flex: 1 }} />
                           )}
                           <Button wide variant="secondary" label={t('Deny')} disabled={off} onPress={() => answer('deny')} style={{ flex: 1 }} />
                        </View>
                     </>
                  )}
                  {choice ? null : telling ? (
                     <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 4, padding: 4, borderRadius: 16, borderWidth: 1, borderColor: colors.border }}>
                        <AnswerInput
                           send={(words) => !off && words.trim() && answer('deny', words.trim())}
                           autoFocus
                           accessibilityLabel={t('Alternative instruction')}
                           multiline
                           submitBehavior="submit"
                           value={note}
                           onChangeText={setNote}
                           placeholder={t('Tell {0} what to do instead…', name)}
                           placeholderTextColor={colors.muted}
                           style={{ flex: 1, minHeight: 44, maxHeight: 120, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, lineHeight: 22, color: colors.text }}
                           onSubmitEditing={() => note.trim() && answer('deny', note.trim())}
                        />
                        <IconButton name="ArrowUp" label={t('Send')} round primary={!!note.trim()} disabled={off || !note.trim()} onPress={() => answer('deny', note.trim())} />
                     </View>
                  ) : (
                     <Button variant="ghost" label={t('Tell {0} what to do instead…', name)} onPress={() => setTelling(true)} />
                  )}
               </View>
            </AskCard>
         )}
         </Rows>
         {!asks && !covers && (
            <View style={{ ...column, paddingHorizontal: 12, paddingTop: 4, paddingBottom: 8, gap: 8 }}>
               {/* What is still to do and what waits to be sent, on one line that opens. A list that is done says nothing more.
                   VI: Việc còn phải làm và tin chờ gửi, trên một dòng mở ra được. Danh sách đã xong thì không còn gì để nói. */}
               {(!!left || !!queue.length) && (
                  <ScrollView keyboardShouldPersistTaps="handled" style={{ maxHeight: 200, flexGrow: 0 }}>
                     <Disclosure label={[left && t('To-do {0} of {1}', steps.length - left, steps.length), queue.length && t('Queue · {0}', many(queue.length, 'message'))].filter(Boolean).join('  ·  ')}>
                        {!!left && steps.map(({ text, status }, index) => (
                           <View key={index} accessible accessibilityLabel={`${text}, ${status === 'done' ? t('Done') : status === 'now' ? t('Working') : t('Not started')}`} style={{ flexDirection: 'row', gap: 10, paddingVertical: 4 }}>
                              <View style={{ width: 16, height: 20, alignItems: 'center', justifyContent: 'center' }}>
                                 {status === 'done' ? <Icon name="Check" size={16} color={colors.added} /> : <Dot color={status === 'now' ? STATE.working : colors.border} />}
                              </View>
                              <Text style={{ flex: 1, color: status === 'done' ? colors.muted : colors.text, fontSize: 14, lineHeight: 20 }}>{text}</Text>
                           </View>
                        ))}
                        {queue.map((q) => (
                           <View key={q.id} style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                              <View style={{ flex: 1, gap: 4 }}>
                                 {!!q.attachments?.length && <SentFiles files={q.attachments} />}
                                 {!!q.text.trim() && <Text style={{ color: colors.text, fontSize: 14, lineHeight: 20 }}>{q.text}</Text>}
                              </View>
                              {canResend(q) && (
                                 <IconButton
                                    label={t('Edit')}
                                    name="Pencil"
                                    disabled={taking}
                                    onPress={() => editWaiting(q)}
                                 />
                              )}
                              <Button label={t('Send now')} small onPress={() => run('chat.unqueue', q.id, true)} />
                              <IconButton label={t('Remove from queue')} name="X" onPress={() => run('chat.unqueue', q.id, false)} />
                           </View>
                        ))}
                     </Disclosure>
                  </ScrollView>
               )}
               {state && <SwitchNote state={state} configure={configure} />}
               <Composer
                  id={`${hostId}:${chatId}`}
                  value={text}
                  onChange={setText}
                  send={send}
                  attach={() => setChoosing(true)}
                  images={!!images.length && <DraftImages hostId={hostId} chatId={chatId} images={images} />}
                  ready={canSend({ text, images })}
                  stop={working ? () => run('chat.stop') : undefined}
                  suggestion={working ? undefined : state?.suggestion}
                  placeholder={working ? t('Queue a follow-up…') : t('Message, @file or /command')}
                  caret={(where) => {
                     setCaret(where);
                     setMoveCaret(undefined);
                  }}
                  moveCaret={moveCaret}
                  above={offers}
                  tools={state && <ChatChips state={state} show={setMenu} />}
                  hold={!!menu || choosing || savedOpen}
               />
               <SavedSheet
                  open={savedOpen}
                  close={() => setSavedOpen(false)}
                  now={text.trim()}
                  use={(words) => {
                     setText([text.trimEnd(), words].filter(Boolean).join('\n'));
                     setSavedOpen(false);
                  }}
               />
               <Sheet title={t('Add')} open={choosing} close={() => setChoosing(false)}>
                  {(['library', 'camera'] as const).map((from) => (
                     <SheetRow
                        key={from}
                        icon={<Icon name={from === 'library' ? 'Image' : 'Camera'} color={colors.text} />}
                        label={from === 'library' ? t('Photo library') : t('Camera')}
                        onPress={() => attach(from)}
                     />
                  ))}
                  <SheetRow
                     icon={<Icon name="TextCursorInput" color={colors.text} />}
                     label={t('Saved messages')}
                     onPress={() => {
                        setChoosing(false);
                        setSavedOpen(true);
                     }}
                  />
               </Sheet>
               {state && <ChatSheets state={state} menu={menu} close={() => setMenu(undefined)} configure={configure} />}
            </View>
         )}
            <Sheet title={t('Message')} open={!!message} close={() => openMenu(undefined)}>
               {selecting ? (
                  <Text selectable style={{ paddingHorizontal: 16, color: colors.text, fontSize: 16, lineHeight: 24 }}>
                     {message?.text}
                  </Text>
               ) : (
                  <View style={{ paddingHorizontal: 16, gap: 10 }}>
                     {!!message?.text && (
                        <Group>
                           <SheetRow
                              icon={<Icon name="Copy" color={colors.text} />}
                              label={t('Copy')}
                              onPress={() => {
                                 openMenu(undefined);
                                 copy(message.text);
                              }}
                           />
                           <SheetRow icon={<Icon name="TextCursorInput" color={colors.text} />} label={t('Select text')} onPress={() => setSelecting(true)} />
                        </Group>
                     )}
                     {/* While a permission is asked for, the message box is not there to edit in. VI: Khi đang xin quyền thì không có ô nhập để sửa. */}
                     {message?.asked && canResend(message.asked) && !pending && (
                        <>
                           <Group>
                              <SheetRow
                                 icon={<Icon name="Pencil" color={colors.text} />}
                                 label={t('Edit and send again')}
                                 about={t('Puts your message in the box to change')}
                                 onPress={() => {
                                    openMenu(undefined);
                                    edit(message.asked!);
                                 }}
                              />
                              {!working && !sending.length && (
                                 <SheetRow
                                    icon={<Icon name="RefreshCw" color={colors.text} />}
                                    label={t('Run again')}
                                    about={t('Sends the same message as a new turn')}
                                    onPress={() => {
                                       openMenu(undefined);
                                       buzz();
                                       toEnd();
                                       const { text: words, attachments } = message.asked!;
                                       void sendMessage(hostId, chatId, asked?.id, { text: words, images: keptImages(hostId, chatId, attachments) }, 'chat.message', chatId, words, attachments?.map(({ ref }) => ref) ?? []);
                                    }}
                                 />
                              )}
                           </Group>
                           <Text style={{ color: colors.muted, fontSize: 13, lineHeight: 18, paddingHorizontal: 4 }}>{t('The agent still remembers the earlier turn, and files it changed stay changed.')}</Text>
                        </>
                     )}
                  </View>
               )}
            </Sheet>
         </FilesOf.Provider>
         </MessageMenu.Provider>
      </ImagePlace.Provider>
   );
}
