// One line of the drawer, and of what is being worked on in the bell's sheet: what it is, how it stands, and for how long.
// VI: Một dòng của ngăn kéo, và của phần đang làm trong bảng của chuông: là gì, đang ra sao, và đã bao lâu.
import { useEffect, useState } from 'react';
import { Pressable, View, type AccessibilityActionEvent, type AccessibilityActionInfo } from 'react-native';
import { BotPicture } from './bot-picture';
import { doingLine, groupOf, ranFor, roomText, type DrawerRow } from './places';
import type { BotSummary, PhoneRoom } from './protocol';
import { useStore } from './store';
import { Text } from './text';
import { useColors } from './theme';
import { AgentIcon, ago, Dot, Icon, stateColor } from './ui';
import { t } from './words';

export const membersOf = (room: PhoneRoom, bots: BotSummary[]) => room.members.flatMap((id) => bots.find((bot) => bot.id === id) ?? []);

// Counts on by itself while `live`, so the list around it is not drawn every second.
// VI: Tự đếm tiếp khi `live`, để danh sách chứa nó không phải vẽ lại mỗi giây.
function Ran({ since, live }: { since: number; live: boolean }) {
   const { colors } = useColors();
   const [, tick] = useState(0);
   useEffect(() => {
      if (!live) return;
      tick(Date.now());
      const timer = setInterval(() => tick(Date.now()), 1000);
      return () => clearInterval(timer);
   }, [live, since]);
   return <Text style={{ fontSize: 13, color: colors.muted, fontVariant: ['tabular-nums'] }}>{ranFor(Date.now() - since)}</Text>;
}

export function TabLine({
   hostId,
   row,
   current,
   live,
   place,
   onPress,
   onLongPress,
   actions,
   onAction,
}: {
   hostId: string;
   row: DrawerRow;
   current?: boolean;
   live: boolean;
   place?: string;
   onPress: () => void;
   onLongPress?: () => void;
   actions?: AccessibilityActionInfo[];
   onAction?: (event: AccessibilityActionEvent) => void;
}) {
   const { colors } = useColors();
   const view = useStore((state) => state.homes[hostId]);
   const since = useStore((state) => (row.chatId ? state.started[hostId]?.[row.chatId] : undefined));
   const group = groupOf(row.state);
   const waits = row.chatId ? view?.workers?.[row.chatId]?.waitsFor : undefined;
   const step = group === 'working' && row.chatId ? doingLine(view?.doing?.[row.chatId]) : '';
   const text = [place, waits ? t('Waits for {0}', waits.join(', ')) : step || (row.room ? roomText(row.room, view?.bots ?? []).text : row.bot ? group === 'idle' && row.bot.lastText : row.last)].filter(Boolean).join(' · ');
   const lead = row.bot ? (
      <BotPicture bot={row.bot} size={28} under={current ? colors.subtle : colors.bg} />
   ) : row.room ? (
      <View style={{ flexDirection: 'row' }}>
         {membersOf(row.room, view?.bots ?? [])
            .slice(0, 2)
            .map((bot, index) => (
               <View key={bot.id} style={{ marginLeft: index ? -8 : 0, borderRadius: 7, borderWidth: 1.5, borderColor: colors.bg }}>
                  <BotPicture bot={bot} size={17} />
               </View>
            ))}
      </View>
   ) : row.route.name === 'terminal' || row.route.name === 'changes' ? (
      <Icon name={row.route.name === 'terminal' ? 'SquareTerminal' : 'GitBranch'} size={20} color={colors.muted} />
   ) : (
      <AgentIcon agent={row.agent} size={20} />
   );
   return (
      <Pressable
         android_ripple={{ color: colors.border }}
         accessibilityRole="button"
         accessibilityState={{ selected: current }}
         accessibilityActions={actions}
         onAccessibilityAction={onAction}
         onPress={onPress}
         onLongPress={onLongPress}
         style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
            minHeight: 46,
            paddingVertical: 6,
            paddingLeft: row.under ? 38 : 10,
            paddingRight: 12,
            borderRadius: 12,
            overflow: 'hidden',
            backgroundColor: current ? colors.subtle : colors.bg,
         }}
      >
         <View style={{ width: 28, alignItems: 'center' }}>{lead}</View>
         <View style={{ flex: 1 }}>
            <Text numberOfLines={1} style={{ fontSize: 15, lineHeight: 20, fontWeight: current ? '600' : '500', color: colors.text }}>
               {row.title}
            </Text>
            {!!text && (
               <Text numberOfLines={1} style={{ fontSize: 13, lineHeight: 17, color: colors.muted }}>
                  {text}
               </Text>
            )}
         </View>
         {group !== 'idle' && <Dot color={stateColor(row.state)} />}
         {group === 'waiting' ? (
            <Text style={{ fontSize: 13, color: colors.attention }}>{t('Needs you')}</Text>
         ) : group === 'working' ? (
            since ? <Ran since={since} live={live} /> : <Text style={{ fontSize: 13, color: colors.muted }}>{t('Working')}</Text>
         ) : (
            <Text style={{ fontSize: 13, color: colors.muted }}>{row.state === 'ended' ? t('Ended') : ago(row.at)}</Text>
         )}
      </Pressable>
   );
}
