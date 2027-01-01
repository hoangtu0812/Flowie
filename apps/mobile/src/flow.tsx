// The flow of a project on the phone (DTD-2284): its runs, the chart of the chosen one, and what the person has to decide. A step opens a sheet
// with what it does and its session. Letting a deploy go is asked twice, and every answer carries the commit it was shown with: the computer
// takes it for that commit only.
// VI: Quy trình của một dự án trên điện thoại (DTD-2284): các lần chạy, sơ đồ của lần đang chọn, và điều người dùng phải quyết định. Chạm một bước
// VI: thì mở bảng có việc nó làm và phiên của nó. Cho deploy đi thì được hỏi hai lần, và mọi câu trả lời mang theo commit đã hiện: máy tính chỉ nhận
// VI: cho đúng commit đó.
import { useContext, useEffect, useRef, useState } from 'react';
import { ScrollView, useWindowDimensions, View } from 'react-native';
import { Problem, useWords, Words } from './crew';
import type { Flow } from './flow.generated';
import { FlowChart, StepChip, StepGlyph, useStepInk } from './flow-chart';
import { FlowSetup } from './flow-setup';
import { asksAgain, barred, callsYou, busyOf, doing, isBroken, nowOf, runsAt, say, STEP_STATES, taskFrom, taskName } from './flows';
import { buzz } from './haptics';
import { LostAnswer } from './link';
import { Markdown } from './markdown';
import { Covered } from './motion';
import { mix } from './palette';
import { DESK, matches, onePerProject, placeName, problemText } from './places';
import { Pressable } from './press';
import type { PhoneFlowAsk, PhoneFlowRun, PhoneFlowStep, PhoneTask, PhoneTasks } from './protocol';
import { StopSheet } from './room-cards';
import { call, callOnce, newOnce, refresh, reload, show, toast, useSide, useStore } from './store';
import { ListRow } from './tab-row';
import { Text } from './text';
import { MONO, useColors } from './theme';
import { AGENT_NAMES, AgentIcon, Button, Chip, Connection, Empty, Icon, IconButton, NeedsButton, PickRow, Screen, Section, Segments, Sheet, SheetRow, Skeleton, useBottom, useCalm, usePull } from './ui';
import { language, t } from './words';

const openChat = (hostId: string, worktreeId: string, chatId: string) => show({ name: 'session', hostId, worktreeId, tabId: chatId });
const short = (commit?: string) => commit?.slice(0, 7) ?? '';

export function FlowPage({ hostId, worktreeId, runId }: { hostId: string; worktreeId: string; runId?: string }) {
   const { colors } = useColors();
   const view = useStore((state) => state.homes[hostId]);
   const pull = usePull(() => reload(hostId));
   const [chosen, setChosen] = useState(runId);
   const [picked, setPicked] = useState<string>();
   const [giving, setGiving] = useState(false);
   const [setsUp, setSetsUp] = useState(false);
   const [ended, setEnded] = useState(false);
   const side = useSide();
   const covered = useContext(Covered);
   // Why the last answer was not taken. It outlives its question, as code that moved brings a new one. VI: Vì sao câu trả lời vừa rồi không được nhận. Nó ở lại lâu hơn câu hỏi, vì code đổi thì có câu hỏi mới.
   const [problem, setProblem] = useState('');
   const runs = runsAt(view?.flows?.runs ?? [], worktreeId);
   const run = runs.find(({ id }) => id === chosen) ?? runs[0];
   const ask = run?.asks[0];
   const now = run && busyOf(run);
   const tree = view?.worktrees.find(({ id }) => id === (run?.worktreeId ?? worktreeId));
   // The lead's step names no agent: it is the one of the chat that leads. VI: Bước của trưởng nhóm không ghi agent: đó là agent của chat đang dẫn.
   const leader = run?.steps.find(({ kind }) => kind === 'in')?.agent ?? view?.worktrees.flatMap(({ tabs }) => tabs).find(({ chatId }) => !!chatId && chatId === run?.lead)?.agent;
   const drawn = run && { ...run, steps: run.steps.map((one) => (one.kind === 'in' ? { ...one, agent: leader } : one)) };
   const step = drawn?.steps.find(({ id }) => id === picked);
   // Those that ended stand behind a button, so the chart stays in sight. VI: Những lần đã kết thúc nằm sau một nút, để sơ đồ vẫn trong tầm mắt.
   const listed = runs.filter((one) => ended || !one.endedAt || one === run);
   const past = runs.filter((one) => one.endedAt && one !== run).length;
   const give = () => setGiving(true);
   const modes = (
      <View style={{ paddingHorizontal: 12, paddingBottom: 10 }}>
         <Segments>
            <Chip selected={!setsUp} onPress={() => setSetsUp(false)}>{t('Watch')}</Chip>
            <Chip selected={setsUp} onPress={() => setSetsUp(true)}>{t('Set up')}</Chip>
         </Segments>
      </View>
   );
   const pills = run && now && (
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, flexShrink: 0 }} contentContainerStyle={{ gap: 7, paddingHorizontal: 12, paddingBottom: 10 }}>
         <Pill here icon={<Icon name="Workflow" size={16} color={colors.text} />} label={t('Flow')} />
         {!run.waiting && <Pill icon={leader ? <AgentIcon agent={leader} size={16} /> : <Icon name="MessageSquare" size={16} color={colors.muted} />} label={t('Lead')} press={() => openChat(hostId, run.worktreeId, run.lead)} />}
         {now.kind !== 'in' && <Pill icon={now.agent ? <AgentIcon agent={now.agent} size={16} /> : <StepChip step={now} size={16} />} label={say(now.name)} press={() => (setSetsUp(false), setPicked(now.id))} />}
      </ScrollView>
   );
   if (setsUp && view?.flows) return <FlowSetup hostId={hostId} worktreeId={worktreeId} pills={pills} modes={modes} />;
   return (
      <Screen
         lead={<Icon name="Workflow" size={22} color={colors.text} />}
         subtitle={tree && placeName(tree)}
         right={<>{ask && <IconButton name="Plus" label={t('Give a task')} onPress={give} />}<NeedsButton /></>}
         footer={
            !view?.flows ? undefined
            : run && ask ? <Question key={ask.id} hostId={hostId} run={run} ask={ask} problem={problem} setProblem={setProblem} />
            : <View style={{ padding: 14, paddingBottom: 6 }}><Button wide variant="secondary" icon="Plus" label={t('Give a task')} onPress={give} /></View>
         }
      >
         <Connection hostId={hostId} />
         {!side && pills}
         {view?.flows && modes}
         {/* What moves rests under a sheet, so typing there stays light. VI: Thứ đang chuyển động đứng yên khi có bảng che, để gõ chữ ở đó vẫn nhẹ. */}
         <Covered.Provider value={covered || !!step || giving}>
            <ScrollView refreshControl={pull} contentContainerStyle={{ gap: 8, paddingHorizontal: 12, paddingBottom: 16 }}>
               {runs.length > 1 ? (
                  <View style={{ padding: 4, borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card }}>
                     {listed.map((one) => <RunRow key={one.id} run={one} here={one === run} press={() => (setProblem(''), setChosen(one.id))} />)}
                     {!!past && <Button small variant="ghost" icon={ended ? 'ChevronUp' : 'ChevronDown'} label={ended ? t('Hide those that ended') : t('{0} that ended', past)} onPress={() => setEnded(!ended)} />}
                  </View>
               ) : run && (
                  <Text accessibilityRole="header" style={{ paddingHorizontal: 4, fontSize: 14, lineHeight: 20, color: colors.text }}>
                     {!!run.task.identifier && <Text style={{ color: colors.muted }}>{`${run.task.identifier}  `}</Text>}
                     {run.task.title}
                  </Text>
               )}
               {run ? (
                  <>
                     {/* It keeps its own margins. VI: Nó tự chừa lề của mình. */}
                     <View style={{ marginHorizontal: -12 }}><FlowChart key={run.id} run={drawn!} press={({ id }) => setPicked(id)} /></View>
                     {(!!run.endedAt || run.waiting) && <Text accessibilityLiveRegion="polite" style={{ textAlign: 'center', fontSize: 14, lineHeight: 20, color: run.state === 'done' ? colors.added : colors.muted }}>{nowOf(run)}</Text>}
                  </>
               ) : !view ? (
                  <Skeleton rows={4} />
               ) : view.flows ? (
                  <Empty title={t('No task runs through a flow yet')}>{t('Give one: a lead writes the briefs, agents write and review the code, and you approve before anything is deployed.')}</Empty>
               ) : (
                  <Empty title={t('Update Flowie Desktop on this computer')}>{t('The Flowie Desktop there has no flows yet.')}</Empty>
               )}
            </ScrollView>
         </Covered.Provider>
         {run && <StepSheet hostId={hostId} run={run} step={step} close={() => setPicked(undefined)} />}
         {view?.flows && <GiveSheet hostId={hostId} worktreeId={run?.worktreeId ?? worktreeId} open={giving} close={() => setGiving(false)} given={setChosen} />}
      </Screen>
   );
}

function Pill({ icon, label, here, press }: { icon: React.ReactNode; label: string; here?: boolean; press?: () => void }) {
   const { colors } = useColors();
   return (
      <Pressable
         accessibilityRole="button"
         accessibilityState={{ selected: !!here }}
         disabled={!press}
         onPress={press}
         hitSlop={{ top: 4, bottom: 4 }}
         style={{ flexDirection: 'row', alignItems: 'center', gap: 7, minHeight: 38, maxWidth: 220, paddingHorizontal: 13, borderRadius: 12, borderWidth: 1.5, borderColor: here ? colors.muted : 'transparent', backgroundColor: here ? colors.card : colors.subtle }}
      >
         {icon}
         <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 13, lineHeight: 18, color: here ? colors.text : colors.muted }}>{label}</Text>
      </Pressable>
   );
}

function RunRow({ run, here, press }: { run: PhoneFlowRun; here: boolean; press: () => void }) {
   const { colors } = useColors();
   return (
      <ListRow
         here={here}
         icon={<View style={{ width: 32, height: 32, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.subtle }}><StepGlyph state={run.waiting ? 'idle' : isBroken(run) ? 'fail' : run.state === 'ask' ? (callsYou(run) ? 'ask' : 'limit') : run.state === 'stopped' ? 'skip' : run.state} size={16} /></View>}
         title={taskName(run)}
         about={nowOf(run)}
         attention={callsYou(run)}
         right={here && <Icon name="Check" size={18} color={colors.text} />}
         onPress={press}
      />
   );
}

// What the person decides, under the chart. Only a second press on the sheet lets a deploy go. An answer lost on the way is sent again as
// the same one, so two presses never become two approvals. VI: Điều người dùng quyết định, nằm dưới sơ đồ. Chỉ lần bấm thứ hai trong bảng mới cho
// VI: deploy đi. Câu trả lời bị mất giữa đường thì gửi lại vẫn là chính nó, nên hai lần bấm không bao giờ thành hai lần duyệt.
function Question({ hostId, run, ask, problem, setProblem }: { hostId: string; run: PhoneFlowRun; ask: PhoneFlowAsk; problem: string; setProblem: (problem: string) => void }) {
   const { colors } = useColors();
   const online = useStore((state) => state.status[hostId] === 'online');
   const deploy = useStore((state) => state.homes[hostId]?.flows?.deploy);
   const calm = useCalm(ask.id);
   const bottom = useBottom();
   const { height } = useWindowDimensions();
   const side = useSide();
   const [busy, setBusy] = useState('');
   const [reading, setReading] = useState(false);
   const [sure, setSure] = useState<string>();
   const [stopping, setStopping] = useState(false);
   const sent = useRef<{ option: string; once: string }>(undefined);
   const answer = async (option: string) => {
      buzz();
      setBusy(option);
      setProblem('');
      if (sent.current?.option !== option) sent.current = { option, once: newOnce() };
      try {
         await callOnce(hostId, sent.current.once, 'mobile.answerFlow', run.id, ask.id, option, ask.commit);
         // The question is off the list with the next view; till then nothing here can be pressed again. VI: Câu hỏi rời danh sách ở lần cập nhật kế tiếp; tới lúc đó không bấm lại được gì ở đây.
         toast(t('Sent: {0}', say(ask.options.find(({ id }) => id === option)!.label)));
      } catch (cause) {
         if (cause instanceof LostAnswer) setProblem(t('The connection dropped, so it is not known whether this arrived. Press again: it counts once.'));
         else {
            sent.current = undefined;
            setProblem(problemText(cause));
         }
         setBusy('');
      }
      refresh(hostId, 0);
   };
   const press = (option: string) => {
      if (option === 'stop') return setStopping(true);
      if (!asksAgain(ask, option)) return void answer(option);
      setSure(option);
      setReading(true);
   };
   const warnings = ask.facts.filter(({ ok }) => !ok);
   const about = [run.branch, short(ask.commit)].filter(Boolean).join(' · ');
   const more = !!ask.said || ask.facts.length > warnings.length;
   const off = !!busy || !online;
   // A little lighter than the question's own ground. VI: Sáng hơn nền của câu hỏi một chút.
   const plain = { flexGrow: 1, flexBasis: side ? '45%' : 'auto' } as const;
   const tone = ask.until ? colors.muted : colors.attention;
   const quiet = mix(colors.text, mix(tone, colors.card, 0.11), 0.08);
   const notHere = barred(ask, 'yes', deploy) && <Text prose accessibilityLiveRegion="polite" style={{ width: '100%', fontSize: 13, lineHeight: 18, color: colors.text }}>{t('Approve this deploy on the computer. It does not let phones approve one.')}</Text>;
   const tell = !!problem && <Text accessibilityLiveRegion="polite" style={{ fontSize: 13, lineHeight: 18, color: colors.error }}>{problem}</Text>;
   return (
      // At the lower edge over its whole width, and never taller than leaves some of the chart in view: its words scroll, its answers stay. On a
      // phone on its side the two stand beside each other. VI: Nằm sát mép dưới, rộng hết màn, và không cao tới mức che hết sơ đồ: chữ thì cuộn, các
      // VI: câu trả lời luôn thấy. Khi điện thoại nằm ngang, hai phần đứng cạnh nhau.
      <View {...calm} style={{ flexDirection: side ? 'row' : 'column', gap: side ? 14 : 10, maxHeight: height * (side ? 0.5 : 0.62), marginBottom: -bottom, padding: 14, paddingBottom: 14 + bottom, borderTopWidth: 1.5, borderColor: tone, backgroundColor: colors.card }}>
         <View pointerEvents="none" style={{ position: 'absolute', inset: 0, backgroundColor: tone, opacity: 0.11 }} />
         <ScrollView style={{ flexGrow: side ? 1 : 0, flexShrink: 1, flexBasis: side ? 0 : 'auto' }} contentContainerStyle={{ gap: 8 }}>
            <View accessible accessibilityLiveRegion="polite">
               <Text style={{ fontSize: 16, lineHeight: 22, fontWeight: '600', color: colors.text }}>{say(ask.title)}</Text>
            </View>
            {/* With the words and not with the answers, which must all stay in view with very large letters too. VI: Nằm cùng phần chữ chứ không cùng các câu trả lời, vì các câu trả lời phải luôn thấy đủ, kể cả với chữ rất to. */}
            {notHere}
            {/* What was not good enough comes before the words, so it is seen without a scroll. VI: Điều chưa đạt đứng trước lời dẫn, để thấy được mà không phải cuộn. */}
            {warnings.map(({ words }) => <Fact key={words.en} ok={false} text={say(words)} />)}
            <Text prose style={{ fontSize: 14, lineHeight: 20, color: colors.muted }}>{say(ask.text)}</Text>
            {!!about && <Text numberOfLines={1} ellipsizeMode="middle" style={{ fontFamily: MONO, fontSize: 13, lineHeight: 18, color: colors.muted }}>{about}</Text>}
            {more && <Button variant="ghost" label={t('Read more before you decide')} onPress={() => (setSure(undefined), setReading(true))} />}
            {run.asks.length > 1 && <Text style={{ textAlign: 'center', fontSize: 13, lineHeight: 18, color: colors.muted }}>{t('{0} more after this one', run.asks.length - 1)}</Text>}
         </ScrollView>
         {/* Very large letters make even the answers scroll before they leave the screen. VI: Chữ rất to thì chính các câu trả lời cũng cuộn được, thay vì ra khỏi màn hình. */}
         <ScrollView style={{ flexGrow: side ? 1 : 0, flexShrink: side ? 1 : 0, flexBasis: side ? 0 : 'auto', maxHeight: side ? undefined : height * 0.42 }} contentContainerStyle={{ flexDirection: side ? 'row' : 'column', flexWrap: side ? 'wrap' : 'nowrap', gap: 8 }}>
            {!reading && !stopping && tell}
            {ask.options.filter(({ id }) => !barred(ask, id, deploy)).map(({ id, label, main }) => (
               <Button key={id} wide variant={main ? 'primary' : 'outline'} style={[plain, !main && { backgroundColor: quiet, borderColor: quiet }]} label={say(label)} disabled={off} busy={busy === id && !reading} onPress={() => press(id)} />
            ))}
         </ScrollView>
         <Sheet
            title={say(ask.title)}
            open={reading}
            close={() => setReading(false)}
            footer={
               sure && (
                  <View style={{ gap: 8, padding: 16, paddingBottom: 4 }}>
                     {tell}
                     {barred(ask, sure, deploy) && notHere}
                     <Button wide variant="primary" icon="Rocket" label={say(ask.options.find(({ id }) => id === sure)!.label)} disabled={off || barred(ask, sure, deploy)} busy={!!busy} onPress={() => void answer(sure)} />
                     <Text prose style={{ textAlign: 'center', fontSize: 13, lineHeight: 18, color: colors.muted }}>{t('This approval is written down: who, when, from which device and for which commit.')}</Text>
                  </View>
               )
            }
         >
            <View style={{ gap: 12, paddingHorizontal: 16, paddingBottom: 6 }}>
               <Text prose style={{ fontSize: 14, lineHeight: 21, color: colors.text }}>{say(ask.text)}</Text>
               <View style={{ gap: 2, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 12, backgroundColor: colors.subtle }}>
                  <Text style={{ fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.text }}>{taskName(run)}</Text>
                  {!!about && <Text selectable style={{ fontFamily: MONO, fontSize: 13, lineHeight: 19, color: colors.muted }}>{about}</Text>}
               </View>
               {!!ask.deploy && !!ask.facts.length && <Section>{t('Before the deploy')}</Section>}
               {ask.facts.map(({ ok, words }) => <Fact key={words.en} ok={ok} text={say(words)} />)}
               {!!ask.said && (
                  <View>
                     <Section>{t('What the agent wrote')}</Section>
                     <Markdown selectable text={ask.said} />
                  </View>
               )}
            </View>
         </Sheet>
         <StopSheet name={taskName(run)} branch={run.branch} open={stopping} close={() => setStopping(false)} off={off} busy={busy === 'stop'} problem={problem} stop={() => void answer('stop')} />
      </View>
   );
}

function Fact({ ok, text }: { ok: boolean; text: string }) {
   const { colors } = useColors();
   return (
      <View accessible style={{ flexDirection: 'row', gap: 8 }}>
         <View style={{ paddingTop: 2 }}><Icon name={ok ? 'Check' : 'CircleAlert'} size={16} color={ok ? colors.added : colors.attention} /></View>
         <Text prose style={{ flex: 1, fontSize: 14, lineHeight: 20, color: colors.text }}>{text}</Text>
      </View>
   );
}

// One step: who does it, how it stands, what it is for and what it said last. A worker at work can be written to from here, and the lead for
// as long as the run goes on. VI: Một bước: ai làm, tình trạng ra sao, để làm gì và vừa nói gì. Worker đang làm thì nhắn được ngay từ đây, còn trưởng
// VI: nhóm thì nhắn được chừng nào lần chạy chưa kết thúc.
function StepSheet({ hostId, run, step, close }: { hostId: string; run: PhoneFlowRun; step?: PhoneFlowStep; close: () => void }) {
   const { colors } = useColors();
   const ink = useStepInk();
   const view = useStore((state) => state.homes[hostId]);
   const words = useWords(hostId, close);
   // Kept while the sheet goes away. VI: Được giữ trong lúc bảng đang khép lại.
   const last = useRef(step);
   last.current = step ?? last.current;
   const one = last.current;
   if (!one) return null;
   const leads = one.kind === 'in';
   const { chatId, worktreeId = run.worktreeId } = leads ? { chatId: run.lead } : one;
   const said = view?.worktrees.flatMap(({ tabs }) => tabs).find((tab) => !!chatId && tab.chatId === chatId)?.last;
   const who = one.kind === 'gate' ? t('Only you can press this') : [AGENT_NAMES[one.agent ?? ''], one.model].filter(Boolean).join(' · ');
   return (
      <Sheet title={say(one.name)} open={!!step} close={close}>
         <View style={{ gap: 10, paddingHorizontal: 16, paddingBottom: 6 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
               {!!one.agent && <AgentIcon agent={one.agent} size={16} />}
               <Text style={{ flexShrink: 1, fontSize: 14, lineHeight: 20, color: colors.muted }}>{who}</Text>
               <StepGlyph state={one.state} />
               <Text style={{ fontSize: 14, lineHeight: 20, color: ink(one.state) }}>{t(STEP_STATES[one.state])}</Text>
            </View>
            {!!one.note && <Text prose style={{ fontSize: 14, lineHeight: 21, color: colors.text }}>{doing(one)}</Text>}
            {!!said && said !== (one.note && say(one.note)) && <Text prose numberOfLines={8} style={{ fontSize: 14, lineHeight: 21, color: colors.text }}>{said}</Text>}
            {!!one.what && <Text prose style={{ fontSize: 14, lineHeight: 21, color: colors.muted }}>{t('Its part: {0}', one.what)}</Text>}
            {!!chatId && !run.endedAt && (leads || (one.state === 'run' && view?.crew)) && (
               <>
                  <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
                     <Words label={t('Write to {0}', say(one.name))} text={words.text} write={words.write} />
                     <IconButton
                        name="ArrowUp"
                        label={t('Send')}
                        primary
                        round
                        disabled={words.busy || !words.text.trim()}
                        onPress={() => {
                           buzz();
                           void (leads ? words.run('chat.message', chatId, words.text.trim()) : words.run('mobile.tellWorker', run.lead, chatId, words.text.trim()));
                        }}
                     />
                  </View>
                  <Problem text={words.problem} />
               </>
            )}
         </View>
         {!!chatId && (
            <SheetRow
               icon={<Icon name="MessageSquare" color={colors.text} />}
               label={t('Open its session')}
               onPress={() => {
                  close();
                  openChat(hostId, worktreeId, chatId);
               }}
            />
         )}
      </Sheet>
   );
}

// Gives a task to a saved flow of the project. The words may name a task of Flowie; those of the project that match are offered while typing.
// VI: Giao một task cho một quy trình đã lưu của dự án. Chữ gõ có thể nêu mã task của Flowie; các task của dự án khớp với chữ được gợi ý khi gõ.
const MOST_TASKS = 5;
function GiveSheet({ hostId, worktreeId, open, close, given }: { hostId: string; worktreeId: string; open: boolean; close: () => void; given: (runId: string) => void }) {
   const { colors } = useColors();
   const view = useStore((state) => state.homes[hostId]);
   const online = useStore((state) => state.status[hostId] === 'online');
   const [text, setText] = useState('');
   const [project, setProject] = useState<string>();
   const [saved, setSaved] = useState<{ place: string; flows: Flow[]; rev: number }>();
   const [tasks, setTasks] = useState<PhoneTask[]>([]);
   const [way, setWay] = useState<number>();
   const [fresh, setFresh] = useState(true);
   const [choosing, setChoosing] = useState<'project' | 'flow'>();
   const [busy, setBusy] = useState(false);
   const [problem, setProblem] = useState('');
   const once = useRef('');
   const projects = onePerProject(view);
   const place = worktreeId === DESK ? (project ?? projects[0]?.id ?? '') : worktreeId;
   const tree = view?.worktrees.find(({ id }) => id === place) ?? projects.find(({ id }) => id === place);
   const change = <T,>(set: (value: T) => void) => (value: T) => {
      once.current = '';
      setProblem('');
      set(value);
   };
   useEffect(() => {
      if (!open || !online || !place) return;
      let mine = true;
      call<{ flows: Flow[]; rev: number }>(hostId, 'mobile.flows', place, language()).then(
         (now) => {
            if (!mine) return;
            setSaved({ place, ...now });
            setWay(undefined);
         },
         (cause) => mine && setProblem(problemText(cause))
      );
      if (view?.tasks) call<PhoneTasks>(hostId, 'mobile.tasks', place, false).then(({ columns }) => mine && setTasks(columns.filter(({ category }) => category !== 'COMPLETED' && category !== 'CANCELED').flatMap(({ tasks: all }) => all)), () => {});
      return () => {
         mine = false;
      };
   }, [open, online, hostId, place]);
   const flows = saved?.place === place ? saved.flows : [];
   const at = way ?? Math.max(0, flows.findIndex(({ main }) => main));
   const task = taskFrom(text);
   const offered = tasks.filter(({ id, title }) => (task.identifier ? id !== task.identifier && matches(text, id, title) : matches(text, id, title))).slice(0, MOST_TASKS);
   const start = async () => {
      buzz();
      setBusy(true);
      setProblem('');
      try {
         const run = await callOnce<{ runId: string; waiting?: true }>(hostId, (once.current ||= newOnce()), 'mobile.startFlow', place, { flow: at, rev: saved!.rev, task, fresh, lang: language() });
         once.current = '';
         setText('');
         given(run.runId);
         if (run.waiting) toast(t('It waits in the queue of this desk.'));
         refresh(hostId, 0);
         close();
      } catch (cause) {
         if (!(cause instanceof LostAnswer)) once.current = '';
         setProblem(cause instanceof LostAnswer ? t('The connection dropped, so it is not known whether this arrived. Press again: it counts once.') : problemText(cause));
      }
      setBusy(false);
   };
   return (
      <Sheet
         title={choosing === 'project' ? t('Project') : choosing ? t('Flow') : t('Give a task')}
         open={open}
         close={() => (choosing ? setChoosing(undefined) : close())}
         left={choosing && <IconButton name="ChevronLeft" label={t('Back')} onPress={() => setChoosing(undefined)} />}
         footer={
            !choosing && (
               <View style={{ gap: 8, padding: 16, paddingBottom: 4 }}>
                  <Problem text={problem} />
                  <Button wide variant="primary" label={t('Give it')} busy={busy} disabled={!online || !flows[at] || !(task.title || task.identifier)} onPress={() => void start()} />
               </View>
            )
         }
      >
         {choosing === 'project' ? (
            projects.map(({ id, repo }) => <SheetRow key={id} icon={<Icon name="Folder" color={colors.muted} />} label={repo} checked={id === place} onPress={() => (change(setProject)(id), setChoosing(undefined))} />)
         ) : choosing ? (
            flows.map(({ name, use }, index) => <SheetRow key={index} icon={<Icon name="Workflow" color={colors.muted} />} label={name} about={use} checked={index === at} onPress={() => (change(setWay)(index), setChoosing(undefined))} />)
         ) : (
            <>
               <View style={{ gap: 10, paddingHorizontal: 16 }}>
                  <Words tall label={t('What is to be done, or a task such as FL-12')} text={text} write={change(setText)} />
               </View>
               {offered.map(({ id, title }) => <SheetRow key={id} icon={<Icon name="CircleDot" color={colors.muted} />} label={title} about={id} onPress={() => change(setText)(`${id}: ${title}`)} />)}
               <View style={{ paddingHorizontal: 10 }}>
                  {worktreeId === DESK && tree && <PickRow label={t('Project')} value={tree.repo} onPress={() => setChoosing('project')} />}
                  {flows[at] ? <PickRow label={t('Flow')} value={flows[at].name} onPress={() => setChoosing('flow')} /> : !problem && <Skeleton rows={1} />}
               </View>
               <SheetRow icon={<Icon name="GitBranch" color={colors.muted} />} label={t('In a new worktree')} about={tree && t('Split off {0}', placeName(tree))} checked={fresh} onPress={() => change(setFresh)(true)} />
               <SheetRow icon={<Icon name="FolderGit2" color={colors.muted} />} label={t('In this worktree')} about={tree && placeName(tree)} checked={!fresh} onPress={() => change(setFresh)(false)} />
               <Text prose style={{ paddingHorizontal: 16, paddingTop: 4, fontSize: 13, lineHeight: 18, color: colors.muted }}>{t('No step has more access than the lead. The deploy step never starts before you press.')}</Text>
            </>
         )}
      </Sheet>
   );
}
