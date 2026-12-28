// Setting up the flows of a project from the phone (DTD-2284): the chart, the sheets that change a step, a line or the flow, the agent that
// proposes one, and the trial. What is on the board is Desktop's own editor (flow-setup.generated.ts); only Save sends it to the computer.
// VI: Thiết lập các quy trình của dự án từ điện thoại (DTD-2284): sơ đồ, các bảng để sửa một bước, một dây hoặc cả quy trình, agent đề xuất quy trình, và
// VI: chạy thử. Thứ đang trên bảng do chính phần sửa quy trình của Desktop giữ (flow-setup.generated.ts); chỉ Lưu mới gửi về máy tính.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Alert, ScrollView, View } from 'react-native';
import { CLAUDE_EFFORTS, effortLabel } from './chat-options';
import { Problem, Words } from './crew';
import { FlowBoard, useModelName } from './flow-board';
import { placeOn, type Builder, type Proposal } from './flow-calls';
import { StepChip, StepGlyph } from './flow-chart';
import { add, advice, beside, compare, drop, join, kindsOf, moveInto, twin, type Board, type Placed } from './flow-edit.generated';
import type { Target } from './flow-place';
import { allowTrial, askModels, build, change, edit, goTo, isDirty, load, refuse, save, speak, startTrial, stepTrial, stopBuild, take, undo, unused, useOffered, useSetups, type Setup } from './flow-setup.generated';
import { ACCESS_WORDS, FAIL_WORDS, FIELD_NAMES, HINTS, LINK_WORDS, lineOf, runsOn, TIER_WORDS, valueOf } from './flow-words.generated';
import { ACCESS, after, columns, find, from, holds, into, KINDS, MOST_ROUNDS, nameOf, type FlowLink, type FlowStep, type StepAccess, type StepKind } from './flow.generated';
import { say } from './flows';
import { buzz } from './haptics';
import { AGENT_NAMES, DESK, onePerProject, placeName, problemText } from './places';
import { Pressable } from './press';
import type { PhoneOpenOptions } from './protocol';
import { call, toast, useSide, useStore } from './store';
import { Text } from './text';
import { useColors } from './theme';
import { AgentIcon, Button, Connection, Empty, Icon, IconButton, PickRow, Screen, Section, Sheet, SheetRow, Skeleton, Toggle, type IconName } from './ui';
import { language, many, t } from './words';

const LINKS: Record<FlowLink['kind'], IconName> = { ok: 'CircleCheck', fail: 'Undo2', if: 'Split' };
const RIGHTS: Record<StepAccess, IconName> = { read: 'Eye', ask: 'ShieldQuestion', edit: 'FilePen', auto: 'Sparkles', full: 'Zap' };
// The icons a step may take, by the names Desktop keeps. VI: Các icon một bước có thể dùng, theo tên mà Desktop lưu.
const ICONS = ['crown', 'user-round-search', 'user-round', 'code-xml', 'scan-eye', 'shield-check', 'flask-conical', 'file-text', 'square-terminal', 'user-check', 'rocket', 'puzzle', 'database', 'languages', 'paintbrush', 'bug', 'wrench', 'send', 'book-text', 'git-branch', 'globe', 'smartphone', 'tag', 'brain'];
const TIERS = Object.keys(TIER_WORDS) as (keyof typeof TIER_WORDS)[];
const BUILDERS: Builder[] = ['claude', 'codex', 'antigravity'];
const KNOWN = ['claude', 'codex', 'antigravity', 'opencode'];
const named = (agent: string) => AGENT_NAMES[agent] ?? agent;
const chipOf = ({ kind, icon }: Pick<FlowStep, 'kind' | 'icon'>, size = 28) => <StepChip step={{ kind, icon: icon ?? KINDS[kind].icon }} size={size} />;

type Panel = 'ai' | 'flow' | 'more' | 'diff' | 'project' | { add: { on?: string; after?: string } } | { drop: string; by: string };

export function FlowSetup({ hostId, worktreeId, modes }: { hostId: string; worktreeId: string; modes: ReactNode }) {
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
               {dirty && !offer && <Button small variant="primary" label={t('Save')} busy={saving} disabled={!online || !!trial} onPress={() => void keep()} />}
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
         <View style={{ flexDirection: side ? 'row' : 'column' }}>
            {modes}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: side ? 1 : 0, flexShrink: 1 }} contentContainerStyle={{ gap: 7, paddingHorizontal: 12, paddingBottom: 8 }}>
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
         <Sheet title={t('Add a step')} open={typeof panel === 'object' && 'add' in panel} close={close}>
            {(Object.keys(KINDS) as StepKind[]).map((kind) => <SheetRow key={kind} icon={chipOf({ kind })} label={say(KINDS[kind].name)} about={say(HINTS[kind])} onPress={() => put(kind, typeof panel === 'object' && 'add' in panel ? panel.add : {})} />)}
         </Sheet>
         <DropSheet project={project} flow={flow} panel={panel} close={close} />
         <FlowSheet project={project} setup={setup} flow={flow} open={panel === 'flow'} close={close} />
         <HelperSheet project={project} spot={spot} setup={setup} agents={agents} online={online} open={panel === 'ai'} close={close} />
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
                        Alert.alert(t('Discard what is not saved?'), t('The flows go back to what is saved on the computer.'), [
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
// Typing changes the board a moment after the last letter, so the chart behind is not drawn anew for each one; nothing typed is lost when the
// sheet closes. VI: Chữ gõ được đưa lên bảng sau chữ cuối một chút, để sơ đồ phía sau không phải vẽ lại theo từng chữ; đóng bảng thì không mất chữ nào.
const PAUSE = 300;
function Line({ label, value, most, tall, holder, set }: { label: string; value: string; most: number; tall?: boolean; holder?: string; set: (text: string) => void }) {
   const { colors } = useColors();
   const [text, setText] = useState(value);
   const waits = useRef<string>(undefined);
   const put = useRef(set);
   put.current = set;
   const flush = useCallback(() => {
      if (waits.current === undefined) return;
      put.current(waits.current);
      waits.current = undefined;
   }, []);
   useEffect(() => {
      const timer = setTimeout(flush, PAUSE);
      return () => clearTimeout(timer);
   }, [text, flush]);
   useEffect(() => flush, [flush]);
   return (
      <View style={{ gap: 6 }}>
         <Text style={{ fontSize: 13, lineHeight: 18, color: colors.muted }}>{label}</Text>
         <Words
            tall={tall}
            label={label}
            holder={holder ?? label}
            single={!tall}
            text={text}
            write={(next) => {
               waits.current = next.slice(0, most);
               setText(waits.current);
            }}
         />
      </View>
   );
}

type Choice = { value: string; label: string; about?: string; icon: ReactNode };
type Choosing = { title: string; choices: Choice[]; value?: string; empty?: string; pick: (value: string) => void };

function EditSheet({ hostId, project, setup, flow, agents }: { hostId: string; project: string; setup: Setup; flow: Board; agents: string[] }) {
   // By its name, so what it offers is always of the flow as it is now. VI: Giữ theo tên, để lựa chọn luôn đúng với quy trình lúc này.
   const [choosing, setChoosing] = useState<string>();
   const [title, setTitle] = useState('');
   const live = !setup.offer && !setup.trial;
   const link = flow.links.find(({ id }) => id === setup.wire);
   const step = find(flow, setup.pick) as Placed | undefined;
   const open = live && !!(link || step);
   useEffect(() => setChoosing(undefined), [setup.pick, setup.wire]);
   // Kept while the sheet goes away. VI: Được giữ trong lúc bảng đang khép lại.
   const last = useRef<{ link?: FlowLink; step?: Placed }>({});
   if (open) last.current = { link, step };
   const shows = last.current.link ? flow.links.find(({ id }) => id === last.current.link!.id) : undefined;
   const stands = last.current.step ? (find(flow, last.current.step.id) as Placed | undefined) : undefined;
   const choose = (key: string, name: string) => {
      setTitle(name);
      setChoosing(key);
   };
   const props = { project, flow, choosing, choose, done: () => setChoosing(undefined) };
   return (
      <Sheet
         title={choosing ? title : last.current.link ? t('This line') : t('This step')}
         open={open}
         close={() => (choosing ? setChoosing(undefined) : change(project, { pick: '', wire: '' }))}
         left={choosing && <IconButton name="ChevronLeft" label={t('Back')} onPress={() => setChoosing(undefined)} />}
      >
         {shows ? <LinkFields key={shows.id} {...props} link={shows} /> : stands ? <StepFields key={stands.id} {...props} hostId={hostId} step={stands} agents={agents} /> : null}
      </Sheet>
   );
}

type FieldsOf = { project: string; flow: Board; choosing?: string; choose: (key: string, title: string) => void; done: () => void };
function Choices({ of, done }: { of: Choosing; done: () => void }) {
   const { colors } = useColors();
   if (!of.choices.length) return <Text prose style={{ padding: 16, fontSize: 14, lineHeight: 20, color: colors.muted }}>{of.empty}</Text>;
   return of.choices.map(({ value, label, about, icon }) => (
      <SheetRow
         key={value}
         icon={icon}
         label={label}
         about={about}
         checked={value === of.value}
         onPress={() => {
            of.pick(value);
            done();
         }}
      />
   ));
}
const Rows = ({ fields, choose }: { fields: Record<string, Choosing>; choose: FieldsOf['choose'] }) => (
   <View style={{ paddingHorizontal: 10 }}>
      {Object.entries(fields).map(([key, { title, choices, value }]) => <PickRow key={key} label={title} value={choices.find((one) => one.value === value)?.label ?? value ?? '–'} onPress={() => choose(key, title)} />)}
   </View>
);

function LinkFields({ project, flow, link, choosing, choose, done }: FieldsOf & { link: FlowLink }) {
   const { colors } = useColors();
   const [a, b] = [find(flow, link.a)!, find(flow, link.b)!];
   const set = (more: Partial<FlowLink>, same = '') => edit(project, (own) => void Object.assign(own.links.find(({ id }) => id === link.id) ?? {}, more), same);
   const fields: Record<string, Choosing> = {
      kind: { title: t('Follow this line'), value: link.kind, choices: kindsOf(flow, link).map((kind) => ({ value: kind, label: say(LINK_WORDS[kind][0]), about: say(LINK_WORDS[kind][1]), icon: <Icon name={LINKS[kind]} color={kind === 'fail' ? colors.attention : colors.muted} /> })), pick: (kind) => set({ kind: kind as FlowLink['kind'] }) },
      ...(link.kind === 'fail' && {
         rounds: { title: t('How many rounds before you are asked'), value: String(link.rounds), choices: Array.from({ length: MOST_ROUNDS }, (_, index) => ({ value: String(index + 1), label: many(index + 1, 'round'), about: index === 2 ? t('Recommended') : undefined, icon: <Icon name="RefreshCw" color={colors.muted} /> })), pick: (rounds: string) => set({ rounds: Number(rounds) }) },
      }),
   };
   if (choosing && fields[choosing]) return <Choices of={fields[choosing]} done={done} />;
   const name = (step: FlowStep) => <>{chipOf(step, 24)}<Text style={{ flexShrink: 1, fontSize: 14, lineHeight: 20, color: colors.text }}>{say(nameOf(step))}</Text></>;
   return (
      <>
         <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingBottom: 6 }}>
            {name(a)}
            <Icon name="ArrowRight" size={16} color={colors.muted} />
            {name(b)}
         </View>
         <Rows fields={fields} choose={choose} />
         {link.kind === 'if' && <View style={{ paddingHorizontal: 16, paddingVertical: 6 }}><Line tall label={t('Condition')} holder={t('For example: the change touches src/stock')} value={link.text ?? ''} most={300} set={(text) => set({ text }, `if ${link.id}`)} /></View>}
         <SheetRow icon={<Icon name="Trash2" color={colors.error} />} ink={colors.error} label={t('Remove the line')} onPress={() => edit(project, (own) => ((own.links = own.links.filter(({ id }) => id !== link.id)), { wire: '' }))} />
      </>
   );
}

function StepFields({ hostId, project, flow, step, agents, choosing, choose, done }: FieldsOf & { hostId: string; step: Placed; agents: string[] }) {
   const { colors } = useColors();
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
   const tierOf = (value: string) => TIERS.find((tier) => offered?.tiers?.[tier] === value);
   const efforts = models.find(({ value }) => value === used)?.efforts ?? models[0]?.efforts ?? (step.agent === 'claude' ? CLAUDE_EFFORTS : []);
   const icon = (name: IconName, ink = colors.muted) => <Icon name={name} color={ink} />;
   const logo = <AgentIcon agent={step.agent} size={20} />;
   const nameAt = (id: string) => say(nameOf(find(flow, id)!));
   const out = flow.links.filter(({ a }) => a === step.id);
   const others = flow.steps.filter(({ id }) => id !== step.id);
   const fields: Record<string, Choosing> = works
      ? {
           agent: {
              title: say(FIELD_NAMES.agent), value: step.agent,
              choices: [...new Set([...agents, ...(step.agent ? [step.agent] : [])])].map((id) => ({ value: id, label: named(id), about: agents.length && !agents.includes(id) ? t('Not on this computer') : undefined, icon: <AgentIcon agent={id} size={20} /> })),
              pick: (agent) => agent !== step.agent && set({ agent: agent as FlowStep['agent'], model: undefined, effort: undefined, tier: step.tier ?? KINDS[step.kind].tier ?? 'good', ...(step.access === 'auto' && agent !== 'claude' && { access: 'edit' as const }) }),
           },
           model: {
              title: say(FIELD_NAMES.model), value: used ?? model, empty: t('The list of models is not known yet.'),
              choices: models.map(({ value, label }) => ({ value, label, about: tierOf(value) && say(TIER_WORDS[tierOf(value)!]), icon: logo })),
              pick: (value) => set(tierOf(value) ? { tier: tierOf(value), model: undefined, effort: undefined } : { model: value, tier: undefined, effort: undefined }),
           },
           effort: {
              title: say(FIELD_NAMES.effort), value: step.effort ?? 'auto',
              choices: [{ value: 'auto', label: t('As the model has it'), icon: icon('Gauge') }, ...efforts.map((value) => ({ value, label: effortLabel(value), icon: icon('Brain') }))],
              pick: (effort) => set({ effort: effort === 'auto' ? undefined : effort }),
           },
           access: {
              title: say(FIELD_NAMES.access), value: step.access,
              choices: ACCESS.filter((one) => one !== 'auto' || step.agent === 'claude').map((one) => ({ value: one, label: say(ACCESS_WORDS[one][0]), about: say(ACCESS_WORDS[one][1]), icon: icon(RIGHTS[one], one === 'full' ? colors.attention : colors.muted) })),
              pick: (access) => set({ access: access as StepAccess }),
           },
           when: {
              title: say(FIELD_NAMES.when), value: step.when,
              choices: [{ value: 'always', label: t('Always'), about: t('Every task goes through it'), icon: icon('Play') }, { value: 'lead', label: t('When needed'), about: t('The lead looks at the task and runs it or passes it over'), icon: icon('Split') }],
              pick: (when) => set({ when: when as FlowStep['when'] }),
           },
           ...(into(flow, step.id).length > 1 && {
              join: {
                 title: say(FIELD_NAMES.join), value: step.join,
                 choices: [{ value: 'all', label: t('All branches'), about: t('Starts when every step before it is done'), icon: icon('Layers') }, { value: 'any', label: t('The first branch'), about: t('Starts as soon as one branch is done'), icon: icon('Zap') }],
                 pick: (way: string) => set({ join: way as FlowStep['join'] }),
              },
           }),
        }
      : {};
   const joins: Choosing = {
      title: t('Join to another step'), empty: t('There is no step left to join.'),
      choices: others.filter(({ id }) => !out.some(({ b }) => b === id)).map((one) => ({ value: one.id, label: say(nameOf(one)), about: after(flow, one.id).has(step.id) ? t('Goes back when not good enough') : t('Goes on when done'), icon: chipOf(one) })),
      pick: (to) => edit(project, (own) => ({ wire: join(own, step.id, to)?.id ?? '', pick: '' })),
   };
   // The same as holding and dragging it, for whoever cannot. VI: Tương đương với giữ và kéo, cho người không làm được động tác đó.
   const moves: Choosing = {
      title: t('Move it'), empty: t('There is nowhere else to put it.'),
      choices: [
         ...flow.links.filter(({ a, b, kind }) => kind !== 'fail' && a !== step.id && b !== step.id).map(({ id, a, b }) => ({ value: `on ${id}`, label: t('Between {0} and {1}', nameAt(a), nameAt(b)), icon: icon('Plus') })),
         ...others.map((one) => ({ value: `by ${one.id}`, label: t('Side by side with {0}', say(nameOf(one))), icon: icon('Layers') })),
      ],
      pick: (where) => edit(project, (own) => (where.startsWith('on ') ? moveInto(own, step.id, where.slice(3)) : beside(own, step.id, where.slice(3)))),
   };
   if (choosing === 'icon') {
      const now = step.icon ?? KINDS[step.kind].icon;
      return (
         <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, paddingHorizontal: 16, paddingBottom: 6 }}>
            {ICONS.map((one) => (
               <Pressable key={one} accessibilityRole="radio" accessibilityLabel={one.replaceAll('-', ' ')} accessibilityState={{ checked: one === now }} onPress={() => (set({ icon: one }), done())} style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 12, borderWidth: 1.5, borderColor: one === now ? colors.text : 'transparent', backgroundColor: colors.subtle }}>
                  {chipOf({ kind: step.kind, icon: one }, 32)}
               </Pressable>
            ))}
         </View>
      );
   }
   const chosen = choosing === 'join to' ? joins : choosing === 'move' ? moves : choosing ? fields[choosing] : undefined;
   if (chosen) return <Choices of={chosen} done={done} />;
   const small = (words: string) => <Text prose style={{ fontSize: 14, lineHeight: 20, color: colors.muted }}>{words}</Text>;
   return (
      <>
         <View style={{ gap: 12, paddingHorizontal: 16, paddingBottom: 6 }}>
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 10 }}>
               <Pressable accessibilityRole="button" accessibilityLabel={t('Change the icon')} onPress={() => choose('icon', t('Icon'))} style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: colors.subtle }}>{chipOf(step, 32)}</Pressable>
               <View style={{ flex: 1 }}><Line label={t('Name of the step')} holder={say(KINDS[step.kind].name)} value={step.name} most={60} set={(name) => set({ name }, `name ${step.id}`)} /></View>
            </View>
            {gate && small(t('The flow stops here until you press. No agent can approve it.'))}
            {step.kind === 'in' && small(t('The lead is the chat given the task. Its agent and access are chosen when the task is given.'))}
         </View>
         <Rows fields={fields} choose={choose} />
         <View style={{ gap: 12, paddingHorizontal: 16, paddingVertical: 6 }}>
            <Line tall label={gate ? t('What you look at here') : t('Instructions for the agent')} holder={t('What to do, what not to do, when it is done')} value={step.what} most={4000} set={(what) => set({ what }, `what ${step.id}`)} />
            {!!step.src && <Source src={step.src} />}
            {!gate && (
               <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <Icon name="Lock" size={18} color={colors.muted} />
                  <View style={{ flex: 1 }}>
                     <Text style={{ fontSize: 14, lineHeight: 20, color: colors.text }}>{t('Wait for my approval before it starts')}</Text>
                     {forced && <Text prose style={{ fontSize: 13, lineHeight: 18, color: colors.muted }}>{t('A deploy always needs your approval. With a “You approve” gate right before it, it does not ask again here.')}</Text>}
                  </View>
                  <Toggle accessibilityLabel={t('Wait for my approval before it starts')} value={waits} disabled={forced} onValueChange={() => set({ hold: step.hold ? undefined : true })} />
               </View>
            )}
            <Section>{t('Goes on to')}</Section>
         </View>
         {out.map((one) => <SheetRow key={one.id} icon={icon(LINKS[one.kind], one.kind === 'fail' ? colors.attention : colors.muted)} label={nameAt(one.b)} about={say(LINK_WORDS[one.kind][0])} onPress={() => change(project, { wire: one.id, pick: '' })} />)}
         <SheetRow icon={icon('Plus')} label={joins.title} onPress={() => choose('join to', joins.title)} />
         <View style={{ height: 1, marginVertical: 6, backgroundColor: colors.border }} />
         <SheetRow icon={icon('ArrowLeftRight', colors.text)} label={moves.title} onPress={() => choose('move', moves.title)} />
         <SheetRow icon={icon('Copy', colors.text)} label={t('Duplicate')} onPress={() => edit(project, (own) => ({ pick: twin(own, step.id, language()).id }))} />
         <SheetRow icon={icon('Trash2', colors.error)} ink={colors.error} label={t('Remove the step')} onPress={() => edit(project, (own) => (drop(own, step.id), { pick: '' }))} />
      </>
   );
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
   const icon = (name: IconName) => <Icon name={name} color={colors.text} />;
   return (
      <Sheet title={t('This flow')} open={open} close={close}>
         <View key={setup.at} style={{ gap: 12, paddingHorizontal: 16, paddingBottom: 6 }}>
            <Line label={t('Name of the flow')} value={flow.name} most={60} set={(name) => edit(project, (own) => void (own.name = name), 'flow name')} />
            <Line tall label={t('Use this flow when')} holder={t('For example: wording, documents')} value={flow.use} most={200} set={(use) => edit(project, (own) => void (own.use = use), 'flow use')} />
            {!!hints.length && <Section>{t('Worth a look')}</Section>}
            {hints.map((one) => <Told key={one.en} icon="CircleAlert" ink={colors.attention} words={say(one)} />)}
         </View>
         <SheetRow icon={icon('Star')} disabled={flow.main} label={flow.main ? t('Is the default') : t('Make it the default')} onPress={() => edit(project, (own, flows) => { for (const one of flows) delete one.main; own.main = true; })} />
         <SheetRow icon={icon('Copy')} label={t('Duplicate')} onPress={() => (close(), edit(project, (own, flows) => { const { main: _, ...copy } = structuredClone(own); flows.push({ ...copy, name: unused(own.name, flows) }); return { at: flows.length - 1 }; }))} />
         <SheetRow icon={<Icon name="Trash2" color={colors.error} />} ink={colors.error} disabled={setup.flows.length < 2} label={t('Remove the flow')} onPress={() => (close(), edit(project, (own, flows) => { flows.splice(flows.indexOf(own), 1); if (own.main) flows[0].main = true; return { at: 0 }; }))} />
      </Sheet>
   );
}

function Told({ icon, ink, words }: { icon: IconName; ink: string; words: string }) {
   const { colors } = useColors();
   return (
      <View accessible style={{ flexDirection: 'row', gap: 8 }}>
         <View style={{ paddingTop: 2 }}><Icon name={icon} size={16} color={ink} /></View>
         <Text prose style={{ flex: 1, fontSize: 14, lineHeight: 20, color: ink === colors.added ? colors.text : ink }}>{words}</Text>
      </View>
   );
}

/* ---- what an agent proposes, and the trial ---- */
function Bar({ icon, title, about, children }: { icon: ReactNode; title: string; about: string; children: ReactNode }) {
   const { colors } = useColors();
   const side = useSide();
   return (
      <View style={{ flexDirection: side ? 'row' : 'column', gap: 10, padding: 12, paddingBottom: 8, borderTopWidth: 1, borderColor: colors.border }}>
         <View accessible accessibilityLiveRegion="polite" style={{ flexDirection: 'row', flexGrow: 1, flexShrink: 1, alignItems: 'center', gap: 10, paddingHorizontal: 4 }}>
            {icon}
            <View style={{ flex: 1 }}>
               <Text style={{ fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.text }}>{title}</Text>
               <Text style={{ fontSize: 13, lineHeight: 18, color: colors.muted }}>{about}</Text>
            </View>
         </View>
         <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{children}</View>
      </View>
   );
}

const grown = { flexGrow: 1 } as const;
function OfferBar({ project, setup, differ }: { project: string; setup: Setup; differ: () => void }) {
   const offer = setup.offer!;
   const { added, gone, changed, newLinks, goneLinks } = compare(setup.flows[setup.at]!, offer.flow);
   const parts = offer.fresh
      ? t('A new flow, {0}', many(offer.flow.steps.length, 'step'))
      : [added.length && t('{0} new', added.length), gone.length && t('{0} removed', gone.length), Object.keys(changed).length && t('{0} altered', Object.keys(changed).length), !!(newLinks.length + goneLinks.length) && t('other lines')].filter(Boolean).join(', ');
   return (
      <Bar icon={<AgentIcon agent={offer.by} size={20} />} title={t('{0} proposes', named(offer.by))} about={parts}>
         <Button style={grown} label={t('See what differs')} onPress={differ} />
         <Button style={grown} label={t('Drop it')} onPress={() => refuse(project)} />
         <Button style={grown} variant="primary" label={t('Apply')} onPress={() => (buzz(), take(project))} />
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
         <Button style={grown} label={trial.end ? t('Go on editing') : t('Stop')} onPress={() => change(project, { trial: undefined })} />
         {waiting && <Button style={grown} variant="primary" label={t('Approve')} onPress={() => (buzz(), allowTrial(project))} />}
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

function HelperSheet({ project, spot, setup, agents, online, open, close }: { project: string; spot: string; setup: Setup; agents: string[]; online: boolean; open: boolean; close: () => void }) {
   const { colors } = useColors();
   const [text, setText] = useState(setup.words);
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
   return (
      <Sheet
         title={t('Ask an agent to build it')}
         open={open}
         close={close}
         stick
         footer={
            agent && (
               <View style={{ gap: 8, paddingTop: 8, borderTopWidth: 1, borderColor: colors.border }}>
                  {!setup.offer || building ? (
                     <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 6, paddingHorizontal: 16 }}>
                        {!!talk.length && <Button small icon="FolderSearch" label={t('From the project’s guides')} disabled={off} onPress={scan} />}
                        {ideas.map((one) => <Button key={one} small label={one} disabled={off} onPress={() => send(one)} />)}
                     </ScrollView>
                  ) : (
                     <View style={{ paddingHorizontal: 16 }}><Button wide variant="primary" label={t('See it on the chart')} onPress={close} /></View>
                  )}
                  {usable.length > 1 && (
                     <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingHorizontal: 16 }}>
                        {usable.map((one) => <Button key={one} small radio selected={one === agent} variant={one === agent ? 'secondary' : 'ghost'} label={named(one)} disabled={!!building} onPress={() => change(project, { agent: one })} />)}
                     </View>
                  )}
                  <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8, paddingHorizontal: 16 }}>
                     <Words label={t('Describe the flow you want')} text={text} write={(next) => setText(next.slice(0, 4000))} />
                     {building ? <IconButton round name="Square" label={t('Stop the agent')} onPress={() => stopBuild(project)} /> : <IconButton round primary name="ArrowUp" label={t('Send')} disabled={off || !text.trim()} onPress={() => send(text)} />}
                  </View>
               </View>
            )
         }
      >
         <View style={{ gap: 12, paddingHorizontal: 16, paddingBottom: 10 }}>
            {!agent && <Text prose style={{ fontSize: 14, lineHeight: 20, color: colors.muted }}>{t('Claude Code, Codex or Antigravity must be installed on the computer to build a flow.')}</Text>}
            {!!agent && !talk.length && (
               <>
                  <Text style={{ fontSize: 16, lineHeight: 22, fontWeight: '600', color: colors.text }}>{t('Say what flow you want, the agent draws it')}</Text>
                  <Text prose style={{ fontSize: 14, lineHeight: 20, color: colors.muted }}>{t('The agent only proposes. You see it on the chart before you apply it.')}</Text>
                  <Pressable accessibilityRole="button" disabled={off} onPress={scan} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 12, borderWidth: 1.5, borderColor: colors.link, opacity: off ? 0.5 : 1 }}>
                     <Icon name="FolderSearch" color={colors.link} />
                     <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.text }}>{t('Build it from the project’s guides')}</Text>
                        <Text prose style={{ fontSize: 13, lineHeight: 18, color: colors.muted }}>{t('AGENTS.md, CLAUDE.md, release documents, CI files. Their text goes to the agent you choose')}</Text>
                     </View>
                  </Pressable>
               </>
            )}
            {talk.map((said, index) =>
               said.me !== undefined ? (
                  <View key={index} style={{ alignSelf: 'flex-end', maxWidth: '90%', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12, backgroundColor: colors.subtle }}><Text prose style={{ fontSize: 14, lineHeight: 21, color: colors.text }}>{said.me}</Text></View>
               ) : (
                  <View key={index} style={{ gap: 8 }}>
                     {!!said.reads?.length && <Told icon="BookText" ink={colors.muted} words={t('Read: {0}', said.reads.join(', '))} />}
                     <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}><AgentIcon agent={said.by} size={16} /><Text style={{ fontSize: 13, lineHeight: 18, color: colors.muted }}>{named(said.by ?? '')}</Text></View>
                     {!!said.text && <Text prose style={{ fontSize: 14, lineHeight: 21, color: colors.text }}>{said.text}</Text>}
                     {said.list?.map((one) => <Told key={one} icon="Check" ink={colors.added} words={one} />)}
                     {!!said.ask && <Told icon="ShieldQuestion" ink={colors.attention} words={said.ask} />}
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
      </Sheet>
   );
}
