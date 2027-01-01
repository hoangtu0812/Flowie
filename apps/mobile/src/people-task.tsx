// A task made from a message between people, on a phone (DTD-2336), by the rules of Desktop's PeopleTask.tsx: when an answer is lost, the task is looked for
// before anyone makes it twice, and one that is there but not linked yet can be linked.
// VI: Task tạo từ một tin giữa người với người, trên điện thoại (DTD-2336), theo luật của PeopleTask.tsx trên Desktop: mất câu trả lời thì tìm task trước khi
// VI: có ai tạo lần nữa, và task đã có mà chưa gắn thì gắn được.
import { useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { briefOf, createTask, findTasks, linkTask, taskPlaces, usePeople, whyNot, type Refused } from './people.generated';
import { useHere } from './people-group';
import { clock, oneLine, plain, quoteOf, type Message, type TaskPlace } from './people-text.generated';
import { back } from './store';
import { Text, TextInput } from './text';
import { useColors } from './theme';
import { Button, Empty, Group, Icon, Screen, SearchField, Sheet, SheetRow, useTop } from './ui';
import { locale, t } from './words';

const SMALL = { fontSize: 13, lineHeight: 18 } as const;
// shortcut: a due date is picked from this many days; a calendar when people need a later one. VI: shortcut: hạn chỉ chọn trong từng này ngày; cần ngày xa hơn thì làm lịch.
const DAYS = 60;
// More choices than this get a search box. VI: Nhiều lựa chọn hơn mức này thì có ô tìm.
const MANY = 8;

// A day of the phone's own calendar, as the server takes it. VI: Một ngày theo lịch của điện thoại, đúng dạng máy chủ nhận.
function dayAt(ahead: number) {
   const now = new Date();
   const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + ahead);
   const words = ahead === 0 ? t('Today') : ahead === 1 ? t('Tomorrow') : day.toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'numeric' });
   return { id: [day.getFullYear(), day.getMonth() + 1, day.getDate()].map((part) => String(part).padStart(2, '0')).join('-'), name: words };
}

export function TaskFromPage({ messageId }: { messageId: string }) {
   // As it was when the page opened: what is written here stays when the message is deleted or the session ends meanwhile. VI: Như lúc mở trang: những gì đang viết ở đây vẫn còn khi tin bị xoá hoặc phiên hết giữa chừng.
   const [message] = useState(() => {
      const { threads, chosen } = usePeople.getState();
      return chosen ? threads[chosen]?.messages.find(({ id }) => id === messageId) : undefined;
   });
   if (!message || message.deletedAt) return <Screen><Empty title={t('This message is no longer there.')} /></Screen>;
   return <TaskFrom message={message} />;
}

function TaskFrom({ message }: { message: Message }) {
   const { colors } = useColors();
   const me = usePeople(({ state }) => state.me?.id);
   const words = message.content || briefOf(quoteOf(message));
   const [title, setTitle] = useState(() => oneLine(words).split(/(?<=[.?!])\s/)[0]!.slice(0, 200));
   const [description, setDescription] = useState(`${message.author.name}, ${clock(message.createdAt)}:\n${words}`);
   const [places, setPlaces] = useState<TaskPlace[]>();
   const [project, setProject] = useState<TaskPlace>();
   const [assignee, setAssignee] = useState<{ id: string; name: string }>();
   const [due, setDue] = useState<{ id: string; name: string }>();
   const [choosing, setChoosing] = useState<'project' | 'assignee' | 'due'>();
   const [busy, setBusy] = useState(false);
   const [wrong, setWrong] = useState('');
   // The task that is there already and only wants its link: made here, or found by its title after an answer was lost (`sure` is false then).
   // VI: Task đã có và chỉ còn thiếu liên kết: vừa tạo ở đây, hoặc tìm thấy theo tiêu đề sau khi mất câu trả lời (khi đó `sure` là false).
   const [made, setMade] = useState<{ id: string; identifier: string; sure: boolean }>();
   const here = useHere();
   const top = useTop();
   // Linked. The page goes once nothing lies over it, so it never takes another one away. VI: Đã liên kết. Trang chỉ đóng khi không có gì nằm trên nó, nên không bao giờ đóng nhầm trang khác.
   const [done, setDone] = useState(false);
   useEffect(() => void (done && top && back()), [done, top]);
   const say = (cause: unknown) => (here.drawn ? setWrong((cause as Refused).message || t('The server did not answer. Try again later.')) : whyNot(cause));
   const load = () => {
      setWrong('');
      void taskPlaces(message.conversationId).then(setPlaces, (cause) => void (here.drawn && say(cause)));
   };
   useEffect(load, []);
   const run = async (work: () => Promise<void>) => {
      if (busy) return;
      setBusy(true);
      setWrong('');
      await work().catch(say);
      setBusy(false);
   };
   const link = async (task: { id: string }) => {
      await linkTask(message, task.id);
      setDone(true);
   };
   const create = async () => {
      let task;
      try {
         task = await createTask(message.conversationId, { projectId: project!.id, teamId: project!.teamId, title: title.trim(), description, assigneeId: assignee?.id, dueDate: due?.id });
      } catch (cause) {
         if ((cause as Refused).status !== 0) throw cause;
         // The task may be there all the same: look before anyone makes it twice. VI: Task vẫn có thể đã được tạo: tìm trước khi có ai tạo lần nữa.
         const same = (await findTasks(title.trim(), message.conversationId).catch(() => [])).find((one) => one.title === title.trim());
         if (same && here.drawn) return setMade({ ...same, sure: false });
         throw new Error(t('The server did not answer, so the task may or may not be there. Look for it before you create it again.'));
      }
      setMade({ ...task, sure: true });
      await link(task).catch((cause) => {
         throw here.drawn ? cause : new Error(t('{0} is created, but not linked to the message yet.', task.identifier));
      });
   };
   const ready = !busy && !done && !!project && title.trim().length > 1;
   const label = (text: string) => <Text style={[SMALL, { paddingHorizontal: 4, fontWeight: '500', color: colors.text }]}>{text}</Text>;
   const box = { minHeight: 46, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, fontSize: 16, color: colors.text } as const;
   const pick = (what: NonNullable<typeof choosing>, name: string, value?: string) => <SheetRow icon={<View />} label={name} disabled={what === 'project' ? !places : what === 'assignee' && !project} right={<><Text prose numberOfLines={1} style={{ flexShrink: 1, maxWidth: '60%', fontSize: 16, lineHeight: 22, color: colors.muted }}>{value ?? t('None')}</Text><Icon name="ChevronRight" size={18} color={colors.muted} /></>} onPress={() => setChoosing(what)} />;
   return (
      <Screen
         footer={
            <View style={{ gap: 8, paddingHorizontal: 16, paddingVertical: 10 }}>
               {made && <Text prose accessibilityLiveRegion="polite" style={[SMALL, { color: colors.text }]}>{made.sure ? t('{0} is created, but not linked to the message yet.', made.identifier) : t('The server did not answer, but {0} has this title. It may be the one just created.', made.identifier)}</Text>}
               {!!wrong && <Text prose accessibilityLiveRegion="polite" style={[SMALL, { color: colors.error }]}>{wrong}</Text>}
               {!places && !!wrong && <Button label={t('Try again')} onPress={load} />}
               {made && <Button variant="primary" label={t('Link {0}', made.identifier)} disabled={busy || done} onPress={() => void run(() => link(made))} />}
               {!made?.sure && <Button variant={made ? 'outline' : 'primary'} label={made ? t('Create another') : t('Create task')} disabled={!ready} busy={busy && !made} onPress={() => void run(create)} />}
            </View>
         }
      >
         <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 14, paddingHorizontal: 16, paddingBottom: 16 }}>
            <View style={{ gap: 6 }}>{label(t('Title'))}<TextInput prose accessibilityLabel={t('Title')} value={title} onChangeText={setTitle} maxLength={500} style={box} /></View>
            <View style={{ gap: 6 }}>{label(t('Description'))}<TextInput prose multiline accessibilityLabel={t('Description')} value={description} onChangeText={setDescription} maxLength={20_000} textAlignVertical="top" style={[box, { minHeight: 110, maxHeight: 220, lineHeight: 22 }]} /></View>
            <Group>
               {pick('project', t('Project'), project?.name ?? t('Choose'))}
               {pick('assignee', t('Assignee'), assignee?.name ?? t('Unassigned'))}
               {pick('due', t('Due date'), due?.name)}
            </Group>
            <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 4 }}>
               <Icon name="Info" size={16} color={colors.muted} />
               <Text prose style={[SMALL, { flex: 1, color: colors.muted }]}>{t('Everyone who can see the project can read the copied text, also people outside this chat.')}</Text>
            </View>
         </ScrollView>
         <Choose title={t('Project')} open={choosing === 'project'} close={() => setChoosing(undefined)} chosen={project?.id} options={places ?? []} pick={(one) => {
            setProject(one);
            setAssignee(one?.people.find(({ id }) => id === me));
         }} />
         <Choose title={t('Assignee')} open={choosing === 'assignee'} close={() => setChoosing(undefined)} none={t('Unassigned')} chosen={assignee?.id} options={project?.people ?? []} pick={setAssignee} />
         <Choose title={t('Due date')} open={choosing === 'due'} close={() => setChoosing(undefined)} none={t('None')} plainList chosen={due?.id} options={choosing === 'due' ? Array.from({ length: DAYS }, (_, ahead) => dayAt(ahead)) : due ? [due] : []} pick={setDue} />
      </Screen>
   );
}

// One of many, by name; `none` adds the choice of nothing. VI: Chọn một trong nhiều, theo tên; `none` thêm lựa chọn để trống.
function Choose<T extends { id: string; name: string }>({ title, open, close, none, plainList, chosen, options, pick }: { title: string; open: boolean; close: () => void; none?: string; plainList?: boolean; chosen?: string; options: T[]; pick: (one?: T) => void }) {
   const { colors } = useColors();
   const [words, setWords] = useState('');
   useEffect(() => setWords(''), [open]);
   const shown = options.filter(({ name }) => plain(name).includes(plain(words.trim())));
   const row = (label: string, on: boolean, one?: T) => <SheetRow key={one?.id ?? ''} icon={<View />} label={label} checked={on} onPress={() => (pick(one), close())} />;
   return (
      <Sheet title={title} open={open} close={close}>
         <View style={{ gap: 8, paddingHorizontal: 8 }}>
            {!plainList && options.length > MANY && <SearchField label={t('Search')} value={words} change={setWords} />}
            <Group>
               {none !== undefined && !words.trim() && row(none, !chosen)}
               {shown.map((one) => row(one.name, one.id === chosen, one))}
            </Group>
            {!shown.length && none === undefined && <Text prose style={{ padding: 16, textAlign: 'center', fontSize: 14, lineHeight: 20, color: colors.muted }}>{options.length ? t('Nothing found') : t('You cannot create tasks in any project here.')}</Text>}
         </View>
      </Sheet>
   );
}
