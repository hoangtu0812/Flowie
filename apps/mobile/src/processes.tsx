// The Processes tile (DTD-2306): what the chats and terminals of the computer run, by who started it, with the processor and memory each takes.
// One can be asked to stop, and only then made to; both ask first, and the computer refuses unless its own switch lets phones do it.
// VI: Ô Processes (DTD-2306): chat và terminal trên máy tính đang chạy những gì, theo nơi đã mở, kèm CPU và bộ nhớ từng thứ dùng. Có thể yêu cầu một
// VI: tiến trình dừng, rồi mới buộc dừng; cả hai đều hỏi trước, và máy tính từ chối nếu công tắc của chính nó không cho điện thoại làm việc này.
import { useEffect, useState, type ReactNode } from 'react';
import { Animated, ScrollView, View } from 'react-native';
import { Clock, Columns, ReadAt, Unread } from './checks';
import { inside, programName, programsOf, sum, type Programs } from './ci';
import { useDesks } from './desks';
import { run, SETTLE } from './motion';
import { deskAt, isGone, problemText, rowsOf, runningOf, type Row } from './places';
import { Pressable } from './press';
import type { PhoneProcess, PhoneProcesses } from './protocol';
import { useReading } from './reading';
import { call, show, useStore } from './store';
import { Text } from './text';
import { useColors } from './theme';
import { Button, Chip, Connection, Empty, Group, Icon, KindIcon, Screen, Segments, Sheet, Skeleton, usePull } from './ui';
import { language, many, t } from './words';

type By = 'cpu' | 'memory';
const AGAIN_MS = 5000;
// How long a program has to end by itself before it counts as one that does not. VI: Một chương trình có bao lâu để tự kết thúc trước khi bị coi là không chịu dừng.
const PATIENCE_MS = 6000;
const number = (value: number) => (language() === 'vi' ? value.toFixed(1).replace('.', ',') : value.toFixed(1));
const size = (bytes: number) => (bytes >= 2 ** 30 ? `${number(bytes / 2 ** 30)}\u00a0GB` : `${Math.round(bytes / 2 ** 20)}\u00a0MB`);
const valueOf = (rows: PhoneProcess[], by: By) => (by === 'cpu' ? `${number(sum(rows, by))}%` : size(sum(rows, by)));
const keyOf = ({ pid, startedAt }: Pick<PhoneProcess, 'pid' | 'startedAt'>) => `${pid}:${startedAt}`;

// A share in twelve blocks, as the meters of Desktop. VI: Một tỉ lệ bằng mười hai ô, như các thanh đo của Desktop.
const BLOCKS = 12;
function Blocks({ share }: { share: number }) {
   const { colors } = useColors();
   const lit = share > 0 ? Math.max(1, Math.round(Math.min(1, share) * BLOCKS)) : 0;
   return (
      <View style={{ flexDirection: 'row', gap: 2, paddingTop: 5 }}>
         {Array.from({ length: BLOCKS }, (_, index) => (
            <View key={index} style={{ flex: 1, height: 9, backgroundColor: index < lit ? colors.link : colors.subtle }} />
         ))}
      </View>
   );
}

// What a program takes beside the busiest one, gliding to its new length. VI: Mức dùng của một chương trình so với cái bận nhất, trượt tới độ dài mới.
function Load({ share }: { share: number }) {
   const { colors } = useColors();
   const [length] = useState(() => new Animated.Value(share));
   useEffect(() => run(length, share, 700, SETTLE), [share]);
   return (
      <View style={{ width: 60, height: 3, marginTop: 3, backgroundColor: colors.subtle, overflow: 'hidden' }}>
         <Animated.View style={{ width: 60, height: 3, backgroundColor: colors.link, transformOrigin: 'left', transform: [{ scaleX: length }] }} />
      </View>
   );
}

function ProgramRow({ row, since, by, most, note, last, onPress }: { row: PhoneProcess; since: number; by: By; most: number; note?: { text: string; color: string }; last: boolean; onPress: () => void }) {
   const { colors } = useColors();
   const small = { fontSize: 13, lineHeight: 18, color: colors.muted } as const;
   return (
      <Pressable
         android_ripple={{ color: colors.border }}
         accessibilityRole="button"
         onPress={onPress}
         style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 58, paddingHorizontal: 12, paddingVertical: 8, borderBottomWidth: last ? 0 : 1, borderColor: colors.border }}
      >
         <View style={{ flex: 1 }}>
            <Text numberOfLines={1} style={{ fontSize: 16, lineHeight: 21, fontWeight: '500', color: colors.text }}>{programName(row)}</Text>
            {note ? <Text style={{ ...small, color: note.color }}>{note.text}</Text> : <Clock since={since} style={small} />}
         </View>
         <View style={{ alignItems: 'flex-end' }}>
            <Text style={{ fontSize: 13, lineHeight: 18, color: colors.text, fontVariant: ['tabular-nums'] }}>{valueOf([row], by)}</Text>
            <Text style={{ ...small, fontVariant: ['tabular-nums'] }}>{valueOf([row], by === 'cpu' ? 'memory' : 'cpu')}</Text>
            <Load share={Math.max(0.03, row[by] / most)} />
         </View>
      </Pressable>
   );
}

// For its line on the first screen. VI: Cho dòng của nó ở màn đầu tiên.
export function useProcessesLine(hostId: string, worktreeId = '', on: boolean) {
   const { value } = useReading(hostId, `programs:${hostId}`, () => call<PhoneProcesses>(hostId, 'mobile.processes'), () => 30_000, { off: !on });
   const view = useStore((state) => state.homes[hostId]);
   const rows = value?.rows.filter((row) => deskAt(view, row.worktreeId ?? '') === deskAt(view, worktreeId));
   return rows ? `${many(rows.length, 'program')}, CPU ${valueOf(rows, 'cpu')}` : t('CPU and memory');
}

export function Processes({ hostId, worktreeId }: { hostId: string; worktreeId: string }) {
   const { colors } = useColors();
   const online = useStore((state) => state.status[hostId] === 'online');
   const view = useStore((state) => state.homes[hostId]);
   const tabs = [...rowsOf(useDesks(hostId)), ...runningOf(hostId, view)];
   const [all, setAll] = useState(false);
   const [by, setBy] = useState<By>('cpu');
   const { value, at = 0, problem, again } = useReading(hostId, `programs:${hostId}`, () => call<PhoneProcesses>(hostId, 'mobile.processes'), () => AGAIN_MS);
   const pull = usePull(again);
   const [held, setHeld] = useState<PhoneProcess>();
   const [step, setStep] = useState<'ask' | 'force'>();
   const [busy, setBusy] = useState(false);
   // When each was asked to end, or why the computer could not. VI: Mỗi chương trình được yêu cầu kết thúc lúc nào, hoặc vì sao máy tính không làm được.
   const [asked, setAsked] = useState<Record<string, number | string>>({});
   const rows = value?.rows ?? [];
   const groups = programsOf(all ? rows : rows.filter((row) => deskAt(view, row.worktreeId ?? '') === deskAt(view, worktreeId)), by);
   const shown = groups.flatMap((group) => group.rows);
   const most = Math.max(...shown.map((row) => row[by]), by === 'cpu' ? 0.1 : 1);
   const tabFor = ({ chatId, ptyId }: Pick<Programs, 'chatId' | 'ptyId'>): Row | undefined => (chatId || ptyId ? tabs.find((tab) => (chatId ? tab.chatId === chatId : tab.route.name === 'terminal' && tab.route.ptyId === ptyId)) : undefined);
   const isStuck = (row: PhoneProcess) => {
      const when = asked[keyOf(row)];
      return typeof when === 'string' || (when !== undefined && at - when > PATIENCE_MS);
   };
   const noteOf = (row: PhoneProcess) => (asked[keyOf(row)] === undefined ? undefined : isStuck(row) ? { text: t('has not stopped'), color: colors.error } : { text: t('stopping…'), color: colors.caution });

   const stop = async (row: PhoneProcess, force: boolean) => {
      setBusy(true);
      const key = keyOf(row);
      try {
         await call(hostId, 'mobile.stopProcess', row.pid, row.startedAt, force);
         setAsked((now) => ({ ...now, [key]: Date.now() }));
      } catch (cause) {
         // Windows cannot ask most programs to end, and says so in the words of its own buttons. VI: Windows không yêu cầu được phần lớn chương trình tự kết thúc, và báo bằng tên các nút của nó.
         const why = problemText(cause);
         setAsked((now) => ({ ...now, [key]: /Force Quit/.test(why) ? '' : why }));
      }
      setStep(undefined);
      await Promise.race([again(), new Promise((done) => setTimeout(done, AGAIN_MS))]);
      setBusy(false);
   };

   const now = held && rows.find((row) => keyOf(row) === keyOf(held));
   const tab = now && tabFor(now);
   const parent = now && rows.find(({ pid }) => pid === now.in);
   const kids = now ? inside(rows, now.pid) : [];
   const name = held ? programName(held) : '';
   const close = () => {
      setHeld(undefined);
      setStep(undefined);
   };
   const say = (text: string, color = colors.muted) => <Text prose style={{ fontSize: 14, lineHeight: 21, color }}>{text}</Text>;
   const fact = (label: string, value: ReactNode) => (
      <View key={label} accessible style={{ flexDirection: 'row', gap: 16, paddingVertical: 9, borderBottomWidth: 1, borderColor: colors.border }}>
         <Text style={{ flexBasis: 112, fontSize: 14, lineHeight: 20, color: colors.muted }}>{label}</Text>
         {typeof value === 'string' ? <Text style={{ flex: 1, fontSize: 14, lineHeight: 20, color: colors.text }}>{value}</Text> : value}
      </View>
   );
   const since = now ? at - now.forMs : 0;
   const why = now && asked[keyOf(now)];
   const sheet = !now ? (
      say(t('This process no longer runs.'))
   ) : step ? (
      <>
         {step === 'force'
            ? say(t('It and everything it started end at once. Work it has not saved is lost.'))
            : say(
                 now.what === 'agent'
                    ? t('The agent of “{0}” is cut off. What it is in the middle of is not saved.', tab?.title ?? name)
                    : now.what === 'shell'
                      ? t('The terminal “{0}” ends.', tab?.title ?? name)
                      : tab
                        ? t('The program is asked to end by itself. “{0}” stays open.', tab.title)
                        : t('The program is asked to end by itself.')
              )}
         {!!kids.length && say(t(step === 'force' ? 'Also stops: {0}' : 'May stop with it: {0}', kids.map(programName).join(', ')))}
         <View style={{ flexDirection: 'row', gap: 8, paddingTop: 4 }}>
            <Button wide variant="secondary" style={{ flex: 1 }} label={t('Cancel')} disabled={busy} onPress={() => setStep(undefined)} />
            <Button wide variant="destructive" style={{ flex: 1 }} label={step === 'force' ? t('Force stop') : t('Stop')} busy={busy} disabled={!online} onPress={() => void stop(now, step === 'force')} />
         </View>
      </>
   ) : (
      <>
         <View>
            {fact('CPU', valueOf([now], 'cpu'))}
            {fact(t('Memory'), valueOf([now], 'memory'))}
            {fact(t('Running for'), <Clock since={since} still={!online} style={{ flex: 1, fontSize: 14, lineHeight: 20, color: colors.text }} />)}
            {fact('PID', String(now.pid))}
            {parent && fact(t('Started by'), programName(parent))}
            {tab && fact(t('In'), tab.title)}
         </View>
         {say(t('The command line stays on the computer, as it may hold a key or a password.'))}
         {tab && (
            <Button
               wide
               variant="secondary"
               label={now.ptyId ? t('Open the terminal') : t('Open the chat')}
               onPress={() => {
                  close();
                  show(tab.route);
               }}
            />
         )}
         {now.own ? (
            say(t('This is part of Flowie, so a phone cannot stop it.'))
         ) : !value?.mayStop ? (
            say(t('This computer does not let phones stop programs. Turn it on in the Mobile page of Flowie Desktop.'))
         ) : isStuck(now) ? (
            <>
               {say((typeof why === 'string' && why) || t('It was asked to stop and has not.'), colors.error)}
               <Button wide variant="destructive" label={t('Force stop…')} disabled={!online || busy} onPress={() => setStep('force')} />
            </>
         ) : (
            <Button wide variant="secondary" label={why === undefined ? t('Stop…') : t('Stopping…')} disabled={!online || busy || why !== undefined} onPress={() => setStep('ask')} />
         )}
      </>
   );

   const group = (one: Programs) => {
      const of = tabFor(one);
      const title = one.own ? 'Flowie' : (of?.title ?? (one.ptyId ? t('Terminal') : one.chatId ? t('Chat') : t('Other programs')));
      const head = (
         <>
            {one.own ? <Icon name="Monitor" size={17} color={colors.text} /> : <KindIcon row={of ?? { kind: one.ptyId ? 'terminal' : 'chat', agent: one.agent }} size={17} />}
            <Text numberOfLines={1} style={{ flex: 1, fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.text }}>{title}</Text>
            {one.rows.length > 1 && <Text style={{ fontSize: 13, lineHeight: 18, color: colors.muted, fontVariant: ['tabular-nums'] }}>{valueOf(one.rows, by)}</Text>}
            {of && <Icon name="ChevronRight" size={15} color={colors.muted} />}
         </>
      );
      const line = { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, paddingHorizontal: 2, paddingTop: 10, paddingBottom: 4 } as const;
      return {
         key: one.key,
         rows: one.rows.length,
         view: (
            <>
               {of ? (
                  <Pressable accessibilityRole="button" onPress={() => show(of.route)} style={line}>
                     {head}
                  </Pressable>
               ) : (
                  <View accessible accessibilityRole="header" style={line}>
                     {head}
                  </View>
               )}
               <Group>
                  {one.rows.map((row, index) => (
                     <ProgramRow key={keyOf(row)} row={row} since={at - row.forMs} by={by} most={most} note={noteOf(row)} last={index === one.rows.length - 1} onPress={() => setHeld(row)} />
                  ))}
               </Group>
            </>
         ),
      };
   };
   const total = (label: string, words: string, share: number, of?: string) => (
      <View style={{ flexGrow: 1, flexBasis: 130 }}>
         <Text style={{ fontSize: 13, lineHeight: 18, color: colors.muted }}>{label}</Text>
         <Text style={{ fontSize: 17, lineHeight: 26, fontWeight: '600', color: colors.text, fontVariant: ['tabular-nums'] }}>
            {words}
            {!!of && <Text style={{ fontSize: 13, fontWeight: '400', color: colors.muted }}>{` / ${of}`}</Text>}
         </Text>
         <Blocks share={share} />
      </View>
   );
   return (
      <Screen page>
         <Connection hostId={hostId} />
         {!!value && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 8 }}>
               <View style={{ flex: 1 }}>
                  <Segments>
                     <Chip selected={!all} onPress={() => setAll(false)}>{t('This desk')}</Chip>
                     <Chip selected={all} onPress={() => setAll(true)}>{t('All')}</Chip>
                  </Segments>
               </View>
               <Button
                  icon="ChevronDown"
                  label={by === 'cpu' ? 'CPU' : t('Memory')}
                  accessibilityLabel={by === 'cpu' ? t('Sorted by CPU. Tap to sort by memory') : t('Sorted by memory. Tap to sort by CPU')}
                  onPress={() => setBy(by === 'cpu' ? 'memory' : 'cpu')}
               />
            </View>
         )}
         <ScrollView refreshControl={pull} contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 12, paddingBottom: 16 }}>
            {!value ? (
               problem ? <Unread cause={problem} what={t('the list of processes')} again={() => void again()} /> : online && <Skeleton rows={6} />
            ) : !shown.length ? (
               <Empty title={t('Nothing is running')}>{all ? t('No agent or terminal runs a program.') : t('No agent or terminal of this desk runs a program.')}</Empty>
            ) : (
               <>
                  <ReadAt hostId={hostId} at={at} />
                  {online && !!problem && !isGone(problemText(problem)) && <Text accessibilityLiveRegion="polite" style={{ paddingHorizontal: 4, paddingBottom: 8, fontSize: 13, lineHeight: 18, color: colors.error }}>{problemText(problem)}</Text>}
                  <View style={{ opacity: online ? 1 : 0.62 }}>
                     <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 16, paddingHorizontal: 13, paddingVertical: 11, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card }}>
                        {total('CPU', valueOf(shown, 'cpu'), sum(shown, 'cpu') / 100)}
                        {total(t('Memory'), valueOf(shown, 'memory'), sum(shown, 'memory') / value.totalMemory, `${Math.round(value.totalMemory / 2 ** 30)}\u00a0GB`)}
                     </View>
                     <Columns groups={groups.map(group)} />
                     <Text prose style={{ paddingHorizontal: 4, paddingTop: 12, fontSize: 13, lineHeight: 19, color: colors.muted }}>{t('What the agents and terminals of Flowie have started. CPU is a share of the whole computer.')}</Text>
                  </View>
               </>
            )}
         </ScrollView>
         <Sheet title={step === 'force' ? t('Force {0} to stop?', name) : step ? t('Stop {0}?', name) : held && !now ? t('Stopped') : name} open={!!held} close={() => !busy && close()}>
            <View style={{ gap: 10, paddingHorizontal: 16, paddingBottom: 4 }}>{sheet}</View>
         </Sheet>
      </Screen>
   );
}
