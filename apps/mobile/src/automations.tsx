// The automations of a computer: each with where it runs, its schedule and its switch, and a new one.
// VI: Các lịch tự động của một máy: mỗi cái kèm nơi chạy, lịch và công tắc, và tạo cái mới.
import { useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { automationsOf, DESK } from './places';
import type { AutomationSummary, PhoneOpenOptions } from './protocol';
import { call, isOld, refresh, toast, useStore } from './store';
import { Text, TextInput } from './text';
import { useColors } from './theme';
import { ago, AgentIcon, Button, Chip, Connection, Empty, Group, Icon, IconButton, PickRow, Screen, Segments, Sheet, SheetRow, Skeleton, Toggle, until, usePull } from './ui';
import { language, t, w } from './words';

// An automation with its schedule and switch; the switch turns it on or off on the computer.
// VI: Một automation kèm lịch và công tắc; công tắc bật hoặc tắt nó trên máy tính.
function AutomationRow({ hostId, automation, first }: { hostId: string; automation: AutomationSummary; first: boolean }) {
   const { colors } = useColors();
   const [busy, setBusy] = useState(false);
   const last = lastRunOf(automation);
   const status = automation.lastRun?.status;
   const toggle = (on: boolean) => {
      setBusy(true);
      void call(hostId, 'mobile.setAutomation', automation.id, on)
         .then(
            () => refresh(hostId, 0),
            (cause: Error) => toast(isOld(cause) ? t('Update Flowie Desktop on this computer to change automations.') : t('Could not change the automation: {0}', cause.message))
         )
         .finally(() => setBusy(false));
   };
   return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderTopWidth: first ? 0 : 1, borderColor: colors.border }}>
         {automation.agent ? <AgentIcon agent={automation.agent} size={22} /> : <Icon name="Zap" color={colors.muted} />}
         <View style={{ flex: 1, gap: 2 }}>
            <Text numberOfLines={1} style={{ color: colors.text, fontSize: 16, fontWeight: '600' }}>
               {automation.name}
            </Text>
            <Text numberOfLines={2} style={{ color: colors.muted, fontSize: 14 }}>
               {[automation.place || t('Home folder'), (language() === 'vi' && automation.describeVi) || automation.describe, automation.enabled && automation.nextRunAt && t('next in {0}', until(automation.nextRunAt))].filter(Boolean).join(' · ')}
            </Text>
            {!!last && <Text style={{ color: status === 'failed' ? colors.error : status === 'waiting' ? colors.attention : colors.muted, fontSize: 14 }}>{last}</Text>}
         </View>
         <Toggle accessibilityLabel={automation.name} value={automation.enabled} disabled={busy} onValueChange={toggle} />
      </View>
   );
}

// How the newest run went, in words. One from before that was kept, or in a word a newer computer uses, says nothing.
// VI: Lần chạy mới nhất ra sao, bằng lời. Lần từ trước khi điều đó được giữ, hoặc mang từ mà máy đời mới hơn dùng, thì không nói gì.
function lastRunOf({ lastRun }: AutomationSummary): string {
   // Never "now ago". VI: Không bao giờ là "vừa xong trước".
   const when = lastRun && ago(Math.min(lastRun.at, Date.now() - 60_000));
   switch (lastRun?.status) {
      case 'working':
         return t('Working now');
      case 'waiting':
         return t('Waiting for you');
      case 'finished':
         return t('Last run finished {0} ago', when);
      case 'stopped':
         return t('Last run was stopped {0} ago', when);
      case 'failed':
         return t('Last run failed {0} ago', when);
      case 'missed':
         return t('Last run was missed {0} ago', when);
      default:
         return '';
   }
}

const EVERY = [
   ['daily', w('Every day')],
   ['weekdays', w('Weekdays')],
   ['hourly', w('Every hour')],
] as const;

// The page. A swipe down asks the computer again. VI: Trang này. Kéo xuống để hỏi lại máy tính.
export function Automations({ hostId }: { hostId: string }) {
   const { colors } = useColors();
   const view = useStore((state) => state.homes[hostId]);
   const online = useStore((state) => state.status[hostId] === 'online');
   const [adding, setAdding] = useState(false);
   const pull = usePull(async () => refresh(hostId, 0));
   const all = view && automationsOf(view);
   const canAdd = online && !!view && (!!view.automations || !!view.bots.length);
   return (
      <Screen right={canAdd && <IconButton name="Plus" label={t('New automation')} onPress={() => setAdding(true)} />}>
         <Connection hostId={hostId} />
         <ScrollView refreshControl={pull} contentContainerStyle={{ padding: 16, paddingTop: 0 }}>
            {!all ? (
               online && <Skeleton rows={2} />
            ) : all.length ? (
               <Group>
                  {all.map((automation, index) => (
                     <AutomationRow key={automation.id} hostId={hostId} automation={automation} first={!index} />
                  ))}
               </Group>
            ) : (
               <Empty title={t('No automations yet')}>
                  {t('An automation asks an agent for the same thing on a schedule, also while the phone is away.')}
               </Empty>
            )}
         </ScrollView>
         {view && <NewAutomationSheet open={adding} close={() => setAdding(false)} hostId={hostId} />}
      </Screen>
   );
}

// A new automation: a name, what to ask, where, with which agent and when. The computer checks the schedule. An older computer runs
// it as one of its bots, which then stands for the place and the agent.
// VI: Lịch tự động mới: tên, yêu cầu gì, ở đâu, với agent nào và khi nào. Máy tính kiểm tra lịch. Máy đời cũ chạy nó bằng một bot
// VI: của mình, khi đó bot thay cho nơi chạy và agent.
function NewAutomationSheet({ open, close, hostId }: { open: boolean; close: () => void; hostId: string }) {
   const { colors } = useColors();
   const view = useStore((state) => state.homes[hostId]);
   const isOlder = !view?.automations;
   const places = isOlder
      ? (view?.bots ?? []).map(({ id, name }) => ({ id, name }))
      : [{ id: 'home', name: t('Home folder') }, ...[...new Set(view.worktrees.filter(({ id, repo }) => repo && id !== DESK).map(({ repo }) => repo))].sort().map((repo) => ({ id: repo, name: repo }))];
   const [agents, setAgents] = useState<PhoneOpenOptions['agents']>([]);
   const [step, setStep] = useState<'place' | 'agent'>();
   const [chosen, setChosen] = useState('');
   const [picked, setPicked] = useState('');
   const place = places.find(({ id }) => id === chosen) ?? places[0];
   const agent = agents.find(({ id }) => id === picked) ?? agents[0];
   useEffect(() => {
      if (!open) return;
      setStep(undefined);
      setProblem('');
      // Without the list the computer takes its own usual agent. VI: Không có danh sách thì máy tính dùng agent thường dùng của nó.
      if (!isOlder) call<PhoneOpenOptions>(hostId, 'mobile.openOptions').then((options) => setAgents(options.agents), () => {});
   }, [open]);
   const [name, setName] = useState('');
   const [prompt, setPrompt] = useState('');
   const [every, setEvery] = useState<(typeof EVERY)[number][0]>('daily');
   const [time, setTime] = useState('09:00');
   const [busy, setBusy] = useState(false);
   const [problem, setProblem] = useState('');
   const ready = !!place && !!name.trim() && !!prompt.trim() && (every === 'hourly' || /^([01]?\d|2[0-3]):[0-5]\d$/.test(time));
   const save = () => {
      setProblem('');
      setBusy(true);
      void call(hostId, 'mobile.createAutomation', isOlder ? place?.id : '', { name: name.trim(), prompt: prompt.trim(), every, time, ...(isOlder ? {} : { project: place?.id, agent: agent?.id }) })
         .then(
            () => {
               refresh(hostId, 0);
               setName('');
               setPrompt('');
               close();
            },
            (cause: Error) => setProblem(isOld(cause) ? t('Update Flowie Desktop on this computer to create automations.') : t('Could not create the automation: {0}', cause.message))
         )
         .finally(() => setBusy(false));
   };
   const where = isOlder ? t('Bot') : t('Where it runs');
   const field = { borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 12, fontSize: 15, color: colors.text, backgroundColor: colors.subtle };
   return (
      <Sheet
         title={step === 'place' ? where : step === 'agent' ? t('Agent') : t('New automation')}
         open={open}
         close={() => (step ? setStep(undefined) : close())}
         left={step && <IconButton name="ChevronLeft" label={t('Back')} onPress={() => setStep(undefined)} />}
         footer={
            !step && (
            <View style={{ padding: 16, paddingBottom: 4, gap: 8 }}>
               {/* An open panel covers the message at the top. VI: Bảng đang mở che dòng thông báo ở trên. */}
               {!!problem && <Text accessibilityLiveRegion="polite" style={{ color: colors.error, fontSize: 15 }}>{problem}</Text>}
               <Button wide variant="primary" label={t('Create')} busy={busy} disabled={!ready} onPress={save} />
            </View>
            )
         }
      >
         {step === 'place' ? (
            places.map(({ id, name: label }) => (
               <SheetRow
                  key={id}
                  icon={<Icon name={isOlder ? 'MessageSquare' : id === 'home' ? 'Folder' : 'GitBranch'} color={colors.muted} />}
                  label={label}
                  checked={id === place?.id}
                  onPress={() => {
                     setChosen(id);
                     setStep(undefined);
                  }}
               />
            ))
         ) : step === 'agent' ? (
            agents.map(({ id, name: label }) => (
               <SheetRow
                  key={id}
                  icon={<AgentIcon agent={id} size={24} />}
                  label={label}
                  checked={id === agent?.id}
                  onPress={() => {
                     setPicked(id);
                     setStep(undefined);
                  }}
               />
            ))
         ) : (
            <View style={{ gap: 10, paddingHorizontal: 16 }}>
               <TextInput accessibilityLabel={t('Name')} placeholder={t('Name')} placeholderTextColor={colors.muted} value={name} onChangeText={setName} style={field} />
               <TextInput
                  accessibilityLabel={t('What to ask the agent')}
                  placeholder={t('What should the agent do?')}
                  placeholderTextColor={colors.muted}
                  value={prompt}
                  onChangeText={setPrompt}
                  multiline
                  style={[field, { minHeight: 96, textAlignVertical: 'top' }]}
               />
               {place && <PickRow label={where} value={place.name} onPress={() => setStep('place')} />}
               {agent && <PickRow label={t('Agent')} value={agent.name} onPress={() => setStep('agent')} />}
               <Segments>
                  {EVERY.map(([value, label]) => (
                     <Chip key={value} selected={every === value} onPress={() => setEvery(value)}>
                        {t(label)}
                     </Chip>
                  ))}
               </Segments>
               {every !== 'hourly' && (
                  <TextInput accessibilityLabel={t('Time, hours and minutes')} placeholder="09:00" placeholderTextColor={colors.muted} value={time} onChangeText={setTime} style={field} />
               )}
            </View>
         )}
      </Sheet>
   );
}
