// The chart of a run on the phone (DTD-2284): the steps one under another, where Desktop's own layout puts them in a narrow tile, and the lines
// between them. The app has no SVG, so a line is a row of thin Views; one with work on its way has dashes that move along it.
// VI: Sơ đồ của một lần chạy trên điện thoại (DTD-2284): các bước xếp dọc, đúng chỗ mà bố cục của Desktop đặt chúng trong ô hẹp, và dây nối giữa
// VI: chúng. App không có SVG, nên một dây là dãy View mảnh; dây đang có việc đi qua thì có nét đứt chạy dọc theo nó.
import { memo, useState } from 'react';
import { Animated, View, type ColorValue } from 'react-native';
import { Ring } from './effects';
import { layOut } from './flow-layout.generated';
import { KINDS, type StepKind } from './flow.generated';
import { piecesOf, say, doing, STEP_STATES } from './flows';
import { useBeat } from './motion';
import { mix } from './palette';
import { ranFor } from './places';
import { Pressable } from './press';
import type { PhoneFlowRun, PhoneFlowState, PhoneFlowStep } from './protocol';
import { Text } from './text';
import { useColors } from './theme';
import { AgentIcon, Icon, icons, Ran, type IconName } from './ui';
import { t } from './words';

// Lucide's name for an icon is what Desktop sends; the picture goes by the name in capitals. VI: Desktop gửi tên icon kiểu của Lucide; ảnh thì đặt tên viết hoa đầu từ.
const named = (icon: string) => icon.replace(/(^|-)([a-z0-9])/g, (_, __, letter: string) => letter.toUpperCase());
export const iconOf = (icon: string): IconName => (named(icon) in icons ? (named(icon) as IconName) : 'Puzzle');
export function StepChip({ step, size = 20 }: { step: Pick<PhoneFlowStep, 'kind' | 'icon'>; size?: number }) {
   const tone = KINDS[step.kind as StepKind]?.tone ?? KINDS.own.tone;
   return (
      <View style={{ width: size, height: size, borderRadius: 8, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
         <View style={{ position: 'absolute', inset: 0, opacity: 0.16, backgroundColor: tone }} />
         <Icon name={iconOf(step.icon)} size={Math.round(size * 0.65)} color={tone} />
      </View>
   );
}

export function useStepInk() {
   const { colors } = useColors();
   return (state: PhoneFlowState) => ({ idle: colors.muted, run: colors.caution, ask: colors.attention, limit: colors.attention, done: colors.added, fail: colors.error, skip: colors.muted })[state];
}
const GLYPHS: Record<Exclude<PhoneFlowState, 'run'>, IconName> = { idle: 'CircleDashed', ask: 'ShieldQuestion', limit: 'Timer', done: 'CircleCheck', fail: 'CircleX', skip: 'CircleMinus' };
export function StepGlyph({ state, size = 16 }: { state: PhoneFlowState; size?: number }) {
   const ink = useStepInk()(state);
   const turn = useBeat(1000, state === 'run');
   if (state !== 'run') return <Icon name={GLYPHS[state]} size={size} color={ink} />;
   return <Animated.View style={{ width: size, height: size, borderRadius: 999, borderWidth: 2, borderColor: ink, borderRightColor: 'transparent', transform: [{ rotate: turn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }] }} />;
}

type Look = { color: ColorValue; thick?: number; dash?: [long: number, gap: number]; moves?: boolean; faint?: number };
export const Wire = memo(function Wire({ d, color, thick = 1.6, long, gap = 0, moves = false, faint = 1 }: { d: string; color: ColorValue; thick?: number; long?: number; gap?: number; moves?: boolean; faint?: number }) {
   const beat = useBeat(700, moves);
   const every = (long ?? 0) + gap;
   return piecesOf(d).map((piece, index) => (
      <View key={index} style={{ position: 'absolute', left: piece.x - piece.long / 2 - 0.4, top: piece.y - thick / 2, width: piece.long + 0.8, height: thick, overflow: 'hidden', opacity: long ? 1 : faint, backgroundColor: long ? undefined : color, transform: [{ rotate: `${piece.turn}rad` }] }}>
         {!!long && (
            <Animated.View style={{ flexDirection: 'row', width: piece.long + every * 3, marginLeft: -(piece.past % every) - every, transform: [{ translateX: beat.interpolate({ inputRange: [0, 1], outputRange: [0, every] }) }] }}>
               {Array.from({ length: Math.ceil(piece.long / every) + 3 }, (_, at) => (
                  <View key={at} style={{ flexShrink: 0, width: long, height: thick, marginRight: gap, opacity: faint, backgroundColor: color }} />
               ))}
            </Animated.View>
         )}
      </View>
   ));
});

const wire = ({ dash, ...look }: Look) => ({ ...look, long: dash?.[0], gap: dash?.[1] });

export function FlowChart({ run, press }: { run: PhoneFlowRun; press: (step: PhoneFlowStep) => void }) {
   const { colors } = useColors();
   const [width, setWidth] = useState(0);
   // Wider than this the steps would lie from left to right, which is for a computer. VI: Rộng hơn mức này thì các bước nằm từ trái sang phải, là kiểu cho máy tính.
   const chart = width ? layOut(run, Math.min(width, 640)) : undefined;
   const looks: Record<string, Look> = {
      '': { color: colors.muted, faint: 0.45 },
      done: { color: colors.added, faint: 0.7 },
      off: { color: colors.muted, faint: 0.35, dash: [3, 5] },
      live: { color: colors.caution, dash: [6, 6], moves: true },
   };
   const loop: Look = { color: colors.muted, faint: 0.35, dash: [3, 5] };
   const back: Look = { color: colors.attention, thick: 2, dash: [7, 6], moves: true };
   return (
      <View onLayout={({ nativeEvent }) => setWidth(Math.floor(nativeEvent.layout.width))} style={{ minHeight: chart?.height ?? 200 }}>
         {chart && (
            <View style={{ width: chart.width, height: chart.height, alignSelf: 'center' }}>
               <View pointerEvents="none" importantForAccessibility="no-hide-descendants" style={{ position: 'absolute', inset: 0 }}>
                  {chart.lines.map(({ id, d, look }) => (
                     <Wire key={`${id} ${look}`} d={d} {...wire(looks[look])} />
                  ))}
                  {chart.backs.map(({ id, d, active }) => (
                     <Wire key={`${id} ${active}`} d={d} {...wire(active ? back : loop)} />
                  ))}
                  {chart.backs.map(({ id, tip, active }) => (
                     <Wire key={`${id} tip`} d={tip} color={active ? back.color : loop.color} thick={active ? 2 : 1.6} faint={active ? 1 : 0.6} />
                  ))}
               </View>
               {run.steps.map((step) => (
                  <Node key={step.id} step={step} box={chart.box[step.id]} press={() => press(step)} />
               ))}
               {chart.backs.map(({ id, x, y, active, round, rounds }) => (
                  <View key={id} pointerEvents="none" style={{ position: 'absolute', left: x - 26, top: y - 11, width: 52, alignItems: 'center' }}>
                     <Text
                        maxFontSizeMultiplier={1.2}
                        accessibilityLabel={active ? t('Back to be put right, round {0} of {1}', round, rounds) : t('Sent back when not good enough, {0} rounds at most', rounds)}
                        style={{ paddingHorizontal: 7, borderRadius: 8, overflow: 'hidden', backgroundColor: colors.page, fontSize: 13, lineHeight: 20, fontWeight: active ? '600' : '400', color: active ? colors.attention : colors.muted }}
                     >
                        {`${round}/${rounds}`}
                     </Text>
                  </View>
               ))}
            </View>
         )}
      </View>
   );
}

function Node({ step, box, press }: { step: PhoneFlowStep; box: { x: number; y: number; w: number; h: number }; press: () => void }) {
   const { colors } = useColors();
   const ink = useStepInk()(step.state);
   const { kind, state, agent } = step;
   const asks = state === 'ask' || state === 'limit';
   const gate = kind === 'gate';
   const narrow = box.w < 150;
   const usual = kind === 'rs' && box.w < 172 && step.name.en === KINDS.rs.name.en;
   const name = usual ? t('Security') : say(step.name);
   const edge = asks ? 'transparent' : state === 'run' || state === 'fail' ? ink : colors.border;
   return (
      <Pressable
         accessibilityRole="button"
         accessibilityLabel={`${say(step.name)}, ${t(STEP_STATES[state])}${step.note ? `: ${say(step.note)}` : ''}`}
         onPress={press}
         style={{
            position: 'absolute', left: box.x, top: box.y, width: box.w, height: box.h, justifyContent: 'center', gap: 2, paddingHorizontal: 11, borderRadius: 12,
            borderWidth: asks ? 0 : state === 'run' || state === 'fail' ? 1.5 : 1, borderStyle: state === 'skip' ? 'dashed' : 'solid', borderColor: edge, backgroundColor: state === 'skip' ? 'transparent' : colors.card,
         }}
      >
         {asks && <Ring kind="ask" color={colors.attention} radius={12} fill={mix(colors.attention, colors.card, 0.09)} />}
         <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: gate ? 'center' : 'flex-start', gap: 7 }}>
            {gate ? <Icon name={state === 'idle' ? 'UserCheck' : GLYPHS[state === 'run' ? 'ask' : state]} size={18} color={state === 'idle' ? colors.muted : ink} /> : !narrow && <StepChip step={step} />}
            <Text maxFontSizeMultiplier={1.15} numberOfLines={1} style={{ flex: gate ? undefined : 1, flexShrink: 1, fontSize: gate ? 13 : 14, lineHeight: 20, fontWeight: gate ? '400' : '500', color: gate || state === 'skip' ? colors.muted : colors.text }}>
               {name}
            </Text>
            {!gate && <StepGlyph state={state} size={15} />}
         </View>
         {!gate && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
               {!!agent && !narrow && <View style={{ opacity: state === 'skip' ? 0.45 : 1 }}><AgentIcon agent={agent} size={12} /></View>}
               <Text maxFontSizeMultiplier={1.15} numberOfLines={1} style={{ flex: 1, fontSize: 13, lineHeight: 17, color: colors.muted }}>{doing(step)}</Text>
               {!!step.startedAt && state !== 'skip' && state !== 'idle' && (state === 'run' ? <Ran since={step.startedAt} most={1.15} /> : !!step.endedAt && <Text maxFontSizeMultiplier={1.15} style={{ fontSize: 13, lineHeight: 17, color: colors.muted }}>{ranFor(step.endedAt - step.startedAt)}</Text>)}
            </View>
         )}
      </Pressable>
   );
}
