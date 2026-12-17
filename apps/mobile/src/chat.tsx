// A chat with an agent on the phone, after the desktop's chat pane and the prototype: the person's
// bubbles, the agent's Markdown, a line per tool (present tense while it runs), "Worked for", the
// permission card with Allow / Allow for this session / Deny or other words, the queue, and the box with
// the permission mode, the model and Stop.
// VI: Chat với agent trên điện thoại, theo khung chat của desktop và prototype: bong bóng của người dùng, Markdown
// VI: của agent, mỗi tool một dòng (thì hiện tại khi đang chạy), "Worked for", thẻ xin quyền với Allow / Allow for
// VI: this session / Deny hoặc lời khác, hàng đợi, và ô nhập kèm chế độ quyền, model và Stop.
import { useEffect, useRef, useState } from 'react';
import { ActionSheetIOS, Alert, FlatList, Platform, Pressable, Text, TextInput, View } from 'react-native';
import { Markdown } from './markdown';
import { call, listen, watch, resynced } from './store';
import { MONO, STATE, useColors } from './theme';
import { AGENT_NAMES, Button, Chip, Dot } from './ui';

type Record =
   | { kind: 'user'; id: string; text: string; at: number }
   | { kind: 'text'; id: string; text: string; parent?: string }
   | { kind: 'thinking'; id: string; text: string; parent?: string }
   | { kind: 'tool'; id: string; name: string; input: Record2; parent?: string; done?: boolean; isError?: boolean }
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
   | { kind: 'orchestration'; id: string; event: string; worker: string; text: string }
   | { kind: 'bot'; id: string; event: string; text: string };
type Record2 = { [key: string]: unknown };
type ChatState = {
   chatId: string;
   agent: string;
   status: string;
   model: string;
   permissionMode: string;
   effort: string;
   models: { value: string; label: string }[];
   queued: { id: string; text: string; quiet?: boolean }[];
};

const str = (value: unknown) => (typeof value === 'string' ? value : '');
const base = (path: string) => path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;

// How a tool reads: its verb while it runs and once done, and what it acted on.
// VI: Cách đọc một tool: động từ khi đang chạy và khi xong, và nó tác động lên gì.
function toolLine(name: string, input: Record2): [string, string, string] {
   switch (name) {
      case 'Read':
         return ['Reading', 'Read', base(str(input.file_path))];
      case 'Edit':
      case 'MultiEdit':
      case 'NotebookEdit':
         return ['Editing', 'Edited', base(str(input.file_path ?? input.notebook_path))];
      case 'Write':
         return ['Writing', 'Wrote', base(str(input.file_path))];
      case 'Bash':
         return ['Running', 'Ran', str(input.command)];
      case 'Grep':
         return ['Searching', 'Searched', str(input.pattern)];
      case 'Glob':
         return ['Listing', 'Listed', str(input.pattern)];
      case 'WebFetch':
         return ['Fetching', 'Fetched', str(input.url)];
      case 'WebSearch':
         return ['Searching the web for', 'Searched the web for', str(input.query)];
      case 'TodoWrite':
         return ['Updating the to-do list', 'Updated the to-do list', ''];
      case 'Patch':
         return ['Editing', 'Edited', ''];
      default:
         return [name, name, ''];
   }
}

const MODES = [
   { value: 'default', label: 'Ask for approval' },
   { value: 'acceptEdits', label: 'Accept edits' },
   { value: 'plan', label: 'Plan' },
   { value: 'bypassPermissions', label: 'Full access' },
];

// A choice from a short list, as the platform shows it. VI: Chọn một mục trong danh sách ngắn, theo kiểu của hệ điều hành.
function choose(title: string, options: { value: string; label: string }[], pick: (value: string) => void) {
   if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions(
         { title, options: [...options.map(({ label }) => label), 'Huỷ'], cancelButtonIndex: options.length },
         (index) => index < options.length && pick(options[index].value)
      );
      return;
   }
   Alert.alert(title, undefined, [
      ...options.slice(0, 3).map(({ value, label }) => ({ text: label, onPress: () => pick(value) })),
      ...(options.length > 3 ? [{ text: 'Thêm…', onPress: () => choose(title, options.slice(3), pick) }] : []),
   ]);
}

export function Chat({
   hostId,
   chatId,
   worktreeId,
   agent,
   draft,
}: {
   hostId: string;
   chatId: string;
   worktreeId: string;
   agent?: string;
   draft?: string;
}) {
   const { colors } = useColors();
   const [records, setRecords] = useState<Record[]>([]);
   const [state, setState] = useState<ChatState>();
   const [text, setText] = useState(draft ?? '');
   const [note, setNote] = useState('');
   const [failed, setFailed] = useState('');
   const list = useRef<FlatList<Record>>(null);

   useEffect(() => {
      setRecords([]);
      setFailed('');
      // The chat as the computer has it: at first, and after records were skipped for a slow connection.
      // VI: Chat như máy tính đang có: lúc đầu, và sau khi bản ghi bị bỏ qua vì kết nối chậm.
      const load = () =>
         void call<ChatState & { records: Record[] }>(hostId, 'chat.open', chatId, worktreeId, agent ?? 'claude').then(
            ({ records: all, ...rest }) => {
               setRecords(all);
               setState(rest);
            },
            (cause: Error) => setFailed(cause.message)
         );
      load();
      const unwatch = watch(hostId, 'chat', chatId);
      const unlisten = listen(hostId, (channel, values) => {
         if (resynced(channel, values, `chat:${chatId}`)) return load();
         if (values[0] !== chatId) return;
         if (channel === 'ai:chat:state') setState(values[1] as ChatState);
         if (channel === 'ai:chat:record') {
            const record = values[1] as Record;
            setRecords((before) => {
               const at = before.findIndex(({ id }) => id === record.id);
               return at >= 0 ? before.map((one, index) => (index === at ? record : one)) : [...before, record];
            });
         }
      });
      return () => {
         unwatch();
         unlisten();
      };
   }, [hostId, chatId]);

   const pending = [...records].reverse().find((record) => record.kind === 'approval' && record.state === 'pending') as
      | Extract<Record, { kind: 'approval' }>
      | undefined;
   const shown = records.filter(
      (record) =>
         !('parent' in record && record.parent) &&
         record.kind !== 'thinking' &&
         !(record.kind === 'approval' && record.state === 'pending') &&
         !(record.kind === 'text' && record.text.trim() === '[quiet]')
   );
   const working = state?.status === 'working' || state?.status === 'starting' || state?.status === 'waiting';
   const name = AGENT_NAMES[state?.agent ?? agent ?? ''] ?? 'agent';
   const answer = (decision: 'allow' | 'allow-session' | 'deny', words?: string, answers?: { [question: string]: string }) => {
      if (!pending) return;
      void call(hostId, 'chat.answer', chatId, pending.id, { decision, ...(words ? { message: words } : {}), ...(answers ? { answers } : {}) }).catch(
         (cause: Error) => Alert.alert('Không gửi được', cause.message)
      );
      setNote('');
   };
   const send = () => {
      const message = text.trim();
      if (!message) return;
      setText('');
      void call(hostId, 'chat.message', chatId, message).catch((cause: Error) => Alert.alert('Không gửi được', cause.message));
   };

   const item = ({ item: record }: { item: Record }) => {
      switch (record.kind) {
         case 'user':
            return (
               <View style={{ alignSelf: 'flex-end', maxWidth: '85%', backgroundColor: colors.subtle, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 8 }}>
                  <Text style={{ color: colors.text, fontSize: 14.5, lineHeight: 21 }} selectable>
                     {record.text}
                  </Text>
               </View>
            );
         case 'text':
            return <Markdown text={record.text} />;
         case 'tool': {
            const [doing, did, target] = toolLine(record.name, record.input);
            return (
               <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
                  <Dot color={!record.done ? STATE.working : record.isError ? STATE.failed : colors.muted} size={6} />
                  <Text numberOfLines={1} style={{ flex: 1, color: colors.muted, fontSize: 13 }}>
                     {record.done ? did : doing}{' '}
                     <Text style={{ color: colors.text, fontFamily: record.name === 'Bash' ? MONO : undefined, fontSize: 12.5 }}>{target}</Text>
                  </Text>
               </View>
            );
         }
         case 'approval':
            return (
               <Text style={{ color: colors.muted, fontSize: 12.5 }}>
                  {record.state === 'allowed' ? '✓ Allowed' : record.state === 'denied' ? '✕ Denied' : '· Not answered'} {toolLine(record.toolName, record.input)[2]}
               </Text>
            );
         case 'turn':
            return (
               <Text style={{ color: record.isError ? colors.error : colors.muted, fontSize: 12 }}>
                  Worked for {Math.max(1, Math.round(record.ms / 1000))}s{record.isError && record.error ? ` · ${record.error}` : ''}
               </Text>
            );
         case 'notice':
            return (
               <View style={{ borderWidth: 1, borderRadius: 10, padding: 10, borderColor: record.tone === 'error' ? STATE.failed : colors.border }}>
                  <Text style={{ color: record.tone === 'error' ? colors.error : colors.muted, fontSize: 13 }}>{record.text}</Text>
               </View>
            );
         case 'switch':
            return <Text style={{ color: colors.muted, fontSize: 12, textAlign: 'center' }}>— {AGENT_NAMES[record.from] ?? record.from} → {AGENT_NAMES[record.to] ?? record.to} —</Text>;
         case 'orchestration':
            return (
               <Text style={{ color: colors.muted, fontSize: 13 }}>
                  {record.event === 'started' ? 'Started worker' : record.event === 'update' ? 'Update from worker' : 'Task from coordinator'}{' '}
                  <Text style={{ color: colors.text, fontWeight: '600' }}>{record.worker}</Text>
                  {record.text ? `: ${record.text}` : ''}
               </Text>
            );
         case 'bot':
            return <Text style={{ color: colors.muted, fontSize: 13 }}>✦ {record.event === 'automation' ? `Automation · ${record.text}` : record.text}</Text>;
         default:
            return null;
      }
   };

   const questions = pending?.toolName === 'AskUserQuestion' ? ((pending.input.questions as { question: string; options?: { label: string }[] }[]) ?? []) : [];
   return (
      <View style={{ flex: 1 }}>
         {!!failed && <Text style={{ color: colors.error, padding: 14 }}>Không mở được chat: {failed}</Text>}
         <FlatList
            ref={list}
            data={shown}
            keyExtractor={(record) => record.id}
            renderItem={item}
            contentContainerStyle={{ padding: 14, gap: 12 }}
            onContentSizeChange={() => list.current?.scrollToEnd({ animated: false })}
            ListFooterComponent={
               working && !pending ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
                     <Dot color={STATE.working} />
                     <Text style={{ color: colors.muted, fontSize: 13 }}>{name} đang làm…</Text>
                  </View>
               ) : undefined
            }
         />
         {pending ? (
            <View style={{ margin: 12, borderWidth: 1, borderColor: STATE.needs, borderRadius: 14, padding: 12, gap: 9, backgroundColor: colors.card }}>
               <Text style={{ color: colors.text, fontWeight: '600', fontSize: 15 }}>
                  {pending.toolName === 'Bash'
                     ? 'Chạy lệnh?'
                     : pending.toolName === 'ExitPlanMode'
                       ? 'Bắt đầu theo kế hoạch?'
                       : pending.toolName === 'AskUserQuestion'
                         ? `${name} hỏi bạn`
                         : ['Edit', 'Write', 'MultiEdit', 'Patch', 'NotebookEdit'].includes(pending.toolName)
                           ? `Sửa ${toolLine(pending.toolName, pending.input)[2] || 'file'}?`
                           : pending.title || `Dùng ${pending.toolName}?`}
               </Text>
               {pending.toolName === 'ExitPlanMode' ? (
                  <View style={{ maxHeight: 220 }}>
                     <Markdown text={str(pending.input.plan)} />
                  </View>
               ) : pending.toolName === 'AskUserQuestion' ? (
                  questions.map((question) => (
                     <View key={question.question} style={{ gap: 6 }}>
                        <Text style={{ color: colors.text }}>{question.question}</Text>
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                           {(question.options ?? []).map((option) => (
                              <Button key={option.label} small label={option.label} onPress={() => answer('allow', undefined, { [question.question]: option.label })} />
                           ))}
                        </View>
                     </View>
                  ))
               ) : (
                  <Text numberOfLines={6} style={{ fontFamily: MONO, fontSize: 12.5, color: colors.text, backgroundColor: colors.subtle, borderRadius: 6, padding: 8 }}>
                     {str(pending.input.command) || str(pending.input.file_path) || str(pending.input.content).slice(0, 400) || pending.description || ''}
                  </Text>
               )}
               {pending.toolName !== 'AskUserQuestion' && (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>
                     <Button small variant="primary" label="Allow" onPress={() => answer('allow')} />
                     {pending.toolName !== 'ExitPlanMode' && <Button small label="Allow for this session" onPress={() => answer('allow-session')} />}
                     <Button small label="Deny" onPress={() => answer('deny')} />
                  </View>
               )}
               <View style={{ flexDirection: 'row', gap: 7 }}>
                  <TextInput
                     value={note}
                     onChangeText={setNote}
                     placeholder={`Hoặc bảo ${name} làm khác đi…`}
                     placeholderTextColor={colors.muted}
                     style={{ flex: 1, borderWidth: 1, borderColor: colors.border, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 7, color: colors.text }}
                     onSubmitEditing={() => note.trim() && answer('deny', note.trim())}
                  />
                  {!!note.trim() && <Button small label="Gửi" onPress={() => answer('deny', note.trim())} />}
               </View>
            </View>
         ) : (
            <View style={{ borderTopWidth: 1, borderColor: colors.border, padding: 10, gap: 8, backgroundColor: colors.card }}>
               {state?.queued.filter(({ quiet }) => !quiet).map((queued) => (
                  <View key={queued.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderColor: colors.border, borderRadius: 8, paddingHorizontal: 9 }}>
                     <Text numberOfLines={1} style={{ flex: 1, color: colors.text, fontSize: 13 }}>
                        {queued.text}
                     </Text>
                     <Text style={{ color: colors.muted, fontSize: 11 }}>Queued</Text>
                     <Pressable onPress={() => void call(hostId, 'chat.unqueue', chatId, queued.id, true)} accessibilityRole="button" style={{ minWidth: 44, minHeight: 44, justifyContent: 'center', alignItems: 'center' }}>
                        <Text style={{ color: colors.text, fontSize: 12 }}>Gửi ngay</Text>
                     </Pressable>
                     <Pressable onPress={() => void call(hostId, 'chat.unqueue', chatId, queued.id, false)} accessibilityLabel="Xóa khỏi hàng đợi" accessibilityRole="button" style={{ minWidth: 44, minHeight: 44, justifyContent: 'center', alignItems: 'center' }}>
                        <Text style={{ color: colors.muted, fontSize: 14 }}>✕</Text>
                     </Pressable>
                  </View>
               ))}
               <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
                  <TextInput
                     value={text}
                     onChangeText={setText}
                     multiline
                     placeholder="Hỏi gì cũng được, @ nhắc file, / lệnh"
                     placeholderTextColor={colors.muted}
                     style={{ flex: 1, maxHeight: 140, minHeight: 40, borderWidth: 1, borderColor: colors.border, borderRadius: 10, paddingHorizontal: 11, paddingVertical: 9, color: colors.text, fontSize: 14.5 }}
                  />
                  {working && !text.trim() ? (
                     <Button variant="destructive" label="Stop" onPress={() => void call(hostId, 'chat.stop', chatId)} />
                  ) : (
                     <Button variant="primary" label="Gửi" disabled={!text.trim()} onPress={send} />
                  )}
               </View>
               <View style={{ flexDirection: 'row', gap: 7 }}>
                  <Chip
                     onPress={() =>
                        choose('Chế độ quyền', MODES, (mode) => void call(hostId, 'chat.configure', chatId, { permissionMode: mode }))
                     }
                  >
                     {MODES.find(({ value }) => value === state?.permissionMode)?.label ?? 'Ask for approval'} ▾
                  </Chip>
                  {!!state?.models.length && (
                     <Chip onPress={() => choose('Model', state.models, (model) => void call(hostId, 'chat.configure', chatId, { model }))}>
                        {state.models.find(({ value }) => value === state.model)?.label ?? state.model} ▾
                     </Chip>
                  )}
               </View>
            </View>
         )}
      </View>
   );
}
