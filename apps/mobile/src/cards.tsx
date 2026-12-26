// The tiles of a desk as cards, each with a little of what is in it: the last words of a chat, the last lines of a terminal, the files Git
// lists, the first lines of a file, the address of a page. A chat that gives work to others has them in rows under it.
// VI: Các ô của một bàn thành thẻ, mỗi thẻ hiện một ít nội dung: câu cuối của chat, các dòng cuối của terminal, các file Git liệt kê, các dòng
// VI: đầu của file, địa chỉ của trang web. Chat giao việc cho chat khác thì có chúng thành từng dòng bên dưới.
import { useEffect, useLayoutEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { AppState, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { growFrom } from './motion';
import { base, groupOf, cardLines, problemText, sayOf, type Desk, type Row } from './places';
import type { PhoneChanges } from './protocol';
import { askClose, call, closeTab, listen, show, useStore, watch } from './store';
import { TabRow } from './tab-row';
import { Text } from './text';
import { MONO, STATE, useColors } from './theme';
import { ago, closingOf, Dot, KindIcon, Ran, stateColor } from './ui';
import { many, t } from './words';

const GAP = 10;
const HEIGHT = 146;
const WIDE_HEIGHT = 116;
const EVERY = 30_000;

// The answer of a computer to one question, asked again now and then while the card is looked at.
// VI: Câu trả lời của máy cho một câu hỏi, thỉnh thoảng hỏi lại trong lúc thẻ đang được xem.
function useAsked<T>(hostId: string, live: boolean, method: string, ...args: string[]) {
   const online = useStore((state) => state.status[hostId] === 'online');
   const [answer, setAnswer] = useState<{ value?: T; problem?: string }>({});
   useEffect(() => {
      if (!live || !online) return;
      let mine = true;
      const ask = () =>
         call<T>(hostId, method, ...args).then(
            (value) => mine && setAnswer({ value }),
            (cause) => mine && setAnswer({ problem: problemText(cause) })
         );
      void ask();
      const timer = setInterval(() => AppState.currentState === 'active' && void ask(), EVERY);
      return () => {
         mine = false;
         clearInterval(timer);
      };
   }, [live, online, hostId, method, ...args]);
   return answer;
}

function Lines({ lines }: { lines: string[] }) {
   const { colors } = useColors();
   return (
      <View style={{ flex: 1, overflow: 'hidden' }}>
         {lines.map((line, index) => (
            <Text key={index} numberOfLines={1} ellipsizeMode="clip" style={{ fontFamily: MONO, fontSize: 11.5, lineHeight: 16, color: colors.muted }}>
               {line || ' '}
            </Text>
         ))}
      </View>
   );
}

function Words({ children, lines }: { children: ReactNode; lines: number }) {
   const { colors } = useColors();
   return (
      <Text numberOfLines={lines} style={{ fontSize: 13, lineHeight: 18, color: colors.muted }}>
         {children}
      </Text>
   );
}

function Foot({ left, right, attention }: { left?: ReactNode; right?: ReactNode; attention?: boolean }) {
   const { colors } = useColors();
   return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 'auto', paddingTop: 4 }}>
         <Text numberOfLines={1} style={{ flex: 1, fontSize: 12.5, lineHeight: 17, fontWeight: attention ? '600' : '400', color: attention ? colors.attention : colors.muted }}>
            {left}
         </Text>
         {right}
      </View>
   );
}

type Inside = { hostId: string; row: Row; live: boolean; lines: number };

function ChatInside({ hostId, row, lines }: Inside) {
   const { colors } = useColors();
   const view = useStore((state) => state.homes[hostId]);
   const since = useStore((state) => state.started[hostId]?.[row.chatId ?? '']);
   const { text, step, asks } = sayOf(row, view);
   const group = groupOf(row.state);
   const word = asks ? t('Needs you') : group === 'working' ? (step ?? t('Working')) : group === 'failed' ? t('Failed') : group === 'done' ? t('Done') : '';
   return (
      <>
         <Words lines={lines}>{text}</Words>
         <Foot attention={asks} left={word} right={group === 'working' ? since && <Ran since={since} /> : !!row.at && <Text style={{ fontSize: 12.5, lineHeight: 17, color: colors.muted }}>{ago(row.at)}</Text>} />
      </>
   );
}

// The last lines of each terminal, kept because the computer sends them again only once they change. VI: Các dòng cuối của từng terminal, được giữ lại vì máy tính chỉ gửi lại khi chúng đổi.
const tails = new Map<string, string[]>();
function TerminalInside({ hostId, row, live, lines: most }: Inside) {
   const view = useStore((state) => state.homes[hostId]);
   const ptyId = row.tab?.ptyId;
   const [lines, setLines] = useState(tails.get(ptyId ?? '') ?? []);
   const asked = live && !!view?.desks && !!ptyId;
   useEffect(() => {
      if (!asked) return;
      const end = listen(hostId, (channel, values) => {
         if (channel !== 'mobile:tail' || values[0] !== ptyId || !Array.isArray(values[1])) return;
         tails.set(ptyId, values[1] as string[]);
         setLines(values[1] as string[]);
      });
      const stop = watch(hostId, 'tail', ptyId);
      return () => {
         stop();
         end();
      };
   }, [asked, hostId, ptyId]);
   const { text, asks } = sayOf(row, view);
   const group = groupOf(row.state);
   const word = asks ? t('Needs you') : group === 'working' ? t('Working') : group === 'failed' ? t('Failed') : group === 'done' ? t('Done') : row.state === 'ended' ? t('Ended') : t('Running');
   return (
      <>
         {asks ? <Words lines={most}>{text}</Words> : <Lines lines={lines.slice(-(most + 1))} />}
         <Foot attention={asks} left={word} />
      </>
   );
}

function GitInside({ hostId, row, live, lines }: Inside) {
   const { colors } = useColors();
   const { value, problem } = useAsked<PhoneChanges>(hostId, live, 'mobile.changes', row.tree ?? '');
   const files = value ? [...new Map([...value.staged, ...value.unstaged].map((file) => [file.path, file])).values()] : [];
   const sum = (pick: 'added' | 'removed') => files.reduce((all, file) => all + file[pick], 0);
   return (
      <>
         <Words lines={lines}>{problem ?? (value && (files.length ? [t('{0} changed', many(files.length, 'file')), ...files.slice(0, lines - 1).map(({ path }) => base(path))].join('\n') : t('No changes')))}</Words>
         {!!files.length && (
            <Foot
               left={
                  <Text style={{ fontFamily: MONO }}>
                     <Text style={{ color: colors.added }}>+{sum('added')}</Text> <Text style={{ color: colors.removed }}>−{sum('removed')}</Text>
                  </Text>
               }
            />
         )}
      </>
   );
}

function FileInside({ hostId, row, live, lines }: Inside) {
   const path = row.tab?.path ?? '';
   const { value, problem } = useAsked<string>(hostId, live, 'mobile.readFile', row.tree ?? '', path);
   return (
      <>
         {problem ? <Words lines={lines}>{problem}</Words> : <Lines lines={(value ?? '').slice(0, 4000).split('\n').slice(0, lines + 1)} />}
         <Foot left={path.split('/').slice(0, -1).join('/')} />
      </>
   );
}

function PageInside({ row }: Inside) {
   const { colors } = useColors();
   const bar = (width: `${number}%`, opacity: number) => <View style={{ width, height: 6, borderRadius: 3, opacity, backgroundColor: colors.muted }} />;
   return (
      <>
         <View style={{ flex: 1, gap: 5, padding: 8, borderWidth: 1, borderBottomWidth: 0, borderTopLeftRadius: 8, borderTopRightRadius: 8, borderColor: colors.border, backgroundColor: colors.subtle }}>
            {bar('46%', 0.7)}
            {bar('100%', 0.35)}
            {bar('70%', 0.35)}
         </View>
         <Foot left={row.tab?.path?.replace(/^https?:\/\//, '').replace(/\/$/, '')} />
      </>
   );
}

function OtherInside({ row, lines }: Inside) {
   return <Words lines={lines}>{row.kind === 'diff' ? row.tab?.path : t('Shown on the computer only')}</Words>;
}

const INSIDE: Partial<Record<Row['kind'], (props: Inside) => ReactNode>> = { chat: ChatInside, terminal: TerminalInside, git: GitInside, file: FileInside, browser: PageInside };

function Card({ hostId, row, width, wide, front, live }: { hostId: string; row: Row; width: number; wide: boolean; front: boolean; live: boolean }) {
   const { colors } = useColors();
   const { fontScale } = useWindowDimensions();
   const box = useRef<ComponentRef<typeof View>>(null);
   const group = groupOf(row.state);
   const scale = Math.max(1, fontScale);
   const lead = !!row.crew.length;
   const Body = INSIDE[row.kind] ?? OtherInside;
   const closing = closingOf(hostId, row);
   const ring = group === 'waiting' ? STATE.needs : front ? colors.text : undefined;
   const open = () => {
      if (!box.current) return show(row.route);
      box.current.measureInWindow((x, y, width, height) => {
         growFrom({ x, y, width, height });
         show(row.route);
      });
   };
   return (
      <View ref={box} collapsable={false} style={{ width, borderRadius: 17, borderWidth: 1, borderColor: ring ?? colors.border, overflow: 'hidden', backgroundColor: colors.card }}>
         <Pressable
            android_ripple={{ color: colors.border }}
            accessibilityRole="button"
            accessibilityHint={front ? t('In front on the computer') : undefined}
            accessibilityActions={closing && [{ name: 'close', label: t('Close {0}', row.title) }]}
            onAccessibilityAction={closing && (() => closeTab(closing))}
            onPress={open}
            onLongPress={closing && (() => askClose(closing))}
            style={{ height: (lead ? 104 : wide ? WIDE_HEIGHT : HEIGHT) * scale, paddingHorizontal: 11, paddingTop: 10, paddingBottom: 9 }}
         >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, paddingBottom: 5 }}>
               <KindIcon row={row} size={16} />
               <Text numberOfLines={1} style={{ flex: 1, fontSize: 14.5, lineHeight: 19, fontWeight: '600', color: colors.text }}>
                  {row.title}
               </Text>
               {(row.kind === 'chat' || row.kind === 'terminal') && <Dot color={stateColor(row.state)} live={live && group === 'working'} />}
            </View>
            <Body hostId={hostId} row={row} live={live} lines={wide ? 2 : 4} />
         </Pressable>
         {lead && (
            <View style={{ borderTopWidth: 1, borderColor: colors.border, padding: 3 }}>
               {row.crew.map((worker) => (
                  <TabRow key={worker.key} hostId={hostId} row={worker} small onPress={() => show(worker.route)} />
               ))}
            </View>
         )}
         {/* A ring two pixels wide, drawn inside so the card keeps its size. VI: Vòng rộng hai điểm, vẽ bên trong để thẻ giữ nguyên cỡ. */}
         {ring && <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: 16, borderWidth: 1, borderColor: ring }]} />}
      </View>
   );
}

export function Cards({ hostId, desk, live }: { hostId: string; desk: Desk; live: boolean }) {
   const [width, setWidth] = useState(0);
   const place = useRef<ComponentRef<typeof View>>(null);
   // Read before the first frame is drawn, or the list below jumps down as the cards come. VI: Đọc trước khi vẽ khung đầu tiên, nếu không danh sách bên dưới bị đẩy xuống lúc thẻ hiện ra.
   useLayoutEffect(() => place.current?.measure((_x, _y, wide) => setWidth(wide)), []);
   // All in one list, each as wide as its place: a card that moves to another line stays the same card, with what it shows.
   // VI: Tất cả nằm trong một danh sách, mỗi thẻ rộng theo chỗ của nó: thẻ chuyển sang hàng khác vẫn là thẻ đó, cùng những gì đang hiện.
   return (
      <View ref={place} onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: GAP }}>
         {!!width &&
            cardLines(desk.cards, desk.front).flatMap((line) =>
               line.map((row) => (
                  <Card key={row.key} hostId={hostId} row={row} width={line.length === 1 ? width : (width - GAP) / 2 - 0.1} wide={line.length === 1} front={desk.shown && desk.front === row.tab?.id} live={live} />
               ))
            )}
      </View>
   );
}
