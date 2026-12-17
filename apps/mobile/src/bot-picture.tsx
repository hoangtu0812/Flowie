import { useState } from 'react';
import { Image, View } from 'react-native';
import { mascots, names } from './mascots.generated';
import type { BotSummary } from './protocol';
import { useColors } from './theme';

type Mood = keyof (typeof mascots)[number];
export function botMood(bot: BotSummary): Mood {
   if (bot.needsYou || bot.waiting) return 'waiting';
   return bot.working ? 'working' : 'idle';
}

const badges = {
   waiting: require('./art/badge-waiting.png'),
   working: require('./art/badge-working.png'),
   thinking: require('./art/badge-thinking.png'),
   done: require('./art/badge-done.png'),
   failed: require('./art/badge-failed.png'),
   idle: undefined,
};

// The bot's own image (checked by the store), else its mascot with the face of its mood. Desktop 0.32.3
// and earlier send neither, so the name picks a mascot that stays the same.
// VI: Ảnh riêng của bot (store đã kiểm tra), nếu không thì mascot với nét mặt theo trạng thái. Desktop 0.32.3
// VI: trở về trước không gửi cả hai, nên tên bot chọn một mascot cố định.
export function BotPicture({ bot, mood = botMood(bot), size = 40 }: { bot: BotSummary; mood?: Mood; size?: number }) {
   const { colors } = useColors();
   const [failed, setFailed] = useState<string>();
   const image = bot.pictureUrl !== failed ? bot.pictureUrl : undefined;
   const name = bot.name.trim().toLowerCase();
   const known = names.findIndex((n) => n.toLowerCase() === name);
   const fallback = known >= 0 ? known : Array.from(name).reduce((n, c) => (31 * n + c.charCodeAt(0)) % mascots.length, 0);
   const index = bot.picture?.mascot;
   const faces = (typeof index === 'number' && Number.isInteger(index) && mascots[index]) || mascots[fallback];
   const color = bot.picture?.color;
   const badge = badges[mood];
   return (
      <View accessible accessibilityLabel={bot.name + ', ' + mood} style={{ width: size, height: size }}>
         <Image
            source={image ? { uri: image } : faces[mood]}
            onError={() => setFailed(image)}
            style={{
               width: size,
               height: size,
               borderRadius: size * 0.28,
               backgroundColor: color && /^#[\da-f]{6}$/i.test(color) ? color : '#cfe3f7',
            }}
         />
         {badge && (
            <View style={{ position: 'absolute', right: -4, bottom: -3, padding: 1.5, borderRadius: 10, backgroundColor: colors.card }}>
               <Image source={badge} style={{ width: 16, height: 16 }} />
            </View>
         )}
      </View>
   );
}
