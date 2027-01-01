// The phone app's building blocks, after the prototype on the UI Map (DTD-1688): a screen with its
// header, buttons in the kit's variants, chips, status dots, cards and section titles.
// VI: Các khối dựng giao diện của app điện thoại, theo prototype trên UI Map (DTD-1688): màn hình kèm thanh tiêu đề,
// VI: nút theo các kiểu của kit, chip, chấm trạng thái, thẻ và tiêu đề mục.
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ComponentProps, type ComponentRef, type ReactNode, type Ref } from 'react';
import {
   ActivityIndicator,
   Animated,
   Image,
   Keyboard,
   PanResponder,
   RefreshControl,
   ScrollView,
   StyleSheet,
   Switch,
   TextInput as NativeInput,
   useWindowDimensions,
   View,
   type StyleProp,
   type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLUMN, isColumn } from './board';
import { carry } from './carry';
import { useSpot } from './desks';
import { Falling, Gifts, Ledge } from './effects';
import { useCaret, useEmptied, useEnter } from './keyboard';
import { Covered, useBeat } from './motion';
import { Overlay, OverKeyboard, uncoveredSince } from './overlay';
import { veil } from './palette';
import { DESK, deskAt, groupOf, ranFor, routeName, whereAt, type Mood, type Row } from './places';
import { Pressable } from './press';
import { askAll, askName, back, call, closeTab, hostName, localNetworkHint, navigate, openNew, reconnect, setDrag, drop, swapTiles, toast, turnTo, useNeeds, useSide, useStore, useTablet, zoomTile, type Closing, type Route } from './store';
import { TextInput, Text } from './text';
import { BranchLine, standing } from './tab-row';
import { STATE, useColors } from './theme';
import { sizeTile } from './tiles-view';
import { t, w } from './words';

export const icons = {
   Users: require('./art/Users.png'),
   Pause: require('./art/Pause.png'),
   Info: require('./art/Info.png'),
   Clock: require('./art/Clock.png'),
   WifiOff: require('./art/WifiOff.png'),
   MessageCircle: require('./art/MessageCircle.png'),
   GitMerge: require('./art/GitMerge.png'),
   MessagesSquare: require('./art/MessagesSquare.png'),
   Reply: require('./art/Reply.png'),
   Link: require('./art/Link.png'),
   UserPlus: require('./art/UserPlus.png'),
   LogOut: require('./art/LogOut.png'),
   SquarePen: require('./art/SquarePen.png'),
   Smile: require('./art/Smile.png'),
   BellOff: require('./art/BellOff.png'),
   ArrowDown: require('./art/ArrowDown.png'),
   ArrowLeftRight: require('./art/ArrowLeftRight.png'),
   Activity: require('./art/Activity.png'),
   ArrowUp: require('./art/ArrowUp.png'),
   Bell: require('./art/Bell.png'),
   Camera: require('./art/Camera.png'),
   Check: require('./art/Check.png'),
   ChevronDown: require('./art/ChevronDown.png'),
   ChevronLeft: require('./art/ChevronLeft.png'),
   ChevronRight: require('./art/ChevronRight.png'),
   ChevronUp: require('./art/ChevronUp.png'),
   History: require('./art/History.png'),
   ChevronsRight: require('./art/ChevronsRight.png'),
   FileCheck: require('./art/FileCheck.png'),
   Circle: require('./art/Circle.png'),
   CircleAlert: require('./art/CircleAlert.png'),
   CircleCheck: require('./art/CircleCheck.png'),
   CircleDashed: require('./art/CircleDashed.png'),
   CircleDot: require('./art/CircleDot.png'),
   CircleX: require('./art/CircleX.png'),
   Folder: require('./art/Folder.png'),
   GitBranch: require('./art/GitBranch.png'),
   Image: require('./art/Image.png'),
   ExternalLink: require('./art/ExternalLink.png'),
   Globe: require('./art/Globe.png'),
   LayoutPanelLeft: require('./art/LayoutPanelLeft.png'),
   MessageSquare: require('./art/MessageSquare.png'),
   Network: require('./art/Network.png'),
   SquareKanban: require('./art/SquareKanban.png'),
   ListChecks: require('./art/ListChecks.png'),
   Monitor: require('./art/Monitor.png'),
   FileText: require('./art/FileText.png'),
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
   RefreshCw: require('./art/RefreshCw.png'),
   Ellipsis: require('./art/Ellipsis.png'),
   CircleHelp: require('./art/CircleHelp.png'),
   GitPullRequest: require('./art/GitPullRequest.png'),
   FolderGit2: require('./art/FolderGit2.png'),
   Copy: require('./art/Copy.png'),
   Pencil: require('./art/Pencil.png'),
   TextCursorInput: require('./art/TextCursorInput.png'),
   Minus: require('./art/Minus.png'),
   PanelLeft: require('./art/PanelLeft.png'),
   Keyboard: require('./art/Keyboard.png'),
   Maximize2: require('./art/Maximize2.png'),
   Minimize2: require('./art/Minimize2.png'),
   Workflow: require('./art/Workflow.png'),
   Crown: require('./art/Crown.png'),
   UserRoundSearch: require('./art/UserRoundSearch.png'),
   UserRound: require('./art/UserRound.png'),
   CodeXml: require('./art/CodeXml.png'),
   ScanEye: require('./art/ScanEye.png'),
   FlaskConical: require('./art/FlaskConical.png'),
   UserCheck: require('./art/UserCheck.png'),
   Rocket: require('./art/Rocket.png'),
   Puzzle: require('./art/Puzzle.png'),
   Database: require('./art/Database.png'),
   Languages: require('./art/Languages.png'),
   Paintbrush: require('./art/Paintbrush.png'),
   Bug: require('./art/Bug.png'),
   Wrench: require('./art/Wrench.png'),
   Send: require('./art/Send.png'),
   BookText: require('./art/BookText.png'),
   Smartphone: require('./art/Smartphone.png'),
   Tag: require('./art/Tag.png'),
   Brain: require('./art/Brain.png'),
   CircleMinus: require('./art/CircleMinus.png'),
   Timer: require('./art/Timer.png'),
   Star: require('./art/Star.png'),
   SlidersHorizontal: require('./art/SlidersHorizontal.png'),
   Undo2: require('./art/Undo2.png'),
   Redo2: require('./art/Redo2.png'),
   Play: require('./art/Play.png'),
   Trash2: require('./art/Trash2.png'),
   Lock: require('./art/Lock.png'),
   Split: require('./art/Split.png'),
   Layers: require('./art/Layers.png'),
   Eye: require('./art/Eye.png'),
   FilePen: require('./art/FilePen.png'),
   FolderSearch: require('./art/FolderSearch.png'),
   RotateCcw: require('./art/RotateCcw.png'),
   ArrowRight: require('./art/ArrowRight.png'),
   SignalLow: require('./art/SignalLow.png'),
   SignalMedium: require('./art/SignalMedium.png'),
   SignalHigh: require('./art/SignalHigh.png'),
   Repeat2: require('./art/Repeat2.png'),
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

// What a tab is, by its agent's mark or its kind. VI: Một tab là gì, theo dấu của agent hoặc theo loại của nó.
const KINDS = { git: 'GitBranch', diff: 'FileDiff', file: 'FileText', browser: 'Globe', checks: 'ListChecks', processes: 'Activity', board: 'SquareKanban', terminal: 'SquareTerminal', chat: 'MessageSquare' } as const satisfies Record<Row['kind'], IconName>;
export function KindIcon({ row: { kind, agent }, size }: { row: Pick<Row, 'kind' | 'agent'>; size?: number }) {
   const { colors } = useColors();
   if (agent) return <AgentIcon agent={agent} size={size} />;
   return <Icon name={KINDS[kind] ?? 'LayoutPanelLeft'} size={size} color={colors.text} />;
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
            borderRadius: 999,
            alignItems: 'center',
            justifyContent: 'center',
            opacity: disabled ? 0.5 : 1,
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
   const { colors } = useColors();
   if (!count) return null;
   return (
      <View
         style={{
            minWidth: 20,
            height: 20,
            paddingHorizontal: 5,
            borderRadius: 999,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: STATE.needs,
         }}
      >
         <Text style={{ color: colors.onNeeds, fontSize: 11 /* off the scale: a count in a 20 dp badge */, fontWeight: '700' }}>{count > 99 ? '99+' : count}</Text>
      </View>
   );
}

// The message box: one line at rest, and once touched the text above its row of buttons with the model and the
// permission mode (`tools`). `hold` keeps it unfolded while one of their sheets is open. The text box never moves in
// the tree, so unfolding keeps its focus.
// VI: Ô nhập: một hàng khi nghỉ, khi chạm vào thì chữ nằm trên hàng nút cùng model và chế độ quyền (`tools`).
// VI: `hold` giữ ô đang mở khi một bảng của chúng mở. Ô chữ không đổi chỗ trong cây nên khi bung vẫn giữ focus.
export function Composer({
   value,
   onChange,
   send,
   stop,
   attach,
   attachLabel = t('Add images or a saved message'),
   images,
   ready = !!value.trim(),
   placeholder,
   suggestion,
   caret,
   moveCaret,
   above,
   tools,
   hold,
   row,
   label = t('Message'),
   off,
   wake,
   most,
}: {
   value: string;
   onChange: (value: string) => void;
   send: () => void;
   stop?: () => void;
   attach?: () => void;
   attachLabel?: string;
   images?: ReactNode;
   ready?: boolean;
   placeholder: string;
   // Shown in place of the placeholder in an empty box, with a » to write it there and edit it.
   // VI: Hiện thay placeholder khi ô trống, kèm nút » để đưa nó vào ô và sửa.
   suggestion?: string;
   // Where the caret is, for @ and / suggestions, and where to put it after one is picked; `above` holds them.
   // VI: Vị trí con trỏ, cho gợi ý @ và /, và nơi đặt con trỏ sau khi chọn một gợi ý; `above` chứa các gợi ý.
   caret?: (at: number) => void;
   moveCaret?: number;
   above?: ReactNode;
   tools?: ReactNode;
   hold?: boolean;
   // The words always stand beside the button, as in a room, which needs its height; `label` names the box and `off` takes no words.
   // VI: Chữ luôn nằm cạnh nút, như trong phòng vốn cần chiều cao; `label` là tên của ô và `off` là không nhận chữ.
   row?: boolean;
   label?: string;
   off?: boolean;
   // Each new count puts the caret in the box, as when a reply is chosen. VI: Mỗi lần số này tăng thì đưa con trỏ vào ô, ví dụ khi chọn trả lời.
   wake?: number;
   // The most letters that are taken. VI: Số chữ tối đa được nhận.
   most?: number;
}) {
   const { colors, frost, seasonal } = useColors();
   const box = useRef<ComponentRef<typeof NativeInput>>(null);
   const { hard, focused, box: keys } = useEnter(send);
   // A keyboard put away with nothing written folds the box. Beside a real one it comes and goes by itself. VI: Cất bàn phím khi chưa viết gì thì ô gọn lại. Khi có bàn phím thật, nó tự hiện tự ẩn.
   useEffect(() => {
      if (hard) return;
      const hidden = Keyboard.addListener('keyboardDidHide', () => box.current?.blur());
      return () => hidden.remove();
   }, [hard]);
   useEffect(() => {
      if (wake) box.current?.focus();
   }, [wake]);
   const active = useContext(InTile)?.active;
   const top = useTop();
   // With a real keyboard the chosen tile is typed in at once. VI: Có bàn phím thật thì gõ được ngay vào ô đang chọn.
   useCaret(box, hard && !!active && top);
   const { emptied, heard } = useEmptied();
   // On its side everything is on one row: the words beside the buttons, as wide as those are.
   // VI: Khi nằm ngang mọi thứ trên một hàng: chữ nằm cạnh các nút, chừa đúng bề rộng của chúng.
   const side = useSide();
   const isRow = side || !!row;
   const [buttons, setButtons] = useState(0);
   const open = focused || hold || !!value || !!images;
   const beside = (count: number) => (open ? 8 : count * 44 + 4);
   const guess = !value && !images ? suggestion : undefined;
   return (
      <View
         style={{
            backgroundColor: frost ? veil(colors.card, frost.glassOpacity) : colors.card,
            borderRadius: 16,
            borderWidth: 1,
            borderColor: row && focused ? colors.link : colors.border,
            padding: 4,
            marginTop: frost ? 8 : seasonal?.gifts && !above ? 22 : 0,
         }}
      >
         {frost && <Ledge frost={frost} outline={colors.border} />}
         {!!seasonal?.gifts && !above && <Gifts />}
         {above}
         {images}
         <View style={isRow ? { marginLeft: row && attach ? 48 : 8, marginRight: buttons + 8 } : { marginLeft: beside(attach ? 1 : 0), marginRight: beside(guess ? 2 : 1), marginBottom: open ? 46 : 0 }}>
            <TextInput
               prose
               ref={box}
               accessibilityLabel={label}
               editable={!off}
               accessibilityHint={guess ?? placeholder}
               multiline
               maxLength={most}
               value={value}
               onChangeText={(words) => heard(words) || onChange(words)}
               {...keys}
               onSelectionChange={caret && ((event) => caret(event.nativeEvent.selection.end))}
               selection={moveCaret === undefined ? undefined : { start: moveCaret, end: moveCaret }}
               style={{ minHeight: 44, maxHeight: side ? 88 : row ? 120 : 140, paddingVertical: 10, paddingHorizontal: 4, fontSize: 16, lineHeight: 22, color: colors.text }}
            />
            {/* The box's own placeholder breaks into a second line that is cut in half when the text is large. VI: Placeholder của chính ô nhập xuống dòng thứ hai và bị cắt đôi khi chữ to. */}
            {!value && (
               <Text prose accessible={false} importantForAccessibility="no" pointerEvents="none" numberOfLines={1} style={{ position: 'absolute', left: 4, right: 4, top: 10, fontSize: 16, lineHeight: 22, color: colors.muted }}>
                  {guess ?? placeholder}
               </Text>
            )}
         </View>
         {!!attach && row && <View style={{ position: 'absolute', left: 4, bottom: 4 }}><IconButton name="Plus" label={attachLabel} onPress={attach} /></View>}
         <View pointerEvents="box-none" onLayout={({ nativeEvent }) => setButtons(nativeEvent.layout.width)} style={{ position: 'absolute', left: isRow ? undefined : 4, maxWidth: isRow ? '65%' : undefined, right: 4, bottom: 4, flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            {!!attach && !row && <IconButton name="Plus" label={attachLabel} onPress={attach} />}
            <View pointerEvents="box-none" style={isRow ? { flexShrink: 1 } : { flex: 1 }}>
               {(open || isRow) && tools}
            </View>
            {!!guess && <IconButton name="ChevronsRight" label={t('Use suggestion: {0}', guess)} onPress={() => onChange(guess)} />}
            {stop && <IconButton name="Square" label={t('Stop')} round size={16} onPress={stop} />}
            {(!stop || open || isRow) && (
               <IconButton name="ArrowUp" label={stop ? t('Add to queue') : t('Send')} primary={ready} round disabled={!ready} onPress={() => (focused ? emptied(send) : send())} />
            )}
         </View>
      </View>
   );
}

// A box of a card that asks. With a real keyboard Enter answers with the words in it, `send`, and Shift+Enter begins a line; with the one on the
// screen it does what its `submitBehavior` says. The words are kept here as well: Enter may come before the last letters are drawn.
// VI: Ô nhập trên thẻ hỏi. Có bàn phím thật thì Enter trả lời bằng chữ trong ô, `send`, còn Shift+Enter xuống dòng; với bàn phím ảo thì theo
// VI: `submitBehavior`. Chữ cũng được giữ ở đây: Enter có thể tới trước khi các chữ cuối được vẽ.
export function AnswerInput({ send, value = '', onChangeText, onFocus, onBlur, submitBehavior, ...box }: ComponentProps<typeof TextInput> & { send: (words: string) => void }) {
   const words = useRef(value);
   useEffect(() => void (words.current = value), [value]);
   const { hard, box: keys } = useEnter(() => send(words.current));
   return (
      <TextInput
         {...box}
         {...keys}
         onFocus={(event) => {
            keys.onFocus();
            onFocus?.(event);
         }}
         onBlur={(event) => {
            keys.onBlur();
            onBlur?.(event);
         }}
         value={value}
         submitBehavior={hard && box.multiline ? 'newline' : submitBehavior}
         onChangeText={(now) => {
            words.current = now;
            onChangeText?.(now);
         }}
      />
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

// A section title with its count beside it in a lighter tone; `right` holds its buttons.
// VI: Tiêu đề mục kèm số đếm màu nhạt hơn bên cạnh; `right` chứa các nút của nó.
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
         {!!value && <Text style={{ fontSize: 14, color: colors.muted }}>{value}</Text>}
         <Icon name="ChevronRight" size={18} color={colors.muted} />
      </Pressable>
   );
}

// A bar of how much is used, green until it nears the end. VI: Thanh mức đã dùng, màu xanh tới khi gần hết.
export function Meter({ percent }: { percent: number }) {
   const { colors } = useColors();
   const used = Math.max(0, Math.min(100, percent));
   return (
      <View style={{ flex: 1, height: 8, borderRadius: 999, backgroundColor: colors.subtle, overflow: 'hidden' }}>
         <View
            style={{
               width: `${used}%`,
               height: 8,
               borderRadius: 999,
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

// A search box with its words and a button that clears them. VI: Ô tìm kiếm với chữ đang gõ và nút xoá chữ.
export function SearchField({ label, value, change, box, enter }: { label: string; value: string; change: (words: string) => void; box?: Ref<ComponentRef<typeof NativeInput>>; enter?: () => void }) {
   const { colors } = useColors();
   return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 46, paddingLeft: 14, borderRadius: 999, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card }}>
         <Icon name="Search" size={18} color={colors.muted} />
         <TextInput
            ref={box}
            onSubmitEditing={enter}
            accessibilityLabel={label}
            value={value}
            onChangeText={change}
            placeholder={label}
            placeholderTextColor={colors.muted}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            style={{ flex: 1, paddingRight: 14, paddingVertical: 6, fontSize: 16, color: colors.text }}
         />
         {!!value && <IconButton name="X" size={18} quiet label={t('Clear the search')} onPress={() => change('')} />}
      </View>
   );
}

// Whether the keyboard is on screen. With a real keyboard attached, Android says it is shown but with no height.
// VI: Bàn phím có đang hiện trên màn hình không. Khi gắn bàn phím rời, Android báo là có hiện nhưng không có chiều cao.
export function useTyping() {
   const [typing, setTyping] = useState(false);
   useEffect(() => {
      const on = [Keyboard.addListener('keyboardDidShow', ({ endCoordinates }) => setTyping(endCoordinates.height > 0)), Keyboard.addListener('keyboardDidHide', () => setTyping(false))];
      return () => on.forEach((one) => one.remove());
   }, []);
   return typing;
}

// The room the system's bottom bar needs; none while the keyboard covers it. VI: Khoảng cho thanh dưới của hệ thống; bằng không khi bàn phím che nó.
export function useBottom() {
   const { bottom } = useSafeAreaInsets();
   return useTyping() ? 0 : bottom;
}

// The screen a page is drawn in, and the one under it when it is not a tab. VI: Màn mà một trang được vẽ trong đó, và màn nằm dưới khi trang không phải là tab.
// `beside` when what it was opened from stands next to it, so there is nothing to go back to. VI: `beside` khi trang đã mở nó đứng ngay bên cạnh, nên không có gì để quay về.
export const Here = createContext<{ route: Route; below?: Route; beside?: boolean }>({ route: { name: 'pair' } });
// The tile of a tablet a page is drawn in; none on a phone. `page` when its page takes the room of all tiles.
// VI: Ô của máy tính bảng mà một trang được vẽ trong đó; điện thoại thì không có. `page` khi trang của nó dùng chỗ của mọi ô.
export const InTile = createContext<{ index: number; count: number; zoomed: boolean; page: boolean; active: boolean; tight: 0 | 1 | 2 } | undefined>(undefined);
// Whether the page lies on top of the pages of its tile. VI: Trang có nằm trên cùng trong các trang của ô chứa nó không.
export function useTop() {
   const { route } = useContext(Here);
   return useStore((state) => state.board.panes.some(({ stack }) => stack[stack.length - 1] === route));
}
// What was opened from this page and stands beside it, for the list to mark. VI: Những gì được mở từ trang này và đang đứng cạnh nó, để danh sách đánh dấu.
export function useOpened(): Route[] {
   const { route } = useContext(Here);
   const isCovered = useContext(Covered);
   const stack = useStore((state) => state.board.panes.find((pane) => pane.stack.includes(route))?.stack);
   return isCovered || !stack ? [] : stack.slice(stack.indexOf(route) + 1);
}
// For the view that holds a request and its answers: it takes every touch that begins within CALM_MS of the request, `id`, coming
// into view, so a second tap, or one meant for what was there before, answers nothing. It comes into view when it arrives, when
// its screen comes to the front, when a panel closes, and with the app. The count begins at the next frame, since
// touches made while it was being drawn are only heard then. The clock is the one that only runs forward: with the time of day, a
// clock set back would leave the answers dead.
// VI: Dành cho view chứa yêu cầu và các câu trả lời: nó giữ lại mọi cú chạm bắt đầu trong vòng CALM_MS kể từ khi yêu cầu `id` hiện ra,
// VI: để cú chạm thứ hai, hoặc cú chạm nhắm vào thứ nằm đó trước, không trả lời gì. Yêu cầu hiện ra khi nó tới, khi màn của nó
// VI: lên phía trước, khi một bảng đóng, và khi app hiện lại. Tính từ khung hình kế tiếp, vì các cú chạm trong lúc
// VI: đang vẽ tới lúc đó mới được nghe thấy. Dùng đồng hồ chỉ chạy tới: nếu dùng giờ trong ngày thì khi giờ máy bị lùi, các nút trả lời
// VI: sẽ không bấm được.
const CALM_MS = 700;
export function useCalm(id?: string) {
   const front = useTop();
   const since = useRef(Infinity);
   useLayoutEffect(() => {
      since.current = Infinity;
      const frame = requestAnimationFrame(() => (since.current = performance.now()));
      return () => cancelAnimationFrame(frame);
   }, [id, front]);
   return { onStartShouldSetResponderCapture: () => performance.now() - Math.max(since.current, uncoveredSince()) < CALM_MS };
}

const viewOf = (route?: Route) => (route && 'hostId' in route ? route.hostId : '');

export type MenuItem = { icon: IconName; label: string; about?: string; ink?: string; onPress: () => void };

// A screen and its bar. A tab has the way back to the desk, or to the chat a worker works for, its name over its place, what needs you and
// its ⋯, and under the bar the tiles beside it by name; a tap on the name goes back too. Any other page has Back, its name, and its
// own buttons (`right`). With the first screen beside it (`wide`) there is nothing to go back to under a tab.
// VI: Một màn và thanh trên của nó. Tab có đường về bàn, hoặc về chat mà worker làm việc cho, tên nằm trên nơi của nó, việc cần bạn và nút ⋯,
// VI: và dưới thanh là tên các ô bên cạnh; chạm vào tên cũng quay về. Trang khác có Back, tên, và các nút riêng (`right`). Khi màn
// VI: đầu tiên nằm ngay bên cạnh (`wide`) thì dưới tab không còn gì để quay về.
export function Screen({
   title: given,
   lead,
   subtitle,
   right,
   menu = [],
   children,
   footer,
   page,
}: {
   // In place of the name the route has. VI: Thay cho tên mà route có sẵn.
   title?: string;
   lead?: ReactNode;
   subtitle?: ReactNode;
   right?: ReactNode;
   menu?: MenuItem[];
   children: ReactNode;
   footer?: ReactNode;
   // On a chat's plain background. VI: Trên nền trơn của chat.
   page?: boolean;
}) {
   const { colors, fall } = useColors();
   const insets = useSafeAreaInsets();
   const bottom = useBottom();
   const { route, below, beside } = useContext(Here);
   // Only the page in front: those under it stay drawn, unseen. VI: Chỉ trang ở trên cùng: các trang bên dưới vẫn được vẽ mà không ai thấy.
   const front = useTop();
   const tile = useContext(InTile);
   const grip = useGrip(tile?.index ?? 0);
   const view = useStore((state) => state.homes[viewOf(route)]);
   const under = useStore((state) => state.homes[viewOf(below)]);
   const spot = useSpot(route);
   // On its side the tabs stand in the header, which makes way for the keyboard. It is only folded: a sheet opened from it, with the box
   // that is typed in, goes on. VI: Khi nằm ngang, các tab đứng trong đầu trang, và đầu trang nhường chỗ cho bàn phím. Nó chỉ gập lại: bảng mở
   // VI: từ nó, cùng ô đang gõ, vẫn còn.
   const side = useSide();
   const isFolded = useTyping() && side;
   const { title: named, place } = routeName(route, view);
   const title = given ?? named;
   const worksFor = spot?.lead && spot.row.of;
   const about = subtitle ?? (worksFor ? t('Worker of {0}', worksFor) : place);
   const state = spot && groupOf(spot.row.state);
   const isTab = !!spot || route.name === 'session' || route.name === 'terminal';
   const tablet = useTablet();
   const toDesk = below?.name === 'home';
   const inTile = !!tile && !tile.page;
   const moves = inTile && tile.count > 1 && !tile.zoomed;
   // A chat's branch is a button of its own (chat-move.tsx), so the name around it is no button and does not swallow it for a screen reader.
   // VI: Nhánh của chat là một nút riêng (chat-move.tsx), nên phần tên bao quanh không phải nút và không nuốt mất nút đó với trình đọc màn hình.
   const hasButton = typeof subtitle === 'object' && !!subtitle && isTab;
   const branch = inTile && isTab ? whereAt(view, spot?.row.tree ?? ('worktreeId' in route ? route.worktreeId : undefined))?.branch : undefined;
   const name = (
      <>
         {lead ?? (spot && <KindIcon row={spot.row} size={inTile ? 18 : 22} />)}
         <View style={inTile ? { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 } : styles.fill}>
            <Text numberOfLines={1} style={[styles.title, inTile && { flexShrink: 1, fontSize: 14, lineHeight: 20 }, { color: colors.text }]}>
               {title}
            </Text>
            {/* The bar over the tiles names the place, so a tile says only how its tab stands. VI: Thanh phía trên các ô đã nêu nơi chốn, nên ô chỉ nói tab của nó ra sao. */}
            {inTile && isTab ? !!spot && !(tile.tight && state === 'idle' && spot.row.state !== 'ended') && !!standing(spot.row) && <Text numberOfLines={1} style={{ flexShrink: 100, fontSize: 13, lineHeight: 18, color: { waiting: colors.attention, working: colors.caution, failed: colors.error, done: colors.added, idle: colors.muted }[state!] }}>{worksFor ? t('Worker of {0}', worksFor) : standing(spot.row)}</Text> : !!about && (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                       {state && state !== 'idle' && <Dot color={stateColor(spot.row.state)} live={state === 'working'} />}
                       {typeof about === 'string' ? (
                          <Text numberOfLines={1} style={[styles.subtitle, { flexShrink: 1, color: colors.muted }]}>
                             {about}
                          </Text>
                       ) : (
                          about
                       )}
                    </View>
                 )}
            {/* The branch gives way before the name does. In a narrow tile its button is an icon (chat-move.tsx), and one that is no button goes. VI: Nhãn nhánh co lại trước, tên giữ chỗ. Ở ô hẹp, nút nhánh chỉ còn icon (chat-move.tsx), còn nhãn không phải nút thì bỏ. */}
            {inTile && (!!subtitle || (!!branch && tile.tight < 2)) && <View style={{ flexShrink: tile.tight < 2 ? 100 : 0, minWidth: tile.tight < 2 ? 76 : undefined }}>{subtitle ?? <BranchLine branch={branch} />}</View>}
         </View>
      </>
   );
   const strip = !!spot && spot.among.length > 1 && !tile && <TabStrip among={spot.among} current={spot.row} side={side} />;
   const nameStyle = { flexGrow: side && strip ? 0 : 1, flexShrink: 1, flexBasis: side && strip ? 'auto' : 0, maxWidth: side && strip ? 230 : undefined, flexDirection: 'row', alignItems: 'center', gap: inTile ? 8 : 10, minHeight: inTile ? 40 : 48, paddingHorizontal: 8, borderRadius: 12 } as const;
   return (
      <OverKeyboard
         // The tile itself makes room for the keyboard. VI: Chính ô đó nhường chỗ cho bàn phím.
         enabled={!tile}
         style={[
            styles.fill,
            { backgroundColor: page ? colors.page : colors.bg, paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right },
         ]}
      >
         {fall && front && !tile && <Falling fall={fall} />}
         <View style={[styles.fill, tablet && isColumn(route) && { width: '100%', maxWidth: COLUMN, alignSelf: 'center' }]}>
            <View style={[styles.header, side && styles.headerSide, inTile && styles.headerTile, isFolded && styles.folded]} importantForAccessibility={isFolded ? 'no-hide-descendants' : 'auto'}>
               {below && !beside && !(inTile && toDesk) && (
                  <IconButton
                     name={toDesk && isTab ? 'LayoutPanelLeft' : 'ChevronLeft'}
                     size={toDesk && isTab ? 22 : 24}
                     label={toDesk ? t('Back to the desk') : t('Back to {0}', routeName(below, under).title)}
                     onPress={back}
                  />
               )}
               {below && isTab && !tile && !hasButton ? (
                  <Pressable accessibilityRole="button" accessibilityLabel={typeof about === 'string' ? `${title}, ${about}` : title} accessibilityHint={t('Goes back')} onPress={back} style={({ pressed }) => [nameStyle, pressed && { backgroundColor: colors.subtle }]}>
                     {name}
                  </Pressable>
               ) : (
                  <View {...(moves ? grip : undefined)} accessibilityRole="header" accessible={!hasButton} style={nameStyle}>
                     {name}
                  </View>
               )}
               {side && strip}
               {right}
               {isTab && (
                  <>
                     {!tile && <NeedsButton />}
                     <TabMenu route={route} title={title} menu={menu} />
                  </>
               )}
               {inTile && tile.count > 1 && <IconButton name={tile.zoomed ? 'Minimize2' : 'Maximize2'} size={16} label={tile.zoomed ? t('Show all tiles') : t('Enlarge this tile')} onPress={() => zoomTile()} />}
            </View>
            {!side && strip}
            <View style={[styles.fill, !footer && { paddingBottom: bottom }]}>{children}</View>
            {footer && <View style={{ paddingBottom: bottom, backgroundColor: page ? (fall ? undefined : colors.page) : colors.card }}>{footer}</View>}
         </View>
      </OverKeyboard>
   );
}

// The name of a tile carries it over another one, whose place it takes. VI: Tên của một ô mang nó sang ô khác để đổi chỗ.
function useGrip(index: number) {
   const now = useRef(index);
   now.current = index;
   const title = useRef('');
   const { route } = useContext(Here);
   title.current = routeName(route, useStore((state) => state.homes[viewOf(route)])).title;
   const [pan] = useState(() =>
      PanResponder.create({
         onMoveShouldSetPanResponder: (_, { dx, dy }) => Math.hypot(dx, dy) > 8,
         onPanResponderTerminationRequest: () => false,
         onPanResponderGrant: (_, { moveX, moveY }) => {
            setDrag({ title: title.current, tile: now.current });
            carry(moveX, moveY);
         },
         onPanResponderMove: (_, { moveX, moveY }) => carry(moveX, moveY),
         onPanResponderRelease: drop,
         onPanResponderTerminate: () => setDrag(),
      })
   );
   return pan.panHandlers;
}

// The tiles beside the one on screen, by name and how each stands; a tap goes there. It begins at the tile on screen.
// VI: Các ô bên cạnh ô đang xem, kèm tên và trạng thái; chạm để sang ô đó. Dải bắt đầu ở ô đang xem.
function TabStrip({ among, current, side }: { among: Row[]; current: Row; side: boolean }) {
   const { colors } = useColors();
   const strip = useRef<ComponentRef<typeof ScrollView>>(null);
   const at = among.indexOf(current);
   return (
      <ScrollView ref={strip} horizontal showsHorizontalScrollIndicator={false} style={side ? { flex: 1 } : { flexGrow: 0, marginBottom: 4 }} contentContainerStyle={{ gap: 6, paddingHorizontal: side ? 6 : 12 }}>
         {among.map((row, index) => {
            const here = index === at;
            const group = groupOf(row.state);
            return (
               <Pressable
                  key={row.key}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: here }}
                  accessibilityLabel={[row.title, group !== 'idle' && standing(row)].filter(Boolean).join(', ')}
                  disabled={here}
                  hitSlop={{ top: 4, bottom: 4 }}
                  onLayout={here ? ({ nativeEvent }) => strip.current?.scrollTo({ x: nativeEvent.layout.x - 48, animated: false }) : undefined}
                  onPress={() => turnTo(row.route, index > at ? 1 : -1)}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 7, minHeight: 36, maxWidth: 200, paddingHorizontal: 11, borderRadius: 12, borderWidth: 1, borderColor: here ? colors.muted : 'transparent', backgroundColor: here ? colors.card : colors.subtle }}
               >
                  <KindIcon row={row} size={15} />
                  <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 13, lineHeight: 18, fontWeight: here ? '600' : '400', color: here ? colors.text : colors.muted }}>
                     {row.title}
                  </Text>
                  {group !== 'idle' && <Dot color={stateColor(row.state)} size={7} live={group === 'working'} />}
               </Pressable>
            );
         })}
      </ScrollView>
   );
}

// The bell opens the list of what needs you. VI: Chuông mở danh sách những việc cần bạn.
export function NeedsButton() {
   const needs = useNeeds();
   return (
      <IconButton
         name="Bell"
         label={needs.length ? t('Needs you, {0}', needs.length) : t('Needs you')}
         count={needs.length}
         onPress={askAll}
      />
   );
}

// What a card or a screen closes on the computer, or nothing: a file may hold changes nobody saved, so only chats and terminals close from here.
// VI: Thứ mà một thẻ hay một màn đóng trên máy tính, hoặc không gì cả: file có thể có thay đổi chưa ai lưu, nên chỉ chat và terminal đóng được từ đây.
export const closingOf = (hostId: string, { kind, tree, tab, title, state }: Row): Closing | undefined =>
   tree && tab && (kind === 'chat' || kind === 'terminal') ? { hostId, tree, tab, title, busy: isBusy(state) } : undefined;

// The ⋯ of a tab: what its page offers (`menu`), its project, and its place on the computer.
// VI: Nút ⋯ của tab: những gì trang đưa ra (`menu`), dự án của nó, và chỗ của nó trên máy tính.
function TabMenu({ route, title, menu }: { route: Route; title: string; menu: MenuItem[] }) {
   const { colors } = useColors();
   const hostId = viewOf(route);
   const spot = useSpot(route);
   const view = useStore((state) => state.homes[hostId]);
   const [more, setMore] = useState(false);
   const tile = useContext(InTile);
   const worktreeId = spot?.row.tree ?? ('worktreeId' in route ? route.worktreeId : undefined);
   const hasFiles = !!worktreeId && worktreeId !== DESK;
   const closing = spot && closingOf(hostId, spot.row);
   const front = () =>
      call(hostId, 'mobile.front', spot!.row.tree, spot!.row.tab!.id).then(
         () => toast(t('It is in front on the computer.')),
         (cause: Error) => toast(cause.message)
      );
   const items: MenuItem[] = [
      ...menu,
      ...(spot && view?.desks ? [{ icon: 'Monitor' as const, label: t('Bring to the front on the computer'), onPress: () => void front() }] : []),
      ...(hasFiles && view?.changes && route.name !== 'changes' ? [{ icon: 'GitBranch' as const, label: t('Changes and commits'), onPress: () => navigate({ name: 'changes', hostId, worktreeId, chatId: spot?.row.chatId }) }] : []),
      ...(hasFiles && view?.tasks ? [{ icon: 'SquareKanban' as const, label: t('Tasks of the project'), onPress: () => navigate({ name: 'tasks', hostId, worktreeId }) }] : []),
      ...(hasFiles ? [{ icon: 'Folder' as const, label: t('Project files'), onPress: () => navigate({ name: 'files', hostId, worktreeId }) }] : []),
      { icon: 'Plus', label: t('Open new on this desk'), onPress: () => (view?.projects ? navigate({ name: 'new', hostId, desk: spot?.desk.id ?? deskAt(view, worktreeId ?? DESK), tree: worktreeId }) : openNew(worktreeId)) },
      ...(closing && view?.renames ? [{ icon: 'Pencil' as const, label: t('Rename'), onPress: () => askName(closing) }] : []),
      // What dragging does, for who cannot drag. VI: Những gì thao tác kéo làm được, cho người không kéo được.
      ...(tile && !tile.zoomed && tile.count > 1
         ? [
              { icon: 'ArrowLeftRight' as const, label: t('Swap with the next tile'), onPress: () => swapTiles(tile.index, (tile.index + 1) % tile.count) },
              { icon: 'Maximize2' as const, label: t('Larger tile'), onPress: () => sizeTile(tile.index, true) },
              { icon: 'Minimize2' as const, label: t('Smaller tile'), onPress: () => sizeTile(tile.index, false) },
           ]
         : []),
      ...(closing ? [{ icon: 'X' as const, label: t('Close on the computer'), ink: colors.error, onPress: () => closeTab(closing) }] : []),
   ];
   return (
      <>
         <IconButton name="Ellipsis" label={t('More for {0}', title)} onPress={() => setMore(true)} />
         <Sheet title={title} open={more} close={() => setMore(false)}>
            {items.map(({ icon, label, about, ink, onPress }) => (
               <SheetRow
                  key={label}
                  icon={<Icon name={icon} color={ink ?? colors.text} />}
                  label={label}
                  about={about}
                  ink={ink}
                  onPress={() => {
                     setMore(false);
                     onPress();
                  }}
               />
            ))}
         </Sheet>
      </>
   );
}
// A tab with something running in it, which closing would stop. VI: Tab đang có thứ chạy bên trong, đóng lại thì nó dừng.
export const isBusy = (status: string) => ['running', 'working', 'waiting', 'starting'].includes(status);

// Says that the computer cannot be reached, above everything that needs it; a tap tries again at once.
// VI: Báo không tới được máy tính, nằm trên mọi phần cần đến máy; bấm vào thì thử lại ngay.
export function Connection({ hostId }: { hostId: string }) {
   const { colors } = useColors();
   const status = useStore((state) => state.status[hostId]);
   const host = useStore((state) => state.hosts.find(({ id }) => id === hostId));
   const noNetwork = useStore((state) => state.noNetwork);
   const known = useStore((state) => !!state.homes[hostId]);
   if (status === 'online') return null;
   const isLost = status !== 'refused' && !noNetwork && !known;
   return (
      <Pressable
         android_ripple={{ color: colors.border }}
         accessibilityRole="button"
         accessibilityLiveRegion="polite"
         onPress={() => reconnect(hostId)}
         style={{ marginHorizontal: 16, marginBottom: 8, paddingHorizontal: 14, paddingVertical: 12, borderRadius: 12, backgroundColor: colors.subtle, overflow: 'hidden' }}
      >
         <Text style={{ color: colors.text, fontSize: 14, lineHeight: 19 }}>
            {status === 'refused'
               ? t('This computer revoked access. Pair it again.')
               : noNetwork
                 ? t('This phone has no network. Turn on Wi-Fi or mobile data, and it connects again by itself.')
                 : isLost
                   ? t('{0} is offline.', hostName(host)) + (host?.lastSeen ? ' ' + lastSeen(host.lastSeen) + '.' : '')
                   : t('Computer offline. Reconnecting automatically. Tap to retry now.')}
         </Text>
         {isLost && <Text style={{ marginTop: 6, color: colors.muted, fontSize: 14, lineHeight: 20 }}>{t('Check that it is awake, and that this phone is on the same network or both are on Tailscale. It connects again by itself. Tap to retry now.')}{localNetworkHint()}</Text>}
      </Pressable>
   );
}

type Variant = 'primary' | 'outline' | 'ghost' | 'destructive' | 'secondary';
export function Button({
   label,
   accessibilityLabel,
   onPress,
   icon,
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
   icon?: IconName;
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
   const ink = variant === 'primary' ? colors.onPrimary : variant === 'destructive' ? colors.onDestructive : colors.text;
   return (
      <Pressable
         accessibilityRole={radio ? 'radio' : 'button'}
         accessibilityLabel={accessibilityLabel ?? label}
         accessibilityState={{ [radio ? 'checked' : 'selected']: selected, disabled: !!(disabled || busy) }}
         disabled={disabled || busy}
         // Android fades the words and the fill apart without this, and the words of an off button can hardly be read. VI: Thiếu dòng này thì Android làm mờ chữ và nền riêng
         // VI: rẽ, và chữ trên nút đang tắt rất khó đọc.
         needsOffscreenAlphaCompositing={!!disabled}
         onPress={onPress}
         style={({ pressed }) => [
            styles.button,
            small && styles.buttonSmall,
            wide && styles.buttonWide,
            {
               backgroundColor: fill,
               borderColor: variant === 'outline' ? colors.border : fill,
               opacity: disabled ? 0.5 : pressed ? 0.85 : 1,
            },
            style,
         ]}
      >
         {busy ? <ActivityIndicator color={ink} size="small" /> : icon ? <Icon name={icon} size={18} color={ink} /> : null}
         <Text style={[styles.buttonText, small && styles.buttonTextSmall, wide && styles.buttonTextWide, { color: ink }]}>{label}</Text>
      </Pressable>
   );
}

// `live` breathes while something runs. VI: `live` thì chấm nhịp thở trong lúc có thứ đang chạy.
export function Dot({ color, size = 8, live = false }: { color: string; size?: number; live?: boolean }) {
   const beat = useBeat(1600, live);
   return <Animated.View style={{ width: size, height: size, borderRadius: size, backgroundColor: color, opacity: beat.interpolate(BREATH) }} />;
}
const BREATH = { inputRange: [0, 0.5, 1], outputRange: [1, 0.35, 1] };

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
// rows scroll. Rows taller than LONG of the screen make it a long panel with two heights (overlay.tsx); one with a footer, or
// `whole`, shows all it can at once, so its buttons are not left under the edge.
// VI: Bảng nổi ngay trên cạnh dưới như Tern: bo mọi góc, thanh nắm, tiêu đề ở giữa kèm thao tác `left` và `right` tuỳ
// VI: chọn (Reset, Done); bấm ra ngoài hoặc nút Back thì đóng. `footer` luôn thấy được khi các dòng cuộn. Các dòng cao hơn
// VI: LONG của màn hình thì thành bảng dài có hai nấc (overlay.tsx); bảng có footer, hoặc `whole`, hiện hết mức ngay để nút
// VI: của nó không nằm dưới mép màn hình.
const LONG = 0.6;
export function Sheet({
   title,
   open,
   close,
   footer,
   left,
   right,
   whole,
   stick,
   above,
   children,
}: {
   title: string;
   open: boolean;
   close: () => void;
   footer?: ReactNode;
   left?: ReactNode;
   right?: ReactNode;
   whole?: boolean;
   // Shows the end whenever more is added, as a talk does. VI: Luôn hiện phần cuối khi có thêm nội dung, như một cuộc nói chuyện.
   stick?: boolean;
   // What the sheet is about, over it on the dark (`true`); a sheet that has no room for it there has it as its first part.
   // VI: Thứ mà bảng nói về, nằm trên bảng ở nền tối (`true`); bảng không còn chỗ ở đó thì đặt nó làm phần đầu của mình.
   above?: (dark: boolean) => ReactNode;
   children: ReactNode;
}) {
   const { colors } = useColors();
   const bottom = useBottom();
   const { height } = useWindowDimensions();
   const [content, setContent] = useState(0);
   const long = !whole && !footer && content > LONG * height;
   const list = useRef<ComponentRef<typeof ScrollView>>(null);
   // The keyboard takes room from the list, and Android leaves the field that is typed in under the edge: it is brought into view.
   // VI: Bàn phím lấy bớt chỗ của danh sách, và Android để ô đang gõ nằm dưới mép: đưa ô đó vào chỗ thấy được.
   const showField = (room: number) => {
      const inner = list.current?.getInnerViewRef();
      if (inner) NativeInput.State.currentlyFocusedInput()?.measureLayout(inner, (_, y, __, tall) => list.current?.scrollTo({ y: Math.max(0, y + tall + 12 - room) }), () => {});
   };
   // A frame later: until then the list still has its old sizes. VI: Chậm một khung hình: trước đó danh sách vẫn mang kích thước cũ.
   const toEnd = () => void requestAnimationFrame(() => list.current?.scrollToEnd({ animated: false }));
   return (
      <Overlay open={open} close={close} long={long}>
         {({ grip, hidden, turn, tall }) => (<>
            {!long && above && <Pressable accessible={false} importantForAccessibility="no" onPress={close}>{above(true)}</Pressable>}
            <View style={{ flexGrow: long ? 1 : 0, flexShrink: 1, marginHorizontal: 8, marginBottom: bottom + 8, paddingBottom: 12, borderRadius: 16, overflow: 'hidden', backgroundColor: colors.page }}>
               <View {...grip} style={{ paddingTop: 8 }}>
                  <Pressable
                     accessible={!!turn}
                     accessibilityRole="button"
                     accessibilityLabel={tall ? t('Lower this panel') : t('Raise this panel')}
                     disabled={!turn}
                     hitSlop={{ top: 8, bottom: 12, left: 60, right: 60 }}
                     onPress={turn}
                     style={{ alignSelf: 'center', width: 36, height: 5, borderRadius: 999, backgroundColor: colors.border }}
                  />
                  <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 52, paddingHorizontal: 8 }}>
                     <View style={{ minWidth: 8, flexGrow: 1, flexBasis: 0, alignItems: 'flex-start' }}>{left}</View>
                     <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 17, lineHeight: 22, fontWeight: '600', color: colors.text }}>
                        {title}
                     </Text>
                     <View style={{ minWidth: 8, flexGrow: 1, flexBasis: 0, alignItems: 'flex-end' }}>{right}</View>
                  </View>
               </View>
               <ScrollView ref={list} onContentSizeChange={() => stick && toEnd()} onLayout={({ nativeEvent }) => (stick ? toEnd() : showField(nativeEvent.layout.height))} keyboardShouldPersistTaps="handled" style={{ flexGrow: long ? 1 : 0, flexShrink: 1 }} contentContainerStyle={{ paddingBottom: hidden }}>
                  <View onLayout={({ nativeEvent }) => setContent(nativeEvent.layout.height)}>{long && above?.(false)}{children}</View>
               </ScrollView>
               {footer}
            </View>
         </>)}
      </Overlay>
   );
}

// A line of a list: who on the first line, what it asks or last said on the second, and how long ago.
// VI: Một dòng của danh sách: dòng đầu là ai, dòng sau là đang hỏi gì hoặc vừa nói gì, và cách đây bao lâu.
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
   const beat = useBeat(1600);
   const bar = (width: `${number}%`) => <View style={{ width, height: 13, borderRadius: 8, backgroundColor: colors.subtle }} />;
   return (
      <Animated.View accessible accessibilityLabel={t('Loading')} style={{ opacity: beat.interpolate(BREATH) }}>
         {Array.from({ length: rows }, (_, index) => (
            <View key={index} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 58, paddingHorizontal: 16 }}>
               <View style={{ width: 32, height: 32, borderRadius: 8, backgroundColor: colors.subtle }} />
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
// What is chosen now in a sheet; a tap goes to the choices. VI: Lựa chọn hiện tại trong một bảng; chạm để tới danh sách lựa chọn.
export function PickRow({ label, value, onPress }: { label: string; value: string; onPress: () => void }) {
   const { colors } = useColors();
   return (
      <Pressable
         android_ripple={{ color: colors.border }}
         accessibilityRole="button"
         accessibilityLabel={`${label} ${value}`}
         onPress={onPress}
         style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 56, paddingHorizontal: 6, borderRadius: 12, overflow: 'hidden' }}
      >
         <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 13, lineHeight: 18, color: colors.muted }}>{label}</Text>
            <Text numberOfLines={1} ellipsizeMode="middle" style={{ fontSize: 16, lineHeight: 22, fontWeight: '600', color: colors.text }}>
               {value}
            </Text>
         </View>
         <Icon name="ChevronRight" size={18} color={colors.muted} />
      </Pressable>
   );
}

export function SheetRow({
   icon,
   label,
   about,
   checked,
   ink,
   right,
   disabled,
   onPress,
}: {
   icon: ReactNode;
   label: string;
   about?: string;
   right?: ReactNode;
   checked?: boolean;
   ink?: string;
   disabled?: boolean;
   onPress: () => void;
}) {
   const { colors } = useColors();
   return (
      <Pressable
         android_ripple={{ color: colors.border }}
         accessibilityRole={checked === undefined ? 'button' : 'radio'}
         accessibilityState={{ checked, disabled }}
         disabled={disabled}
         onPress={onPress}
         style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, paddingHorizontal: 16, paddingVertical: 8, opacity: disabled ? 0.5 : 1 }}
      >
         {icon}
         <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 16, lineHeight: 22, color: ink ?? colors.text }}>{label}</Text>
            {!!about && <Text style={{ fontSize: 13, lineHeight: 18, color: colors.muted }}>{about}</Text>}
         </View>
         {right}
         {checked && <Icon name="Check" color={colors.text} />}
      </Pressable>
   );
}

// Segmented tabs: a white track with the chosen one on grey. VI: Tab phân đoạn: rãnh trắng, tab đang chọn nền xám.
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
         {typeof children === 'string' ? <Text prose style={[styles.emptyText, { color: colors.muted }]}>{children}</Text> : children}
      </View>
   );
}

// In place of what a computer with a Flowie Desktop older than this app takes would show (`isTooOld` in places.ts).
// VI: Hiện thay cho nội dung của máy tính có Flowie Desktop cũ hơn mức app này nhận (`isTooOld` trong places.ts).
export const TooOld = () => <Empty title={t('Update Flowie Desktop on this computer')}>{t('This app needs Flowie Desktop 0.42.0 or newer there.')}</Empty>;

const MOODS = {
   idle: [w('Idle'), 'idle'],
   thinking: [w('Thinking'), 'thinking'],
   working: [w('Working'), 'working'],
   waiting: [w('Waiting for you'), 'needs'],
   done: [w('Done'), 'done'],
   failed: [w('Failed'), 'failed'],
} as const satisfies Record<Mood, readonly [string, keyof typeof STATE]>;
export const moodWord = (mood: Mood) => t(MOODS[mood][0]);
export const moodColor = (mood: Mood) => STATE[MOODS[mood][1]];

// The colour of an agent or worktree state. VI: Màu của trạng thái agent hay worktree.
export function stateColor(status?: string) {
   if (status === 'waiting') return STATE.needs;
   if (status === 'working' || status === 'thinking' || status === 'starting') return STATE.working;
   if (status === 'failed') return STATE.failed;
   return status === 'done' ? STATE.done : STATE.idle;
}

export { AGENT_NAMES } from './places';

// "now", "5m", "2h", "3d". VI: "now", "5m", "2h", "3d".
export const lastSeen = (at: number) => (Date.now() - at < 60_000 ? t('Last seen just now') : t('Last seen {0} ago', ago(at)));
export function ago(at?: number) {
   if (!at) return '';
   const minutes = Math.floor((Date.now() - at) / 60_000);
   if (minutes < 1) return t('now');
   if (minutes < 60) return t('{0}m', minutes);
   const hours = Math.floor(minutes / 60);
   return hours < 24 ? t('{0}h', hours) : t('{0}d', Math.floor(hours / 24));
}

// How long something has run, counting on by itself so the list around it is not drawn every second.
// VI: Một việc đã chạy bao lâu, tự đếm tiếp để danh sách chứa nó không phải vẽ lại mỗi giây.
export function Ran({ since, most }: { since: number; most?: number }) {
   const { colors } = useColors();
   const [, tick] = useState(0);
   useEffect(() => {
      const timer = setInterval(() => tick(Date.now()), 1000);
      return () => clearInterval(timer);
   }, []);
   return <Text maxFontSizeMultiplier={most} style={{ fontSize: 13, lineHeight: 17, color: colors.muted, fontVariant: ['tabular-nums'] }}>{ranFor(Date.now() - since)}</Text>;
}

// "3h 22m", "5d 16h" until a time. VI: "3h 22m", "5d 16h" tới một thời điểm.
export function until(at?: number) {
   if (!at) return '';
   const minutes = Math.max(0, Math.round((at - Date.now()) / 60_000));
   const hours = Math.floor(minutes / 60);
   const days = Math.floor(hours / 24);
   return days ? t('{0}d {1}h', days, hours % 24) : hours ? t('{0}h {1}m', hours, minutes % 60) : t('{0}m', minutes);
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
   headerSide: { minHeight: 48, paddingVertical: 0 },
   headerTile: { minHeight: 44, paddingVertical: 0, paddingHorizontal: 4 },
   folded: { height: 0, minHeight: 0, overflow: 'hidden' },
   title: { fontSize: 17, lineHeight: 22, fontWeight: '600', letterSpacing: -0.2 },
   subtitle: { fontSize: 13, lineHeight: 18 },
   button: {
      flexDirection: 'row',
      gap: 6,
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: 44,
      minWidth: 44,
      maxWidth: '100%',
      paddingHorizontal: 12,
      borderRadius: 12,
      borderWidth: 1,
   },
   buttonSmall: { paddingHorizontal: 11 },
   buttonWide: { minHeight: 48, borderRadius: 12, alignSelf: 'stretch' },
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
   chipText: { fontSize: 14 },
   section: { fontSize: 13, lineHeight: 18, fontWeight: '600', paddingHorizontal: 4 },
   empty: { alignItems: 'center', justifyContent: 'center', gap: 8, padding: 32, marginTop: 40 },
   emptyTitle: { fontSize: 17, lineHeight: 22, fontWeight: '600', textAlign: 'center' },
   emptyText: { fontSize: 14, lineHeight: 20, textAlign: 'center' },
});
