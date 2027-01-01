// The round faces of people and of their conversations, and the count of what is not read (DTD-2336), as on Desktop. A screen reader gets the name from
// what stands beside the face. VI: Các mặt tròn của người và của cuộc trò chuyện, và số tin chưa đọc (DTD-2336), như trên Desktop. Trình đọc màn hình lấy
// VI: tên từ phần đứng cạnh mặt.
import { useContext, useEffect, useState } from 'react';
import { Animated, View } from 'react-native';
import { useBeat } from './motion';
import { mix } from './palette';
import { usePeople } from './people.generated';
import { faceOf, initials, othersIn, type Conversation } from './people-text.generated';
import { Text } from './text';
import { useColors } from './theme';
import { Here, Icon } from './ui';
import { t } from './words';

// `gone`: no longer in the workspace. VI: `gone`: không còn trong workspace.
export function Face({ name, size = 32, online, gone }: { name: string; size?: number; online?: boolean; gone?: boolean }) {
   const { colors } = useColors();
   const colour = gone ? colors.muted : faceOf(name);
   const dot = size < 32 ? 10 : 12;
   return (
      <View accessible={false} importantForAccessibility="no-hide-descendants" style={{ width: size, height: size, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: mix(colour, colors.card, 0.26) }}>
         <Text prose maxFontSizeMultiplier={1} style={{ fontSize: size * 0.36 /* off the scale: two letters in a round face */, fontWeight: '600', color: mix(colour, colors.text, 0.45) }}>{initials(name.replace(/\s*[([].*$/, ''))}</Text>
         {online && <View style={{ position: 'absolute', right: -1, bottom: -1, width: dot, height: dot, borderRadius: 999, borderWidth: 2, borderColor: colors.bg, backgroundColor: colors.added }} />}
      </View>
   );
}
export function ConversationFace({ conversation, me, size = 44 }: { conversation: Conversation; me?: string; size?: number }) {
   const { colors } = useColors();
   const [one, other] = othersIn(conversation, me);
   if (conversation.kind === 'direct') return <Face name={one?.name ?? '?'} size={size} online={one?.isOnline} gone={one?.active === false} />;
   const small = Math.round(size * 0.67);
   return (
      <View style={{ width: size, height: size }}>
         <Face name={one?.name ?? '?'} size={small} />
         <View style={{ position: 'absolute', right: -1, bottom: -1, borderRadius: 999, borderWidth: 1, borderColor: colors.bg }}><Face name={other?.name ?? conversation.name ?? '?'} size={small} /></View>
      </View>
   );
}

// In the accent colour, since orange is for what an agent asks. VI: Dùng màu nhấn, vì màu cam dành cho việc agent đang hỏi.
export function Unread({ count, quiet }: { count: number | '@'; quiet?: boolean }) {
   const { colors } = useColors();
   if (!count) return null;
   return (
      <View accessible={false} importantForAccessibility="no-hide-descendants" style={{ minWidth: 20, height: 20, paddingHorizontal: 6, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: quiet ? colors.subtle : colors.link }}>
         <Text maxFontSizeMultiplier={1} style={{ fontSize: 11 /* off the scale: a count in a 20 dp badge */, fontWeight: '600', color: quiet ? colors.muted : colors.card }}>{count === '@' ? '@' : count > 99 ? '99+' : count}</Text>
      </View>
   );
}

// Beside the face of whoever writes; they stand still when the system asks for less motion. VI: Cạnh mặt của người đang gõ; đứng yên khi hệ thống yêu cầu giảm chuyển động.
export function Dots() {
   const { colors } = useColors();
   const beat = useBeat(1200);
   return (
      <View accessible={false} importantForAccessibility="no-hide-descendants" style={{ flexDirection: 'row', gap: 3, paddingHorizontal: 8, paddingVertical: 6, borderRadius: 999, backgroundColor: colors.subtle }}>
         {[0, 1, 2].map((at) => <Animated.View key={at} style={{ width: 5, height: 5, borderRadius: 999, backgroundColor: colors.muted, opacity: beat.interpolate({ inputRange: [0, 0.15 * at + 0.05, 0.15 * at + 0.25, 0.15 * at + 0.5, 1], outputRange: [0.35, 0.35, 1, 0.35, 0.35] }) }} />)}
      </View>
   );
}

// Over the list and a chat while the server is not reached. Said after a few seconds only, since the connection is made anew now and then by itself, and
// not in a chat that stands beside the list, which says it already.
// VI: Nằm trên danh sách và khung chat khi chưa tới được máy chủ. Chỉ báo sau vài giây, vì kết nối thỉnh thoảng tự làm lại, và không báo ở chat đứng cạnh
// VI: danh sách, vì danh sách đã báo.
export function Offline() {
   const { colors } = useColors();
   const { beside } = useContext(Here);
   const online = usePeople(({ state }) => state.online || state.stage !== 'open');
   const [shown, setShown] = useState(false);
   useEffect(() => {
      if (online) return setShown(false);
      const timer = setTimeout(() => setShown(true), 3000);
      return () => clearTimeout(timer);
   }, [online]);
   if (!shown || online || beside) return null;
   return (
      <View accessibilityLiveRegion="polite" style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingVertical: 8, backgroundColor: colors.subtle }}>
         <Icon name="WifiOff" size={16} color={colors.muted} />
         <Text prose style={{ flex: 1, fontSize: 13, lineHeight: 18, color: colors.text }}>{t('Connecting again… Messages are sent once you are back online.')}</Text>
      </View>
   );
}
