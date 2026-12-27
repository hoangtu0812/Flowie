// What a theme brings besides colours, drawn with plain views and the pictures of scripts/render-effects.mjs: snow or rain behind a
// page, snow on the message box, and the lights, sleigh, hat and gifts of Christmas. All of it is still, and none of it takes
// a touch or is read aloud: motion.ts stops the beats in the background and when the system asks for less motion.
// VI: Những gì theme mang theo ngoài màu sắc, vẽ bằng view thường và hình của scripts/render-effects.mjs: tuyết hay mưa sau một trang,
// VI: tuyết trên ô nhập, và đèn, xe trượt, mũ, hộp quà của Christmas. Không thứ nào nhận chạm hay được đọc lên; motion.ts dừng
// VI: các nhịp khi app ở nền và khi hệ thống yêu cầu giảm chuyển động.
import { memo, useEffect, useState } from 'react';
import { Animated, Image, StyleSheet, useWindowDimensions, View } from 'react-native';
import { mayMove, useBeat, useMayMove } from './motion';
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

// The dotted landscape behind the top of the first screen, the same line as Desktop draws behind an empty chat: every 7 dp a column of dots
// that hangs from the line. While `live`, seven times a second the line drifts a little, and only the few columns that take another height are
// drawn again; otherwise it stands where it is and costs nothing.
// VI: Phong cảnh chấm sau phần trên của màn đầu, cùng đường nét Desktop vẽ sau chat trống: cứ 7 dp một cột chấm treo từ đường đó xuống. Khi
// VI: `live`, mỗi giây bảy lần đường này trôi đi một chút, và chỉ vài cột đổi độ cao mới được vẽ lại; lúc khác nó đứng yên và không tốn gì.
const GAP = 7;
const SCENE = 112;
const DRIFT_MS = 140;
const peak = (at: number) => 1 - Math.abs(Math.sin(at));
const lineAt = (x: number, time: number) => Math.round(10 - 10 * peak(x * 0.037 + time * 0.07 + 2.1) - 2 * Math.sin(x * 0.11 + time * 0.07));
const DOTS = [require('./art/fx-dots-deep.png'), require('./art/fx-dots.png')];
const Column = memo(function Column({ x, top, share, color }: { x: number; top: number; share: number; color: string }) {
   return (
      <Image
         fadeDuration={0}
         source={DOTS[x % 2]}
         tintColor={color}
         style={{
            position: 'absolute', left: x * GAP, top: 0, width: GAP, height: GAP * 18,
            // It fades at both sides. VI: Mờ dần ở hai bên.
            opacity: 0.55 * Math.max(0, Math.min(1, share / 0.14, (1 - share) / 0.1)),
            transform: [{ translateY: top * GAP }],
         }}
      />
   );
});
export function Landscape({ live, color, ground }: { live: boolean; color: string; ground: string }) {
   const [width, setWidth] = useState(0);
   const [time, setTime] = useState(0);
   const may = useMayMove() && live;
   useEffect(() => {
      if (!may) return void (mayMove() || setTime(0));
      // Its own time, not the clock's: that goes on while the line stands still, and the line would jump on starting again.
      // VI: Thời gian của riêng nó, không phải đồng hồ: đồng hồ vẫn chạy lúc đường đứng yên, nên khi trôi lại đường sẽ nhảy.
      const timer = setInterval(() => setTime((time) => time + DRIFT_MS / 1000), DRIFT_MS);
      return () => clearInterval(timer);
   }, [may]);
   return (
      <View
         pointerEvents="none"
         importantForAccessibility="no-hide-descendants"
         onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
         style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: SCENE, overflow: 'hidden' }}
      >
         {Array.from({ length: Math.ceil(width / GAP) }, (_, x) => (
            <Column key={x} x={x} top={lineAt(x, time)} share={(x * GAP) / width} color={color} />
         ))}
         <View style={[StyleSheet.absoluteFill, { backgroundImage: `linear-gradient(${ground}, ${ground}00 45%, ${ground})` }]} />
      </View>
   );
}

// A border that light goes round: of an agent at work, and of what needs the person. It goes first in a rounded view without a border of its
// own, whose `fill` it leaves in the middle. Without motion the light stands still.
// VI: Đường viền có vệt sáng chạy quanh: của agent đang làm việc, và của việc cần người dùng. Đặt đầu tiên trong một view bo góc không có viền
// VI: riêng; phần giữa giữ màu `fill`. Khi không được chuyển động thì vệt sáng đứng yên.
const RINGS = { work: [require('./art/fx-ring-work.png')], ask: [require('./art/fx-ring-ask.png'), require('./art/fx-ring-glow.png')] };
const GLOW = '#ffe0ae';
export function Ring({ kind, color, radius, fill }: { kind: keyof typeof RINGS; color: string; radius: number; fill: string }) {
   const turn = useBeat(kind === 'work' ? 1800 : 2600);
   // The turning square covers the box at any angle: a square tile needs 1.42 times its width, a card, which is wide, up to twice.
   // VI: Hình vuông xoay che kín khung ở mọi góc: ô vuông cần 1,42 lần chiều rộng, còn thẻ, vốn rộng, cần tới hai lần.
   const wide = kind === 'work' ? 142 : 200;
   return (
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: radius, overflow: 'hidden' }]}>
         <Animated.View style={{ position: 'absolute', width: `${wide}%`, aspectRatio: 1, left: `${(100 - wide) / 2}%`, top: '50%', marginTop: `${-wide / 2}%`, transform: [{ rotate: turn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }] }}>
            {RINGS[kind].map((source, index) => (
               <Image key={index} fadeDuration={0} source={source} tintColor={index ? GLOW : color} style={[StyleSheet.absoluteFill, { width: '100%', height: '100%' }]} />
            ))}
         </Animated.View>
         <View style={{ position: 'absolute', inset: 1.5, borderRadius: radius - 1.5 /* off the scale: inside the border */, backgroundColor: fill }} />
      </View>
   );
}
export const Hat = () => <Image accessible={false} source={require('./art/fx-hat.png')} style={{ position: 'absolute', left: 14, top: -9, width: 30, height: 22, transform: [{ rotate: '14deg' }] }} />;
export const Gifts = () => (
   <View pointerEvents="none" importantForAccessibility="no-hide-descendants" style={{ position: 'absolute', right: 22, top: -25 }}>
      <Image source={require('./art/fx-gifts.png')} style={{ width: 109, height: 25 }} />
   </View>
);
