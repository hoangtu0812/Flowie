// The thread of one job in a PM's room (DTD-2431): what the bots said to each other, where the job stands step by step, and the button that holds it or
// lets it go on. What was said comes from Flowie Desktop 0.60.2 and newer; with an older one the chart and the button are still here.
// VI: Luồng của một việc trong phòng PM (DTD-2431): các bot đã nói gì với nhau, việc đang ở bước nào, và nút tạm dừng hoặc cho chạy tiếp. Phần đã nói cần
// VI: Flowie Desktop từ 0.60.2; với bản cũ hơn thì sơ đồ và nút vẫn có.
import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Animated, ScrollView, View } from 'react-native';
import { Bot, You } from './bot';
import { JobChanges } from './changes';
import { MERGE } from './flow.generated';
import { say, STEP_STATES } from './flows';
import { Markdown, Spans } from './markdown';
import { useBeat, useMayMove } from './motion';
import { Pressable } from './press';
import type { PhoneFlowState } from './protocol';
import { roomName } from './places';
import { botIn, botName, choosing, meetsOf, standingOf, timeOf, turnOf, whereOf, type BotAsk, type JobNow, type RoomNow } from './room';
import { AskCard, BotCard, Hint, Problem, PullLink, useAct, type Ended } from './room-cards';
import { openRoom, readRoom, saidKey, useStore } from './store';
import { cellOf, flowName, membersIn, shortOf, talksOf, type Pose } from './team-room.generated';
import { Smaller, Text } from './text';
import { STATE, useColors } from './theme';
import { Button, Chip, Icon, Segments, Skeleton, useBottom } from './ui';
import { t, w } from './words';

// Somebody is writing: three squares, each lit for a third of the time. VI: Có ai đó đang viết: ba ô vuông, mỗi ô sáng một phần ba thời gian.
export function Dots({ label }: { label: string }) {
   const beat = useBeat(900);
   const moves = useMayMove();
   const lit = (at: number) => {
      const [from, to] = [at / 3, (at + 1) / 3];
      const points = [[0, at ? 0.3 : 1], ...(at ? [[from - 0.001, 0.3], [from, 1]] : []), ...(at < 2 ? [[to - 0.001, 1], [to, 0.3]] : []), [1, at < 2 ? 0.3 : 1]];
      return beat.interpolate({ inputRange: points.map(([x]) => x), outputRange: points.map(([, y]) => y) });
   };
   return (
      <View accessible accessibilityLabel={label} style={{ flexDirection: 'row', gap: 4, paddingVertical: 9 }}>
         {[0, 1, 2].map((at) => <Animated.View key={at} style={{ width: 6, height: 6, borderRadius: 2 /* off the scale: a square of 6 */, backgroundColor: STATE.working, opacity: moves ? lit(at) : 1 }} />)}
      </View>
   );
}

// A long message begins with its first words. VI: Tin dài chỉ hiện phần đầu.
function Said({ text, tone }: { text: string; tone?: string }) {
   const { colors } = useColors();
   const [all, setAll] = useState(false);
   const short = shortOf(text);
   return (
      <View style={{ gap: 4 }}>
         {tone ? <Text prose selectable style={{ fontSize: 14, lineHeight: 20, color: tone }}><Spans text={all ? text : (short ?? text)} /></Text> : <Smaller value={14 / 16}><Markdown selectable text={all ? text : (short ?? text)} /></Smaller>}
         {short !== undefined && (
            <Pressable accessibilityRole="button" accessibilityState={{ expanded: all }} hitSlop={{ top: 8, bottom: 8 }} onPress={() => setAll(!all)} style={{ alignSelf: 'flex-start', minHeight: 28, justifyContent: 'center' }}>
               <Text style={{ fontSize: 13, lineHeight: 18, color: colors.link }}>{all ? t('Show less') : t('Show all')}</Text>
            </Pressable>
         )}
      </View>
   );
}
const Row = ({ bot, children }: { bot: ReactNode; children: ReactNode }) => (
   <View style={{ flexDirection: 'row', gap: 11 }}>
      {bot}
      <View style={{ flex: 1, gap: 2 }}>{children}</View>
   </View>
);

function TalkTab({ hostId, room, job }: { hostId: string; room: RoomNow; job: JobNow }) {
   const { colors } = useColors();
   const said = useStore((state) => state.threads[saidKey(hostId, room.desk, job.id)]);
   const online = useStore((state) => state.status[hostId] === 'online');
   if (said?.problem === 'old') return <Hint icon="Monitor">{t('What was said in a job needs Flowie Desktop 0.60.2 or newer on this computer. Everything else here works.')}</Hint>;
   if (!said) return online ? <Skeleton rows={3} /> : <Hint icon="WifiOff">{t('Not read yet. It comes when the computer is reached.')}</Hint>;
   // The kinds of the steps are Desktop's own, which the protocol keeps as plain words. VI: Loại bước là của chính Desktop, giao thức giữ dưới dạng chữ thường.
   const lines = said.lines as Parameters<typeof talksOf>[0];
   const steps = membersIn(lines);
   const nameOf = (id: string) => {
      const step = steps.find((one) => one.id === id);
      return step ? say(flowName(step)) : id;
   };
   const talks = talksOf(lines, flowName);
   const working = job.state === 'run' && !job.waits && job.now;
   const head = (who: string, to: string, at: number) => (
      <Text prose style={{ fontSize: 13, lineHeight: 18, color: colors.muted }}>
         <Text style={{ fontWeight: '600', color: colors.text }}>{who}</Text>
         {`${to && ` → ${to}`} · ${timeOf(at)}`}
      </Text>
   );
   return (
      <>
         {!!said.problem && <Problem text={said.problem} />}
         {!talks.length && !working && <Hint icon="Clock">{t('Nobody has worked on this yet.')}</Hint>}
         {talks.map((talk) => {
            if (talk.kind === 'line') return <Text key={talk.key} prose style={{ fontSize: 13, lineHeight: 18, color: talk.tone === 'ok' ? colors.added : colors.muted }}>{say(talk.words)}</Text>;
            const text = typeof talk.text === 'string' ? talk.text : say(talk.text);
            if (talk.kind === 'me') {
               return (
                  <Row key={talk.key} bot={<You size={26} />}>
                     {head(t('You'), talk.to ? nameOf(talk.to) : '', talk.at)}
                     {talk.quote && <Text prose style={{ fontSize: 13, lineHeight: 18, color: colors.muted }}>{say(talk.quote.words)}</Text>}
                     <Said text={text} />
                     {(talk.unsent || talk.phone !== undefined) && <Text prose style={{ fontSize: 13, lineHeight: 18, color: talk.unsent ? colors.attention : colors.muted }}>{talk.unsent ? t('Not delivered') : t('from the phone {0}', talk.phone)}</Text>}
                  </Row>
               );
            }
            return (
               <Row key={talk.key} bot={<Bot size={26} cell={cellOf(steps, talk.from, talk.tag ? 'bad' : 'talk')} />}>
                  {head(nameOf(talk.from), talk.to.map(nameOf).join(', '), talk.at)}
                  {talk.tag && <Text prose style={{ fontSize: 13, lineHeight: 18, fontWeight: '600', color: colors.attention }}>{say(talk.tag)}</Text>}
                  <Said text={text} tone={talk.tag && colors.attention} />
               </Row>
            );
         })}
         {working && (
            <Row bot={<Bot size={26} cell={botIn(room, working.role, 'work')} />}>
               <Text prose style={{ fontSize: 13, lineHeight: 18, fontWeight: '600', color: colors.text }}>{say(botName(room, working.role))}</Text>
               <Dots label={t('{0} is working', say(botName(room, working.role)))} />
            </Row>
         )}
      </>
   );
}

const STEP_WORDS: Partial<Record<PhoneFlowState, string>> = { done: w('done'), run: w('running'), ask: w('for you'), idle: w('not yet'), skip: w('left out') };
const POSES: Partial<Record<PhoneFlowState, Pose>> = { done: 'done', run: 'work', ask: 'ask', fail: 'bad', limit: 'bad' };
function ChartTab({ room, job }: { room: RoomNow; job: JobNow }) {
   const { colors } = useColors();
   const inks: Partial<Record<PhoneFlowState, string>> = { done: colors.added, run: colors.caution, ask: colors.attention, fail: colors.attention, limit: colors.attention };
   if (!job.steps.length) return <Hint icon="Clock">{t('It has not begun, so there is no chart yet.')}</Hint>;
   return (
      <View>
         {job.steps.map(({ id, role, kind, name, state }, at) => {
            // It goes on by itself, so it is not one for the person. VI: Nó tự đi tiếp, nên không phải bước chờ người dùng.
            const alone = job.asks.some(({ step, until }) => step === id && until);
            return (
            <View key={id} accessible style={{ flexDirection: 'row', gap: 13, paddingBottom: 22 }}>
               {at < job.steps.length - 1 && <View style={{ position: 'absolute', left: 14, top: 34, bottom: 3, width: 2, backgroundColor: state === 'done' ? colors.added : colors.border }} />}
               <View style={{ width: 30, alignItems: 'center' }}>{kind === 'gate' || id === MERGE ? <You /> : <Bot cell={botIn(room, role, (!alone && POSES[state]) || 'sleep')} off={state === 'idle' || state === 'skip'} />}</View>
               <View style={{ flex: 1 }}>
                  <Text prose style={{ fontSize: 16, lineHeight: 23, fontWeight: '500', color: colors.text }}>{id === MERGE ? t('You press Merge on the computer') : say(name)}</Text>
                  {state === 'run' && job.now?.step === id && <Text prose style={{ fontSize: 13, lineHeight: 18, color: colors.muted }}>{say(job.now.words)}</Text>}
               </View>
               <Text prose style={{ fontSize: 13, lineHeight: 23, color: (!alone && inks[state]) || colors.muted }}>{alone ? t('goes on by itself') : t(STEP_WORDS[state] ?? STEP_STATES[state])}</Text>
            </View>
            );
         })}
      </View>
   );
}

const TURNS = { pause: [w('Pause'), 'Pause', 'mobile.pauseJob'], on: [w('Go on'), undefined, 'mobile.resumeJob'], again: [w('Run again'), 'RotateCcw', 'mobile.resumeJob'] } as const;
function Turn({ hostId, desk, job, turn }: { hostId: string; desk: string; job: JobNow; turn: keyof typeof TURNS }) {
   const { busy, off, problem, act } = useAct(hostId);
   const [label, icon, method] = TURNS[turn];
   return (
      <View style={{ gap: 8, paddingHorizontal: 16, paddingVertical: 8 }}>
         <Problem text={problem} />
         <Button wide variant="secondary" icon={icon} label={t(label)} disabled={off} busy={!!busy} onPress={() => void act(turn, method, desk, job.id)} />
      </View>
   );
}

// The time, new every half minute, so the minutes of a job move while nothing else comes in. VI: Giờ hiện tại, đổi mỗi nửa phút, để số phút của một việc vẫn chạy khi không có gì mới tới.
export function useNow() {
   const [now, setNow] = useState(Date.now);
   useEffect(() => {
      const timer = setInterval(() => setNow(Date.now()), 30_000);
      return () => clearInterval(timer);
   }, []);
   return now;
}
function Where({ job }: { job: JobNow }) {
   const { colors } = useColors();
   const where = whereOf(job, useNow());
   return !!where && <Text prose style={{ fontSize: 13, lineHeight: 18, color: colors.muted }}>{say(where)}</Text>;
}

// What a job waits for the person with, for a thread that is a page of its own: the room with these cards is not in sight there.
// VI: Những thẻ mà việc đang chờ người dùng, dành cho luồng là một trang riêng: ở đó không nhìn thấy phòng có các thẻ này.
function Waiting({ hostId, room, job }: { hostId: string; room: RoomNow; job: JobNow }) {
   const project = useStore((state) => roomName(state.homes[hostId], room.desk));
   const [later, setLater] = useState<string[]>([]);
   const [ended, setEnded] = useState<{ ask: BotAsk; how: Ended }[]>([]);
   const waits = job.waits ?? [];
   // A command that was answered stays, with how. VI: Lệnh đã trả lời thì vẫn ở lại, kèm kết quả.
   const bots = [...ended.map(({ ask }) => ask).filter(({ approval }) => !waits.some((one) => one.approval.approvalId === approval.approvalId)), ...waits];
   const card = choosing(job)?.card;
   return (
      <>
         {job.asks.map((ask) => <AskCard key={ask.id} hostId={hostId} room={room} project={project} item={{ kind: 'ask', key: ask.id, job: job.id, ask, open: true }} later={later.includes(ask.id)} setLater={(on) => setLater((had) => (on ? [...had, ask.id] : had.filter((one) => one !== ask.id)))} />)}
         {bots.map((wait) => {
            const { approvalId } = wait.approval;
            return <BotCard key={approvalId} hostId={hostId} room={room} wait={wait} ended={ended.find(({ ask }) => ask.approval.approvalId === approvalId)?.how} end={(how) => setEnded((had) => [...had, { ask: wait, how }])} />;
         })}
         {!!card && <Button wide variant="primary" label={t('Answer in the room')} onPress={() => openRoom(hostId, room.desk, card)} />}
      </>
   );
}

// All of a thread under its header. `live` while it is looked at: then it is read on with every news of the computer. `to`: made anew by each press that
// asks for its changes. VI: Toàn bộ luồng bên dưới đầu trang của nó. `live` là đang được xem: khi đó nó được đọc tiếp mỗi khi máy tính có tin mới. `to`: được tạo
// VI: mới ở mỗi lần bấm muốn xem phần thay đổi.
export function Thread({ hostId, room, job, live, alone, to }: { hostId: string; room: RoomNow; job: JobNow; live: boolean; alone?: boolean; to?: { changes?: true } }) {
   const { colors } = useColors();
   const bottom = useBottom();
   const [tab, setTab] = useState<'talk' | 'chart' | 'changes'>(to?.changes ? 'changes' : 'talk');
   const online = useStore((state) => state.status[hostId] === 'online');
   const view = useStore((state) => state.homes[hostId]);
   useEffect(() => {
      if (live && online) void readRoom(hostId, room.desk, job.id);
   }, [live, online, view, hostId, room.desk, job.id]);
   const turn = turnOf(job);
   // The list is kept over both tabs, so a card in it keeps what it was doing; another tab begins at its top. VI: Danh sách dùng chung cho hai tab để thẻ trong đó giữ nguyên việc đang làm; chuyển tab thì bắt đầu từ đầu.
   const list = useRef<ComponentRef<typeof ScrollView>>(null);
   const show = (next: typeof tab) => {
      setTab(next);
      list.current?.scrollTo({ y: 0, animated: false });
   };
   useEffect(() => {
      if (to?.changes) show('changes');
   }, [to]);
   return (
      <View style={{ flex: 1, paddingBottom: bottom }}>
         <View style={{ gap: 4, paddingHorizontal: 16, paddingBottom: 10 }}>
            <Text prose style={{ fontSize: 14, lineHeight: 20, color: colors.muted }}>{job.task.title}</Text>
            <Where job={job} />
            {meetsOf(job).map((words) => <Text key={words.en} prose style={{ fontSize: 13, lineHeight: 18, color: colors.attention }}>{say(words)}</Text>)}
            {!!job.pull && <PullLink pull={job.pull} />}
         </View>
         <View accessibilityRole="tablist" style={{ marginHorizontal: 16, marginBottom: 10 }}>
            <Segments>
               <Chip selected={tab === 'talk'} onPress={() => show('talk')}>{t('Talk')}</Chip>
               <Chip selected={tab === 'chart'} onPress={() => show('chart')}>{t('Chart')}</Chip>
               {room.changes && !!job.steps.length && <Chip selected={tab === 'changes'} onPress={() => show('changes')}>{t('Changes')}</Chip>}
            </Segments>
         </View>
         <ScrollView ref={list} style={{ flex: 1 }} contentContainerStyle={{ gap: 16, paddingHorizontal: 16, paddingTop: 4, paddingBottom: 16 }}>
            {alone && <Waiting hostId={hostId} room={room} job={job} />}
            {tab === 'talk' ? <TalkTab hostId={hostId} room={room} job={job} /> : tab === 'chart' ? <ChartTab room={room} job={job} /> : <JobChanges hostId={hostId} desk={room.desk} job={job.id} moved={[...job.asks.map(({ commit }) => commit), ...job.steps.map(({ state }) => state)].join()} />}
         </ScrollView>
         {turn && <Turn key={turn} hostId={hostId} desk={room.desk} job={job} turn={turn} />}
      </View>
   );
}
export const jobTitle = (job: JobNow) => job.task.identifier ?? t('A job without a number');
export const jobAbout = (job: JobNow, room: RoomNow) => say(standingOf(job, room));
