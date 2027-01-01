// The cards of a PM's room on a phone (DTD-2431): a plan, a question, a command of a bot, a merge and a deploy. What may be pressed here is also
// what the computer takes from a phone: merging and the way bots run commands stay with the computer, and it lets a deploy go only where it says so.
// VI: Các thẻ trong phòng PM trên điện thoại (DTD-2431): kế hoạch, câu hỏi, lệnh của bot, gộp và deploy. Những gì bấm được ở đây cũng đúng là những gì máy
// VI: tính nhận từ điện thoại: gộp và cách bot chạy lệnh vẫn ở máy tính, và deploy chỉ đi khi máy tính cho phép.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, View } from 'react-native';
import { Bot, You } from './bot';
import { useWords } from './crew';
import { asksAgain, barred, say } from './flows';
import { MERGE } from './flow.generated';
import { buzz } from './haptics';
import { LostAnswer } from './link';
import { openLink } from './links';
import { Markdown } from './markdown';
import { mix } from './palette';
import { askTitle, isCommand, isCut, isWhole, problemText } from './places';
import { Pressable } from './press';
import { CLOSED, type PhonePlan } from './protocol';
import { UNREVIEWED, against, answersOf, botName, chatOf, nameOfTask, rightsOf, tookWords, unreviewed, yesTo, type BotAsk, type Item, type JobNow, type RoomNow } from './room';
import { call, callOnce, newOnce, openPlace, refresh, toast, useStore } from './store';
import { cellOf, type Member } from './team-room.generated';
import { Text } from './text';
import { MONO, useColors } from './theme';
import { AGENT_NAMES, AnswerInput, Button, Disclosure, Icon, Sheet, useCalm, type IconName } from './ui';
import { many, t } from './words';

// Sends what a button asks for. An answer lost on the way is sent again as the same one, so two presses never count twice.
// VI: Gửi điều mà một nút yêu cầu. Câu trả lời bị mất giữa đường thì gửi lại vẫn là chính nó, nên bấm hai lần không bao giờ tính hai lần.
export function useAct(hostId: string) {
   const online = useStore((state) => state.status[hostId] === 'online');
   const [busy, setBusy] = useState('');
   const [problem, setProblem] = useState('');
   const sent = useRef<{ what: string; once: string }>(undefined);
   const act = async (what: string, method: string, ...args: unknown[]) => {
      buzz();
      setBusy(what);
      setProblem('');
      if (sent.current?.what !== what) sent.current = { what, once: newOnce() };
      try {
         // A request in a chat is known by its own id. VI: Yêu cầu trong chat đã có id riêng.
         await (method === 'chat.answer' ? call(hostId, method, ...args) : callOnce(hostId, sent.current.once, method, ...args));
         refresh(hostId, 0);
         return true;
      } catch (cause) {
         setBusy('');
         refresh(hostId, 0);
         if ((cause as Error).message === CLOSED) toast(t('This request was already answered or has ended.'));
         else if (cause instanceof LostAnswer) setProblem(t('The connection dropped, so it is not known whether this arrived. Press again: it counts once.'));
         else {
            sent.current = undefined;
            setProblem(problemText(cause));
         }
         return false;
      }
   };
   return { busy, off: !!busy || !online, problem, act };
}
export function Problem({ text }: { text: string }) {
   const { colors } = useColors();
   return !!text && <Text prose accessibilityLiveRegion="polite" style={{ fontSize: 13, lineHeight: 18, color: colors.error }}>{text}</Text>;
}
export function Hint({ icon, children }: { icon: IconName; children: ReactNode }) {
   const { colors } = useColors();
   return (
      <View style={{ flexDirection: 'row', gap: 8 }}>
         <View style={{ paddingTop: 1 }}><Icon name={icon} size={16} color={colors.muted} /></View>
         <Text prose style={{ flex: 1, fontSize: 13, lineHeight: 18, color: colors.muted }}>{children}</Text>
      </View>
   );
}
export function Code({ children }: { children: ReactNode }) {
   return <Text style={{ fontFamily: MONO }}>{children}</Text>;
}
// A task by its number and its name. VI: Một task, gồm mã và tên.
export function TaskName({ task: { identifier, title } }: Pick<JobNow, 'task'>) {
   const { colors } = useColors();
   return (
      <>
         {!!identifier && <Text style={{ fontFamily: MONO, fontWeight: '400', color: colors.muted }}>{`${identifier} `}</Text>}
         {title}
      </>
   );
}
export function PullLink({ pull }: { pull: NonNullable<JobNow['pull']> }) {
   const { colors } = useColors();
   return (
      <Pressable accessibilityRole="link" hitSlop={{ top: 8, bottom: 8 }} onPress={() => openLink(pull.url)} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 28 }}>
         <Icon name="GitPullRequest" size={16} color={colors.link} />
         <Text style={{ fontSize: 14, lineHeight: 20, color: colors.link }}>{`Pull request #${pull.number}`}</Text>
      </Pressable>
   );
}
// The job a card is about; a press opens its thread. Inside that thread there is nothing to open. VI: Việc mà thẻ nói tới; bấm vào thì mở luồng của nó. Khi đã ở trong luồng đó thì không có gì để mở.
function OfJob({ job, open }: { job?: JobNow; open?: (job: string) => void }) {
   const { colors } = useColors();
   return (
      !!job && !!open && (
         <Pressable accessibilityRole="button" accessibilityHint={t('Opens the thread of this job')} hitSlop={{ top: 12, bottom: 8 }} onPress={() => open(job.id)} style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
            <Text prose numberOfLines={1} style={{ flexShrink: 1, fontSize: 13, lineHeight: 18, color: colors.muted }}><TaskName task={job.task} /></Text>
            <Icon name="ChevronRight" size={16} color={colors.muted} />
         </Pressable>
      )
   );
}
// `asks` for a card that waits for the person about a job. VI: `asks` dành cho thẻ đang chờ người dùng về một việc.
function Card({ asks, label, calm, children }: { asks?: boolean; label: string; calm?: object; children: ReactNode }) {
   const { colors } = useColors();
   return (
      <View {...calm} accessibilityLabel={label} style={{ gap: 11, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: asks ? mix(colors.attention, colors.page, 0.5) : colors.border, backgroundColor: asks ? mix(colors.attention, colors.card, 0.06) : colors.card }}>
         {children}
      </View>
   );
}
function Title({ children }: { children: ReactNode }) {
   const { colors } = useColors();
   return <Text prose accessibilityRole="header" style={{ fontSize: 16, lineHeight: 22, fontWeight: '600', color: colors.text }}>{children}</Text>;
}
function Words({ children }: { children: ReactNode }) {
   const { colors } = useColors();
   return <Text prose style={{ fontSize: 14, lineHeight: 20, color: colors.text }}>{children}</Text>;
}
// What was there before, and that it changed. VI: Trước đó ghi gì, và là phần đã đổi.
function Changed({ was, gone }: { was?: string; gone?: boolean }) {
   const { colors } = useColors();
   return (
      <Text prose style={{ fontSize: 13, lineHeight: 18, color: colors.muted }}>
         <Text style={{ fontWeight: '600', color: colors.caution }}>{gone ? t('taken out') : t('just changed')}</Text>
         {!!was && <>{' · '}<Text style={{ textDecorationLine: 'line-through' }}>{was}</Text></>}
      </Text>
   );
}
const SeeChanges = ({ press }: { press: () => void }) => <Button wide variant="secondary" icon="FileDiff" label={t('See the changes')} onPress={press} />;
// Two answers in a row; very large letters put them one under the other. VI: Hai câu trả lời trên một hàng; chữ rất to thì chúng xếp chồng lên nhau.
const Pair = ({ children }: { children: ReactNode }) => <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{children}</View>;
const FILLS = { flexGrow: 1, flexShrink: 1, flexBasis: 150 } as const;

// The words of the prototype; the same English is said another way elsewhere in the app. VI: Chữ theo bản mẫu; cùng câu tiếng Anh này ở chỗ khác trong app được dịch khác.
const NO_PLAN = { vi: 'Thôi', en: 'Drop it' };
const NO_DEPLOY = { vi: 'Thôi', en: 'Cancel' };

export function PlanCard({ hostId, room, item, open }: { hostId: string; room: RoomNow; item: Extract<Item, { kind: 'plan' }>; open: (job: string) => void }) {
   const { colors } = useColors();
   const { busy, off, problem, act } = useAct(hostId);
   const plan = item.plan as PhonePlan;
   const calm = useCalm(`${plan.id} ${plan.rev}`);
   const name = nameOfTask(plan.task);
   const first = room.jobs.find(({ id }) => id === plan.after);
   const drop = (style?: object) => <Button wide variant="secondary" label={say(NO_PLAN)} disabled={off} busy={busy === 'drop'} onPress={() => void act('drop', 'mobile.dropPlan', room.desk, plan.id)} style={style} />;
   // What is new is told as on the computer, while the plan is open. VI: Phần mới được chỉ ra như trên máy tính, khi kế hoạch còn mở.
   const before = item.open ? plan.before : undefined;
   const folder = item.open ? room.folder : undefined;
   // A plan that no longer holds is a line; its words are above. VI: Kế hoạch không còn hiệu lực chỉ còn một dòng; lời của nó nằm ở trên.
   if (!item.open && item.how !== 'agreed' && item.how !== 'dropped') return <Hint icon="Undo2">{t('This plan for {0} no longer holds, as it changed.', name)}</Hint>;
   return (
      <Card label={t('The plan for {0}', name)} calm={calm}>
         <Text prose numberOfLines={1} style={{ fontSize: 13, lineHeight: 18, color: colors.muted }}><TaskName task={plan.task} /></Text>
         <Title>{plan.goal}</Title>
         {!!before && before.goal !== plan.goal && <Changed was={before.goal} />}
         {!!plan.todo?.length && (
            <View style={{ gap: 4 }}>
               {against(plan.todo, before && (before.todo ?? [])).map(({ text, was, fresh }, at) => (
                  <View key={at} accessible style={{ flexDirection: 'row', gap: 8 }}>
                     <Words>•</Words>
                     <View style={{ flex: 1 }}>
                        {!!text && <Words>{text}</Words>}
                        {fresh && <Changed was={was} gone={!text} />}
                     </View>
                  </View>
               ))}
            </View>
         )}
         {unreviewed(plan) && <Text style={{ fontSize: 13, color: colors.attention }}>{say(UNREVIEWED)}</Text>}
         {(!!plan.mind?.length || !!folder) && (
            <View style={{ gap: 6, padding: 11, borderRadius: 12, backgroundColor: mix(colors.attention, colors.card, 0.07) }}>
               <Text prose style={{ fontSize: 13, lineHeight: 18, fontWeight: '600', color: colors.text }}>{t('Mind this')}</Text>
               {against(plan.mind ?? [], before && (before.mind ?? [])).filter(({ text }) => text).map(({ text, fresh }, at) => (
                  <View key={at} accessible style={{ flexDirection: 'row', gap: 8 }}>
                     <View style={{ paddingTop: 2 }}><Icon name="CircleAlert" size={16} color={colors.attention} /></View>
                     <View style={{ flex: 1 }}>
                        <Words>{text}</Words>
                        {fresh && <Changed />}
                     </View>
                  </View>
               ))}
               {!!folder && <Hint icon="GitBranch">{folder.behind ? t('The plan was made from your own folder, at least {0} behind {1}. The bots work on the newest {1}.', many(folder.behind, 'commit'), folder.branch) : t('The plan was made from your own folder, which may be behind the main branch. The bots work on the newest main branch.')}</Hint>}
            </View>
         )}
         {plan.steps.map((step) => {
            const rights = [step.agent && (AGENT_NAMES[step.agent] ?? step.agent), step.agent && rightsOf(step, plan.choose)].filter(Boolean).join(' · ');
            const why = typeof step.why === 'object' ? say(step.why) : step.why;
            const words = step.skip ? [t('left out'), why].filter(Boolean).join(': ') : step.kind === 'gate' ? t('before it goes on') : step.brief;
            return (
               <View key={step.id} style={{ flexDirection: 'row', gap: 11, opacity: step.skip ? 0.6 : 1 }}>
                  {step.kind === 'gate' ? <You size={26} /> : <Bot size={26} cell={cellOf(plan.steps as Member[], step.id, step.skip ? 'sleep' : 'wait')} />}
                  <View style={{ flex: 1 }}>
                     <Words>
                        <Text style={{ fontWeight: '600' }}>{say(step.name)}</Text>
                        {words ? ` · ${words}` : ''}
                     </Words>
                     {!!rights && !step.skip && <Text prose style={{ fontSize: 13, lineHeight: 18, color: colors.muted }}>{rights}</Text>}
                  </View>
               </View>
            );
         })}
         {!!plan.files?.length && <Disclosure label={t('Expected to change: {0}', many(plan.files.length, 'file'))}>{plan.files.map((path) => <Text key={path} selectable style={{ fontFamily: MONO, fontSize: 13, lineHeight: 19, color: colors.muted }}>{path}</Text>)}</Disclosure>}
         {!!plan.after && <Hint icon="Clock">{t('begins after {0}', first ? nameOfTask(first.task) : t('another job'))}</Hint>}
         {!item.open ? (
            item.how === 'dropped' ? <Hint icon="Check">{t('This plan was dropped.')}</Hint>
            : item.job ? (
               <Pressable accessibilityRole="button" accessibilityHint={t('Opens the thread of this job')} hitSlop={12} onPress={() => open(item.job!)}><Hint icon="Check">{t('You agreed. {0} begins.', name)}</Hint></Pressable>
            ) : <Hint icon="Check">{t('You agreed. {0} begins.', name)}</Hint>
         ) : (
            <>
               {/* Without this line `yesTo` may not say that the task was shown. VI: Không có dòng này thì `yesTo` không được nói là đã hiện phần tạo task. */}
               {!!plan.newTask && <Hint icon="ListChecks">{t('Your yes also makes a Flowie task from this, in the project {0}. The computer can turn that off.', plan.newTask)}</Hint>}
               <Problem text={problem} />
               {plan.choose ? (
                  <>
                     <Hint icon="Monitor">{t('This project has not chosen whether bots run commands by themselves or ask each time. Choose on this card on the computer, once for the project.')}</Hint>
                     {drop()}
                  </>
               ) : (
                  <>
                     <Pair>
                        <Button wide variant="primary" label={t('Go ahead')} disabled={off} busy={busy === 'go'} onPress={() => void act('go', 'mobile.agreePlan', room.desk, yesTo(plan))} style={FILLS} />
                        {drop({ flexGrow: 0 })}
                     </Pair>
                     <Hint icon="MessageCircle">{t('Or write what to change.')}</Hint>
                  </>
               )}
            </>
         )}
      </Card>
   );
}

// What was told to the deploy is open when it is short, as on the computer. VI: Lời giao cho bước deploy mở sẵn khi ngắn, như trên máy tính.
const BRIEF = 400;
// `later` folds a deploy on this phone only: the question stays open everywhere, and the card says so. VI: `later` chỉ gập thẻ deploy trên điện thoại này: câu hỏi vẫn
// VI: mở ở mọi nơi, và thẻ nói rõ điều đó.
export function AskCard({ hostId, room, project, item, open, later, setLater }: { hostId: string; room: RoomNow; project: string; item: Extract<Item, { kind: 'ask' }>; open?: (job: string, changes?: true) => void; later: boolean; setLater: (later: boolean) => void }) {
   const { colors } = useColors();
   const { busy, off, problem, act } = useAct(hostId);
   const deploy = useStore((state) => state.homes[hostId]?.flows?.deploy);
   const [sure, setSure] = useState(false);
   const [stopping, setStopping] = useState(false);
   const { ask, answer } = item;
   const calm = useCalm(ask.id);
   const job = room.jobs.find(({ id }) => id === item.job);
   if (!item.open && !answer) return ask.until ? <Hint icon="Clock">{t('{0}: over.', say(ask.title))}</Hint> : <Hint icon="Undo2">{t('“{0}” no longer holds.', say(ask.title))}</Hint>;
   const send = (option: string) => act(option, 'mobile.answerFlow', item.job, ask.id, option, ask.commit);
   const yes = ask.options.find(({ id }) => id === 'yes');
   const notHere = barred(ask, 'yes', deploy);
   const commit = ask.commit?.slice(0, 7);
   // Once merged, the commit is no longer only on the branch of the job. VI: Đã gộp thì commit không còn chỉ nằm trên nhánh của việc.
   const on = job?.pull?.state === 'merged' ? undefined : job?.branch;
   const name = job ? nameOfTask(job.task) : '';
   const brief = <Text prose selectable style={{ fontSize: 14, lineHeight: 20, color: colors.text }}>{ask.brief}</Text>;
   const ended = !!answer && (
      <Hint icon="Check">
         {ask.deploy && yes && answer.label?.en === yes.label.en && answer.by !== 'desktop' ? t('You let it deploy from the phone.') : `${t('You chose')}: ${answer.label ? say(answer.label) : t('answered')}`}
      </Hint>
   );
   const body = () => {
      if (!item.open) return ended;
      if (ask.merge) return <Hint icon="Monitor">{t('Merge with the button on the computer. The phone only shows this card.')}</Hint>;
      if (!ask.deploy) {
         return (
            <>
               {!stopping && <Problem text={problem} />}
               <View style={{ gap: 8 }}>
                  {answersOf(ask).map(({ id, label }) => <Option key={id} label={say(label)} disabled={off} busy={busy === id} press={() => (id === 'stop' ? setStopping(true) : void send(id))} />)}
               </View>
               {/* The thread of a job has no box to write in. VI: Luồng của một việc không có ô nhắn. */}
               {!ask.until && !!open && <Hint icon="MessageCircle">{t('Press one, or answer in the box below.')}</Hint>}
            </>
         );
      }
      // What may not be pressed here is not drawn. VI: Nút không bấm được ở đây thì không vẽ.
      if (notHere) return <Hint icon="Monitor">{t('The computer does not allow deploys from a phone. Turn on “Let phones approve a deploy” on the computer.')}</Hint>;
      if (later) {
         return (
            <>
               <Hint icon="Clock">{t('Left for later. It still waits for you.')}</Hint>
               <Button wide variant="secondary" label={t('Show the buttons')} onPress={() => setLater(false)} />
            </>
         );
      }
      return (
         <>
            {!sure && <Problem text={problem} />}
            <Pair>
               <Button wide variant="primary" icon="Rocket" label={t('Deploy')} disabled={off || !yes} onPress={() => setSure(true)} style={FILLS} />
               <Button wide variant="secondary" label={t('Not now')} disabled={off} onPress={() => setLater(true)} style={{ flexGrow: 0 }} />
            </Pair>
         </>
      );
   };
   return (
      <Card asks={item.open && !ask.until} label={`${name || t('A job')}: ${ask.until ? say(ask.title) : t('Waiting for you')}`} calm={calm}>
         <OfJob job={job} open={open} />
         <Title>{say(ask.title)}</Title>
         {ask.merge || ask.deploy ? (
            <>
               {!!job?.goal && <Words>{job.goal}</Words>}
               {(!!on || !!commit) && (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
                     <Icon name="GitBranch" size={16} color={colors.muted} />
                     <Text numberOfLines={1} ellipsizeMode="middle" style={{ flex: 1, fontFamily: MONO, fontSize: 13, lineHeight: 18, color: colors.muted }}>{[on, commit].filter(Boolean).join(' · ')}</Text>
                  </View>
               )}
            </>
         ) : !!say(ask.text) && <Words>{say(ask.text)}</Words>}
         {(ask.merge || ask.deploy || ask.step === MERGE) && !!job?.pull && <PullLink pull={job.pull} />}
         {item.open && (ask.merge || ask.deploy) && room.changes && !!open && <SeeChanges press={() => open(item.job, true)} />}
         {item.open && ask.facts.map(({ ok, words }) => <Fact key={words.en} ok={ok}>{say(words)}</Fact>)}
         {item.open && !!ask.brief && (ask.brief.length > BRIEF ? <Disclosure label={t('What the deploy bot will do')}>{brief}</Disclosure> : <View style={{ gap: 4 }}><Text style={{ color: colors.muted, fontWeight: '600', fontSize: 13 }}>{t('What the deploy bot will do')}</Text>{brief}</View>)}
         {item.open && !!ask.said && <Disclosure label={t('Read what the agent wrote')}><Markdown selectable text={ask.said} /></Disclosure>}
         {body()}
         <Sheet title={t('Deploy {0} to the live site?', name)} open={sure && item.open} close={() => setSure(false)}>
            <View style={{ gap: 14, paddingHorizontal: 16, paddingBottom: 6 }}>
               <Text prose style={{ fontSize: 14, lineHeight: 20, color: colors.muted }}>
                  {[t('People who use {0} see the change at once.', project), !!commit && (on ? t('Commit {0} on {1}.', commit, on) : t('Commit {0}.', commit))].filter(Boolean).join(' ')}
               </Text>
               <Problem text={problem} />
               <View style={{ gap: 8 }}>
                  <Button wide variant="primary" icon="Rocket" label={t('Deploy now')} disabled={off || notHere || !asksAgain(ask, 'yes')} busy={busy === 'yes'} onPress={() => void send('yes')} />
                  <Button wide variant="secondary" label={say(NO_DEPLOY)} onPress={() => setSure(false)} />
               </View>
            </View>
         </Sheet>
         <StopSheet name={name} branch={job?.branch} open={stopping && item.open} close={() => setStopping(false)} off={off} busy={busy === 'stop'} problem={problem} stop={() => void send('stop')} />
      </Card>
   );
}
// "Stop the flow" ends the job for good, so it is asked once more. VI: "Dừng quy trình" kết thúc hẳn công việc nên được hỏi lại một lần nữa.
export function StopSheet({ name, branch, open, close, off, busy, problem, stop }: { name: string; branch?: string; open: boolean; close: () => void; off: boolean; busy: boolean; problem: string; stop: () => void }) {
   return (
      <Sheet title={t('Stop {0} for good?', name)} open={open} close={close}>
         <View style={{ gap: 14, paddingHorizontal: 16, paddingBottom: 6 }}>
            <Words>{t('The bots at work stop and the job ends. It cannot go on later. What was done stays in its branch and its worktree on the computer.')}</Words>
            {!!branch && <Hint icon="GitBranch">{branch}</Hint>}
            <Problem text={problem} />
            <View style={{ gap: 8 }}>
               <Button wide variant="destructive" label={t('Stop it for good')} disabled={off} busy={busy} onPress={stop} />
               <Button wide variant="secondary" label={t('Keep it')} onPress={close} />
            </View>
         </View>
      </Sheet>
   );
}
// How a finished job ended: what it was for, where the work is, and whether people already have it. VI: Một việc đã xong kết thúc ra sao: làm để làm gì, phần việc nằm đâu, và người dùng đã có nó chưa.
export function ResultCard({ job, changes, open }: { job: JobNow; changes?: boolean; open: (changes?: true) => void }) {
   const title = t('Done: {0}', [job.task.identifier, job.task.title].filter(Boolean).join(' '));
   const merged = job.pull?.state === 'merged' ? job.pull : undefined;
   const out = job.steps.some(({ kind, state }) => kind === 'dep' && state === 'done');
   const took = job.startedAt ? say(tookWords(job.endedAt! - job.startedAt)) : '';
   return (
      <Card label={title}>
         <Title>{title}</Title>
         <Words>{job.goal}</Words>
         {merged ? <PullLink pull={merged} /> : job.here?.done ? <Hint icon="GitMerge">{t('Merged into {0} on the computer, pushed nowhere', job.here.done.into)}</Hint> : !!job.branch && <Hint icon="GitBranch">{job.branch}</Hint>}
         {(out || !!merged) && <Hint icon={out ? 'Rocket' : 'Info'}>{out ? t('Deployed, as the Deploy bot reports') : t('Not deployed yet. What people use has not changed.')}</Hint>}
         {!!took && <Hint icon="Clock">{(job.round ?? 1) > 1 ? t('Took {0}, {1} rounds of review', took, job.round!) : t('Took {0}', took)}</Hint>}
         <Button wide variant="secondary" label={t('See the thread')} onPress={() => open()} />
         {changes && <SeeChanges press={() => open(true)} />}
      </Card>
   );
}
// A bot's question with the answers the PM suggests. A tap only puts the words into the message box: the person sends them, and they agree to nothing.
// VI: Câu hỏi của một bot kèm các câu trả lời PM gợi ý. Chạm vào chỉ điền chữ vào ô nhắn: người dùng tự gửi, và chữ đó không đồng ý điều gì.
export function ChoicesCard({ hostId, room, item: { line, open: isOpen, chosen }, off, open, choose, answering }: { hostId: string; room: RoomNow; item: Extract<Item, { kind: 'choices' }>; off: boolean; open: (job: string) => void; choose: (answer: string) => void; answering: (on: boolean) => void }) {
   const calm = useCalm(line.card);
   const job = room.jobs.find(({ id }) => id === line.job);
   if (!isOpen) return chosen === undefined ? <Hint icon="Undo2">{t('“{0}” is closed, and no answer was pressed.', line.text)}</Hint> : <Hint icon="Check">{`${line.text} ${chosen}`}</Hint>;
   return (
      <Card asks label={`${nameOfTask(line.task)}: ${t('Waiting for you')}`} calm={calm}>
         <OfJob job={job} open={open} />
         <Title>{line.text}</Title>
         {line.options.length ? (
            <>
               <Words>{t('{0} asks, as the plan does not say. The job stands still until you answer.', say(line.by))}</Words>
               <View style={{ gap: 8 }}>
                  {line.options.map((answer) => <Option key={answer} label={answer} hint={t('Puts these words into the message box')} disabled={off} busy={false} press={() => choose(answer)} />)}
               </View>
               <Hint icon="MessageCircle">{t('Tap one to put it in the box below, then send it. Or write your own answer.')}</Hint>
            </>
         ) : <ToBot hostId={hostId} job={line.job} card={line.card} name={say(line.by)} answering={answering} />}
      </Card>
   );
}
// The bot's own question, as the PM cannot run: what is written here goes straight to the bot and never to the PM. VI: Câu hỏi của chính bot, vì PM không chạy được: điều viết ở đây tới thẳng bot, không tới PM.
// `answering`: its box is being typed in. VI: `answering`: ô của nó đang được gõ.
function ToBot({ hostId, job, card, name, answering }: { hostId: string; job: string; card: string; name: string; answering: (on: boolean) => void }) {
   const { colors } = useColors();
   const online = useStore((state) => state.status[hostId] === 'online');
   const chatId = useStore((state) => chatOf(state.homes[hostId], job, card));
   const { text, write, busy, problem, run } = useWords(hostId, () => toast(t('Sent to {0}', name)));
   // A card that closes while it is typed in tells of no blur. VI: Thẻ đóng lại trong lúc đang gõ thì không báo là đã rời ô.
   useEffect(() => () => answering(false), []);
   const send = (words: string) => {
      if (!chatId || busy || !online || !words.trim()) return;
      buzz();
      void run('chat.message', chatId, words.trim());
   };
   return (
      <>
         <Words>{t('{0} asks you directly, as the PM could not run then. The job stands still until you answer.', name)}</Words>
         {chatId ? (
            <>
               <AnswerInput prose multiline accessibilityLabel={t('Answer {0}', name)} placeholder={t('{0} gets these very words.', name)} placeholderTextColor={colors.muted} value={text} onChangeText={write} onFocus={() => answering(true)} onBlur={() => answering(false)} send={send} style={{ minHeight: 46, maxHeight: 140, paddingHorizontal: 14, paddingVertical: 11, borderRadius: 12, borderWidth: 1, borderColor: colors.border, fontSize: 16, lineHeight: 22, color: colors.text, backgroundColor: colors.card }} />
               <Problem text={problem} />
               <Button wide variant="primary" label={t('Send to {0}', name)} disabled={busy || !online || !text.trim()} busy={busy} onPress={() => send(text)} />
            </>
         ) : <Hint icon="Monitor">{t('Answer it in the room on the computer.')}</Hint>}
      </>
   );
}
// An answer over the whole width, as long as its words need. VI: Một câu trả lời rộng hết thẻ, cao theo chữ của nó.
function Option({ label, hint, disabled, busy, press }: { label: string; hint?: string; disabled: boolean; busy: boolean; press: () => void }) {
   const { colors } = useColors();
   return (
      <Pressable accessibilityRole="button" accessibilityHint={hint} accessibilityState={{ disabled, busy }} disabled={disabled} onPress={press} style={{ minHeight: 46, justifyContent: 'center', borderRadius: 12, paddingHorizontal: 15, paddingVertical: 10, backgroundColor: colors.subtle, opacity: disabled ? 0.5 : 1 }}>
         <Text prose style={{ fontSize: 16, lineHeight: 21, fontWeight: '500', color: colors.text }}>{label}</Text>
      </Pressable>
   );
}
function Fact({ ok, children }: { ok: boolean; children: ReactNode }) {
   const { colors } = useColors();
   return (
      <View accessible style={{ flexDirection: 'row', gap: 8 }}>
         <View style={{ paddingTop: 2 }}><Icon name={ok ? 'CircleCheck' : 'Info'} size={16} color={ok ? colors.added : colors.attention} /></View>
         <Text prose style={{ flex: 1, fontSize: 14, lineHeight: 20, color: colors.text }}>{children}</Text>
      </View>
   );
}

// A bot that stands still in its own chat. Only a command that is seen whole is allowed here; a question, a plan or a longer one opens the chat.
// VI: Bot đang đứng yên trong chat của nó. Chỉ lệnh nhìn thấy trọn vẹn mới cho chạy ở đây; câu hỏi, kế hoạch hay lệnh dài hơn thì mở chat.
export type Ended = 'allow' | 'deny';
export function BotCard({ hostId, room, wait, open, ended, end }: { hostId: string; room: RoomNow; wait: BotAsk; open?: (job: string) => void; ended?: Ended; end: (how: Ended) => void }) {
   const { colors } = useColors();
   const { busy, off, problem, act } = useAct(hostId);
   const { approval } = wait;
   const calm = useCalm(approval.approvalId);
   const job = room.jobs.find(({ id }) => id === wait.job);
   const name = say(botName(room, job?.steps.find(({ id }) => id === wait.step)?.role));
   const inChat = !!approval.choose || approval.tool === 'AskUserQuestion' || approval.tool === 'ExitPlanMode';
   const whole = isWhole(approval.tool, approval.detail);
   const answer = async (decision: Ended) => {
      if (await act(decision, 'chat.answer', wait.chatId, approval.approvalId, { decision })) {
         end(decision);
         AccessibilityInfo.announceForAccessibility(decision === 'allow' ? t('Allowed once.') : t('Denied.'));
      }
   };
   const title = isCommand(approval.tool) ? t('{0} asks to run a command', name) : inChat ? `${name} ${say(wait.words)}` : `${name}: ${askTitle(approval.tool, approval.detail)}`;
   return (
      <Card asks={!ended} label={`${name}: ${t('Waiting for you')}`} calm={calm}>
         <OfJob job={job} open={open} />
         <Title>{title}</Title>
         {!!approval.detail && <Text selectable style={{ fontFamily: MONO, fontSize: 13, lineHeight: 19, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 12, backgroundColor: colors.subtle, color: colors.text }}>{approval.detail}</Text>}
         {/* The bot's own words, told as a quotation. VI: Lời của chính bot, hiện như lời trích. */}
         {!!approval.why && <Hint icon="MessageCircle">{t('{0} wrote: “{1}”', name, approval.why)}</Hint>}
         {!!job?.branch && <Hint icon="GitBranch">{job.branch}</Hint>}
         {ended ? (
            <Hint icon="Check">{ended === 'allow' ? t('Allowed once.') : t('Denied.')}</Hint>
         ) : (
            <>
               {!inChat && !whole && <Text prose style={{ fontSize: 14, lineHeight: 20, color: colors.attention }}>{isCut(approval.detail) ? t('This is only the start. Open the chat to read all of it.') : t('Open the chat to see all of what it would do.')}</Text>}
               <Problem text={problem} />
               <Pair>
                  {whole && !inChat ? (
                     <Button wide variant="primary" label={t('Allow this once')} disabled={off} busy={busy === 'allow'} onPress={() => void answer('allow')} style={FILLS} />
                  ) : (
                     <Button wide variant="primary" label={t('Open chat')} onPress={() => openPlace(hostId, approval.worktreeId, wait.chatId)} style={FILLS} />
                  )}
                  {!inChat && <Button wide variant="secondary" label={t('Deny')} disabled={off} busy={busy === 'deny'} onPress={() => void answer('deny')} style={{ flexGrow: 0 }} />}
               </Pair>
            </>
         )}
      </Card>
   );
}
