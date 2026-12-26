// "Open new" (DTD-2079, DTD-2120): one sheet for an agent, a terminal, Git or the files, on the desk chosen in it. An agent or a terminal
// opens on the computer as a tab of its own, which the phone then shows.
// VI: "Mở mới" (DTD-2079, DTD-2120): một bảng cho agent, terminal, Git hoặc file, trên bàn được chọn ngay trong bảng. Agent hoặc terminal mở
// VI: trên máy tính thành tab của máy, rồi điện thoại hiện tab đó.
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import { DESK, placeName, tabOf } from './places';
import type { PhoneOpenOptions } from './protocol';
import { call, endOpening, hostOf, isOld, openPlace, refresh, show, toast, useStore } from './store';
import { Text } from './text';
import { useColors } from './theme';
import { AgentIcon, Icon, IconButton, Sheet, SheetRow, type IconName } from './ui';
import { t } from './words';

function Tile({ icon, label, disabled, onPress }: { icon: IconName; label: string; disabled?: boolean; onPress: () => void }) {
   const { colors } = useColors();
   return (
      <Pressable
         android_ripple={{ color: colors.border }}
         accessibilityRole="button"
         accessibilityState={{ disabled: !!disabled }}
         disabled={disabled}
         onPress={onPress}
         style={{ flexBasis: '46%', flexGrow: 1, minHeight: 84, alignItems: 'center', justifyContent: 'center', gap: 8, padding: 8, borderRadius: 16, overflow: 'hidden', backgroundColor: colors.subtle, opacity: disabled ? 0.4 : 1 }}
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
   const opening = useStore((state) => state.opening);
   const open = !!opening;
   const hostId = useStore(hostOf) ?? '';
   const top = useStore((state) => state.stack[state.stack.length - 1]);
   const view = useStore((state) => state.homes[hostId]);
   const [chosen, setChosen] = useState(DESK);
   const [step, setStep] = useState<'place' | 'agent'>();
   const [agents, setAgents] = useState<PhoneOpenOptions['agents'] | 'old' | 'failed'>();
   const busy = useRef(false);
   const [making, setMaking] = useState(false);
   const places = [{ id: DESK, name: t('Shared desk') }, ...(view?.worktrees ?? []).filter(({ id }) => id !== DESK && !id.startsWith('bot::')).map((tree) => ({ id: tree.id, name: placeName(tree) }))];
   useEffect(() => {
      if (!opening) return;
      // The place it was asked for, else the one on screen, else the desk on the computer's screen. VI: Nơi được yêu cầu, không thì nơi đang xem, không nữa thì bàn đang hiện trên máy tính.
      const here = opening.place ?? tabOf(top, view)?.tree.id ?? ('worktreeId' in top ? top.worktreeId : view?.desks?.shown);
      setChosen(places.find(({ id }) => id === here)?.id ?? DESK);
      setStep(undefined);
      setAgents(undefined);
      call<PhoneOpenOptions>(hostId, 'mobile.openOptions').then(
         (options) => setAgents(options.agents),
         (cause) => setAgents(isOld(cause) ? 'old' : 'failed')
      );
   }, [open]);
   const place = places.find(({ id }) => id === chosen)?.name ?? '';
   const go = (then: () => void) => {
      endOpening();
      then();
   };
   const make = async (kind: string) => {
      if (busy.current) return;
      busy.current = true;
      setMaking(true);
      try {
         const made = await call<{ chatId?: string; ptyId?: string }>(hostId, 'mobile.openTab', chosen, kind);
         endOpening();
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
   const desk = chosen === DESK;
   return (
      <Sheet
         title={step === 'place' ? t('Where to open') : step === 'agent' ? t('Agent') : t('Open new')}
         open={open}
         close={() => (step ? setStep(undefined) : endOpening())}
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
         ) : (
            <View style={{ gap: 12, paddingHorizontal: 16 }}>
               <Pressable
                  android_ripple={{ color: colors.border }}
                  accessibilityRole="button"
                  accessibilityLabel={`${t('On the desk of')} ${place}`}
                  onPress={() => setStep('place')}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 56, paddingHorizontal: 6, borderRadius: 14, overflow: 'hidden' }}
               >
                  <View style={{ flex: 1 }}>
                     <Text style={{ fontSize: 13, lineHeight: 18, color: colors.muted }}>{t('On the desk of')}</Text>
                     <Text numberOfLines={1} ellipsizeMode="middle" style={{ fontSize: 16, lineHeight: 22, fontWeight: '600', color: colors.text }}>
                        {place}
                     </Text>
                  </View>
                  <Icon name="ChevronRight" size={18} color={colors.muted} />
               </Pressable>
               <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  <Tile icon="MessageSquare" label={t('Agent')} disabled={!list.length} onPress={() => (list.length === 1 ? void make(list[0].id) : setStep('agent'))} />
                  <Tile icon="SquareTerminal" label={t('Terminal')} disabled={!Array.isArray(agents)} onPress={() => void make('terminal')} />
                  <Tile icon="GitBranch" label={t('Git')} disabled={desk || !view?.changes} onPress={() => go(() => show({ name: 'changes', hostId, worktreeId: chosen }))} />
                  <Tile icon="Folder" label={t('Files')} disabled={desk} onPress={() => go(() => show({ name: 'files', hostId, worktreeId: chosen }))} />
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
