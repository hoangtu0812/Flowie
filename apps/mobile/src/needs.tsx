// What needs the person: a line in a list, and one sheet that answers it from any screen, without leaving the list.
// VI: Những gì cần người dùng: một dòng trong danh sách, và một bảng để trả lời ngay từ mọi màn mà không rời danh sách.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, View, type StyleProp, type ViewProps, type ViewStyle } from 'react-native';
import { Ring } from './effects';
import { buzz } from './haptics';
import { askTitle, canAnswerInList, desksOf, groupOf, isCut, isWhole, needLine, oldChats, rowsOf, runningOf } from './places';
import { Pressable } from './press';
import { CLOSED, needKey, type NeedItem } from './protocol';
import { Rows, useHold } from './rows';
import { ask, call, endAsking, hostName, hostOf, openPlace, refresh, show, stopAsking, toast, useAway, useNeeds, useStore } from './store';
import { ListRow, TabRow } from './tab-row';
import { Text, TextInput } from './text';
import { MONO, useColors } from './theme';
import { AGENT_NAMES, AgentIcon, ago, Button, Heading, Icon, IconButton, Sheet, useCalm } from './ui';
import { t } from './words';

// A plan and an agent's questions are read and answered in the chat. VI: Kế hoạch và câu hỏi của agent được đọc và trả lời trong chat.
const isInChat = (tool: string) => tool === 'AskUserQuestion' || tool === 'ExitPlanMode';

// `place` names the computer when a list holds several. VI: `place` ghi tên máy khi danh sách có nhiều máy.
export function NeedRow({ hostId, need, place }: { hostId: string; need: NeedItem; place?: string }) {
   const view = useStore((state) => state.homes[hostId]);
   const { title, text } = needLine(need, view);
   const { colors } = useColors();
   const open = () => {
      if (need.kind !== 'approval' || !isInChat(need.tool)) return ask(hostId, need);
      endAsking();
      openPlace(hostId, need.worktreeId, need.chatId);
   };
   return (
      <ListRow
         icon={need.kind === 'bot' ? <Icon name="MessageSquare" size={22} color={colors.text} /> : <AgentIcon agent={need.agent} size={22} />}
         title={title}
         about={place ? `${place} · ${text}` : text}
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
   const send = (said: string, args: [method: string, ...rest: unknown[]], stays = false) => {
      buzz();
      setSending(true);
      setProblem('');
      return call(hostId, ...args).then(
         () => {
            refresh(hostId, 0);
            if (!stays) then?.();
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
         <Pressable accessibilityRole="button" accessibilityHint={t('More answers')} onPress={() => ask(hostId, need)} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 40 }}>
            <AgentIcon agent={need.agent} size={18} />
            <Text numberOfLines={1} style={{ flex: 1, fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.text }}>
               {place ? `${place} · ${title}` : title}
            </Text>
            <Text style={{ fontSize: 13, color: colors.muted }}>{ago(need.at)}</Text>
         </Pressable>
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
      <Rows up moved={() => setMoves((now) => now + 1)} style={{ gap: 8, paddingTop: 4 }}>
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
   const need = asking && view?.needs.find((one) => needKey(one) === asking.key);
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
            <Answer key={asking.key + (need.kind === 'bot' ? `:${need.question}:${need.version}` : '')} hostId={asking.hostId} computer={hostName(host)} need={need} />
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
      return [...rowsOf(desksOf(host.id, view)), ...runningOf(host.id, view), ...oldChats(host.id, view)].filter(({ state }) => groupOf(state) === 'working').map((row) => ({ hostId: host.id, row, place: host.id === shown ? undefined : hostName(host) }));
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

function Answer({ hostId, computer, need }: { hostId: string; computer: string; need: NeedItem }) {
   const { colors } = useColors();
   const calm = useCalm();
   const bots = useStore((state) => state.homes[hostId]?.bots);
   const [text, setText] = useState('');
   const { busy, problem, send } = useSend(hostId, stopAsking);
   // An item with another question stays open for it. VI: Item còn câu hỏi khác thì ở lại để trả lời tiếp.
   const more = need.kind === 'bot' && !need.asks && (need.question ?? 0) + 1 < (need.questions ?? 1);
   const act = (said: string, ...args: [method: string, ...rest: unknown[]]) => send(said, args, more);
   const leave = (go: () => void) => {
      endAsking();
      go();
   };
   const homeOf = (id: string) => 'bot::' + bots?.find((bot) => bot.id === id)?.folder;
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
   if (need.kind === 'approval') {
      const inChat = isInChat(need.tool);
      const answer = (decision: 'allow' | 'allow-session' | 'deny') =>
         act(decision === 'deny' ? t('Denied') : t('Allowed'), 'chat.answer', need.chatId, need.approvalId, { decision });
      const open = () => leave(() => openPlace(hostId, need.worktreeId, need.chatId));
      return (
         <View style={body} {...calm}>
            {about(`${AGENT_NAMES[need.agent] ?? need.agent} · ${need.worktree} · ${computer}`)}
            <Text style={heading}>
               {need.tool === 'AskUserQuestion' ? t('Agent question') : need.tool === 'ExitPlanMode' ? t('Review plan') : askTitle(need.tool, need.detail)}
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
                     <Button wide variant="secondary" label={t('Allow for session')} disabled={busy} onPress={() => answer('allow-session')} style={{ flex: 1 }} />
                     <Button wide variant="secondary" label={t('Deny')} disabled={busy} onPress={() => answer('deny')} style={{ flex: 1 }} />
                  </View>
                  <Button variant="ghost" label={t('Open chat')} onPress={open} />
               </>
            )}
         </View>
      );
   }
   if (need.asks) {
      return (
         <View style={body} {...calm}>
            {about(`#${need.number} ${need.title} · ${computer}`)}
            <Questions number={need.number} asks={need.asks} busy={busy} send={(picks) => act(t('Sent'), 'bots.answerQuestions', need.botId, need.number, picks, need.version)} />
            {failed}
            <Button variant="ghost" label={t('Open chat')} onPress={() => leave(() => openPlace(hostId, homeOf(need.botId), need.chatId))} />
         </View>
      );
   }
   const reply = (words: string) => act(t('Sent'), 'bots.answer', need.botId, need.number, words, need.question, need.version);
   return (
      <View style={body} {...calm}>
         {about(`#${need.number} ${need.title} · ${computer}`)}
         <Text style={{ color: colors.text, fontSize: 16, lineHeight: 24 }}>
            {(need.questions ?? 1) > 1 ? `${(need.question ?? 0) + 1}/${need.questions} · ` : ''}
            {need.ask}
         </Text>
         {need.options.map((option, index) => (
            <Button key={option} wide variant={need.recommended === index + 1 ? 'primary' : 'secondary'} label={option} disabled={busy} onPress={() => reply(option)} />
         ))}
         <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 4, padding: 4, borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card }}>
            <TextInput
               accessibilityLabel={t('Answer #{0}', need.number)}
               value={text}
               onChangeText={setText}
               placeholder={need.options.length ? t('Another answer…') : t('Answer…')}
               placeholderTextColor={colors.muted}
               multiline
               style={{ flex: 1, minHeight: 44, maxHeight: 120, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, lineHeight: 22, color: colors.text }}
            />
            <IconButton name="ArrowUp" label={t('Send answer')} round primary={!!text.trim()} disabled={busy || !text.trim()} onPress={() => reply(text.trim())} />
         </View>
         {failed}
         <Button variant="ghost" label={t('Open chat')} onPress={() => leave(() => openPlace(hostId, homeOf(need.botId), need.chatId))} />
      </View>
   );
}

type Pick = { answer: string } | { skip: true };

// An item's questions after Desktop's card (QuestionCard in BotHome.tsx): one open at a time, the others a line with
// what was chosen, each answered or skipped, and one Send for all of them.
// VI: Các câu hỏi của một item theo thẻ của Desktop (QuestionCard trong BotHome.tsx): mỗi lúc mở một câu, các câu khác là
// VI: một dòng kèm lựa chọn, mỗi câu được trả lời hoặc bỏ qua, và một nút Send cho tất cả.
export function Questions({ number, asks, busy, send }: { number: number; asks: { text: string; options: string[]; recommended?: number }[]; busy: boolean; send: (picks: Pick[]) => void }) {
   const { colors } = useColors();
   const [picks, setPicks] = useState<(Pick | undefined)[]>(() => asks.map(() => undefined));
   const [at, setAt] = useState(0);
   const [text, setText] = useState('');
   const go = (index: number) => {
      const pick = picks[index];
      setAt(index);
      setText(pick && 'answer' in pick && !asks[index].options.includes(pick.answer) ? pick.answer : '');
   };
   const choose = (pick: Pick) => {
      const now = picks.map((one, index) => (index === at ? pick : one));
      setPicks(now);
      setText('');
      // On to the next question without an answer; -1 closes them all. VI: Sang câu kế chưa trả lời; -1 là đóng hết.
      setAt([...asks.keys()].find((index) => index > at && !now[index]) ?? now.findIndex((one) => !one));
   };
   const answered = picks.filter(Boolean).length;
   return (
      <View style={{ gap: 10 }}>
         {asks.map((ask, index) => {
            const pick = picks[index];
            const said = !pick ? '' : 'skip' in pick ? t('Skipped') : pick.answer;
            if (index !== at) {
               return (
                  <Pressable
                     key={index}
                     accessibilityRole="button"
                     accessibilityLabel={t('Question {0}: {1} {2}', index + 1, ask.text, said || t('Not answered'))}
                     onPress={() => go(index)}
                     style={({ pressed }) => ({ flexDirection: 'row', gap: 10, minHeight: 44, alignItems: 'center', opacity: pressed ? 0.6 : 1 })}
                  >
                     <View style={{ width: 20, alignItems: 'center' }}>
                        {pick ? <Icon name="Check" size={18} color={colors.link} /> : <View style={{ width: 6, height: 6, borderRadius: 999, backgroundColor: colors.muted }} />}
                     </View>
                     <View style={{ flex: 1 }}>
                        <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 14, lineHeight: 20 }}>
                           {ask.text}
                        </Text>
                        {!!said && (
                           <Text numberOfLines={2} style={{ color: colors.text, fontSize: 14, lineHeight: 20 }}>
                              {said}
                           </Text>
                        )}
                     </View>
                  </Pressable>
               );
            }
            return (
               <View key={index} style={{ gap: 8 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
                     <Text style={{ flex: 1, paddingTop: 10, color: colors.text, fontSize: 16, lineHeight: 24, fontWeight: '600' }}>{ask.text}</Text>
                     <Button variant="ghost" label={t('Skip')} accessibilityLabel={t('Skip question {0}', index + 1)} disabled={busy} onPress={() => choose({ skip: true })} />
                  </View>
                  {ask.options.map((option, place) => (
                     <Button
                        key={option}
                        wide
                        radio
                        variant={pick && 'answer' in pick && pick.answer === option ? 'primary' : 'secondary'}
                        selected={!!pick && 'answer' in pick && pick.answer === option}
                        label={ask.recommended === place + 1 ? t('{0} · Recommended', option) : option}
                        disabled={busy}
                        onPress={() => choose({ answer: option })}
                     />
                  ))}
                  <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 4, padding: 4, borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card }}>
                     <TextInput
                        accessibilityLabel={t('Answer #{0}, question {1}', number, index + 1)}
                        value={text}
                        onChangeText={setText}
                        placeholder={ask.options.length ? t('Another answer…') : t('Answer…')}
                        placeholderTextColor={colors.muted}
                        multiline
                        style={{ flex: 1, minHeight: 44, maxHeight: 120, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, lineHeight: 22, color: colors.text }}
                     />
                     <IconButton name="Check" label={t('Use this answer')} round disabled={busy || !text.trim()} onPress={() => choose({ answer: text.trim() })} />
                  </View>
               </View>
            );
         })}
         <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Text style={{ flex: 1, color: colors.muted, fontSize: 14 }}>{t('{0} of {1} answered', answered, asks.length)}</Text>
            <Button variant="primary" label={t('Send')} disabled={busy || answered < asks.length} onPress={() => send(picks as Pick[])} />
         </View>
      </View>
   );
}
