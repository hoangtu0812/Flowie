// The conversations between people on a phone (DTD-2336), after the mockup the owner approved. What is in them and how it reads is judged by Desktop's own
// files (people.generated.ts, people-text.generated.ts). It has nothing to do with the paired computers, and works while they are off.
// VI: Các cuộc trò chuyện giữa người với người trên điện thoại (DTD-2336), theo bản mẫu chủ dự án đã duyệt. Nội dung và cách đọc do chính các file của Desktop
// VI: quyết định (people.generated.ts, people-text.generated.ts). Màn này không liên quan tới máy tính đã ghép, và vẫn dùng được khi chúng tắt.
import { useEffect, useState, type ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import { briefOf, choose, findChat, loadList, usePeople } from './people.generated';
import { NotOpen, OwnFace } from './people-door';
import { ConversationFace, Face, Offline, Unread } from './people-face';
import { listTime, oneLine, plain, shortName, titleOf, type Conversation, type Message } from './people-text.generated';
import { Pressable } from './press';
import { backTo, getState, navigate } from './store';
import { Text } from './text';
import { useColors } from './theme';
import { Button, Empty, Icon, Screen, SearchField, Skeleton, usePull } from './ui';
import { language, t } from './words';

// One page shows the chosen conversation, so choosing another beside the list changes it in place. VI: Một trang duy nhất hiện cuộc trò chuyện đang chọn, nên chọn cuộc khác ở danh sách bên cạnh thì nó đổi ngay tại chỗ.
// Without `id` it is the one chosen already; what was open over the talk or the list goes. VI: Không có `id` thì là cuộc đã được chọn; những gì đang mở trên khung chat hoặc danh sách thì đóng lại.
export function openTalk(id?: string, messageId?: string) {
   if (id) choose(id, messageId);
   if (getState().stack.some(({ name }) => name === 'talk')) return backTo('talk');
   backTo('people');
   navigate({ name: 'talk' });
}

export function PeoplePage() {
   const { colors } = useColors();
   const conversations = usePeople((state) => state.conversations);
   const failed = usePeople((state) => state.listFailed);
   const me = usePeople(({ state }) => state.me?.id);
   const open = usePeople(({ state }) => state.stage === 'open');
   const [query, setQuery] = useState('');
   const [only, setOnly] = useState<'all' | 'unread' | 'groups'>('all');
   const pull = usePull(loadList);
   const words = query.trim();
   const unread = conversations?.filter((one) => one.unread).length ?? 0;
   const shown = conversations?.filter((one) => (only === 'unread' ? one.unread : only === 'groups' ? one.kind === 'group' : true));
   if (!open) return <Screen><NotOpen /></Screen>;
   return (
      <Screen right={<OwnFace />}>
         <Offline />
         <View style={{ gap: 8, paddingHorizontal: 14, paddingBottom: 8 }}>
            <SearchField label={t('Search people, groups, messages')} value={query} change={setQuery} />
            {!words && (
               <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  {([['all', t('All')], ['unread', unread ? `${t('Unread')} ${unread}` : t('Unread')], ['groups', t('Groups')]] as const).map(([value, label]) => (
                     <Pressable key={value} accessibilityRole="button" accessibilityState={{ selected: only === value }} hitSlop={{ top: 6, bottom: 6 }} onPress={() => setOnly(value)} style={{ minHeight: 34, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 999, backgroundColor: only === value ? colors.text : undefined }}>
                        <Text style={{ fontSize: 14, lineHeight: 20, fontWeight: '500', color: only === value ? colors.page : colors.muted }}>{label}</Text>
                     </Pressable>
                  ))}
               </View>
            )}
         </View>
         <ScrollView key={words ? 'found' : only} refreshControl={words ? undefined : pull} keyboardShouldPersistTaps="handled" style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 6, paddingBottom: words ? 16 : 76 }}>
            {words ? <Found words={words} />
            : !shown ? (failed ? <Empty title={t('Could not load chats')}><Button label={t('Try again')} onPress={() => void loadList()} /></Empty> : <Skeleton rows={6} />)
            : shown.length ? shown.map((one) => <TalkRow key={one.id} conversation={one} me={me} />)
            : <Text prose style={{ padding: 24, textAlign: 'center', fontSize: 14, lineHeight: 20, color: colors.muted }}>{only === 'unread' ? t('No unread chats') : only === 'groups' ? t('No groups yet') : t('No chats yet')}</Text>}
         </ScrollView>
         {!words && (
            <Pressable accessibilityRole="button" accessibilityLabel={t('New chat')} onPress={() => navigate({ name: 'people-new' })} style={({ pressed }) => ({ position: 'absolute', right: 16, bottom: 16, width: 56, height: 56, borderRadius: 999, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.8 : 1, backgroundColor: colors.primary, elevation: 4, shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 8, shadowOffset: { width: 0, height: 3 } })}>
               <Icon name="SquarePen" size={22} color={colors.onPrimary} />
            </Pressable>
         )}
      </Screen>
   );
}

const ROW = { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 12 } as const;
function TalkRow({ conversation, me }: { conversation: Conversation; me?: string }) {
   const { colors } = useColors();
   const { id, kind, lastMessage: last, unread, muted, mentioned } = conversation;
   const here = usePeople(({ chosen }) => chosen === id);
   const typing = usePeople((state) => !!state.typing[id]?.length);
   const draft = usePeople(({ drafts }) => drafts[id]?.text.trim() || drafts[id]?.files[0]?.file.name);
   const loud = !!unread && !muted;
   const title = titleOf(conversation, me);
   const time = last && listTime(last.createdAt, language());
   const brief = !last ? t('No messages yet') : `${last.authorId === me ? t('You: ') : kind === 'group' ? `${shortName(last.authorName)}: ` : ''}${briefOf(last)}`;
   return (
      <Pressable
         accessibilityRole="button"
         accessibilityState={{ selected: here }}
         accessibilityLabel={[title, unread && t('{0} unread', unread), mentioned && t('you are mentioned'), muted && t('muted'), typing ? t('typing…') : brief, time].filter(Boolean).join(', ')}
         onPress={() => openTalk(id)}
         style={({ pressed }) => [ROW, { backgroundColor: here || pressed ? colors.subtle : undefined }]}
      >
         <ConversationFace conversation={conversation} me={me} />
         <View style={{ flex: 1, gap: 1 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
               <Text prose numberOfLines={1} style={{ flex: 1, fontSize: 16, lineHeight: 22, fontWeight: loud ? '600' : '500', color: colors.text }}>{title}</Text>
               {muted && <Icon name="BellOff" size={14} color={colors.muted} />}
               {!!time && <Text prose style={{ fontSize: 13, lineHeight: 18, fontWeight: loud ? '600' : '400', color: loud ? colors.link : colors.muted }}>{time}</Text>}
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 20 }}>
               <Text prose numberOfLines={1} style={{ flex: 1, fontSize: 14, lineHeight: 20, color: typing ? colors.link : loud ? colors.text : colors.muted }}>
                  {typing ? t('typing…') : draft && !here ? <><Text style={{ color: colors.attention }}>{t('Draft:')}</Text> {draft}</> : brief}
               </Text>
               {mentioned && <Unread count="@" />}
               <Unread count={unread} quiet={muted} />
            </View>
         </View>
      </Pressable>
   );
}

// Conversations are known here; messages are looked for on the server, among the person's own conversations only.
// VI: Cuộc trò chuyện thì đã có sẵn ở đây; tin nhắn thì tìm trên máy chủ, chỉ trong các cuộc trò chuyện của người dùng.
// `within`: only the messages of that conversation. VI: `within`: chỉ tin của cuộc trò chuyện đó.
export function Found({ words, within }: { words: string; within?: string }) {
   const { colors } = useColors();
   const conversations = usePeople((state) => state.conversations) ?? [];
   const me = usePeople(({ state }) => state.me?.id);
   const [found, setFound] = useState<{ words: string; messages?: Message[] }>();
   useEffect(() => {
      let current = true;
      const timer = setTimeout(() => void findChat(words, within).then(({ messages }) => current && setFound({ words, messages }), () => current && setFound({ words })), 250);
      return () => {
         current = false;
         clearTimeout(timer);
      };
   }, [words, within]);
   const now = found?.words === words ? found : undefined;
   const talks = within ? [] : conversations.filter((one) => plain([titleOf(one, me), ...one.members.map(({ name }) => name)].join('\n')).includes(plain(words)));
   const part = (title: string, rows: ReactNode[]) => !!rows.length && (
      <View>
         <Text accessibilityRole="header" style={{ paddingHorizontal: 10, paddingTop: 12, paddingBottom: 4, fontSize: 13, lineHeight: 18, color: colors.muted }}>{title}</Text>
         {rows}
      </View>
   );
   const note = (words: string) => <Text prose accessibilityLiveRegion="polite" style={{ paddingHorizontal: 10, paddingVertical: 16, fontSize: 14, lineHeight: 20, color: colors.muted }}>{words}</Text>;
   return (
      <>
         {part(t('Chats'), talks.map((one) => <TalkRow key={one.id} conversation={one} me={me} />))}
         {part(t('Messages'), (now?.messages ?? []).map((message) => {
            const conversation = conversations.find(({ id }) => id === message.conversationId);
            const where = [message.author.name, conversation && titleOf(conversation, me)].filter(Boolean).join(' · ');
            const time = listTime(message.createdAt, language());
            return (
               <Pressable key={message.id} accessibilityRole="button" accessibilityLabel={`${where}, ${oneLine(message.content)}, ${time}`} onPress={() => openTalk(message.conversationId, message.id)} style={({ pressed }) => [ROW, { backgroundColor: pressed ? colors.subtle : undefined }]}>
                  <Face name={message.author.name} size={36} />
                  <View style={{ flex: 1 }}>
                     <View style={{ flexDirection: 'row', gap: 6 }}>
                        <Text prose numberOfLines={1} style={{ flex: 1, fontSize: 13, lineHeight: 18, color: colors.muted }}>{where}</Text>
                        <Text prose style={{ fontSize: 13, lineHeight: 18, color: colors.muted }}>{time}</Text>
                     </View>
                     <Text prose numberOfLines={2} style={{ fontSize: 14, lineHeight: 20, color: colors.text }}>{oneLine(message.content)}</Text>
                  </View>
               </Pressable>
            );
         }))}
         {!now ? note(t('Searching messages…')) : !now.messages ? note(t('Messages could not be searched. Try again later.')) : !talks.length && !now.messages.length && note(within ? t('Nothing found') : t('Nothing found. Only your own chats are searched.'))}
      </>
   );
}
