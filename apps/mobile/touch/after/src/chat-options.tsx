// The permission mode and the model of a chat, after the desktop's composer: the same icons, words, order
// and efforts. Its popovers become sheets from the bottom edge.
// VI: Chế độ quyền và model của chat, theo ô soạn của desktop: cùng icon, chữ, thứ tự và mức effort. Popover của desktop
// VI: thành bảng mở từ cạnh dưới.
import { ScrollView, View } from 'react-native';
import { Pressable } from './press';
import { question } from './question';
import { Text } from './text';
import { STATE, useColors } from './theme';
import { AGENT_NAMES, AgentIcon, Button, Icon, Section, Sheet, SheetRow, styles, type IconName } from './ui';
import { t, w } from './words';

export type ChatModel = { value: string; label: string; description?: string; efforts?: string[] };
export type ChatOptions = {
   agent: string;
   model: string;
   permissionMode: string;
   effort: string;
   models: ChatModel[];
   // Another agent picked for the next message, and the agents it can move to.
   // VI: Agent khác được chọn cho tin nhắn tiếp theo, và các agent có thể chuyển sang.
   switchTo?: string;
   others?: { agent: string; models: ChatModel[] }[];
};
export type ChatChange = { agent?: string; model?: string; permissionMode?: string; effort?: string };

// The icon keeps Desktop's tone; `ink` is the same tone, dark or light enough for words.
// VI: Icon giữ đúng màu của Desktop; `ink` là cùng màu đó nhưng đủ đậm hoặc đủ sáng để đọc chữ.
type Mode = { icon: IconName; short: string; label: string; about: string; tone?: 'working' | 'thinking'; ink?: 'caution' | 'link' };
const MODES: { [mode: string]: Mode } = {
   default: { icon: 'ShieldQuestion', short: w('Ask'), label: w('Ask for approval'), about: w('Asks before editing files and running commands') },
   acceptEdits: { icon: 'FileCheck', short: w('Edits'), label: w('Accept edits'), about: w('Edits files freely; still asks for other commands') },
   // Claude Code's own; other agents have no such mode. VI: Của riêng Claude Code; agent khác không có chế độ này.
   auto: { icon: 'Sparkles', short: w('Auto'), label: w('Auto'), about: w('Approves safe actions itself; blocks or asks about risky ones') },
   bypassPermissions: {
      icon: 'Shield',
      short: w('Full'),
      label: w('Full access'),
      about: w('Never asks: the agent runs any command and changes any file, even when a task’s text tells it to. Use only for tasks you trust'),
      tone: 'working',
      ink: 'caution',
   },
   plan: {
      icon: 'ListChecks',
      short: w('Plan'),
      label: w('Plan mode'),
      about: w('Plans first and changes nothing yet'),
      tone: 'thinking',
      ink: 'link',
   },
};
const CODEX_MODES: typeof MODES = {
   ...MODES,
   default: { ...MODES.default, about: w('Reads only; asks before editing files or running commands') },
   acceptEdits: { ...MODES.acceptEdits, short: w('Auto'), label: w('Auto'), about: w('Works freely in the worktree; asks to go outside it') },
};

const EFFORT_LABELS: { [effort: string]: string } = { low: w('Low'), medium: w('Med'), high: w('High'), xhigh: w('XHigh'), max: w('Max') };
export const effortLabel = (effort: string) => (EFFORT_LABELS[effort] && t(EFFORT_LABELS[effort])) ?? effort.charAt(0).toUpperCase() + effort.slice(1);
export const CLAUDE_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];

// The agent the next message goes to, its models, and what is picked. VI: Agent nhận tin nhắn kế tiếp, model của nó, và lựa chọn hiện tại.
function choiceOf(state: ChatOptions) {
   const next = state.switchTo ?? state.agent;
   const others = state.others ?? [];
   const modes = next === 'codex' ? CODEX_MODES : MODES;
   const models = next === state.agent ? state.models : (others.find(({ agent }) => agent === next)?.models ?? []);
   const picked = models.find(({ value }) => value === state.model);
   return {
      next,
      others,
      modes,
      mode: modes[state.permissionMode] ?? modes.default,
      model: picked?.label ?? state.model,
      efforts: picked?.efforts ?? models[0]?.efforts ?? CLAUDE_EFFORTS,
   };
}

export type ChatMenu = 'mode' | 'model';

// The model and the permission mode, in the message box's row of buttons. VI: Model và chế độ quyền, nằm trong hàng nút của ô nhập.
export function ChatChips({ state, show }: { state: ChatOptions; show: (menu: ChatMenu) => void }) {
   const { colors } = useColors();
   const { next, mode, model } = choiceOf(state);
   const chip = [styles.chip, { minHeight: 44, backgroundColor: colors.subtle, gap: 5 }];
   return (
      <ScrollView horizontal keyboardShouldPersistTaps="always" showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, alignItems: 'center' }}>
         <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('Model: {0}, {1}, effort {2}', model, AGENT_NAMES[next] ?? next, effortLabel(state.effort))}
            android_ripple={{ color: colors.border }}
            onPress={() => show('model')}
            style={chip}
         >
            <AgentIcon agent={next} size={16} />
            <Text style={{ fontSize: 14, fontWeight: '500', color: colors.text }}>
               {model} <Text style={{ fontWeight: '400', color: colors.muted }}>{effortLabel(state.effort)}</Text>
            </Text>
         </Pressable>
         <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('Permission mode: {0}', t(mode.label))}
            android_ripple={{ color: colors.border }}
            onPress={() => show('mode')}
            style={chip}
         >
            <Icon name={mode.icon} size={16} color={mode.tone ? STATE[mode.tone] : colors.muted} />
            <Text style={{ fontSize: 14, fontWeight: '500', color: colors[mode.ink ?? 'muted'] }}>{t(mode.short)}</Text>
         </Pressable>
      </ScrollView>
   );
}

// Above the message box after another agent's model was picked. VI: Nằm trên ô nhập sau khi chọn model của agent khác.
export function SwitchNote({ state, configure }: { state: ChatOptions; configure: (change: ChatChange) => void }) {
   const { colors } = useColors();
   if (!state.switchTo) return null;
   return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 8 }}>
         <AgentIcon agent={state.switchTo} size={16} />
         <Text style={{ flex: 1, color: colors.muted, fontSize: 14, lineHeight: 19 }}>{t('Switches to {0} for your next message', AGENT_NAMES[state.switchTo] ?? state.switchTo)}</Text>
         <Button small variant="ghost" label={t('Undo')} onPress={() => configure({ agent: state.agent })} />
      </View>
   );
}

export function ChatSheets({
   state,
   menu,
   close,
   configure,
}: {
   state: ChatOptions;
   menu?: ChatMenu;
   close: () => void;
   configure: (change: ChatChange) => void;
}) {
   const { colors } = useColors();
   const pick = (change: ChatChange) => {
      close();
      configure(change);
   };
   const { next, others, modes, efforts } = choiceOf(state);
   const modeRow = (value: string) => (
      <SheetRow
         key={value}
         icon={<Icon name={modes[value].icon} color={colors.text} />}
         label={t(modes[value].label)}
         about={t(modes[value].about)}
         checked={state.permissionMode === value}
         onPress={() => {
            if (value !== 'bypassPermissions' || state.permissionMode === value) return pick({ permissionMode: value });
            question(t('Turn on Full access?'), t('The agent will run any command and change any file on this computer without asking you.'), [
               { text: t('Cancel'), style: 'cancel' },
               { text: t('Turn on'), style: 'destructive', onPress: () => pick({ permissionMode: value }) },
            ]);
         }}
      />
   );
   const line = <View style={{ height: 1, marginVertical: 6, backgroundColor: colors.border }} />;
   return (
      <>
         <Sheet title={t('Permission mode')} open={menu === 'mode'} close={close}>
            {['default', 'acceptEdits', ...(next === 'claude' ? ['auto'] : []), 'bypassPermissions'].map(modeRow)}
            {line}
            {modeRow('plan')}
         </Sheet>
         {/* Picking another agent's model moves the chat to that agent, as on the desktop.
             VI: Chọn model của agent khác thì chuyển chat sang agent đó, như trên desktop. */}
         <Sheet
            title={t('Model')}
            open={menu === 'model'}
            close={close}
            footer={
               <View style={{ borderTopWidth: 1, borderColor: colors.border, paddingTop: 10, paddingHorizontal: 16, gap: 8 }}>
                  <Section>{t('Effort')}</Section>
                  <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                     {efforts.map((value) => (
                        <Button
                           key={value}
                           small
                           radio
                           variant={state.effort === value ? 'secondary' : 'ghost'}
                           selected={state.effort === value}
                           accessibilityLabel={t('Effort {0}', effortLabel(value))}
                           label={effortLabel(value)}
                           onPress={() => pick({ effort: value })}
                        />
                     ))}
                  </View>
               </View>
            }
         >
            {[{ agent: state.agent, models: state.models }, ...others].map(({ agent, models: list }) => (
               <View key={agent}>
                  <Text style={{ color: colors.muted, fontSize: 14, lineHeight: 20, fontWeight: '600', paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4 }}>
                     {AGENT_NAMES[agent] ?? agent}
                  </Text>
                  {list.map(({ value, label, description }) => (
                     <SheetRow
                        key={value}
                        icon={<AgentIcon agent={agent} />}
                        label={label}
                        about={description}
                        checked={next === agent && state.model === value}
                        onPress={() => pick(agent === state.agent && !state.switchTo ? { model: value } : { agent, model: value })}
                     />
                  ))}
               </View>
            ))}
         </Sheet>
      </>
   );
}
