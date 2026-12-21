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
   ArrowLeftRight: require('./art/ArrowLeftRight.png'),
   ArrowUp: require('./art/ArrowUp.png'),
   Bell: require('./art/Bell.png'),
   Bot: require('./art/Bot.png'),
   Camera: require('./art/Camera.png'),
   Check: require('./art/Check.png'),
   ChevronDown: require('./art/ChevronDown.png'),
   ChevronLeft: require('./art/ChevronLeft.png'),
   ChevronRight: require('./art/ChevronRight.png'),
   FileCheck: require('./art/FileCheck.png'),
   Folder: require('./art/Folder.png'),
   GitBranch: require('./art/GitBranch.png'),
   House: require('./art/House.png'),
   Image: require('./art/Image.png'),
   LayoutList: require('./art/LayoutList.png'),
   Lightbulb: require('./art/Lightbulb.png'),
   ListChecks: require('./art/ListChecks.png'),
   Monitor: require('./art/Monitor.png'),
   Paperclip: require('./art/Paperclip.png'),
   Plus: require('./art/Plus.png'),
   QrCode: require('./art/QrCode.png'),
   Search: require('./art/Search.png'),
   Settings: require('./art/Settings.png'),
   Shield: require('./art/Shield.png'),
   ShieldCheck: require('./art/ShieldCheck.png'),
   ShieldQuestion: require('./art/ShieldQuestion.png'),
   ShieldX: require('./art/ShieldX.png'),
   Sparkles: require('./art/Sparkles.png'),
   Square: require('./art/Square.png'),
   Terminal: require('./art/Terminal.png'),
   X: require('./art/X.png'),
   Gauge: require('./art/Gauge.png'),
   Zap: require('./art/Zap.png'),
   SquareTerminal: require('./art/SquareTerminal.png'),
   SlidersHorizontal: require('./art/SlidersHorizontal.png'),
   CalendarClock: require('./art/CalendarClock.png'),
   RefreshCw: require('./art/RefreshCw.png'),
   Ellipsis: require('./art/Ellipsis.png'),
   CircleHelp: require('./art/CircleHelp.png'),
   GitPullRequest: require('./art/GitPullRequest.png'),
   FolderGit2: require('./art/FolderGit2.png'),
   antigravity: require('./art/antigravity.png'),
   claude: require('./art/claude.png'),
   codex: require('./art/codex.png'),
};
export type IconName = keyof typeof icons;

export function Icon({ name, size = 20, color }: { name: IconName; size?: number; color?: string }) {
   return <Image accessible={false} source={icons[name]} style={{ width: size, height: size, tintColor: color }} />;
}

export function AgentIcon({ agent, size }: { agent?: string; size?: number }) {
   const { colors } = useColors();
   // The OpenAI mark is one-colour, so Codex takes the text colour to stay visible in both themes.
   // VI: Logo OpenAI chỉ có một màu, nên Codex lấy màu chữ để rõ ở cả theme sáng và tối.
   if (agent === 'codex') return <Icon name="codex" size={size} color={colors.text} />;
   if (agent === 'claude' || agent === 'antigravity') return <Icon name={agent} size={size} />;
   return <Icon name="Terminal" size={size} color={colors.muted} />;
}

export function IconButton({
   name,
   label,
   onPress,
   primary,
   round,
   disabled,
   count,
}: {
   name: IconName;
   label: string;
   onPress: () => void;
   primary?: boolean;
   round?: boolean;
   disabled?: boolean;
   count?: number;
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
         {!!count && (
            <View style={{ position: 'absolute', top: -2, right: -2 }}>
               <Badge count={count} />
            </View>
         )}
      </Pressable>
   );
}

// The number of things that wait for the person, in the kit's "needs you" orange; nothing when zero.
// VI: Số việc đang chờ người dùng, màu cam "needs you" của kit; không hiện gì khi bằng không.
export function Badge({ count }: { count: number }) {
   if (!count) return null;
   return (
      <View
         style={{
            minWidth: 20,
            height: 20,
            paddingHorizontal: 5,
            borderRadius: 10,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: STATE.needs,
         }}
      >
         <Text style={{ color: '#fff', fontSize: 11.5, fontWeight: '700' }}>{count > 99 ? '99+' : count}</Text>
      </View>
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
   caret,
   moveCaret,
   above,
}: {
   value: string;
   onChange: (value: string) => void;
   send: () => void;
   stop?: () => void;
   attach?: () => void;
   images?: ReactNode;
   ready?: boolean;
   placeholder: string;
   // Where the caret is, for @ and / suggestions, and where to put it after one is picked; `above` holds them.
   // VI: Vị trí con trỏ, cho gợi ý @ và /, và nơi đặt con trỏ sau khi chọn một gợi ý; `above` chứa các gợi ý.
   caret?: (at: number) => void;
   moveCaret?: number;
   above?: ReactNode;
}) {
   const { colors } = useColors();
   // A pill as in Orca's chat: attach on the left, the text, then Stop and Send as round buttons.
   // VI: Ô nhập dạng viên thuốc như chat của Orca: đính kèm bên trái, chữ, rồi Stop và Send là nút tròn.
   return (
      <View
         style={{
            backgroundColor: colors.card,
            borderRadius: 26,
            borderWidth: 1,
            borderColor: colors.border,
            padding: 4,
         }}
      >
         {above}
         {images}
         <View style={{ flexDirection: 'row', alignItems: 'flex-end' }}>
            {attach && <IconButton name="Plus" label="Attach images" round onPress={attach} />}
            <TextInput
               accessibilityLabel="Message"
               multiline
               value={value}
               onChangeText={onChange}
               onSelectionChange={caret && ((event) => caret(event.nativeEvent.selection.end))}
               selection={moveCaret === undefined ? undefined : { start: moveCaret, end: moveCaret }}
               placeholder={placeholder}
               placeholderTextColor={colors.muted}
               style={{ flex: 1, minHeight: 44, maxHeight: 104, padding: 10, fontSize: 14, color: colors.text }}
            />
            {stop && <IconButton name="Square" label="Stop" round onPress={stop} />}
            <IconButton name="ArrowUp" label={stop ? 'Add to queue' : 'Send'} primary round disabled={!ready} onPress={send} />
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

// Orca's round black button for what a screen makes new; `label` beside the plus makes it a pill ("New tab").
// `float` pins it above the bottom right of the screen.
// VI: Nút tròn đen của Orca cho việc tạo mới trên một màn; có `label` cạnh dấu cộng thì thành viên thuốc ("New tab").
// VI: `float` ghim nó ở góc dưới bên phải màn hình.
export function Fab({ label, accessibilityLabel, onPress, float }: { label?: string; accessibilityLabel: string; onPress: () => void; float?: boolean }) {
   const { colors } = useColors();
   return (
      <Pressable
         accessibilityRole="button"
         accessibilityLabel={accessibilityLabel}
         onPress={onPress}
         style={({ pressed }) => [
            {
               flexDirection: 'row',
               alignItems: 'center',
               justifyContent: 'center',
               gap: 8,
               height: label ? 52 : 56,
               minWidth: 56,
               paddingHorizontal: label ? 20 : 0,
               borderRadius: 28,
               backgroundColor: colors.primary,
               opacity: pressed ? 0.8 : 1,
               elevation: 4,
            },
            float && { position: 'absolute', right: 20, bottom: 20 },
         ]}
      >
         <Icon name="Plus" size={label ? 22 : 26} color={colors.onPrimary} />
         {!!label && <Text style={{ color: colors.onPrimary, fontSize: 16, fontWeight: '700' }}>{label}</Text>}
      </Pressable>
   );
}

// A section title with its count beside it in a lighter tone, as Orca's "Bots  1"; `right` holds its buttons.
// VI: Tiêu đề mục kèm số đếm màu nhạt hơn bên cạnh, như "Bots  1" của Orca; `right` chứa các nút của nó.
export function Heading({ title, count, right }: { title: string; count?: number; right?: ReactNode }) {
   const { colors } = useColors();
   return (
      <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 40, paddingHorizontal: 4 }}>
         <Text style={{ flex: 1, fontSize: 15, fontWeight: '600', color: colors.muted }}>
            {title}
            {count !== undefined && <Text style={{ fontWeight: '400' }}>{'  ' + count}</Text>}
         </Text>
         {right}
      </View>
   );
}

// A row of an options list: label, value and chevron for a choice, or a switch for an on/off.
// VI: Một dòng của danh sách tuỳ chọn: nhãn, giá trị và mũi tên cho một lựa chọn, hoặc công tắc cho bật/tắt.
export function OptionRow({ label, value, onPress, first }: { label: string; value?: string; onPress: () => void; first?: boolean }) {
   const { colors } = useColors();
   return (
      <Pressable
         android_ripple={{ color: colors.border }}
         accessibilityRole="button"
         accessibilityLabel={value ? `${label}, ${value}` : label}
         onPress={onPress}
         style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 56, paddingHorizontal: 16, borderTopWidth: first ? 0 : 1, borderColor: colors.border }}
      >
         <Text style={{ flex: 1, fontSize: 16, color: colors.text }}>{label}</Text>
         {!!value && <Text style={{ fontSize: 15, color: colors.muted }}>{value}</Text>}
         <Icon name="ChevronRight" size={18} color={colors.muted} />
      </Pressable>
   );
}

// A bar of how much is used, green until it nears the end. VI: Thanh mức đã dùng, màu xanh tới khi gần hết.
export function Meter({ percent }: { percent: number }) {
   const { colors } = useColors();
   const used = Math.max(0, Math.min(100, percent));
   return (
      <View style={{ flex: 1, height: 8, borderRadius: 4, backgroundColor: colors.subtle, overflow: 'hidden' }}>
         <View
            style={{
               width: `${used}%`,
               height: 8,
               borderRadius: 4,
               backgroundColor: used >= 95 ? STATE.failed : used >= 80 ? STATE.needs : '#15803d',
            }}
         />
      </View>
   );
}

export function Group({ children }: { children: ReactNode }) {
   const { colors } = useColors();
   return <View style={{ backgroundColor: colors.card, borderRadius: 20, overflow: 'hidden' }}>{children}</View>;
}

export function Segments({ children }: { children: ReactNode }) {
   const { colors } = useColors();
   return (
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, padding: 4, borderRadius: 12, backgroundColor: colors.subtle }}>
         {children}
      </View>
   );
}

// A screen as Orca's phone app draws one: no bar behind the header, a round Back, and either a title beside
// the buttons (`center` puts it in the middle, as a chat's) or, with `large`, a big title under them; a large
// title with no Back sits on the buttons' line, as the Feed's.
// VI: Một màn như app điện thoại của Orca vẽ: không có thanh nền sau header, nút Back tròn, và tiêu đề cạnh các
// VI: nút (`center` đặt ở giữa, như của chat) hoặc, với `large`, tiêu đề lớn bên dưới; tiêu đề lớn không có Back
// VI: thì nằm cùng hàng với các nút, như của Feed.
export function Screen({
   title,
   leading,
   subtitle,
   onBack,
   right,
   children,
   footer,
   large,
   center,
}: {
   title: ReactNode;
   leading?: ReactNode;
   subtitle?: ReactNode;
   onBack?: () => void;
   right?: ReactNode;
   children: ReactNode;
   footer?: ReactNode;
   large?: boolean;
   center?: boolean;
}) {
   const { colors } = useColors();
   const insets = useSafeAreaInsets();
   const heading = (
      <>
         {typeof title === 'string' ? (
            <Text
               numberOfLines={2}
               ellipsizeMode="middle"
               style={[large ? styles.large : styles.title, center && { textAlign: 'center' }, { color: colors.text }]}
            >
               {title}
            </Text>
         ) : (
            title
         )}
         {typeof subtitle === 'string' ? (
            <Text numberOfLines={3} style={[large ? styles.largeSubtitle : styles.subtitle, center && { textAlign: 'center' }, { color: colors.muted }]}>
               {subtitle}
            </Text>
         ) : (
            subtitle
         )}
      </>
   );
   const below = large && !!onBack;
   return (
      <KeyboardAvoidingView
         enabled={Platform.OS === 'android'}
         behavior="padding"
         style={[
            styles.fill,
            { backgroundColor: colors.bg, paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right },
         ]}
      >
         <View style={styles.header}>
            {onBack && <IconButton name="ChevronLeft" label="Back" round onPress={onBack} />}
            {leading}
            <View style={styles.fill}>{!below && heading}</View>
            {right}
         </View>
         {below && <View style={{ paddingHorizontal: 16, paddingBottom: 8, gap: 4 }}>{heading}</View>}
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
   radio,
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
   radio?: boolean;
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
         accessibilityRole={radio ? 'radio' : 'button'}
         accessibilityLabel={accessibilityLabel ?? label}
         accessibilityState={{ [radio ? 'checked' : 'selected']: selected, disabled: !!(disabled || busy) }}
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

// A list from the bottom edge as Orca's: rounded top, a grab handle, the title in the middle with optional
// `left` and `right` actions (Reset, Done); a tap outside or Back closes it. `footer` stays in view while the
// rows scroll.
// VI: Danh sách mở từ cạnh dưới như Orca: bo góc trên, thanh nắm, tiêu đề ở giữa kèm thao tác `left` và `right` tuỳ
// VI: chọn (Reset, Done); bấm ra ngoài hoặc nút Back thì đóng. `footer` luôn thấy được khi các dòng cuộn.
export function Sheet({
   title,
   open,
   close,
   footer,
   left,
   right,
   children,
}: {
   title: string;
   open: boolean;
   close: () => void;
   footer?: ReactNode;
   left?: ReactNode;
   right?: ReactNode;
   children: ReactNode;
}) {
   const { colors } = useColors();
   const insets = useSafeAreaInsets();
   return (
      <Modal transparent visible={open} animationType="fade" onRequestClose={close}>
         <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close"
            onPress={close}
            style={{ flex: 1, backgroundColor: '#0008' }}
         />
         <View style={{ maxHeight: '85%', paddingTop: 10, paddingBottom: insets.bottom + 8, borderTopLeftRadius: 28, borderTopRightRadius: 28, backgroundColor: colors.bg }}>
            <View style={{ alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: colors.border }} />
            <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 56, paddingHorizontal: 8 }}>
               <View style={{ flex: 1, alignItems: 'flex-start' }}>{left}</View>
               <Text numberOfLines={1} style={{ fontSize: 18, fontWeight: '700', color: colors.text }}>
                  {title}
               </Text>
               <View style={{ flex: 1, alignItems: 'flex-end' }}>{right}</View>
            </View>
            <ScrollView style={{ flexGrow: 0 }}>{children}</ScrollView>
            {footer}
         </View>
      </Modal>
   );
}

// A row of a sheet. `checked` marks the current one of a choice. VI: Một dòng của bảng. `checked` đánh dấu dòng đang chọn.
export function SheetRow({
   icon,
   label,
   about,
   checked,
   onPress,
}: {
   icon: ReactNode;
   label: string;
   about?: string;
   checked?: boolean;
   onPress: () => void;
}) {
   const { colors } = useColors();
   return (
      <Pressable
         android_ripple={{ color: colors.border }}
         accessibilityRole={checked === undefined ? 'button' : 'radio'}
         accessibilityState={checked === undefined ? undefined : { checked }}
         onPress={onPress}
         style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, paddingHorizontal: 16, paddingVertical: 8 }}
      >
         {icon}
         <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 15, color: colors.text }}>{label}</Text>
            {!!about && <Text style={{ fontSize: 12.5, color: colors.muted }}>{about}</Text>}
         </View>
         {checked && <Icon name="Check" color={colors.text} />}
      </Pressable>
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

export const AGENT_NAMES: Record<string, string> = { claude: 'Claude Code', codex: 'Codex', antigravity: 'Antigravity', opencode: 'OpenCode' };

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
   },
   title: { fontSize: 19, fontWeight: '700', letterSpacing: -0.5 },
   subtitle: { fontSize: 12 },
   large: { fontSize: 30, fontWeight: '800', letterSpacing: -0.8 },
   largeSubtitle: { fontSize: 14 },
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
