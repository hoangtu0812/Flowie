// One conversation between people on a phone (DTD-2336), after the mockup the owner approved and the look of Desktop's Chat: one's own messages at the
// right, and those of one person within ten minutes as one group. A message is only ever drawn as text, and a link opens in the browser.
// VI: Một cuộc trò chuyện giữa người với người trên điện thoại (DTD-2336), theo bản mẫu chủ dự án đã duyệt và kiểu dáng Chat của Desktop: tin của mình ở bên
// VI: phải, các tin của một người trong mười phút là một cụm. Tin nhắn chỉ được vẽ như chữ, và liên kết mở bằng trình duyệt.
import { memo, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { AppState, Image, ScrollView, View } from 'react-native';
import { buzz } from './haptics';
import { openWritten } from './links';
import { mix } from './palette';
import { openTask, saveFile, BLANK, briefOf, dropMessage, jumpTo, loadNewer, loadOlder, looking, markRead, openThread, react, retryMessage, seeThread, sendMessage, setDraft, usePeople, type Outgoing } from './people.generated';
import { api } from './people-calls';
import { NotOpen } from './people-door';
import { ConversationFace, Dots, Face, Offline } from './people-face';
import { AttachSheet, DraftFiles } from './people-files';
import { EmojiSheet, LONGEST, useNames } from './people-group';
import { Held, HOLD_MS, MessageSheet, Replying, useHeld, useHoldOn } from './people-hold';
import { clock, dayLabel, dayMonth, fileSize, onlyEmoji, othersIn, partsOf, PICTURE, shortName, titleOf, together, type ChatFile, type Conversation, type IssueCard, type Message, type Quote } from './people-text.generated';
import { Pressable } from './press';
import { Arrive } from './rows';
import { getState, navigate, toast, useSide } from './store';
import { Text, useReading } from './text';
import { MONO, useColors } from './theme';
import { Button, Composer, Empty, Icon, IconButton, Screen, Skeleton, useTop } from './ui';
import { language, many, t } from './words';

// Closer to the end than this counts as reading the newest message. VI: Cách cuối ít hơn mức này được coi là đang đọc tin mới nhất.
const NEAR_END = 60;
const COLUMN = 700;
const NOBODY: string[] = [];
const SMALL = { fontSize: 13, lineHeight: 18 } as const;

export function TalkPage() {
   const { colors } = useColors();
   const id = usePeople(({ chosen }) => chosen);
   const thread = usePeople(({ threads }) => (id ? threads[id] : undefined));
   const me = usePeople(({ state }) => state.me?.id);
   const front = useTop();
   // The list marks the chosen one only while it is open. A page that is only drawn anew, as after the lock screen or in another language, keeps it.
   // VI: Danh sách chỉ đánh dấu cuộc đang chọn khi nó còn mở. Trang chỉ được vẽ lại, như sau màn khoá hoặc khi đổi ngôn ngữ, thì vẫn giữ cuộc đó.
   useEffect(() => () => void (getState().stack.some(({ name }) => name === 'talk') || usePeople.setState({ chosen: undefined })), []);
   useEffect(() => (id && front ? seeThread(id) : undefined), [id, front]);
   // Nothing is heard while the app sleeps: what comes meanwhile stands under the line of new messages, as its last read one is noted on the way out.
   // VI: App ngủ thì không nghe được gì: tin tới trong lúc đó nằm dưới vạch "Tin mới", vì số đã đọc cuối cùng được ghi lại lúc rời đi.
   useEffect(() => {
      const leaves = AppState.addEventListener('change', (now) => {
         if (now !== 'background' || !id) return;
         usePeople.setState(({ threads }) => {
            const one = threads[id];
            return one?.status === 'ready' && !one.hasNewer ? { threads: { ...threads, [id]: { ...one, newAfter: one.conversation!.lastReadSeq } } } : {};
         });
      });
      return () => leaves.remove();
   }, [id]);
   const open = usePeople(({ state }) => state.stage === 'open');
   const conversation = thread?.conversation;
   const other = conversation && othersIn(conversation, me)[0];
   const about = !conversation ? undefined
      : conversation.kind === 'group' ? t('{0} members · {1} online', conversation.memberCount, conversation.onlineCount)
      : other?.isOnline ? t('Online now') : other?.title || t('Not online');
   if (!open) return <Screen page><NotOpen /></Screen>;
   return (
      <Screen page title={conversation && titleOf(conversation, me)} lead={conversation && <ConversationFace conversation={conversation} me={me} size={36} />} subtitle={about} right={conversation && <>{conversation.muted && <Icon name="BellOff" size={18} color={colors.muted} />}<IconButton name="Info" label={t('Details')} onPress={() => navigate({ name: 'people-info' })} /></>}>
         <Offline />
         {thread?.status === 'missing' ? <Empty title={t('Chat unavailable')}>{t('It was not found or you are not a member.')}</Empty>
         : thread?.status === 'failed' ? <Empty title={t('Could not load this chat')}><Button label={t('Try again')} onPress={() => void openThread(id!)} /></Empty>
         : conversation && thread?.status === 'ready' ? <Talk key={id} conversation={conversation} front={front} />
         : <View style={{ flex: 1 }}><Skeleton rows={5} /></View>}
      </Screen>
   );
}

function Talk({ conversation, front }: { conversation: Conversation; front: boolean }) {
   const { colors } = useColors();
   const { id, members, readOnly = false } = conversation;
   const thread = usePeople(({ threads }) => threads[id])!;
   const { messages, hasOlder, hasNewer, newAfter, opened, target } = thread;
   const me = usePeople(({ state }) => state.me?.id);
   const myName = usePeople(({ state }) => state.me?.name);
   const queue = usePeople(({ outgoing }) => outgoing);
   const typing = usePeople((state) => state.typing[id]) ?? NOBODY;
   const draft = usePeople(({ drafts }) => drafts[id]) ?? BLANK;
   const side = useSide();
   const known = new Set(messages.map(({ clientKey }) => clientKey));
   const waiting = hasNewer ? [] : queue.filter((one) => one.conversationId === id && !known.has(one.clientKey));
   const shown: (Message | Outgoing)[] = [...messages, ...waiting];
   const firstNew = newAfter === undefined ? undefined : messages.find(({ seq, author }) => seq > newAfter && author.id !== me)?.id;

   const list = useRef<ComponentRef<typeof ScrollView>>(null);
   const now = useRef({ top: 0, tall: 0, full: 0, atEnd: true });
   // Where each message stands, and the one to lead to first: what was asked for, or the first new one. VI: Mỗi tin đang nằm ở đâu, và tin cần đưa tới trước: tin được hỏi, hoặc tin mới đầu tiên.
   const [spots] = useState(() => new Map<string, { y: number; height: number }>());
   const want = useRef<string>(undefined);
   const placed = useRef(0);
   const top = useRef<string>(undefined);
   const frame = useRef(0);
   const loading = useRef(false);
   const [failed, setFailed] = useState<'older' | 'newer'>();
   const [away, setAway] = useState(false);
   // The last message seen at the end; what others write after it is counted on the button. VI: Tin cuối đã thấy ở cuối; tin người khác viết sau đó được đếm trên nút.
   const [left, setLeft] = useState(0);
   // What comes after this number while the chat is open rises into place. VI: Tin có số sau số này, tới khi chat đang mở, thì trượt lên chỗ của nó.
   const settled = useRef(0);
   const [lit, setLit] = useState<string>();
   if (placed.current !== opened) {
      const isSame = top.current === messages[0]?.id;
      placed.current = opened;
      want.current = target ?? firstNew;
      now.current.atEnd = !want.current;
      settled.current = messages.at(-1)?.seq ?? 0;
      // Only what comes from now on is counted. A quote among the messages already here leaves the count alone; on another page nothing that was there before is new.
      // VI: Chỉ đếm những tin tới từ lúc này. Trích dẫn tới một tin đã có ở đây thì giữ nguyên số đếm; ở trang khác thì không gì có từ trước bị tính là mới.
      setLeft((was) => (isSame ? was : Math.max(was, settled.current)));
   }
   top.current = messages[0]?.id;

   const read = () => {
      if (now.current.atEnd && front && looking() && !usePeople.getState().threads[id]?.hasNewer) void markRead(id);
   };
   // The native view leaves a call out while its lines are not laid out yet, so it is asked again until it reports the place, as in the PM's room.
   // VI: Khung cuộn gốc bỏ qua lệnh khi các dòng chưa dàn xong, nên gọi lại tới khi nó báo đúng chỗ, như trong phòng PM.
   const settle = (tries = 30) => {
      cancelAnimationFrame(frame.current);
      const at = now.current;
      const spot = want.current ? spots.get(want.current) : undefined;
      if (!at.tall || !at.full || (want.current ? !spot : !at.atEnd)) return;
      const end = Math.max(0, at.full - at.tall);
      const to = spot ? Math.min(end, Math.max(0, want.current === target ? spot.y + spot.height / 2 - at.tall / 2 : spot.y - 8)) : end;
      // All that is new fits above the box: the end is the place. VI: Mọi tin mới đều vừa trong khung: chỗ cần tới chính là cuối.
      if (to >= end - 1) at.atEnd = !hasNewer;
      list.current?.scrollTo({ y: to, animated: false });
      if (Math.abs(at.top - to) > 1 && tries) frame.current = requestAnimationFrame(() => settle(tries - 1));
      else {
         want.current = undefined;
         look();
      }
   };
   const load = (way: 'older' | 'newer') => {
      if (loading.current) return;
      loading.current = true;
      const done = (wrong?: typeof way) => {
         loading.current = false;
         setFailed(wrong);
      };
      (way === 'older' ? loadOlder : loadNewer)(id).then(() => done(), () => done(way));
   };
   const look = () => {
      const { top, tall, full, atEnd } = now.current;
      if (!tall || want.current) return;
      setAway(!atEnd && (hasNewer || full - tall - top > 600));
      if (atEnd) setLeft(messages.at(-1)?.seq ?? 0);
      // One that failed waits for the person. VI: Trang bị lỗi thì chờ người dùng.
      if (top < 300 && hasOlder && failed !== 'older') load('older');
      else if (full - tall - top < 300 && hasNewer && failed !== 'newer') load('newer');
      read();
   };
   useLayoutEffect(() => settle(), [messages, waiting.length, opened]);
   // A page that came without filling the screen asks for the next. VI: Trang vừa tới mà chưa lấp đầy màn hình thì xin trang kế tiếp.
   useEffect(look, [messages, failed, front]);
   useEffect(() => {
      if (target) setLit(target);
      const timer = setTimeout(() => setLit(undefined), 2200);
      return () => clearTimeout(timer);
   }, [target, opened]);
   useEffect(() => {
      const back = AppState.addEventListener('change', read);
      return () => back.remove();
   });
   useEffect(() => () => cancelAnimationFrame(frame.current), []);
   const toEnd = () => {
      if (hasNewer) return void openThread(id);
      now.current.atEnd = true;
      settle();
   };

   const newest = messages.at(-1);
   const seenBy = newest?.author.id === me && !hasNewer && !waiting.length ? members.filter((member) => member.id !== me && member.lastReadSeq >= newest!.seq) : [];
   const fresh = away ? messages.filter(({ seq, author }) => seq > left && author.id !== me).length : 0;
   const writers = typing.flatMap((person) => members.find((member) => member.id === person) ?? []);
   const typists = writers.map(({ name }) => shortName(name));
   const gone = readOnly || (conversation.kind === 'direct' && othersIn(conversation, me)[0]?.active === false);
   const title = titleOf(conversation, me);
   const { names, insert, ...carets } = useNames(id, draft.text, (text, person) => setDraft(id, { text, picked: person ? [...draft.picked, person] : draft.picked }));
   const [smiling, setSmiling] = useState(false);
   const [attaching, setAttaching] = useState(false);
   const [answers, setAnswers] = useState(0);
   const [held, setHeld] = useState<string>();
   const hold = useCallback((one: string) => (buzz(), setHeld(one)), []);
   const holding = messages.find((one) => one.id === held && !one.deletedAt);
   // Not before every file is up. VI: Chưa gửi khi còn tệp đang tải lên.
   const ready = draft.files.every(({ done }) => done) && !!(draft.text.trim() || draft.files.length);
   const dayOf = (at: number) => dayLabel(shown[at]!.createdAt, language());
   const byOf = (at: number) => { const one = shown[at]!; return 'seq' in one ? one.author.id : me; };
   // Whether it begins a group of messages. VI: Tin này có mở đầu một cụm tin không.
   const leads = (at: number) => !at || byOf(at) !== byOf(at - 1) || dayOf(at) !== dayOf(at - 1) || (shown[at] as Message).id === firstNew || !together(shown[at - 1]!.createdAt, shown[at]!.createdAt);
   // One to a line, so an unchanged list does not draw the message again. VI: Mỗi dòng một tên, để danh sách không đổi thì không phải vẽ lại tin.
   const namesOf = (ids: string[]) => members.filter((member) => ids.includes(member.id)).map(({ name }) => name).join('\n');
   return (
      <Held.Provider value={hold}>
         <View style={{ flex: 1 }}>
            <ScrollView
               ref={list}
               accessibilityLabel={t('Messages')}
               keyboardShouldPersistTaps="handled"
               // The first line is the start or the way to older ones, which changes as pages come: the place is kept by what follows it. At the end the list follows the newest.
               // VI: Dòng đầu là phần mở đầu hoặc chỗ tải tin cũ, vốn đổi khi có trang mới: vị trí được giữ theo các dòng sau nó. Ở cuối thì danh sách đi theo tin mới nhất.
               maintainVisibleContentPosition={{ minIndexForVisible: 1 }}
               scrollEventThrottle={32}
               onLayout={({ nativeEvent }) => {
                  now.current.tall = nativeEvent.layout.height;
                  settle();
               }}
               onContentSizeChange={(_across, height) => {
                  now.current.full = height;
                  settle();
               }}
               onScrollBeginDrag={() => {
                  cancelAnimationFrame(frame.current);
                  want.current = undefined;
               }}
               onScroll={({ nativeEvent: { contentOffset, contentSize, layoutMeasurement } }) => {
                  // Only moving up leaves the end: a picture that grows, or the keyboard, must not. VI: Chỉ khi cuộn lên mới rời cuối: ảnh lớn lên hay bàn phím mở thì không.
                  const up = contentOffset.y < now.current.top;
                  Object.assign(now.current, { top: contentOffset.y, tall: layoutMeasurement.height, full: contentSize.height });
                  if (want.current) return;
                  if (contentOffset.y + layoutMeasurement.height >= contentSize.height - NEAR_END) now.current.atEnd = !hasNewer;
                  else if (up) now.current.atEnd = false;
                  look();
               }}
               style={{ flex: 1 }}
               contentContainerStyle={{ flexGrow: 1, width: '100%', maxWidth: COLUMN, alignSelf: 'center', paddingHorizontal: 12, paddingTop: 8, paddingBottom: 10 }}
            >
               {hasOlder ? <More failed={failed === 'older'} again={() => load('older')} /> : <Start conversation={conversation} me={me} empty={!shown.length} />}
               {shown.map((one, at) => {
                  const sent = 'seq' in one ? one : undefined;
                  const key = one.clientKey ?? sent!.id;
                  const first = leads(at);
                  const newDay = !at || dayOf(at) !== dayOf(at - 1);
                  const end = at === shown.length - 1 || leads(at + 1);
                  const isNew = !!sent && sent.id === firstNew;
                  return (
                     <View key={key} onLayout={({ nativeEvent: { layout } }) => {
                        if (!sent) return;
                        spots.set(sent.id, layout);
                        if (want.current === sent.id) settle();
                     }} style={{ marginTop: first ? (newDay || isNew ? 4 : 14) : 3, borderRadius: 16, backgroundColor: !!sent && lit === sent.id ? mix(colors.link, colors.page, 0.14) : undefined }}>
                        {newDay && <Rule>{dayOf(at)}</Rule>}
                        {isNew && <Rule hot>{t('New messages')}</Rule>}
                        <Arrive on={!sent || sent.seq > settled.current}>
                           {sent ? <Bubble message={sent} mine={byOf(at) === me} me={me} readOnly={!!readOnly} called={`@${myName}`} names={namesOf(sent.mentionIds)} first={first} end={end} />
                           : <Unsent message={one as Outgoing} names={namesOf((one as Outgoing).mentionIds)} first={first} end={end} />}
                        </Arrive>
                     </View>
                  );
               })}
               {hasNewer && <More newer failed={failed === 'newer'} again={() => load('newer')} />}
               {!!seenBy.length && (
                  <View accessible accessibilityLabel={conversation.kind === 'group' ? t('Seen by {0}', seenBy.map(({ name }) => name).join(', ')) : t('Seen')} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 4, marginTop: 4, paddingRight: 4 }}>
                     <Text prose style={[SMALL, { color: colors.muted }]}>{t('Seen')}</Text>
                     {conversation.kind === 'group' && seenBy.slice(0, 6).map(({ id: one, name }) => <Face key={one} name={name} size={18} />)}
                     {conversation.kind === 'group' && seenBy.length > 6 && <Text prose style={[SMALL, { color: colors.muted }]}>+{seenBy.length - 6}</Text>}
                  </View>
               )}
            </ScrollView>
            {away && (
               <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, bottom: 8, alignItems: 'center' }}>
                  <Pressable accessibilityRole="button" accessibilityLabel={fresh ? `${many(fresh, 'new message')}, ${t('go to the latest')}` : t('Go to the latest message')} hitSlop={6} onPress={toEnd} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, paddingHorizontal: 14, borderRadius: 999, borderWidth: 1, borderColor: fresh ? colors.link : colors.border, backgroundColor: fresh ? colors.link : colors.card, elevation: 3 }}>
                     <Icon name="ArrowDown" size={16} color={fresh ? colors.card : colors.text} />
                     {!!fresh && <Text prose style={{ fontSize: 14, lineHeight: 20, fontWeight: '500', color: colors.card }}>{many(fresh, 'new message')}</Text>}
                  </Pressable>
               </View>
            )}
         </View>
         <View style={{ width: '100%', maxWidth: COLUMN + 24, alignSelf: 'center', paddingHorizontal: 12, paddingBottom: side ? 4 : 8 }}>
            {/* Always there, so the talk does not move as somebody begins to type. VI: Luôn có chỗ sẵn, để cuộc trò chuyện không xê dịch khi có người bắt đầu gõ. */}
            {!side && <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 20, paddingHorizontal: 8 }}>{writers.slice(0, 3).map((member) => <Face key={member.id} name={member.name} size={18} />)}{!!writers.length && <Dots />}<Text prose numberOfLines={1} accessibilityLiveRegion="polite" style={[SMALL, { flex: 1, color: colors.muted }]}>{!typists.length ? '' : typists.length > 2 ? t('{0} people are typing…', typists.length) : typists.length > 1 ? t('{0} are typing…', typists.join(', ')) : t('{0} is typing…', typists[0])}</Text></View>}
            {gone ? <Text prose style={[SMALL, { paddingVertical: 10, textAlign: 'center', color: colors.muted }]}>{readOnly ? t('You can only read this chat: the two of you no longer share a workspace.') : t('This person has left the workspace. You can still read the chat.')}</Text>
            : <Composer row most={LONGEST} attach={() => setAttaching(true)} attachLabel={t('Attach files or pictures')} {...carets} tools={<IconButton quiet name="Smile" label={t('Emoji')} onPress={() => setSmiling(true)} />} above={names || (draft.replyTo && <Replying to={draft.replyTo} me={me} />)} wake={answers} images={!!draft.files.length && <DraftFiles id={id} files={draft.files} />} ready={ready} label={t('Message to {0}', title)} placeholder={t('Message')} value={draft.text} onChange={(text) => setDraft(id, { text })} send={() => {
               if (!ready) return;
               sendMessage(id);
               toEnd();
            }} />}
            {!gone && <EmojiSheet open={smiling} close={() => setSmiling(false)} pick={insert} />}
            {!gone && <AttachSheet id={id} open={attaching} close={() => setAttaching(false)} />}
            <MessageSheet message={holding} draw={(one, lit) => <Bubble message={one} mine={one.author.id === me} me={me} readOnly called={`@${myName}`} names={namesOf(one.mentionIds)} first end lit={lit} />} me={me} readOnly={!!readOnly} gone={gone} close={() => setHeld(undefined)} answer={() => setAnswers((count) => count + 1)} />
         </View>
      </Held.Provider>
   );
}

function Rule({ children, hot }: { children: ReactNode; hot?: boolean }) {
   const { colors } = useColors();
   const line = <View style={{ flex: 1, height: 1, backgroundColor: hot ? colors.link : colors.border }} />;
   return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 }}>{line}<Text prose accessibilityRole="header" style={[SMALL, { fontWeight: hot ? '500' : '400', color: hot ? colors.link : colors.muted }]}>{children}</Text>{line}</View>;
}
// Of one height, so nothing moves when it changes. VI: Luôn cùng chiều cao, để không gì xê dịch khi nó đổi.
function More({ newer, failed, again }: { newer?: boolean; failed: boolean; again: () => void }) {
   const { colors } = useColors();
   return (
      <View style={{ height: 48, alignItems: 'center', justifyContent: 'center' }}>
         {failed ? <Button label={newer ? t('Newer messages were not loaded. Try again') : t('Older messages were not loaded. Try again')} onPress={again} />
         : <Text prose style={[SMALL, { color: colors.muted }]}>{newer ? t('Loading newer messages…') : t('Loading older messages…')}</Text>}
      </View>
   );
}
function Start({ conversation, me, empty }: { conversation: Conversation; me?: string; empty: boolean }) {
   const { colors } = useColors();
   const other = othersIn(conversation, me)[0];
   return (
      <View style={{ alignItems: 'center', gap: 6, paddingVertical: 20, paddingHorizontal: 24 }}>
         <ConversationFace conversation={conversation} me={me} size={64} />
         <Text prose accessibilityRole="header" style={{ marginTop: 4, textAlign: 'center', fontSize: 17, lineHeight: 22, fontWeight: '600', color: colors.text }}>{titleOf(conversation, me)}</Text>
         <Text prose style={{ textAlign: 'center', fontSize: 14, lineHeight: 20, color: colors.muted }}>
            {conversation.kind === 'group' ? t('People who join later can read everything from the start.') : empty ? t('The other person sees this chat once you send the first message.') : [other?.title, t('This is where your chat begins.')].filter(Boolean).join(' · ')}
         </Text>
      </View>
   );
}

const round = (mine: boolean, first: boolean, end: boolean) => ({
   borderRadius: 16,
   [mine ? 'borderTopRightRadius' : 'borderTopLeftRadius']: mine && first ? 16 : 5, // off the scale: the corners a group joins at
   [mine ? 'borderBottomRightRadius' : 'borderBottomLeftRadius']: end ? 16 : 5, // off the scale: the corners a group joins at
});
function Say({ mine, first, end, quote, content, children }: { mine: boolean; first: boolean; end: boolean; quote?: ReactNode; content: string; children?: ReactNode }) {
   const { colors, dark } = useColors();
   if (!quote && onlyEmoji(content)) return children;
   return (
      <View style={{ maxWidth: '100%', gap: 6, paddingHorizontal: 13, paddingVertical: 8, borderWidth: 1, borderColor: mine ? mix(colors.link, colors.card, 0.3) : colors.border, backgroundColor: mine ? mix(colors.link, colors.card, dark ? 0.22 : 0.17) : colors.card, ...round(mine, first, end) }}>
         {quote}
         {children}
      </View>
   );
}
// `names`: who it was told to, one to a line; only they have a colour. VI: `names`: tin được báo cho ai, mỗi dòng một tên; chỉ các tên đó có màu.
function Words({ id, content, names, called, edited }: { id?: string; content: string; names: string; called?: string; edited?: boolean }) {
   const held = useHeld(id);
   const hold = useHoldOn(id);
   const { colors } = useColors();
   const size = useReading();
   const large = onlyEmoji(content);
   const hot = mix(colors.link, colors.text, 0.62);
   return (
      // One not sent yet opens no sheet, so its words are selected where they stand. VI: Tin chưa gửi không có bảng, nên chữ được chọn ngay tại chỗ.
      <Text prose selectable={!id} {...held} style={{ fontSize: large ? size(30) /* off the scale: a message of emoji only */ : size(16), lineHeight: large ? size(40) : size(22), color: colors.text }}>
         {partsOf(content, names.split('\n')).map(({ kind, text }, at) =>
            kind === 'text' ? text
            : kind === 'bold' ? <Text key={at} style={{ fontWeight: '600' }}>{text}</Text>
            : kind === 'code' ? <Text key={at} style={{ fontFamily: MONO, fontSize: size(14), backgroundColor: colors.subtle }}>{text}</Text>
            : kind === 'mention' ? <Text key={at} style={{ fontWeight: '500', color: hot, backgroundColor: text === called ? mix(colors.link, colors.card, 0.2) : undefined }}>{text}</Text>
            : <Text key={at} accessibilityRole="link" onPress={() => openWritten(text, text)} onLongPress={hold} style={{ color: hot, textDecorationLine: 'underline' }}>{text}</Text>
         )}
         {edited && <Text style={{ fontSize: 13, color: colors.muted }}>{'  ' + t('Edited')}</Text>}
      </Text>
   );
}
function QuoteLine({ who, quote, press, of }: { who: string; quote: Pick<Quote, 'deleted' | 'excerpt' | 'filename'>; press?: () => void; of?: string }) {
   const hold = useHoldOn(of);
   const { colors } = useColors();
   return (
      <Pressable accessibilityRole="button" accessibilityHint={t('Goes to that message')} disabled={!press} onPress={press} delayLongPress={HOLD_MS} onLongPress={hold} style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 10, paddingVertical: 4, borderLeftWidth: 3, borderColor: colors.link, backgroundColor: mix(colors.text, colors.card, 0.06) }}>
         <Text prose numberOfLines={1} style={[SMALL, { fontWeight: '500', color: colors.text }]}>{who}</Text>
         <Text prose numberOfLines={1} style={[SMALL, { color: colors.muted }]}>{briefOf(quote)}</Text>
      </Pressable>
   );
}

// `lit`: it stands on the dark behind a sheet, so who wrote it and when are white. VI: `lit`: tin đứng trên nền tối sau bảng, nên tên người viết và giờ có màu trắng.
const Bubble = memo(function Bubble({ message, mine, me, readOnly, called, names, first, end, lit }: { message: Message; mine: boolean; me?: string; readOnly: boolean; called: string; names: string; first: boolean; end: boolean; lit?: boolean }) {
   const { colors } = useColors();
   const { author, content, conversationId, replyTo, reactions, attachments, issues, createdAt, editedAt, deletedAt } = message;
   // Only its side and colour show that a message is one's own, so a screen reader is told. VI: Chỉ vị trí và màu cho thấy tin là của mình, nên phải nói cho trình đọc màn hình.
   const time = <Text prose accessibilityLabel={mine ? `${t('You')}, ${clock(createdAt)}` : undefined} style={[SMALL, { color: lit ? '#fff' : colors.muted }]}>{clock(createdAt)}</Text>;
   const hold = useContext(Held);
   return (
      <View style={{ flexDirection: 'row', gap: 8, justifyContent: mine ? 'flex-end' : 'flex-start' }}>
         {!mine && (first ? <Face name={author.name} /> : <View style={{ width: 32 }} />)}
         {/* No stop of its own for a screen reader, which would say the message twice. VI: Không là một điểm dừng riêng của trình đọc màn hình, nếu không tin bị đọc hai lần. */}
         <Pressable accessible={false} focusable={false} importantForAccessibility="no" disabled={!!deletedAt} delayLongPress={HOLD_MS} onLongPress={() => hold(message.id)} style={{ flexShrink: 1, maxWidth: mine ? '84%' : '88%', gap: 4, alignItems: mine ? 'flex-end' : 'flex-start' }}>
            {first && (mine ? time : <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8, maxWidth: '100%' }}><Text prose numberOfLines={1} style={[SMALL, { flexShrink: 1, fontWeight: '600', color: lit ? '#fff' : colors.text }]}>{author.name}</Text>{time}</View>)}
            {deletedAt ? <View style={{ paddingHorizontal: 13, paddingVertical: 8, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.border, borderRadius: 16 }}><Text prose style={{ fontSize: 14, lineHeight: 20, fontStyle: 'italic', color: colors.muted }}>{t('Message deleted.')}</Text></View> : (
               <>
                  {!!(content || replyTo) && (
                     <Say mine={mine} first={first} end={end} content={content} quote={replyTo && <QuoteLine who={replyTo.authorId === me ? t('You') : replyTo.authorName} quote={replyTo} press={() => jumpTo(conversationId, replyTo.id)} of={message.id} />}>
                        {!!content && <Words id={message.id} content={content} names={names} called={called} edited={!!editedAt} />}
                     </Say>
                  )}
                  {attachments.map((file) => <Attached key={file.id} file={file} of={message.id} />)}
                  {issues.map((issue) => <TaskCard key={issue.id ?? issue.identifier} issue={issue} of={message.id} />)}
                  {!!reactions.length && (
                     <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>
                        {reactions.map(({ emoji, count, reacted }) => (
                           <Pressable key={emoji} accessibilityRole="button" accessibilityState={{ selected: reacted }} disabled={readOnly} hitSlop={{ top: 8, bottom: 10 }} onPress={() => react(message, emoji)} delayLongPress={HOLD_MS} onLongPress={() => hold(message.id)} accessibilityLabel={reacted ? t('{0}, {1}, yours too', emoji, count) : `${emoji}, ${count}`} style={{ flexDirection: 'row', gap: 4, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, borderWidth: 1, borderColor: reacted ? colors.link : colors.border, backgroundColor: reacted ? mix(colors.link, colors.card, 0.14) : colors.card }}>
                              <Text prose style={SMALL}>{emoji}</Text>
                              <Text prose style={[SMALL, { color: colors.text }]}>{count}</Text>
                           </Pressable>
                        ))}
                     </View>
                  )}
               </>
            )}
         </Pressable>
      </View>
   );
});

function Unsent({ message: { clientKey, content, replyTo, files, error }, names, first, end }: { message: Outgoing; names: string; first: boolean; end: boolean }) {
   const { colors } = useColors();
   return (
      <View style={{ alignSelf: 'flex-end', alignItems: 'flex-end', maxWidth: '84%', gap: 4 }}>
         <View style={{ maxWidth: '100%', alignItems: 'flex-end', gap: 4, opacity: error === undefined ? 0.7 : 1 }}>
            {!!(content || replyTo) && <Say mine first={first} end={end} content={content} quote={replyTo && <QuoteLine who={replyTo.author.name} quote={{ deleted: !!replyTo.deletedAt, excerpt: replyTo.content, filename: replyTo.attachments[0]?.filename ?? null }} />}>{!!content && <Words content={content} names={names} />}</Say>}
            {files.map((file) => <Attached key={file.id} file={file} />)}
         </View>
         {error === undefined ? <Text prose style={[SMALL, { color: colors.muted }]}>{t('Sending…')}</Text> : (
            <>
               <Text prose accessibilityLiveRegion="polite" style={[SMALL, { textAlign: 'right', color: colors.error }]}>{t('Not sent. {0}', error)}</Text>
               <View style={{ flexDirection: 'row', gap: 8 }}>
                  <Button variant="secondary" label={t('Delete')} onPress={() => dropMessage(clientKey)} />
                  <Button label={t('Send again')} onPress={() => retryMessage(clientKey)} />
               </View>
            </>
         )}
      </View>
   );
}

// A file or a picture goes to the app of the phone that shows it; it is fetched first, which may take a while. VI: Tệp hoặc ảnh được mở bằng app của điện thoại hiện được nó; phải tải về trước nên có thể mất một lúc.
const openFile = ({ id, filename }: ChatFile) => (toast(t('Opening {0}…', filename)), saveFile(id));
const Attached = ({ file, of }: { file: ChatFile; of?: string }) => (PICTURE.test(file.mimeType) ? <Picture file={file} of={of} /> : <FileCard file={file} of={of} />);
// Its box has one size from the start, so the talk does not move once the picture is there. VI: Khung ảnh có một cỡ ngay từ đầu, để cuộc trò chuyện không xê dịch khi ảnh tới.
function Picture({ file, of }: { file: ChatFile; of?: string }) {
   const held = useHeld(of);
   const hold = useHoldOn(of);
   const { colors } = useColors();
   const [uri, setUri] = useState<string | null>();
   const [tries, setTries] = useState(0);
   useEffect(() => {
      let current = true;
      void api.people.do<string>('picture', file.id).then((answer) => current && setUri('data' in answer ? answer.data : null));
      return () => {
         current = false;
      };
   }, [file.id, tries]);
   return (
      <Pressable {...held} accessibilityRole="imagebutton" accessibilityHint={uri === null ? t('Try again') : t('Opens it large')} disabled={!of || uri === undefined} onPress={() => (uri ? openFile(file) : (setUri(undefined), setTries(tries + 1)))} delayLongPress={HOLD_MS} onLongPress={hold} accessibilityLabel={uri === null ? t('{0}, could not be loaded', file.filename) : file.filename} style={{ width: 240, maxWidth: '100%', height: 170, borderRadius: 16, borderWidth: 1, borderColor: colors.border, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: colors.subtle }}>
         {uri ? <Image source={{ uri }} resizeMode="contain" style={{ width: '100%', height: '100%' }} /> : <Icon name={uri === null ? 'CircleAlert' : 'Image'} size={22} color={colors.muted} />}
      </Pressable>
   );
}
function FileCard({ file, of }: { file: ChatFile; of?: string }) {
   const { filename, size } = file;
   const { colors } = useColors();
   const held = useHeld(of);
   const hold = useHoldOn(of);
   return (
      <Pressable {...held} accessibilityRole="button" accessibilityHint={t('Opens this file')} disabled={!of} onPress={() => openFile(file)} delayLongPress={HOLD_MS} onLongPress={hold} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, maxWidth: '100%', paddingHorizontal: 13, paddingVertical: 9, borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card }}>
         <Icon name="FileText" size={20} color={colors.muted} />
         <View style={{ flexShrink: 1 }}>
            <Text prose numberOfLines={1} ellipsizeMode="middle" style={{ fontSize: 14, lineHeight: 20, color: colors.text }}>{filename}</Text>
            <Text prose style={[SMALL, { color: colors.muted }]}>{fileSize(size)}</Text>
         </View>
      </Pressable>
   );
}
function TaskCard({ issue, of }: { issue: IssueCard; of: string }) {
   const { identifier, accessible, title, status, assignee, dueDate } = issue;
   const { colors } = useColors();
   const held = useHeld(of);
   const hold = useHoldOn(of);
   return (
      <Pressable {...held} accessibilityRole="link" accessibilityHint={t('Opens this task in the browser')} disabled={!accessible} onPress={() => openTask(issue)} delayLongPress={HOLD_MS} onLongPress={hold} style={{ width: 260, maxWidth: '100%', gap: 4, paddingHorizontal: 13, paddingVertical: 10, borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card }}>
         <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            {status ? <View style={{ width: 8, height: 8, borderRadius: 999, backgroundColor: status.color }} /> : <Icon name="SquareKanban" size={14} color={colors.muted} />}
            <Text prose numberOfLines={1} style={[SMALL, { flex: 1, color: colors.muted }]}>{[identifier, status?.name].filter(Boolean).join(' · ')}</Text>
         </View>
         <Text prose numberOfLines={2} style={{ fontSize: 14, lineHeight: 20, fontWeight: accessible ? '600' : '400', color: accessible ? colors.text : colors.muted }}>{accessible ? title : t('You do not have access to this task.')}</Text>
         {!!(assignee || dueDate) && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 }}>
               {assignee && <Face name={assignee.name} size={20} />}
               <Text prose numberOfLines={1} style={[SMALL, { flex: 1, color: colors.muted }]}>{assignee?.name}</Text>
               {!!dueDate && <Text prose style={[SMALL, { color: colors.muted }]}>{t('Due {0}', dayMonth(dueDate))}</Text>}
            </View>
         )}
      </Pressable>
   );
}
