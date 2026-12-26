// The agent sessions of a computer (DTD-2120): a row for one, all of them, and one to read before going on with it.
// VI: Các phiên agent của một máy (DTD-2120): một dòng cho mỗi phiên, tất cả các phiên, và một phiên để đọc trước khi làm tiếp.
import { useEffect, useState } from 'react';
import { FlatList, View } from 'react-native';
import { Markdown } from './markdown';
import { oldChats, sessionRoute, tabOf, type Row } from './places';
import type { PhoneSaid, PhoneSession } from './protocol';
import { call, loadSessions, navigate, openPlace, refresh, show, toast, useStore } from './store';
import { ListRow, TabRow } from './tab-row';
import { Text } from './text';
import { STATE, useColors } from './theme';
import { AGENT_NAMES, AgentIcon, ago, Button, Chip, Connection, Dot, Empty, Screen, Segments, Skeleton, usePull } from './ui';
import { t } from './words';

const placeOf = ({ place }: PhoneSession) => place || t('Shared desk');
const fromOf = ({ from, live }: PhoneSession) => (live ? t('In a terminal') : from === 'flowie' ? t('Tab closed') : from === 'bot' ? t('An old bot’s chat') : t('Outside Flowie'));

export function SessionRow({ hostId, session }: { hostId: string; session: PhoneSession }) {
   const { colors } = useColors();
   const open = sessionRoute(hostId, session);
   const view = useStore((state) => state.homes[hostId]);
   // Flowie also holds chats with no tab: one may be at work, and one that rests is like any closed tab. VI: Flowie còn giữ các chat không có tab: chat có thể đang làm việc, còn chat đang nghỉ thì như mọi tab đã đóng.
   const works = !!view?.running?.some(({ chatId }) => chatId === session.open?.chatId);
   const isTab = !!open && !!tabOf(open, view);
   return (
      <ListRow
         icon={<AgentIcon agent={session.agent} size={22} />}
         title={session.title}
         about={`${placeOf(session)} · ${works ? t('Working') : isTab ? t('Open now') : fromOf(session)}`}
         right={
            <>
               {(works || (session.live && !open)) && <Dot color={STATE.working} live />}
               <Text style={{ fontSize: 13, color: colors.muted }}>{ago(session.at)}</Text>
            </>
         }
         onPress={() => (open ? show(open) : navigate({ name: 'read', hostId, session }))}
      />
   );
}

// A chat of a bot on an older computer, which cannot list its sessions. VI: Chat của bot trên máy đời cũ, vốn chưa liệt kê được các phiên của mình.
export const OldChatRow = ({ hostId, row }: { hostId: string; row: Row }) => <TabRow hostId={hostId} row={row} place={row.place === row.title ? undefined : row.place} onPress={() => show(row.route)} />;

export function Sessions({ hostId }: { hostId: string }) {
   const { colors } = useColors();
   const all = useStore((state) => state.sessions[hostId]);
   const view = useStore((state) => state.homes[hostId]);
   const online = useStore((state) => state.status[hostId] === 'online');
   const [agent, setAgent] = useState('all');
   const pull = usePull(() => loadSessions(hostId));
   useEffect(() => {
      if (online) void loadSessions(hostId);
   }, [online]);
   const list: (PhoneSession | Row)[] = Array.isArray(all) ? all : view ? oldChats(hostId, view) : [];
   const agents = [...new Set(list.map((one) => one.agent ?? ''))];
   return (
      <Screen>
         <Connection hostId={hostId} />
         {agents.length > 1 && (
            <View style={{ paddingHorizontal: 14, paddingBottom: 8 }}>
               <Segments>
                  {['all', ...agents].map((one) => (
                     <Chip key={one} selected={one === agent} onPress={() => setAgent(one)}>
                        {one === 'all' ? t('All') : (AGENT_NAMES[one] ?? one)}
                     </Chip>
                  ))}
               </Segments>
            </View>
         )}
         <FlatList
            data={list.filter((one) => agent === 'all' || one.agent === agent)}
            keyExtractor={({ key }) => key}
            refreshControl={pull}
            contentContainerStyle={{ paddingHorizontal: 8, paddingBottom: 16 }}
            renderItem={({ item }) => ('crew' in item ? <OldChatRow hostId={hostId} row={item} /> : <SessionRow hostId={hostId} session={item} />)}
            ListEmptyComponent={all ? <Empty title={t('No sessions')} /> : online ? <Skeleton /> : <View style={{ backgroundColor: colors.bg }} />}
         />
      </Screen>
   );
}

// What was said in a session, to read, and what going on with it would do. The computer checks that again and refuses when it has changed, so
// nobody writes into a session that is open in a terminal by surprise.
// VI: Những gì đã nói trong một phiên, để đọc, và việc làm tiếp sẽ làm gì. Máy tính kiểm tra lại điều đó và từ chối khi nó đã đổi, để không ai vô
// VI: tình ghi vào phiên đang mở trong terminal.
export function Read({ hostId, session: given }: { hostId: string; session: PhoneSession }) {
   const { colors } = useColors();
   const online = useStore((state) => state.status[hostId] === 'online');
   const session = useStore((state) => {
      const all = state.sessions[hostId];
      return (Array.isArray(all) && all.find(({ key }) => key === given.key)) || given;
   });
   const [said, setSaid] = useState<PhoneSaid[]>();
   const [problem, setProblem] = useState('');
   const [busy, setBusy] = useState(false);
   useEffect(() => {
      if (!online) return;
      void call<PhoneSaid[]>(hostId, 'mobile.session', given.key).then(
         (next) => {
            setSaid(next);
            setProblem('');
         },
         (cause: Error) => setProblem(cause.message)
      );
   }, [online]);
   const goOn = async () => {
      setBusy(true);
      try {
         const made = await call<{ worktreeId: string; chatId?: string; ptyId?: string }>(hostId, 'mobile.continue', session.key, session.how);
         // The computer lists the chat once its window has made the tab. VI: Máy tính liệt kê chat sau khi cửa sổ đã tạo tab.
         setTimeout(() => refresh(hostId, 0), 1000);
         if (made.ptyId) show({ name: 'terminal', hostId, ptyId: made.ptyId, title: placeOf(session) });
         else openPlace(hostId, made.worktreeId, made.chatId);
      } catch (cause) {
         toast((cause as Error).message);
         void loadSessions(hostId);
      } finally {
         setBusy(false);
      }
   };
   const note =
      session.how === 'copy'
         ? t('Something was written here a few minutes ago, so it is probably still open in a terminal. A copy goes on from this point. The terminal and the copy do not see each other’s new messages.')
         : session.how === 'same'
           ? [t('Goes on as a chat on the desk of {0}. It shows on the computer too.', placeOf(session)), session.from === 'outside' && t('If it is still open in a terminal, close it there first.')].filter(Boolean).join(' ')
           : session.live
             ? t('Something was written here a few minutes ago, so it is probably still open in a terminal. A new chat gets what was said here and goes on from it.')
             : t('Its folder is not one of Flowie’s projects. A new chat on the shared desk gets what was said here and goes on from it.');
   return (
      <Screen
         page
         lead={<AgentIcon agent={session.agent} size={22} />}
         subtitle={
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
               {session.live && <Dot color={STATE.working} live />}
               <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 13, lineHeight: 18, color: colors.muted }}>
                  {[placeOf(session), fromOf(session), ago(session.at)].join(' · ')}
               </Text>
            </View>
         }
         footer={
            said && (
               <View style={{ gap: 9, paddingHorizontal: 14, paddingTop: 10, paddingBottom: 12, borderTopWidth: 1, borderColor: colors.border }}>
                  <Text style={{ fontSize: 13.5, lineHeight: 19, color: colors.muted }}>{note}</Text>
                  <Button
                     wide
                     variant="primary"
                     label={session.how === 'copy' ? t('Continue in a copy') : session.how === 'new' ? t('Continue in a new chat') : t('Continue')}
                     busy={busy}
                     disabled={!online}
                     onPress={() => void goOn()}
                  />
               </View>
            )
         }
      >
         <Connection hostId={hostId} />
         {problem ? (
            <Empty title={t('Cannot show this session')}>{problem}</Empty>
         ) : !said ? (
            <Skeleton />
         ) : (
            <FlatList
               // Upside down, so it opens at the end without laying out all of it first. VI: Đảo ngược, để mở ra ngay ở cuối mà không phải dàn hết trước.
               inverted={!!said.length}
               data={[...said].reverse()}
               keyExtractor={(_, index) => String(said.length - index)}
               contentContainerStyle={{ paddingHorizontal: 16, paddingVertical: 12, gap: 14 }}
               ListEmptyComponent={<Empty title={t('Nothing was said here')} />}
               renderItem={({ item: { me, text } }) =>
                  me ? (
                     <View style={{ alignSelf: 'flex-end', maxWidth: '85%', borderRadius: 16, paddingHorizontal: 15, paddingVertical: 10, backgroundColor: colors.subtle }}>
                        <Text selectable style={{ fontSize: 16, lineHeight: 24, color: colors.text }}>{text}</Text>
                     </View>
                  ) : (
                     <Markdown selectable text={text} />
                  )
               }
            />
         )}

      </Screen>
   );
}
