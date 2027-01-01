// A bot of the PM's team, as Desktop draws it: one picture of art/bots.png, whose columns are poses and whose rows are roles (`cellOf` of
// team-room.ts). The picture is a third larger than its place, as the drawing has an empty edge; the words beside it say who it is.
// VI: Một bot trong đội của PM, vẽ như trên Desktop: một hình trong art/bots.png, cột là dáng và hàng là vai (`cellOf` của team-room.ts). Hình lớn hơn
// VI: chỗ của nó một phần ba, vì hình vẽ có viền trống; chữ bên cạnh nói đó là ai.
import { Image, View } from 'react-native';
import { Icon } from './ui';
import { mix } from './palette';
import type { Cell } from './room';
import { useColors } from './theme';

const SHEET = require('./art/bots.png');
export function Bot({ cell: [column, row], size = 30, off }: { cell: Cell; size?: number; off?: boolean }) {
   const wide = (size * 4) / 3;
   return (
      <View accessible={false} importantForAccessibility="no-hide-descendants" style={{ width: size, height: size, opacity: off ? 0.45 : 1 }}>
         <View style={{ position: 'absolute', left: -size / 6, top: -size / 6, width: wide, height: wide, overflow: 'hidden' }}>
            <Image source={SHEET} fadeDuration={0} style={{ position: 'absolute', left: -column * wide, top: -row * wide, width: 8 * wide, height: 8 * wide }} />
         </View>
      </View>
   );
}
// Where the person, not a bot, has to act. VI: Chỗ mà người dùng phải làm, không phải bot.
export function You({ size = 28 }: { size?: number }) {
   const { colors } = useColors();
   return (
      <View accessible={false} style={{ width: size, height: size, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: mix(colors.attention, colors.card, 0.14) }}>
         <Icon name="UserRound" size={16} color={colors.attention} />
      </View>
   );
}
