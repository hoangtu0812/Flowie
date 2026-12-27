// What a theme brings besides colours, drawn with plain views and the pictures of scripts/render-effects.mjs: snow or rain behind a
// page, snow on the message box, and the lights, sleigh, hat and gifts of Christmas. All of it is still, and none of it takes
// a touch or is read aloud: motion.ts stops the beats in the background and when the system asks for less motion.
// VI: Những gì theme mang theo ngoài màu sắc, vẽ bằng view thường và hình của scripts/render-effects.mjs: tuyết hay mưa sau một trang,
// VI: tuyết trên ô nhập, và đèn, xe trượt, mũ, hộp quà của Christmas. Không thứ nào nhận chạm hay được đọc lên; motion.ts dừng
// VI: các nhịp khi app ở nền và khi hệ thống yêu cầu giảm chuyển động.
import { memo, useState } from 'react';
import { Animated, Image, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useBeat } from './motion';
import type { Palette } from './palette';
import { effectParticleCount } from './theme-format.generated';

type Fall = NonNullable<Palette['fall']>;
const ART = { star: require('./art/fx-star.png'), crystal: require('./art/fx-crystal.png'), flake6: require('./art/fx-flake6.png') };
const mix = (min: number, max: number, share: number) => min + (max - min) * share;
const EDGE = 40;

// The flakes of one depth fall together: nearer ones are larger and faster. VI: Các bông cùng một độ sâu rơi cùng nhau: gần hơn thì to và nhanh hơn.
function Layer({ fall, depth, count, width, height }: { fall: Fall; depth: number; count: number; width: number; height: number }) {
   const rain = fall.kind === 'rain';
   const near = fall.layers === 1 ? 0.5 : depth / (fall.layers - 1);
   const way = height + EDGE;
   const beat = useBeat((way / ((rain ? mix(220, 570, near) : mix(12, 44, near)) * fall.speed)) * 1000);
   const [flakes] = useState(() =>
      Array.from({ length: count }, () => ({ x: Math.random(), y: mix(0.02, 0.98, Math.random()), detail: (depth + Math.random()) / fall.layers, turn: Math.random() * 360, back: Math.random() < 0.5 }))
   );
   const color = `rgb(${fall.color.slice(0, 3).join()})`;
   return flakes.map(({ x, y, detail, turn, back }, index) => {
      const size = mix(fall.size.min, fall.size.max, detail);
      const shape = fall.shapes[Math.min(fall.shapes.length - 1, Math.floor(detail * fall.shapes.length))];
      const sway = fall.sway * mix(3, 21, near);
      const at = x * width;
      const style = {
         position: 'absolute' as const,
         width: shape === 'streak' ? 1.5 : size,
         height: size,
         opacity: mix(fall.opacity.min, fall.opacity.max, detail) * fall.color[3],
         transform: [
            // From where it is to the ground, then from the top back to where it was, so the beat can start again unseen. VI: Từ chỗ đang đứng xuống đáy, rồi từ trên về chỗ cũ, nên nhịp lặp lại mà không ai thấy.
            { translateY: beat.interpolate({ inputRange: [0, 1 - y, 1.0001 - y, 1], outputRange: [y * way - EDGE, height, -EDGE, y * way - EDGE] }) },
            { translateX: beat.interpolate({ inputRange: [0, 0.25, 0.5, 0.75, 1], outputRange: [at, at + sway, at, at - sway, at] }) },
            { rotate: shape === 'streak' ? `${fall.wind * -20}deg` : fall.rotation ? beat.interpolate({ inputRange: [0, 1], outputRange: [`${turn}deg`, `${turn + (back ? -360 : 360)}deg`] }) : `${turn}deg` },
         ],
      };
      return shape === 'dot' || shape === 'streak' ? (
         <Animated.View key={index} style={[style, { borderRadius: size, backgroundColor: color }]} />
      ) : (
         <Animated.Image key={index} source={ART[shape]} style={[style, { tintColor: color }]} />
      );
   });
}

// Behind a page's content; the page draws its background. VI: Nằm sau nội dung của trang; trang tự vẽ nền.
export const Falling = memo(function Falling({ fall }: { fall: Fall }) {
   const { width, height } = useWindowDimensions();
   const count = effectParticleCount(width, height, fall);
   return (
      <View pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants" style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}>
         {Array.from({ length: fall.layers }, (_, depth) => (
            <Layer key={`${depth} ${width} ${height}`} {...{ fall, depth, width, height }} count={Math.ceil(count / fall.layers)} />
         ))}
      </View>
   );
});

// Snow lying on the message box. VI: Tuyết đọng trên ô nhập.
export const Ledge = ({ frost, outline }: { frost: NonNullable<Palette['frost']>; outline: string }) => (
   <View pointerEvents="none" importantForAccessibility="no-hide-descendants" style={{ position: 'absolute', left: 10, right: 10, top: -8, height: 9 }}>
      {/* Its outline first, as white snow on a white box would not be seen. VI: Vẽ viền trước, vì tuyết trắng trên ô trắng sẽ không thấy được. */}
      {[outline, frost.ledgeColor].map((tintColor, index) => (
         <Image key={index} source={require('./art/fx-ledge.png')} resizeMode="stretch" style={{ position: 'absolute', top: index - 1, width: '100%', height: 9, tintColor }} />
      ))}
   </View>
);

const SLEIGH = 124;
export function Lights({ seasonal }: { seasonal: NonNullable<Palette['seasonal']> }) {
   const { width } = useWindowDimensions();
   const wait = seasonal.sleigh ? seasonal.sleigh.intervalSeconds : 60;
   const glow = useBeat(seasonal.lights ? seasonal.lights.periodSeconds * 500 : 1000, !!seasonal.lights);
   const ride = useBeat((wait + 8) * 1000, !!seasonal.sleigh);
   return (
      <View pointerEvents="none" importantForAccessibility="no-hide-descendants" style={{ height: 32, overflow: 'hidden' }}>
         {!!seasonal.sleigh && (
            <Animated.Image
               source={require('./art/fx-sleigh.png')}
               style={{ position: 'absolute', width: SLEIGH, height: 32, transform: [{ translateX: ride.interpolate({ inputRange: [0, 1 - 8 / (wait + 8), 1], outputRange: [-SLEIGH, -SLEIGH, width] }) }] }}
            />
         )}
         {!!seasonal.lights && (
            <Animated.View style={{ flexDirection: 'row', opacity: glow.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 0.6, 1] }) }}>
               {Array.from({ length: Math.ceil(width / 200) }, (_, index) => (
                  <Image key={index} source={require('./art/fx-lights.png')} style={{ width: 200, height: 30 }} />
               ))}
            </Animated.View>
         )}
      </View>
   );
}
export const Hat = () => <Image accessible={false} source={require('./art/fx-hat.png')} style={{ position: 'absolute', left: 14, top: -9, width: 30, height: 22, transform: [{ rotate: '14deg' }] }} />;
export const Gifts = () => (
   <View pointerEvents="none" importantForAccessibility="no-hide-descendants" style={{ position: 'absolute', right: 22, top: -25 }}>
      <Image source={require('./art/fx-gifts.png')} style={{ width: 109, height: 25 }} />
   </View>
);
