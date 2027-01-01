// What needs the person: a line in a list, and one sheet that answers it from any screen, without leaving the list.
// VI: Những gì cần người dùng: một dòng trong danh sách, và một bảng để trả lời ngay từ mọi màn mà không rời danh sách.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, View, type StyleProp, type ViewProps, type ViewStyle } from 'react-native';
import { Bot, You } from './bot';
import { Ring } from './effects';
import { buzz } from './haptics';
import { askTitle, canAnswerInList, desksOf, groupOf, isCut, isWhole, needLine, roomName, rowsOf, runningOf, whereOf, whereWords } from './places';
import { say } from './flows';
import { Pressable } from './press';
import { CLOSED, needKey, type NeedItem } from './protocol';
import { botIn, botName, cardOf, isBotOfPm, nameOfTask, roleIn, roomsOf } from './room';
import { Rows, useHold } from './rows';
import { ask, call, endAsking, hostName, hostOf, navigate, openPlace, openRoom, refresh, show, stopAsking, toast, useAway, useNeeds, useStore } from './store';
import { BranchLine, ListRow, TabRow } from './tab-row';
import { Text } from './text';
import { MONO, useColors } from './theme';
import { AGENT_NAMES, AgentIcon, ago, Button, Heading, Icon, IconButton, Sheet, useCalm } from './ui';
import { t } from './words';

// A plan and an agent's questions are read and answered in the chat. VI: Kế hoạch và câu hỏi của agent được đọc và trả lời trong chat.
const isInChat = ({ tool, choose }: NeedItem & { kind: 'approval' }) => !!choose || tool === 'AskUserQuestion' || tool === 'ExitPlanMode';

// What a job of a PM waits for is answered on its card in the room. VI: Điều mà một việc của PM đang chờ thì trả lời trên thẻ của nó trong phòng.
function useCardOf(hostId: string, need: NeedItem) {
   const view = useStore((state) => state.homes[hostId]);
   const at = cardOf(view, need);
   if (!at) return undefined;
   const room = roomsOf(view).find(({ desk }) => desk === at.desk)!;
   const job = room.jobs.find(({ id }) => id === at.job);
   const wait = job?.waits?.find(({ approval }) => approval.approvalId === at.card);
   const role = wait ? job!.steps.find(({ id }) => id === wait.step)?.role : job && roleIn(job);
   return {
      title: need.kind === 'flow' ? say(need.detail) : `${say(botName(room, role))} ${say(wait!.words)}`,
      about: `${say(botName(room))} · ${roomName(view, at.desk)} · ${job ? nameOfTask(job.task) : need.kind === 'flow' ? need.task : ''}`,
      icon: !job || role || wait || need.kind !== 'flow' || job.asks.find(({ id }) => id === at.card)?.why !== 'gate' ? <Bot cell={botIn(room, role, 'ask')} /> : <You size={30} />,
      open: () => (endAsking(), openRoom(hostId, at.desk, at.card, at.job)),
   };
}

// `place` names the computer when a list holds several. VI: `place` ghi tên máy khi danh sách có nhiều máy.
export function NeedRow({ hostId, need, place }: { hostId: string; need: NeedItem; place?: string }) {
   const view = useStore((state) => state.homes[hostId]);
   const { title, text } = needLine(need, view);
   const where = whereOf(view, need);
   const { colors } = useColors();
   const card = useCardOf(hostId, need);
   if (card) return <ListRow icon={card.icon} title={card.title} about={place ? `${place} · ${card.about}` : card.about} right={<Text style={{ fontSize: 13, color: colors.muted }}>{ago(need.at)}</Text>} onPress={card.open} />;
   const open = () => {
      if (need.kind === 'flow') {
         endAsking();
         return navigate({ name: 'flow', hostId, worktreeId: need.worktreeId, runId: need.runId });
      }
      if (need.kind !== 'approval' || !isInChat(need)) return ask(hostId, need);
      endAsking();
      openPlace(hostId, need.worktreeId, need.chatId);
   };
   return (
      <ListRow
         icon={need.kind === 'flow' ? <Icon name="Workflow" size={22} color={colors.attention} /> : <AgentIcon agent={need.agent} size={22} />}
         title={title}
         about={where ? <View><Text numberOfLines={1} style={{ fontSize: 13, lineHeight: 19, color: colors.muted }}>{text}</Text><BranchLine {...where} before={[place, where.before].filter(Boolean).join(' · ')} /></View> : place ? `${place} · ${text}` : text}
         right={<Text style={{ fontSize: 13, color: colors.muted }}>{ago(need.at)}</Text>}
         onPress={open}
      />
   );
}

// Sends an answer and says how it went; `then` runs once the request is over, answered here or elsewhere. While the computer cannot be
// reached nothing can be answered. It tells whether the computer took the answer; an empty `said` says nothing. VI: Gửi câu trả lời và báo kết quả; `then` chạy khi yêu cầu đã xong, dù trả lời ở đây hay nơi khác. Khi không tới được máy
// VI: tính thì không trả lời được gì. Nó cho biết máy tính đã nhận câu trả lời chưa; `said` trống thì không báo gì.
function useSend(hostId: string, then?: () => void) {
   const online = useStore((state) => state.status[hostId] === 'online');
   const [sending, setSending] = useState(false);
   // An answer that was not sent stays here with why, to be sent again. VI: Câu trả lời chưa gửi được thì còn ở đây kèm lý do, để gửi lại.
   const [problem, setProblem] = useState('');
   const send = (said: string, args: [method: string, ...rest: unknown[]]) => {
      buzz();
      setSending(true);
      setProblem('');
      return call(hostId, ...args).then(
         () => {
            refresh(hostId, 0);
            then?.();
            if (said) toast(said);
            return true;
         },
         (cause: Error) => {
            setSending(false);
            if (cause.message !== CLOSED) {
               setProblem(t('Could not send: {0}', cause.message));
               return false;
            }
            // A request answered elsewhere leaves the list on the next refresh. VI: Yêu cầu đã trả lời nơi khác rời danh sách ở lần làm mới sau.
            then?.();
            refresh(hostId, 0);
            toast(t('This request was already answered or has ended.'));
            return false;
         }
      );
   };
   return { busy: sending || !online, problem, send };
}

// The frame of a request with light going round it. Once it is answered it keeps its height and says how, for VERDICT_MS, before it leaves.
// VI: Khung của một yêu cầu, có vệt sáng chạy quanh. Trả lời xong thì nó giữ nguyên chiều cao và nói kết quả trong VERDICT_MS rồi mới rời đi.
export const VERDICT_MS = 480;
export type Verdict = 'allow' | 'deny';
export function AskCard({ verdict, words = verdict && t(verdict === 'allow' ? 'Allowed' : 'Denied'), style, children, ...rest }: Omit<ViewProps, 'style'> & { verdict?: Verdict; words?: string; style?: StyleProp<ViewStyle>; children: ReactNode }) {
   const { colors } = useColors();
   const height = useRef(0);
   useEffect(() => {
      if (words && verdict) AccessibilityInfo.announceForAccessibility(words);
   }, [verdict]);
   return (
      <View
         {...rest}
         onLayout={({ nativeEvent }) => void (verdict || (height.current = nativeEvent.layout.height))}
         style={[{ borderRadius: 16, backgroundColor: colors.card }, style, !!verdict && { minHeight: height.current, justifyContent: 'center' }]}
      >
         <Ring kind="ask" color={colors.attention} radius={16} fill={colors.card} />
         {verdict ? (
            <Text style={{ textAlign: 'center', fontSize: 16, lineHeight: 22, fontWeight: '600', color: verdict === 'allow' ? colors.added : colors.muted }}>
               {verdict === 'allow' ? `✓ ${words}` : words}
            </Text>
         ) : (
            children
         )}
      </View>
   );
}

// A command that shows whole, with its answers; its name opens the sheet, which has the others. VI: Một lệnh hiện trọn vẹn, kèm các câu trả lời; chạm vào tên thì mở bảng có thêm lựa chọn khác.
function NeedCard({ hostId, need, place }: { hostId: string; need: NeedItem & { kind: 'approval' }; place?: string }) {
   const { colors } = useColors();
   const { busy, problem, send } = useSend(hostId);
   const view = useStore((state) => state.homes[hostId]);
   const { title } = needLine(need, view);
   const where = whereOf(view, need);
   const card = useCardOf(hostId, need);
   const hold = useHold();
   const [verdict, setVerdict] = useState<Verdict>();
   // The request may be off the list before the answer's own reply is here. VI: Yêu cầu có thể rời danh sách trước khi có phản hồi của chính câu trả lời.
   const answer = async (decision: Verdict) => {
      hold(Infinity);
      const isTaken = await send('', ['chat.answer', need.chatId, need.approvalId, { decision }]);
      if (isTaken) setVerdict(decision);
      hold(isTaken ? performance.now() + VERDICT_MS : 0);
   };
   return (
      <AskCard verdict={verdict} style={{ paddingHorizontal: 10, paddingBottom: 10 }}>
         <Pressable accessibilityRole="button" accessibilityHint={t('More answers')} onPress={card?.open ?? (() => ask(hostId, need))} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 40 }}>
            {card ? card.icon : <AgentIcon agent={need.agent} size={18} />}
            <Text numberOfLines={1} style={{ flex: 1, fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.text }}>
               {place ? `${place} · ${card?.title ?? title}` : (card?.title ?? title)}
            </Text>
            <Text style={{ fontSize: 13, color: colors.muted }}>{ago(need.at)}</Text>
         </Pressable>
         {card ? <Text numberOfLines={1} style={{ paddingBottom: 6, fontSize: 13, lineHeight: 18, color: colors.muted }}>{card.about}</Text> : where && <View style={{ paddingBottom: 6 }}><BranchLine {...where} /></View>}
         <Text style={{ fontFamily: MONO, fontSize: 13, lineHeight: 19, color: colors.text, backgroundColor: colors.subtle, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 6 }}>{need.detail}</Text>
         {!!problem && <Text accessibilityLiveRegion="polite" style={{ paddingTop: 6, color: colors.error, fontSize: 13, lineHeight: 18 }}>{problem}</Text>}
         <View style={{ flexDirection: 'row', gap: 8, paddingTop: 8 }}>
            <Button variant="primary" label={t('Allow')} accessibilityLabel={`${t('Allow')}, ${title}`} disabled={busy} onPress={() => void answer('allow')} style={{ flex: 1 }} />
            <Button variant="secondary" label={t('Deny')} accessibilityLabel={`${t('Deny')}, ${title}`} disabled={busy} onPress={() => void answer('deny')} style={{ flex: 1 }} />
         </View>
      </AskCard>
   );
}

// What needs the person, on the first screen: all of it, or the first few and `more` for the others, so the desks stay in view. `above` changes with whatever else may push it down, so an answer never lands under a finger on its way to something else.
// VI: Những gì cần người dùng, trên màn đầu tiên: tất cả, hoặc vài việc đầu và `more` cho phần còn lại, để các bàn vẫn nằm trong tầm mắt. `above` đổi theo những thứ khác có thể đẩy phần này xuống, để nút trả lời không rơi đúng dưới ngón tay đang nhắm chỗ khác.
const FIRST_NEEDS = 3;
export function NeedList({ above, more }: { above: string; more?: () => void }) {
   const { colors } = useColors();
   const all = useNeeds();
   const needs = more ? all.slice(0, FIRST_NEEDS) : all;
   // The cards under an answered one move up under the finger. VI: Các thẻ dưới thẻ vừa trả lời sẽ dời lên ngay dưới ngón tay.
   const [moves, setMoves] = useState(0);
   const calm = useCalm([above, moves, ...needs.map(({ hostId, need }) => `${hostId}:${needKey(need)}`)].join());
   const rest = needs.filter(({ need }) => !canAnswerInList(need));
   return (
      <View {...calm}>
      <Rows up moved={() => setMoves((now) => now + 1)} style={{ gap: 8, paddingTop: needs.length ? 4 : 0 }}>
         {needs.map(({ hostId, need, place }) => need.kind === 'approval' && canAnswerInList(need) && <NeedCard key={`${hostId}:${needKey(need)}`} hostId={hostId} need={need} place={place} />)}
         {!!rest.length && (
            <Rows key="rest" style={{ padding: 4, borderRadius: 16, backgroundColor: colors.attention + '1f' }}>
               {rest.map(({ hostId, need, place }) => (
                  <NeedRow key={`${hostId}:${needKey(need)}`} hostId={hostId} need={need} place={place} />
               ))}
            </Rows>
         )}
         {more && all.length > needs.length && <Button key="more" variant="ghost" label={t('{0} more', all.length - needs.length)} accessibilityLabel={`${t('{0} more', all.length - needs.length)}, ${t('Needs you')}`} onPress={more} />}
      </Rows>
      </View>
   );
}

// What waited on a computer that is away now, in grey: it cannot be answered from here until that computer is back.
// VI: Những gì đang chờ trên máy nay mất kết nối, màu xám: chưa trả lời được từ đây cho tới khi máy đó trở lại.
export function AwayNeeds() {
   const { colors } = useColors();
   return useAway().map(({ id, name, count }) => (
      <Text key={id} style={{ paddingHorizontal: 16, paddingVertical: 8, color: colors.muted, fontSize: 14, lineHeight: 20 }}>
         {count === 1 ? t('1 was waiting on {0}, now offline', name) : t('{0} were waiting on {1}, now offline', count, name)}
      </Text>
   ));
}

// The bell's sheet: one request to answer, or all of them with what is being worked on below. A request answered anywhere
// else leaves by itself. VI: Bảng của chuông: một yêu cầu để trả lời, hoặc tất cả, kèm những gì đang làm ở dưới. Yêu cầu đã
// VI: được trả lời ở nơi khác thì tự rời đi.
export function NeedSheet() {
   const asking = useStore((state) => state.asking);
   const view = useStore((state) => state.homes[asking?.hostId ?? '']);
   const host = useStore((state) => state.hosts.find(({ id }) => id === asking?.hostId));
   // A flow is decided on its own page. VI: Quy trình được quyết định ở trang riêng của nó.
   const need = asking && view?.needs.filter((one) => one.kind !== 'flow').find((one) => needKey(one) === asking.key);
   useEffect(() => {
      if (asking?.key && !need) stopAsking();
   }, [asking, need]);
   return (
      <Sheet
         title={need ? needLine(need, view).title : t('Needs you')}
         open={!!need || !!asking?.all}
         close={stopAsking}
         whole={!!need}
         left={need && asking?.all && <IconButton name="ChevronLeft" label={t('Back')} onPress={stopAsking} />}
      >
         {asking?.hostId && need ? (
            <Answer key={asking.key} hostId={asking.hostId} computer={hostName(host)} need={need} />
         ) : (
            asking?.all && <Everything />
         )}
      </Sheet>
   );
}

function Everything() {
   const { colors } = useColors();
   const needs = useNeeds();
   const hosts = useStore((state) => state.hosts);
   const status = useStore((state) => state.status);
   const homes = useStore((state) => state.homes);
   const shown = useStore(hostOf);
   const online = hosts.filter(({ id }) => status[id] === 'online');
   const working = online.flatMap((host) => {
      const view = homes[host.id];
      if (!view) return [];
      return [...rowsOf(desksOf(host.id, view)), ...runningOf(host.id, view)].filter(({ state }) => groupOf(state) === 'working').map((row) => ({ hostId: host.id, row, place: host.id === shown ? undefined : hostName(host) }));
   });
   return (
      <>
         <Rows style={{ paddingHorizontal: 8 }}>
            {needs.map(({ hostId, need, place }) => (
               <NeedRow key={`${hostId}:${needKey(need)}`} hostId={hostId} need={need} place={place} />
            ))}
         </Rows>
         {!needs.length && <Text style={{ paddingHorizontal: 16, paddingBottom: 8, textAlign: 'center', color: colors.muted, fontSize: 14, lineHeight: 20 }}>{t('Nothing needs you')}</Text>}
         <AwayNeeds />
         {!!working.length && <Heading list title={t('Working')} count={working.length} />}
         <View style={{ paddingHorizontal: 8 }}>
            {working.map(({ hostId, row, place }) => (
               <TabRow
                  key={`${hostId}:${row.key}`}
                  hostId={hostId}
                  row={row}
                  place={place}
                  onPress={() => {
                     endAsking();
                     show(row.route);
                  }}
               />
            ))}
         </View>
      </>
   );
}

function Answer({ hostId, computer, need }: { hostId: string; computer: string; need: Exclude<NeedItem, { kind: 'flow' }> }) {
   const { colors } = useColors();
   const calm = useCalm();
   const view = useStore((state) => state.homes[hostId]);
   const where = whereWords(whereOf(view, need), need.worktree);
   const { busy, problem, send } = useSend(hostId, stopAsking);
   const leave = (go: () => void) => {
      endAsking();
      go();
   };
   const heading = { color: colors.text, fontSize: 17, lineHeight: 22, fontWeight: '600' } as const;
   const about = (words: string) => <Text style={{ color: colors.muted, fontSize: 14, lineHeight: 20 }}>{words}</Text>;
   const code = (words: string) =>
      !!words && (
         <Text style={{ fontFamily: MONO, fontSize: 13, lineHeight: 19, color: colors.text, backgroundColor: colors.subtle, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10 }}>
            {words}
         </Text>
      );
   const body = { gap: 10, paddingHorizontal: 16 };
   const failed = !!problem && (
      <Text accessibilityLiveRegion="polite" style={{ color: colors.error, fontSize: 14, lineHeight: 19 }}>
         {problem}
      </Text>
   );
   if (need.kind === 'terminal') {
      return (
         <View style={body} {...calm}>
            {about(t('{0} · Terminal · {1}', AGENT_NAMES[need.agent] ?? need.agent, computer))}
            <Text style={heading}>{t('Terminal agent needs approval')}</Text>
            {code(need.detail)}
            <Button wide variant="primary" label={t('Open terminal')} onPress={() => leave(() => show({ name: 'terminal', hostId, ptyId: need.ptyId, title: need.worktree }))} />
         </View>
      );
   }
   const inChat = isInChat(need);
   // A bot of the PM is allowed one command at a time from here. VI: Từ đây, bot của PM chỉ được cho chạy từng lệnh một.
   const isOfPm = isBotOfPm(view, need.chatId);
   const answer = (decision: 'allow' | 'allow-session' | 'deny') =>
      send(decision === 'deny' ? t('Denied') : t('Allowed'), ['chat.answer', need.chatId, need.approvalId, { decision }]);
   const open = () => leave(() => openPlace(hostId, need.worktreeId, need.chatId));
   return (
      <View style={body} {...calm}>
         {about(`${AGENT_NAMES[need.agent] ?? need.agent} · ${where} · ${computer}`)}
         <Text style={heading}>
            {need.tool === 'AskUserQuestion' ? t('Agent question') : need.tool === 'ExitPlanMode' ? t('Review plan') : need.choose ? t('Choose a project for the flow') : askTitle(need.tool, need.detail)}
         </Text>
         {code(need.detail)}
         {!inChat && !isWhole(need.tool, need.detail) && (
            <Text style={{ color: colors.attention, fontSize: 14, lineHeight: 19 }}>
               {isCut(need.detail) ? t('This is only the start. Open the chat to read all of it.') : t('Open the chat to see all of what it would do.')}
            </Text>
         )}
         {failed}
         {inChat ? (
            <Button wide variant="primary" label={t('Open chat')} onPress={open} />
         ) : (
            <>
               <Button wide variant="primary" label={t('Allow')} disabled={busy} onPress={() => answer('allow')} />
               <View style={{ flexDirection: 'row', gap: 8 }}>
                  {!isOfPm && <Button wide variant="secondary" label={t('Allow for session')} disabled={busy} onPress={() => answer('allow-session')} style={{ flex: 1 }} />}
                  <Button wide variant="secondary" label={t('Deny')} disabled={busy} onPress={() => answer('deny')} style={{ flex: 1 }} />
               </View>
               <Button variant="ghost" label={t('Open chat')} onPress={open} />
            </>
         )}
      </View>
   );
}
