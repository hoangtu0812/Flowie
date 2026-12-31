// "Open new" (DTD-2079, DTD-2120): one sheet for an agent, a terminal, Git or the files, on the desk chosen in it. An agent or a terminal
// opens on the computer as a tab of its own, which the phone then shows.
// VI: "Mở mới" (DTD-2079, DTD-2120): một bảng cho agent, terminal, Git hoặc file, trên bàn được chọn ngay trong bảng. Agent hoặc terminal mở
// VI: trên máy tính thành tab của máy, rồi điện thoại hiện tab đó.
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { NewWorktree } from './new-worktree';
import { DESK, placeName, problemText, tabOf } from './places';
import { Pressable } from './press';
import type { PhoneOpenOptions } from './protocol';
import { call, endOpening, hostOf, isOld, navigate, openTab, show, toast, useStore } from './store';
import { Text } from './text';
import { useColors } from './theme';
import { AgentIcon, Icon, IconButton, PickRow, Sheet, SheetRow, type IconName } from './ui';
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
   // Where a new worktree is asked for from. VI: Nơi mà từ đó worktree mới được yêu cầu.
   const [tree, setTree] = useState<{ from: string; task?: { id: string; title: string } }>();
   const places = [{ id: DESK, name: t('Shared desk') }, ...(view?.worktrees ?? []).filter(({ id }) => id !== DESK).map((tree) => ({ id: tree.id, name: placeName(tree) }))];
   const others = places.filter(({ id }) => id !== DESK);
   useEffect(() => {
      if (!opening) return;
      // The place it was asked for, else the one on screen, else the desk on the computer's screen. VI: Nơi được yêu cầu, không thì nơi đang xem, không nữa thì bàn đang hiện trên máy tính.
      const here = opening.place ?? tabOf(top, view)?.tree.id ?? ('worktreeId' in top ? top.worktreeId : view?.desks?.shown);
      setChosen(places.find(({ id }) => id === here)?.id ?? DESK);
      setStep(undefined);
      setAgents(undefined);
      call<PhoneOpenOptions>(hostId, 'mobile.openOptions').then(
         (options) => {
            setAgents(options.agents);
            if (!opening.tree) return;
            endOpening();
            const from = (others.find(({ id }) => id === here) ?? others[0])?.id;
            if (from) setTree({ from, task: opening.task });
         },
         (cause) => {
            setAgents(isOld(cause) ? 'old' : 'failed');
            if (!opening.tree) return;
            endOpening();
            toast(problemText(cause));
         }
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
         await openTab(hostId, chosen, kind, place);
         endOpening();
      } catch (cause) {
         toast(t('Could not open: {0}', (cause as Error).message));
      } finally {
         busy.current = false;
         setMaking(false);
      }
   };
   const list = Array.isArray(agents) ? agents : [];
   const desk = chosen === DESK;
   // On a computer with desks by project everything begins with a chat; the rest is under ⋯ on the project's page. VI: Trên máy tính có bàn theo dự án,
   // VI: mọi thứ bắt đầu bằng một chat; phần còn lại nằm dưới nút ⋯ ở trang của dự án.
   const projects = view?.projects;
   const start = (id: string) => go(() => navigate({ name: 'new', hostId, desk: id }));
   return (
      <>
      <Sheet title={t('New chat in which project?')} open={open && !opening.tree && !!projects} close={endOpening}>
         {projects?.filter(({ id }) => id !== DESK).map(({ id, name }) => <SheetRow key={id} icon={<Icon name="FolderGit2" color={colors.muted} />} label={name} onPress={() => start(id)} />)}
         <SheetRow icon={<Icon name="Layers" color={colors.muted} />} label={t('Shared desk, in no project')} onPress={() => start(DESK)} />
      </Sheet>
      <Sheet
         title={step === 'place' ? t('Where to open') : step === 'agent' ? t('Agent') : t('Open new')}
         open={open && !opening.tree && !projects}
         close={() => (step ? setStep(undefined) : endOpening())}
         left={step && <IconButton name="ChevronLeft" label={t('Back')} onPress={() => setStep(undefined)} />}
         right={making && <ActivityIndicator accessibilityLabel={t('Opening…')} color={colors.muted} style={{ width: 44 }} />}
      >
         {step === 'place' ? (
            <>
            {places.map(({ id, name }) => (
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
            ))}
            {!!view?.git && !!others.length && (
               <SheetRow
                  icon={<Icon name="Plus" color={colors.muted} />}
                  label={t('New worktree…')}
                  about={t('A branch of its own, beside the work going on')}
                  disabled={!Array.isArray(agents)}
                  onPress={() => {
                     endOpening();
                     setTree({ from: desk ? others[0].id : chosen });
                  }}
               />
            )}
            </>
         ) : step === 'agent' ? (
            list.map((agent) => <SheetRow key={agent.id} icon={<AgentIcon agent={agent.id} size={24} />} label={agent.name} onPress={() => void make(agent.id)} />)
         ) : (
            <View style={{ gap: 12, paddingHorizontal: 16 }}>
               <PickRow label={t('Where to open')} value={place} onPress={() => setStep('place')} />
               <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  <Tile icon="MessageSquare" label={t('Agent')} disabled={!list.length} onPress={() => (list.length === 1 ? void make(list[0].id) : setStep('agent'))} />
                  <Tile icon="SquareTerminal" label={t('Terminal')} disabled={!Array.isArray(agents)} onPress={() => void make('terminal')} />
                  <Tile icon="GitBranch" label={t('Git')} disabled={desk || !view?.changes} onPress={() => go(() => show({ name: 'changes', hostId, worktreeId: chosen }))} />
                  <Tile icon="SquareKanban" label={t('Tasks')} disabled={desk || !view?.tasks} onPress={() => go(() => navigate({ name: 'tasks', hostId, worktreeId: chosen }))} />
                  <Tile icon="Folder" label={t('Files')} disabled={desk} onPress={() => go(() => show({ name: 'files', hostId, worktreeId: chosen }))} />
               </View>
               {desk && <Text style={{ color: colors.muted, fontSize: 14, lineHeight: 20 }}>{t('The shared desk has no Git, no files and no tasks. Choose a worktree above for those.')}</Text>}
               {(agents === 'old' || agents === 'failed') && (
                  <Text style={{ color: colors.muted, fontSize: 14, lineHeight: 20 }}>
                     {agents === 'old' ? t('Update Flowie Desktop on this computer to open agents and terminals from the phone.') : t('This computer did not answer. Try again when it is connected.')}
                  </Text>
               )}
            </View>
         )}
      </Sheet>
      <NewWorktree hostId={hostId} from={tree?.from} task={tree?.task} agents={list} close={() => setTree(undefined)} />
      </>
   );
}
