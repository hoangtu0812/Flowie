// "Open new" (DTD-2079): an agent chat or a terminal in a worktree or on the shared desk of one computer, or a chat
// with one of its bots. The computer opens it as a tab of its own, which the phone then goes to.
// VI: "Mở mới" (DTD-2079): một chat agent hoặc terminal trong worktree hay ở Bàn chung của một máy, hoặc chat với bot
// VI: của máy đó. Máy tính mở nó thành tab của mình, rồi điện thoại đi tới đó.
import { useEffect, useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { BotPicture, botMood, moodWord } from './bot-picture';
import { DESK } from './places';
import type { PhoneOpenOptions } from './protocol';
import { call, isOld, navigate, openPlace, refresh, toast, useStore } from './store';
import { startChat } from './tabs';
import { Text } from './text';
import { useColors } from './theme';
import { AgentIcon, Button, Heading, Icon, Sheet, SheetRow } from './ui';
import { t } from './words';

export function OpenSheet({ open, close, hostId, place, instead, opened }: {
   open: boolean;
   close: () => void;
   hostId: string;
   // Where the person already is, chosen first. VI: Nơi người dùng đang đứng, được chọn sẵn.
   place?: string;
   // The new chat takes the open one's place. VI: Chat mới thay chỗ chat đang mở.
   instead?: boolean;
   opened?: () => void;
}) {
   const { colors } = useColors();
   const view = useStore((state) => state.homes[hostId]);
   const [chosen, setChosen] = useState(DESK);
   const [agents, setAgents] = useState<PhoneOpenOptions['agents'] | 'old' | 'failed'>();
   const busy = useRef(false);
   useEffect(() => {
      if (!open) return;
      setChosen(place ?? DESK);
      setAgents(undefined);
      call<PhoneOpenOptions>(hostId, 'mobile.openOptions').then(
         (options) => setAgents(options.agents),
         (cause) => setAgents(isOld(cause) ? 'old' : 'failed')
      );
   }, [open]);
   const places = [
      { id: DESK, name: t('Shared desk') },
      ...(view?.worktrees ?? []).filter(({ id }) => id !== DESK).map((tree) => ({ id: tree.id, name: `${tree.repo} · ${tree.branch || tree.name}` })),
   ];
   const done = () => {
      close();
      opened?.();
   };
   const make = async (kind: string) => {
      if (busy.current) return;
      busy.current = true;
      try {
         const made = await call<{ chatId?: string; ptyId?: string }>(hostId, 'mobile.openTab', chosen, kind);
         done();
         // The computer lists the tab once its window has saved it. VI: Máy tính liệt kê tab sau khi cửa sổ đã lưu nó.
         setTimeout(() => refresh(hostId, 0), 1000);
         if (made.ptyId) navigate({ name: 'terminal', hostId, ptyId: made.ptyId, title: view?.worktrees.find(({ id }) => id === chosen)?.name ?? t('Shared desk') });
         else openPlace(hostId, chosen, made.chatId, instead);
      } catch (cause) {
         // A message does not show over an open panel. VI: Thông báo không hiện đè lên bảng đang mở.
         done();
         toast(t('Could not open: {0}', (cause as Error).message));
      } finally {
         busy.current = false;
      }
   };
   const about = (text: string) => <Text style={{ color: colors.muted, fontSize: 14, lineHeight: 20, paddingHorizontal: 16, paddingVertical: 8 }}>{text}</Text>;
   const bots = view?.bots ?? [];
   return (
      <Sheet title={t('Open new')} open={open} close={close}>
         {agents === 'old' ? (
            about(t('Update Flowie Desktop on this computer to open agents and terminals from the phone.'))
         ) : agents === 'failed' ? (
            about(t('This computer did not answer. Try again when it is connected.'))
         ) : agents ? (
            <>
               <Heading list title={t('Where to open')} />
               <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 16 }}>
                  {places.map(({ id, name }) => (
                     <Button key={id} small radio selected={id === chosen} variant={id === chosen ? 'primary' : 'secondary'} label={name} onPress={() => setChosen(id)} style={{ borderRadius: 999 }} />
                  ))}
               </ScrollView>
               {!!agents.length && <Heading list title={t('Agent')} />}
               {agents.map((agent) => (
                  <SheetRow key={agent.id} icon={<AgentIcon agent={agent.id} size={24} />} label={agent.name} onPress={() => void make(agent.id)} />
               ))}
               <Heading list title={t('Command line')} />
               <SheetRow icon={<Icon name="SquareTerminal" size={24} color={colors.text} />} label={t('Terminal')} about={t('Runs the computer’s default shell')} onPress={() => void make('terminal')} />
            </>
         ) : (
            <View style={{ height: 8 }} />
         )}
         {!!bots.length && <Heading list title={t('Chat with a bot')} />}
         {bots.map((bot) => (
            <SheetRow
               key={bot.id}
               icon={<BotPicture bot={bot} size={32} />}
               label={bot.name}
               about={moodWord(botMood(bot))}
               onPress={() => {
                  done();
                  void startChat(hostId, bot);
               }}
            />
         ))}
      </Sheet>
   );
}
