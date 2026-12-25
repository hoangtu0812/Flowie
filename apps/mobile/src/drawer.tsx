// The tabs of a chat's place in one panel from the right, the same for a bot and a worktree: what is open, by what it
// needs, and a new chat. Moving to a tab takes the open one's place, so Back still leads to the list.
// VI: Các tab ở nơi của một chat, trong một bảng trượt từ phải, giống nhau cho bot và worktree: những gì đang mở, xếp theo
// VI: việc cần làm, và chat mới. Chuyển tab thì thay tab đang mở, nên Back vẫn về danh sách.
import { useState, type ReactNode } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { NeedRow } from './needs';
import { OpenSheet } from './open';
import { Overlay } from './overlay';
import { needKey, type BotSummary, type NeedItem, type OverviewTab, type OverviewWorktree } from './protocol';
import { back, call, hostName, navigate, openPlace, refresh, toast, useStore } from './store';
import { AgentRow, agentChats, GROUPS, groupOf, lastWords, startChat } from './tabs';
import { Text } from './text';
import { useColors } from './theme';
import { Badge, Button, Fab, Heading, Icon, IconButton, LineRow, Sheet, stateColor } from './ui';
import { many, t, w } from './words';

// A terminal tab of a worktree or the shared desk. VI: Một tab terminal của worktree hoặc Bàn chung.
export function TerminalRow({ tab, onPress }: { tab: OverviewTab; onPress: () => void }) {
   const { colors } = useColors();
   const running = tab.status === 'running';
   return (
      <LineRow
         lead={<Icon name="SquareTerminal" size={22} color={colors.muted} />}
         title={tab.label || t('Terminal')}
         text={running ? t('Running') : t('Ended')}
         dot={running ? stateColor('running') : undefined}
         onPress={onPress}
      />
   );
}

// The button with the number of tabs, and its panel. VI: Nút ghi số tab, và bảng của nó.
export function TabsButton({ hostId, bot, tree, chatId, ptyId, items }: { hostId: string; bot?: BotSummary; tree?: OverviewWorktree; chatId?: string; ptyId?: string; items?: () => void }) {
   const { colors } = useColors();
   const insets = useSafeAreaInsets();
   const [open, setOpen] = useState(false);
   const [opening, setOpening] = useState(false);
   // The tab a confirmation asks about. VI: Tab đang hỏi xác nhận.
   const [closing, setClosing] = useState<{ tab: OverviewTab; name: string }>();
   const host = useStore((state) => state.hosts.find(({ id }) => id === hostId));
   const online = useStore((state) => state.status[hostId] === 'online');
   const view = useStore((state) => state.homes[hostId]);
   const earlier = useStore((state) => state.activity[hostId]?.earlier);
   if (!view) return null;
   const chats = agentChats(hostId, { ...view, bots: bot ? [bot] : [], worktrees: tree ? [tree] : [] }, lastWords(earlier));
   const terminals = tree?.tabs.filter(({ kind, ptyId }) => kind === 'terminal' && ptyId) ?? [];
   const mine = new Set(chats.map((chat) => chat.chatId));
   const needs = view.needs.filter((need): need is Extract<NeedItem, { kind: 'approval' }> => need.kind === 'approval' && mine.has(need.chatId) && need.chatId !== chatId);
   const asking = new Set(needs.map((need) => need.chatId));
   const questions = bot ? view.needs.filter((need) => need.kind === 'bot' && need.botId === bot.id).length : 0;
   const count = chats.length + terminals.length;
   const name = bot?.name ?? tree?.branch ?? tree?.name ?? t('Tabs');
   const leave = (go: () => void) => {
      setOpen(false);
      go();
   };
   const end = async (tab: OverviewTab) => {
      setClosing(undefined);
      try {
         await call(hostId, 'mobile.closeTab', tree!.id, tab.id);
         refresh(hostId, 0);
         // Closing the tab on screen leaves it. VI: Đóng tab đang xem thì rời màn đó.
         if ((tab.chatId && tab.chatId === chatId) || (tab.ptyId && tab.ptyId === ptyId)) leave(back);
      } catch (cause) {
         leave(() => toast(t('Could not close the tab: {0}', (cause as Error).message)));
      }
   };
   // Something still running is asked about first. VI: Còn thứ đang chạy thì hỏi trước.
   const ask = (tab: OverviewTab, name: string, busy: boolean) => (busy ? setClosing({ tab, name }) : void end(tab));
   const closable = (tab: OverviewTab | undefined, name: string, busy: boolean, row: ReactNode) =>
      tab ? (
         <View key={tab.id} style={{ flexDirection: 'row', alignItems: 'center' }}>
            <View style={{ flex: 1 }}>{row}</View>
            <View style={{ paddingRight: 4 }}>
               <IconButton name="X" label={t('Close {0}', name)} quiet onPress={() => ask(tab, name, busy)} />
            </View>
         </View>
      ) : (
         row
      );
   return (
      <>
         <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('{0} in {1}', many(count, 'tab'), name)}
            onPress={() => setOpen(true)}
            style={({ pressed }) => ({ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}
         >
            <View style={{ minWidth: 22, height: 22, paddingHorizontal: 4, borderRadius: 6, borderWidth: 1.8, borderColor: colors.text, alignItems: 'center', justifyContent: 'center' }}>
               <Text style={{ color: colors.text, fontSize: 12, lineHeight: 15, fontWeight: '700' }}>{count}</Text>
            </View>
         </Pressable>
         <Overlay side="right" open={open} close={() => setOpen(false)}>
            {() => (
               <View style={{ flex: 1, paddingTop: insets.top + 12, backgroundColor: colors.bg }}>
                  <View style={{ paddingHorizontal: 16, paddingBottom: 8 }}>
                     <Text numberOfLines={1} style={{ color: colors.text, fontSize: 24, lineHeight: 30, fontWeight: '700' }}>
                        {name}
                     </Text>
                     <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 15, lineHeight: 20 }}>
                        {hostName(host)} · {online ? t('Connected') : t('Offline')}
                     </Text>
                  </View>
                  <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 96 }}>
                     {items && (
                        <LineRow
                           lead={<Icon name="ListChecks" size={22} color={colors.text} />}
                           title={t('Items')}
                           text={questions ? t(questions === 1 ? w('{0} needs you') : w('{0} need you'), questions) : t('Nothing waiting')}
                           attention={!!questions}
                           right={<Badge count={questions} />}
                           onPress={() => leave(items)}
                        />
                     )}
                     {GROUPS.map(([group, title]) => {
                        const these = chats.filter((chat) => groupOf(chat.state) === group && !asking.has(chat.chatId));
                        const asked = group === 'waiting' ? needs : [];
                        if (!these.length && !asked.length) return null;
                        return (
                           <View key={group}>
                              <Heading list title={t(title)} count={these.length + asked.length} attention={group === 'waiting'} />
                              {asked.map((need) => (
                                 <NeedRow key={needKey(need)} hostId={hostId} need={need} open={() => leave(() => openPlace(hostId, need.worktreeId, need.chatId, true))} />
                              ))}
                              {these.map((chat) => (
                                 <View key={chat.key}>
                                    {closable(
                                       tree?.tabs.find((tab) => tab.chatId === chat.chatId),
                                       chat.title,
                                       group === 'working' || group === 'waiting',
                                       <AgentRow chat={chat} current={chat.chatId === chatId} onPress={() => leave(() => chat.chatId !== chatId && openPlace(hostId, chat.worktreeId, chat.chatId, true))} />
                                    )}
                                 </View>
                              ))}
                           </View>
                        );
                     })}
                     {!!terminals.length && <Heading list title={t('Terminals')} count={terminals.length} />}
                     {terminals.map((tab) =>
                        closable(
                           tab,
                           tab.label || t('Terminal'),
                           tab.status === 'running',
                           <TerminalRow key={tab.id} tab={tab} onPress={() => leave(() => navigate({ name: 'terminal', hostId, ptyId: tab.ptyId!, title: tree!.name }))} />
                        )
                     )}
                  </ScrollView>
                  {bot ? (
                     <View style={{ position: 'absolute', right: 16, bottom: insets.bottom + 16 }}>
                        <Fab label={t('New chat')} accessibilityLabel={t('New chat with {0}', bot.name)} onPress={() => leave(() => void startChat(hostId, bot))} />
                     </View>
                  ) : (
                     tree && (
                        <View style={{ position: 'absolute', right: 16, bottom: insets.bottom + 16 }}>
                           <Fab label={t('Open new')} accessibilityLabel={t('Open new')} onPress={() => setOpening(true)} />
                        </View>
                     )
                  )}
                  <OpenSheet open={opening} close={() => setOpening(false)} hostId={hostId} place={tree?.id} instead={!!chatId} opened={() => setOpen(false)} />
                  <Sheet title={closing?.tab.kind === 'terminal' ? t('Close this terminal?') : t('Close this chat?')} open={!!closing} close={() => setClosing(undefined)}>
                     <View style={{ gap: 12, paddingHorizontal: 16 }}>
                        <View style={{ backgroundColor: colors.subtle, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10 }}>
                           <Text numberOfLines={2} style={{ color: colors.text, fontSize: 14, lineHeight: 20 }}>
                              {closing?.name}
                           </Text>
                        </View>
                        <Text style={{ color: colors.muted, fontSize: 15, lineHeight: 21 }}>
                           {t('What is running in it on {0} stops. The tab closes on the computer too.', hostName(host))}
                        </Text>
                        <Button wide variant="destructive" label={t('Stop and close')} onPress={() => closing && void end(closing.tab)} />
                        <Button wide label={t('Cancel')} onPress={() => setClosing(undefined)} />
                     </View>
                  </Sheet>
               </View>
            )}
         </Overlay>
      </>
   );
}
