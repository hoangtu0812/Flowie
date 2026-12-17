// The phone app's building blocks, after the prototype on the UI Map (DTD-1688): a screen with its
// header, buttons in the kit's variants, chips, status dots, cards and section titles.
// VI: Các khối dựng giao diện của app điện thoại, theo prototype trên UI Map (DTD-1688): màn hình kèm thanh tiêu đề,
// VI: nút theo các kiểu của kit, chip, chấm trạng thái, thẻ và tiêu đề mục.
import { useState, type ReactNode } from 'react';
import {
   ActivityIndicator,
   Image,
   KeyboardAvoidingView,
   Modal,
   TextInput,
   Platform,
   Pressable,
   ScrollView,
   StyleSheet,
   Text,
   View,
   type StyleProp,
   type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { STATE, useColors } from './theme';

const icons = {
   ArrowUp: require('./art/ArrowUp.png'),
   Bell: require('./art/Bell.png'),
   Bot: require('./art/Bot.png'),
   ChevronDown: require('./art/ChevronDown.png'),
   ChevronLeft: require('./art/ChevronLeft.png'),
   ChevronRight: require('./art/ChevronRight.png'),
   Folder: require('./art/Folder.png'),
   GitBranch: require('./art/GitBranch.png'),
   Monitor: require('./art/Monitor.png'),
   Paperclip: require('./art/Paperclip.png'),
   QrCode: require('./art/QrCode.png'),
   Settings2: require('./art/Settings2.png'),
   Square: require('./art/Square.png'),
   Terminal: require('./art/Terminal.png'),
   X: require('./art/X.png'),
   antigravity: require('./art/antigravity.png'),
   claude: require('./art/claude.png'),
   codex: require('./art/codex.png'),
};
export type IconName = keyof typeof icons;

export function Icon({ name, size = 20, color }: { name: IconName; size?: number; color?: string }) {
   return <Image accessible={false} source={icons[name]} style={{ width: size, height: size, tintColor: color }} />;
}

export function AgentIcon({ agent }: { agent?: string }) {
   const { colors } = useColors();
   if (agent === 'claude' || agent === 'codex' || agent === 'antigravity') return <Icon name={agent} />;
   return <Icon name="Terminal" color={colors.muted} />;
}

export function IconButton({
   name,
   label,
   onPress,
   primary,
   round,
   disabled,
}: {
   name: IconName;
   label: string;
   onPress: () => void;
   primary?: boolean;
   round?: boolean;
   disabled?: boolean;
}) {
   const { colors } = useColors();
   return (
      <Pressable
         accessibilityLabel={label}
         accessibilityRole="button"
         disabled={disabled}
         onPress={onPress}
         style={({ pressed }) => ({
            width: round ? 48 : 44,
            height: round ? 48 : 44,
            borderRadius: round ? 24 : 12,
            borderWidth: round ? 1 : 0,
            borderColor: colors.border,
            alignItems: 'center',
            justifyContent: 'center',
            opacity: disabled ? 0.5 : pressed ? 0.7 : 1,
            backgroundColor: primary ? colors.primary : round ? colors.card : 'transparent',
         })}
      >
         <Icon name={name} color={primary ? colors.onPrimary : name === 'Square' ? colors.error : colors.text} />
      </Pressable>
   );
}

export function Composer({
   value,
   onChange,
   send,
   stop,
   attach,
   images,
   ready = !!value.trim(),
   placeholder,
}: {
   value: string;
   onChange: (value: string) => void;
   send: () => void;
   stop?: () => void;
   attach?: () => void;
   images?: ReactNode;
   ready?: boolean;
   placeholder: string;
}) {
   const { colors } = useColors();
   return (
      <View
         style={{
            backgroundColor: colors.bg,
            borderRadius: 16,
            borderWidth: 1,
            borderColor: colors.border,
            padding: 4,
         }}
      >
         {images}
         <View style={{ flexDirection: 'row', alignItems: 'flex-end' }}>
            {attach && <IconButton name="Paperclip" label="Attach images" onPress={attach} />}
            <TextInput
               accessibilityLabel="Message"
               multiline
               value={value}
               onChangeText={onChange}
               placeholder={placeholder}
               placeholderTextColor={colors.muted}
               style={{ flex: 1, minHeight: 44, maxHeight: 104, padding: 10, fontSize: 14, color: colors.text }}
            />
            {stop && <IconButton name="Square" label="Stop" onPress={stop} />}
            <IconButton name="ArrowUp" label={stop ? 'Add to queue' : 'Send'} primary disabled={!ready} onPress={send} />
         </View>
      </View>
   );
}

export function Disclosure({ label, children }: { label: string; children: ReactNode }) {
   const { colors } = useColors();
   const [open, setOpen] = useState(false);
   return (
      <View style={{ gap: 4 }}>
         <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: open }}
            onPress={() => setOpen(!open)}
            style={({ pressed }) => ({ flexDirection: 'row', minHeight: 44, alignItems: 'center', gap: 8, opacity: pressed ? 0.6 : 1 })}
         >
            <Text style={{ color: colors.muted, fontWeight: '600', fontSize: 13, flex: 1 }}>{label}</Text>
            <Icon name={open ? 'ChevronDown' : 'ChevronRight'} color={colors.muted} size={16} />
         </Pressable>
         {open && children}
      </View>
   );
}

export function Group({ children }: { children: ReactNode }) {
   const { colors } = useColors();
   return <View style={{ backgroundColor: colors.card, borderRadius: 14, overflow: 'hidden' }}>{children}</View>;
}

export function Segments({ children }: { children: ReactNode }) {
   const { colors } = useColors();
   return (
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, padding: 4, borderRadius: 12, backgroundColor: colors.subtle }}>
         {children}
      </View>
   );
}

export function Screen({
   title,
   leading,
   subtitle,
   onBack,
   right,
   children,
   footer,
}: {
   title: ReactNode;
   leading?: ReactNode;
   subtitle?: ReactNode;
   onBack?: () => void;
   right?: ReactNode;
   children: ReactNode;
   footer?: ReactNode;
}) {
   const { colors } = useColors();
   const insets = useSafeAreaInsets();
   return (
      <KeyboardAvoidingView
         enabled={Platform.OS === 'android'}
         behavior="padding"
         style={[
            styles.fill,
            { backgroundColor: colors.bg, paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right },
         ]}
      >
         <View style={[styles.header, { backgroundColor: colors.card, borderColor: colors.border }]}>
            {onBack && <IconButton name="ChevronLeft" label="Back" onPress={onBack} />}
            {leading}
            <View style={styles.fill}>
               {typeof title === 'string' ? (
                  <Text numberOfLines={2} ellipsizeMode="middle" style={[styles.title, { color: colors.text }]}>
                     {title}
                  </Text>
               ) : (
                  title
               )}
               {typeof subtitle === 'string' ? (
                  <Text numberOfLines={3} style={[styles.subtitle, { color: colors.muted }]}>
                     {subtitle}
                  </Text>
               ) : (
                  subtitle
               )}
            </View>
            {right}
         </View>
         <View style={[styles.fill, !footer && { paddingBottom: insets.bottom }]}>{children}</View>
         {footer && <View style={{ paddingBottom: insets.bottom, backgroundColor: colors.card }}>{footer}</View>}
      </KeyboardAvoidingView>
   );
}

type Variant = 'primary' | 'outline' | 'ghost' | 'destructive' | 'secondary';
export function Button({
   label,
   accessibilityLabel,
   onPress,
   variant = 'outline',
   small,
   disabled,
   busy,
   selected,
   style,
}: {
   label: string;
   accessibilityLabel?: string;
   onPress?: () => void;
   variant?: Variant;
   small?: boolean;
   disabled?: boolean;
   busy?: boolean;
   selected?: boolean;
   style?: StyleProp<ViewStyle>;
}) {
   const { colors } = useColors();
   const fill =
      variant === 'primary'
         ? colors.primary
         : variant === 'destructive'
           ? colors.destructive
           : variant === 'secondary'
             ? colors.subtle
             : variant === 'outline'
               ? colors.card
               : 'transparent';
   const ink = variant === 'primary' ? colors.onPrimary : variant === 'destructive' ? '#fff' : colors.text;
   return (
      <Pressable
         accessibilityRole="button"
         accessibilityLabel={accessibilityLabel ?? label}
         accessibilityState={{ selected, disabled: !!(disabled || busy) }}
         disabled={disabled || busy}
         onPress={onPress}
         style={({ pressed }) => [
            styles.button,
            small && styles.buttonSmall,
            {
               backgroundColor: fill,
               borderColor: variant === 'outline' ? colors.border : fill,
               opacity: disabled ? 0.5 : pressed ? 0.75 : 1,
            },
            style,
         ]}
      >
         {busy ? <ActivityIndicator color={ink} size="small" /> : null}
         <Text style={[styles.buttonText, small && styles.buttonTextSmall, { color: ink }]}>{label}</Text>
      </Pressable>
   );
}

export function Dot({ color, size = 8 }: { color: string; size?: number }) {
   return <View style={{ width: size, height: size, borderRadius: size, backgroundColor: color }} />;
}

export function Chip({
   children,
   label,
   dot,
   onPress,
   selected,
}: {
   children: ReactNode;
   label?: string;
   dot?: string;
   onPress?: () => void;
   selected?: boolean;
}) {
   const { colors } = useColors();
   return (
      <Pressable
         onPress={onPress}
         android_ripple={{ color: colors.border }}
         disabled={!onPress}
         accessibilityRole={onPress ? 'button' : undefined}
         accessibilityLabel={label}
         accessibilityState={{ selected }}
         style={[
            styles.chip,
            onPress && styles.interactive,
            selected !== undefined && { flexGrow: 1, borderRadius: 9 },
            { backgroundColor: selected ? colors.card : selected === false ? 'transparent' : colors.subtle },
         ]}
      >
         {dot && <Dot color={dot} size={7} />}
         <Text
            style={[
               styles.chipText,
               { flexShrink: 1, fontWeight: selected ? '700' : '500', color: selected === false ? colors.muted : colors.text },
            ]}
         >
            {children}
         </Text>
      </Pressable>
   );
}

// A list from the bottom edge; a tap outside or Back closes it. `checked` marks the current row of a choice.
// VI: Danh sách mở từ cạnh dưới; bấm ra ngoài hoặc nút Back thì đóng. `checked` đánh dấu dòng đang chọn.
export function Sheet({
   title,
   rows,
   close,
}: {
   title: string;
   rows?: { label: string; checked?: boolean; onPress: () => void }[];
   close: () => void;
}) {
   const { colors } = useColors();
   const insets = useSafeAreaInsets();
   return (
      <Modal transparent visible={!!rows} animationType="fade" onRequestClose={close}>
         <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close"
            onPress={close}
            style={{ flex: 1, backgroundColor: '#0008' }}
         />
         <View style={{ maxHeight: '70%', paddingTop: 16, paddingBottom: insets.bottom + 8, backgroundColor: colors.card }}>
            <View style={{ paddingHorizontal: 16, paddingBottom: 8 }}>
               <Section>{title}</Section>
            </View>
            <ScrollView>
               {rows?.map(({ label, checked, onPress }) => (
                  <Pressable
                     key={label}
                     android_ripple={{ color: colors.border }}
                     accessibilityRole={checked === undefined ? 'button' : 'radio'}
                     accessibilityState={checked === undefined ? undefined : { checked }}
                     onPress={() => {
                        close();
                        onPress();
                     }}
                     style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, paddingHorizontal: 16 }}
                  >
                     <Text style={{ flex: 1, fontSize: 15, color: colors.text, fontWeight: checked ? '700' : '400' }}>{label}</Text>
                     {checked && <Text style={{ fontSize: 15, color: colors.text }}>✓</Text>}
                  </Pressable>
               ))}
            </ScrollView>
         </View>
      </Modal>
   );
}

// A chip that opens its whole list from the bottom, the current row marked. Android's own alert holds
// three buttons at most and shows no current choice.
// VI: Chip mở cả danh sách từ cạnh dưới, có đánh dấu dòng đang chọn. Hộp thoại của Android chỉ chứa tối đa ba nút và
// VI: không cho biết lựa chọn hiện tại.
export function Select({
   title,
   value,
   options,
   onPick,
}: {
   title: string;
   value?: string;
   options: { value: string; label: string }[];
   onPick: (value: string) => void;
}) {
   const [open, setOpen] = useState(false);
   const label = options.find((one) => one.value === value)?.label ?? value ?? '';
   return (
      <>
         <Chip label={`${title}: ${label}`} onPress={() => setOpen(true)}>
            {label} ▾
         </Chip>
         <Sheet
            title={title}
            close={() => setOpen(false)}
            rows={
               open
                  ? options.map((one) => ({
                       label: one.label,
                       checked: one.value === value,
                       onPress: () => one.value !== value && onPick(one.value),
                    }))
                  : undefined
            }
         />
      </>
   );
}

export function Card({
   children,
   onPress,
   accent,
   style,
}: {
   children: ReactNode;
   onPress?: () => void;
   accent?: string;
   style?: StyleProp<ViewStyle>;
}) {
   const { colors } = useColors();
   return (
      <Pressable
         onPress={onPress}
         disabled={!onPress}
         accessibilityRole={onPress ? 'button' : undefined}
         android_ripple={{ color: colors.border }}
         style={({ pressed }) => [
            styles.card,
            { backgroundColor: accent ? colors.wash : colors.card, borderColor: accent ?? colors.border, opacity: pressed ? 0.8 : 1 },
            style,
         ]}
      >
         {children}
      </Pressable>
   );
}

export function Section({ children, color }: { children: ReactNode; color?: string }) {
   const { colors } = useColors();
   return <Text style={[styles.section, { color: color ?? colors.muted }]}>{children}</Text>;
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
   const { colors } = useColors();
   return (
      <View style={styles.empty}>
         <Text style={[styles.emptyTitle, { color: colors.text }]}>{title}</Text>
         {typeof children === 'string' ? <Text style={[styles.emptyText, { color: colors.muted }]}>{children}</Text> : children}
      </View>
   );
}

// The colour of an agent or worktree state. VI: Màu của trạng thái agent hay worktree.
export function stateColor(status?: string) {
   if (status === 'waiting') return STATE.needs;
   if (status === 'working' || status === 'starting' || status === 'running') return STATE.working;
   if (status === 'failed') return STATE.failed;
   if (status === 'ended') return STATE.idle;
   return STATE.done;
}

export const AGENT_NAMES: Record<string, string> = { claude: 'Claude Code', codex: 'Codex', antigravity: 'Antigravity' };

// "now", "5m", "2h", "3d". VI: "now", "5m", "2h", "3d".
export function ago(at?: number) {
   if (!at) return '';
   const minutes = Math.floor((Date.now() - at) / 60_000);
   if (minutes < 1) return 'now';
   if (minutes < 60) return `${minutes}m`;
   const hours = Math.floor(minutes / 60);
   return hours < 24 ? `${hours}h` : `${Math.floor(hours / 24)}d`;
}

export const styles = StyleSheet.create({
   fill: { flex: 1 },
   header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      minHeight: 64,
      paddingVertical: 8,
      paddingHorizontal: 12,
      borderBottomWidth: StyleSheet.hairlineWidth,
   },
   title: { fontSize: 19, fontWeight: '700', letterSpacing: -0.5 },
   subtitle: { fontSize: 12 },
   button: {
      flexDirection: 'row',
      gap: 6,
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: 44,
      minWidth: 44,
      maxWidth: '100%',
      paddingHorizontal: 12,
      borderRadius: 10,
      borderWidth: 1,
   },
   buttonSmall: { paddingHorizontal: 11 },
   buttonText: { flexShrink: 1, textAlign: 'center', fontSize: 14, fontWeight: '500' },
   buttonTextSmall: { fontSize: 13 },
   chip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      minHeight: 24,
      paddingHorizontal: 12,
      borderRadius: 999,
      overflow: 'hidden',
   },
   interactive: { minHeight: 44, minWidth: 44, justifyContent: 'center' },
   chipText: { fontSize: 12 },
   card: { borderRadius: 14, padding: 12, gap: 8, overflow: 'hidden' },
   section: { fontSize: 11, fontWeight: '600', letterSpacing: 0.6, textTransform: 'uppercase' },
   empty: { alignItems: 'center', justifyContent: 'center', gap: 8, padding: 32, marginTop: 40 },
   emptyTitle: { fontSize: 15, fontWeight: '600' },
   emptyText: { fontSize: 13, textAlign: 'center' },
});
