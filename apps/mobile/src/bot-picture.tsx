import { memo, useState } from 'react';
import { Animated, Image, View } from 'react-native';
import { BLINK_MS, BLINKS, MOVES, PULSE, PULSE_MS, SPIN_MS, useBeat, useMayMove } from './bot-motion';
import { mascots, names } from './mascots.generated';
import type { BotSummary } from './protocol';
import { STATE, useColors } from './theme';
import { t, w } from './words';

// Each mood's word and colour, the badge's included (Desktop's styles.css).
// VI: Chữ và màu của từng trạng thái, dùng cho cả huy hiệu (styles.css của Desktop).
export const MOODS = {
   idle: [w('Idle'), STATE.idle],
   thinking: [w('Thinking'), STATE.thinking],
   working: [w('Working'), STATE.working],
   waiting: [w('Waiting for you'), STATE.needs],
   done: [w('Done'), STATE.done],
   failed: [w('Failed'), STATE.failed],
} as const;
export type Mood = keyof typeof MOODS;
export const moodWord = (mood: Mood) => t(MOODS[mood][0]);

export function botMood(bot: BotSummary): Mood {
   if (bot.mood && bot.mood in MOODS) return bot.mood;
   if (bot.needsYou || bot.waiting) return 'waiting';
   return bot.working ? 'working' : 'idle';
}

// A bot outside its chat moves as in Desktop's sidebar: only while it runs, and not while it waits. A turn that
// just ended shows once; the map outlives a row, which is drawn anew when its bot moves to another group.
// VI: Bot ở ngoài chat chuyển động như sidebar của Desktop: chỉ khi đang chạy, đang chờ thì đứng yên. Lượt vừa kết thúc
// VI: được thể hiện một lần; map này sống lâu hơn một dòng, vì dòng được vẽ mới khi bot chuyển sang nhóm khác.
const turned = new Map<string, { mood: Mood; at: number }>();
function listMotion(id: string, mood: Mood) {
   const last = turned.get(id);
   if (last?.mood !== mood) turned.set(id, { mood, at: last ? Date.now() : 0 });
   if (mood === 'thinking' || mood === 'working') return 'live';
   return (mood === 'done' || mood === 'failed') && Date.now() - turned.get(id)!.at < 1000 ? 'once' : undefined;
}

const glyphs: { [mood: string]: number } = {
   waiting: require('./art/badge-waiting.png'),
   working: require('./art/badge-working.png'),
   done: require('./art/badge-done.png'),
   failed: require('./art/badge-failed.png'),
};

// Desktop's badge, in its own 16 units: a disc with a rim of the surface under it, and a sign that spins or
// blinks while the bot runs. VI: Huy hiệu của Desktop, theo khung 16 đơn vị của nó: một đĩa có viền màu nền bên dưới, và
// VI: dấu hiệu quay hoặc nhấp nháy khi bot đang chạy.
function Badge({ mood, size, live, under }: { mood: Mood; size: number; live: boolean; under: string }) {
   const beat = useBeat(
      mood === 'thinking' ? BLINK_MS : SPIN_MS,
      live && (mood === 'thinking' || mood === 'working') ? 'live' : undefined
   );
   const moves = useMayMove() && live;
   const box = Math.max(9, size * 0.42);
   const unit = box / 16;
   const round = (r: number, backgroundColor: string, cx = 8) => ({
      position: 'absolute' as const,
      left: (cx - r) * unit,
      top: (8 - r) * unit,
      width: 2 * r * unit,
      height: 2 * r * unit,
      borderRadius: r * unit,
      backgroundColor,
   });
   return (
      <View style={{ position: 'absolute', right: -size * 0.14, bottom: -size * 0.14, width: box, height: box }}>
         <View style={round(7.95, under)} />
         <View style={round(6.45, MOODS[mood][1])} />
         {mood === 'thinking' ? (
            [4.6, 8, 11.4].map((cx, dot) => (
               <Animated.View
                  key={`${cx}${moves}`}
                  style={[round(1.35, '#fff', cx), moves && { opacity: beat.interpolate(BLINKS[dot]) }]}
               />
            ))
         ) : (
            <Animated.Image
               key={`${mood}${moves}`}
               source={glyphs[mood]}
               fadeDuration={0}
               style={[
                  { width: box, height: box },
                  moves &&
                     mood === 'working' && {
                        transform: [{ rotate: beat.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }],
                     },
               ]}
            />
         )}
      </View>
   );
}

// The person's own image has no face: a ring around it says the same, and breathes while the bot works. It is
// a plate behind the picture, so growing it needs no layout.
// VI: Ảnh riêng không có mặt: vòng quanh ảnh nói điều tương tự, và phập phồng khi bot làm việc. Nó là một tấm nằm sau
// VI: ảnh, nên phóng to không cần dàn lại trang.
function Ring({ color, size, pulses }: { color: string; size: number; pulses: boolean }) {
   const beat = useBeat(PULSE_MS, pulses ? 'live' : undefined);
   const moves = useMayMove() && pulses;
   const grown = beat.interpolate(PULSE);
   const wide = size + 3;
   return (
      <Animated.View
         key={String(moves)}
         style={[
            {
               position: 'absolute',
               left: -1.5,
               top: -1.5,
               width: wide,
               height: wide,
               borderRadius: size * 0.28 + 1.5,
               backgroundColor: color,
            },
            moves && {
               opacity: grown.interpolate({ inputRange: [0, 1], outputRange: [1, 0.4] }),
               transform: [{ scale: grown.interpolate({ inputRange: [0, 1], outputRange: [1, (size + 6) / wide] }) }],
            },
         ]}
      />
   );
}

function Mascot({ index, mood, size, motion }: { index: number; mood: Mood; size: number; motion?: 'live' | 'once' }) {
   const move = MOVES[mood];
   const beat = useBeat(move?.ms ?? 0, move && motion);
   const moves = useMayMove() && !!move && !!motion;
   const { ground, [mood]: face } = mascots[index];
   // The face before this one stays until the new image is decoded, or the mascot would vanish for a moment.
   // VI: Nét mặt trước được giữ tới khi ảnh mới giải mã xong, nếu không mascot sẽ biến mất trong thoáng chốc.
   const key = `${mood}${moves}`;
   const [shown, setShown] = useState({ key, mood });
   const unit = size / 64;
   const layer = { position: 'absolute' as const, left: -4 * unit, top: -4 * unit, width: 72 * unit, height: 72 * unit };
   // The point it turns and stretches from, measured from the middle, where a transform starts.
   // VI: Điểm gốc để xoay và co giãn, tính từ tâm, nơi một transform bắt đầu.
   const [x, y] = [(face.x - 32) * unit, (face.y - 32) * unit];
   const scaled = (track: { inputRange: number[]; outputRange: number[] }) =>
      beat.interpolate({ ...track, outputRange: track.outputRange.map((value) => value * unit) });
   return (
      <>
         <Image source={ground} fadeDuration={0} style={layer} />
         {shown.key !== key && (
            <Animated.Image key={shown.key} source={mascots[index][shown.mood].image} fadeDuration={0} style={layer} />
         )}
         <Animated.Image
            key={key}
            source={face.image}
            onLoad={() => setShown({ key, mood })}
            fadeDuration={0}
            style={[
               layer,
               moves && {
                  transform: [
                     { translateX: x },
                     { translateY: y },
                     ...(move.x ? [{ translateX: scaled(move.x) }] : []),
                     ...(move.y ? [{ translateY: scaled(move.y) }] : []),
                     ...(move.rotate
                        ? [
                             {
                                rotate: beat.interpolate({
                                   ...move.rotate,
                                   outputRange: move.rotate.outputRange.map((value) => `${value}deg`),
                                }),
                             },
                          ]
                        : []),
                     ...(move.scaleX ? [{ scaleX: beat.interpolate(move.scaleX) }] : []),
                     ...(move.scaleY ? [{ scaleY: beat.interpolate(move.scaleY) }] : []),
                     { translateX: -x },
                     { translateY: -y },
                  ],
               },
            ]}
         />
      </>
   );
}

// The bot's own image (checked by the store), else its mascot with the face of its mood. Desktop 0.32.3
// and earlier send neither, so the name picks a mascot that stays the same. `under` is the colour of the
// surface it lies on; `motion` is the chat's (bot-mood.ts), and without it the picture moves as in a list.
// VI: Ảnh riêng của bot (store đã kiểm tra), nếu không thì mascot với nét mặt theo trạng thái. Desktop 0.32.3
// VI: trở về trước không gửi cả hai, nên tên bot chọn một mascot cố định. `under` là màu nền bên dưới ảnh; `motion` là
// VI: của chat (bot-mood.ts), không có thì ảnh chuyển động như trong danh sách.
export const BotPicture = memo(function BotPicture({
   bot,
   mood = botMood(bot),
   motion,
   size = 40,
   under,
}: {
   bot: BotSummary;
   mood?: Mood;
   motion?: 'live' | 'once';
   size?: number;
   under?: string;
}) {
   const { colors } = useColors();
   const [failed, setFailed] = useState<string>();
   const moving = motion ?? listMotion(bot.id, mood);
   const image = bot.pictureUrl !== failed ? bot.pictureUrl : undefined;
   const name = bot.name.trim().toLowerCase();
   const known = names.findIndex((n) => n.toLowerCase() === name);
   const fallback = known >= 0 ? known : Array.from(name).reduce((n, c) => (31 * n + c.charCodeAt(0)) % mascots.length, 0);
   const index = bot.picture?.mascot;
   const color = bot.picture?.color;
   return (
      <View
         accessible
         accessibilityRole="image"
         accessibilityLabel={mood === 'idle' ? bot.name : `${bot.name}, ${moodWord(mood).toLowerCase()}`}
         style={{ width: size, height: size }}
      >
         {image && mood !== 'idle' && mood !== 'done' && (
            <Ring color={MOODS[mood][1]} size={size} pulses={mood === 'working' && moving === 'live'} />
         )}
         <View
            style={{
               width: size,
               height: size,
               borderRadius: size * 0.28,
               overflow: 'hidden',
               backgroundColor: color && /^#[\da-f]{6}$/i.test(color) ? color : '#cfe3f7',
            }}
         >
            {image ? (
               <Image source={{ uri: image }} onError={() => setFailed(image)} style={{ width: size, height: size }} />
            ) : (
               <Mascot
                  index={typeof index === 'number' && Number.isInteger(index) && mascots[index] ? index : fallback}
                  mood={mood}
                  size={size}
                  motion={moving}
               />
            )}
         </View>
         {mood !== 'idle' && <Badge mood={mood} size={size} live={moving === 'live'} under={under ?? colors.card} />}
      </View>
   );
});
