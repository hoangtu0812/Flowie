// The room of a project's PM on a phone (DTD-2431), after the prototype the owner approved on 01/01/2027: the jobs, the talk with the cards to answer
// on, and the box to write in. Which line is drawn and which card is open is judged in room.ts, and what a phone may do is judged by the computer.
// Wide enough, the thread of a job stands at the right of the room, and wider still all jobs stand at its left.
// VI: Phòng PM của một dự án trên điện thoại (DTD-2431), theo bản mẫu chủ dự án duyệt ngày 01/01/2027: các việc, cuộc trò chuyện cùng các thẻ để trả lời,
// VI: và ô nhắn. Dòng nào được vẽ, thẻ nào còn mở là do room.ts xét, còn điện thoại được làm gì là do máy tính xét. Đủ rộng thì luồng của một việc đứng
// VI: bên phải phòng, rộng hơn nữa thì mọi việc đứng bên trái.
import { useContext, useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, ScrollView, useWindowDimensions, View } from 'react-native';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Bot, You } from './bot';
import { SendingMessages, useSending } from './chat-images';
import { say } from './flows';
import { leaveBox, useHardKeyboard } from './keyboard';
import { Jump, Markdown } from './markdown';
import { mayMove, SETTLE } from './motion';
import { mix, veil } from './palette';
import { roomName } from './places';
import { Pressable } from './press';
import { askOn, begunWith, botIn, botName, cardIn, cardInSight, cardOn, countsOf, dayWords, feedOf, inView, inWords, liveIn, linkJobs, modelWord, nameOfTask, needsYou, poseOf, resultOf, rightsOf, roleIn, roomOf, standingOf, stripOf, timeOf, typedYes, whereOf, withAnswer, type BotAsk, type JobNow, type RoomNow, type Shown } from './room';
import { AskCard, BotCard, ChoicesCard, Hint, PlanCard, ResultCard, TaskName, type Ended } from './room-cards';
import { Dots, jobAbout, jobTitle, Thread, useNow } from './room-job';
import type { PhonePlanShown } from './protocol';
import { back, changeDraft, EMPTY_DRAFT, getState, hostName, navigate, newOnce, readRoom, refresh, saidKey, sendMessage, useSide, useStore, type Route } from './store';
import { Text } from './text';
import { STATE, useColors } from './theme';
import { AGENT_NAMES, Button, Composer, Connection, Empty, Here, Icon, IconButton, Screen, Sheet, Skeleton, useTop, useTyping } from './ui';
import { t, w } from './words';

// The width of the page, not of the window: a split screen and a phone that folds change it. VI: Bề rộng của trang, không phải của cửa sổ: chia đôi màn hình và máy gập làm nó đổi.
const WIDE = 600;
const WIDEST = 1000;
const LINES = 60;
const FEED = 700;

// What the message that is on its way was a yes to, by the id it is sent with: sent again, it must say the very same. VI: Tin đang gửi là lời đồng ý cho kế hoạch nào, theo id gửi kèm: gửi lại thì phải nói đúng như vậy.
const shownWith = new Map<string, PhonePlanShown | undefined>();

const useFill = (share: number) => {
   const { colors } = useColors();
   return mix(colors.attention, colors.card, share);
};

/* ---- the jobs ---- VI: các việc */
function Pips({ job }: { job: JobNow }) {
   const { colors } = useColors();
   // A step that goes on by itself is not marked as one for the person. VI: Bước tự đi tiếp thì không mang màu của bước cần người dùng.
   const stands = needsYou(job) ? colors.attention : colors.muted;
   const inks: Partial<Record<JobNow['steps'][number]['state'], string>> = { done: colors.added, run: STATE.working, ask: stands, fail: colors.attention, limit: stands };
   return (
      <View accessible={false} importantForAccessibility="no-hide-descendants" style={{ flexDirection: 'row', flexShrink: 0, gap: 3, paddingRight: 6 }}>
         {job.steps.map(({ id, state }) => <View key={id} style={{ width: 10, height: 4, borderRadius: 999, backgroundColor: inks[state] ?? mix(colors.text, colors.subtle, 0.17) }} />)}
      </View>
   );
}
// `tall` in the column of a tablet, where the name of a job has two lines and its steps stand under it. VI: `tall` là ở cột của máy tính bảng, nơi tên việc có hai dòng và các bước nằm dưới.
function JobRow({ room, job, here, tall, open, answer }: { room: RoomNow; job: JobNow; here: boolean; tall?: boolean; open: () => void; answer: () => void }) {
   const { colors } = useColors();
   const waits = needsYou(job);
   const card = cardOn(job);
   const gate = askOn(job)?.why === 'gate';
   const need = useFill(0.11);
   const pose = waits ? 'ask' : job.state === 'run' && !job.asks.length ? 'work' : 'sleep';
   const now = useNow();
   const where = whereOf(job, now);
   return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 54, paddingLeft: tall ? 10 : 8, paddingRight: 6, paddingVertical: tall ? 10 : 0, borderRadius: 12, borderWidth: 2, borderColor: here ? colors.border : 'transparent', backgroundColor: waits ? need : here ? colors.card : undefined }}>
         <Pressable accessibilityRole="button" accessibilityState={{ selected: here }} accessibilityHint={t('Opens the thread of this job')} onPress={open} style={{ flex: 1, flexDirection: 'row', alignItems: tall ? 'flex-start' : 'center', gap: 10, minHeight: tall ? 44 : 50 }}>
            {gate ? <You size={30} /> : <Bot cell={botIn(room, roleIn(job), pose)} />}
            <View style={{ flex: 1 }}>
               <Text prose numberOfLines={tall ? 2 : 1} style={{ fontSize: 14, lineHeight: 20, fontWeight: '500', color: colors.text }}><TaskName task={job.task} /></Text>
               <Text prose numberOfLines={tall ? 4 : 2} style={{ fontSize: 13, lineHeight: 18, color: waits ? colors.attention : colors.muted }}>{[say(standingOf(job, room, now)), where && say(where)].filter(Boolean).join(' · ')}</Text>
            </View>
         </Pressable>
         {card ? (
            <Pressable accessibilityRole="button" accessibilityLabel={`${gate ? t('Look') : t('Answer')}, ${nameOfTask(job.task)}`} hitSlop={{ top: 4, bottom: 4 }} onPress={answer} style={{ minHeight: 40, justifyContent: 'center', borderRadius: 12, paddingHorizontal: 14, backgroundColor: colors.attention }}>
               <Text style={{ fontSize: 14, lineHeight: 21, fontWeight: '500', color: colors.page }}>{gate ? t('Look') : t('Answer')}</Text>
            </Pressable>
         ) : <View style={tall && { alignSelf: 'flex-start', paddingTop: 8 }}><Pips job={job} /></View>}
      </View>
   );
}

/* ---- the talk ---- VI: cuộc trò chuyện */
// A ring round a card a button led to, for a second and a half. VI: Vòng sáng quanh thẻ mà một nút vừa đưa tới, trong một giây rưỡi.
function Flash({ done }: { done: () => void }) {
   const { colors } = useColors();
   const [light] = useState(() => new Animated.Value(1));
   const [moves] = useState(mayMove);
   useEffect(() => {
      const end = setTimeout(done, 1500);
      if (moves) Animated.timing(light, { toValue: 0, delay: 900, duration: 600, easing: SETTLE, useNativeDriver: true }).start();
      return () => clearTimeout(end);
   }, []);
   return <Animated.View pointerEvents="none" style={{ position: 'absolute', inset: -3, borderWidth: 3, borderRadius: 19 /* off the scale: a ring 3 outside a card of 16 */, borderColor: moves ? veil(colors.attention, 0.45) : colors.attention, opacity: light }} />;
}
const JOB_WORDS = { began: w('{0} began'), waits: w('{0} is in the queue'), paused: w('{0} is paused'), on: w('{0} goes on'), done: w('{0} is done'), stopped: w('{0} was given up'), merged: w('{0} was merged') };
function Me({ text, files, by }: { text: string; files?: number; by?: string }) {
   const { colors } = useColors();
   const phone = by?.startsWith('phone: ') ? by.slice(7) : undefined;
   const about = [files && (files === 1 ? t('with 1 file') : t('with {0} files', files)), phone !== undefined && t('from the phone {0}', phone)].filter(Boolean).join(' · ');
   return (
      <View style={{ alignSelf: 'flex-end', maxWidth: '86%', borderRadius: 16, paddingHorizontal: 15, paddingVertical: 10, backgroundColor: colors.subtle }}>
         <Text prose selectable style={{ fontSize: 16, lineHeight: 23, color: colors.text }}>{text}</Text>
         {!!about && <Text prose style={{ fontSize: 13, lineHeight: 18, color: colors.muted }}>{about}</Text>}
      </View>
   );
}
function FromPm({ room, asks, children }: { room: RoomNow; asks?: boolean | 'work'; children: ReactNode }) {
   return (
      <View style={{ flexDirection: 'row', gap: 11 }}>
         <Bot size={26} cell={botIn(room, undefined, asks === 'work' ? 'work' : asks ? 'ask' : 'talk')} />
         <View style={{ flex: 1, paddingTop: 1 }}>{children}</View>
      </View>
   );
}

// The place of a card is told while it is drawn, and forgotten with it. VI: Chỗ của thẻ được báo trong lúc nó được vẽ, và bị quên khi thẻ mất.
type Spot = { y: number; height: number };
function Entry({ id, spots, placed, lit, dark, children }: { id?: string; spots: Map<string, Spot>; placed: (id: string) => void; lit: boolean; dark: () => void; children: ReactNode }) {
   useEffect(() => () => void (id && spots.delete(id)), [id]);
   return (
      <View
         onLayout={({ nativeEvent: { layout } }) => {
            if (!id) return;
            spots.set(id, { y: layout.y, height: layout.height });
            placed(id);
         }}
      >
         {children}
         {lit && <Flash done={dark} />}
      </View>
   );
}

/* ---- what stands over the box ---- VI: những gì đứng trên ô nhắn */
function Bar({ icon, children }: { icon: 'WifiOff' | 'Clock' | 'CircleAlert'; children: string }) {
   const { colors } = useColors();
   const fill = useFill(0.11);
   return (
      <View accessible accessibilityLiveRegion="polite" style={{ flexDirection: 'row', gap: 10, width: '100%', maxWidth: FEED, alignSelf: 'center', marginBottom: 8, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 12, backgroundColor: fill }}>
         <Icon name={icon} color={colors.attention} />
         <Text prose style={{ flex: 1, fontSize: 14, lineHeight: 20, color: colors.text }}>{children}</Text>
      </View>
   );
}

const ASKS = [w('Which task comes first?'), w('What is the team doing now?'), w('Find out why a page is slow')];
function Hello({ room, project, off, tell }: { room: RoomNow; project: string; off: boolean; tell: (text: string) => void }) {
   const { colors } = useColors();
   return (
      <View style={{ flexGrow: 1, justifyContent: 'center', alignItems: 'center', gap: 8 }}>
         <Bot size={72} cell={botIn(room, undefined, 'talk')} />
         <Text prose accessibilityRole="header" style={{ fontSize: 21 /* off the scale: the greeting of an empty room */, lineHeight: 28, fontWeight: '600', textAlign: 'center', color: colors.text }}>{t('What do you need in {0}?', project)}</Text>
         <Text prose style={{ maxWidth: 420, fontSize: 16, lineHeight: 23, textAlign: 'center', color: colors.muted }}>{t('Write to the PM as to a person. It plans, hands out the work and reports here. Nobody changes code before you agree.')}</Text>
         <View style={{ width: '100%', maxWidth: 420, gap: 8, marginTop: 12 }}>
            {ASKS.map((words) => (
               <Pressable key={words} accessibilityRole="button" accessibilityState={{ disabled: off }} disabled={off} onPress={() => tell(t(words))} style={{ minHeight: 46, justifyContent: 'center', borderRadius: 12, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 14, paddingVertical: 12, opacity: off ? 0.5 : 1 }}>
                  <Text prose style={{ fontSize: 15 /* off the scale: as the prototype has it */, lineHeight: 21, color: colors.text }}>{t(words)}</Text>
               </Pressable>
            ))}
         </View>
      </View>
   );
}

function TeamSheet({ room, project, open, close }: { room: RoomNow; project: string; open: boolean; close: () => void }) {
   const { colors } = useColors();
   const small = { fontSize: 13, lineHeight: 18 } as const;
   return (
      <Sheet title={t('The team of {0}', project)} open={open} close={close}>
         <View style={{ gap: 14, paddingHorizontal: 16, paddingBottom: 6 }}>
            <View style={{ gap: 4 }}>
               {[{ ...room.pm, id: undefined, model: room.pm.model ?? room.pm.runs }, ...room.team].map((role) => {
                  const { id, agent, model } = role;
                  const jobs = id ? liveIn(room).filter((job) => job.state !== 'queue' && roleIn(job) === id) : [];
                  const rights = !('access' in role) ? t('Talks with you, hands out work. Reads only, writes no code.') : role.kind === 'dep' ? t('Runs only after you let the deploy go') : role.asks ? t('asks before each command') : rightsOf(role);
                  return (
                     <View key={id ?? 'pm'} accessible style={{ flexDirection: 'row', alignItems: 'center', gap: 11, minHeight: 56, paddingVertical: 6 }}>
                        <Bot cell={botIn(room, id, jobs.length ? 'work' : 'wait')} />
                        <View style={{ flex: 1 }}>
                           <Text prose style={{ fontSize: 16, lineHeight: 22, fontWeight: '500', color: colors.text }}>{say(botName(room, id))}</Text>
                           <Text prose style={[small, { color: colors.muted }]}>{[agent && (AGENT_NAMES[agent] ?? agent), modelWord(model), rights && rights.charAt(0).toUpperCase() + rights.slice(1)].filter(Boolean).join(' · ')}</Text>
                           {!!jobs.length && <Text prose style={[small, { color: colors.attention }]}>{jobs.map(({ task }) => nameOfTask(task)).join(', ')}</Text>}
                        </View>
                     </View>
                  );
               })}
            </View>
            <Hint icon="Monitor">{t('Agents, models and access of each bot are changed on the computer.')}</Hint>
            <Button wide variant="secondary" label={t('Close')} onPress={close} />
         </View>
      </Sheet>
   );
}

// The room itself: header, jobs, talk and box. `at` is the job whose thread is open beside it, and `listed` leaves the jobs to the column at the left.
// VI: Chính căn phòng: đầu trang, các việc, cuộc trò chuyện và ô nhắn. `at` là việc có luồng đang mở bên cạnh, và `listed` để các việc cho cột bên trái.
function Room({ hostId, room, card, at, listed, open, toCard }: { hostId: string; room: RoomNow; card?: string; at?: string; listed: boolean; open: (job: string, changes?: true) => void; toCard: { current?: (card?: string) => void } }) {
   const { colors } = useColors();
   const { desk } = room;
   const key = saidKey(hostId, desk);
   const box = `pm:${desk}`;
   const view = useStore((state) => state.homes[hostId]);
   const said = useStore((state) => state.rooms[key]);
   const online = useStore((state) => state.status[hostId] === 'online');
   const host = useStore((state) => state.hosts.find(({ id }) => id === hostId));
   const draft = useStore((state) => state.drafts[`${hostId}:${box}`]) ?? EMPTY_DRAFT;
   const project = roomName(view, desk);
   const low = useSide();
   const typing = useTyping();
   const [all, setAll] = useState(false);
   const [team, setTeam] = useState(false);
   const [answering, setAnswering] = useState(false);
   const hard = useHardKeyboard();
   // Android keeps the caret in the box when Back puts the keyboard away. VI: Android vẫn giữ con trỏ trong ô khi nút Back cất bàn phím.
   useEffect(() => {
      if (answering && low && !typing) leaveBox();
   }, [typing]);
   const [later, setLater] = useState<string[]>([]);
   const [ended, setEnded] = useState<{ ask: BotAsk; how: Ended; at: number }[]>([]);
   const [most, setMost] = useState(LINES);
   const [lit, setLit] = useState<string>();
   const lines = said?.lines;
   const feed = useMemo(() => {
      const items = feedOf(room, lines ?? []);
      // A command that was answered stays where it was answered, with how. VI: Lệnh đã trả lời thì ở lại đúng chỗ đã trả lời, kèm kết quả.
      for (const { ask, at: when } of ended) {
         if (items.some((item) => cardIn(item) === ask.approval.approvalId)) continue;
         const next = items.findIndex((item) => item.kind === 'bot' || ('at' in item && !!item.at && item.at > when));
         items.splice(next < 0 ? items.length : next, 0, { key: `bot ${ask.approval.approvalId}`, kind: 'bot', ask });
      }
      return items;
   }, [room, lines, ended]);
   const last = lines?.findLast((line) => line.kind === 'say');
   const sending = useSending(hostId, box, last?.kind === 'say' ? { id: String(last.n), text: last.text } : undefined);

   // Where the list is and what of it is seen. It stays at its end until the person scrolls up. VI: Danh sách đang ở đâu và đang thấy phần nào. Nó ở cuối cho tới khi người dùng cuộn lên.
   const list = useRef<ComponentRef<typeof ScrollView>>(null);
   const [spots] = useState(() => new Map<string, Spot>());
   const now = useRef({ top: 0, tall: 0, full: 0, atEnd: true });
   const [away, setAway] = useState(false);
   const frame = useRef(0);
   const want = useRef(card);
   // The native view leaves the call out while its lines are not laid out yet, so it is asked again until it reports the end, as in a chat.
   // VI: Khung cuộn gốc bỏ qua lệnh khi các dòng chưa dàn xong, nên gọi lại tới khi nó báo đã ở cuối, như trong chat.
   const toEnd = (tries = 30) => {
      cancelAnimationFrame(frame.current);
      const { top, tall, full, atEnd } = now.current;
      if (!atEnd || want.current) return;
      list.current?.scrollToEnd({ animated: false });
      if (tries && full - top - tall > 1) frame.current = requestAnimationFrame(() => toEnd(tries - 1));
   };
   const lead = (id: string) => {
      const spot = spots.get(id);
      if (!spot || !now.current.tall) return;
      now.current.atEnd = false;
      setAway(true);
      list.current?.scrollTo({ y: Math.max(0, spot.y + spot.height / 2 - now.current.tall / 2), animated: mayMove() && !!want.current === false });
      setLit(id);
   };
   // The lines above it may still be on their way, and move it as they come. VI: Các dòng phía trên có thể còn đang tới, và đẩy thẻ đi khi chúng tới.
   const placed = (id: string) => {
      if (want.current !== id) return;
      lead(id);
      if (said || !online) want.current = undefined;
   };
   toCard.current = (id) => {
      if (!id) return;
      setLater((had) => had.filter((one) => one !== id));
      const index = feed.findIndex((item) => cardIn(item) === id);
      if (index < 0) return;
      if (spots.has(id)) return lead(id);
      want.current = id;
      setMost((had) => Math.max(had, feed.length - index + 5));
   };
   // A card to lead to may be older than the lines drawn. VI: Thẻ cần đưa tới có thể cũ hơn những dòng đang được vẽ.
   useEffect(() => {
      if (want.current && !spots.has(want.current)) toCard.current?.(want.current);
   }, [feed]);
   const inSight = (id: string) => {
      const spot = spots.get(id);
      return !!spot && inView(spot, now.current);
   };

   const begun = useRef<PhonePlanShown>(undefined);
   const write = (text: string) => {
      begun.current = begunWith(draft.text, getState().drafts[`${hostId}:${box}`]?.text ?? '', begun.current, () => cardInSight(room, inSight));
      changeDraft(hostId, box, () => ({ text }));
   };
   // Words from a card are an answer to its question. With `begun` gone they name no plan, even when they say "go ahead"; only words typed into an emptied box may again.
   // VI: Chữ lấy từ thẻ là câu trả lời cho câu hỏi của thẻ. Không còn `begun` thì chúng không nêu kế hoạch nào, kể cả khi ghi "làm đi"; chỉ chữ gõ vào ô đã xoá hết mới lại nêu được.
   const choose = (options: string[], answer: string) => {
      begun.current = undefined;
      changeDraft(hostId, box, ({ text }) => ({ text: withAnswer(text, options, answer) }));
      AccessibilityInfo.announceForAccessibility(t('In the message box: {0}', answer));
   };
   const tell = (text: string, once = newOnce(), shown?: PhonePlanShown) => {
      now.current.atEnd = true;
      shownWith.set(once, shown);
      void sendMessage(hostId, box, last && String(last.n), { text, images: [], once }, 'mobile.tellPm', desk, text, shown).then(() => refresh(hostId, 0));
   };
   const send = () => {
      const text = draft.text.trim();
      if (!text || !online) return;
      const shown = draft.once && shownWith.has(draft.once) ? shownWith.get(draft.once) : typedYes(room, begun.current, inSight);
      begun.current = undefined;
      changeDraft(hostId, box, () => EMPTY_DRAFT);
      tell(text, draft.once, shown);
   };
   const jump = (to: string) => {
      const job = to.startsWith('#job:') && room.jobs.find(({ task }) => task.identifier === to.slice(5));
      if (job) open(job.id);
      return !!job || to.startsWith('#job:');
   };

   const { pm } = room;
   const strip = stripOf(room, all, typing, low ? 1 : undefined);
   const shown = feed.slice(-most);
   const draw = (item: Shown, index: number) => {
      switch (item.kind) {
         case 'day':
            return <Text prose style={{ fontSize: 13, lineHeight: 18, textAlign: 'center', color: colors.muted }}>{dayWords(item.at)}</Text>;
         case 'me':
            return <Me text={item.line.text} files={item.line.files} by={item.line.by} />;
         case 'pm': {
            const next = shown[index + 1];
            return <FromPm room={room} asks={!!next && !!cardIn(next) && !(next.kind === 'ask' && next.ask.until)}><Markdown selectable text={linkJobs(item.text, room.jobs)} /></FromPm>;
         }
         case 'note':
            return <View style={{ flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 7 }}><Icon name="Clock" size={16} color={colors.muted} /><Text prose style={{ flexShrink: 1, fontSize: 13, lineHeight: 18, color: colors.muted }}>{say(item.words)}</Text></View>;
         case 'job': {
            const done = resultOf(room, item.line);
            if (done) return <ResultCard job={done} changes={room.changes} open={(changes) => open(done.id, changes)} />;
            return (
               <Pressable accessibilityRole="button" accessibilityHint={t('Opens the thread of this job')} hitSlop={{ top: 12, bottom: 12 }} onPress={() => open(item.line.job)}>
                  <Hint icon={item.line.what === 'merged' ? 'GitMerge' : item.line.what === 'paused' ? 'Pause' : item.line.what === 'waits' ? 'Clock' : 'Check'}>{t(JOB_WORDS[item.line.what], nameOfTask(item.line.task))}</Hint>
               </Pressable>
            );
         }
         case 'plan':
            return <PlanCard hostId={hostId} room={room} item={item} open={open} />;
         case 'ask':
            return <AskCard hostId={hostId} room={room} project={project} item={item} open={open} later={later.includes(item.ask.id)} setLater={(on) => setLater((had) => (on ? [...had, item.ask.id] : had.filter((one) => one !== item.ask.id)))} />;
         case 'choices':
            return <ChoicesCard hostId={hostId} room={room} item={item} off={!online} open={open} choose={(answer) => choose(item.line.options, answer)} answering={setAnswering} />;
         case 'bot': {
            const { approvalId } = item.ask.approval;
            return <BotCard hostId={hostId} room={room} wait={item.ask} open={open} ended={ended.find(({ ask }) => ask.approval.approvalId === approvalId)?.how} end={(how) => setEnded((had) => [...had, { ask: item.ask, how, at: Date.now() }])} />;
         }
      }
   };
   const empty = !feed.length && !sending.length && pm.state !== 'work';
   return (
      <Screen
         page
         lead={<Bot cell={botIn(room, undefined, poseOf(room, !online))} />}
         subtitle={say(countsOf(room))}
         right={<IconButton name="Users" size={22} label={t('Team')} onPress={() => setTeam(true)} />}
         // A phone on its side has room for one box over its keyboard: the one typed in. VI: Điện thoại nằm ngang chỉ đủ chỗ cho một ô phía trên bàn phím: ô đang gõ.
         footer={!(low && answering && !hard) &&
            <View style={{ paddingHorizontal: 12, paddingBottom: low ? 4 : 8 }}>
               {!online && !!said?.at && <Bar icon="WifiOff">{t('“{0}” is not reached. This is how it was at {1}. The app connects again by itself.', hostName(host), timeOf(said.at))}</Bar>}
               {online && pm.state === 'limit' && <Bar icon="Clock">{pm.resetsAt ? t('The PM is out of usage until {0}, then answers by itself. The other bots go on. To give the PM another agent, use the computer.', timeOf(pm.resetsAt)) : t('The PM is out of usage. The other bots go on. To give the PM another agent, use the computer.')}</Bar>}
               {online && pm.state === 'failed' && <Bar icon="CircleAlert">{t('The PM’s last turn failed. Running jobs go on. Write again to have it try once more.')}</Bar>}
               {online && !!said?.problem && <Bar icon="CircleAlert">{t('The talk could not be read: {0}', said.problem)}</Bar>}
               <View style={{ width: '100%', maxWidth: FEED, alignSelf: 'center' }}>
                  <Composer row off={!online} label={t('Write to {0}', say(inWords(botName(room))))} placeholder={online ? t('Write to {0}', say(inWords(botName(room)))) : t('Nothing can be sent now')} value={draft.text} onChange={write} send={send} ready={online && !!draft.text.trim()} />
               </View>
            </View>
         }
      >
         {!online && !said?.at && <Connection hostId={hostId} />}
         {!listed && !!strip.jobs.length && !(low && typing) && (
            <View style={{ flexShrink: 0, alignSelf: 'center', width: '100%', maxWidth: FEED + 40, paddingHorizontal: 12, paddingBottom: 4 }}>
               <View style={{ gap: 2, padding: 4, borderRadius: 16, backgroundColor: colors.subtle }}>
                  {/* Many jobs opened out scroll, so the talk keeps its room. VI: Mở ra nhiều việc thì chúng cuộn được, để cuộc trò chuyện vẫn còn chỗ. */}
                  <ScrollView style={{ maxHeight: low ? 120 : 330 }} contentContainerStyle={{ gap: 2 }}>
                     {strip.jobs.map((job) => <JobRow key={job.id} room={room} job={job} here={at === job.id} open={() => open(job.id)} answer={() => toCard.current?.(cardOn(job))} />)}
                     {!!strip.rest.length && (
                        <Pressable accessibilityRole="button" onPress={() => setAll(true)} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, paddingHorizontal: 10 }}>
                           <Icon name="ChevronDown" size={16} color={colors.muted} />
                           <Text prose style={{ fontSize: 14, lineHeight: 20, color: colors.muted }}>{strip.rest.every(({ state }) => state === 'queue') ? t('{0} waiting', strip.rest.length) : t('{0} more', strip.rest.length)}</Text>
                        </Pressable>
                     )}
                  </ScrollView>
               </View>
            </View>
         )}
         <Jump.Provider value={jump}>
            <ScrollView
               ref={list}
               accessibilityLabel={t('The talk with the PM')}
               keyboardShouldPersistTaps="handled"
               maintainVisibleContentPosition={away ? { minIndexForVisible: 0 } : undefined}
               scrollEventThrottle={32}
               onLayout={({ nativeEvent }) => {
                  now.current.tall = nativeEvent.layout.height;
                  toEnd();
               }}
               onContentSizeChange={(_across, height) => {
                  now.current.full = height;
                  toEnd();
               }}
               onScrollBeginDrag={() => cancelAnimationFrame(frame.current)}
               onScroll={({ nativeEvent: { contentOffset, contentSize, layoutMeasurement } }) => {
                  // Only moving up leaves the end, as in a chat: a card that grows, or the keyboard, must not. VI: Chỉ khi cuộn lên mới rời cuối, như trong chat: thẻ dài thêm hay bàn phím mở thì không.
                  const up = contentOffset.y < now.current.top;
                  Object.assign(now.current, { top: contentOffset.y, tall: layoutMeasurement.height, full: contentSize.height });
                  if (contentOffset.y + layoutMeasurement.height >= contentSize.height - 40) now.current.atEnd = true;
                  else if (up) now.current.atEnd = false;
                  setAway(!now.current.atEnd);
                  if (contentOffset.y < 200 && feed.length > most) setMost(most + LINES);
               }}
               style={{ flex: 1 }}
               contentContainerStyle={{ flexGrow: 1, justifyContent: 'flex-end', gap: 16, width: '100%', maxWidth: FEED + 32, alignSelf: 'center', paddingHorizontal: 16, paddingTop: 6, paddingBottom: 14 }}
            >
               {empty ? (said || !online ? <Hello room={room} project={project} off={!online} tell={tell} /> : <Skeleton rows={3} />) : (
                  shown.map((item, index) => {
                     const id = cardIn(item);
                     return <Entry key={item.key} id={id} spots={spots} placed={placed} lit={!!id && lit === id} dark={() => setLit(undefined)}>{draw(item, index)}</Entry>;
                  })
               )}
               <SendingMessages messages={sending} />
               {pm.state === 'work' && <FromPm room={room} asks="work"><Dots label={t('{0} is answering', say(botName(room)))} /></FromPm>}
            </ScrollView>
         </Jump.Provider>
         <TeamSheet room={room} project={project} open={team} close={() => setTeam(false)} />
      </Screen>
   );
}

export function RoomPage({ hostId, desk, job: first, card, changes }: Omit<Extract<Route, { name: 'room' }>, 'name'>) {
   const { colors } = useColors();
   const insets = useSafeAreaInsets();
   const here = useContext(Here);
   const { below } = here;
   const window = useWindowDimensions();
   const [measured, setMeasured] = useState<number>();
   const width = measured ?? window.width;
   const view = useStore((state) => state.homes[hostId]);
   const online = useStore((state) => state.status[hostId] === 'online');
   const front = useTop();
   const [side, setSide] = useState<{ job?: string; changes?: true }>({ job: first, changes });
   const beside = side.job;
   const toCard = useRef<(card?: string) => void>(undefined);
   const room = roomOf(view, desk);
   const jobs = useRef<JobNow[]>([]);
   if (room) jobs.current = room.jobs;
   const key = room?.desk;
   useEffect(() => {
      if (front && online) refresh(hostId, 0);
   }, [front, online, hostId]);
   useEffect(() => {
      if (front && online && key) void readRoom(hostId, key);
   }, [front, online, view, hostId, key]);

   const measure = { onLayout: ({ nativeEvent }: { nativeEvent: { layout: { width: number } } }) => setMeasured(nativeEvent.layout.width) };
   if (!room) {
      return (
         <View style={{ flex: 1 }} {...measure}>
            <Screen>
               <Connection hostId={hostId} />
               {view ? <Empty title={t('This project has no room for its PM')}>{t('The room needs Flowie Desktop 0.60.0 or newer on this computer.')}</Empty> : <Skeleton />}
            </Screen>
         </View>
      );
   }
   const wide = width >= WIDE;
   const thread = (wide ? beside : first) && room.jobs.find(({ id }) => id === (wide ? beside : first));
   // Not so wide, the thread is a page of its own over the room. VI: Khi không đủ rộng, luồng là một trang riêng nằm trên phòng.
   if (!wide && first) {
      return (
         <View style={{ flex: 1 }} {...measure}>
            <Screen page subtitle={thread ? jobAbout(thread, room) : undefined}>
               {thread ? <Thread hostId={hostId} room={room} job={thread} live={front} alone to={side} /> : <Empty title={t('This job is gone')}>{t('The computer no longer keeps it.')}</Empty>}
            </Screen>
         </View>
      );
   }
   const open = (job: string, changes?: true) => (wide ? setSide({ job, changes }) : navigate({ name: 'room', hostId, desk, job, changes }));
   const close = () => (first && below?.name === 'room' ? back() : setSide({}));
   const live = liveIn(room);
   const listed = width >= WIDEST && !!live.length;
   return (
      <View style={{ flex: 1, flexDirection: 'row', backgroundColor: colors.page }} {...measure}>
         {listed && (
            <View style={{ width: 340 + insets.left, paddingLeft: insets.left, paddingTop: insets.top, borderRightWidth: 1, borderColor: colors.border, backgroundColor: colors.bg }}>
               <ScrollView contentContainerStyle={{ gap: 4, paddingHorizontal: 8, paddingBottom: insets.bottom + 8 }}>
                  <Text prose accessibilityRole="header" style={{ fontSize: 13, lineHeight: 18, fontWeight: '500', paddingHorizontal: 10, paddingTop: 12, paddingBottom: 6, color: colors.muted }}>{t('Jobs')}</Text>
                  {live.map((job) => <JobRow key={job.id} tall room={room} job={job} here={beside === job.id} open={() => open(job.id)} answer={() => toCard.current?.(cardOn(job))} />)}
               </ScrollView>
            </View>
         )}
         <SafeAreaInsetsContext.Provider value={{ ...insets, left: listed ? 0 : insets.left, right: thread ? 0 : insets.right }}>
            <View style={{ flex: 1 }}>
               {/* With the thread beside it the header is still that of the room. VI: Khi luồng đứng bên cạnh thì đầu trang vẫn là của phòng. */}
               <Here.Provider value={{ ...here, route: { name: 'room', hostId, desk } }}>
                  <Room hostId={hostId} room={room} card={card} at={wide ? beside : undefined} listed={listed} open={open} toCard={toCard} />
               </Here.Provider>
            </View>
         </SafeAreaInsetsContext.Provider>
         {/* Beside the jobs, the thread leaves the talk as much as it takes: an iPad upright is just wide enough for all three. VI: Khi có cột việc, luồng chừa cho cuộc trò chuyện phần bằng nó: iPad dựng đứng chỉ vừa đủ rộng cho cả ba. */}
         {thread && (
            <View style={{ width: Math.min(420, listed ? (width - 340) / 2 : width * 0.46) + insets.right, paddingRight: insets.right, paddingTop: insets.top, borderLeftWidth: 1, borderColor: colors.border, backgroundColor: colors.page }}>
               <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 56, paddingLeft: 16, paddingRight: 8, paddingBottom: 4 }}>
                  <View accessible accessibilityRole="header" style={{ flex: 1 }}>
                     <Text prose numberOfLines={1} style={{ fontSize: 17, lineHeight: 22, fontWeight: '600', color: colors.text }}>{jobTitle(thread)}</Text>
                     <Text prose numberOfLines={1} style={{ fontSize: 13, lineHeight: 18, color: colors.muted }}>{jobAbout(thread, room)}</Text>
                  </View>
                  <IconButton name="X" size={22} label={t('Close')} onPress={close} />
               </View>
               <Thread key={thread.id} hostId={hostId} room={room} job={thread} live={front} to={side} />
            </View>
         )}
      </View>
   );
}
