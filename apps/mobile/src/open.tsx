// "Open new" (DTD-2079, DTD-2108): one sheet for an agent, a terminal, Git, the files, a chat with a bot or a talk with a
// group. The place is chosen in it, first the one on screen. An agent or a terminal opens on the computer as a tab of its
// own, which the phone then shows.
// VI: "Mở mới" (DTD-2079, DTD-2108): một bảng cho agent, terminal, Git, file, chat với bot hoặc trò chuyện với nhóm. Nơi mở
// VI: được chọn ngay trong bảng, mặc định là nơi đang xem. Agent hoặc terminal mở trên máy tính thành tab của máy, rồi điện
// VI: thoại hiện tab đó.
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import { BotPicture, moodWord } from './bot-picture';
import { botMood, DESK, placeName, tabOf } from './places';
import type { BotSummary, PhoneOpenOptions, PhoneRoom } from './protocol';
import { call, hostOf, isOld, openNew, openPlace, refresh, show, toast, useStore } from './store';
import { Text } from './text';
import { useColors } from './theme';
import { AgentIcon, Icon, IconButton, Sheet, SheetRow, type IconName } from './ui';
import { many, t } from './words';

// Starts a new chat of a bot on its computer and shows it. VI: Mở một chat mới của bot trên máy của nó và hiện chat đó.
export async function startChat(hostId: string, bot: BotSummary) {
   try {
      const chat = await call<{ chatId: string }>(hostId, 'mobile.newChat', bot.id);
      refresh(hostId, 0);
      show({ name: 'session', hostId, worktreeId: 'bot::' + bot.folder, tabId: chat.chatId });
   } catch (cause) {
      toast(isOld(cause) ? t('Update Flowie Desktop on this computer to start chats from the phone.') : t('Could not start a chat: {0}', (cause as Error).message));
   }
}

// Starts a new conversation in a group and shows it. VI: Mở một cuộc trò chuyện mới trong nhóm và hiện nó.
export async function startTalk(hostId: string, roomId: string) {
   try {
      const { id } = await call<{ id: string }>(hostId, 'rooms.newTalk', roomId);
      refresh(hostId, 0);
      show({ name: 'room', hostId, roomId, talkId: id });
   } catch (cause) {
      toast(t('Could not start a conversation: {0}', (cause as Error).message));
   }
}

function Tile({ icon, label, disabled, onPress }: { icon: IconName; label: string; disabled?: boolean; onPress: () => void }) {
   const { colors } = useColors();
   return (
      <Pressable
         android_ripple={{ color: colors.border }}
         accessibilityRole="button"
         accessibilityState={{ disabled: !!disabled }}
         disabled={disabled}
         onPress={onPress}
         style={{ flexBasis: '30%', flexGrow: 1, minHeight: 84, alignItems: 'center', justifyContent: 'center', gap: 8, padding: 8, borderRadius: 16, overflow: 'hidden', backgroundColor: colors.subtle, opacity: disabled ? 0.4 : 1 }}
      >
         <Icon name={icon} size={24} color={colors.text} />
         <Text numberOfLines={2} style={{ fontSize: 14, fontWeight: '500', textAlign: 'center', color: colors.text }}>
            {label}
         </Text>
      </Pressable>
   );
}

export function OpenSheet() {
   const { colors } = useColors();
   const open = useStore((state) => !!state.opening);
   const hostId = useStore(hostOf) ?? '';
   const root = useStore((state) => state.stack[0]);
   const view = useStore((state) => state.homes[hostId]);
   const [chosen, setChosen] = useState(DESK);
   const [step, setStep] = useState<'place' | 'agent' | 'bot' | 'room'>();
   const [agents, setAgents] = useState<PhoneOpenOptions['agents'] | 'old' | 'failed'>();
   const busy = useRef(false);
   const [making, setMaking] = useState(false);
   useEffect(() => {
      if (!open) return;
      const here = tabOf(root, view)?.tree.id ?? ('worktreeId' in root ? root.worktreeId : undefined);
      // From a bot or a group, a worktree: the shared desk has no Git and no files. VI: Từ bot hoặc nhóm thì chọn worktree: Bàn chung không có Git và file.
      setChosen((view?.worktrees.find(({ id }) => id === here) ?? view?.worktrees.find(({ id }) => id !== DESK))?.id ?? DESK);
      setStep(undefined);
      setAgents(undefined);
      call<PhoneOpenOptions>(hostId, 'mobile.openOptions').then(
         (options) => setAgents(options.agents),
         (cause) => setAgents(isOld(cause) ? 'old' : 'failed')
      );
   }, [open]);
   const close = () => openNew(false);
   const places = [{ id: DESK, name: t('Shared desk') }, ...(view?.worktrees ?? []).filter(({ id }) => id !== DESK).map((tree) => ({ id: tree.id, name: placeName(tree) }))];
   const place = places.find(({ id }) => id === chosen)?.name ?? '';
   const go = (then: () => void) => {
      close();
      then();
   };
   const make = async (kind: string) => {
      if (busy.current) return;
      busy.current = true;
      setMaking(true);
      try {
         const made = await call<{ chatId?: string; ptyId?: string }>(hostId, 'mobile.openTab', chosen, kind);
         close();
         // The computer lists the tab once its window has saved it. VI: Máy tính liệt kê tab sau khi cửa sổ đã lưu nó.
         setTimeout(() => refresh(hostId, 0), 1000);
         if (made.ptyId) show({ name: 'terminal', hostId, ptyId: made.ptyId, title: place });
         else openPlace(hostId, chosen, made.chatId);
      } catch (cause) {
         toast(t('Could not open: {0}', (cause as Error).message));
      } finally {
         busy.current = false;
         setMaking(false);
      }
   };
   const list = Array.isArray(agents) ? agents : [];
   const bots = view?.bots ?? [];
   const rooms: PhoneRoom[] = view?.rooms ?? [];
   const about = (text: string) => <Text style={{ color: colors.muted, fontSize: 14, lineHeight: 20, paddingHorizontal: 16, paddingVertical: 8 }}>{text}</Text>;
   const desk = chosen === DESK;
   return (
      <Sheet
         title={step === 'place' ? t('Where to open') : step === 'agent' ? t('Agent') : step === 'bot' ? t('Chat with a bot') : step === 'room' ? t('Group chats') : t('Open new')}
         open={open}
         close={() => (step ? setStep(undefined) : close())}
         left={step && <IconButton name="ChevronLeft" label={t('Back')} onPress={() => setStep(undefined)} />}
         right={making && <ActivityIndicator accessibilityLabel={t('Opening…')} color={colors.muted} style={{ width: 44 }} />}
      >
         {step === 'place' ? (
            places.map(({ id, name }) => (
               <SheetRow
                  key={id}
                  icon={<Icon name={id === DESK ? 'SquareTerminal' : 'GitBranch'} color={colors.muted} />}
                  label={name}
                  checked={id === chosen}
                  onPress={() => {
                     setChosen(id);
                     setStep(undefined);
                  }}
               />
            ))
         ) : step === 'agent' ? (
            list.map((agent) => <SheetRow key={agent.id} icon={<AgentIcon agent={agent.id} size={24} />} label={agent.name} onPress={() => void make(agent.id)} />)
         ) : step === 'bot' ? (
            bots.length ? (
               bots.map((bot) => <SheetRow key={bot.id} icon={<BotPicture bot={bot} size={32} />} label={bot.name} about={moodWord(botMood(bot))} onPress={() => go(() => void startChat(hostId, bot))} />)
            ) : (
               about(t('Create a bot in AI Workspace on your computer to start chats from the phone.'))
            )
         ) : step === 'room' ? (
            rooms.length ? (
               rooms.map((room) => <SheetRow key={room.id} icon={<Icon name="MessagesSquare" color={colors.text} />} label={room.name} about={many(room.members.length, 'bot')} onPress={() => go(() => void startTalk(hostId, room.id))} />)
            ) : (
               about(view && !view.rooms ? t('Update Flowie Desktop on your computer to use group chats here.') : t('Create a group chat in AI Workspace on your computer to talk to several bots at once.'))
            )
         ) : (
            <View style={{ gap: 12, paddingHorizontal: 16 }}>
               <Pressable
                  android_ripple={{ color: colors.border }}
                  accessibilityRole="button"
                  accessibilityLabel={t('Open in {0}', place)}
                  onPress={() => setStep('place')}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, paddingHorizontal: 14, borderRadius: 14, overflow: 'hidden', backgroundColor: colors.card }}
               >
                  <Text style={{ fontSize: 15, color: colors.muted }}>{t('Open in')}</Text>
                  <Text numberOfLines={1} ellipsizeMode="middle" style={{ flex: 1, textAlign: 'right', fontSize: 15, fontWeight: '600', color: colors.text }}>
                     {place}
                  </Text>
                  <Icon name="ChevronRight" size={18} color={colors.muted} />
               </Pressable>
               <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  <Tile icon="Sparkles" label={t('Agent')} disabled={!list.length} onPress={() => (list.length === 1 ? void make(list[0].id) : setStep('agent'))} />
                  <Tile icon="SquareTerminal" label={t('Terminal')} disabled={!Array.isArray(agents)} onPress={() => void make('terminal')} />
                  <Tile icon="GitBranch" label={t('Git')} disabled={desk || !view?.changes} onPress={() => go(() => show({ name: 'changes', hostId, worktreeId: chosen }))} />
                  <Tile icon="Folder" label={t('Files')} disabled={desk} onPress={() => go(() => show({ name: 'files', hostId, worktreeId: chosen }))} />
                  <Tile icon="Bot" label={t('Bot')} onPress={() => setStep('bot')} />
                  <Tile icon="MessagesSquare" label={t('Group chat')} onPress={() => setStep('room')} />
               </View>
               {desk && <Text style={{ color: colors.muted, fontSize: 14, lineHeight: 20 }}>{t('The shared desk has no Git and no files. Choose a worktree above for those.')}</Text>}
               {(agents === 'old' || agents === 'failed') && (
                  <Text style={{ color: colors.muted, fontSize: 14, lineHeight: 20 }}>
                     {agents === 'old' ? t('Update Flowie Desktop on this computer to open agents and terminals from the phone.') : t('This computer did not answer. Try again when it is connected.')}
                  </Text>
               )}
            </View>
         )}
      </Sheet>
   );
}
