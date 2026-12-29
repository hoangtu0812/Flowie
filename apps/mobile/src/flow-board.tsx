// The flow that is being set up, on a phone (DTD-2284): the steps one under another, a plus on every line, the marks of what goes back and of what
// depends. A tap opens a step or a line; a step that is held goes with the finger, onto a plus or onto another step.
// VI: Quy trình đang thiết lập, trên điện thoại (DTD-2284): các bước xếp dọc, dấu cộng trên mọi dây, nhãn của dây trả việc và dây có điều kiện. Chạm thì
// VI: mở một bước hoặc một dây; bước được giữ thì đi theo ngón tay, thả vào dấu cộng hoặc vào một bước khác.
import { useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Animated, PanResponder, ScrollView, View } from 'react-native';
import { Ring } from './effects';
import { StepChip, StepGlyph, Wire } from './flow-chart';
import { placeOn } from './flow-calls';
import { compare, type Board, type Placed } from './flow-edit.generated';
import { placeBoard, targetAt, type Box, type Target } from './flow-place';
import { shown, useOffered, type Setup } from './flow-setup.generated';
import { TIER_WORDS } from './flow-words.generated';
import { find, holds, KINDS, nameOf, type FlowStep } from './flow.generated';
import { say, STEP_STATES } from './flows';
import { buzz } from './haptics';
import { mayMove } from './motion';
import { mix } from './palette';
import { AGENT_NAMES } from './places';
import { Pressable } from './press';
import { Text } from './text';
import { useColors } from './theme';
import { AgentIcon, Icon, type IconName } from './ui';
import { t } from './words';

// What a step runs on, by name once the agent's list is known. VI: Bước chạy bằng gì, theo tên khi đã biết danh sách của agent.
export function useModelName(hostId: string, step: FlowStep) {
   const offered = useOffered((all) => all[placeOn(hostId, step.agent ?? '')]);
   const id = step.model ?? (step.tier && offered?.tiers?.[step.tier]);
   return offered?.models.find(({ value }) => value === id)?.label ?? step.model ?? (step.tier ? say(TIER_WORDS[step.tier]) : '');
}

// Near an edge of the list a held step rolls it, this far each time. VI: Gần mép danh sách thì bước đang giữ làm danh sách cuộn, mỗi lần chừng này.
const [EDGE, ROLL] = [56, 8];
type Held = { id: string; x: number; y: number; from: number; frame?: { x: number; y: number; h: number }; plane?: { x: number; y: number } };

export function FlowBoard({ hostId, setup, children, step, wire, plus, drop }: { hostId: string; setup: Setup; children?: ReactNode; step: (id: string) => void; wire: (id: string) => void; plus: (where: { on: string } | { after: string }) => void; drop: (id: string, onto: Target) => void }) {
   const { colors } = useColors();
   const { offer, trial } = setup;
   const own = setup.flows[setup.at]!;
   const flow = shown(setup);
   const live = !offer && !trial;
   const [width, setWidth] = useState(0);
   const chart = useMemo(() => (width ? placeBoard(flow, Math.min(width, 640)) : undefined), [flow, width]);
   const marks = useMemo(() => (offer && !offer.fresh ? compare(own, offer.flow) : undefined), [own, offer]);
   const [lifted, setLifted] = useState<{ id: string; onto?: Target }>();
   const frame = useRef<ComponentRef<typeof View>>(null);
   const plane = useRef<ComponentRef<typeof View>>(null);
   const list = useRef<ComponentRef<typeof ScrollView>>(null);
   const held = useRef<Held>(undefined);
   const scroll = useRef({ at: 0, high: 0, content: 0 });
   const [ghost] = useState(() => new Animated.ValueXY());
   const aim = () => {
      const one = held.current;
      if (!one?.frame || !one.plane || !chart) return;
      ghost.setValue({ x: one.x - one.frame.x, y: one.y - one.frame.y });
      const onto = targetAt(flow, chart, one.id, one.x - one.plane.x, one.y - one.plane.y + scroll.current.at - one.from);
      setLifted((now) => (now && JSON.stringify(now.onto) !== JSON.stringify(onto) ? { ...now, onto } : now));
   };
   const letGo = (put: boolean) => {
      const one = held.current;
      held.current = undefined;
      setLifted(undefined);
      if (put && one && lifted?.onto) drop(one.id, lifted.onto);
   };
   const lift = (id: string, x: number, y: number) => {
      buzz();
      held.current = { id, x, y, from: scroll.current.at };
      ghost.setValue({ x: -999, y: -999 });
      setLifted({ id });
      frame.current?.measureInWindow((left, top, _, h) => held.current && ((held.current.frame = { x: left, y: top, h }), hands.current.aim()));
      plane.current?.measureInWindow((left, top) => held.current && ((held.current.plane = { x: left, y: top }), hands.current.aim()));
   };
   // The gesture is made once and calls what the last drawing knows. VI: Cử chỉ chỉ được tạo một lần và gọi tới những gì lần vẽ gần nhất biết.
   const hands = useRef({ aim, letGo });
   hands.current = { aim, letGo };
   const [pan] = useState(() =>
      PanResponder.create({
         onMoveShouldSetPanResponderCapture: (_, { dx, dy }) => !!held.current && Math.hypot(dx, dy) > 4,
         onPanResponderTerminationRequest: () => false,
         onPanResponderMove: (_, { moveX, moveY }) => {
            if (!held.current) return;
            Object.assign(held.current, { x: moveX, y: moveY });
            hands.current.aim();
         },
         onPanResponderRelease: () => hands.current.letGo(true),
         onPanResponderTerminate: () => hands.current.letGo(false),
      })
   );
   // Let go where it was lifted: the gesture never began, and one that did has its own end, told after this one.
   // VI: Thả ngay chỗ đã nhấc: cử chỉ chưa hề bắt đầu; còn cử chỉ đã bắt đầu thì có phần kết thúc riêng, được báo sau hàm này.
   const end = () => void setTimeout(() => held.current && hands.current.letGo(false));
   const isLifted = !!lifted;
   useEffect(() => {
      if (!isLifted) return;
      const timer = setInterval(() => {
         const [one, now] = [held.current, scroll.current];
         if (!one?.frame) return;
         const y = one.y - one.frame.y;
         const by = y > one.frame.h - EDGE ? ROLL : y < EDGE ? -ROLL : 0;
         const next = Math.max(0, Math.min(now.content - now.high, now.at + by));
         if (!by || next === now.at) return;
         now.at = next;
         list.current?.scrollTo({ y: next, animated: false });
         hands.current.aim();
      }, 16);
      return () => clearInterval(timer);
   }, [isLifted]);
   // A trial is followed to the step it stands at. VI: Khi chạy thử, sơ đồ đi theo tới bước đang đứng.
   const stands = trial && flow.steps.find(({ id }) => ['ask', 'run'].includes(trial.state[id] ?? ''))?.id;
   const box = stands ? chart?.box[stands] : undefined;
   useEffect(() => {
      if (box) list.current?.scrollTo({ y: Math.max(0, box.y - (scroll.current.high - box.h) / 2), animated: mayMove() });
   }, [stands]);
   const nameAt = (id: string) => say(nameOf(find(flow, id)!));
   const carried = lifted && find(flow, lifted.id);
   const overWire = lifted?.onto && 'on' in lifted.onto ? lifted.onto.on : undefined;
   const overStep = lifted?.onto && 'by' in lifted.onto ? lifted.onto.by : undefined;
   return (
      <View ref={frame} collapsable={false} {...pan.panHandlers} onTouchEnd={end} onTouchCancel={end} style={{ flex: 1, overflow: 'hidden' }}>
         <ScrollView
            ref={list}
            scrollEnabled={!isLifted}
            scrollEventThrottle={16}
            onScroll={({ nativeEvent }) => held.current || (scroll.current.at = nativeEvent.contentOffset.y)}
            onLayout={({ nativeEvent }) => (scroll.current.high = nativeEvent.layout.height)}
            onContentSizeChange={(_, high) => (scroll.current.content = high)}
            contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 24 }}
         >
            {children}
            <View onLayout={({ nativeEvent }) => setWidth(Math.floor(nativeEvent.layout.width))} style={{ minHeight: chart?.height }}>
               {chart && (
                  <View ref={plane} collapsable={false} style={{ width: Math.min(width, 640), height: chart.height, alignSelf: 'center' }}>
                     <View pointerEvents="none" importantForAccessibility="no-hide-descendants" style={{ position: 'absolute', inset: 0 }}>
                        {chart.ropes.map(({ id, kind, d, tip }) => {
                           const goes = trial?.back === id;
                           const next = trial?.state[flow.links.find((one) => one.id === id)!.b];
                           const isNew = marks?.newLinks.includes(id);
                           const color = isNew ? colors.added : kind === 'fail' ? colors.attention : trial?.taken[id] ? (next === 'run' ? colors.caution : colors.added) : kind === 'if' ? colors.link : colors.muted;
                           const moves = goes || (!!trial?.taken[id] && next === 'run');
                           const dash = moves ? [6, 6] : kind === 'if' ? [7, 4] : kind === 'fail' ? [2, 5] : [];
                           const faint = goes || isNew || moves ? 1 : kind === 'ok' ? 0.5 : 0.65;
                           return [
                              <Wire key={`${id} ${dash}`} d={d} color={color} thick={goes ? 2 : 1.6} long={dash[0]} gap={dash[1]} moves={moves} faint={faint} />,
                              <Wire key={`${id} tip`} d={tip} color={color} thick={goes ? 2 : 1.6} faint={faint} />,
                           ];
                        })}
                     </View>
                     {flow.steps.map((one) => (
                        <Step
                           key={one.id}
                           hostId={hostId}
                           flow={flow}
                           step={one}
                           box={chart.box[one.id]!}
                           state={trial && (trial.state[one.id] ?? 'idle')}
                           mark={marks?.added.includes(one.id) ? 'new' : marks?.changed[one.id] ? 'changed' : undefined}
                           faded={lifted?.id === one.id}
                           over={overStep === one.id}
                           press={live ? () => step(one.id) : undefined}
                           lift={live ? (x, y) => lift(one.id, x, y) : undefined}
                        />
                     ))}
                     {chart.ropes.map(({ id, kind, x, y }) => {
                        const link = flow.links.find((one) => one.id === id)!;
                        if (kind !== 'ok') {
                           return <Mark key={id} x={x} y={y} icon={kind === 'fail' ? 'Undo2' : 'Split'} ink={kind === 'fail' ? colors.attention : colors.muted} words={kind === 'fail' ? String(link.rounds) : link.text?.slice(0, 18) || '…'} over={overWire === id} label={kind === 'fail' ? t('When not good enough, back to {0}, {1} rounds at most', nameAt(link.b), link.rounds) : t('If {0}', link.text || '…')} press={live ? () => wire(id) : undefined} />;
                        }
                        return live && <Plus key={id} x={x} y={y} over={overWire === id} label={t('Add a step between {0} and {1}', nameAt(link.a), nameAt(link.b))} press={() => plus({ on: id })} />;
                     })}
                     {live && chart.ends.map(({ id, x, y }) => <Plus key={id} x={x} y={y} label={t('Add a step after {0}', nameAt(id))} press={() => plus({ after: id })} />)}
                  </View>
               )}
            </View>
         </ScrollView>
         {carried && (
            <Animated.View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, marginLeft: -60, marginTop: -64, flexDirection: 'row', alignItems: 'center', gap: 8, maxWidth: 220, paddingVertical: 7, paddingLeft: 7, paddingRight: 12, borderRadius: 12, borderWidth: 2, borderColor: colors.link, backgroundColor: colors.card, elevation: 8, transform: ghost.getTranslateTransform() }}>
               <StepChip step={{ kind: carried.kind, icon: carried.icon ?? KINDS[carried.kind].icon }} size={24} />
               <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 14, lineHeight: 20, fontWeight: '500', color: colors.text }}>{say(nameOf(carried))}</Text>
            </Animated.View>
         )}
      </View>
   );
}

function Plus({ x, y, label, over, press }: { x: number; y: number; label: string; over?: boolean; press: () => void }) {
   const { colors } = useColors();
   const size = over ? 38 : 26;
   return (
      <Pressable accessibilityRole="button" accessibilityLabel={label} hitSlop={9} onPress={press} style={{ position: 'absolute', left: x - size / 2, top: y - size / 2, width: size, height: size, alignItems: 'center', justifyContent: 'center', borderRadius: 999, borderWidth: 1.5, borderColor: colors.link, backgroundColor: over ? colors.link : colors.card }}>
         <Icon name="Plus" size={14} color={over ? colors.card : colors.link} />
      </Pressable>
   );
}

const MARK = 160;
function Mark({ x, y, icon, ink, words, label, over, press }: { x: number; y: number; icon: IconName; ink: string; words: string; label: string; over: boolean; press?: () => void }) {
   const { colors } = useColors();
   return (
      <View pointerEvents="box-none" style={{ position: 'absolute', left: x - MARK / 2, top: y - 13, width: MARK, alignItems: 'center' }}>
         <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={!press} hitSlop={9} onPress={press} style={{ flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 26, paddingHorizontal: 8, borderRadius: 12, borderWidth: over ? 2 : 1, borderColor: over ? colors.link : colors.border, backgroundColor: colors.card }}>
            <Icon name={icon} size={13} color={ink} />
            <Text maxFontSizeMultiplier={1.15} numberOfLines={1} style={{ flexShrink: 1, fontSize: 13, lineHeight: 18, color: ink }}>{words}</Text>
         </Pressable>
      </View>
   );
}

function Step({ hostId, flow, step, box, state, mark, faded, over, press, lift }: { hostId: string; flow: Board; step: Placed; box: Box; state?: 'idle' | 'run' | 'ask' | 'done' | 'skip'; mark?: 'new' | 'changed'; faded: boolean; over: boolean; press?: () => void; lift?: (x: number, y: number) => void }) {
   const { colors } = useColors();
   const model = useModelName(hostId, step);
   const [gate, optional, tight] = [step.kind === 'gate', step.when === 'lead', box.w < 130];
   const waits = state !== 'done' && holds(flow, step);
   const asks = state === 'ask';
   const name = say(nameOf(step));
   const edge = over || mark === 'changed' ? colors.link : mark === 'new' ? colors.added : state === 'run' ? colors.caution : colors.border;
   const about = step.agent ? model : t('The chat given the task');
   const label = [name, gate ? t('waits for your approval') : AGENT_NAMES[step.agent ?? ''], !gate && about, waits && t('needs your approval before it starts'), optional && t('only when needed'), state && t(STEP_STATES[state]), mark && (mark === 'new' ? t('new step') : t('changed step'))].filter(Boolean).join(', ');
   return (
      <View style={{ position: 'absolute', left: box.x, top: box.y, width: box.w, height: box.h, opacity: faded ? 0.35 : 1 }}>
         <Pressable
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityHint={lift && t('Opens its settings')}
            disabled={!press}
            onPress={press}
            delayLongPress={320}
            onLongPress={lift && (({ nativeEvent }) => lift(nativeEvent.pageX, nativeEvent.pageY))}
            style={{ flex: 1, flexDirection: tight ? 'column' : 'row', alignItems: 'center', justifyContent: 'center', gap: tight ? 3 : 9, paddingHorizontal: tight ? 4 : 9, borderRadius: 12, borderWidth: asks ? 0 : edge === colors.border ? 1 : 2, borderStyle: optional && edge === colors.border ? 'dashed' : 'solid', borderColor: edge, backgroundColor: colors.card }}
         >
            {asks && <Ring kind="ask" color={colors.attention} radius={12} fill={mix(colors.attention, colors.card, 0.09)} />}
            <StepChip step={{ kind: step.kind, icon: step.icon ?? KINDS[step.kind].icon }} size={tight ? 20 : 28} />
            <View style={{ flex: tight ? undefined : 1, maxWidth: '100%' }}>
               <Text maxFontSizeMultiplier={1.15} numberOfLines={gate || tight ? 1 : 2} style={{ fontSize: tight ? 13 : 14, lineHeight: 17, fontWeight: '500', color: colors.text }}>{name}</Text>
               {!gate && !tight && (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                     {!!step.agent && <AgentIcon agent={step.agent} size={12} />}
                     <Text maxFontSizeMultiplier={1.15} numberOfLines={1} style={{ flexShrink: 1, fontSize: 13, lineHeight: 17, color: colors.muted }}>{about}</Text>
                  </View>
               )}
            </View>
         </Pressable>
         {/* While it is tried out the corner says how the step stands, and a lock only that its turn is still to come.
             VI: Khi chạy thử, góc ô cho biết bước tới đâu, còn ổ khoá chỉ hiện khi chưa tới lượt. */}
         {state && !(waits && state === 'idle') && <View pointerEvents="none" style={{ position: 'absolute', right: -8, top: -8, borderRadius: 999, backgroundColor: colors.card }}><StepGlyph state={state} size={18} /></View>}
         {waits && (!state || state === 'idle') && (
            <View pointerEvents="none" style={{ position: 'absolute', right: -7, top: -8, width: 20, height: 20, alignItems: 'center', justifyContent: 'center', borderRadius: 999, borderWidth: 1.5, borderColor: colors.attention, backgroundColor: colors.card }}>
               <Icon name="Lock" size={11} color={colors.attention} />
            </View>
         )}
         {optional && (
            <View pointerEvents="none" style={{ position: 'absolute', left: 10, bottom: -9, paddingHorizontal: 6, borderRadius: 8, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card }}>
               <Text maxFontSizeMultiplier={1} style={{ fontSize: 13, lineHeight: 16, color: colors.muted }}>{t('if needed')}</Text>
            </View>
         )}
      </View>
   );
}
