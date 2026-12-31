// Setting up the flows of a project from the phone (DTD-2284): the chart, the sheets that change a step, a line or the flow, the agent that
// proposes one, and the trial. What is on the board is Desktop's own editor (flow-setup.generated.ts); only Save sends it to the computer.
// VI: Thiết lập các quy trình của dự án từ điện thoại (DTD-2284): sơ đồ, các bảng để sửa một bước, một dây hoặc cả quy trình, agent đề xuất quy trình, và
// VI: chạy thử. Thứ đang trên bảng do chính phần sửa quy trình của Desktop giữ (flow-setup.generated.ts); chỉ Lưu mới gửi về máy tính.
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { ScrollView, useWindowDimensions, View } from 'react-native';
import { CLAUDE_EFFORTS, effortLabel } from './chat-options';
import { Problem } from './crew';
import { FlowBoard, useModelName } from './flow-board';
import { placeOn, type Builder, type Proposal } from './flow-calls';
import { iconOf, StepChip, StepGlyph } from './flow-chart';
import { add, advice, beside, compare, drop, join, kindsOf, moveInto, twin, type Board, type Placed } from './flow-edit.generated';
import type { Target } from './flow-place';
import { allowTrial, askModels, change, isDirty, refuse, speak, stepTrial, stopBuild, take, unused, useOffered, useSetups, type Setup } from './flow-setup.generated';
import { build, edit, goTo, load, save, startTrial, typed, undo } from './flow-typed';
import { ACCESS_WORDS, FAIL_WORDS, FIELD_NAMES, HINTS, LINK_WORDS, lineOf, runsOn, TIER_WORDS, valueOf } from './flow-words.generated';
import { ACCESS, after, columns, find, from, holds, into, KINDS, MOST_ROUNDS, nameOf, type FlowLink, type FlowStep, type StepAccess, type StepKind } from './flow.generated';
import { say } from './flows';
import { buzz } from './haptics';
import { mix } from './palette';
import { AGENT_NAMES, DESK, onePerProject, placeName, problemText } from './places';
import { Pressable } from './press';
import type { PhoneOpenOptions } from './protocol';
import { question } from './question';
import { call, getState, loadUsage, toast, useSide, useStore } from './store';
import { Text, TextInput } from './text';
import { useColors } from './theme';
import { AgentIcon, Button, Connection, Empty, Icon, IconButton, NeedsButton, Screen, Section, Sheet, SheetRow, Skeleton, Toggle, useTyping, type IconName } from './ui';
import { language, many, t } from './words';

const LINKS: Record<FlowLink['kind'], IconName> = { ok: 'CircleCheck', fail: 'Undo2', if: 'Split' };
const RIGHTS: Record<StepAccess, IconName> = { read: 'Eye', ask: 'ShieldQuestion', edit: 'FilePen', auto: 'Sparkles', full: 'Zap' };
type Tier = keyof typeof TIER_WORDS;
// The icons a step may take, by the names Desktop keeps. VI: Các icon một bước có thể dùng, theo tên mà Desktop lưu.
const ICONS = ['crown', 'user-round-search', 'user-round', 'code-xml', 'scan-eye', 'shield-check', 'flask-conical', 'file-text', 'square-terminal', 'user-check', 'rocket', 'puzzle', 'database', 'languages', 'paintbrush', 'bug', 'wrench', 'send', 'book-text', 'git-branch', 'globe', 'smartphone', 'tag', 'brain'];
const TIERS = Object.keys(TIER_WORDS) as Tier[];
const STRENGTHS: Record<Tier, IconName> = { cheap: 'SignalLow', good: 'SignalMedium', strong: 'SignalHigh', strongest: 'Crown' };
const BUILDERS: Builder[] = ['claude', 'codex', 'antigravity'];
const KNOWN = ['claude', 'codex', 'antigravity', 'opencode'];
const named = (agent: string) => AGENT_NAMES[agent] ?? agent;
const chipOf = ({ kind, icon }: Pick<FlowStep, 'kind' | 'icon'>, size = 28) => <StepChip step={{ kind, icon: icon ?? KINDS[kind].icon }} size={size} />;

type Panel = 'ai' | 'flow' | 'more' | 'diff' | 'project' | { add: { on?: string; after?: string } } | { drop: string; by: string };

export function FlowSetup({ hostId, worktreeId, pills, modes }: { hostId: string; worktreeId: string; pills?: ReactNode; modes: ReactNode }) {
   const { colors } = useColors();
   const side = useSide();
   const view = useStore((state) => state.homes[hostId]);
   const online = useStore((state) => state.status[hostId] === 'online');
   const [picked, setPicked] = useState<string>();
   const projects = onePerProject(view);
   const place = worktreeId === DESK ? (picked ?? projects[0]?.id ?? '') : worktreeId;
   const tree = view?.worktrees.find(({ id }) => id === place);
   const project = placeOn(hostId, place.split('::')[0]);
   const spot = placeOn(hostId, place);
   const setup = useSetups((all) => all[project]);
   const [failed, setFailed] = useState('');
   const [saving, setSaving] = useState(false);
   const [agents, setAgents] = useState<string[]>([]);
   const [panel, setPanel] = useState<Panel>();
   const close = () => setPanel(undefined);
   const lang = language();
   useEffect(() => {
      if (!online || !place) return;
      setFailed('');
      let mine = true;
      load(project, spot).catch((cause) => mine && setFailed(problemText(cause)));
      call<PhoneOpenOptions>(hostId, 'mobile.openOptions').then((found) => mine && setAgents(found.agents.map(({ id }) => id).filter((id) => KNOWN.includes(id))), () => {});
      // The page may be the first one opened, from a notice. VI: Trang này có thể là trang đầu tiên được mở, từ một thông báo.
      if (!getState().usage[hostId]) void loadUsage(hostId);
      return () => void (mine = false);
   }, [online, project, spot]);
   useEffect(() => speak(project, lang), [project, lang, setup?.rev]);
   const flow = setup?.flows[setup.at];
   const used = [...new Set((setup?.offer?.flow ?? flow)?.steps.flatMap(({ agent }) => agent ?? []))].join(' ');
   useEffect(() => {
      if (online && used) for (const agent of used.split(' ')) askModels(placeOn(hostId, agent));
   }, [online, hostId, used]);
   const trial = setup?.trial;
   const goes = !!trial && !trial.end && !Object.values(trial.state).includes('ask');
   useEffect(() => {
      if (!goes) return;
      const timer = setInterval(() => stepTrial(project), 850);
      return () => clearInterval(timer);
   }, [project, goes]);
   if (!setup || !flow) {
      return (
         <Screen lead={<Icon name="Workflow" size={22} color={colors.text} />} subtitle={tree && placeName(tree)}>
            <Connection hostId={hostId} />
            {pills}
            {modes}
            {failed ? <View style={{ padding: 16 }}><Problem text={failed} /></View> : place || !view ? <Skeleton rows={4} /> : <Empty title={t('No project here yet')}>{t('A flow belongs to a Git project. Add one on the computer first.')}</Empty>}
         </Screen>
      );
   }
   const { offer } = setup;
   const live = !offer && !trial;
   const dirty = isDirty(setup);
   const keep = async () => {
      buzz();
      setSaving(true);
      await save(project, spot);
      setSaving(false);
      if (!useSetups.getState()[project]?.problem) toast(t('Saved. It is used from the next task on.'));
   };
   const put = (kind: StepKind, where: { on?: string; after?: string }) => {
      close();
      edit(project, (own) => ({ pick: add(own, kind, lang, where).id, wire: '' }));
   };
   // The plus below goes on from the last step. VI: Dấu cộng ở dưới nối tiếp từ bước cuối.
   const last = columns(flow).flat().filter((id) => !from(flow, id).length).at(-1);
   const dropped = (id: string, onto: Target) => ('on' in onto ? edit(project, (own) => void moveInto(own, id, onto.on)) : setPanel({ drop: id, by: onto.by }));
   const hints = live ? advice(flow) : [];
   return (
      <Screen
         lead={<Icon name="Workflow" size={22} color={colors.text} />}
         subtitle={tree && placeName(tree)}
         right={
            <>
               {dirty && !offer ? <Button small variant="primary" label={t('Save')} busy={saving} disabled={!online} onPress={() => void keep()} /> : <NeedsButton />}
               <IconButton name="SlidersHorizontal" label={t('More')} onPress={() => setPanel('more')} />
            </>
         }
         footer={
            offer ? <OfferBar project={project} setup={setup} differ={() => setPanel('diff')} />
            : trial ? <TrialBar project={project} setup={setup} />
            : (
               <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, paddingBottom: 8, borderTopWidth: 1, borderColor: colors.border }}>
                  <Pressable accessibilityRole="button" onPress={() => setPanel('ai')} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, paddingHorizontal: 16, borderRadius: 999, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card }}>
                     {setup.building ? <StepGlyph state="run" /> : <AgentIcon agent={setup.agent ?? 'claude'} size={18} />}
                     <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 14, lineHeight: 20, color: colors.muted }}>{setup.building ? t('{0} is drawing the flow', named(setup.agent ?? '')) : t('Ask an agent to build the flow')}</Text>
                  </Pressable>
                  <IconButton round primary name="Plus" size={23} label={t('Add a step')} onPress={() => setPanel({ add: last ? { after: last } : {} })} />
               </View>
            )
         }
      >
         <Connection hostId={hostId} />
         {setup.problem && (
            <View style={{ flexDirection: 'row', alignItems: 'center', paddingLeft: 16, backgroundColor: colors.removedFill }}>
               <View style={{ flex: 1, paddingVertical: 8 }}><Problem text={say(setup.problem)} /></View>
               <IconButton name="X" size={18} quiet label={t('Close')} onPress={() => change(project, { problem: undefined })} />
            </View>
         )}
         {setup.note && <Text accessibilityLiveRegion="polite" style={{ paddingHorizontal: 16, paddingVertical: 8, fontSize: 14, lineHeight: 20, color: colors.attention }}>{say(setup.note)}</Text>}
         {!side && pills}
         <View style={{ flexDirection: side ? 'row' : 'column' }}>
            {modes}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: side ? 1 : 0, flexShrink: side ? 1 : 0 }} contentContainerStyle={{ gap: 7, paddingHorizontal: 12, paddingBottom: 8 }}>
               {worktreeId === DESK && <FlowTab icon="Folder" label={tree?.repo ?? ''} press={() => setPanel('project')} />}
               {setup.flows.map((one, index) => <FlowTab key={index} here={index === setup.at} icon={one.main ? 'Star' : undefined} label={one.name} about={one.main ? t('{0}, the default', one.name) : one.name} press={() => goTo(project, index)} />)}
               <FlowTab
                  icon="Plus"
                  label={t('New')}
                  about={t('New flow')}
                  press={() => {
                     change(project, { offer: undefined, trial: undefined });
                     edit(project, (_, flows) => (flows.push({ name: unused(t('New flow'), flows), use: '', steps: [], links: [] }), { at: flows.length - 1, pick: '', wire: '' }));
                  }}
               />
            </ScrollView>
         </View>
         <FlowBoard
            key={`${project} ${setup.at}`}
            hostId={hostId}
            setup={setup}
            step={(id) => change(project, { pick: id, wire: '' })}
            wire={(id) => change(project, { wire: id, pick: '' })}
            plus={(where) => setPanel({ add: where })}
            drop={dropped}
         >
            {live && <Text prose style={{ paddingVertical: 4, textAlign: 'center', fontSize: 13, lineHeight: 18, color: colors.muted }}>{flow.steps.length ? t('Tap to change. Hold a step and drag it to move it.') : t('No steps yet. Press the plus, or ask an agent to build it.')}</Text>}
            {!!hints.length && !!flow.steps.length && <Button small variant="ghost" icon="CircleAlert" label={hints.length === 1 ? t('1 thing to look at') : t('{0} things to look at', hints.length)} onPress={() => setPanel('flow')} />}
         </FlowBoard>
         <EditSheet hostId={hostId} project={project} setup={setup} flow={flow} agents={agents} />
         <Sheet title={typeof panel !== 'object' || !('add' in panel) ? '' : panel.add.on ? t('Add a step in between') : panel.add.after ? t('Add the next step') : t('Add a step')} open={typeof panel === 'object' && 'add' in panel} close={close}>
            {(Object.keys(KINDS) as StepKind[]).map((kind) => <SheetRow key={kind} icon={chipOf({ kind })} label={say(KINDS[kind].name)} about={say(HINTS[kind])} onPress={() => put(kind, typeof panel === 'object' && 'add' in panel ? panel.add : {})} />)}
         </Sheet>
         <DropSheet project={project} flow={flow} panel={panel} close={close} />
         <FlowSheet project={project} setup={setup} flow={flow} open={panel === 'flow'} close={close} />
         <HelperSheet hostId={hostId} project={project} spot={spot} setup={setup} agents={agents} online={online} open={panel === 'ai'} close={close} />
         <Sheet title={t('What differs')} open={panel === 'diff' && !!offer} close={close}>{offer && <Differences now={flow} offer={offer as Proposal & { flow: Board }} />}</Sheet>
         <Sheet title={t('Project')} open={panel === 'project'} close={close}>
            {projects.map(({ id, repo }) => <SheetRow key={id} icon={<Icon name="Folder" color={colors.muted} />} label={repo} checked={id === place} onPress={() => (setPicked(id), close())} />)}
         </Sheet>
         <Sheet title={t('Flow')} open={panel === 'more'} close={close}>
            {(
               [
                  ['Play', t('Try it out'), !live || !flow.steps.length, () => startTrial(project)],
                  ['Undo2', t('Undo'), !live || !setup.past.length, () => undo(project)],
                  ['Redo2', t('Redo'), !live || !setup.redo.length, () => undo(project, 'redo')],
                  ['SlidersHorizontal', t('Name, and when to use it'), !live, () => setPanel('flow')],
                  [
                     'RotateCcw', t('Discard what is not saved'), !dirty || !online, () =>
                        question(t('Discard what is not saved?'), t('The flows go back to what is saved on the computer.'), [
                           { text: t('Cancel'), style: 'cancel' },
                           { text: t('Discard'), style: 'destructive', onPress: () => void load(project, spot, true).catch((cause) => toast(problemText(cause))) },
                        ]),
                  ],
               ] as [IconName, string, boolean, () => void][]
            ).map(([icon, label, off, run]) => <SheetRow key={icon} icon={<Icon name={icon} color={colors.text} />} label={label} disabled={off} onPress={() => (close(), run())} />)}
         </Sheet>
      </Screen>
   );
}

function FlowTab({ icon, label, about = label, here, press }: { icon?: IconName; label: string; about?: string; here?: boolean; press: () => void }) {
   const { colors } = useColors();
   return (
      <Pressable accessibilityRole="button" accessibilityLabel={about} accessibilityState={{ selected: !!here }} onPress={press} hitSlop={{ top: 4, bottom: 4 }} style={{ flexDirection: 'row', alignItems: 'center', gap: 7, minHeight: 38, maxWidth: 220, paddingHorizontal: 13, borderRadius: 12, borderWidth: 1.5, borderColor: here ? colors.muted : 'transparent', backgroundColor: here ? colors.card : colors.subtle }}>
         {icon && <Icon name={icon} size={14} color={here ? colors.text : colors.muted} />}
         <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 13, lineHeight: 18, color: here ? colors.text : colors.muted }}>{label}</Text>
      </Pressable>
   );
}

/* ---- what is typed and chosen ---- */
const TALLEST = 44;
const useBox = () => {
   const { colors } = useColors();
   return { borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card } as const;
};
const Label = ({ children }: { children: string }) => <Text style={{ fontSize: 13, lineHeight: 18, color: useColors().colors.muted }}>{children}</Text>;

function Line({ label, value, most, tall, holder, set }: { label: string; value: string; most: number; tall?: boolean; holder?: string; set: (text: string) => void }) {
   const { colors } = useColors();
   const box = useBox();
   const field = useId();
   const [text, setText] = useState(value);
   return (
      <View style={{ gap: 5 }}>
         <Label>{label}</Label>
         <TextInput
            prose={tall}
            accessibilityLabel={label}
            placeholder={holder}
            placeholderTextColor={colors.muted}
            value={text}
            maxLength={most}
            multiline={tall}
            onChangeText={(next) => {
               setText(next);
               typed(field, () => set(next));
            }}
            style={[box, { minHeight: tall ? 88 : TALLEST, maxHeight: 200, paddingHorizontal: 10, paddingVertical: 10, textAlignVertical: tall ? 'top' : 'center', fontSize: 14, lineHeight: 20, color: colors.text }]}
         />
      </View>
   );
}

// A box that shows what is chosen and opens the choices. VI: Một ô hiện lựa chọn hiện tại và mở ra danh sách để chọn.
function Pick({ label, icon, value, about, aside, press }: { label?: string; icon: ReactNode; value: string; about?: string; aside?: ReactNode; press: () => void }) {
   const { colors } = useColors();
   const box = useBox();
   return (
      <View style={{ gap: 5 }}>
         {!!label && <Label>{label}</Label>}
         <Pressable accessibilityRole="button" accessibilityLabel={[label, value, about].filter(Boolean).join(', ')} onPress={press} style={[box, { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: TALLEST, paddingHorizontal: 9 }]}>
            {icon}
            <Text numberOfLines={1} style={{ flex: 1, fontSize: 14, lineHeight: 20, color: colors.text }}>{value}</Text>
            {!!about && <Text style={{ fontSize: 13, lineHeight: 18, color: colors.muted }}>{about}</Text>}
            {aside}
            {!about && <Icon name="ChevronDown" size={14} color={colors.muted} />}
         </Pressable>
      </View>
   );
}
// Two boxes to a row, one when the letters are very large or the screen is very narrow. VI: Hai ô một hàng, còn một ô khi chữ rất to hoặc màn rất hẹp.
function Two({ children }: { children: ReactNode[] }) {
   const { width, fontScale } = useWindowDimensions();
   const one = fontScale > 1.3 || width < 330;
   return (
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 12 }}>
         {children.map((child, index) => child && <View key={index} style={{ width: one ? '100%' : '48.5%' }}>{child}</View>)}
      </View>
   );
}

type Choice = { value: string; label: string; about?: string; icon: ReactNode; right?: ReactNode };
type Choosing = { title: string; choices: Choice[]; value?: string; empty?: string; pick: (value: string) => void };
// The choices slide up over the sheet they belong to, which stays as it was scrolled. VI: Danh sách lựa chọn trượt lên trên bảng của nó, và bảng đó giữ nguyên chỗ đang cuộn.
function ChoiceSheet({ of, close }: { of?: Choosing; close: () => void }) {
   const { colors } = useColors();
   return (
      <Sheet title={of?.title ?? ''} open={!!of} close={close}>
         {of && !of.choices.length && <Text prose style={{ padding: 16, fontSize: 14, lineHeight: 20, color: colors.muted }}>{of.empty}</Text>}
         {of?.choices.map(({ value, label, about, icon, right }) => (
            <SheetRow
               key={value}
               icon={icon}
               label={label}
               about={about}
               right={right}
               checked={value === of.value}
               onPress={() => {
                  close();
                  of.pick(value);
               }}
            />
         ))}
      </Sheet>
   );
}
// How much an agent's plan has left, once the computer has told; it is that agent's fullest window that counts.
// VI: Gói của một agent còn bao nhiêu, khi máy tính đã cho biết; tính theo cửa sổ dùng nhiều nhất của agent đó.
function useLeft(hostId: string) {
   const usage = useStore((state) => state.usage[hostId]);
   return (agent: string) => {
      const one = Array.isArray(usage) ? usage.find((plan) => plan.agent === agent) : undefined;
      return one?.windows.length && !one.problem ? t('Signed in · {0}% of the plan left', Math.max(0, Math.round(100 - Math.max(...one.windows.map(({ usedPercent }) => usedPercent))))) : undefined;
   };
}

function EditSheet({ hostId, project, setup, flow, agents }: { hostId: string; project: string; setup: Setup; flow: Board; agents: string[] }) {
   const link = flow.links.find(({ id }) => id === setup.wire);
   const step = find(flow, setup.pick) as Placed | undefined;
   return (
      <Sheet title={link ? t('Edit the line') : t('Edit the step')} open={!setup.offer && !setup.trial && !!(link || step)} close={() => change(project, { pick: '', wire: '' })}>
         <View style={{ gap: 12, paddingHorizontal: 16, paddingBottom: 6 }}>
            {link ? <LinkFields key={link.id} project={project} flow={flow} link={link} /> : step && <StepFields key={step.id} project={project} flow={flow} hostId={hostId} step={step} agents={agents} />}
         </View>
      </Sheet>
   );
}
function Head({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
   const { colors } = useColors();
   return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
         {icon}
         <Text accessibilityRole="header" numberOfLines={1} style={{ flex: 1, fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.text }}>{title}</Text>
         {children}
      </View>
   );
}

function LinkFields({ project, flow, link }: { project: string; flow: Board; link: FlowLink }) {
   const { colors } = useColors();
   const [choosing, setChoosing] = useState<'kind' | 'rounds'>();
   const [a, b] = [find(flow, link.a)!, find(flow, link.b)!];
   const set = (more: Partial<FlowLink>, same = '') => edit(project, (own) => void Object.assign(own.links.find(({ id }) => id === link.id) ?? {}, more), same);
   const mark = (kind: FlowLink['kind']) => <Icon name={LINKS[kind]} size={18} color={kind === 'fail' ? colors.attention : colors.text} />;
   const turns = <Icon name="Repeat2" size={18} color={colors.text} />;
   const lists: Record<'kind' | 'rounds', Choosing> = {
      kind: { title: t('Follow this line'), value: link.kind, choices: kindsOf(flow, link).map((kind) => ({ value: kind, label: say(LINK_WORDS[kind][0]), about: say(LINK_WORDS[kind][1]), icon: mark(kind) })), pick: (kind) => set({ kind: kind as FlowLink['kind'] }) },
      rounds: { title: t('How many rounds before you are asked'), value: String(link.rounds), choices: Array.from({ length: MOST_ROUNDS }, (_, index) => ({ value: String(index + 1), label: many(index + 1, 'round'), about: index === 2 ? t('Recommended') : undefined, icon: turns })), pick: (rounds) => set({ rounds: Number(rounds) }) },
   };
   const name = (step: FlowStep) => <>{chipOf(step, 24)}<Text style={{ flexShrink: 1, fontSize: 14, lineHeight: 20, color: colors.text }}>{say(nameOf(step))}</Text></>;
   return (
      <>
         <Head icon={mark(link.kind)} title={t('This line')}>
            <IconButton round name="Trash2" size={18} label={t('Remove the line')} onPress={() => edit(project, (own) => ((own.links = own.links.filter(({ id }) => id !== link.id)), { wire: '' }))} />
         </Head>
         <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
            {name(a)}
            <Icon name="ArrowRight" size={16} color={colors.muted} />
            {name(b)}
         </View>
         <Pick label={lists.kind.title} icon={mark(link.kind)} value={say(LINK_WORDS[link.kind][0])} press={() => setChoosing('kind')} />
         {link.kind === 'fail' && <Pick label={lists.rounds.title} icon={turns} value={many(link.rounds ?? 3, 'round')} press={() => setChoosing('rounds')} />}
         {link.kind === 'if' && <Line tall label={t('Condition')} holder={t('For example: the change touches src/stock')} value={link.text ?? ''} most={300} set={(text) => set({ text }, `if ${link.id}`)} />}
         <ChoiceSheet of={choosing && lists[choosing]} close={() => setChoosing(undefined)} />
      </>
   );
}

function StepFields({ hostId, project, flow, step, agents }: { hostId: string; project: string; flow: Board; step: Placed; agents: string[] }) {
   const { colors } = useColors();
   const [choosing, setChoosing] = useState<string>();
   const left = useLeft(hostId);
   const model = useModelName(hostId, step);
   const offered = useOffered((all) => all[placeOn(hostId, step.agent ?? '')]);
   const set = (more: Partial<FlowStep>, same = '') =>
      edit(project, (own) => {
         const one = find(own, step.id);
         if (!one) return;
         Object.assign(one, more);
         for (const key of Object.keys(more) as (keyof FlowStep)[]) if (one[key] === undefined) delete one[key];
      }, same);
   const gate = step.kind === 'gate';
   // The lead is the chat the task is given to, so its agent and access are chosen there. VI: Trưởng nhóm là chat nhận task, nên agent và quyền của nó được chọn ở đó.
   const works = !gate && step.kind !== 'in';
   const waits = holds(flow, step);
   const forced = waits && !step.hold;
   const models = (offered?.models ?? []).filter(({ value }) => value !== 'default');
   const used = step.model ?? (step.tier && offered?.tiers?.[step.tier]);
   const tierOf = (value?: string) => TIERS.find((tier) => value && offered?.tiers?.[tier] === value);
   const strength = (tier?: Tier) => tier && <Icon name={STRENGTHS[tier]} size={16} color={colors.muted} />;
   const efforts = models.find(({ value }) => value === used)?.efforts ?? models[0]?.efforts ?? (step.agent === 'claude' ? CLAUDE_EFFORTS : []);
   const icon = (name: IconName, ink = colors.text) => <Icon name={name} size={18} color={ink} />;
   const logo = <AgentIcon agent={step.agent} size={18} />;
   const nameAt = (id: string) => say(nameOf(find(flow, id)!));
   const out = flow.links.filter(({ a }) => a === step.id);
   const others = flow.steps.filter(({ id }) => id !== step.id);
   const looks = step.icon ?? KINDS[step.kind].icon;
   const lists: Record<string, Choosing> = {
      agent: {
         title: say(FIELD_NAMES.agent), value: step.agent,
         choices: [...new Set([...agents, ...(step.agent ? [step.agent] : [])])].map((id) => ({ value: id, label: named(id), about: agents.length && !agents.includes(id) ? t('Not on this computer') : left(id), icon: <AgentIcon agent={id} size={18} /> })),
         pick: (agent) => agent !== step.agent && set({ agent: agent as FlowStep['agent'], model: undefined, effort: undefined, tier: step.tier ?? KINDS[step.kind].tier ?? 'good', ...(step.access === 'auto' && agent !== 'claude' && { access: 'edit' as const }) }),
      },
      model: {
         title: say(FIELD_NAMES.model), value: used, empty: t('The list of models is not known yet.'),
         choices: models.map(({ value, label }) => ({ value, label, about: tierOf(value) && say(TIER_WORDS[tierOf(value)!]), icon: logo, right: strength(tierOf(value)) })),
         pick: (value) => set(tierOf(value) ? { tier: tierOf(value), model: undefined, effort: undefined } : { model: value, tier: undefined, effort: undefined }),
      },
      effort: {
         title: say(FIELD_NAMES.effort), value: step.effort ?? 'auto',
         choices: [{ value: 'auto', label: t('As the model has it'), icon: icon('Gauge') }, ...efforts.map((value, index) => ({ value, label: effortLabel(value), icon: icon('Brain'), right: <Dots count={index + 1} /> }))],
         pick: (effort) => set({ effort: effort === 'auto' ? undefined : effort }),
      },
      access: {
         title: say(FIELD_NAMES.access), value: step.access,
         choices: ACCESS.filter((one) => one !== 'auto' || step.agent === 'claude').map((one) => ({ value: one, label: say(ACCESS_WORDS[one][0]), about: say(ACCESS_WORDS[one][1]), icon: icon(RIGHTS[one], one === 'full' ? colors.attention : colors.text) })),
         pick: (access) => set({ access: access as StepAccess }),
      },
      when: {
         title: say(FIELD_NAMES.when), value: step.when,
         choices: [{ value: 'always', label: t('Always'), about: t('Every task goes through it'), icon: icon('Play') }, { value: 'lead', label: t('When needed'), about: t('The lead looks at the task and runs it or passes it over'), icon: icon('Split') }],
         pick: (when) => set({ when: when as FlowStep['when'] }),
      },
      join: {
         title: say(FIELD_NAMES.join), value: step.join,
         choices: [{ value: 'all', label: t('All branches'), about: t('Starts when every step before it is done'), icon: icon('Layers') }, { value: 'any', label: t('The first branch'), about: t('Starts as soon as one branch is done'), icon: icon('Zap') }],
         pick: (way) => set({ join: way as FlowStep['join'] }),
      },
      to: {
         title: t('Join to another step'), empty: t('There is no step left to join.'),
         choices: others.filter(({ id }) => !out.some(({ b }) => b === id)).map((one) => ({ value: one.id, label: say(nameOf(one)), about: after(flow, one.id).has(step.id) ? t('Goes back when not good enough') : t('Goes on when done'), icon: chipOf(one) })),
         pick: (to) => edit(project, (own) => ({ wire: join(own, step.id, to)?.id ?? '', pick: '' })),
      },
      // The same as holding and dragging it, for whoever cannot. VI: Tương đương với giữ và kéo, cho người không làm được động tác đó.
      move: {
         title: t('Move it'), empty: t('There is nowhere else to put it.'),
         choices: [
            ...flow.links.filter(({ a, b, kind }) => kind !== 'fail' && a !== step.id && b !== step.id).map(({ id, a, b }) => ({ value: `on ${id}`, label: t('Between {0} and {1}', nameAt(a), nameAt(b)), icon: icon('Plus') })),
            ...others.map((one) => ({ value: `by ${one.id}`, label: t('Side by side with {0}', say(nameOf(one))), icon: icon('Layers') })),
         ],
         pick: (where) => edit(project, (own) => (where.startsWith('on ') ? moveInto(own, step.id, where.slice(3)) : beside(own, step.id, where.slice(3)))),
      },
   };
   const box = (key: string, aside?: ReactNode) => {
      const { title, value, choices } = lists[key];
      const now = choices.find((one) => one.value === value);
      return <Pick key={key} label={title} icon={now?.icon ?? logo} value={key === 'model' ? model || '–' : now?.label ?? value ?? '–'} aside={aside} press={() => setChoosing(key)} />;
   };
   const small = (words: string) => <Text prose style={{ fontSize: 14, lineHeight: 20, color: colors.muted }}>{words}</Text>;
   return (
      <>
         <Head icon={chipOf(step)} title={say(nameOf(step))}>
            <IconButton name="Copy" size={18} label={t('Duplicate the step')} onPress={() => edit(project, (own) => ({ pick: twin(own, step.id, language()).id }))} />
            <IconButton name="Trash2" size={18} label={t('Remove the step')} onPress={() => edit(project, (own) => (drop(own, step.id), { pick: '' }))} />
         </Head>
         <Two>
            {[
               <Line key="name" label={t('Name of the step')} holder={say(KINDS[step.kind].name)} value={step.name} most={60} set={(name) => set({ name }, `name ${step.id}`)} />,
               <Pick key="icon" label={t('Icon')} icon={<Icon name={iconOf(looks)} size={18} color={colors.text} />} value={t('Change the icon')} press={() => setChoosing('icon')} />,
               ...(works ? [box('agent'), box('model', strength(step.tier ?? tierOf(step.model))), box('effort'), box('access'), box('when'), into(flow, step.id).length > 1 && box('join')] : []),
            ]}
         </Two>
         {gate && small(t('The flow stops here until you press. No agent can approve it.'))}
         {step.kind === 'in' && small(t('The lead is the chat given the task. Its agent and access are chosen when the task is given.'))}
         <Line tall label={gate ? t('What you look at here') : t('Instructions for the agent')} holder={t('What to do, what not to do, when it is done')} value={step.what} most={4000} set={(what) => set({ what }, `what ${step.id}`)} />
         {!!step.src && <Source src={step.src} />}
         {!gate && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
               {icon('Lock')}
               <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 14, lineHeight: 20, color: colors.text }}>{t('Wait for my approval before it starts')}</Text>
                  {forced && <Text prose style={{ fontSize: 13, lineHeight: 18, color: colors.muted }}>{t('A deploy always needs your approval. With a “You approve” gate right before it, it does not ask again here.')}</Text>}
               </View>
               <Toggle accessibilityLabel={t('Wait for my approval before it starts')} value={waits} disabled={forced} onValueChange={() => set({ hold: step.hold ? undefined : true })} />
            </View>
         )}
         <View style={{ gap: 7 }}>
            <Label>{t('Goes on to')}</Label>
            {out.map((one) => <Pick key={one.id} icon={icon(LINKS[one.kind], one.kind === 'fail' ? colors.attention : colors.text)} value={nameAt(one.b)} about={say(LINK_WORDS[one.kind][0])} press={() => change(project, { wire: one.id, pick: '' })} />)}
            <Pick icon={icon('Plus')} value={lists.to.title} press={() => setChoosing('to')} />
         </View>
         <Pick icon={icon('ArrowLeftRight')} value={lists.move.title} press={() => setChoosing('move')} />
         <ChoiceSheet of={choosing ? lists[choosing] : undefined} close={() => setChoosing(undefined)} />
         <Sheet title={t('Icon')} open={choosing === 'icon'} close={() => setChoosing(undefined)}>
            <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, paddingHorizontal: 16, paddingBottom: 6 }}>
               {ICONS.map((one) => (
                  <Pressable key={one} accessibilityRole="radio" accessibilityLabel={one.replaceAll('-', ' ')} accessibilityState={{ checked: one === looks }} onPress={() => (set({ icon: one }), setChoosing(undefined))} style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 12, borderWidth: 1.5, borderColor: one === looks ? colors.text : 'transparent', backgroundColor: colors.subtle }}>
                     {chipOf({ kind: step.kind, icon: one }, 32)}
                  </Pressable>
               ))}
            </View>
         </Sheet>
      </>
   );
}
function Dots({ count }: { count: number }) {
   const { colors } = useColors();
   return <View style={{ flexDirection: 'row', gap: 3 }}>{Array.from({ length: count }, (_, index) => <View key={index} style={{ width: 5, height: 5, borderRadius: 999, backgroundColor: colors.muted }} />)}</View>;
}

function Source({ src }: { src: string }) {
   const { colors } = useColors();
   return <View style={{ flexDirection: 'row', gap: 8 }}><Icon name="BookText" size={16} color={colors.muted} /><Text prose style={{ flex: 1, fontSize: 13, lineHeight: 18, color: colors.muted }}>{t('Taken from {0}', src)}</Text></View>;
}

// A step let go over another one. VI: Một bước được thả lên bước khác.
function DropSheet({ project, flow, panel, close }: { project: string; flow: Board; panel?: Panel; close: () => void }) {
   const { colors } = useColors();
   const open = typeof panel === 'object' && 'drop' in panel;
   const last = useRef<{ drop: string; by: string }>(undefined);
   if (open) last.current = panel;
   const [one, other] = [find(flow, last.current?.drop ?? ''), find(flow, last.current?.by ?? '')];
   if (!one || !other) return null;
   const [a, b] = [say(nameOf(one)), say(nameOf(other))];
   const back = after(flow, other.id).has(one.id);
   return (
      <Sheet title={a} open={open} close={close}>
         <SheetRow icon={<Icon name="Layers" color={colors.muted} />} label={t('Side by side with {0}', b)} about={t('{0} moves to the same place as {1}', a, b)} onPress={() => (close(), edit(project, (own) => void beside(own, one.id, other.id)))} />
         <SheetRow icon={<Icon name={back ? 'Undo2' : 'ArrowRight'} color={back ? colors.attention : colors.muted} />} label={t('Join {0} to {1}', a, b)} about={back ? t('Goes back when not good enough') : t('Goes on when done')} onPress={() => (close(), edit(project, (own) => ({ wire: join(own, one.id, other.id)?.id ?? '', pick: '' })))} />
      </Sheet>
   );
}

function FlowSheet({ project, setup, flow, open, close }: { project: string; setup: Setup; flow: Board; open: boolean; close: () => void }) {
   const { colors } = useColors();
   const hints = advice(flow);
   return (
      <Sheet title={t('This flow')} open={open} close={close}>
         <View key={setup.at} style={{ gap: 12, paddingHorizontal: 16, paddingBottom: 6 }}>
            <Line label={t('Name of the flow')} value={flow.name} most={60} set={(name) => edit(project, (own) => void (own.name = name), 'flow name')} />
            <Line tall label={t('Use this flow when')} holder={t('For example: wording, documents')} value={flow.use} most={200} set={(use) => edit(project, (own) => void (own.use = use), 'flow use')} />
            {!!hints.length && <Section>{t('Worth a look')}</Section>}
            {hints.map((one) => <Told key={one.en} icon="CircleAlert" ink={colors.attention} words={say(one)} />)}
         </View>
         <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 16, paddingTop: 6 }}>
            <Button small icon="Star" disabled={flow.main} label={flow.main ? t('Is the default') : t('Make it the default')} onPress={() => edit(project, (own, flows) => { for (const one of flows) delete one.main; own.main = true; })} />
            <Button small icon="Copy" label={t('Duplicate')} onPress={() => (close(), edit(project, (own, flows) => { const { main: _, ...copy } = structuredClone(own); flows.push({ ...copy, name: unused(own.name, flows) }); return { at: flows.length - 1 }; }))} />
            <Button small icon="Trash2" disabled={setup.flows.length < 2} label={t('Remove the flow')} onPress={() => (close(), edit(project, (own, flows) => { flows.splice(flows.indexOf(own), 1); if (own.main) flows[0].main = true; return { at: 0 }; }))} />
         </View>
      </Sheet>
   );
}

function Told({ icon, ink, plain, words }: { icon: IconName; ink: string; plain?: boolean; words: string }) {
   const { colors } = useColors();
   return (
      <View accessible style={{ flexDirection: 'row', gap: 8 }}>
         <View style={{ paddingTop: 2 }}><Icon name={icon} size={16} color={ink} /></View>
         <Text prose style={{ flex: 1, fontSize: 14, lineHeight: 20, color: plain || ink === colors.added ? colors.text : ink }}>{words}</Text>
      </View>
   );
}

/* ---- what an agent proposes, and the trial ---- */
function Bar({ icon, title, about, children }: { icon: ReactNode; title: string; about: string; children: ReactNode }) {
   const { colors } = useColors();
   return (
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, padding: 12, paddingBottom: 8, borderTopWidth: 1, borderColor: colors.border }}>
         <View accessible accessibilityLiveRegion="polite" style={{ flexDirection: 'row', flexGrow: 1, flexShrink: 1, flexBasis: 170, alignItems: 'center', gap: 10, paddingHorizontal: 4 }}>
            {icon}
            <View style={{ flex: 1 }}>
               <Text style={{ fontSize: 14, lineHeight: 20, color: colors.text }}>{title}</Text>
               <Text style={{ fontSize: 13, lineHeight: 18, color: colors.muted }}>{about}</Text>
            </View>
         </View>
         {children}
      </View>
   );
}

function OfferBar({ project, setup, differ }: { project: string; setup: Setup; differ: () => void }) {
   const offer = setup.offer!;
   const { added, gone, changed, newLinks, goneLinks } = compare(setup.flows[setup.at]!, offer.flow);
   const parts = offer.fresh
      ? t('A new flow, {0}', many(offer.flow.steps.length, 'step'))
      : [added.length && t('{0} new', added.length), gone.length && t('{0} removed', gone.length), Object.keys(changed).length && t('{0} altered', Object.keys(changed).length), !!(newLinks.length + goneLinks.length) && t('other lines')].filter(Boolean).join(', ');
   return (
      <Bar icon={<AgentIcon agent={offer.by} size={20} />} title={t('{0} proposes', named(offer.by))} about={parts}>
         <Button variant="primary" label={t('Apply')} onPress={() => (buzz(), take(project))} />
         <Button variant="secondary" label={t('Drop it')} onPress={() => refuse(project)} />
         <Button style={{ flexGrow: 1 }} label={t('See what differs')} onPress={differ} />
      </Bar>
   );
}
function TrialBar({ project, setup }: { project: string; setup: Setup }) {
   const { colors } = useColors();
   const trial = setup.trial!;
   const waiting = setup.flows[setup.at]!.steps.find(({ id }) => trial.state[id] === 'ask');
   return (
      <Bar
         icon={waiting ? <Icon name="UserCheck" color={colors.attention} /> : trial.end ? <Icon name="CircleCheck" color={colors.added} /> : <StepGlyph state="run" size={20} />}
         title={waiting ? t('{0}: waits for you', say(nameOf(waiting))) : trial.end ? t('The trial is over') : t('Trying it out')}
         about={waiting ? t('The flow stops here until you press') : t('No agent is called')}
      >
         {waiting && <Button variant="primary" label={t('Approve')} onPress={() => (buzz(), allowTrial(project))} />}
         <Button variant="secondary" label={trial.end ? t('Go on editing') : t('Stop')} onPress={() => change(project, { trial: undefined })} />
      </Bar>
   );
}

// Every step a proposal adds, changes or takes away, with the words it would run on: what the person reads before they apply it.
// VI: Mọi bước mà đề xuất thêm, đổi hoặc bỏ, kèm lời nó sẽ chạy theo: điều người dùng đọc trước khi áp dụng.
function Differences({ now, offer }: { now: Board; offer: Proposal & { flow: Board } }) {
   const { colors } = useColors();
   const { flow, fresh } = offer;
   const { added, gone, changed, newLinks, goneLinks } = compare(now, flow);
   const lang = language();
   const small = (words: string) => <Text style={{ fontSize: 13, lineHeight: 18, color: colors.muted }}>{words}</Text>;
   const card = (step: FlowStep, mark: string, ink: string, children?: ReactNode) => (
      <View key={`${mark} ${step.id}`} style={{ gap: 6, padding: 10, borderRadius: 12, borderWidth: 1, borderColor: ink }}>
         <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            {chipOf(step, 24)}
            <Text style={{ flex: 1, fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.text }}>{say(nameOf(step))}</Text>
            <Text style={{ fontSize: 13, lineHeight: 18, color: ink }}>{mark}</Text>
         </View>
         {children}
      </View>
   );
   return (
      <View style={{ gap: 10, paddingHorizontal: 16, paddingBottom: 6 }}>
         {fresh && small(t('A new flow, “{0}”. The flows you have stay as they are.', flow.name))}
         {offer.notes.map((one) => <Told key={one.en} icon="Lock" ink={colors.attention} words={say(one)} />)}
         {flow.steps.filter(({ id }) => fresh || added.includes(id)).map((step) => card(step, t('new'), colors.added, (
            <>
               {!!runsOn(flow, step, lang, named) && small(runsOn(flow, step, lang, named))}
               {!!step.what && <Text prose style={{ fontSize: 14, lineHeight: 20, color: colors.text }}>{step.what}</Text>}
               {!!step.src && <Source src={step.src} />}
            </>
         )))}
         {!fresh && Object.entries(changed).map(([id, fields]) => {
            const [old, next] = [find(now, id)!, find(flow, id)!];
            return card(next, t('changed'), colors.link, fields.map((field) => (
               <Text key={field} prose style={{ fontSize: 14, lineHeight: 20, color: colors.text }}>
                  <Text style={{ color: colors.muted }}>{`${say(FIELD_NAMES[field])}: `}</Text>
                  <Text style={{ color: colors.muted, textDecorationLine: 'line-through' }}>{valueOf(old, field, lang, named)}</Text>
                  {` → ${valueOf(next, field, lang, named)}`}
               </Text>
            )));
         })}
         {!fresh && gone.map((id) => card(find(now, id)!, t('taken out'), colors.removed))}
         {!fresh && !!(newLinks.length + goneLinks.length) && <Section>{t('Lines')}</Section>}
         {!fresh && newLinks.map((id) => <Text key={`+${id}`} style={{ fontSize: 14, lineHeight: 20, color: colors.added }}>{`+ ${lineOf(flow, id, lang)}`}</Text>)}
         {!fresh && goneLinks.map((id) => <Text key={`-${id}`} style={{ fontSize: 14, lineHeight: 20, color: colors.removed }}>{`− ${lineOf(now, id, lang)}`}</Text>)}
      </View>
   );
}

function HelperSheet({ hostId, project, spot, setup, agents, online, open, close }: { hostId: string; project: string; spot: string; setup: Setup; agents: string[]; online: boolean; open: boolean; close: () => void }) {
   const { colors } = useColors();
   const [text, setText] = useState(setup.words);
   const [choosing, setChoosing] = useState(false);
   const left = useLeft(hostId);
   const box = useBox();
   const typing = useTyping();
   const side = useSide();
   const { height, fontScale } = useWindowDimensions();
   // Little room is left for the talk then, so what is offered goes on one line that scrolls. VI: Khi đó cuộc nói chuyện còn ít chỗ, nên các gợi ý nằm trên một hàng cuộn ngang.
   const tight = typing || side || height < (setup.talk.length ? 700 : 600) || fontScale > 1.3;
   const kept = useRef(text);
   kept.current = text;
   useEffect(() => () => change(project, { words: kept.current }), [project]);
   const { talk, building } = setup;
   const usable = BUILDERS.filter((one) => agents.includes(one));
   const agent = setup.agent && usable.includes(setup.agent) ? setup.agent : usable[0];
   useEffect(() => {
      if (agent && agent !== setup.agent && !building) change(project, { agent });
   }, [agent, setup.agent, building, project]);
   const off = !!building || !online || !!setup.trial;
   const send = (words: string, guides = false) => {
      buzz();
      if (words === text) setText('');
      void build(project, spot, words, guides);
   };
   const scan = () => send(t('Build a flow from the guides of this project'), true);
   const ideas = [t('Urgent fix: code, run tests, I approve, deploy'), t('Add running the tests after the code'), t('Take the analyst out'), t('Let Codex do the security review')];
   const chips = [...ideas.map((one) => [one, () => send(one)] as const), ...(talk.length || tight ? [[t('From the project’s guides'), scan] as const] : [])].map(([words, press]) => (
      <Pressable key={words} accessibilityRole="button" disabled={off} onPress={press} style={[box, { justifyContent: 'center', maxWidth: tight ? undefined : '100%', minHeight: 40, paddingHorizontal: 10, paddingVertical: 6, opacity: off ? 0.5 : 1 }]}>
         <Text style={{ fontSize: 13, lineHeight: 18, color: colors.text }}>{words}</Text>
      </Pressable>
   ));
   return (
      <Sheet
         title={t('Ask an agent to build it')}
         open={open}
         close={close}
         stick={!!talk.length}
         footer={
            agent && (
               <View style={{ gap: 8, paddingTop: 8, paddingHorizontal: 12 }}>
                  {!talk.length && !tight && (
                     <Pressable accessibilityRole="button" disabled={off} onPress={scan} style={[box, { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderWidth: 1.5, borderColor: colors.link, opacity: off ? 0.5 : 1 }]}>
                        <Icon name="FolderSearch" color={colors.link} />
                        <View style={{ flex: 1 }}>
                           <Text style={{ fontSize: 14, lineHeight: 20, color: colors.text }}>{t('Build it from the project’s guides')}</Text>
                           <Text style={{ fontSize: 13, lineHeight: 18, color: colors.muted }}>{t('AGENTS.md, CLAUDE.md, release documents, CI files. Their text goes to the agent you choose')}</Text>
                        </View>
                     </Pressable>
                  )}
                  {tight ? <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 6 }}>{chips}</ScrollView> : <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>{chips}</View>}
                  {setup.offer && !building && <Button wide variant="primary" label={t('See it on the chart')} onPress={close} />}
                  <View style={[box, { flexDirection: 'row', alignItems: 'flex-end', borderRadius: 16, paddingHorizontal: 4 }]}>
                     <Pressable accessibilityRole="button" accessibilityLabel={t('The agent that builds: {0}', named(agent))} disabled={!!building} onPress={() => setChoosing(true)} style={{ flexDirection: 'row', alignItems: 'center', gap: 5, height: 48, paddingHorizontal: 10 }}>
                        <AgentIcon agent={agent} size={18} />
                        <Icon name="ChevronDown" size={14} color={colors.muted} />
                     </Pressable>
                     <TextInput prose multiline accessibilityLabel={t('Describe the flow you want')} placeholder={t('Describe the flow you want')} placeholderTextColor={colors.muted} maxLength={4000} value={text} onChangeText={setText} style={{ flex: 1, minHeight: 48, maxHeight: 130, paddingHorizontal: 4, paddingVertical: 12, fontSize: 16, lineHeight: 22, color: colors.text }} />
                     <View style={{ paddingVertical: 2 }}>{building ? <IconButton round name="Square" label={t('Stop the agent')} onPress={() => stopBuild(project)} /> : <IconButton round primary name="ArrowUp" label={t('Send')} disabled={off || !text.trim()} onPress={() => send(text)} />}</View>
                  </View>
               </View>
            )
         }
      >
         <View style={{ gap: 12, paddingHorizontal: 16, paddingBottom: 10 }}>
            {!agent && <Text prose style={{ fontSize: 14, lineHeight: 20, color: colors.muted }}>{t('Claude Code, Codex or Antigravity must be installed on the computer to build a flow.')}</Text>}
            {!!agent && !talk.length && (
               <>
                  <View style={{ flexDirection: 'row', gap: 12, paddingTop: 6 }}>{usable.map((one) => <AgentIcon key={one} agent={one} size={24} />)}</View>
                  <Text prose style={{ fontSize: 16, lineHeight: 22, fontWeight: '600', color: colors.text }}>{t('Say what flow you want, the agent draws it')}</Text>
                  <Text prose style={{ fontSize: 14, lineHeight: 20, color: colors.muted }}>{t('The agent only proposes. You see it on the chart before you apply it.')}</Text>
               </>
            )}
            {talk.map((said, index) =>
               said.me !== undefined ? (
                  <View key={index} style={{ alignSelf: 'flex-end', maxWidth: '90%', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12, backgroundColor: colors.subtle }}><Text prose style={{ fontSize: 14, lineHeight: 21, color: colors.text }}>{said.me}</Text></View>
               ) : (
                  <View key={index} style={{ gap: 8 }}>
                     {said.reads?.map((one) => (
                        <View key={one} accessible style={[box, { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 36, paddingHorizontal: 12, paddingVertical: 6 }]}>
                           <Icon name="BookText" size={16} color={colors.muted} />
                           <Text style={{ fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.text }}>{t('Read')}</Text>
                           <Text numberOfLines={1} ellipsizeMode="middle" style={{ flex: 1, fontSize: 14, lineHeight: 20, color: colors.muted }}>{one}</Text>
                        </View>
                     ))}
                     <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}><AgentIcon agent={said.by} size={16} /><Text style={{ fontSize: 13, lineHeight: 18, color: colors.muted }}>{named(said.by ?? '')}</Text></View>
                     {!!said.text && <Text prose style={{ fontSize: 14, lineHeight: 21, color: colors.text }}>{said.text}</Text>}
                     {said.list?.map((one) => <Told key={one} icon="Check" ink={colors.added} words={one} />)}
                     {!!said.ask && <View style={{ padding: 12, borderRadius: 12, backgroundColor: mix(colors.attention, colors.page, 0.09) }}><Told icon="ShieldQuestion" ink={colors.attention} plain words={said.ask} /></View>}
                     {said.notes?.map((one) => <Told key={one.en} icon="Lock" ink={colors.attention} words={say(one)} />)}
                     {said.problem && <Problem text={say(said.problem)} />}
                  </View>
               )
            )}
            {building && (
               <View accessible accessibilityLiveRegion="polite" style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <StepGlyph state="run" />
                  <Text style={{ flex: 1, fontSize: 14, lineHeight: 20, color: colors.muted }}>{building.guides ? t('{0} is reading the guides and drawing the flow', named(setup.agent ?? '')) : t('{0} is drawing the flow', named(setup.agent ?? ''))}</Text>
               </View>
            )}
         </View>
         <ChoiceSheet close={() => setChoosing(false)} of={choosing ? { title: t('The agent that builds'), value: agent, choices: usable.map((one) => ({ value: one, label: named(one), about: left(one), icon: <AgentIcon agent={one} size={18} /> })), pick: (one) => change(project, { agent: one as Builder }) } : undefined} />
      </Sheet>
   );
}
