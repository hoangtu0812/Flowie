// The phone app's building blocks, after the prototype on the UI Map (DTD-1688): a screen with its
// header, buttons in the kit's variants, chips, status dots, cards and section titles.
// VI: Các khối dựng giao diện của app điện thoại, theo prototype trên UI Map (DTD-1688): màn hình kèm thanh tiêu đề,
// VI: nút theo các kiểu của kit, chip, chấm trạng thái, thẻ và tiêu đề mục.
import { useEffect, useRef, useState, type ComponentProps, type ComponentRef, type ReactNode } from 'react';
import {
   ActivityIndicator,
   Animated,
   Image,
   Keyboard,
   KeyboardAvoidingView,
   Platform,
   Pressable,
   RefreshControl,
   ScrollView,
   StyleSheet,
   Switch,
   View,
   type StyleProp,
   type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useBeat } from './bot-motion';
import { Overlay } from './overlay';
import { TextInput, Text } from './text';
import { STATE, useColors } from './theme';
import { t } from './words';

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
   ChevronUp: require('./art/ChevronUp.png'),
   History: require('./art/History.png'),
   ChevronsRight: require('./art/ChevronsRight.png'),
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
   Copy: require('./art/Copy.png'),
   Pencil: require('./art/Pencil.png'),
   TextCursorInput: require('./art/TextCursorInput.png'),
   ArrowDownToLine: require('./art/ArrowDownToLine.png'),
   Minus: require('./art/Minus.png'),
   FileDiff: require('./art/FileDiff.png'),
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
   size,
   quiet,
}: {
   name: IconName;
   label: string;
   onPress: () => void;
   primary?: boolean;
   round?: boolean;
   disabled?: boolean;
   count?: number;
   size?: number;
   quiet?: boolean;
}) {
   const { colors } = useColors();
   return (
      <Pressable
         accessibilityLabel={label}
         accessibilityRole="button"
         disabled={disabled}
         onPress={onPress}
         style={({ pressed }) => ({
            width: 44,
            height: 44,
            borderRadius: 22,
            alignItems: 'center',
            justifyContent: 'center',
            opacity: disabled ? 0.5 : 1,
            transform: [{ scale: pressed ? 0.94 : 1 }],
            backgroundColor: primary ? colors.primary : round || pressed ? colors.subtle : 'transparent',
         })}
      >
         <Icon name={name} size={size} color={primary ? colors.onPrimary : name === 'Square' ? colors.error : quiet ? colors.muted : colors.text} />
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
         <Text style={{ color: '#fff', fontSize: 11, fontWeight: '700' }}>{count > 99 ? '99+' : count}</Text>
      </View>
   );
}

// Orca's message box: one line at rest, and once touched the text above its row of buttons with the model and the
// permission mode (`tools`). `hold` keeps it unfolded while one of their sheets is open. The text box never moves in
// the tree, so unfolding keeps its focus.
// VI: Ô nhập của Orca: một hàng khi nghỉ, khi chạm vào thì chữ nằm trên hàng nút cùng model và chế độ quyền (`tools`).
// VI: `hold` giữ ô đang mở khi một bảng của chúng mở. Ô chữ không đổi chỗ trong cây nên khi bung vẫn giữ focus.
export function Composer({
   value,
   onChange,
   send,
   stop,
   attach,
   images,
   ready = !!value.trim(),
   placeholder,
   suggestion,
   caret,
   moveCaret,
   above,
   tools,
   hold,
}: {
   value: string;
   onChange: (value: string) => void;
   send: () => void;
   stop?: () => void;
   attach?: () => void;
   images?: ReactNode;
   ready?: boolean;
   placeholder: string;
   // Shown in place of the placeholder in an empty box, with Orca's » to write it there and edit it.
   // VI: Hiện thay placeholder khi ô trống, kèm nút » như Orca để đưa nó vào ô và sửa.
   suggestion?: string;
   // Where the caret is, for @ and / suggestions, and where to put it after one is picked; `above` holds them.
   // VI: Vị trí con trỏ, cho gợi ý @ và /, và nơi đặt con trỏ sau khi chọn một gợi ý; `above` chứa các gợi ý.
   caret?: (at: number) => void;
   moveCaret?: number;
   above?: ReactNode;
   tools?: ReactNode;
   hold?: boolean;
}) {
   const { colors } = useColors();
   const box = useRef<ComponentRef<typeof TextInput>>(null);
   const [focused, setFocused] = useState(false);
   // A keyboard put away with nothing written folds the box. VI: Cất bàn phím khi chưa viết gì thì ô gọn lại.
   useEffect(() => {
      const hidden = Keyboard.addListener('keyboardDidHide', () => box.current?.blur());
      return () => hidden.remove();
   }, []);
   const open = focused || hold || !!value || !!images;
   const side = (count: number) => (open ? 8 : count * 44 + 4);
   const guess = !value && !images ? suggestion : undefined;
   return (
      <View
         style={{
            backgroundColor: colors.card,
            borderRadius: 20,
            borderWidth: 1,
            borderColor: colors.border,
            padding: 4,
         }}
      >
         {above}
         {images}
         <TextInput
            ref={box}
            accessibilityLabel={t('Message')}
            multiline
            value={value}
            onChangeText={onChange}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onSelectionChange={caret && ((event) => caret(event.nativeEvent.selection.end))}
            selection={moveCaret === undefined ? undefined : { start: moveCaret, end: moveCaret }}
            placeholder={guess ?? placeholder}
            placeholderTextColor={colors.muted}
            style={{
               minHeight: 44,
               maxHeight: open ? 140 : 44,
               marginLeft: side(attach ? 1 : 0),
               marginRight: side(guess ? 2 : 1),
               marginBottom: open ? 46 : 0,
               paddingVertical: 10,
               paddingHorizontal: 4,
               fontSize: 16,
               lineHeight: 22,
               color: colors.text,
            }}
         />
         <View pointerEvents="box-none" style={{ position: 'absolute', left: 4, right: 4, bottom: 4, flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            {attach && <IconButton name="Plus" label={t('Add images or a saved message')} onPress={attach} />}
            <View pointerEvents="box-none" style={{ flex: 1 }}>
               {open && tools}
            </View>
            {!!guess && <IconButton name="ChevronsRight" label={t('Use suggestion: {0}', guess)} onPress={() => onChange(guess)} />}
            {stop && <IconButton name="Square" label={t('Stop')} round size={16} onPress={stop} />}
            {(!stop || open) && (
               <IconButton name="ArrowUp" label={stop ? t('Add to queue') : t('Send')} primary={ready} round disabled={!ready} onPress={send} />
            )}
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
               transform: [{ scale: pressed ? 0.96 : 1 }],
               elevation: 4,
            },
            float && { position: 'absolute', right: 20, bottom: 20 },
         ]}
      >
         <Icon name="Plus" size={label ? 22 : 26} color={colors.onPrimary} />
         {!!label && <Text style={{ color: colors.onPrimary, fontSize: 16, fontWeight: '600' }}>{label}</Text>}
      </Pressable>
   );
}

// A section title with its count beside it in a lighter tone, as Orca's "Bots  1"; `right` holds its buttons.
// VI: Tiêu đề mục kèm số đếm màu nhạt hơn bên cạnh, như "Bots  1" của Orca; `right` chứa các nút của nó.
// In a list of rows it lines up with them (`list`), and `toggle` folds what is under it.
// VI: Trong danh sách các dòng thì nó thẳng hàng với chúng (`list`), và `toggle` gập phần bên dưới.
export function Heading({
   title,
   count,
   right,
   attention,
   list,
   open,
   toggle,
}: {
   title: string;
   count?: number;
   right?: ReactNode;
   attention?: boolean;
   list?: boolean;
   open?: boolean;
   toggle?: () => void;
}) {
   const { colors } = useColors();
   return (
      <Pressable
         disabled={!toggle}
         accessibilityRole={toggle ? 'button' : 'header'}
         accessibilityState={toggle && { expanded: open }}
         accessible={!right}
         onPress={toggle}
         style={{ flexDirection: 'row', alignItems: 'center', minHeight: 40, paddingHorizontal: list ? 16 : 4, marginTop: list ? 8 : 0 }}
      >
         <Text numberOfLines={1} style={{ flex: 1, fontSize: 13, lineHeight: 18, fontWeight: '600', color: attention ? colors.attention : colors.muted }}>
            {title}
            {count !== undefined && <Text style={{ fontWeight: '400' }}>{'  ' + count}</Text>}
         </Text>
         {right}
         {open === false && <Icon name="ChevronRight" size={18} color={colors.muted} />}
      </Pressable>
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
         <Text style={{ flex: 1, fontSize: 16, lineHeight: 22, color: colors.text }}>{label}</Text>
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
               backgroundColor: used >= 95 ? STATE.failed : used >= 80 ? STATE.needs : colors.added,
            }}
         />
      </View>
   );
}

// Pulling a list down: the spinner stays until `run` has answered, ten seconds at most, since a connection that died quietly
// never answers. VI: Kéo danh sách xuống: vòng quay còn đó tới khi `run` trả lời, tối đa mười giây, vì kết nối chết lặng lẽ
// VI: thì không bao giờ trả lời.
export function usePull(run: () => Promise<unknown>) {
   const { colors } = useColors();
   const [busy, setBusy] = useState(false);
   const pull = () => {
      setBusy(true);
      void Promise.race([run().catch(() => {}), new Promise((done) => setTimeout(done, 10_000))]).then(() => setBusy(false));
   };
   return <RefreshControl refreshing={busy} onRefresh={pull} tintColor={colors.muted} colors={[colors.text]} progressBackgroundColor={colors.card} />;
}

export function Group({ children }: { children: ReactNode }) {
   const { colors } = useColors();
   return <View style={{ backgroundColor: colors.card, borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, overflow: 'hidden' }}>{children}</View>;
}

// The system's switch: a white thumb in both themes, which a thumb in the card's colour would not be seen against.
// VI: Công tắc của hệ thống: núm trắng ở cả hai theme, vì núm cùng màu với nền thẻ sẽ không nhìn thấy.
export function Toggle(props: Pick<ComponentProps<typeof Switch>, 'accessibilityLabel' | 'value' | 'disabled' | 'onValueChange'>) {
   const { colors } = useColors();
   return <Switch {...props} trackColor={{ false: colors.switchOff, true: colors.switchOn }} thumbColor="#ffffff" />;
}

export function Segments({ children }: { children: ReactNode }) {
   const { colors } = useColors();
   return (
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, padding: 4, borderRadius: 12, backgroundColor: colors.subtle }}>
         {children}
      </View>
   );
}

// The room the system's bottom bar needs; none while the keyboard covers it. VI: Khoảng cho thanh dưới của hệ thống; bằng không khi bàn phím che nó.
function useBottom() {
   const { bottom } = useSafeAreaInsets();
   const [typing, setTyping] = useState(false);
   useEffect(() => {
      const on = [Keyboard.addListener('keyboardDidShow', () => setTyping(true)), Keyboard.addListener('keyboardDidHide', () => setTyping(false))];
      return () => on.forEach((one) => one.remove());
   }, []);
   return typing ? 0 : bottom;
}

// A screen as Orca's phone app draws one: no bar behind the header, a round Back, and either a title beside
// the buttons (`center` puts it in the middle, as a chat's) or, with `large`, a big title under them; a large
// title with no Back sits on the buttons' line, as the Feed's.
// VI: Một màn như app điện thoại của Orca vẽ: không có thanh nền sau header, nút Back tròn, và tiêu đề cạnh các
// VI: nút (`center` đặt ở giữa, như của chat) hoặc, với `large`, tiêu đề lớn bên dưới; tiêu đề lớn không có Back
// VI: thì nằm cùng hàng với các nút, như của Feed.
export function Screen({
   title,
   subtitle,
   onBack,
   right,
   children,
   footer,
   large,
   center,
   page,
}: {
   title: ReactNode;
   subtitle?: ReactNode;
   onBack?: () => void;
   right?: ReactNode;
   children: ReactNode;
   footer?: ReactNode;
   large?: boolean;
   center?: boolean;
   // On a chat's plain background. VI: Trên nền trơn của chat.
   page?: boolean;
}) {
   const { colors } = useColors();
   const insets = useSafeAreaInsets();
   const bottom = useBottom();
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
            { backgroundColor: page ? colors.page : colors.bg, paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right },
         ]}
      >
         <View style={styles.header}>
            {onBack && <IconButton name="ChevronLeft" label={t('Back')} size={24} onPress={onBack} />}
            <View style={styles.fill}>{!below && heading}</View>
            {right}
         </View>
         {below && <View style={{ paddingHorizontal: 16, paddingBottom: 8, gap: 4 }}>{heading}</View>}
         <View style={[styles.fill, !footer && { paddingBottom: bottom }]}>{children}</View>
         {footer && <View style={{ paddingBottom: bottom, backgroundColor: page ? colors.page : colors.card }}>{footer}</View>}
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
   wide,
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
   // As tall and wide as a sheet's answers. VI: Cao và rộng như các câu trả lời trong bảng.
   wide?: boolean;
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
   const ink = variant === 'primary' ? colors.onPrimary : variant === 'destructive' ? colors.onPrimary : colors.text;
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
            wide && styles.buttonWide,
            {
               backgroundColor: fill,
               borderColor: variant === 'outline' ? colors.border : fill,
               opacity: disabled ? 0.5 : pressed ? 0.85 : 1,
               transform: [{ scale: pressed ? 0.97 : 1 }],
            },
            style,
         ]}
      >
         {busy ? <ActivityIndicator color={ink} size="small" /> : null}
         <Text style={[styles.buttonText, small && styles.buttonTextSmall, wide && styles.buttonTextWide, { color: ink }]}>{label}</Text>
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
            selected !== undefined && { flexGrow: 1, borderRadius: 8, elevation: selected ? 1 : 0 },
            { backgroundColor: selected ? colors.chosen : selected === false ? 'transparent' : colors.subtle },
         ]}
      >
         {dot && <Dot color={dot} size={7} />}
         <Text
            style={[
               styles.chipText,
               { flexShrink: 1, fontWeight: selected ? '600' : '500', color: selected === false ? colors.muted : colors.text },
            ]}
         >
            {children}
         </Text>
      </Pressable>
   );
}

// A panel that floats just above the bottom edge, as Tern's: round on every corner, a grab handle, the title in the middle with optional
// `left` and `right` actions (Reset, Done); a tap outside or Back closes it. `footer` stays in view while the
// rows scroll.
// VI: Bảng nổi ngay trên cạnh dưới như Tern: bo mọi góc, thanh nắm, tiêu đề ở giữa kèm thao tác `left` và `right` tuỳ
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
   const bottom = useBottom();
   return (
      <Overlay side="bottom" open={open} close={close}>
         {(grip) => (
            <View style={{ flexShrink: 1, marginHorizontal: 8, marginBottom: bottom + 8, paddingBottom: 12, borderRadius: 20, overflow: 'hidden', backgroundColor: colors.page }}>
               <View {...grip} style={{ paddingTop: 8 }}>
                  <View style={{ alignSelf: 'center', width: 36, height: 5, borderRadius: 3, backgroundColor: colors.border }} />
                  <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 52, paddingHorizontal: 8 }}>
                     <View style={{ minWidth: 8, flexGrow: 1, flexBasis: 0, alignItems: 'flex-start' }}>{left}</View>
                     <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 17, lineHeight: 22, fontWeight: '600', color: colors.text }}>
                        {title}
                     </Text>
                     <View style={{ minWidth: 8, flexGrow: 1, flexBasis: 0, alignItems: 'flex-end' }}>{right}</View>
                  </View>
               </View>
               <ScrollView keyboardShouldPersistTaps="handled" style={{ flexGrow: 0, flexShrink: 1 }}>
                  {children}
               </ScrollView>
               {footer}
            </View>
         )}
      </Overlay>
   );
}

// A line of a list as Orca's: who on the first line, what it asks or last said on the second, and how long ago.
// VI: Một dòng của danh sách như Orca: dòng đầu là ai, dòng sau là đang hỏi gì hoặc vừa nói gì, và cách đây bao lâu.
export function LineRow({
   lead,
   title,
   text,
   attention,
   age,
   dot,
   current,
   right,
   onPress,
}: {
   lead: ReactNode;
   title: string;
   text?: ReactNode;
   attention?: boolean;
   age?: string;
   dot?: string;
   current?: boolean;
   right?: ReactNode;
   onPress: () => void;
}) {
   const { colors } = useColors();
   return (
      <Pressable
         android_ripple={{ color: colors.border }}
         accessibilityRole="button"
         accessibilityState={{ selected: current }}
         onPress={onPress}
         style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 12,
            minHeight: 58,
            paddingVertical: 8,
            paddingHorizontal: 16,
            backgroundColor: current ? colors.subtle : undefined,
         }}
      >
         <View style={{ width: 32, alignItems: 'center' }}>{lead}</View>
         <View style={{ flex: 1 }}>
            <Text numberOfLines={1} style={{ fontSize: 16, lineHeight: 21, fontWeight: '500', color: colors.text }}>
               {title}
            </Text>
            {!!text && (
               <Text numberOfLines={1} style={{ fontSize: 14, lineHeight: 19, color: attention ? colors.attention : colors.muted }}>
                  {text}
               </Text>
            )}
         </View>
         {dot && <Dot color={dot} size={9} />}
         {!!age && <Text style={{ fontSize: 13, color: colors.muted }}>{age}</Text>}
         {right}
      </Pressable>
   );
}

// Grey rows where a list will be, until the computer answers. VI: Các dòng xám ở chỗ danh sách sẽ hiện, tới khi máy tính trả lời.
export function Skeleton({ rows = 4 }: { rows?: number }) {
   const { colors } = useColors();
   const beat = useBeat(1600, 'live');
   const bar = (width: `${number}%`) => <View style={{ width, height: 13, borderRadius: 7, backgroundColor: colors.subtle }} />;
   return (
      <Animated.View accessible accessibilityLabel={t('Loading')} style={{ opacity: beat.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 0.5, 1] }) }}>
         {Array.from({ length: rows }, (_, index) => (
            <View key={index} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 58, paddingHorizontal: 16 }}>
               <View style={{ width: 32, height: 32, borderRadius: 9, backgroundColor: colors.subtle }} />
               <View style={{ flex: 1, gap: 9 }}>
                  {bar('55%')}
                  {bar('80%')}
               </View>
            </View>
         ))}
      </Animated.View>
   );
}

// A row of a sheet. `checked` marks the current one of a choice. VI: Một dòng của bảng. `checked` đánh dấu dòng đang chọn.
export function SheetRow({
   icon,
   label,
   about,
   checked,
   ink,
   onPress,
}: {
   icon: ReactNode;
   label: string;
   about?: string;
   checked?: boolean;
   ink?: string;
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
            <Text style={{ fontSize: 16, lineHeight: 22, color: ink ?? colors.text }}>{label}</Text>
            {!!about && <Text style={{ fontSize: 13, lineHeight: 18, color: colors.muted }}>{about}</Text>}
         </View>
         {checked && <Icon name="Check" color={colors.text} />}
      </Pressable>
   );
}

// Orca's segmented tabs: a white track with the chosen one on grey. VI: Tab phân đoạn của Orca: rãnh trắng, tab đang chọn nền xám.
export function Tabs<T extends string>({ tabs, chosen, choose }: { tabs: [T, string, number][]; chosen: T; choose: (tab: T) => void }) {
   const { colors } = useColors();
   return (
      <View style={{ flexDirection: 'row', margin: 16, marginTop: 4, padding: 4, borderRadius: 12, backgroundColor: colors.subtle }}>
         {tabs.map(([key, label, count]) => (
            <Pressable
               key={key}
               accessibilityRole="tab"
               accessibilityLabel={count ? `${label}, ${count}` : label}
               accessibilityState={{ selected: key === chosen }}
               onPress={() => choose(key)}
               style={{
                  flex: 1,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                  minHeight: 44,
                  borderRadius: 12,
                  backgroundColor: key === chosen ? colors.chosen : 'transparent',
               }}
            >
               <Text style={{ fontSize: 16, fontWeight: '600', color: key === chosen ? colors.text : colors.muted }}>{label}</Text>
               <Badge count={count} />
            </Pressable>
         ))}
      </View>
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

export { AGENT_NAMES } from './places';

// "now", "5m", "2h", "3d". VI: "now", "5m", "2h", "3d".
export function ago(at?: number) {
   if (!at) return '';
   const minutes = Math.floor((Date.now() - at) / 60_000);
   if (minutes < 1) return t('now');
   if (minutes < 60) return t('{0}m', minutes);
   const hours = Math.floor(minutes / 60);
   return hours < 24 ? t('{0}h', hours) : t('{0}d', Math.floor(hours / 24));
}

export const styles = StyleSheet.create({
   fill: { flex: 1 },
   header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      minHeight: 56,
      paddingVertical: 4,
      paddingHorizontal: 8,
   },
   title: { fontSize: 17, lineHeight: 22, fontWeight: '600', letterSpacing: -0.2 },
   subtitle: { fontSize: 13, lineHeight: 18 },
   large: { fontSize: 28, lineHeight: 34, fontWeight: '600', letterSpacing: -0.6, paddingLeft: 8 },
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
   buttonWide: { minHeight: 48, borderRadius: 10, alignSelf: 'stretch' },
   buttonTextWide: { fontSize: 16, fontWeight: '600' },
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
   chipText: { fontSize: 15 },
   section: { fontSize: 13, lineHeight: 18, fontWeight: '600', paddingHorizontal: 4 },
   empty: { alignItems: 'center', justifyContent: 'center', gap: 8, padding: 32, marginTop: 40 },
   emptyTitle: { fontSize: 17, lineHeight: 22, fontWeight: '600', textAlign: 'center' },
   emptyText: { fontSize: 15, lineHeight: 20, textAlign: 'center' },
});
