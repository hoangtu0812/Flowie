// What needs the person: a line in a list, and one sheet that answers it from any screen, without leaving the list.
// VI: Những gì cần người dùng: một dòng trong danh sách, và một bảng để trả lời ngay từ mọi màn mà không rời danh sách.
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { askTitle, canAnswerInList, desksOf, groupOf, isCut, isWhole, needLine, rowsOf, runningOf } from './places';
import { CLOSED, needKey, type NeedItem } from './protocol';
import { ask, call, endAsking, hostName, hostOf, openPlace, refresh, show, stopAsking, toast, useAway, useNeeds, useStore } from './store';
import { ListRow, TabRow } from './tab-row';
import { Text } from './text';
import { MONO, useColors } from './theme';
import { AGENT_NAMES, AgentIcon, ago, Button, Heading, IconButton, Sheet, useCalm } from './ui';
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
         icon={<AgentIcon agent={need.agent} size={22} />}
         title={title}
         about={place ? `${place} · ${text}` : text}
         right={<Text style={{ fontSize: 13, color: colors.muted }}>{ago(need.at)}</Text>}
         onPress={open}
      />
   );
}

// Sends an answer and says how it went; `then` runs once the request is over, answered here or elsewhere. While the computer cannot be
// reached nothing can be answered. VI: Gửi câu trả lời và báo kết quả; `then` chạy khi yêu cầu đã xong, dù trả lời ở đây hay nơi khác. Khi không tới được máy
// VI: tính thì không trả lời được gì.
function useSend(hostId: string, then?: () => void) {
   const online = useStore((state) => state.status[hostId] === 'online');
   const [sending, setSending] = useState(false);
   // An answer that was not sent stays here with why, to be sent again. VI: Câu trả lời chưa gửi được thì còn ở đây kèm lý do, để gửi lại.
   const [problem, setProblem] = useState('');
   const send = (said: string, args: [method: string, ...rest: unknown[]]) => {
      setSending(true);
      setProblem('');
      void call(hostId, ...args).then(
         () => {
            refresh(hostId, 0);
            then?.();
            toast(said);
         },
         (cause: Error) => {
            setSending(false);
            if (cause.message !== CLOSED) return setProblem(t('Could not send: {0}', cause.message));
            // A request answered elsewhere leaves the list on the next refresh. VI: Yêu cầu đã trả lời nơi khác rời danh sách ở lần làm mới sau.
            then?.();
            refresh(hostId, 0);
            toast(t('This request was already answered or has ended.'));
         }
      );
   };
   return { busy: sending || !online, problem, send };
}

// A command that shows whole, with its answers; its name opens the sheet, which has the others. VI: Một lệnh hiện trọn vẹn, kèm các câu trả lời; chạm vào tên thì mở bảng có thêm lựa chọn khác.
function NeedCard({ hostId, need, place }: { hostId: string; need: NeedItem & { kind: 'approval' }; place?: string }) {
   const { colors } = useColors();
   const { busy, problem, send } = useSend(hostId);
   const view = useStore((state) => state.homes[hostId]);
   const { title } = needLine(need, view);
   const answer = (decision: 'allow' | 'deny') => send(decision === 'deny' ? t('Denied') : t('Allowed'), ['chat.answer', need.chatId, need.approvalId, { decision }]);
   return (
      <View style={{ paddingHorizontal: 10, paddingBottom: 10, borderRadius: 16, borderWidth: 1, borderColor: colors.attention, backgroundColor: colors.card }}>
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
            <Button variant="primary" label={t('Allow')} accessibilityLabel={`${t('Allow')}, ${title}`} disabled={busy} onPress={() => answer('allow')} style={{ flex: 1 }} />
            <Button variant="secondary" label={t('Deny')} accessibilityLabel={`${t('Deny')}, ${title}`} disabled={busy} onPress={() => answer('deny')} style={{ flex: 1 }} />
         </View>
      </View>
   );
}

// What needs the person, on the first screen: all of it, or the first few and `more` for the others, so the desks stay in view. `above` changes with whatever else may push it down, so an answer never lands under a finger on its way to something else.
// VI: Những gì cần người dùng, trên màn đầu tiên: tất cả, hoặc vài việc đầu và `more` cho phần còn lại, để các bàn vẫn nằm trong tầm mắt. `above` đổi theo những thứ khác có thể đẩy phần này xuống, để nút trả lời không rơi đúng dưới ngón tay đang nhắm chỗ khác.
const FIRST_NEEDS = 3;
export function NeedList({ above, more }: { above: string; more?: () => void }) {
   const { colors } = useColors();
   const all = useNeeds();
   const needs = more ? all.slice(0, FIRST_NEEDS) : all;
   const calm = useCalm([above, ...needs.map(({ hostId, need }) => `${hostId}:${needKey(need)}`)].join());
   const rest = needs.filter(({ need }) => !canAnswerInList(need));
   if (!needs.length) return null;
   return (
      <View {...calm} style={{ gap: 8, marginTop: 4 }}>
         {needs.map(({ hostId, need, place }) => need.kind === 'approval' && canAnswerInList(need) && <NeedCard key={`${hostId}:${needKey(need)}`} hostId={hostId} need={need} place={place} />)}
         {!!rest.length && (
            <View style={{ padding: 4, borderRadius: 16, backgroundColor: colors.attention + '1f' }}>
               {rest.map(({ hostId, need, place }) => (
                  <NeedRow key={`${hostId}:${needKey(need)}`} hostId={hostId} need={need} place={place} />
               ))}
            </View>
         )}
         {more && all.length > needs.length && <Button variant="ghost" label={t('{0} more', all.length - needs.length)} accessibilityLabel={`${t('{0} more', all.length - needs.length)}, ${t('Needs you')}`} onPress={more} />}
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
         <View style={{ paddingHorizontal: 8 }}>
            {needs.map(({ hostId, need, place }) => (
               <NeedRow key={`${hostId}:${needKey(need)}`} hostId={hostId} need={need} place={place} />
            ))}
         </View>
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
   const inChat = isInChat(need.tool);
   const answer = (decision: 'allow' | 'allow-session' | 'deny') =>
      send(decision === 'deny' ? t('Denied') : t('Allowed'), ['chat.answer', need.chatId, need.approvalId, { decision }]);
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
