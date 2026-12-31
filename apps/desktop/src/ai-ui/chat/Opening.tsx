// What an agent's tile shows before its first message (DTD-2062), after Tern: the agent's name in large type over a landscape of
// dots that drifts by. The landscape is Flowie's own drawing, made here from two mountain lines; there is no picture file.
// VI: Ô của agent hiện gì trước tin nhắn đầu tiên (DTD-2062), theo Tern: tên agent cỡ lớn trên một phong cảnh bằng chấm trôi chậm.
// VI: Phong cảnh do Flowie tự vẽ, tạo ngay ở đây từ hai đường núi; không có file ảnh nào.
import { useEffect, useRef, useState } from 'react';
import type { AgentId } from '../../ai/types';
import { onBeat } from '../beat';
import { still } from '../motion';
import { AGENT_NAMES, useApp } from '../store';
import { AgentLogo, cn } from '../ui';

const CELL = 7;
const DOT = 1.7;
const HEIGHT = 266;
const FADE_MS = 450;

// How high each line stands at a column, in rows from the top; the first is the one behind. VI: Mỗi đường cao tới đâu ở một cột, tính bằng hàng từ trên xuống; đường đầu nằm phía sau.
const peak = (at: number) => 1 - Math.abs(Math.sin(at));
const LINES = [
   (x: number, time: number) => 23 - 17 * peak(x * 0.029 + time * 0.03 + 0.8) - 5 * peak(x * 0.071 + time * 0.03 + 1.3),
   (x: number, time: number) => 27 - 10 * peak(x * 0.037 + time * 0.07 + 2.1) - 2 * Math.sin(x * 0.11 + time * 0.07),
];

// `drawn` is what stands in each column: from one beat to the next only a few change, and only those are drawn again.
// VI: `drawn` là thứ đang nằm ở mỗi cột: giữa hai nhịp chỉ vài cột đổi, và chỉ các cột đó được vẽ lại.
function draw(canvas: HTMLCanvasElement, time: number, drawn: string[]) {
   const width = canvas.clientWidth;
   const scale = devicePixelRatio;
   if (canvas.width !== Math.round(width * scale)) {
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(HEIGHT * scale);
      drawn.length = 0;
   }
   const ink = canvas.getContext('2d')!;
   ink.setTransform(scale, 0, 0, scale, 0, 0);
   ink.fillStyle = getComputedStyle(canvas).color;
   const rows = Math.floor(HEIGHT / CELL);
   for (let x = 0; x * CELL < width; x++) {
      const [behind, before] = LINES.map((line) => Math.round(line(x, time)));
      if (drawn[x] === `${behind} ${before}`) continue;
      drawn[x] = `${behind} ${before}`;
      ink.clearRect(x * CELL, 0, CELL, HEIGHT);
      for (let y = 0; y < rows; y++) {
         const front = y >= before!;
         const depth = y - (front ? before! : behind!);
         if (depth < 0) continue;
         // Two full rows make the line itself; under it only every few dots. VI: Hai hàng kín là chính đường núi; bên dưới chỉ còn vài chấm thưa.
         const gap = front ? 2 : 3;
         if (depth > 1 && (x % gap || depth % gap)) continue;
         ink.globalAlpha = depth > 1 ? 0.5 : front ? 0.95 : 0.7;
         ink.fillRect(x * CELL, y * CELL, DOT, DOT);
      }
   }
}

export function Landscape({ visible, className }: { visible: boolean; className: string }) {
   const canvas = useRef<HTMLCanvasElement>(null);
   const dark = useApp((state) => state.dark);
   const theme = useApp((state) => state.theme);
   // Drawn only while it is in sight, and one still picture when the system asks for less motion.
   // Every beat is enough: the lines snap to the dots, so drawing more often would change nothing.
   // VI: Chỉ vẽ khi đang nhìn thấy, và chỉ một hình đứng yên khi hệ thống yêu cầu giảm chuyển động.
   // VI: Vẽ mỗi nhịp là đủ: đường núi bám theo lưới chấm nên vẽ dày hơn cũng không khác gì.
   useEffect(() => {
      if (!visible) return;
      const drawn: string[] = [];
      const step = () => canvas.current!.clientWidth && draw(canvas.current!, still() ? 0 : performance.now() / 1000, drawn);
      const observer = new ResizeObserver(step);
      observer.observe(canvas.current!);
      const stop = still() ? undefined : onBeat(step);
      return () => {
         observer.disconnect();
         stop?.();
      };
   }, [visible, dark, theme]);
   return <canvas ref={canvas} data-landscape className={cn('landscape pointer-events-none absolute inset-x-0 w-full text-muted-foreground', className)} style={{ height: HEIGHT }} />;
}

// Stands on the message box. Once the first message is sent the name fades and the landscape stays, faint, behind the words.
// VI: Đứng trên ô nhập. Gửi tin đầu tiên xong thì tên mờ dần, còn phong cảnh ở lại, nhạt, phía sau chữ.
// `project`: where the chat is, under the agent's name. VI: `project`: chat thuộc đâu, nằm dưới tên agent.
export function Opening({ agent, project, on, visible }: { agent: AgentId; project: string; on: boolean; visible: boolean }) {
   const version = useApp((state) => state.agents.find(({ id }) => id === agent)?.version);
   const [there, setThere] = useState(on);
   useEffect(() => {
      if (on) return setThere(true);
      const timer = setTimeout(() => setThere(false), FADE_MS);
      return () => clearTimeout(timer);
   }, [on]);
   return (
      <div data-opening={on || undefined} className="pointer-events-none relative h-0 shrink-0">
         {/* Behind the pane's words: the pane is `isolate`. VI: Nằm sau chữ của pane: pane có `isolate`. */}
         {/* In a started chat it ends at the message box, which lets through what is behind it. VI: Khi đã chat, nó dừng ở mép ô nhập, vì ô nhập trong mờ. */}
         <div className={cn('absolute inset-x-0 bottom-0 -z-10', !on && 'opacity-60 [clip-path:inset(-200px_0_0)]')}>
            <Landscape visible={visible} className={cn('-bottom-24', !on && '[--clear:0px_0px_at_0_0]!')} />
         </div>
         {(on || there) && (
            <div aria-hidden={!on || undefined} className={cn('opening opening-name absolute inset-x-0 bottom-[88px] flex items-center justify-center gap-[0.45em] px-5 text-[clamp(22px,7.5cqw,44px)] leading-none', !on && 'opacity-0')} style={{ transitionDuration: `${FADE_MS}ms` }}>
               <AgentLogo agent={agent} className="size-[1em]!" />
               <div data-opening-name className="min-w-0">
                  <div className="truncate pb-[0.08em] font-semibold tracking-[-0.045em] text-foreground">{AGENT_NAMES[agent]}</div>
                  <div data-opening-project className="truncate text-[13px] leading-tight text-muted-foreground">{[project, version].filter(Boolean).join(' · ')}</div>
               </div>
            </div>
         )}
      </div>
   );
}
