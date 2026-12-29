// The Checks tile (DTD-2306): the newest runs of GitHub Actions or Azure Pipelines of a worktree and of the repositories in the same Flowie
// project, one run with its jobs and steps, and the log of a step. A failed one can go to an agent's message box; nothing is run or changed here.
// VI: Ô Checks (DTD-2306): các lượt chạy mới nhất của GitHub Actions hoặc Azure Pipelines thuộc một worktree và các repository cùng dự án Flowie,
// VI: một lượt kèm job và bước, và log của một bước. Lượt lỗi đưa được vào ô nhập của agent; ở đây không chạy hay đổi gì.
import * as Clipboard from 'expo-clipboard';
import { useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, FlatList, ScrollView, useWindowDimensions, View } from 'react-native';
import { errorsOf, excerptOf, foldsOf, lasted, latest, logLines, openAtFirst, runForAgent, tally, worst, type LogLine, type RunState } from './ci';
import { Ring } from './effects';
import { openLink } from './links';
import { Covered, useBeat, useFront } from './motion';
import { veil } from './palette';
import { placeName, problemText } from './places';
import { Pressable } from './press';
import type { PhoneOpenOptions, PhonePull, PhoneRun, PhoneRunLog, PhoneRuns, PhoneRunStep } from './protocol';
import { heldValue, useReading } from './reading';
import { ChatPicker } from './share';
import { call, changeDraft, isOld, navigate, openTab, toast, useStore, type RunAt } from './store';
import { Text } from './text';
import { MONO, useColors } from './theme';
import { AgentIcon, ago, Button, Connection, Dot, Empty, Group, Icon, IconButton, Screen, Segments, SheetRow, Skeleton, usePull, type IconName } from './ui';
import { language, locale, t, w } from './words';

const STATES: Record<RunState, [IconName, string]> = { success: ['Check', w('Passed')], failure: ['X', w('Failed')], pending: ['Play', w('Running')], skipped: ['Minus', w('Skipped')] };
export const stateWord = (state: RunState) => t(STATES[state][1]);
function useInks() {
   const { colors } = useColors();
   return { success: colors.added, failure: colors.error, pending: colors.caution, skipped: colors.muted };
}
export const HOSTING = { github: 'GitHub Actions', azure: 'Azure Pipelines' };
const SITE = { github: 'GitHub', azure: 'Azure DevOps' };
export const sinceThen = (at: number) => (Date.now() - at < 60_000 ? t('now') : t('{0} ago', ago(at)));

// How long something goes on, to the second; it stands still while nobody sees it. VI: Một việc kéo dài bao lâu, tới từng giây; đứng yên khi không ai nhìn.
export function Clock({ since, still, ...props }: { since: number; still?: boolean } & Pick<Parameters<typeof Text>[0], 'style'>) {
   const covered = useContext(Covered);
   const goes = useFront() && !covered && !still;
   const [, tick] = useState(0);
   useEffect(() => {
      if (!goes) return;
      const timer = setInterval(() => tick(Date.now()), 1000);
      return () => clearInterval(timer);
   }, [goes]);
   return <Text {...props}>{lasted(Date.now() - since)}</Text>;
}

// A run's state in a small tile, with light going round it while it runs. VI: Trạng thái của lượt trong một ô nhỏ, có vệt sáng chạy quanh khi đang chạy.
function StateTile({ state, size = 32 }: { state: RunState; size?: number }) {
   const { colors } = useColors();
   const ink = useInks()[state];
   return (
      <View accessible accessibilityRole="image" accessibilityLabel={stateWord(state)} style={{ width: size, height: size, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: state === 'skipped' ? colors.subtle : veil(ink, 0.15) }}>
         {state === 'pending' && <Ring kind="work" color={ink} radius={8} fill={colors.card} />}
         {state === 'pending' && <View style={{ position: 'absolute', inset: 1.5, borderRadius: 8, backgroundColor: veil(ink, 0.15) }} />}
         <Icon name={STATES[state][0]} size={16} color={ink} />
      </View>
   );
}
const BREATH = { inputRange: [0, 0.5, 1], outputRange: [1, 0.35, 1] };
function Breath({ on, children, style }: { on: boolean; children?: ReactNode; style?: { flex?: number; height?: number; borderRadius?: number; backgroundColor?: string } }) {
   const beat = useBeat(1600, on);
   return <Animated.View style={[style, { opacity: beat.interpolate(BREATH) }]}>{children}</Animated.View>;
}

// Groups in one column, or in two where there is room; each goes where there is less so far. VI: Các nhóm thành một cột, hoặc hai cột khi đủ chỗ; nhóm nào cũng vào cột đang ngắn hơn.
const TWO_FROM = 640;
export function Columns({ groups }: { groups: { key: string; rows: number; view: ReactNode }[] }) {
   const [width, setWidth] = useState(0);
   const columns: { rows: number; views: ReactNode[] }[] = [{ rows: 0, views: [] }, { rows: 0, views: [] }].slice(0, width >= TWO_FROM && groups.length > 1 ? 2 : 1);
   for (const { key, rows, view } of groups) {
      const into = columns.reduce((least, one) => (one.rows < least.rows ? one : least));
      into.rows += rows + 1;
      into.views.push(<View key={key}>{view}</View>);
   }
   return (
      <View onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)} style={{ flexDirection: 'row', gap: 14 }}>
         {columns.map(({ views }, index) => (
            <View key={index} style={{ flex: 1 }}>
               {views}
            </View>
         ))}
      </View>
   );
}

// What was read before the connection was lost stays, said to be so. VI: Những gì đọc trước khi mất kết nối vẫn còn, và nói rõ như vậy.
export function ReadAt({ hostId, at }: { hostId: string; at?: number }) {
   const { colors } = useColors();
   const online = useStore((state) => state.status[hostId] === 'online');
   if (online || !at) return null;
   return <Text prose style={{ fontSize: 13, lineHeight: 18, color: colors.muted, paddingHorizontal: 4, paddingBottom: 8 }}>{t('Read at {0}, before the connection was lost.', new Date(at).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' }))}</Text>;
}
export function Unread({ cause, what, again }: { cause: unknown; what: string; again: () => void }) {
   const { colors } = useColors();
   if (isOld(cause)) return <Empty title={t('Needs a newer Flowie Desktop')}>{t('The one on your computer cannot send {0} to a phone yet. Update it there and this page fills in by itself.', what)}</Empty>;
   return (
      <Empty title={t('This could not be read')}>
         <Text prose selectable style={{ textAlign: 'center', fontSize: 14, lineHeight: 22, color: colors.muted }}>{problemText(cause)}</Text>
         <Button variant="secondary" label={t('Try again')} onPress={again} />
      </Empty>
   );
}
export const Head = ({ title, right }: { title: string; right?: string }) => {
   const { colors } = useColors();
   return (
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8, minHeight: 44, paddingHorizontal: 4, paddingBottom: 7 }}>
         <Text accessibilityRole="header" style={{ flex: 1, fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.text }}>{title}</Text>
         {!!right && <Text numberOfLines={1} style={{ fontSize: 13, lineHeight: 18, color: colors.muted }}>{right}</Text>}
      </View>
   );
};

// ---- The runs. VI: Các lượt chạy.

const PAGE = 25;
const runsKey = (hostId: string, worktreeId: string, repo: string) => `runs:${hostId}:${worktreeId}:${repo}`;
const readRuns = (hostId: string, worktreeId: string, repo: string, most = PAGE) => () => call<PhoneRuns>(hostId, 'mobile.runs', worktreeId, repo, most);
const COUNTS = { failure: w('{0} failed'), pending: w('{0} running'), success: w('{0} passed'), skipped: '' };
const paceOfRuns = ({ runs }: PhoneRuns) => (runs.some(({ state }) => state === 'pending') ? 15_000 : 60_000);

// How the branch stands, for its line on the first screen; the page itself shows the same answer. VI: Tình trạng của nhánh, cho dòng của nó ở màn đầu tiên; chính trang Checks cũng dùng câu trả lời đó.
export function useChecksLine(hostId: string, worktreeId = '', on: boolean) {
   const own = worktreeId.split('::')[0]!;
   const { value } = useReading(hostId, runsKey(hostId, worktreeId, own), readRuns(hostId, worktreeId, own), () => 60_000, { off: !on || !worktreeId });
   const counts = value && tally(latest(value.runs, value.branch));
   return counts?.length ? counts.map(({ state, count }) => t(COUNTS[state], count)).join(', ') : t('Pull request and CI');
}

// Another repository of the project, with how its own branch stands; it is asked seldom while another one is in view.
// VI: Một repository khác của dự án, kèm tình trạng nhánh của nó; ít được hỏi hơn khi đang xem repository khác.
function RepoTab({ hostId, worktreeId, id, name, chosen, onPress }: { hostId: string; worktreeId: string; id: string; name: string; chosen: boolean; onPress: () => void }) {
   const { colors } = useColors();
   const inks = useInks();
   const { value } = useReading(hostId, runsKey(hostId, worktreeId, id), readRuns(hostId, worktreeId, id), () => 60_000, { off: chosen });
   const state = value && worst(latest(value.runs, value.branch));
   return (
      <Pressable
         accessibilityRole="tab"
         accessibilityState={{ selected: chosen }}
         accessibilityLabel={state ? `${name}, ${stateWord(state)}` : name}
         onPress={onPress}
         style={{ flexGrow: 1, flexBasis: 120, minHeight: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 10, borderRadius: 8, backgroundColor: chosen ? colors.chosen : undefined }}
      >
         <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 14, lineHeight: 20, fontWeight: chosen ? '600' : '500', color: chosen ? colors.text : colors.muted }}>{name}</Text>
         {state && <Dot color={inks[state]} size={7} live={state === 'pending'} />}
      </Pressable>
   );
}

function RunRow({ run, own, last, onPress }: { run: PhoneRun; own?: boolean; last: boolean; onPress: () => void }) {
   const { colors } = useColors();
   const ink = useInks()[run.state];
   const about = [!own && (run.pr ? `PR ${run.pr}` : run.branch), run.number].filter(Boolean).join(' · ');
   const small = { fontSize: 13, lineHeight: 18, color: colors.muted } as const;
   return (
      <Pressable
         android_ripple={{ color: colors.border }}
         accessibilityRole="button"
         onPress={onPress}
         style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 58, paddingHorizontal: 12, paddingVertical: 8, borderBottomWidth: last ? 0 : 1, borderColor: colors.border }}
      >
         <StateTile state={run.state} />
         <View style={{ flex: 1 }}>
            <Text numberOfLines={1} style={{ fontSize: 16, lineHeight: 21, fontWeight: '500', color: colors.text }}>{run.name}</Text>
            <Text numberOfLines={1} ellipsizeMode="middle" style={small}>{about}</Text>
         </View>
         <View style={{ alignItems: 'flex-end' }}>
            <Text style={{ fontSize: 13, lineHeight: 18, color: ink }}>{stateWord(run.state)}</Text>
            {run.state === 'pending' ? <Clock since={run.at} style={small} /> : <Text style={small}>{sinceThen(run.at)}</Text>}
         </View>
      </Pressable>
   );
}

function PullRow({ pull, onPress }: { pull: NonNullable<PhonePull['pr']>; onPress: () => void }) {
   const { colors } = useColors();
   const inks = useInks();
   return (
      <Group>
         <Pressable android_ripple={{ color: colors.border }} accessibilityRole="button" onPress={onPress} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 58, paddingHorizontal: 12, paddingVertical: 8 }}>
            <Icon name="GitPullRequest" color={colors.text} />
            <View style={{ flex: 1 }}>
               <Text numberOfLines={1} style={{ fontSize: 16, lineHeight: 21, fontWeight: '500', color: colors.text }}>{`#${pull.number} ${pull.title}`}</Text>
               <Text style={{ fontSize: 13, lineHeight: 18, color: colors.muted }}>
                  {pull.checks.length
                     ? tally(pull.checks).map(({ state, count }, index) => (
                          <Text key={state} style={{ color: inks[state] }}>
                             {index ? ', ' : ''}
                             {t(COUNTS[state], count)}
                          </Text>
                       ))
                     : t('No checks yet.')}
               </Text>
            </View>
            <Icon name="ChevronRight" size={18} color={colors.muted} />
         </Pressable>
      </Group>
   );
}

export function Checks({ hostId, worktreeId }: { hostId: string; worktreeId: string }) {
   const { colors } = useColors();
   const online = useStore((state) => state.status[hostId] === 'online');
   const own = worktreeId.split('::')[0];
   const [repo, setRepo] = useState(own);
   const [most, setMost] = useState(PAGE);
   const reading = useReading(hostId, runsKey(hostId, worktreeId, repo), readRuns(hostId, worktreeId, repo, most), paceOfRuns, { asked: most === PAGE ? '' : String(most) });
   const { value, at, problem, again } = reading;
   const pulls = useReading(hostId, `pr:${hostId}:${worktreeId}`, () => call<PhonePull>(hostId, 'mobile.pr', worktreeId), () => 30_000, { off: repo !== own });
   const pull = usePull(() => Promise.all([again(), repo === own && pulls.again()]));
   // Known from the first answer, also while another repository is read. VI: Biết từ câu trả lời đầu tiên, kể cả trong lúc đọc repository khác.
   const known = useRef<PhoneRuns['repos']>([]);
   if (value) known.current = value.repos;
   const repos = known.current;
   const site = value && value.hosting !== 'none' ? value.hosting : undefined;
   const mine = value && repo === own ? value.runs.filter(({ branch }) => branch === value.branch) : [];
   const others = value?.runs.filter((run) => !mine.includes(run)) ?? [];
   const pr = repo === own ? pulls.value?.pr : undefined;
   const list = (runs: PhoneRun[], isOwn?: boolean) => (
      <Group>
         {runs.map((run, index) => (
            <RunRow
               key={run.id}
               run={run}
               own={isOwn}
               last={index === runs.length - 1}
               onPress={() => navigate({ name: 'run', hostId, worktreeId, repo: repos.find(({ id }) => id === repo) ?? { id: repo, name: '' }, hosting: site!, run })}
            />
         ))}
      </Group>
   );
   const trouble = value?.problem;
   const body = !value ? (
      problem ? <Unread cause={problem} what={t('the runs')} again={() => void again()} /> : online && <Skeleton rows={6} />
   ) : !site ? (
      <Empty title={t('There is no CI to read here')}>{t('Flowie reads GitHub Actions and Azure Pipelines. The origin of this repository is somewhere else.')}</Empty>
   ) : trouble ? (
      <Empty title={t('{0} could not be read', SITE[site])}>
         <Text prose selectable style={{ textAlign: 'center', fontSize: 14, lineHeight: 22, color: colors.muted }}>{language() === 'vi' ? trouble.vi : trouble.en}</Text>
         <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, paddingTop: 12 }}>
            {/* What it says to run is run there. VI: Lệnh mà lời báo nhắc tới thì chạy ở đó. */}
            {/`?(gh auth|az) login/.test(trouble.en) && <Button variant="secondary" label={t('Open a terminal')} disabled={!online} onPress={() => void openTab(hostId, worktreeId, 'terminal', '').catch((cause) => toast(problemText(cause)))} />}
            <Button variant="primary" label={t('Try again')} disabled={!online} onPress={() => void again()} />
         </View>
      </Empty>
   ) : !value.runs.length ? (
      <Empty title={t('No runs yet')}>{t('{0} has run nothing for this repository. New runs show up here.', HOSTING[site])}</Empty>
   ) : (
      <>
         {pr && <PullRow pull={pr} onPress={() => navigate({ name: 'changes', hostId, worktreeId, tab: 'pr' })} />}
         <Columns
            groups={[
               ...(mine.length ? [{ key: 'mine', rows: mine.length, view: <><Head title={t('This branch')} right={HOSTING[site]} />{list(mine, true)}</> }] : []),
               ...(others.length ? [{ key: 'others', rows: others.length, view: <><Head title={mine.length ? t('Other branches') : t('Latest')} right={mine.length ? undefined : HOSTING[site]} />{list(others)}</> }] : []),
            ]}
         />
         {value.more && <Button variant="ghost" style={{ alignSelf: 'flex-start' }} label={t('Load more')} icon="ChevronDown" busy={reading.waits && !problem} disabled={!online} onPress={() => setMost(most + PAGE)} />}
      </>
   );
   return (
      <Screen page>
         <Connection hostId={hostId} />
         {repos.length > 1 && (
            <View accessibilityRole="tablist" style={{ paddingHorizontal: 12, paddingVertical: 8 }}>
               <Segments>
                  {repos.map(({ id, name }) => (
                     <RepoTab
                        key={id}
                        {...{ hostId, worktreeId, id, name }}
                        chosen={id === repo}
                        onPress={() => {
                           setRepo(id);
                           setMost(PAGE);
                        }}
                     />
                  ))}
               </Segments>
            </View>
         )}
         <ScrollView refreshControl={pull} contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 12, paddingBottom: 16 }}>
            <ReadAt hostId={hostId} at={at} />
            <View style={{ flexGrow: 1, opacity: online ? 1 : 0.62 }}>{body}</View>
         </ScrollView>
      </Screen>
   );
}

// ---- One run. VI: Một lượt chạy.

type LogAt = Omit<Extract<Parameters<typeof navigate>[0], { name: 'log' }>, 'name'>;
const logKey = ({ hostId, repo, run, step }: LogAt) => `log:${hostId}:${repo.id}:${run.project}:${run.id}:${step.log}:${step.name}`;
const readLog = ({ hostId, worktreeId, repo, run, step }: LogAt) => call<PhoneRunLog>(hostId, 'mobile.runLog', worktreeId, repo.id, run.project, run.id, step.log, step.name);
const whereOf = ({ pr, branch }: PhoneRun) => (pr ? `PR ${pr}` : branch);

// Waits in the message box of a chat, or of a new one, to be read and sent by the person. VI: Nằm chờ trong ô nhập của một chat, hoặc của chat mới, để người dùng đọc rồi tự gửi.
function GiveToAgent({ hostId, worktreeId, words, close }: { hostId: string; worktreeId: string; words?: string; close: () => void }) {
   const { colors } = useColors();
   const tree = useStore((state) => state.homes[hostId]?.worktrees.find(({ id }) => id === worktreeId));
   const [agents, setAgents] = useState<PhoneOpenOptions['agents']>([]);
   const open = !!words;
   useEffect(() => {
      if (open) call<PhoneOpenOptions>(hostId, 'mobile.openOptions').then((options) => setAgents(options.agents), () => {});
   }, [open]);
   const fill = (to: string, chatId: string) => words && changeDraft(to, chatId, (now) => ({ text: [now.text.trimEnd(), words].filter(Boolean).join('\n\n') }));
   const [agent] = agents;
   return (
      <ChatPicker title={t('Give to an agent')} open={open} close={close} none={agent ? '' : t('No chat is open. Open one first.')} pick={(to, { chatId }) => fill(to, chatId!)}>
         <Text prose style={{ paddingHorizontal: 16, paddingBottom: 8, fontSize: 14, lineHeight: 20, color: colors.muted }}>{t('The run, the failed step and the end of its log go into the message box. You read it before it is sent.')}</Text>
         {agent && (
            <SheetRow
               icon={<AgentIcon agent={agent.id} size={22} />}
               label={t('New {0}', agent.name)}
               about={tree && placeName(tree)}
               onPress={() => {
                  close();
                  openTab(hostId, worktreeId, agent.id, '').then(({ chatId }) => chatId && fill(hostId, chatId), (cause) => toast(problemText(cause)));
               }}
            />
         )}
      </ChatPicker>
   );
}

function LogText({ line, size = 13 }: { line: LogLine; size?: number }) {
   const { colors } = useColors();
   return <Text selectable style={{ flex: 1, fontFamily: MONO, fontSize: size, lineHeight: 20, color: line.mark === 'error' ? colors.error : line.mark === 'warning' ? colors.attention : colors.text }}>{line.text || ' '}</Text>;
}

// Why a step failed, short enough to read in place, and the way to all of it. VI: Vì sao một bước lỗi, đủ ngắn để đọc tại chỗ, và lối sang toàn bộ log.
function Why({ at, left }: { at: LogAt; left: number }) {
   const { colors } = useColors();
   const online = useStore((state) => state.status[at.hostId] === 'online');
   const { value, problem } = useReading(at.hostId, logKey(at), () => readLog(at), () => undefined);
   const lines = value ? excerptOf(logLines(value.lines)) : [];
   return (
      <View style={{ gap: 8, paddingLeft: left, paddingRight: 10, paddingBottom: 11 }}>
         {(!value || !!lines.length) && (
            <View style={{ borderRadius: 8, borderWidth: 1, borderColor: veil(colors.error, 0.3), backgroundColor: veil(colors.error, 0.07), paddingHorizontal: 10, paddingVertical: 8 }}>
               {value ? lines.map((line, index) => <LogText key={index} line={line} />) : <Text prose style={{ fontSize: 14, lineHeight: 20, color: colors.muted }}>{problem ? problemText(problem) : online ? t('Reading the log…') : t('The log was not read before the connection was lost.')}</Text>}
            </View>
         )}
         <Button variant="secondary" label={t('Read the whole log')} disabled={!online && !value} onPress={() => navigate({ name: 'log', ...at })} />
      </View>
   );
}

export function RunPage({ hostId, worktreeId, repo, hosting, run }: RunAt) {
   const { colors } = useColors();
   const inks = useInks();
   const large = useWindowDimensions().fontScale > 1.4;
   const online = useStore((state) => state.status[hostId] === 'online');
   const going = run.state === 'pending';
   const { value: steps, at, problem, again } = useReading(
      hostId,
      `steps:${hostId}:${repo.id}:${run.project}:${run.id}:${run.at}:${run.state}`,
      () => call<PhoneRunStep[]>(hostId, 'mobile.runSteps', worktreeId, repo.id, run.project, run.id),
      (steps) => (going && (!steps.length || steps.some(({ state }) => state === 'pending')) ? 10_000 : undefined)
   );
   const [folds, setFolds] = useState<Record<string, boolean>>({});
   const [giving, setGiving] = useState<string>();
   const [asking, setAsking] = useState(false);
   const pull = usePull(again);
   const jobs = steps?.filter(({ kind }) => kind === 'job') ?? [];
   // The run was as the list had it; its steps tell when it has ended since. VI: Lượt chạy được giữ như danh sách đã có; các bước cho biết khi nó đã xong từ lúc đó.
   const state = going && steps?.length && steps.every((step) => step.state !== 'pending') ? (worst(steps) ?? run.state) : run.state;
   const atFirst = steps ? openAtFirst(steps) : [];
   const isOpen = (id: string) => folds[id] ?? atFirst.includes(id);
   const jobOf = (index: number) => foldsOf(steps!, index);
   const stepAt = (step: PhoneRunStep, index: number): LogAt => ({ hostId, worktreeId, repo, hosting, run, step: { name: step.name, log: step.log!, job: jobOf(index)?.name } });
   const failed = steps?.findIndex(({ kind, state, log }) => kind === 'step' && state === 'failure' && log !== undefined) ?? -1;
   const give = async () => {
      const step = steps?.[failed];
      const from = step && stepAt(step, failed);
      setAsking(true);
      const log = from && (heldValue<PhoneRunLog>(logKey(from)) ?? (await readLog(from).catch(() => undefined)));
      setAsking(false);
      setGiving(runForAgent(run, repo.name, step?.name, log && logLines(log.lines)));
   };
   const word = { fontSize: 13, lineHeight: 18, color: colors.muted } as const;
   return (
      <Screen
         page
         subtitle={`${whereOf(run)} · ${HOSTING[hosting]}`}
         footer={
            <View style={{ flexDirection: large ? 'column' : 'row', gap: 8, padding: 12, borderTopWidth: 1, borderColor: colors.border }}>
               {state === 'failure' && <Button wide variant="primary" style={!large && { flex: 1 }} label={t('Ask an agent')} busy={asking} disabled={!online} onPress={() => void give()} />}
               <Button wide variant="secondary" style={!large && { flex: 1 }} label={t('Open on {0}', SITE[hosting])} onPress={() => openLink(run.url)} />
            </View>
         }
      >
         <Connection hostId={hostId} />
         <ScrollView refreshControl={pull} contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 16 }}>
            <ReadAt hostId={hostId} at={at} />
            <View style={{ opacity: online ? 1 : 0.62 }}>
               <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: state === 'failure' ? veil(colors.error, 0.32) : colors.border, backgroundColor: colors.card, overflow: 'hidden' }}>
                  {state === 'failure' && <View pointerEvents="none" style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, backgroundColor: veil(colors.error, 0.08) }} />}
                  <StateTile state={state} />
                  <View style={{ flex: 1 }}>
                     <Text accessibilityLiveRegion="polite" style={{ fontSize: 16, lineHeight: 21, fontWeight: '600', color: colors.text }}>{stateWord(state)}</Text>
                     {state === 'pending' ? <Clock since={run.at} style={word} /> : <Text style={word}>{[run.tookMs && lasted(run.tookMs), sinceThen(run.at)].filter(Boolean).join(', ')}</Text>}
                  </View>
               </View>
               {jobs.length > 1 && (
                  <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={{ flexDirection: 'row', gap: jobs.length > 20 ? 2 : 4, paddingHorizontal: 2, paddingTop: 10 }}>
                     {jobs.map(({ id, state }) => (
                        <Breath key={id} on={state === 'pending'} style={{ flex: 1, height: 5, borderRadius: 2 /* off the scale: a bar 5 dp high */, backgroundColor: inks[state] }} />
                     ))}
                  </View>
               )}
               {!steps ? (
                  problem ? <Unread cause={problem} what={t('the steps')} again={() => void again()} /> : online && <Skeleton rows={5} />
               ) : !steps.length ? (
                  <Empty title={t('This run has no steps')}>{state === 'skipped' ? t('The filters of the workflow skipped it.') : undefined}</Empty>
               ) : (
                  <View style={{ marginTop: 10 }}>
                     <Group>
                        {steps.map((step, index) => {
                           const job = jobOf(index);
                           if (job && !isOpen(job.id)) return null;
                           const folds = step.kind === 'job' && steps[index + 1]?.kind === 'step';
                           const open = folds && isOpen(step.id);
                           const left = 11 + step.depth * 18;
                           const waits = step.state === 'pending' && !step.since;
                           const reads = step.kind === 'step' && step.log !== undefined;
                           // A step that runs says why there is nothing to read yet. VI: Bước đang chạy thì nói vì sao chưa có gì để đọc.
                           const press = folds
                              ? () => setFolds((now) => ({ ...now, [step.id]: !open }))
                              : reads
                                ? () => navigate({ name: 'log', ...stepAt(step, index) })
                                : step.kind === 'step' && step.state === 'pending' && !waits
                                  ? () => toast(hosting === 'github' ? t('GitHub has the log once the whole job ends.') : t('The log is here once this step ends.'))
                                  : undefined;
                           return (
                              <View key={step.id} style={{ borderTopWidth: index ? 1 : 0, borderColor: colors.border }}>
                                 <Pressable
                                    android_ripple={{ color: colors.border }}
                                    accessibilityRole={press && 'button'}
                                    accessibilityState={folds ? { expanded: open } : undefined}
                                    disabled={!press}
                                    onPress={press}
                                    style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 46, paddingLeft: left, paddingRight: 10, paddingVertical: 6 }}
                                 >
                                    <Breath on={step.state === 'pending' && !waits}>
                                       <View accessible accessibilityRole="image" accessibilityLabel={waits ? t('Waiting') : stateWord(step.state)}>
                                          <Icon name={waits ? 'Ellipsis' : STATES[step.state][0]} size={17} color={waits ? colors.muted : inks[step.state]} />
                                       </View>
                                    </Breath>
                                    <Text numberOfLines={large ? 2 : 1} style={{ flex: 1, fontSize: 14, lineHeight: 20, fontWeight: step.kind === 'step' ? '400' : '600', color: colors.text }}>{step.name}</Text>
                                    {step.state === 'pending' && step.since ? <Clock since={step.since} style={word} /> : <Text style={word}>{step.state === 'success' || step.state === 'failure' ? (step.tookMs ? lasted(step.tookMs) : '') : waits ? t('Waiting') : stateWord(step.state)}</Text>}
                                    <View style={{ width: 16 }}>{(folds || reads) && <Icon name={reads ? 'ChevronRight' : open ? 'ChevronUp' : 'ChevronDown'} size={16} color={colors.muted} />}</View>
                                 </Pressable>
                                 {reads && step.state === 'failure' && <Why at={stepAt(step, index)} left={left} />}
                              </View>
                           );
                        })}
                     </Group>
                  </View>
               )}
            </View>
         </ScrollView>
         <GiveToAgent hostId={hostId} worktreeId={worktreeId} words={giving} close={() => setGiving(undefined)} />
      </Screen>
   );
}

// ---- The log of a step. VI: Log của một bước.

export function LogPage(at: LogAt) {
   const { hostId, worktreeId, repo, run, step } = at;
   const { colors } = useColors();
   const large = useWindowDimensions().fontScale > 1.4;
   const online = useStore((state) => state.status[hostId] === 'online');
   const { value, problem, again } = useReading(hostId, logKey(at), () => readLog(at), () => undefined);
   const [lines, setLines] = useState<LogLine[]>([]);
   const errors = errorsOf(lines);
   // Which error is in view; the last one at first, as it is what stopped the step. VI: Lỗi nào đang được xem; đầu tiên là lỗi cuối, vì nó làm bước dừng.
   const [now, setNow] = useState(-1);
   const chosen = now < 0 ? errors.length - 1 : now;
   const [giving, setGiving] = useState<string>();
   const list = useRef<FlatList<LogLine>>(null);
   const tries = useRef({ drawn: 0, left: 0 });
   useEffect(() => {
      if (value) setLines(logLines(value.lines));
   }, [value]);
   // Lines wrap, so the list cannot know how far a line it has not drawn is: it goes near, draws there and goes on from what it learnt.
   // VI: Dòng dài tự xuống hàng nên danh sách không biết dòng chưa vẽ ở xa bao nhiêu: nó tới gần, vẽ ở đó rồi đi tiếp theo những gì vừa biết.
   const goTo = (index: number) => list.current?.scrollToIndex({ index, viewPosition: 0.3, animated: false });
   const show = (one: number) => {
      setNow(one);
      tries.current = { drawn: 0, left: 20 };
      goTo(errors[one]);
   };
   const isDrawn = useRef(false);
   const marks = new Set(errors);
   return (
      <Screen
         page
         subtitle={[`${run.name} ${run.number}`, step.job].filter(Boolean).join(' · ')}
         footer={
            !!lines.length && (
               <View style={{ flexDirection: large ? 'column' : 'row', gap: 8, padding: 12, borderTopWidth: 1, borderColor: colors.border }}>
                  {errors.length ? (
                     <>
                        <View style={{ flex: large ? undefined : 1, flexDirection: 'row', alignItems: 'center', borderRadius: 12, borderWidth: 1, borderColor: colors.border }}>
                           <IconButton name="ChevronUp" label={t('Previous error')} disabled={chosen <= 0} onPress={() => show(chosen - 1)} />
                           <Text accessibilityLiveRegion="polite" numberOfLines={1} style={{ flex: 1, textAlign: 'center', fontSize: 14, lineHeight: 20, color: colors.text }}>{t('Error {0}/{1}', chosen + 1, errors.length)}</Text>
                           <IconButton name="ChevronDown" label={t('Next error')} disabled={chosen >= errors.length - 1} onPress={() => show(chosen + 1)} />
                        </View>
                        <Button wide variant="primary" style={!large && { flex: 1 }} label={t('Ask an agent')} disabled={!online} onPress={() => setGiving(runForAgent(run, repo.name, step.name, lines))} />
                     </>
                  ) : (
                     <Button wide variant="secondary" style={{ flex: large ? undefined : 1 }} label={t('Copy the log')} onPress={() => void Clipboard.setStringAsync(lines.map(({ text }) => text).join('\n')).then(() => toast(t('Copied')))} />
                  )}
               </View>
            )
         }
      >
         <Connection hostId={hostId} />
         {!value ? (
            problem ? <Unread cause={problem} what={t('the log')} again={() => void again()} /> : online && <Skeleton rows={8} />
         ) : !value.lines.some((line) => line.trim()) ? (
            <Empty title={t('This log is empty')} />
         ) : (
            <FlatList
               ref={list}
               data={lines}
               keyExtractor={(_, index) => String(index)}
               initialNumToRender={40}
               contentContainerStyle={{ paddingBottom: 16 }}
               ListHeaderComponent={value.cut ? <Text prose style={{ paddingHorizontal: 16, paddingVertical: 8, fontSize: 13, lineHeight: 18, color: colors.muted }}>{t('A long log: these are its last {0} lines.', value.lines.length)}</Text> : undefined}
               onContentSizeChange={() => {
                  if (isDrawn.current || !errors.length) return;
                  isDrawn.current = true;
                  tries.current = { drawn: 0, left: 20 };
                  goTo(errors[chosen]);
               }}
               maxToRenderPerBatch={100}
               onScrollBeginDrag={() => void (tries.current = { drawn: Infinity, left: 0 })}
               onScrollToIndexFailed={({ index, averageItemLength, highestMeasuredFrameIndex: drawn }) => {
                  // Gives up only when nothing more gets drawn: a long log takes many steps. VI: Chỉ bỏ cuộc khi không vẽ thêm được gì: log dài cần nhiều bước.
                  tries.current = drawn > tries.current.drawn ? { drawn, left: 20 } : { ...tries.current, left: tries.current.left - 1 };
                  if (tries.current.left <= 0) return;
                  list.current?.scrollToOffset({ offset: averageItemLength * index, animated: false });
                  setTimeout(() => goTo(index), 60);
               }}
               renderItem={({ item, index }) => (
                  <View style={{ flexDirection: 'row', paddingRight: 12, backgroundColor: item.mark === 'error' ? veil(colors.error, 0.09) : undefined }}>
                     {marks.has(index) && errors[chosen] === index && <View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 3, backgroundColor: colors.error }} />}
                     <Text importantForAccessibility="no" accessible={false} style={{ width: 46, paddingRight: 11, textAlign: 'right', fontFamily: MONO, fontSize: 13, lineHeight: 20, color: colors.muted }}>{index + 1}</Text>
                     <LogText line={item} />
                  </View>
               )}
            />
         )}
         <GiveToAgent hostId={hostId} worktreeId={worktreeId} words={giving} close={() => setGiving(undefined)} />
      </Screen>
   );
}
