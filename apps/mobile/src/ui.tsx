// The phone app's building blocks, after the prototype on the UI Map (DTD-1688): a screen with its
// header, buttons in the kit's variants, chips, status dots, cards and section titles.
// VI: Các khối dựng giao diện của app điện thoại, theo prototype trên UI Map (DTD-1688): màn hình kèm thanh tiêu đề,
// VI: nút theo các kiểu của kit, chip, chấm trạng thái, thẻ và tiêu đề mục.
import type { ReactNode } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { STATE, useColors } from './theme';

export function Screen({
   title,
   subtitle,
   onBack,
   right,
   children,
   footer,
}: {
   title: ReactNode;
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
         style={[styles.fill, { backgroundColor: colors.bg, paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right }]}
      >
         <View style={[styles.header, { borderColor: colors.border }]}>
            {onBack && (
               <Pressable onPress={onBack} hitSlop={14} accessibilityLabel="Quay lại" style={styles.back}>
                  <Text style={[styles.backText, { color: colors.text }]}>‹</Text>
               </Pressable>
            )}
            <View style={styles.fill}>
               {typeof title === 'string' ? (
                  <Text numberOfLines={1} style={[styles.title, { color: colors.text }]}>
                     {title}
                  </Text>
               ) : (
                  title
               )}
               {typeof subtitle === 'string' ? (
                  <Text numberOfLines={1} style={[styles.subtitle, { color: colors.muted }]}>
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
   onPress,
   variant = 'outline',
   small,
   disabled,
   busy,
   style,
}: {
   label: string;
   onPress?: () => void;
   variant?: Variant;
   small?: boolean;
   disabled?: boolean;
   busy?: boolean;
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
             : 'transparent';
   const ink = variant === 'primary' ? colors.onPrimary : variant === 'destructive' ? '#fff' : colors.text;
   return (
      <Pressable
         accessibilityRole="button"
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

export function Chip({ children, dot, onPress, selected }: { children: ReactNode; dot?: string; onPress?: () => void; selected?: boolean }) {
   const { colors } = useColors();
   return (
      <Pressable
         onPress={onPress}
         disabled={!onPress}
         style={[
            styles.chip,
            onPress && styles.interactive,
            { borderColor: colors.border, backgroundColor: selected ? colors.subtle : colors.card },
         ]}
      >
         {dot && <Dot color={dot} size={7} />}
         <Text style={[styles.chipText, { color: colors.text }]}>{children}</Text>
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
         style={({ pressed }) => [
            styles.card,
            { backgroundColor: colors.card, borderColor: accent ?? colors.border, opacity: pressed ? 0.8 : 1 },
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

export function Letter({ letter }: { letter: string }) {
   const { colors } = useColors();
   return (
      <View style={[styles.letter, { borderColor: colors.border, backgroundColor: colors.subtle }]}>
         <Text style={[styles.letterText, { color: colors.text }]}>{letter.slice(0, 1).toUpperCase()}</Text>
      </View>
   );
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
   header: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 56, paddingHorizontal: 14, borderBottomWidth: StyleSheet.hairlineWidth },
   back: { width: 28, alignItems: 'center' },
   backText: { fontSize: 30, lineHeight: 32, marginTop: -3 },
   title: { fontSize: 16, fontWeight: '600' },
   subtitle: { fontSize: 12 },
   button: { flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', minHeight: 44, minWidth: 44, paddingHorizontal: 14, borderRadius: 8, borderWidth: 1 },
   buttonSmall: { paddingHorizontal: 11 },
   buttonText: { fontSize: 14, fontWeight: '500' },
   buttonTextSmall: { fontSize: 13 },
   chip: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 24, paddingHorizontal: 9, borderRadius: 999, borderWidth: 1 },
   interactive: { minHeight: 44, minWidth: 44, justifyContent: 'center' },
   chipText: { fontSize: 12 },
   card: { borderWidth: 1, borderRadius: 12, padding: 13, gap: 7 },
   section: { fontSize: 11, fontWeight: '600', letterSpacing: 0.6, textTransform: 'uppercase' },
   letter: { width: 20, height: 20, borderRadius: 10, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
   letterText: { fontSize: 10, fontWeight: '700' },
   empty: { alignItems: 'center', justifyContent: 'center', gap: 8, padding: 32, marginTop: 40 },
   emptyTitle: { fontSize: 15, fontWeight: '600' },
   emptyText: { fontSize: 13, textAlign: 'center' },
});
