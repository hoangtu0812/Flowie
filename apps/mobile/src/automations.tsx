// A bot's automations on its page: each with its schedule and switch, and a new one.
// VI: Các automation của một bot trên trang của nó: mỗi cái kèm lịch và công tắc, và tạo cái mới.
import { useState } from 'react';
import { View } from 'react-native';
import type { BotSummary } from './protocol';
import { call, isOld, refresh, toast } from './store';
import { Text, TextInput } from './text';
import { useColors } from './theme';
import { Button, Chip, Icon, Segments, Sheet, Toggle, until } from './ui';
import { t, w } from './words';

// An automation with its schedule and switch; the switch turns it on or off on the computer.
// VI: Một automation kèm lịch và công tắc; công tắc bật hoặc tắt nó trên máy tính.
export function AutomationRow({
   hostId,
   automation,
   first,
}: {
   hostId: string;
   automation: NonNullable<BotSummary['automations']>[number];
   first: boolean;
}) {
   const { colors } = useColors();
   const [busy, setBusy] = useState(false);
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
         <Icon name="Zap" color={colors.muted} />
         <View style={{ flex: 1, gap: 2 }}>
            <Text numberOfLines={1} style={{ color: colors.text, fontSize: 16, fontWeight: '600' }}>
               {automation.name}
            </Text>
            <Text numberOfLines={2} style={{ color: colors.muted, fontSize: 14 }}>
               {automation.describe}
               {automation.enabled && automation.nextRunAt ? ' · ' + t('next in {0}', until(automation.nextRunAt)) : ''}
            </Text>
         </View>
         <Toggle accessibilityLabel={automation.name} value={automation.enabled} disabled={busy} onValueChange={toggle} />
      </View>
   );
}

const EVERY = [
   ['daily', w('Every day')],
   ['weekdays', w('Weekdays')],
   ['hourly', w('Every hour')],
] as const;

// A new automation of a bot: a name, what to ask and when. The computer checks the schedule.
// VI: Automation mới của một bot: tên, yêu cầu gì và khi nào. Máy tính kiểm tra lịch.
export function NewAutomationSheet({ open, close, hostId, botId }: { open: boolean; close: () => void; hostId: string; botId: string }) {
   const { colors } = useColors();
   const [name, setName] = useState('');
   const [prompt, setPrompt] = useState('');
   const [every, setEvery] = useState<(typeof EVERY)[number][0]>('daily');
   const [time, setTime] = useState('09:00');
   const [busy, setBusy] = useState(false);
   const [problem, setProblem] = useState('');
   const ready = !!name.trim() && !!prompt.trim() && (every === 'hourly' || /^([01]?\d|2[0-3]):[0-5]\d$/.test(time));
   const save = () => {
      setProblem('');
      setBusy(true);
      void call(hostId, 'mobile.createAutomation', botId, { name: name.trim(), prompt: prompt.trim(), every, time })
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
   const field = { borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 12, fontSize: 15, color: colors.text, backgroundColor: colors.subtle };
   return (
      <Sheet
         title={t('New automation')}
         open={open}
         close={close}
         footer={
            <View style={{ padding: 16, paddingBottom: 4, gap: 8 }}>
               {/* An open panel covers the message at the top. VI: Bảng đang mở che dòng thông báo ở trên. */}
               {!!problem && <Text accessibilityLiveRegion="polite" style={{ color: colors.error, fontSize: 15 }}>{problem}</Text>}
               <Button wide variant="primary" label={t('Create')} busy={busy} disabled={!ready} onPress={save} />
            </View>
         }
      >
         <View style={{ gap: 10, paddingHorizontal: 16 }}>
            <TextInput accessibilityLabel={t('Name')} placeholder={t('Name')} placeholderTextColor={colors.muted} value={name} onChangeText={setName} style={field} />
            <TextInput
               accessibilityLabel={t('What the bot does')}
               placeholder={t('What should the bot do?')}
               placeholderTextColor={colors.muted}
               value={prompt}
               onChangeText={setPrompt}
               multiline
               style={[field, { minHeight: 96, textAlignVertical: 'top' }]}
            />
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
      </Sheet>
   );
}
