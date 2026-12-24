// A group chat on the phone (DTD-2057), after Desktop's room page: each post of the owner with what the bots answered under
// it, who is at work, a permission answered in place, Stop for the whole chain, and a box where `@` names a bot. Rooms are
// made and changed on the computer.
// VI: Group chat trên điện thoại (DTD-2057), theo trang phòng của Desktop: mỗi bài của owner kèm những gì các bot trả lời bên
// VI: dưới, ai đang làm, trả lời xin quyền ngay tại chỗ, dừng cả chuỗi, và ô nhập có `@` để gọi bot. Tạo và sửa phòng thì làm
// VI: trên máy tính.
import { memo, useEffect, useMemo, useState, type ReactNode } from 'react';
import { FlatList, Pressable, ScrollView, View } from 'react-native';
import { BotPicture } from './bot-picture';
import { Markdown } from './markdown';
import { NeedRow } from './needs';
import { doingLine, mentionAt, newestTalk, roomText } from './places';
import { needKey, type BotSummary, type HomeView, type PhonePost, type PhoneRoom, type PhoneTalk } from './protocol';
import { back, call, changeDraft, EMPTY_DRAFT, navigate, refresh, replace, toast, useStore } from './store';
import { Connection } from './tabs';
import { Text } from './text';
import { STATE, useColors } from './theme';
import { ago, Button, Composer, Dot, Empty, Icon, IconButton, LineRow, Screen, Sheet, SheetRow, Skeleton } from './ui';
import { locale, many, t } from './words';

const membersOf = (room: PhoneRoom, bots: BotSummary[]) => room.members.flatMap((id) => bots.find((bot) => bot.id === id) ?? []);
// Words once drawn are not read again when only something else in the room moved. VI: Chữ đã vẽ không bị đọc lại khi chỉ có thứ khác trong phòng thay đổi.
const Words = memo(Markdown);
const clock = (at: number) => new Date(at).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' });

// A room in a list: who waits for you or works, else the last post. VI: Một phòng trong danh sách: ai chờ bạn hay đang làm, không thì bài cuối.
export function RoomRow({ hostId, room, bots, place }: { hostId: string; room: PhoneRoom; bots: BotSummary[]; place?: string }) {
   const { colors } = useColors();
   const { text, state } = roomText(room, bots);
   return (
      <LineRow
         lead={
            <View style={{ flexDirection: 'row' }}>
               {membersOf(room, bots).slice(0, 2).map((bot, index) => (
                  <View key={bot.id} style={{ marginLeft: index ? -8 : 0, borderRadius: 8, borderWidth: 1.5, borderColor: colors.bg }}>
                     <BotPicture bot={bot} size={19} />
                  </View>
               ))}
            </View>
         }
         title={room.name}
         text={place ? `${place} · ${text}` : text}
         attention={state === 'waiting'}
         dot={state === 'working' ? STATE.working : undefined}
         age={ago(newestTalk(room)?.at)}
         onPress={() => navigate({ name: 'room', hostId, roomId: room.id })}
      />
   );
}

// One post of the owner and everything that came of it. VI: Một bài của owner và mọi thứ sinh ra từ nó.
function Chain({ hostId, room, talk, ask, replies, view, stop }: { hostId: string; room: PhoneRoom; talk: PhoneTalk; ask: PhonePost; replies: PhonePost[]; view: HomeView; stop: (root: string) => void }) {
   const { colors } = useColors();
   const botOf = (id?: string) => view.bots.find((bot) => bot.id === id);
   const nameOf = (id: string) => botOf(id)?.name ?? replies.find(({ botId }) => botId === id)?.name ?? '?';
   const busy = talk.busy.filter(({ root }) => root === ask.id);
   const waits = talk.open.filter(({ botId, root }) => root === ask.id && !busy.some((one) => one.botId === botId));
   const goesOn = !ask.stopped && busy.length + waits.length > 0;
   const quiet = (words: string) => <Text style={{ color: colors.muted, fontSize: 14, lineHeight: 20 }}>{words}</Text>;
   const row = (key: string, id: string, children: ReactNode) => {
      const bot = botOf(id);
      return (
         <View key={key} style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ width: 28 }}>{bot ? <BotPicture bot={bot} size={28} /> : <Icon name="Bot" size={24} color={colors.muted} />}</View>
            <View style={{ flex: 1, gap: 4 }}>{children}</View>
         </View>
      );
   };
   return (
      <View style={{ gap: 14, paddingBottom: 24 }}>
         <View style={{ alignSelf: 'flex-end', maxWidth: '85%', gap: 6, backgroundColor: colors.subtle, borderRadius: 16, paddingHorizontal: 15, paddingVertical: 10 }}>
            {!!ask.text && (
               <Text selectable style={{ color: colors.text, fontSize: 16, lineHeight: 24 }}>
                  {ask.text}
               </Text>
            )}
            {ask.attachments?.map((file, index) => (
               <View key={index} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Icon name="Paperclip" size={14} color={colors.muted} />
                  <Text numberOfLines={1} style={{ flexShrink: 1, color: colors.muted, fontSize: 14 }}>
                     {file.name}
                  </Text>
               </View>
            ))}
         </View>
         {replies.map((post) =>
            row(
               post.id,
               post.botId!,
               <>
                  <Text style={{ color: colors.text, fontSize: 15, lineHeight: 20, fontWeight: '600' }}>
                     {post.name} <Text style={{ color: colors.muted, fontSize: 13, fontWeight: '400' }}>{clock(post.at)}</Text>
                  </Text>
                  {!!post.text && <Words text={post.text} selectable />}
                  {!!post.error && <Text style={{ color: colors.error, fontSize: 15, lineHeight: 20 }}>{post.error}</Text>}
                  {post.woke?.map(({ botId, name, refused }) => (
                     <View key={botId}>
                        {quiet(refused === 'hops' ? t('{0} was not woken: this post has had all its hand-overs', name) : refused ? t('{0} was not woken: the bot is paused', name) : t('Woke {0}', name))}
                     </View>
                  ))}
               </>
            )
         )}
         {goesOn &&
            busy.map(({ botId }) => {
               const chatId = talk.chats[botId];
               const need = view.needs.find((one) => one.kind === 'approval' && one.chatId === chatId);
               if (need) return <View key={'need:' + needKey(need)} style={{ marginHorizontal: -16 }}><NeedRow hostId={hostId} need={need} /></View>;
               return row(
                  'busy:' + botId,
                  botId,
                  <>
                     <Text style={{ color: colors.text, fontSize: 15, lineHeight: 20, fontWeight: '600' }}>{nameOf(botId)}</Text>
                     <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
                        <Dot color={STATE.working} />
                        <Text numberOfLines={1} style={{ flex: 1, color: colors.muted, fontSize: 14, lineHeight: 20 }}>
                           {doingLine(view.doing?.[chatId]) || t('Working')}
                        </Text>
                     </View>
                  </>
               );
            })}
         {goesOn && waits.map(({ botId }, index) => row(`wait:${botId}:${index}`, botId, quiet(t('{0} starts once it is free', nameOf(botId)))))}
         {goesOn && <Button small variant="secondary" label={t('Stop all')} accessibilityLabel={t('Stop every bot on this post')} style={{ alignSelf: 'flex-start' }} onPress={() => stop(ask.id)} />}
         {ask.stopped && quiet(ask.stopped.length ? t('You stopped this. {0} will not go on with it.', ask.stopped.map(nameOf).join(', ')) : t('You stopped this request.'))}
         {!!ask.cut?.length && !ask.stopped && quiet(t('Flowie restarted while {0} was at work. Post again if you still need it.', ask.cut.map(nameOf).join(', ')))}
      </View>
   );
}

export function Room({ hostId, roomId, talkId }: { hostId: string; roomId: string; talkId?: string }) {
   const { colors } = useColors();
   const view = useStore((state) => state.homes[hostId]);
   const online = useStore((state) => state.status[hostId] === 'online');
   const [picking, setPicking] = useState(false);
   const room = view?.rooms?.find(({ id }) => id === roomId);
   const talk = room && (room.talks.find(({ id }) => id === talkId) ?? newestTalk(room));
   if (!view || !room || !talk) {
      return (
         <Screen onBack={back} center page title={t('Group chat')}>
            <Connection hostId={hostId} />
            {view ? <Empty title={t('Group chat not found')} /> : <Skeleton />}
         </Screen>
      );
   }
   const members = membersOf(room, view.bots);
   const one = members.find(({ id }) => id === room.one)?.name;
   const show = (id: string) => {
      setPicking(false);
      replace({ name: 'room', hostId, roomId, talkId: id });
   };
   const add = () =>
      void call<{ id: string }>(hostId, 'rooms.newTalk', roomId).then(
         ({ id }) => {
            refresh(hostId, 0);
            show(id);
         },
         (cause: Error) => toast(t('Could not start a conversation: {0}', cause.message))
      );
   return (
      <Screen
         onBack={back}
         center
         page
         title={room.name}
         subtitle={`${many(members.length, 'bot')} · ${room.answers === 'all' ? t('Every bot answers') : one ? t('{0} answers', one) : t('The bot you @ answers')}`}
         right={<IconButton name="LayoutList" label={t('Conversations, {0}', room.talks.length)} onPress={() => setPicking(true)} />}
      >
         <Connection hostId={hostId} />
         <Talk key={talk.id} hostId={hostId} room={room} talk={talk} view={view} members={members} online={online} />
         <Sheet title={t('Conversations')} open={picking} close={() => setPicking(false)}>
            {[...room.talks].sort((a, b) => b.at - a.at).map((each) => (
               <LineRow
                  key={each.id}
                  lead={<Icon name={each.id === talk.id ? 'Check' : 'LayoutList'} size={20} color={each.id === talk.id ? colors.text : colors.muted} />}
                  title={each.title || t('New conversation')}
                  text={roomText({ ...room, talks: [each] }, view.bots).text}
                  current={each.id === talk.id}
                  age={ago(each.at)}
                  onPress={() => show(each.id)}
               />
            ))}
            <SheetRow icon={<Icon name="Plus" color={colors.text} />} label={t('New conversation')} onPress={add} />
         </Sheet>
      </Screen>
   );
}

function Talk({ hostId, room, talk, view, members, online }: { hostId: string; room: PhoneRoom; talk: PhoneTalk; view: HomeView; members: BotSummary[]; online: boolean }) {
   const { colors } = useColors();
   const [posts, setPosts] = useState<PhonePost[]>();
   const [problem, setProblem] = useState('');
   const [again, setAgain] = useState(0);
   // The computer's home comes again with every change anywhere; the posts are read again only when this conversation moved.
   // VI: Trang chính của máy đến lại sau mọi thay đổi ở bất cứ đâu; bài chỉ được đọc lại khi chính cuộc trò chuyện này có đổi.
   const moved = JSON.stringify([talk.at, talk.last, talk.open, talk.busy]);
   useEffect(() => {
      if (!online) return;
      let gone = false;
      void call<PhonePost[]>(hostId, 'rooms.posts', room.id, talk.id).then(
         (next) => {
            if (gone) return;
            setPosts(next);
            setProblem('');
         },
         (cause: Error) => gone || setProblem(cause.message)
      );
      return () => void (gone = true);
   }, [online, moved, again]);
   // Newest first, in a list drawn upside down, so it opens and stays at its end. VI: Mới nhất trước, trong danh sách vẽ ngược, nên mở ra và giữ ở cuối.
   const chains = useMemo(() => (posts ?? []).filter(({ botId }) => !botId).reverse().map((ask) => ({ ask, replies: posts!.filter(({ botId, root }) => botId && root === ask.id) })), [posts]);
   const stop = (root: string) =>
      void call(hostId, 'rooms.stop', room.id, talk.id, root).then(
         () => {
            refresh(hostId, 0);
            setAgain((now) => now + 1);
         },
         (cause: Error) => toast(t('Could not stop: {0}', cause.message))
      );

   const { text } = useStore((now) => now.drafts[`${hostId}:${talk.id}`]) ?? EMPTY_DRAFT;
   const setText = (words: string) => changeDraft(hostId, talk.id, () => ({ text: words }));
   const [caret, setCaret] = useState<number>();
   const [moveCaret, setMoveCaret] = useState<number>();
   const at = Math.min(caret ?? text.length, text.length);
   const token = mentionAt(text, at);
   const named = token ? members.filter(({ name }) => name.toLowerCase().includes(token.word.toLowerCase())) : [];
   const pick = (name: string) => {
      const after = token!.start + name.length + 2;
      setText(`${text.slice(0, token!.start)}@${name} ${text.slice(at)}`);
      setCaret(after);
      setMoveCaret(after);
   };
   const send = () => {
      const words = text.trim();
      if (!words) return;
      setText('');
      void call<PhonePost>(hostId, 'rooms.post', room.id, talk.id, words).then(
         (post) => {
            setPosts((now) => (now?.some(({ id }) => id === post.id) ? now : [...(now ?? []), post]));
            refresh(hostId, 0);
         },
         (cause: Error) => {
            // The words come back to the box, before anything new there. VI: Chữ trở lại ô nhập, đứng trước nội dung mới.
            changeDraft(hostId, talk.id, (now) => ({ text: [words, now.text].filter(Boolean).join('\n') }));
            toast(t('Message not sent: {0} Your draft is saved.', cause.message));
         }
      );
   };
   return (
      <>
         {!posts?.length ? (
            <View style={{ flex: 1 }}>
               {problem ? (
                  <Empty title={t('Could not open this group chat')}>
                     <Text style={{ color: colors.muted, fontSize: 15, lineHeight: 20, textAlign: 'center' }}>{problem}</Text>
                     <Button label={t('Try again')} onPress={() => setAgain(again + 1)} />
                  </Empty>
               ) : posts ? (
                  <Empty title={t('Message the group to start')}>{t('Use @ to call one bot.')}</Empty>
               ) : (
                  <Skeleton rows={3} />
               )}
            </View>
         ) : (
            <FlatList
               inverted
               data={chains}
               keyExtractor={({ ask }) => ask.id}
               renderItem={({ item }) => <Chain hostId={hostId} room={room} talk={talk} ask={item.ask} replies={item.replies} view={view} stop={stop} />}
               maintainVisibleContentPosition={{ minIndexForVisible: 0, autoscrollToTopThreshold: 48 }}
               keyboardShouldPersistTaps="handled"
               contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 0, paddingBottom: 16 }}
            />
         )}
         <View style={{ paddingHorizontal: 12, paddingTop: 4, paddingBottom: 8 }}>
            <Composer
               value={text}
               onChange={setText}
               send={send}
               ready={online && !!text.trim()}
               placeholder={t('Message the group, @ to call one bot')}
               caret={(where) => {
                  setCaret(where);
                  setMoveCaret(undefined);
               }}
               moveCaret={moveCaret}
               above={
                  !!named.length && (
                     <ScrollView keyboardShouldPersistTaps="always" style={{ maxHeight: 220 }}>
                        {named.map((bot) => (
                           <Pressable
                              key={bot.id}
                              accessibilityRole="button"
                              accessibilityLabel={t('Call {0}', bot.name)}
                              android_ripple={{ color: colors.border }}
                              onPress={() => pick(bot.name)}
                              style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44, paddingHorizontal: 12 }}
                           >
                              <BotPicture bot={bot} size={24} />
                              <Text numberOfLines={1} style={{ flex: 1, color: colors.text, fontSize: 16 }}>
                                 {bot.name}
                              </Text>
                           </Pressable>
                        ))}
                     </ScrollView>
                  )
               }
            />
         </View>
      </>
   );
}
