// Who is in a conversation between people, on a phone (DTD-2336), after the approved mockup: choosing people for a new chat or for a group, the details of a
// chat, and looking for a message in it. Who may be written to, and what each change does, is Desktop's own rule (people.generated.ts).
// VI: Ai ở trong một cuộc trò chuyện, trên điện thoại (DTD-2336), theo bản mẫu đã duyệt: chọn người cho chat mới hoặc cho nhóm, thông tin của một cuộc trò
// VI: chuyện, và tìm tin trong đó. Nhắn được cho ai, và mỗi thay đổi làm gì, là đúng luật của Desktop (people.generated.ts).
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { FlatList, ScrollView, View } from 'react-native';
import { panelsGone } from './overlay';
import { mix } from './palette';
import { begun, choose, inCommon, knownPeople, leaveGroup, linkedTasks, loadList, manage, sentFiles, toMention, usePeople, whyNot, writeTo, type Refused } from './people.generated';
import { api } from './people-calls';
import { ConversationFace, Face } from './people-face';
import { Found, openTalk } from './people-list';
import { clock, dayMonth, othersIn, plain, shortName, titleOf, type Conversation, type IssueCard, type Known, type Member, type SentFile } from './people-text.generated';
import { Pressable } from './press';
import { question } from './question';
import { back, backTo, getState, navigate, toast, useSide } from './store';
import { Text } from './text';
import { useColors } from './theme';
import { AnswerInput, Button, Empty, Group, Icon, IconButton, Screen, SearchField, Sheet, SheetRow, Skeleton, useTop, type IconName } from './ui';
import { many, t } from './words';

const SMALL = { fontSize: 13, lineHeight: 18 } as const;
const LINE = { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingHorizontal: 16, paddingVertical: 6 } as const;

// Whether the person is still on this page once the server has answered: `top` while nothing lies over it, `drawn` until it is left. Nothing may take them
// from where they have gone since. VI: Người dùng còn ở trang này không khi máy chủ đã trả lời: `top` khi không có gì nằm trên nó, `drawn` tới khi rời trang.
// VI: Không gì được kéo họ khỏi nơi họ đã đi tới trong lúc đó.
export function useHere() {
   const top = useTop();
   const here = useRef({ top, drawn: true }).current;
   here.top = top;
   useEffect(() => {
      here.drawn = true;
      return () => void (here.drawn = here.top = false);
   }, []);
   return here;
}

// Chooses people: for a new chat, or to add to the group `to`. One person makes a chat of two, which the server gives back when there is one already; more
// make a group, new each time.
// VI: Chọn người: cho chat mới, hoặc để thêm vào nhóm `to`. Một người thì là chat riêng, máy chủ trả lại cuộc đã có nếu có; nhiều người thì là nhóm, mỗi
// VI: lần một nhóm mới.
export function PickPage({ to }: { to?: string }) {
   const side = useSide();
   const { colors } = useColors();
   const here = useHere();
   const members = usePeople(({ threads }) => (to ? threads[to]?.conversation?.members : undefined));
   const [known, setKnown] = useState<{ people?: Known[]; failed?: 'all' | 'some' }>({});
   const [words, setWords] = useState('');
   const [picked, setPicked] = useState<Known[]>([]);
   const [name, setName] = useState('');
   const [busy, setBusy] = useState(false);
   const [wrong, setWrong] = useState('');
   const load = () => {
      setKnown(({ people }) => ({ people }));
      void knownPeople(to).then(({ people, missing }) => setKnown({ people, failed: missing ? 'some' : undefined }), () => setKnown(({ people }) => ({ people, failed: 'all' })));
   };
   useEffect(load, []);
   const shown = useMemo(() => known.people?.filter((one) => !members?.some(({ id }) => id === one.id) && plain(one.name).includes(plain(words.trim()))), [known.people, words, members]);
   // Where everyone picked can be written to together, by what is known of them now. VI: Nơi nhắn được cho mọi người đã chọn cùng lúc, theo những gì đang biết về họ.
   const shared = picked.map((one) => (known.people?.find(({ id }) => id === one.id) ?? one).at).reduce<string[] | undefined>((both, at) => both?.filter((id) => at.includes(id)) ?? at, undefined);
   const apart = !to && picked.length > 1 && !shared?.length;
   const group = !to && picked.length > 1;
   const turn = (one: Known) => setPicked((now) => (now.some(({ id }) => id === one.id) ? now.filter(({ id }) => id !== one.id) : [...now, one]));
   const create = async () => {
      const answer = await api.people.do<Conversation>('create', picked.map(({ id }) => id), group ? name : '', shared?.[0]);
      if ('status' in answer) throw Object.assign(new Error(answer.message), { status: answer.status });
      return answer.data;
   };
   const go = async () => {
      if (busy || !picked.length || apart) return;
      setBusy(true);
      setWrong('');
      try {
         const made = to ? void (await manage(to, 'add', picked.map(({ id }) => id))) : await create();
         if (here.top) {
            if (!made) return void back();
            begun(made);
            return openTalk();
         }
         // It waits in the list for whoever went elsewhere meanwhile. VI: Ai đã đi chỗ khác trong lúc đó thì cuộc này chờ họ trong danh sách.
         if (made) void loadList();
         setPicked([]);
         setBusy(false);
      } catch (cause) {
         const { status, message } = cause as Refused;
         // The group may be there all the same, so the list is read before anyone makes it twice. VI: Nhóm vẫn có thể đã được tạo, nên đọc lại danh sách trước khi có ai tạo lần nữa.
         if (status === 0 && !to) await loadList();
         if (!here.drawn) return whyNot(cause);
         setWrong(status !== 0 ? message || t('It could not be done.') : group ? t('The server did not answer, so the group may or may not be there. Look in the list before you create it again.') : t('The server did not answer. Try again later.'));
         setBusy(false);
      }
   };
   // On a phone on its side the keyboard leaves room for one line, so what stands over the list scrolls with it and the box being typed in comes into sight.
   // VI: Điện thoại nằm ngang thì bàn phím chỉ chừa chỗ cho một dòng, nên phần phía trên danh sách cuộn cùng danh sách và ô đang gõ hiện ra.
   const head = (
      <View style={{ gap: 12, paddingHorizontal: 14, paddingBottom: 8 }}>
         <SearchField label={t('Search people')} value={words} change={setWords} />
         {!!to && <Text prose style={[SMALL, { paddingHorizontal: 4, color: colors.muted }]}>{t('New people can read every earlier message and file of the group.')}</Text>}
         {!!picked.length && (
            <ScrollView horizontal keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 8 }}>
               {picked.map((one) => (
                  <Pressable key={one.id} accessibilityRole="button" accessibilityLabel={t('Take out {0}', one.name)} onPress={() => turn(one)} style={{ width: 64, alignItems: 'center', gap: 4 }}>
                     <Face name={one.name} size={44} />
                     <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2, maxWidth: '100%' }}>
                        <Text prose numberOfLines={1} style={[SMALL, { flexShrink: 1, color: colors.muted }]}>{shortName(one.name)}</Text>
                        <Icon name="X" size={12} color={colors.muted} />
                     </View>
                  </Pressable>
               ))}
            </ScrollView>
         )}
         {group && <AnswerInput prose accessibilityLabel={t('Group name (optional)')} placeholder={t('Group name (optional)')} placeholderTextColor={colors.muted} value={name} onChangeText={setName} send={() => void go()} maxLength={80} style={{ minHeight: 46, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, fontSize: 16, color: colors.text }} />}
         {known.failed && <View style={{ gap: 8 }}><Text prose accessibilityLiveRegion="polite" style={[SMALL, { color: colors.error }]}>{known.failed === 'all' ? t('Could not load the people.') : t('The people of some workspaces could not be loaded.')}</Text><Button small label={t('Try again')} onPress={load} /></View>}
      </View>
   );
   return (
      <Screen
         subtitle={picked.length ? t('{0} selected', picked.length) : to ? undefined : t('One person makes a direct chat, two or more make a group.')}
         footer={
            <View style={{ gap: 8, paddingHorizontal: 16, paddingVertical: 10 }}>
               {(apart || !!wrong) && <Text prose accessibilityLiveRegion="polite" style={[SMALL, { color: colors.error }]}>{apart ? t('These people share no workspace, so they cannot be in one group. Take someone out to go on.') : wrong}</Text>}
               <Button variant="primary" label={to ? t('Add to the group') : group ? t('Create group') : t('Send a message')} disabled={busy || !picked.length || apart} busy={busy} onPress={() => void go()} />
            </View>
         }
      >
         {!side && head}
         <FlatList
            data={shown ?? []}
            extraData={picked}
            ListHeaderComponent={side ? head : undefined}
            keyExtractor={({ id }) => id}
            keyboardShouldPersistTaps="handled"
            style={{ flex: 1 }}
            // The list stands there before the people come, so that what is being typed over it is not drawn anew. VI: Danh sách có mặt từ trước khi có người, để ô đang gõ phía trên không bị dựng lại.
            ListEmptyComponent={shown ? <Text prose style={{ padding: 24, textAlign: 'center', fontSize: 14, lineHeight: 20, color: colors.muted }}>{words.trim() ? t('Nothing found') : t('Nobody else can be added.')}</Text> : known.failed ? undefined : <Skeleton rows={6} />}
            renderItem={({ item: one }) => {
               const on = picked.some(({ id }) => id === one.id);
               return (
                  <Pressable android_ripple={{ color: colors.border }} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={[one.name, one.title, one.isOnline && t('Online now')].filter(Boolean).join(', ')} onPress={() => turn(one)} style={LINE}>
                     <Face name={one.name} size={40} online={one.isOnline} />
                     <View style={{ flex: 1 }}>
                        <Text prose numberOfLines={1} style={{ fontSize: 16, lineHeight: 22, color: colors.text }}>{one.name}</Text>
                        {!!one.title && <Text prose numberOfLines={1} style={[SMALL, { color: colors.muted }]}>{one.title}</Text>}
                     </View>
                     <View style={{ width: 22, height: 22, borderRadius: 6 /* off the scale: a tick box */, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: on ? colors.link : colors.muted, backgroundColor: on ? colors.link : undefined }}>{on && <Icon name="Check" size={14} color={colors.card} />}</View>
                  </Pressable>
               );
            }}
         />
      </Screen>
   );
}

// Long lists show this many first. VI: Danh sách dài chỉ hiện trước từng này.
const FEW = { people: 8, files: 3 };

function Part({ title, right, children }: { title: string; right?: ReactNode; children: ReactNode }) {
   const { colors } = useColors();
   return (
      <View style={{ gap: 8 }}>
         <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 24, paddingHorizontal: 4 }}>
            <Text accessibilityRole="header" style={{ flex: 1, fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.text }}>{title}</Text>
            {right}
         </View>
         <Group>{children}</Group>
      </View>
   );
}
const More = ({ label, press }: { label: string; press: () => void }) => {
   const { colors } = useColors();
   return <Pressable accessibilityRole="button" android_ripple={{ color: colors.border }} onPress={press} style={{ minHeight: 44, alignItems: 'center', justifyContent: 'center' }}><Text style={{ fontSize: 14, lineHeight: 20, color: colors.muted }}>{label}</Text></Pressable>;
};

// The conversation that is open, and what can be changed in it. VI: Cuộc trò chuyện đang mở, và những gì đổi được trong đó.
export function TalkInfoPage() {
   const { colors } = useColors();
   const id = usePeople(({ chosen }) => chosen);
   const conversation = usePeople(({ threads }) => (id ? threads[id]?.conversation : undefined));
   const me = usePeople(({ state }) => state.me?.id);
   // Its files and tasks are read again when a message brings or takes one. VI: Tệp và task được đọc lại khi có tin mang thêm hoặc bớt đi.
   const holds = usePeople(({ threads }) => (id ? threads[id]?.messages.reduce((sum, { issues, attachments }) => sum + issues.length + attachments.length, 0) : 0));
   const [files, setFiles] = useState<{ files: SentFile[]; more: boolean }>();
   const [tasks, setTasks] = useState<(IssueCard & { messageId: string })[]>();
   const [common, setCommon] = useState<Conversation[]>();
   const [all, setAll] = useState<{ people?: boolean; files?: boolean }>({});
   // It stays drawn while its sheet goes down. VI: Vẫn được vẽ trong lúc bảng của nó trượt xuống.
   const [person, setPerson] = useState<Member & { open: boolean }>();
   const closePerson = () => setPerson((now) => now && { ...now, open: false });
   const [naming, setNaming] = useState(false);
   const saving = useRef(false);
   const here = useHere();
   const [lost, setLost] = useState(false);
   const [attempt, setAttempt] = useState(0);
   const other = conversation?.kind === 'direct' ? othersIn(conversation, me)[0] : undefined;
   const ready = !!conversation;
   useEffect(() => {
      if (!id || !ready) return;
      let current = true;
      setLost(false);
      const failed = () => current && setLost(true);
      void sentFiles(id).then((found) => current && setFiles(found), failed);
      void linkedTasks(id).then((found) => current && setTasks(found as (IssueCard & { messageId: string })[]), failed);
      return () => void (current = false);
   }, [id, ready, holds, attempt]);
   useEffect(() => {
      if (other && id) void inCommon(other.id, id).then(setCommon, () => {});
   }, [other?.id]);
   if (!id || !conversation) return <Screen><Empty title={t('Chat unavailable')}>{t('It was not found or you are not a member.')}</Empty></Screen>;
   const { kind, members, ownerId, muted, workspaceId } = conversation;
   const group = kind === 'group';
   const owner = members.find((one) => one.id === ownerId);
   const title = titleOf(conversation, me);
   // Who is here comes first; otherwise the order of the server. VI: Người đang ở đây đứng trước; còn lại theo thứ tự của máy chủ.
   const people = [...members].sort((one, two) => Number(two.isOnline) - Number(one.isOnline));
   const act = (name: 'mute' | 'takeOut', given: unknown) => void manage(id, name, given).catch(whyNot);
   const round = (icon: IconName, label: string, press: () => void, on?: boolean) => (
      <Pressable accessibilityRole="button" accessibilityState={on === undefined ? undefined : { selected: on }} onPress={press} style={({ pressed }) => ({ minWidth: 64, alignItems: 'center', gap: 4, opacity: pressed ? 0.6 : 1 })}>
         <View style={{ width: 44, height: 44, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.subtle }}><Icon name={icon} color={colors.text} /></View>
         <Text style={[SMALL, { color: colors.muted }]}>{label}</Text>
      </Pressable>
   );
   const write = async ({ id: one }: Member) => {
      closePerson();
      await panelsGone();
      await writeTo(one, workspaceId);
      if (here.top && usePeople.getState().chosen !== id) openTalk();
   };
   const leave = () =>
      question(t('Leave {0}?', title), t('You stop seeing this chat, with its earlier messages and files.'), [
         { text: t('Cancel'), style: 'cancel' },
         { text: t('Leave'), style: 'destructive', onPress: () => void leaveGroup(id).then(() => void (['talk', 'people-info'].includes(getState().stack.at(-1)?.name ?? '') && backTo('people')), whyNot) },
      ]);
   const row = ({ id: one, name, isOnline, active }: Member) => {
      const inside = (
         <>
            <Face name={name} size={36} online={isOnline} gone={!active} />
            <View style={{ flex: 1 }}>
               <Text prose numberOfLines={1} style={{ fontSize: 16, lineHeight: 22, color: colors.text }}>{one === me ? t('{0} (you)', name) : name}</Text>
               <Text prose style={[SMALL, { color: colors.muted }]}>{!active ? t('Has left the workspace') : isOnline ? t('Online now') : t('Not online')}</Text>
            </View>
            {one === ownerId && <Text style={[SMALL, { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, overflow: 'hidden', color: colors.muted, backgroundColor: colors.subtle }]}>{t('Owner')}</Text>}
         </>
      );
      const can = one !== me && (active || ownerId === me);
      return can ? <Pressable key={one} accessibilityRole="button" android_ripple={{ color: colors.border }} onPress={() => setPerson({ ...members.find((member) => member.id === one)!, open: true })} style={LINE}>{inside}</Pressable> : <View key={one} accessible style={LINE}>{inside}</View>;
   };
   const papers = files?.files ?? [];
   const none = (words: string) => <Text prose style={{ padding: 16, fontSize: 14, lineHeight: 20, color: colors.muted }}>{words}</Text>;
   const again = <View style={{ alignItems: 'flex-start', gap: 8, padding: 16 }}><Text prose accessibilityLiveRegion="polite" style={[SMALL, { color: colors.error }]}>{t('The server did not answer. Try again later.')}</Text><Button small label={t('Try again')} onPress={() => setAttempt((count) => count + 1)} /></View>;
   return (
      <Screen title={group ? t('Group details') : t('Details')}>
         <ScrollView contentContainerStyle={{ gap: 20, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 24 }}>
            <View style={{ alignItems: 'center', gap: 4 }}>
               <ConversationFace conversation={conversation} me={me} size={72} />
               <Text prose accessibilityRole="header" style={{ marginTop: 8, textAlign: 'center', fontSize: 17, lineHeight: 22, fontWeight: '600', color: colors.text }}>{title}</Text>
               <Text prose style={[SMALL, { textAlign: 'center', color: colors.muted }]}>{(group ? [many(members.length, 'member'), owner && t('owned by {0}', owner.name)] : [other?.title, other?.active === false ? t('Has left the workspace') : other?.isOnline ? t('Online now') : t('Not online')]).filter(Boolean).join(' · ')}</Text>
               <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 16, marginTop: 12 }}>
                  {round(muted ? 'Bell' : 'BellOff', muted ? t('Unmute') : t('Mute'), () => act('mute', !muted), muted)}
                  {round('Search', t('Search'), () => navigate({ name: 'people-find' }))}
                  {group && round('UserPlus', t('Add'), () => navigate({ name: 'people-new', to: id }))}
               </View>
            </View>
            {group && (
               <Part title={`${t('Members')} · ${members.length}`}>
                  {(all.people ? people : people.slice(0, FEW.people)).map(row)}
                  {people.length > FEW.people && <More label={all.people ? t('Show less') : t('Show all {0}', people.length)} press={() => setAll({ ...all, people: !all.people })} />}
               </Part>
            )}
            <Part title={`${t('Shared files')}${papers.length ? ` · ${papers.length}${files?.more ? '+' : ''}` : ''}`}>
               {files && !papers.length && none(t('No files yet.'))}
               {!files && (lost ? again : none(t('Loading…')))}
               {(all.files ? papers : papers.slice(0, FEW.files)).map((file) => (
                  <Pressable key={file.id} accessibilityRole="button" accessibilityHint={t('Goes to that message')} android_ripple={{ color: colors.border }} onPress={() => openTalk(id, file.messageId)} style={LINE}>
                     <FileKind name={file.filename} />
                     <View style={{ flex: 1 }}>
                        <Text prose numberOfLines={1} ellipsizeMode="middle" style={{ fontSize: 16, lineHeight: 22, color: colors.text }}>{file.filename}</Text>
                        <Text prose numberOfLines={1} style={[SMALL, { color: colors.muted }]}>{file.uploadedBy.name} · {dayMonth(file.createdAt)} {clock(file.createdAt)}</Text>
                     </View>
                  </Pressable>
               ))}
               {!all.files && papers.length > FEW.files ? <More label={t('See all')} press={() => setAll({ ...all, files: true })} />
               : !!files?.more && <More label={t('Show more')} press={() => void sentFiles(id, papers.at(-1)!.id).then((next) => setFiles({ files: [...papers, ...next.files], more: next.more }), whyNot)} />}
            </Part>
            <Part title={`${t('Linked tasks')}${tasks?.length ? ` · ${tasks.length}` : ''}`}>
               {!tasks ? (lost ? again : none(t('Loading…'))) : !tasks.length && none(t('No linked tasks yet.'))}
               {tasks?.map(({ id: task, identifier, accessible, title: name, status, messageId }) => (
                  <Pressable key={task ?? identifier} accessibilityRole="button" accessibilityHint={t('Goes to that message')} android_ripple={{ color: colors.border }} onPress={() => openTalk(id, messageId)} style={LINE}>
                     <View style={{ width: 10, height: 10, borderRadius: 999, backgroundColor: status?.color ?? colors.muted }} />
                     <View style={{ flex: 1 }}>
                        <Text prose numberOfLines={1} style={{ fontSize: 16, lineHeight: 22, color: accessible ? colors.text : colors.muted }}>{accessible ? name : t('You do not have access to this task.')}</Text>
                        <Text prose numberOfLines={1} style={[SMALL, { color: colors.muted }]}>{[identifier, status?.name].filter(Boolean).join(' · ')}</Text>
                     </View>
                  </Pressable>
               ))}
            </Part>
            {other && !!common?.length && (
               <Part title={t('Groups in common')}>
                  {common.map((one) => <Pressable key={one.id} accessibilityRole="button" android_ripple={{ color: colors.border }} onPress={() => openTalk(one.id)} style={LINE}><ConversationFace conversation={one} me={me} size={36} /><Text prose numberOfLines={1} style={{ flex: 1, fontSize: 16, lineHeight: 22, color: colors.text }}>{titleOf(one, me)}</Text></Pressable>)}
               </Part>
            )}
            {group && (
               <Group>
                  <SheetRow icon={<Icon name="Pencil" />} label={t('Rename group')} onPress={() => setNaming(true)} />
                  <SheetRow icon={<Icon name="LogOut" color={colors.error} />} label={t('Leave group…')} ink={colors.error} onPress={leave} />
               </Group>
            )}
         </ScrollView>
         <Sheet title={person?.name ?? ''} open={!!person?.open} close={closePerson}>
            <Group>
               {person?.active && <SheetRow icon={<Icon name="MessageSquare" />} label={t('Send a message')} onPress={() => void write(person)} />}
               {person && ownerId === me && <SheetRow icon={<Icon name="LogOut" color={colors.error} />} label={t('Take out of the group')} ink={colors.error} onPress={() => (closePerson(), act('takeOut', person.id))} />}
            </Group>
         </Sheet>
         <Sheet title={t('Rename group')} open={naming} close={() => void (saving.current || setNaming(false))}>{naming && <Rename saving={saving} id={id} name={conversation.name ?? ''} done={() => setNaming(false)} />}</Sheet>
      </Screen>
   );
}

function FileKind({ name }: { name: string }) {
   const { colors } = useColors();
   const kind = (/\.([a-z0-9]{1,4})$/i.exec(name)?.[1] ?? '').toLowerCase();
   const ink = /^(?:png|jpe?g|gif|webp|avif|pdf)$/.test(kind) ? colors.error : /^(?:xlsx?|csv)$/.test(kind) ? colors.added : /^(?:docx?|txt|md)$/.test(kind) ? colors.link : colors.muted;
   return <View accessible={false} importantForAccessibility="no-hide-descendants" style={{ width: 40, height: 40, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: mix(ink, colors.card, 0.16) }}>{kind ? <Text maxFontSizeMultiplier={1} style={{ fontSize: 11 /* off the scale: the ending of a file in a 40 dp tile */, fontWeight: '600', color: ink }}>{kind.toUpperCase()}</Text> : <Icon name="FileText" size={18} color={ink} />}</View>;
}

// A name on its way to the server keeps the sheet, as a changed message does (people-hold.tsx). VI: Tên đang được lưu thì bảng ở lại, như khi sửa tin (people-hold.tsx).
function Rename({ id, name, saving, done }: { id: string; name: string; saving: { current: boolean }; done: () => void }) {
   const { colors } = useColors();
   const [text, setText] = useState(name);
   const [busy, setBusy] = useState(false);
   const [wrong, setWrong] = useState('');
   // The page may be left all the same. VI: Trang vẫn có thể bị rời đi.
   const here = useRef(true);
   useEffect(() => () => void (here.current = saving.current = false), []);
   const save = () => {
      if (busy) return;
      setBusy((saving.current = true));
      setWrong('');
      void manage(id, 'rename', text).then(
         () => {
            saving.current = false;
            if (here.current) done();
         },
         (cause: Error) => {
            saving.current = false;
            if (!here.current) return whyNot(cause);
            setWrong(cause.message || t('The server did not answer. Try again later.'));
            setBusy(false);
         }
      );
   };
   return (
      <View style={{ gap: 12 }}>
         <Text prose style={[SMALL, { color: colors.muted }]}>{t('Anybody in the group can rename it. Left empty, it shows the members’ names.')}</Text>
         <AnswerInput prose autoFocus accessibilityLabel={t('Group name')} value={text} onChangeText={setText} send={save} maxLength={80} style={{ minHeight: 46, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, borderColor: colors.border, fontSize: 16, color: colors.text }} />
         {!!wrong && <Text prose accessibilityLiveRegion="polite" style={[SMALL, { color: colors.error }]}>{wrong}</Text>}
         <Button variant="primary" label={t('Save')} disabled={busy} onPress={save} />
      </View>
   );
}

// Looks for a message in the conversation that is open. VI: Tìm một tin trong cuộc trò chuyện đang mở.
export function TalkFindPage() {
   const id = usePeople(({ chosen }) => chosen);
   const [words, setWords] = useState('');
   return (
      <Screen>
         <View style={{ paddingHorizontal: 14, paddingBottom: 8 }}><SearchField label={t('Search in this chat')} value={words} change={setWords} /></View>
         <ScrollView keyboardShouldPersistTaps="handled" style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 6, paddingBottom: 16 }}>{!!words.trim() && <Found words={words.trim()} within={id} />}</ScrollView>
      </Screen>
   );
}

// The most letters the server takes in a message. VI: Số ký tự tối đa máy chủ nhận trong một tin.
export const LONGEST = 10_000;

// The names offered over the message box while "@" and a part of a name are typed; a pick writes the whole name and is told to that person.
// VI: Các tên gợi ý trên ô soạn khi đang gõ "@" và một phần tên; chọn thì viết đủ tên và báo cho đúng người đó.
export function useNames(id: string, text: string, pick: (text: string, person?: string) => void) {
   const { colors } = useColors();
   const [caret, setCaret] = useState<number>();
   const [moveCaret, setMoveCaret] = useState<number>();
   const at = Math.min(caret ?? text.length, text.length);
   const word = /(?:^|\s)@([^\s@]{0,30})$/.exec(text.slice(0, at))?.[1];
   const offered = word === undefined ? [] : toMention(id).filter(({ name }) => plain(name).includes(plain(word)));
   // The box itself stops only what is typed. VI: Ô soạn chỉ tự chặn phần được gõ.
   const put = (next: string, where: number, person?: string) => {
      if (next.length > LONGEST) return toast(t('A message holds at most 10,000 letters.'));
      pick(next, person);
      setCaret(where);
      setMoveCaret(where);
   };
   const complete = ({ id: person, name }: Member) => {
      const start = at - word!.length - 1;
      put(`${text.slice(0, start)}@${name} ${text.slice(at)}`, start + name.length + 2, person);
   };
   return {
      names: !!offered.length && (
         <ScrollView keyboardShouldPersistTaps="always" style={{ maxHeight: 220 }}>
            {offered.map((one) => (
               <Pressable key={one.id} accessibilityRole="button" accessibilityLabel={t('Mention {0}', one.name)} android_ripple={{ color: colors.border }} onPress={() => complete(one)} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44, paddingHorizontal: 12 }}>
                  <Face name={one.name} size={28} online={one.isOnline} />
                  <Text prose numberOfLines={1} style={{ flex: 1, fontSize: 16, lineHeight: 22, color: colors.text }}>{one.name}</Text>
               </Pressable>
            ))}
         </ScrollView>
      ),
      caret: (where: number) => {
         setCaret(where);
         setMoveCaret(undefined);
      },
      moveCaret,
      // Writes at the caret. VI: Viết vào chỗ con trỏ.
      insert: (words: string) => put(text.slice(0, at) + words + text.slice(at), at + words.length),
   };
}

// The emoji of Desktop's message box. VI: Các biểu tượng cảm xúc ở ô soạn của Desktop.
const EMOJI = '😀 😄 😂 🙂 😉 😍 😘 😎 🤔 😅 😢 😭 😡 😱 🥳 😴 👍 👎 👌 👏 🙌 🙏 💪 🤝 👋 ✌️ 👀 🫡 ❤️ 🧡 💚 💙 🎉 🔥 ⭐ ✅ ❌ ⚠️ ❓ ❗ 💡 📌 📎 📅 ⏰ ☕ 🍻 🎂 🚀'.split(' ');
export function EmojiSheet({ open, close, pick }: { open: boolean; close: () => void; pick: (emoji: string) => void }) {
   const { colors } = useColors();
   return (
      <Sheet title={t('Emoji')} open={open} close={close}>
         <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', paddingHorizontal: 8 }}>
            {EMOJI.map((one) => (
               <Pressable key={one} accessibilityRole="button" accessibilityLabel={one} onPress={() => (pick(one), close())} style={({ pressed }) => ({ width: 48, height: 48, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: pressed ? colors.subtle : undefined })}>
                  <Text prose allowFontScaling={false} style={{ fontSize: 24 /* off the scale: an emoji to press */, lineHeight: 30 }}>{one}</Text>
               </Pressable>
            ))}
         </View>
      </Sheet>
   );
}
