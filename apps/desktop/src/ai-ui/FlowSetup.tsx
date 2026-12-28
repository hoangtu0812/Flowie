// Setting up the flows of a project (DTD-2282): a free drawing board. A flow is steps with a place and lines between them; nothing
// about its shape is fixed. An agent can propose a flow, which shows on the board with what differs until the person takes it over.
// VI: Thiết lập các quy trình của một dự án (DTD-2282): một bảng vẽ tự do. Một quy trình là các bước có chỗ đứng và các dây nối; hình dạng
// VI: không bị cố định. Agent đề xuất được một quy trình, hiện trên bảng kèm phần khác biệt cho tới khi người dùng áp dụng.
import { ArrowRight, ArrowUp, BookText, Brain, Check, ChevronDown, CircleCheck, Copy, Eye, FilePen, FolderSearch, Gauge, GripVertical, Layers, Lock, Maximize2, Minus, PanelRight, Play, Plus, Redo2, Repeat2, ShieldQuestion, SignalHigh, SignalLow, SignalMedium, SlidersHorizontal, Sparkles, Split, Square, Star, Trash2, TriangleAlert, Undo2, UserCheck, WandSparkles, Workflow, Zap, Crown, type LucideIcon } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent as Pressed, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { Tier } from '../ai/accounts';
import { after, find, from, holds, into, KINDS, MOST_ROUNDS, nameOf, type Flow, type FlowLink, type FlowStep, type StepAccess, type StepKind, type Words } from '../ai/flow';
import { add, advice, arrange, compare, curve, drop, GAP, grid, HIGH, join, kindsOf, twin, wideOf, WIDE, type Board, type Field, type Placed, type Where } from '../ai/flow-edit';
import type { Builder } from '../ai/flow-propose';
import type { AgentId } from '../ai/types';
import { CLAUDE_EFFORTS, effortLabel } from './chat/Composer';
import { Chip, Glyph, iconOf, ICONS, STATES } from './flow-parts';
import { allowTrial, askModels, build, change, edit, goTo, refuse, shown, startTrial, stepTrial, stopBuild, take, undo, unused, useOffered, type Offer, type Setup } from './flow-setup';
import { AGENT_NAMES, useApp, useSay, useUsableAgents } from './store';
import { AgentLogo, Button, cn, IconButton, Popover } from './ui';

type Say = ReturnType<typeof useSay>;
const HINTS: Record<StepKind, Words> = {
   in: { vi: 'Đọc task, chia việc, viết đề bài', en: 'Reads the task, shares out the work, writes the briefs' },
   ba: { vi: 'Làm rõ yêu cầu trước khi code', en: 'Makes the request clear before any code' },
   code: { vi: 'Viết code và test trong worktree riêng', en: 'Writes code and tests in a worktree of its own' },
   rc: { vi: 'Đọc thay đổi, trả lại nếu chưa đạt', en: 'Reads the change, sends it back when not good enough' },
   rs: { vi: 'Phân quyền, lộ dữ liệu, khoá bí mật', en: 'Access checks, exposed data, secrets' },
   test: { vi: 'Test tự động và thử màn hình', en: 'Automatic tests and a look at the screens' },
   doc: { vi: 'Tài liệu, ghi chú phát hành', en: 'Documents, release notes' },
   cmd: { vi: 'Build, chờ CI, script của dự án', en: 'A build, waiting for CI, a script of the project' },
   gate: { vi: 'Quy trình dừng lại chờ bạn bấm', en: 'The flow stops until you press' },
   dep: { vi: 'Luôn cần bạn duyệt trước khi chạy', en: 'Always needs your approval before it starts' },
   own: { vi: 'Bạn đặt tên, chọn icon, viết hướng dẫn', en: 'You name it, choose its icon, write the instructions' },
};
const KIND_LIST = Object.keys(KINDS) as StepKind[];
const LINKS: Record<FlowLink['kind'], [LucideIcon, Words, Words]> = {
   ok: [CircleCheck, { vi: 'Khi xong', en: 'When done' }, { vi: 'Bước trước xong và đạt thì đi tiếp', en: 'Goes on when the step before is done and good' }],
   fail: [Undo2, { vi: 'Khi chưa đạt', en: 'When not good enough' }, { vi: 'Trả việc lại để sửa, có giới hạn số vòng', en: 'Sends the work back, a limited number of rounds' }],
   if: [Split, { vi: 'Theo điều kiện', en: 'On a condition' }, { vi: 'Trưởng nhóm xét điều kiện bạn viết', en: 'The lead judges the condition you write' }],
};
const ACCESS: Record<StepAccess, [LucideIcon, Words, Words]> = {
   read: [Eye, { vi: 'Chỉ đọc', en: 'Read only' }, { vi: 'Đọc mã, không sửa được gì', en: 'Reads the code, changes nothing' }],
   ask: [ShieldQuestion, { vi: 'Hỏi trước', en: 'Ask first' }, { vi: 'Hỏi trước khi sửa file và chạy lệnh', en: 'Asks before it changes files or runs commands' }],
   edit: [FilePen, { vi: 'Tự sửa file', en: 'Edit files' }, { vi: 'Tự sửa file trong worktree, lệnh khác vẫn hỏi', en: 'Changes files in the worktree, asks for commands' }],
   auto: [Sparkles, { vi: 'Tự động', en: 'Automatic' }, { vi: 'Tự duyệt lệnh an toàn, chặn hoặc hỏi lệnh rủi ro', en: 'Allows safe commands, blocks or asks about risky ones' }],
   full: [Zap, { vi: 'Toàn quyền', en: 'Full access' }, { vi: 'Không bao giờ hỏi. Chỉ dùng với task bạn tin', en: 'Never asks. Only for tasks you trust' }],
};
const TIERS: Record<Tier, [LucideIcon, Words]> = {
   cheap: [SignalLow, { vi: 'Nhanh, rẻ', en: 'Quick, cheap' }], good: [SignalMedium, { vi: 'Việc hằng ngày', en: 'Everyday work' }],
   strong: [SignalHigh, { vi: 'Việc khó', en: 'Hard work' }], strongest: [Crown, { vi: 'Mạnh nhất, tốn nhất', en: 'Strongest, costs most' }],
};
const FIELD_NAMES: Record<Field, Words> = {
   kind: { vi: 'Loại', en: 'Kind' }, name: { vi: 'Tên', en: 'Name' }, icon: { vi: 'Icon', en: 'Icon' }, agent: { vi: 'Agent', en: 'Agent' }, model: { vi: 'Model', en: 'Model' }, tier: { vi: 'Bậc model', en: 'Model tier' },
   effort: { vi: 'Mức suy nghĩ', en: 'Thinking' }, access: { vi: 'Quyền', en: 'Access' }, when: { vi: 'Khi nào chạy', en: 'When it runs' }, join: { vi: 'Nhiều nhánh vào', en: 'Several branches in' },
   hold: { vi: 'Chờ bạn duyệt', en: 'Waits for you' }, what: { vi: 'Hướng dẫn', en: 'Instructions' },
};
const FAIL_WORDS = (rounds = 3): Words => ({ vi: `Chưa đạt · tối đa ${rounds} vòng`, en: `Not good enough · ${rounds} rounds at most` });

// What a step runs on, by name when the agent's list is known. VI: Bước chạy bằng gì, theo tên khi đã biết danh sách của agent.
function useModelName(step: FlowStep, say: Say) {
   const offered = useOffered((all) => step.agent && all[step.agent]);
   useEffect(() => step.agent && askModels(step.agent), [step.agent]);
   const id = step.model ?? (step.tier && offered?.tiers?.[step.tier]);
   return offered?.models.find(({ value }) => value === id)?.label ?? step.model ?? (step.tier ? say(TIERS[step.tier][1]) : '');
}

export function FlowSetup({ project, place, setup, visible }: { project: string; place: string; setup: Setup; visible: boolean }) {
   const say = useSay();
   const lang = useApp((state) => state.lang);
   const root = useRef<HTMLDivElement>(null);
   const board = useRef<BoardHands>(null);
   const flow = setup.flows[setup.at]!;
   const live = !setup.offer && !setup.trial;
   const asks = setup.trial && flow.steps.some(({ id }) => setup.trial!.state[id] === 'ask');
   useEffect(() => {
      if (!visible || !setup.trial || setup.trial.end || asks) return;
      const timer = setInterval(() => stepTrial(project), 850);
      return () => clearInterval(timer);
   }, [project, visible, !setup.trial || setup.trial.end || asks]);
   const put = (kind: StepKind, where?: Where) =>
      edit(project, (own) => {
         const early = where ?? (find(own, setup.pick) ? { after: setup.pick } : {});
         const { id } = add(own, kind, lang, early);
         return { pick: id, wire: '', side: 'set', hide: false, reveal: id };
      });
   const keys = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (target.closest('input, textarea, [role=listbox], [role=menu]')) return;
      const command = event.ctrlKey || event.metaKey;
      const move = { ArrowRight: [10, 0], ArrowLeft: [-10, 0], ArrowDown: [0, 10], ArrowUp: [0, -10] }[event.key];
      const step = target.closest<HTMLElement>('[data-board-step]')?.dataset.boardStep;
      if (command && event.key.toLowerCase() === 'z') undo(project, event.shiftKey ? 'redo' : 'past');
      else if (command && event.key.toLowerCase() === 'y') undo(project, 'redo');
      else if (/^(Delete|Backspace)$/.test(event.key) && live && (setup.pick || setup.wire)) {
         // Before the step that has the keys goes, so an Undo pressed at once is heard. VI: Làm trước khi bước đang giữ phím biến mất, để Hoàn tác bấm ngay sau đó vẫn được nhận.
         board.current?.focus();
         edit(project, (own) => (setup.pick ? drop(own, setup.pick) : void (own.links = own.links.filter(({ id }) => id !== setup.wire)), { pick: '', wire: '' }));
      } else if (move && step && live && !command && !event.altKey) edit(project, (own) => void Object.assign(find(own, step)!, { x: (find(own, step) as Placed).x + move[0]!, y: (find(own, step) as Placed).y + move[1]! }), `move ${step}`);
      else return;
      event.preventDefault();
      event.stopPropagation();
      // The step that had the keys may be gone. VI: Bước đang giữ phím có thể vừa biến mất.
      requestAnimationFrame(() => root.current?.contains(document.activeElement) || board.current?.focus());
   };
   const hints = advice(flow);
   return (
      <div ref={root} data-flow-setup onKeyDown={keys} className="flex min-h-0 flex-1 flex-col">
         <div role="group" aria-label={say({ vi: 'Các quy trình của dự án', en: 'The flows of this project' })} className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-border py-1.5 pr-2.5 pl-3.5 [scrollbar-width:none]">
            {setup.flows.map((one, index) => (
               <button key={index} type="button" data-flow-tab={index} aria-pressed={index === setup.at} onClick={() => goTo(project, index)} className={cn('flow-tab', index === setup.at && 'bg-foreground/10 text-foreground')}>
                  {one.main && <Star aria-label={say({ vi: 'mặc định', en: 'default' })} className="size-3.5" />}
                  {one.name}
               </button>
            ))}
            <button type="button" className="flow-tab" onClick={() => {
               change(project, { offer: undefined, trial: undefined });
               edit(project, (_, flows) => (flows.push({ name: unused(say({ vi: 'Quy trình mới', en: 'New flow' }), flows), use: '', steps: [], links: [] }), { at: flows.length - 1, pick: '', wire: '', fit: setup.fit + 1 }));
            }}>
               <Plus className="size-3.5" />{say({ vi: 'Quy trình mới', en: 'New flow' })}
            </button>
            <span className="flex-1" />
            <IconButton label={say({ vi: 'Hoàn tác (Ctrl+Z)', en: 'Undo (Ctrl+Z)' })} disabled={!live || !setup.past.length} onClick={() => undo(project)}><Undo2 /></IconButton>
            <IconButton label={say({ vi: 'Làm lại (Ctrl+Shift+Z)', en: 'Redo (Ctrl+Shift+Z)' })} disabled={!live || !setup.redo.length} onClick={() => undo(project, 'redo')}><Redo2 /></IconButton>
            <IconButton label={setup.hide ? say({ vi: 'Hiện khung bên', en: 'Show the side panel' }) : say({ vi: 'Ẩn khung bên để bảng vẽ rộng hơn', en: 'Hide the side panel for a wider board' })} onClick={() => change(project, { hide: !setup.hide, fit: setup.fit + 1 })}><PanelRight /></IconButton>
         </div>
         <div role="group" aria-label={say({ vi: 'Kéo bước xuống bảng vẽ', en: 'Drag a step onto the board' })} className="flex shrink-0 gap-1 overflow-x-auto border-b border-border px-3.5 py-1.5 [scrollbar-width:none]">
            {KIND_LIST.map((kind) => (
               <button
                  key={kind} type="button" data-new-step={kind} disabled={!live}
                  title={say({ vi: `${HINTS[kind].vi}. Kéo xuống bảng vẽ hoặc bấm để thêm`, en: `${HINTS[kind].en}. Drag it onto the board, or press to add it` })}
                  onPointerDown={(event) => board.current?.bring(event, kind)}
                  onClick={() => board.current?.moved() || put(kind)}
                  className="flex h-8 shrink-0 cursor-grab touch-none items-center gap-[7px] rounded-[9px] pr-2.5 pl-[5px] whitespace-nowrap hover:bg-foreground/7 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring disabled:opacity-40"
               >
                  <Chip step={{ kind }} className="size-6 rounded-[7px] [&_svg]:size-3.5" />
                  {say(KINDS[kind].name)}
               </button>
            ))}
         </div>
         <div className={cn('flow-work', setup.hide && 'wide')}>
            <Canvas hands={board} project={project} setup={setup} live={live} onPut={put}>
               <Offered project={project} setup={setup} />
               {live && setup.side !== 'set' && !!hints.length && (
                  <button type="button" onClick={() => change(project, { side: 'set', hide: false, pick: '', wire: '' })} className="glass absolute right-3 bottom-3 flex h-8 items-center gap-[7px] rounded-[10px] px-3">
                     <TriangleAlert className="size-3.5 text-agent-question" />{say({ vi: `${hints.length} điều nên xem lại`, en: hints.length === 1 ? '1 thing to look at' : `${hints.length} things to look at` })}
                  </button>
               )}
            </Canvas>
            {!setup.hide && (
               <aside className="flow-side" aria-label={say({ vi: 'Khung bên', en: 'Side panel' })}>
                  <div role="group" aria-label={say({ vi: 'Khung bên', en: 'Side panel' })} className="mx-3 mt-2.5 mb-2 flex shrink-0 rounded-lg border border-border p-0.5">
                     {([['ai', Sparkles, { vi: 'Nhờ agent dựng', en: 'Ask an agent' }], ['set', SlidersHorizontal, { vi: 'Chi tiết', en: 'Details' }]] as const).map(([side, Icon, words]) => (
                        <button key={side} type="button" aria-pressed={setup.side === side} onClick={() => change(project, { side })} className={cn('flex h-[26px] flex-1 items-center justify-center gap-1.5 rounded-md focus-visible:outline-2 focus-visible:outline-ring', setup.side === side ? 'bg-foreground/11 text-foreground' : 'text-muted-foreground hover:text-foreground')}>
                           <Icon className="size-3.5" />{say(words)}
                        </button>
                     ))}
                  </div>
                  {setup.side === 'ai' ? <Helper project={project} place={place} setup={setup} /> : (
                     <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3.5 pt-1 pb-4 [scrollbar-width:thin]">
                        {setup.offer ? <Differences now={flow} offer={setup.offer} />
                           : setup.trial ? <p className="m-0 text-muted-foreground">{say({ vi: 'Đang chạy thử. Dừng để sửa tiếp.', en: 'A trial is running. Stop it to go on editing.' })}</p>
                           : <Details key={setup.pick || setup.wire || `flow ${setup.at}`} project={project} setup={setup} flow={flow} hints={hints} />}
                     </div>
                  )}
               </aside>
            )}
         </div>
      </div>
   );
}

/* ---- the board ---- */
type BoardHands = { bring: (event: Pressed, kind: StepKind) => void; moved: () => boolean; focus: () => void };
type View = { x: number; y: number; z: number };
type Drag = { kind: 'link'; a: string; x: number; y: number; over?: string } | { kind: 'move'; id: string; x: number; y: number } | { kind: 'new'; step: StepKind; left: number; top: number; inside: boolean; over?: string };

function Canvas({ hands, project, setup, live, onPut, children }: { hands: React.RefObject<BoardHands | null>; project: string; setup: Setup; live: boolean; onPut: (kind: StepKind, where?: Where) => void; children: ReactNode }) {
   const say = useSay();
   const box = useRef<HTMLDivElement>(null);
   const [view, setView] = useState<View>({ x: 0, y: 0, z: 1 });
   const eye = useRef(view);
   eye.current = view;
   const [drag, setDrag] = useState<Drag>();
   const [menu, setMenu] = useState<Where & { left: number; top: number }>();
   // The press that ends a drag is not a press on what lies under it. VI: Cú nhả kết thúc việc kéo không phải là bấm vào thứ nằm dưới.
   const swallow = useRef(false);
   const base = shown(setup);
   const flow: Board = drag?.kind === 'move' ? { ...base, steps: base.steps.map((one) => (one.id === drag.id ? { ...one, x: drag.x, y: drag.y } : one)) } : base;
   const own = setup.flows[setup.at]!;
   const marks = setup.offer && !setup.offer.fresh ? compare(own, setup.offer.flow) : undefined;

   // By itself it stays large enough to read, from the first step on; the button shows all of it. VI: Khi tự chỉnh thì vẫn đủ lớn để đọc, tính từ bước đầu; bấm nút thì hiện hết.
   const fit = useCallback((least = 0.6) => {
      const { clientWidth: wide = 0, clientHeight: high = 0 } = box.current ?? {};
      if (!wide) return;
      const { steps, links } = base;
      if (!steps.length) return setView({ x: wide / 2, y: high / 2, z: 1 });
      const curves = links.map((link) => curve(base, link).y);
      const [left, right] = [Math.min(...steps.map(({ x }) => x)), Math.max(...steps.map((one) => one.x + wideOf(one)))];
      const [top, foot] = [Math.min(...steps.map(({ y }) => y), ...curves) - 12, Math.max(...steps.map(({ y }) => y + HIGH), ...curves) + 12];
      const z = Math.max(least, Math.min(1.1, (wide - 56) / (right - left), (high - 90) / (foot - top)));
      setView({ z, x: (right - left) * z > wide - 40 ? 24 - left * z : (wide - (right + left) * z) / 2, y: (high - (top + foot) * z) / 2 });
   }, [base]);
   const latest = useRef(fit);
   latest.current = fit;
   useLayoutEffect(() => latest.current(), [setup.fit, setup.at]);
   useEffect(() => {
      // Its size settles a moment after the tile opens or grows. VI: Kích thước của nó ổn định sau khi ô mở hoặc phóng to một chút.
      const observer = new ResizeObserver(() => latest.current());
      observer.observe(box.current!);
      return () => observer.disconnect();
   }, []);
   useEffect(() => {
      const one = setup.reveal && find(base, setup.reveal);
      if (!one || !box.current) return;
      const { x, y } = one as Placed;
      const { clientWidth: wide, clientHeight: high } = box.current;
      setView((now) => {
         const [left, top] = [x * now.z + now.x, y * now.z + now.y];
         const [w, h] = [wideOf(one) * now.z, HIGH * now.z];
         return { ...now, x: now.x + (left < 10 ? 24 - left : left + w > wide - 10 ? wide - 34 - left - w : 0), y: now.y + (top < 10 ? 24 - top : top + h > high - 60 ? high - 84 - top - h : 0) };
      });
      change(project, { reveal: undefined });
   }, [setup.reveal]);
   const zoom = useCallback((by: number, at?: { clientX: number; clientY: number }) => {
      const { left, top, width, height } = box.current!.getBoundingClientRect();
      const [x, y] = at ? [at.clientX - left, at.clientY - top] : [width / 2, height / 2];
      setView((now) => {
         const z = Math.max(0.35, Math.min(1.8, now.z * by));
         return { z, x: x - ((x - now.x) * z) / now.z, y: y - ((y - now.y) * z) / now.z };
      });
   }, []);
   useEffect(() => {
      // Not passive, so the app does not zoom as well. VI: Không để passive, để app không phóng to theo.
      const wheel = (event: WheelEvent) => {
         if (!event.ctrlKey && !event.metaKey) return;
         event.preventDefault();
         zoom(event.deltaY < 0 ? 1.12 : 1 / 1.12, event);
      };
      const area = box.current!;
      area.addEventListener('wheel', wheel, { passive: false });
      return () => area.removeEventListener('wheel', wheel);
   }, [zoom]);

   const world = ({ clientX, clientY }: { clientX: number; clientY: number }) => {
      const { left, top } = box.current!.getBoundingClientRect();
      return [(clientX - left - eye.current.x) / eye.current.z, (clientY - top - eye.current.y) / eye.current.z] as const;
   };
   const under = ([x, y]: readonly [number, number], not: string) => own.steps.find((one) => one.id !== not && x > one.x - 14 && x < one.x + wideOf(one) + 14 && y > one.y - 12 && y < one.y + HIGH + 12)?.id;
   const nearest = ([x, y]: readonly [number, number]) => own.links.find((link) => {
      if (link.kind === 'fail') return false;
      const middle = curve(own, link);
      return Math.hypot(middle.x - x, middle.y - y) < 34;
   })?.id;
   // Follows one press until it is let go; Escape gives it up. VI: Theo một cú nhấn cho tới khi nhả; Escape thì bỏ.
   const follow = (event: Pressed, move: (event: PointerEvent) => void, end: (event: PointerEvent, moved: boolean) => void) => {
      const { clientX, clientY, pointerId } = event;
      const over = new AbortController();
      const { signal } = over;
      let moved = false;
      swallow.current = false;
      const stop = () => {
         over.abort();
         setDrag(undefined);
         swallow.current = moved;
         setTimeout(() => (swallow.current = false));
      };
      addEventListener('pointermove', (next) => {
         if (next.pointerId !== pointerId || (!moved && Math.hypot(next.clientX - clientX, next.clientY - clientY) <= 4)) return;
         moved = true;
         move(next);
      }, { signal });
      addEventListener('pointerup', (next) => next.pointerId === pointerId && (stop(), end(next, moved)), { signal });
      addEventListener('pointercancel', stop, { signal });
      addEventListener('keydown', (key) => key.key === 'Escape' && moved && (key.stopImmediatePropagation(), key.preventDefault(), stop()), { signal, capture: true });
   };
   hands.current = {
      moved: () => swallow.current,
      focus: () => box.current?.focus({ preventScroll: true }),
      bring: (event, kind) => {
         if (event.button || !live) return;
         const spot = (next: PointerEvent) => {
            const { left, right, top, bottom } = box.current!.getBoundingClientRect();
            const inside = next.clientX > left && next.clientX < right && next.clientY > top && next.clientY < bottom;
            return { inside, over: inside ? nearest(world(next)) : undefined };
         };
         follow(event, (next) => setDrag({ kind: 'new', step: kind, left: next.clientX, top: next.clientY, ...spot(next) }), (next, moved) => {
            const { inside, over } = spot(next);
            const [x, y] = world(next);
            if (moved && inside) onPut(kind, over ? { on: over } : { x: x - WIDE / 2, y: y - HIGH / 2 });
         });
      },
   };
   const pan = (event: Pressed) => {
      if (event.button || (event.target as Element).closest('button, [data-port], .glass')) return;
      const before = eye.current;
      const wire = (event.target as SVGElement).dataset.hit;
      box.current!.focus({ preventScroll: true });
      follow(event, (next) => setView({ ...before, x: before.x + next.clientX - event.clientX, y: before.y + next.clientY - event.clientY }), (_, moved) => {
         if (!moved && live) change(project, wire ? { wire, pick: '', side: 'set', hide: false } : { pick: '', wire: '' });
      });
   };
   const grab = (event: Pressed, one: Placed) => {
      if (event.button || !live) return;
      const [x, y] = world(event);
      const place = (next: PointerEvent) => {
         const [u, v] = world(next);
         return { x: grid(one.x + u - x), y: grid(one.y + v - y) };
      };
      follow(event, (next) => setDrag({ kind: 'move', id: one.id, ...place(next) }), (next, moved) => moved && edit(project, (board) => void Object.assign(find(board, one.id)!, place(next))));
   };
   const pull = (event: Pressed, one: Placed) => {
      if (event.button) return;
      event.stopPropagation();
      follow(event, (next) => {
         const [x, y] = world(next);
         setDrag({ kind: 'link', a: one.id, x, y, over: under([x, y], one.id) });
      }, (next, moved) => {
         const [x, y] = world(next);
         const to = moved && under([x, y], one.id);
         if (to) return edit(project, (board) => ({ wire: join(board, one.id, to)!.id, pick: '', side: 'set', hide: false }));
         const { left, top } = box.current!.getBoundingClientRect();
         setMenu({ after: one.id, x: moved ? x : one.x + wideOf(one) + GAP, y: moved ? y - HIGH / 2 : one.y, left: next.clientX - left, top: next.clientY - top });
      });
   };
   const choose = (id: string) => swallow.current || !live || change(project, { pick: id, wire: '', side: 'set', hide: false, reveal: id });

   const { trial } = setup;
   const placed: [number, number][] = [];
   const lines = flow.links.map((link) => {
      const line = curve(flow, link);
      const selected = live && setup.wire === link.id;
      const words = link.kind === 'fail' ? say(FAIL_WORDS(link.rounds)) : link.kind === 'if' ? say({ vi: `Nếu ${link.text || '…'}`, en: `If ${link.text || '…'}` }) : selected ? say(LINKS.ok[1]) : '';
      let top = line.y;
      if (words) {
         while (placed.some(([x, y]) => Math.abs(x - line.x) < 160 && Math.abs(y - top) < 23)) top -= 24;
         placed.push([line.x, top]);
      }
      const back = trial?.back === link.id;
      const look = link.kind === 'fail' ? cn('loop', back && 'on') : trial?.taken[link.id] ? (trial.state[link.b] === 'run' ? 'live' : 'done') : link.kind === 'if' && !trial ? 'cond' : '';
      return { link, line, top, words, selected, back, look, added: marks?.newLinks.includes(link.id) };
   });
   const nameAt = (id: string) => say(nameOf(find(flow, id)!));
   const start = drag?.kind === 'link' ? (find(own, drag.a) as Placed) : undefined;
   return (
      <div
         ref={box} data-flow-board tabIndex={-1} role="group" aria-label={say({ vi: 'Bảng vẽ', en: 'The board' })} onPointerDown={pan}
         className="flow-board" style={{ backgroundPosition: `${view.x}px ${view.y}px`, backgroundSize: `${20 * view.z}px ${20 * view.z}px` }}
      >
         <div className="flow-world" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.z})` }}>
            <svg aria-hidden width="1" height="1" className="flow-lines absolute top-0 left-0 overflow-visible">
               {lines.map(({ link, line, selected, look, added }) => (
                  <g key={link.id} data-board-line={link.id} data-look={look} className={cn(selected && 'picked', added && 'added')}>
                     <path d={line.d} className={look} />
                     <path d={line.tip} className={cn(look, 'tip')} />
                     {live && <path d={line.d} data-hit={link.id} className="hit" />}
                  </g>
               ))}
               {start && drag?.kind === 'link' && (() => {
                  const [x, y] = [start.x + wideOf(start), start.y + HIGH / 2];
                  return <path className="live" d={`M${x} ${y}C${(x + drag.x) / 2} ${y} ${(x + drag.x) / 2} ${drag.y} ${drag.x} ${drag.y}`} />;
               })()}
            </svg>
            {marks && own.steps.filter(({ id }) => marks.gone.includes(id)).map((one) => <Box key={`gone ${one.id}`} flow={own} step={one} mark="gone" />)}
            {flow.steps.map((one) => (
               <Box
                  key={one.id} flow={flow} step={one} state={trial && (trial.state[one.id] ?? 'idle')} pressed={live && setup.pick === one.id} over={drag?.kind === 'link' && drag.over === one.id}
                  mark={marks?.added.includes(one.id) ? 'new' : marks?.changed[one.id] ? 'changed' : undefined}
                  onPress={() => choose(one.id)} onGrab={(event) => grab(event, one)} onPull={live ? (event) => pull(event, one) : undefined}
               />
            ))}
            {lines.map(({ link, line, top, words, selected, back }) => words ? (
               <button
                  key={link.id} type="button" data-line-label={link.id} disabled={!live} onClick={() => change(project, { wire: link.id, pick: '', side: 'set', hide: false })}
                  aria-label={say({ vi: `Dây từ ${nameAt(link.a)} tới ${nameAt(link.b)}: ${words}`, en: `The line from ${nameAt(link.a)} to ${nameAt(link.b)}: ${words}` })}
                  className={cn('flow-label', selected && 'picked', link.kind === 'fail' && 'back', back && 'on')} style={{ left: line.x, top }}
               >
                  {(() => { const Icon = LINKS[link.kind][0]; return <Icon />; })()}{words}
               </button>
            ) : live && (
               <button
                  key={link.id} type="button" data-insert={link.id} className={cn('flow-plus', drag?.kind === 'new' && drag.over === link.id && 'over')} style={{ left: line.x, top: line.y }}
                  aria-label={say({ vi: `Thêm bước giữa ${nameAt(link.a)} và ${nameAt(link.b)}`, en: `Add a step between ${nameAt(link.a)} and ${nameAt(link.b)}` })} title={say({ vi: 'Thêm bước vào giữa', en: 'Add a step in between' })}
                  onClick={() => setMenu({ on: link.id, left: line.x * view.z + view.x, top: line.y * view.z + view.y })}
               >
                  <Plus />
               </button>
            ))}
         </div>
         {!flow.steps.length && <p className="pointer-events-none absolute inset-0 m-0 grid place-items-center p-5 text-center text-muted-foreground">{say({ vi: 'Bảng vẽ đang trống. Kéo một bước xuống đây, hoặc nhờ agent dựng.', en: 'The board is empty. Drag a step here, or ask an agent to build it.' })}</p>}
         {children}
         <div role="group" aria-label={say({ vi: 'Thu phóng', en: 'Zoom' })} className="glass absolute bottom-3 left-3 flex cursor-default items-center gap-0.5 rounded-[10px] p-1">
            <IconButton label={say({ vi: 'Thu nhỏ', en: 'Zoom out' })} className="size-6" onClick={() => zoom(1 / 1.2)}><Minus /></IconButton>
            <b data-zoom className="w-10 text-center text-xs font-medium text-muted-foreground tabular-nums">{Math.round(view.z * 100)}%</b>
            <IconButton label={say({ vi: 'Phóng to', en: 'Zoom in' })} className="size-6" onClick={() => zoom(1.2)}><Plus /></IconButton>
            <IconButton label={say({ vi: 'Vừa khung', en: 'Fit it all' })} className="size-6" onClick={() => fit(0.35)}><Maximize2 /></IconButton>
            <IconButton label={say({ vi: 'Xếp gọn', en: 'Tidy up' })} className="size-6" disabled={!live || !own.steps.length} onClick={() => edit(project, (board) => (arrange(board), { fit: setup.fit + 1 }))}><WandSparkles /></IconButton>
         </div>
         {menu && (
            <div className="absolute size-px" style={{ left: menu.left, top: menu.top }}>
               <Popover open onClose={() => (setMenu(undefined), box.current?.focus({ preventScroll: true }))} className="top-3 left-0 max-h-[560px] w-[300px]">
                  <Choices
                     menu label={menu.after ? say({ vi: 'Thêm bước kế tiếp', en: 'Add the next step' }) : say({ vi: 'Thêm bước vào giữa', en: 'Add a step in between' })}
                     options={KIND_LIST.map((kind) => ({ value: kind, label: say(KINDS[kind].name), note: say(HINTS[kind]), icon: <Chip step={{ kind }} /> }))}
                     onPick={(kind) => {
                        const { left: _l, top: _t, ...where } = menu;
                        setMenu(undefined);
                        onPut(kind as StepKind, where);
                     }}
                  />
               </Popover>
            </div>
         )}
         {drag?.kind === 'new' && createPortal(
            <div aria-hidden data-flow-ghost className={cn('flow-ghost', drag.inside && 'in')} style={{ left: drag.left + 6, top: drag.top + 6 }}><Chip step={{ kind: drag.step }} className="size-6 rounded-[7px] [&_svg]:size-3.5" />{say(KINDS[drag.step].name)}</div>,
            document.body
         )}
      </div>
   );
}

function Box({ flow, step, state, pressed = false, over, mark, onPress, onGrab, onPull }: { flow: Board; step: Placed; state?: 'idle' | 'run' | 'ask' | 'done' | 'skip'; pressed?: boolean; over?: boolean; mark?: 'new' | 'changed' | 'gone'; onPress?: () => void; onGrab?: (event: Pressed) => void; onPull?: (event: Pressed) => void }) {
   const say = useSay();
   const name = say(nameOf(step));
   const model = useModelName(step, say);
   const gate = step.kind === 'gate';
   const Icon = iconOf(step);
   const waits = state !== 'done' && holds(flow, step);
   const marked = mark && say({ new: { vi: 'bước mới', en: 'new step' }, changed: { vi: 'bước đổi', en: 'changed step' }, gone: { vi: 'bước bỏ', en: 'removed step' } }[mark]);
   const label = [name, gate ? say({ vi: 'chốt bạn duyệt', en: 'waits for your approval' }) : step.agent && AGENT_NAMES[step.agent], model, waits && say({ vi: 'chờ bạn duyệt trước khi chạy', en: 'needs your approval before it starts' }), step.when === 'lead' && say({ vi: 'chỉ khi cần', en: 'only when needed' }), state && say(STATES[state]), marked].filter(Boolean).join(', ');
   return (
      <div className={cn('flow-box', mark)} style={{ left: step.x, top: step.y, width: wideOf(step), height: HIGH }}>
         <button
            type="button" data-board-step={mark === 'gone' ? undefined : step.id} data-gone={mark === 'gone' ? step.id : undefined} data-state={state} data-ask={state === 'ask' || undefined} aria-pressed={pressed} aria-label={label} title={name} disabled={mark === 'gone'}
            onPointerDown={onGrab} onClick={onPress} className={cn('flow-step', gate && 'gate', step.when === 'lead' && 'optional', over && 'over')}
         >
            {gate ? (
               <>
                  {state === 'done' ? <Check className="size-[18px] text-agent-done" /> : <Icon className="size-[18px] text-agent-question" />}
                  <small className="max-w-full truncate text-foreground!">{name}</small>
               </>
            ) : (
               <>
                  <Chip step={step} />
                  <span className="flex min-w-0 flex-1 flex-col gap-[3px]">
                     <b className="truncate text-[13.5px] leading-tight font-medium">{name}</b>
                     <span className="flex min-w-0 items-center gap-[5px] text-[11.5px] text-muted-foreground">
                        {step.agent ? <AgentLogo agent={step.agent} className="size-3" /> : null}
                        <span className="truncate">{step.agent ? model : say({ vi: 'Chat nhận task', en: 'The chat given the task' })}</span>
                     </span>
                  </span>
                  {state && <Glyph state={state} />}
               </>
            )}
         </button>
         {waits && <span data-holds title={say({ vi: 'Chờ bạn duyệt trước khi chạy', en: 'Needs your approval before it starts' })} className="flow-lock"><Lock /></span>}
         {step.when === 'lead' && <span className="flow-maybe">{say({ vi: 'khi cần', en: 'if needed' })}</span>}
         {onPull && (
            <>
               <span className="flow-port in" />
               <span data-port={step.id} title={say({ vi: 'Kéo sang bước khác để nối, bấm để thêm bước kế tiếp', en: 'Drag to another step to join them, press to add the next step' })} className="flow-port" onPointerDown={onPull}><Plus /></span>
            </>
         )}
      </div>
   );
}

// What an agent proposes, or how the trial stands. VI: Điều agent đề xuất, hoặc lần chạy thử tới đâu.
function Offered({ project, setup }: { project: string; setup: Setup }) {
   const say = useSay();
   const { offer, trial } = setup;
   const flow = setup.flows[setup.at]!;
   const bar = 'glass absolute top-3 left-1/2 z-4 flex w-max max-w-[calc(100%-20px)] -translate-x-1/2 cursor-default flex-wrap items-center gap-2.5 rounded-[13px] py-2 pr-2 pl-3.5';
   if (offer) {
      const { added, gone, changed, newLinks, goneLinks } = compare(flow, offer.flow);
      const parts = offer.fresh
         ? [say({ vi: `Quy trình mới, ${offer.flow.steps.length} bước`, en: `A new flow, ${offer.flow.steps.length} steps` })]
         : [
              added.length && say({ vi: `${added.length} bước mới`, en: `${added.length} new` }), gone.length && say({ vi: `${gone.length} bước bỏ`, en: `${gone.length} removed` }),
              Object.keys(changed).length && say({ vi: `${Object.keys(changed).length} bước đổi`, en: `${Object.keys(changed).length} changed` }), (newLinks.length || goneLinks.length) && say({ vi: 'đổi cách nối', en: 'other lines' }),
           ].filter(Boolean);
      return (
         <div data-flow-offer role="status" className={bar}>
            <AgentLogo agent={offer.by} className="size-4" />
            <span className="grid">
               <b className="font-medium">{say({ vi: `Đề xuất của ${AGENT_NAMES[offer.by]}`, en: `${AGENT_NAMES[offer.by]} proposes` })}</b>
               <small className="text-xs text-muted-foreground">{parts.join(', ')}</small>
            </span>
            <Button className="h-7" onClick={() => change(project, { side: 'set', hide: false })}>{say({ vi: 'Xem khác biệt', en: 'See what differs' })}</Button>
            <Button primary className="h-7" onClick={() => take(project)}>{say({ vi: 'Áp dụng', en: 'Apply' })}</Button>
            <Button className="h-7" onClick={() => refuse(project)}>{say({ vi: 'Bỏ', en: 'Drop it' })}</Button>
         </div>
      );
   }
   if (!trial) return null;
   const waiting = flow.steps.find(({ id }) => trial.state[id] === 'ask');
   return (
      <div data-flow-trial={trial.end ? 'end' : waiting ? 'ask' : 'run'} role="status" className={bar}>
         {waiting ? <UserCheck className="size-4 text-agent-question" /> : trial.end ? <CircleCheck className="size-4 text-agent-done" /> : <Glyph state="run" />}
         <span className="grid">
            <b className="font-medium">{waiting ? say({ vi: `${nameOf(waiting).vi}: chờ bạn duyệt`, en: `${nameOf(waiting).en}: waits for you` }) : trial.end ? say({ vi: 'Chạy thử xong', en: 'The trial is over' }) : say({ vi: 'Đang chạy thử', en: 'Trying it out' })}</b>
            <small className="text-xs text-muted-foreground">{waiting ? say({ vi: 'Quy trình dừng ở đây tới khi bạn bấm', en: 'The flow stops here until you press' }) : say({ vi: 'Không gọi agent thật', en: 'No agent is called' })}</small>
         </span>
         {waiting && <Button primary className="h-7" onClick={() => allowTrial(project)}>{say({ vi: 'Duyệt', en: 'Approve' })}</Button>}
         <Button className="h-7" onClick={() => change(project, { trial: undefined })}>{trial.end ? say({ vi: 'Sửa tiếp', en: 'Go on editing' }) : say({ vi: 'Dừng', en: 'Stop' })}</Button>
      </div>
   );
}
export const TryOut = ({ project, setup }: { project: string; setup: Setup }) => {
   const say = useSay();
   return <Button className="h-7 shrink-0" disabled={!!setup.trial || !setup.flows[setup.at]!.steps.length} onClick={() => startTrial(project)}><Play className="size-3.5" /><span className="@max-[620px]/tile:sr-only">{say({ vi: 'Chạy thử', en: 'Try it out' })}</span></Button>;
};

/* ---- pickers with icons ---- */
type Option = { value: string; label: string; icon?: ReactNode; note?: string; extra?: ReactNode };
// The list itself, for the arrows, Home and End; `tight` shows the icons alone, six to a row.
// VI: Bản thân danh sách, đi được bằng mũi tên, Home và End; `tight` chỉ hiện icon, sáu cái một hàng.
function Choices({ label, options, value, onPick, menu, tight, empty }: { label: string; options: Option[]; value?: string; onPick: (value: string) => void; menu?: boolean; tight?: boolean; empty?: string }) {
   const list = useRef<HTMLDivElement>(null);
   useEffect(() => (list.current!.querySelector<HTMLElement>('[aria-selected=true]') ?? list.current!.querySelector('button'))?.focus(), []);
   const keys = (event: KeyboardEvent) => {
      const all = [...list.current!.querySelectorAll<HTMLElement>('button')];
      const at = all.indexOf(document.activeElement as HTMLElement);
      const row = tight ? 6 : 1;
      const next = { ArrowDown: at + row, ArrowUp: at - row, ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: all.length - 1 }[event.key];
      if (next === undefined || !all.length) return;
      event.preventDefault();
      all[(next + all.length) % all.length]!.focus();
   };
   return (
      <div ref={list} role={menu ? 'menu' : 'listbox'} aria-label={label} onKeyDown={keys} className={tight ? 'grid grid-cols-6 gap-0.5' : undefined}>
         {menu && <p className="m-0 px-2 pt-1 pb-1.5 text-xs text-muted-foreground">{label}</p>}
         {!options.length && <p className="m-0 px-2 py-1.5 text-muted-foreground">{empty}</p>}
         {options.map((one) => (
            <button
               key={one.value} type="button" role={menu ? 'menuitem' : 'option'} aria-selected={menu ? undefined : one.value === value} aria-label={tight ? one.label : undefined} data-pick={one.value} onClick={() => onPick(one.value)}
               className={cn('flex w-full items-center rounded-lg text-left hover:bg-foreground/8 focus-visible:bg-foreground/8 focus-visible:outline-none [&>svg]:size-4 [&>svg]:shrink-0', tight ? 'h-9 justify-center' : 'min-h-[34px] gap-2.5 px-[9px] py-[5px]', one.value === value && (tight ? 'bg-hot/18 text-hot' : 'text-hot'))}
            >
               {one.icon}
               {!tight && <span className="min-w-0 flex-1"><b className="block truncate text-[13.5px] font-medium">{one.label}</b>{one.note && <small className="block text-xs text-muted-foreground">{one.note}</small>}</span>}
               {!tight && one.extra}
               {!tight && one.value === value && <Check className="text-hot" />}
            </button>
         ))}
      </div>
   );
}
function Picker({ label, value, options, onPick, shown: face, tight, empty, up, quiet }: { label: string; value?: string; options: Option[]; onPick: (value: string) => void; shown?: string; tight?: boolean; empty?: string; up?: boolean; quiet?: boolean }) {
   const [open, setOpen] = useState(false);
   const anchor = useRef<HTMLDivElement>(null);
   const now = options.find((one) => one.value === value);
   const words = face ?? now?.label ?? value ?? '';
   const close = useCallback(() => setOpen(false), []);
   return (
      <div ref={anchor} className="relative min-w-0">
         <button
            type="button" data-picker aria-haspopup="listbox" aria-expanded={open} aria-label={`${label}: ${now?.label ?? words}`} title={now?.label} onClick={() => setOpen(!open)}
            className={cn('flex min-w-0 items-center gap-[7px] rounded-lg text-left focus-visible:outline-2 focus-visible:outline-ring [&>svg]:size-[15px] [&>svg]:shrink-0', quiet ? 'h-[30px] px-[5px] hover:bg-foreground/8' : 'h-[34px] w-full border border-border bg-background px-2 hover:border-foreground/30 aria-expanded:border-foreground/30')}
         >
            {now?.icon}
            {!quiet && <span className="min-w-0 flex-1 truncate text-[13.5px]">{words}</span>}
            {!quiet && now?.extra}
            <ChevronDown className="size-[13px]! text-muted-foreground" />
         </button>
         <Popover open={open} onClose={close} anchor={anchor} className={cn(up ? 'bottom-[calc(100%+5px)]' : 'top-[calc(100%+5px)]', 'left-0 max-h-[400px]', tight ? 'w-[236px]' : 'w-[max(100%,262px)]')}>
            <Choices label={label} options={options} value={value} tight={tight} empty={empty} onPick={(next) => {
               setOpen(false);
               onPick(next);
               anchor.current?.querySelector('button')?.focus();
            }} />
         </Popover>
      </div>
   );
}
const Named = ({ label, children }: { label: string; children: ReactNode }) => <div className="grid min-w-0 gap-[5px]"><span aria-hidden className="text-xs text-muted-foreground">{label}</span>{children}</div>;
const FIELD = 'w-full min-w-0 rounded-lg border border-border bg-background px-[9px] text-[13.5px] outline-none focus-visible:border-ring';
const Dots = ({ count }: { count: number }) => <span aria-hidden className="inline-flex gap-0.5">{Array.from({ length: count }, (_, index) => <i key={index} className="h-[11px] w-1 rounded-[2px] bg-hot" />)}</span>;

/* ---- the panel beside the board ---- */
const Head = ({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }) => <div className="flex shrink-0 items-center gap-[9px]">{icon}<strong className="min-w-0 flex-1 truncate text-[15px] font-semibold">{title}</strong>{children}</div>;
const Sub = ({ children }: { children: ReactNode }) => <h3 className="m-0 mt-1 -mb-1.5 text-[12.5px] font-medium text-muted-foreground">{children}</h3>;

function Details({ project, setup, flow, hints }: { project: string; setup: Setup; flow: Board; hints: Words[] }) {
   const link = flow.links.find(({ id }) => id === setup.wire);
   const step = find(flow, setup.pick) as Placed | undefined;
   if (link) return <LinkDetails project={project} flow={flow} link={link} />;
   if (step) return <StepDetails project={project} flow={flow} step={step} />;
   return <FlowDetails project={project} setup={setup} flow={flow} hints={hints} />;
}

function FlowDetails({ project, setup, flow, hints }: { project: string; setup: Setup; flow: Board; hints: Words[] }) {
   const say = useSay();
   const lone = setup.flows.length < 2;
   return (
      <>
         <Head icon={<Workflow className="size-4" />} title={say({ vi: 'Quy trình này', en: 'This flow' })} />
         <Named label={say({ vi: 'Tên', en: 'Name' })}><input aria-label={say({ vi: 'Tên quy trình', en: 'Name of the flow' })} maxLength={60} value={flow.name} onChange={({ target }) => edit(project, (own) => void (own.name = target.value), 'flow name')} className={cn(FIELD, 'h-[34px]')} /></Named>
         <Named label={say({ vi: 'Dùng quy trình này khi', en: 'Use this flow when' })}><textarea aria-label={say({ vi: 'Dùng quy trình này khi', en: 'Use this flow when' })} maxLength={200} value={flow.use} placeholder={say({ vi: 'Ví dụ: sửa chữ hiển thị, tài liệu', en: 'For example: wording, documents' })} onChange={({ target }) => edit(project, (own) => void (own.use = target.value), 'flow use')} className={cn(FIELD, 'h-[84px] resize-y py-2 leading-[1.45]')} /></Named>
         <div className="flex flex-wrap gap-1.5">
            <Button className="h-[30px] px-2.5" disabled={flow.main} onClick={() => edit(project, (own, flows) => { for (const one of flows) delete one.main; own.main = true; })}><Star className="size-3.5" />{flow.main ? say({ vi: 'Đang là mặc định', en: 'Is the default' }) : say({ vi: 'Đặt mặc định', en: 'Make it the default' })}</Button>
            <Button className="h-[30px] px-2.5" onClick={() => edit(project, (own, flows) => { const { main: _, ...copy } = structuredClone(own); flows.push({ ...copy, name: unused(own.name, flows) }); return { at: flows.length - 1 }; })}><Copy className="size-3.5" />{say({ vi: 'Nhân bản', en: 'Duplicate' })}</Button>
            <Button className="h-[30px] px-2.5" disabled={lone} onClick={() => edit(project, (own, flows) => { flows.splice(flows.indexOf(own), 1); if (own.main) flows[0]!.main = true; return { at: 0, fit: setup.fit + 1 }; })}><Trash2 className="size-3.5" />{say({ vi: 'Xoá', en: 'Delete' })}</Button>
         </div>
         {!!hints.length && (
            <>
               <Sub>{say({ vi: 'Nên xem lại', en: 'Worth a look' })}</Sub>
               {hints.map((one) => <p key={one.en} data-advice className="m-0 flex gap-2 text-agent-question"><TriangleAlert className="mt-0.5 size-3.5 shrink-0" /><span>{say(one)}</span></p>)}
            </>
         )}
         <Sub>{say({ vi: 'Cách dùng bảng vẽ', en: 'How the board works' })}</Sub>
         <ul className="m-0 grid list-none gap-[7px] p-0 text-muted-foreground [&_svg]:mt-0.5 [&_svg]:size-3.5 [&_svg]:shrink-0 [&>li]:flex [&>li]:gap-2">
            <li><GripVertical />{say({ vi: 'Kéo bước từ hàng trên xuống, hoặc thả lên dấu cộng để chèn vào giữa.', en: 'Drag a step down from the row above, or drop it on a plus to put it in between.' })}</li>
            <li><ArrowRight />{say({ vi: 'Kéo chấm bên phải một bước sang bước khác để nối.', en: 'Drag the dot at the right of a step to another step to join them.' })}</li>
            <li><Undo2 />{say({ vi: 'Nối ngược về bước trước để tạo vòng sửa.', en: 'Join back to an earlier step to make a round of repairs.' })}</li>
            <li><Trash2 />{say({ vi: 'Chọn rồi bấm Delete để xoá, Ctrl+Z để hoàn tác.', en: 'Choose and press Delete to remove, Ctrl+Z to undo.' })}</li>
         </ul>
      </>
   );
}

function LinkDetails({ project, flow, link }: { project: string; flow: Board; link: FlowLink }) {
   const say = useSay();
   const [Icon] = LINKS[link.kind];
   const [a, b] = [find(flow, link.a)!, find(flow, link.b)!];
   const set = (more: Partial<FlowLink>, same = '') => edit(project, (own) => void Object.assign(own.links.find(({ id }) => id === link.id)!, more), same);
   const small = 'size-[22px] rounded-md [&_svg]:size-3.5';
   return (
      <>
         <Head icon={<Icon className="size-4" />} title={say({ vi: 'Dây nối', en: 'Line' })}>
            <IconButton label={say({ vi: 'Xoá dây', en: 'Remove the line' })} className="size-7" onClick={() => edit(project, (own) => (own.links = own.links.filter(({ id }) => id !== link.id), { wire: '' }))}><Trash2 /></IconButton>
         </Head>
         <p className="m-0 flex flex-wrap items-center gap-[7px]"><Chip step={a} className={small} />{say(nameOf(a))}<ArrowRight className="size-3.5" /><Chip step={b} className={small} />{say(nameOf(b))}</p>
         <Named label={say({ vi: 'Đi theo dây này', en: 'Follow this line' })}>
            <Picker label={say({ vi: 'Đi theo dây này', en: 'Follow this line' })} value={link.kind} options={kindsOf(flow, link).map((kind) => { const [One, words, note] = LINKS[kind]; return { value: kind, label: say(words), note: say(note), icon: <One className={kind === 'fail' ? 'text-agent-question' : undefined} /> }; })} onPick={(kind) => set({ kind: kind as FlowLink['kind'] })} />
         </Named>
         {link.kind === 'fail' && (
            <Named label={say({ vi: 'Tối đa mấy vòng, quá thì hỏi bạn', en: 'How many rounds before you are asked' })}>
               <Picker label={say({ vi: 'Số vòng', en: 'Rounds' })} value={String(link.rounds)} options={Array.from({ length: MOST_ROUNDS }, (_, index) => ({ value: String(index + 1), label: say({ vi: `${index + 1} vòng`, en: index ? `${index + 1} rounds` : '1 round' }), icon: <Repeat2 />, note: index === 2 ? say({ vi: 'Nên dùng', en: 'Recommended' }) : undefined }))} onPick={(rounds) => set({ rounds: Number(rounds) })} />
            </Named>
         )}
         {link.kind === 'if' && <Named label={say({ vi: 'Điều kiện', en: 'Condition' })}><textarea aria-label={say({ vi: 'Điều kiện', en: 'Condition' })} maxLength={300} value={link.text ?? ''} placeholder={say({ vi: 'Ví dụ: thay đổi chạm thư mục src/kho', en: 'For example: the change touches src/stock' })} onChange={({ target }) => set({ text: target.value }, `if ${link.id}`)} className={cn(FIELD, 'h-[84px] resize-y py-2 leading-[1.45]')} /></Named>}
      </>
   );
}

function StepDetails({ project, flow, step }: { project: string; flow: Board; step: Placed }) {
   const say = useSay();
   const lang = useApp((state) => state.lang);
   const model = useModelName(step, say);
   const offered = useOffered((all) => step.agent && all[step.agent]);
   const installed = useUsableAgents().filter((one) => one.installed).map(({ id }) => id);
   const set = (more: Partial<FlowStep>, same = '') => edit(project, (own) => {
      const one = find(own, step.id)!;
      Object.assign(one, more);
      for (const key of Object.keys(more) as (keyof FlowStep)[]) if (one[key] === undefined) delete one[key];
   }, same);
   const gate = step.kind === 'gate';
   // The lead is the chat the task is given to, so its agent and access are chosen there. VI: Trưởng nhóm là chat nhận task, nên agent và quyền của nó được chọn ở đó.
   const works = !gate && step.kind !== 'in';
   const waits = holds(flow, step);
   const forced = waits && !step.hold;
   const models = (offered?.models ?? []).filter(({ value }) => value !== 'default');
   const used = step.model ?? (step.tier && offered?.tiers?.[step.tier]);
   const tierOf = (value: string) => (Object.keys(TIERS) as Tier[]).find((tier) => offered?.tiers?.[tier] === value);
   const efforts = models.find(({ value }) => value === used)?.efforts ?? models[0]?.efforts ?? (step.agent === 'claude' ? CLAUDE_EFFORTS : []);
   const agents = (['claude', 'codex', 'antigravity', 'opencode'] as AgentId[]).filter((id) => installed.includes(id) || id === step.agent);
   const out = flow.links.filter(({ a }) => a === step.id);
   const joined = new Set(out.map(({ b }) => b));
   const targets = flow.steps.filter(({ id }) => id !== step.id && !joined.has(id));
   const label = (vi: string, en: string) => say({ vi, en });
   const what = gate ? label('Bạn cần xem gì ở chốt này', 'What you look at here') : label('Hướng dẫn cho agent', 'Instructions for the agent');
   return (
      <>
         <Head icon={<Chip step={step} />} title={say(nameOf(step))}>
            <IconButton label={label('Nhân bản bước', 'Duplicate the step')} className="size-7" onClick={() => edit(project, (own) => { const { id } = twin(own, step.id, lang); return { pick: id, reveal: id }; })}><Copy /></IconButton>
            <IconButton label={label('Xoá bước', 'Remove the step')} className="size-7" onClick={() => edit(project, (own) => (drop(own, step.id), { pick: '' }))}><Trash2 /></IconButton>
         </Head>
         <div className="grid grid-cols-2 gap-2.5">
            <Named label={label('Tên bước', 'Name')}><input aria-label={label('Tên bước', 'Name of the step')} maxLength={60} value={step.name} placeholder={say(KINDS[step.kind].name)} onChange={({ target }) => set({ name: target.value }, `name ${step.id}`)} className={cn(FIELD, 'h-[34px]')} /></Named>
            <Named label="Icon"><Picker tight label="Icon" shown={label('Đổi icon', 'Change')} value={step.icon ?? KINDS[step.kind].icon} options={Object.entries(ICONS).map(([value, Icon]) => ({ value, label: value, icon: <Icon /> }))} onPick={(icon) => set({ icon })} /></Named>
         </div>
         {gate && <p className="m-0 text-muted-foreground">{label('Quy trình dừng ở đây tới khi bạn bấm. Agent không tự duyệt được.', 'The flow stops here until you press. No agent can approve it.')}</p>}
         {step.kind === 'in' && <p className="m-0 text-muted-foreground">{label('Trưởng nhóm là chat nhận task. Agent và quyền của nó được chọn khi giao task.', 'The lead is the chat given the task. Its agent and access are chosen when the task is given.')}</p>}
         {works && (
            <div className="grid grid-cols-2 gap-2.5">
               <Named label="Agent">
                  <Picker label="Agent" value={step.agent} options={agents.map((id) => ({ value: id, label: AGENT_NAMES[id], icon: <AgentLogo agent={id} className="size-4" />, note: installed.includes(id) ? undefined : label('Chưa cài trên máy này', 'Not on this computer') }))}
                     onPick={(agent) => agent !== step.agent && set({ agent: agent as AgentId, model: undefined, effort: undefined, tier: step.tier ?? KINDS[step.kind].tier ?? 'good', ...(step.access === 'auto' && agent !== 'claude' && { access: 'edit' as const }) })} />
               </Named>
               <Named label="Model">
                  <Picker label="Model" value={used} shown={model} empty={label('Chưa đọc được danh sách model.', 'The list of models is not known yet.')} options={models.map((one) => { const tier = tierOf(one.value); const Icon = tier && TIERS[tier][0]; return { value: one.value, label: one.label, icon: <AgentLogo agent={step.agent} className="size-4" />, note: tier && say(TIERS[tier][1]), extra: Icon && <Icon className="size-4 shrink-0 text-muted-foreground" /> }; })}
                     onPick={(value) => { const tier = tierOf(value); set(tier ? { tier, model: undefined, effort: undefined } : { model: value, tier: undefined, effort: undefined }); }} />
               </Named>
               <Named label={say(FIELD_NAMES.effort)}>
                  <Picker label={say(FIELD_NAMES.effort)} value={step.effort ?? 'auto'} options={[{ value: 'auto', label: label('Theo model', 'As the model has it'), icon: <Gauge /> }, ...efforts.map((value, index) => ({ value, label: effortLabel(value), icon: <Brain />, extra: <Dots count={index + 1} /> }))]} onPick={(effort) => set({ effort: effort === 'auto' ? undefined : effort })} />
               </Named>
               <Named label={say(FIELD_NAMES.access)}>
                  <Picker label={say(FIELD_NAMES.access)} value={step.access} options={(Object.keys(ACCESS) as StepAccess[]).filter((one) => one !== 'auto' || step.agent === 'claude').map((one) => { const [Icon, words, note] = ACCESS[one]; return { value: one, label: say(words), note: say(note), icon: <Icon className={one === 'full' ? 'text-agent-question' : undefined} /> }; })} onPick={(access) => set({ access: access as StepAccess })} />
               </Named>
               <Named label={say(FIELD_NAMES.when)}>
                  <Picker label={say(FIELD_NAMES.when)} value={step.when} options={[{ value: 'always', label: label('Luôn chạy', 'Always'), note: label('Task nào cũng qua bước này', 'Every task goes through it'), icon: <Play /> }, { value: 'lead', label: label('Khi cần', 'When needed'), note: label('Trưởng nhóm xét task rồi chạy hoặc bỏ qua', 'The lead looks at the task and runs it or passes it over'), icon: <Split /> }]} onPick={(when) => set({ when: when as FlowStep['when'] })} />
               </Named>
               {into(flow, step.id).length > 1 && (
                  <Named label={say(FIELD_NAMES.join)}>
                     <Picker label={say(FIELD_NAMES.join)} value={step.join} options={[{ value: 'all', label: label('Đợi mọi nhánh', 'All branches'), note: label('Các bước trước xong hết mới chạy', 'Starts when every step before it is done'), icon: <Layers /> }, { value: 'any', label: label('Nhánh đầu tiên xong', 'The first branch'), note: label('Chạy ngay khi một nhánh xong', 'Starts as soon as one branch is done'), icon: <Zap /> }]} onPick={(way) => set({ join: way as FlowStep['join'] })} />
                  </Named>
               )}
            </div>
         )}
         <Named label={what}><textarea aria-label={what} maxLength={4000} value={step.what} placeholder={label('Việc cần làm, điều không được làm, thế nào là xong', 'What to do, what not to do, when it is done')} onChange={({ target }) => set({ what: target.value }, `what ${step.id}`)} className={cn(FIELD, 'h-[84px] resize-y py-2 leading-[1.45]')} /></Named>
         {step.src && <Source src={step.src} />}
         {!gate && (
            <div className="flex items-center gap-2.5 text-[13.5px]">
               <span className="grid flex-1 grid-cols-[16px_1fr] items-center gap-x-2 gap-y-0.5">
                  <Lock className="size-3.5" />{label('Chờ tôi duyệt trước khi chạy', 'Wait for my approval before it starts')}
                  {forced && <small className="col-start-2 text-xs leading-snug text-muted-foreground">{label('Deploy luôn cần bạn duyệt. Đặt chốt “Bạn duyệt” ngay trước thì không hỏi thêm ở đây.', 'A deploy always needs your approval. With a “You approve” gate right before it, it does not ask again here.')}</small>}
               </span>
               <button type="button" role="switch" aria-checked={waits} aria-label={label('Chờ tôi duyệt trước khi chạy', 'Wait for my approval before it starts')} disabled={forced} onClick={() => set({ hold: step.hold ? undefined : true })} className={cn('flow-switch', waits && 'on')} />
            </div>
         )}
         <Sub>{label('Đi tiếp tới', 'Goes on to')}</Sub>
         {out.map((one) => {
            const [Icon, words] = LINKS[one.kind];
            return (
               <button key={one.id} type="button" onClick={() => change(project, { wire: one.id, pick: '' })} className="flex h-[34px] shrink-0 items-center gap-2 rounded-lg border border-border px-[9px] text-left hover:bg-foreground/5 focus-visible:outline-2 focus-visible:outline-ring">
                  <Icon className={cn('size-[15px] shrink-0', one.kind === 'fail' && 'text-agent-question')} /><span className="min-w-0 flex-1 truncate">{say(nameOf(find(flow, one.b)!))}</span><small className="text-xs text-muted-foreground">{say(words)}</small>
               </button>
            );
         })}
         <Picker
            label={label('Nối tới bước khác', 'Join to another step')} shown={label('Nối tới bước khác', 'Join to another step')} value="" empty={label('Không còn bước nào để nối.', 'There is no step left to join.')}
            options={targets.map((one) => ({ value: one.id, label: say(nameOf(one)), icon: <Chip step={one} />, note: after(flow, one.id).has(step.id) ? label('Quay lại để sửa khi chưa đạt', 'Goes back when not good enough') : label('Đi tiếp khi xong', 'Goes on when done') }))}
            onPick={(to) => edit(project, (own) => ({ wire: join(own, step.id, to)!.id, pick: '' }))}
         />
      </>
   );
}
function Source({ src }: { src: string }) {
   const say = useSay();
   return <p data-source className="m-0 flex gap-2 text-muted-foreground"><BookText className="mt-0.5 size-3.5 shrink-0" /><span className="min-w-0 [overflow-wrap:anywhere]">{say({ vi: `Lấy từ ${src}`, en: `Taken from ${src}` })}</span></p>;
}

// Every step a proposal adds, changes or takes away, with the words it would run on: what the person reads before they apply it.
// VI: Mọi bước mà đề xuất thêm, đổi hoặc bỏ, kèm lời nó sẽ chạy theo: điều người dùng đọc trước khi áp dụng.
function Differences({ now, offer }: { now: Board; offer: Offer }) {
   const say = useSay();
   const { flow, fresh } = offer;
   const { added, gone, changed, newLinks, goneLinks } = compare(now, flow);
   const show = (step: FlowStep, field: Field): string => {
      if (field === 'agent') return step.agent ? AGENT_NAMES[step.agent] : '–';
      if (field === 'access') return say(ACCESS[step.access][1]);
      if (field === 'tier') return step.tier ? say(TIERS[step.tier][1]) : '–';
      if (field === 'kind') return say(KINDS[step.kind].name);
      if (field === 'when') return step.when === 'lead' ? say({ vi: 'Khi cần', en: 'When needed' }) : say({ vi: 'Luôn chạy', en: 'Always' });
      if (field === 'join') return step.join === 'any' ? say({ vi: 'Nhánh đầu tiên xong', en: 'The first branch' }) : say({ vi: 'Đợi mọi nhánh', en: 'All branches' });
      if (field === 'hold') return step.hold ? say({ vi: 'Có', en: 'Yes' }) : say({ vi: 'Không', en: 'No' });
      return String(step[field] ?? '') || '–';
   };
   const line = (of: Flow, id: string) => {
      const link = of.links.find((one) => one.id === id)!;
      return `${say(nameOf(find(of, link.a)!))} → ${say(nameOf(find(of, link.b)!))}: ${link.kind === 'fail' ? say(FAIL_WORDS(link.rounds)) : link.kind === 'if' ? say({ vi: `Nếu ${link.text}`, en: `If ${link.text}` }) : say(LINKS.ok[1])}`;
   };
   const whole = (step: FlowStep) => [step.agent && AGENT_NAMES[step.agent], step.agent && step.tier && say(TIERS[step.tier][1]), step.agent && say(ACCESS[step.access][1]), step.when === 'lead' && show(step, 'when'), holds(flow, step) && say({ vi: 'chờ bạn duyệt', en: 'waits for you' })].filter(Boolean).join(' · ');
   const card = 'grid gap-1.5 rounded-lg border px-2.5 py-2';
   return (
      <div data-differences className="grid gap-2.5">
         {fresh ? <p className="m-0 text-muted-foreground">{say({ vi: `Quy trình mới “${flow.name}”. Các quy trình đang có giữ nguyên.`, en: `A new flow, “${flow.name}”. The flows you have stay as they are.` })}</p> : null}
         {offer.notes.map((one) => <p key={one.en} className="m-0 flex gap-[9px] text-agent-question"><Lock className="mt-[3px] size-3.5 shrink-0" /><span>{say(one)}</span></p>)}
         {flow.steps.filter(({ id }) => fresh || added.includes(id)).map((step) => (
            <section key={step.id} data-difference="new" className={cn(card, 'border-agent-done/60')}>
               <Head icon={<Chip step={step} className="size-6 rounded-[7px] [&_svg]:size-3.5" />} title={say(nameOf(step))}>{!fresh && <small className="text-agent-done">{say({ vi: 'mới', en: 'new' })}</small>}</Head>
               {whole(step) && <p className="m-0 text-xs text-muted-foreground">{whole(step)}</p>}
               {step.what && <p className="m-0 whitespace-pre-wrap [overflow-wrap:anywhere]">{step.what}</p>}
               {step.src && <Source src={step.src} />}
            </section>
         ))}
         {!fresh && Object.entries(changed).map(([id, fields]) => {
            const [old, next] = [find(now, id)!, find(flow, id)!];
            return (
               <section key={id} data-difference="changed" className={cn(card, 'border-hot/60')}>
                  <Head icon={<Chip step={next} className="size-6 rounded-[7px] [&_svg]:size-3.5" />} title={say(nameOf(next))}><small className="text-hot">{say({ vi: 'đổi', en: 'changed' })}</small></Head>
                  {fields.map((field) => <p key={field} className="m-0 [overflow-wrap:anywhere]"><span className="text-muted-foreground">{say(FIELD_NAMES[field])}: </span><del className="text-muted-foreground">{show(old, field)}</del> → {show(next, field)}</p>)}
               </section>
            );
         })}
         {!fresh && gone.map((id) => <section key={id} data-difference="gone" className={cn(card, 'border-dashed border-destructive/60 text-muted-foreground')}><Head icon={<Chip step={find(now, id)!} className="size-6 rounded-[7px] [&_svg]:size-3.5" />} title={say(nameOf(find(now, id)!))}><small className="text-destructive">{say({ vi: 'bỏ', en: 'removed' })}</small></Head></section>)}
         {!fresh && !!(newLinks.length + goneLinks.length) && (
            <>
               <Sub>{say({ vi: 'Dây nối', en: 'Lines' })}</Sub>
               <ul className="m-0 grid list-none gap-1 p-0">
                  {newLinks.map((id) => <li key={`+${id}`} className="text-agent-done">+ {line(flow, id)}</li>)}
                  {goneLinks.map((id) => <li key={`-${id}`} className="text-destructive">− {line(now, id)}</li>)}
               </ul>
            </>
         )}
      </div>
   );
}

/* ---- the agent that builds ---- */
const BUILDERS = ['claude', 'codex', 'antigravity'] as const;
function Helper({ project, place, setup }: { project: string; place: string; setup: Setup }) {
   const say = useSay();
   const usable = useUsableAgents().filter(({ installed }) => installed).map(({ id }) => id);
   const agents = BUILDERS.filter((one) => usable.includes(one));
   const { talk, building, words } = setup;
   const agent = setup.agent && agents.includes(setup.agent) ? setup.agent : agents[0];
   useEffect(() => {
      if (agent !== setup.agent) change(project, { agent });
   }, [agent, setup.agent, project]);
   const log = useRef<HTMLDivElement>(null);
   useEffect(() => void log.current?.scrollTo({ top: log.current.scrollHeight }), [talk.length, !!building]);
   const send = (text: string, guides = false) => void build(project, place, text, guides);
   const scan = say({ vi: 'Dựng quy trình theo hướng dẫn có sẵn trong dự án', en: 'Build a flow from the guides of this project' });
   const ideas = [
      say({ vi: 'Sửa lỗi gấp: code, chạy test, tôi duyệt, deploy', en: 'Urgent fix: code, run tests, I approve, deploy' }), say({ vi: 'Thêm chạy test sau code', en: 'Add running the tests after the code' }),
      say({ vi: 'Bỏ BA', en: 'Take the analyst out' }), say({ vi: 'Cho Codex review bảo mật', en: 'Let Codex do the security review' }),
   ];
   const chip = 'rounded-[9px] border border-border px-2.5 py-[5px] text-left text-[12.5px] hover:bg-foreground/6 focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50';
   if (!agent) return <p className="m-0 px-3.5 text-muted-foreground">{say({ vi: 'Cần cài Claude Code, Codex hoặc Antigravity để nhờ dựng quy trình.', en: 'Claude Code, Codex or Antigravity must be installed to build a flow.' })}</p>;
   return (
      <>
         <div ref={log} role="log" className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3.5 py-1.5 [scrollbar-width:thin]">
            {!talk.length && (
               <div className="flex flex-wrap gap-x-2.5 gap-y-2 px-1 py-3.5">
                  {agents.map((one) => <AgentLogo key={one} agent={one} className="size-[22px]" />)}
                  <b className="mt-1 basis-full text-[15px] font-semibold">{say({ vi: 'Nói quy trình bạn muốn, agent vẽ ra bảng', en: 'Say what flow you want, the agent draws it' })}</b>
                  <p className="m-0 text-muted-foreground">{say({ vi: 'Agent chỉ đề xuất. Bạn xem trên bảng rồi mới áp dụng.', en: 'The agent only proposes. You see it on the board before you apply it.' })}</p>
               </div>
            )}
            {talk.map((said, index) => said.me !== undefined ? (
               <div key={index} className="max-w-[90%] self-end rounded-xl bg-foreground/8 px-3 py-2 whitespace-pre-wrap [overflow-wrap:anywhere]">{said.me}</div>
            ) : (
               <div key={index} data-builder-said className="flex flex-col gap-2 [overflow-wrap:anywhere]">
                  {!!said.reads?.length && <p className="m-0 flex gap-2 text-xs text-muted-foreground"><BookText className="mt-px size-3.5 shrink-0" /><span>{say({ vi: 'Đã đọc: ', en: 'Read: ' })}{said.reads.join(', ')}</span></p>}
                  <span className="flex items-center gap-[7px] text-[12.5px] text-muted-foreground"><AgentLogo agent={said.by} className="size-4" />{said.by && AGENT_NAMES[said.by]}</span>
                  {said.text && <p className="m-0">{said.text}</p>}
                  {said.list?.map((one) => <span key={one} className="flex gap-[9px]"><Check className="mt-[3px] size-3.5 shrink-0 text-agent-done" /><span>{one}</span></span>)}
                  {said.ask && <span className="flex gap-[9px] rounded-[10px] bg-agent-question/9 px-3 py-[9px]"><ShieldQuestion className="mt-0.5 size-4 shrink-0 text-agent-question" /><span>{said.ask}</span></span>}
                  {said.notes?.map((one) => <span key={one.en} data-held-back className="flex gap-[9px] text-agent-question"><Lock className="mt-[3px] size-3.5 shrink-0" /><span>{say(one)}</span></span>)}
                  {said.problem && <p role="alert" className="m-0 text-destructive">{say(said.problem)}</p>}
               </div>
            ))}
            {building && (
               <div className="flex items-center gap-[7px] text-[12.5px] text-muted-foreground">
                  <Glyph state="run" className="size-3.5" />
                  <span className="flex-1">{building.guides ? say({ vi: `${AGENT_NAMES[agent]} đang đọc hướng dẫn và vẽ quy trình`, en: `${AGENT_NAMES[agent]} is reading the guides and drawing the flow` }) : say({ vi: `${AGENT_NAMES[agent]} đang vẽ quy trình`, en: `${AGENT_NAMES[agent]} is drawing the flow` })}</span>
                  <IconButton label={say({ vi: 'Dừng agent', en: 'Stop the agent' })} className="size-6" onClick={() => stopBuild(project)}><Square /></IconButton>
               </div>
            )}
         </div>
         <div className="flex shrink-0 flex-wrap gap-1.5 px-3 pt-1.5">
            {!talk.length && (
               <button type="button" data-from-guides disabled={!!building} onClick={() => send(scan, true)} className="flex w-full items-center gap-[11px] rounded-[9px] border-[1.5px] border-hot/45 px-3 py-[9px] text-left hover:bg-foreground/6 focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50">
                  <FolderSearch className="size-[19px] shrink-0 text-hot" />
                  <span><b className="block text-[13.5px] font-medium">{say({ vi: 'Dựng theo hướng dẫn trong dự án', en: 'Build it from the project’s guides' })}</b><small className="text-xs text-muted-foreground">{say({ vi: 'AGENTS.md, CLAUDE.md, tài liệu phát hành, cấu hình CI. Nội dung được gửi cho agent bạn chọn', en: 'AGENTS.md, CLAUDE.md, release documents, CI files. Their text goes to the agent you choose' })}</small></span>
               </button>
            )}
            {ideas.map((one) => <button key={one} type="button" disabled={!!building} onClick={() => send(one)} className={chip}>{one}</button>)}
            {!!talk.length && <button type="button" data-from-guides disabled={!!building} onClick={() => send(scan, true)} className={chip}>{say({ vi: 'Theo hướng dẫn trong dự án', en: 'From the project’s guides' })}</button>}
         </div>
         <form
            className="m-3 mt-2 flex shrink-0 items-end gap-1 rounded-xl border border-border bg-foreground/3 p-1.5 focus-within:border-ring"
            onSubmit={(event) => (event.preventDefault(), send(words))}
         >
            <Picker quiet up label={say({ vi: 'Agent dựng quy trình', en: 'The agent that builds' })} value={agent} options={agents.map((one) => ({ value: one, label: AGENT_NAMES[one], icon: <AgentLogo agent={one} className="size-4" /> }))} onPick={(next) => change(project, { agent: next as Builder })} />
            <textarea
               rows={2} value={words} maxLength={4000} aria-label={say({ vi: 'Mô tả quy trình', en: 'Describe the flow' })} placeholder={say({ vi: 'Mô tả quy trình bạn muốn', en: 'Describe the flow you want' })}
               onChange={({ target }) => change(project, { words: target.value })}
               onKeyDown={(event) => {
                  if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
                  event.preventDefault();
                  send(words);
               }}
               className="min-w-0 flex-1 resize-none self-center bg-transparent py-1 leading-snug outline-none"
            />
            <button type="submit" aria-label={say({ vi: 'Gửi', en: 'Send' })} disabled={!words.trim() || !!building} className="grid size-[30px] shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground disabled:opacity-40"><ArrowUp className="size-4" /></button>
         </form>
      </>
   );
}
