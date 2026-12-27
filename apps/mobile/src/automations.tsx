// The automations of a computer: each with where it runs, its schedule and its switch, what its last run did, and making, changing,
// running or deleting one.
// VI: Các lịch tự động của một máy: mỗi cái kèm nơi chạy, lịch và công tắc, lần chạy gần nhất ra sao, và tạo, sửa, chạy hoặc xoá.
import { useEffect, useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { automationsOf, DESK, problemText } from './places';
import { Pressable } from './press';
import type { AutomationSummary, PhoneAutomation, PhoneOpenOptions } from './protocol';
import { call, isOld, openPlace, refresh, toast, useStore } from './store';
import { Text, TextInput } from './text';
import { useColors } from './theme';
import { ago, AgentIcon, Button, Chip, Connection, Empty, Group, Icon, IconButton, PickRow, Screen, Segments, Sheet, SheetRow, Skeleton, Toggle, until, usePull } from './ui';
import { language, t, w } from './words';

// An automation with its schedule and switch; the switch turns it on or off on the computer.
// VI: Một automation kèm lịch và công tắc; công tắc bật hoặc tắt nó trên máy tính.
function AutomationRow({ hostId, automation, first, open }: { hostId: string; automation: AutomationSummary; first: boolean; open: () => void }) {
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
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingRight: 16, borderTopWidth: first ? 0 : 1, borderColor: colors.border }}>
         <Pressable accessibilityRole="button" android_ripple={{ color: colors.border }} onPress={open} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, paddingRight: 0 }}>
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
         </Pressable>
         <Toggle accessibilityLabel={automation.name} value={automation.enabled} disabled={busy} onValueChange={toggle} />
      </View>
   );
}

// One automation: how its last run went and why it failed, and what can be done with it. An older Flowie Desktop cannot say or do any
// of that, so the sheet says so and has no buttons.
// VI: Một automation: lần chạy gần nhất ra sao và vì sao lỗi, và làm được gì với nó. Flowie Desktop đời cũ không cho biết hay làm được
// VI: những việc đó, nên bảng nói rõ và không có nút nào.
function AutomationSheet({ hostId, automation, close, edit }: { hostId: string; automation?: AutomationSummary; close: () => void; edit: (details: PhoneAutomation) => void }) {
   const { colors } = useColors();
   const online = useStore((state) => state.status[hostId] === 'online');
   const [details, setDetails] = useState<PhoneAutomation>();
   const [problem, setProblem] = useState('');
   const [busy, setBusy] = useState(false);
   const [asking, setAsking] = useState(false);
   const id = automation?.id;
   useEffect(() => {
      setDetails(undefined);
      setProblem('');
      setAsking(false);
      if (!id) return;
      let isHere = true;
      call<PhoneAutomation>(hostId, 'mobile.automation', id).then(
         (next) => isHere && setDetails(next),
         (cause) => isHere && setProblem(isOld(cause) ? t('Update Flowie Desktop on this computer to run, edit or delete automations here.') : problemText(cause))
      );
      return () => {
         isHere = false;
      };
   }, [id]);
   const reason = ({ error, errorVi }: NonNullable<PhoneAutomation['run']>) => (language() === 'vi' && errorVi) || error;
   const openRun = ({ worktreeId, chatId }: NonNullable<PhoneAutomation['run']>) => {
      close();
      openPlace(hostId, worktreeId!, chatId);
   };
   const act = async (method: string) => {
      setBusy(true);
      setProblem('');
      try {
         const run = await call<PhoneAutomation['run']>(hostId, method, id);
         refresh(hostId, 0);
         if (method === 'mobile.removeAutomation') close();
         else if (run?.error) setProblem(reason(run)!);
         else if (run?.chatId && run.worktreeId) openRun(run);
      } catch (cause) {
         setProblem(problemText(cause));
      } finally {
         setBusy(false);
      }
   };
   const run = details?.run;
   const isOff = busy || !online;
   const last = automation && lastRunOf(automation);
   const why = (run && reason(run)) || (details?.problem && details.problem[language() === 'vi' ? 'vi' : 'en']);
   return (
      <Sheet title={asking ? t('Delete “{0}”?', automation?.name) : (automation?.name ?? '')} open={!!automation} close={() => (asking ? setAsking(false) : close())}>
         <View style={{ paddingHorizontal: 16, gap: 10 }}>
            {!!problem && <Text accessibilityLiveRegion="polite" style={{ color: colors.error, fontSize: 14, lineHeight: 20 }}>{problem}</Text>}
            {asking ? (
               <>
                  <Text style={{ textAlign: 'center', color: colors.muted, fontSize: 14, lineHeight: 20 }}>{t('It will not run again. The chats of its past runs stay on the computer.')}</Text>
                  <Button wide variant="destructive" label={t('Delete')} busy={busy} disabled={!online} onPress={() => void act('mobile.removeAutomation')} />
                  <Button wide variant="secondary" label={t('Cancel')} onPress={() => setAsking(false)} />
               </>
            ) : (
               <>
                  {!!last && <Text style={{ color: colors.muted, fontSize: 14, lineHeight: 20 }}>{last}</Text>}
                  {!!why && <Text selectable style={{ color: colors.error, fontSize: 14, lineHeight: 20 }}>{why}</Text>}
                  {!details && !problem && <Skeleton rows={1} />}
               </>
            )}
         </View>
         {details && !asking && (
            <>
               {run?.chatId && run.worktreeId && <SheetRow icon={<Icon name="MessageSquare" color={colors.text} />} label={t('Open the last run')} onPress={() => openRun(run)} />}
               <SheetRow icon={<Icon name="Zap" color={colors.text} />} label={busy ? t('Starting…') : t('Run now')} disabled={isOff} onPress={() => void act('mobile.runAutomation')} />
               <SheetRow icon={<Icon name="Pencil" color={colors.text} />} label={t('Edit')} disabled={isOff} onPress={() => edit(details)} />
               <SheetRow icon={<Icon name="X" color={colors.error} />} ink={colors.error} label={t('Delete')} disabled={isOff} onPress={() => setAsking(true)} />
            </>
         )}
      </Sheet>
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
   const [shown, setShown] = useState('');
   const [details, setDetails] = useState<PhoneAutomation>();
   const pull = usePull(async () => refresh(hostId, 0));
   const all = view && automationsOf(view);
   const chosen = all?.find(({ id }) => id === shown);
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
                     <AutomationRow key={automation.id} hostId={hostId} automation={automation} first={!index} open={() => setShown(automation.id)} />
                  ))}
               </Group>
            ) : (
               <Empty title={t('No automations yet')}>
                  {t('An automation asks an agent for the same thing on a schedule, also while the phone is away.')}
               </Empty>
            )}
         </ScrollView>
         <AutomationSheet hostId={hostId} automation={details ? undefined : chosen} close={() => setShown('')} edit={setDetails} />
         {view && (
            <AutomationForm
               open={adding || (!!details && !!chosen)}
               close={() => {
                  setAdding(false);
                  setShown('');
                  setDetails(undefined);
               }}
               hostId={hostId}
               editing={details && chosen && { ...chosen, ...details }}
            />
         )}
      </Screen>
   );
}

// A new automation, or one to change (`editing`): a name, what to ask, where, with which agent and when. The computer checks the
// schedule. Of one that is changed only what was changed is sent, so a schedule this form does not have (weekly, cron, a pull request)
// stays until another is picked. An older computer runs a new one as one of its bots, which then stands for the place and the agent.
// VI: Lịch tự động mới, hoặc một lịch để sửa (`editing`): tên, yêu cầu gì, ở đâu, với agent nào và khi nào. Máy tính kiểm tra lịch.
// VI: Khi sửa thì chỉ gửi những gì đã đổi, nên lịch mà form này không có (hằng tuần, cron, pull request) giữ nguyên tới khi chọn lịch
// VI: khác. Máy đời cũ chạy lịch mới bằng một bot của mình, khi đó bot thay cho nơi chạy và agent.
function AutomationForm({ open, close, hostId, editing }: { open: boolean; close: () => void; hostId: string; editing?: AutomationSummary & PhoneAutomation }) {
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
   const place = places.find(({ id }) => id === chosen) ?? (editing ? undefined : places[0]);
   const agent = agents.find(({ id }) => id === (picked || editing?.agent)) ?? (editing ? undefined : agents[0]);
   useEffect(() => {
      if (!open) return;
      setStep(undefined);
      setProblem('');
      if (editing || wasEditing.current) {
         setName(editing?.name ?? '');
         setPrompt(editing?.prompt ?? '');
         setEvery(editing ? editing.every : 'daily');
         setTime(editing?.time ?? '09:00');
         setChosen('');
         setPicked('');
      }
      wasEditing.current = !!editing;
      // Without the list the computer takes its own usual agent. VI: Không có danh sách thì máy tính dùng agent thường dùng của nó.
      if (!isOlder) call<PhoneOpenOptions>(hostId, 'mobile.openOptions').then((options) => setAgents(options.agents), () => {});
   }, [open]);
   const [name, setName] = useState('');
   const [prompt, setPrompt] = useState('');
   const [every, setEvery] = useState<(typeof EVERY)[number][0] | undefined>('daily');
   const [time, setTime] = useState('09:00');
   // What was written for a new one stays when the sheet is closed, but never what was read to change one.
   // VI: Những gì đã viết cho lịch mới còn lại khi đóng bảng, nhưng nội dung đọc về để sửa thì không.
   const wasEditing = useRef(false);
   const [busy, setBusy] = useState(false);
   const [problem, setProblem] = useState('');
   const ready = (!!place || !!editing) && !!name.trim() && !!prompt.trim() && (!every || every === 'hourly' || /^([01]?\d|2[0-3]):[0-5]\d$/.test(time));
   const save = () => {
      setProblem('');
      setBusy(true);
      const isTimed = every !== editing?.every || (every !== 'hourly' && time !== editing?.time);
      const change = editing && {
         ...(name.trim() !== editing.name && { name: name.trim() }),
         ...(prompt.trim() !== editing.prompt.trim() && { prompt: prompt.trim() }),
         ...(every && isTimed && { every, time }),
         ...(chosen && { project: chosen }),
         ...(picked && picked !== editing.agent && { agent: picked }),
      };
      void (change
         ? call(hostId, 'mobile.changeAutomation', editing.id, change)
         : call(hostId, 'mobile.createAutomation', isOlder ? place?.id : '', { name: name.trim(), prompt: prompt.trim(), every, time, ...(isOlder ? {} : { project: place?.id, agent: agent?.id }) }))
         .then(
            () => {
               refresh(hostId, 0);
               setName('');
               setPrompt('');
               close();
            },
            (cause: Error) =>
               setProblem(isOld(cause) ? t('Update Flowie Desktop on this computer to create automations.') : editing ? t('Could not change the automation: {0}', cause.message) : t('Could not create the automation: {0}', cause.message))
         )
         .finally(() => setBusy(false));
   };
   const where = isOlder ? t('Bot') : t('Where it runs');
   const field = { borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 12, fontSize: 16, color: colors.text, backgroundColor: colors.subtle };
   return (
      <Sheet
         title={step === 'place' ? where : step === 'agent' ? t('Agent') : editing ? t('Edit automation') : t('New automation')}
         open={open}
         close={() => (step ? setStep(undefined) : close())}
         left={step && <IconButton name="ChevronLeft" label={t('Back')} onPress={() => setStep(undefined)} />}
         footer={
            !step && (
            <View style={{ padding: 16, paddingBottom: 4, gap: 8 }}>
               {/* An open panel covers the message at the top. VI: Bảng đang mở che dòng thông báo ở trên. */}
               {!!problem && <Text accessibilityLiveRegion="polite" style={{ color: colors.error, fontSize: 14 }}>{problem}</Text>}
               <Button wide variant="primary" label={editing ? t('Save') : t('Create')} busy={busy} disabled={!ready} onPress={save} />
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
               {(place || editing) && <PickRow label={where} value={place?.name ?? (editing?.place || t('Home folder'))} onPress={() => setStep('place')} />}
               {agent && <PickRow label={t('Agent')} value={agent.name} onPress={() => setStep('agent')} />}
               {editing && !every && <Text style={{ paddingHorizontal: 6, color: colors.muted, fontSize: 14, lineHeight: 20 }}>{t('Runs: {0}. Pick another schedule to replace it.', (language() === 'vi' && editing.describeVi) || editing.describe)}</Text>}
               <Segments>
                  {EVERY.map(([value, label]) => (
                     <Chip key={value} selected={every === value} onPress={() => setEvery(value)}>
                        {t(label)}
                     </Chip>
                  ))}
               </Segments>
               {!!every && every !== 'hourly' && (
                  <TextInput accessibilityLabel={t('Time, hours and minutes')} placeholder="09:00" placeholderTextColor={colors.muted} value={time} onChangeText={setTime} style={field} />
               )}
            </View>
         )}
      </Sheet>
   );
}
