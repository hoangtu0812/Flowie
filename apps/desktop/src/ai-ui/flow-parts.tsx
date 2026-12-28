// The marks the Flow tile and its drawing board share: the icon of a step and the state it is in.
// VI: Các dấu mà ô Quy trình và bảng vẽ dùng chung: icon của bước và trạng thái của nó.
import { BookText, Brain, Bug, CircleCheck, CircleDashed, CircleMinus, CircleX, CodeXml, Crown, Database, FileText, FlaskConical, GitBranch, Globe, Languages, Paintbrush, Puzzle, Rocket, ScanEye, Send, ShieldCheck, ShieldQuestion, Smartphone, SquareTerminal, Tag, Timer, UserCheck, UserRound, UserRoundSearch, Wrench, type LucideIcon } from 'lucide-react';
import { KINDS, type FlowStep } from '../ai/flow';
import type { StepState } from '../ai/flow-runs';
import { cn } from './ui';

export const ICONS: Record<string, LucideIcon> = {
   crown: Crown, 'user-round-search': UserRoundSearch, 'user-round': UserRound, 'code-xml': CodeXml, 'scan-eye': ScanEye, 'shield-check': ShieldCheck, 'flask-conical': FlaskConical, 'file-text': FileText,
   'square-terminal': SquareTerminal, 'user-check': UserCheck, rocket: Rocket, puzzle: Puzzle, database: Database, languages: Languages, paintbrush: Paintbrush, bug: Bug, wrench: Wrench, send: Send,
   'book-text': BookText, 'git-branch': GitBranch, globe: Globe, smartphone: Smartphone, tag: Tag, brain: Brain,
};
export const iconOf = ({ kind, icon }: Pick<FlowStep, 'kind' | 'icon'>) => ICONS[icon ?? ''] ?? ICONS[KINDS[kind].icon]!;

export function Chip({ step, className = 'size-7 rounded-lg [&_svg]:size-4' }: { step: Pick<FlowStep, 'kind' | 'icon'>; className?: string }) {
   const Icon = iconOf(step);
   const { tone } = KINDS[step.kind];
   return <span aria-hidden className={cn('grid shrink-0 place-items-center', className)} style={{ color: tone, background: `color-mix(in srgb, ${tone} 16%, transparent)` }}><Icon strokeWidth={2} /></span>;
}

export const STATES: Record<StepState, { vi: string; en: string }> = {
   idle: { vi: 'chưa tới lượt', en: 'not its turn yet' }, run: { vi: 'đang làm', en: 'working' }, ask: { vi: 'cần bạn', en: 'needs you' }, done: { vi: 'xong', en: 'done' },
   fail: { vi: 'chưa đạt', en: 'not good enough' }, skip: { vi: 'bỏ qua', en: 'passed over' }, limit: { vi: 'hết hạn mức', en: 'out of usage' },
};
const GLYPHS: Record<Exclude<StepState, 'run'>, [LucideIcon, string]> = {
   idle: [CircleDashed, ''], ask: [ShieldQuestion, 'text-agent-question'], done: [CircleCheck, 'text-agent-done'], fail: [CircleX, 'text-destructive'], skip: [CircleMinus, ''], limit: [Timer, 'text-agent-question'],
};
export function Glyph({ state, className = 'size-[15px]' }: { state: StepState; className?: string }) {
   if (state === 'run') return <span className={cn(className, 'block shrink-0 rounded-full border-2 border-agent-working border-r-transparent motion-safe:animate-[spin_1s_linear_infinite]')} />;
   const [Icon, tone] = GLYPHS[state];
   return <Icon className={cn(className, 'shrink-0', tone)} strokeWidth={2.1} />;
}
