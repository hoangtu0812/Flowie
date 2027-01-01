// The team of a project (DTD-2329): the bots of its flows side by side, how many tasks run at once at this desk, and what the PM of a new
// task starts with. There is no second list of bots: a bot is the step with one id and kind in every flow it stands in, so a change here is a
// change of those steps, saved and undone with the flows.
// VI: Đội của một dự án (DTD-2329): các bot trong những quy trình của dự án, số task chạy cùng lúc ở bàn này, và PM của task mới bắt đầu với
// VI: gì. Không có danh sách bot thứ hai: một bot là bước có cùng mã và cùng loại trong mọi quy trình có nó, nên đổi ở đây là đổi các bước đó,
// VI: được lưu và hoàn tác cùng quy trình.
import { Plus, Trash2, TriangleAlert } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { KINDS, nameOf, type FlowStep, type StepAccess } from '../ai/flow';
import { drop, type Placed } from '../ai/flow-edit';
import type { Pm } from '../ai/flow-saved';
import type { ChatPermissionMode } from '../ai/types';
import { api } from './api';
import { edit, type Setup } from './flow-setup';
import { AccessOf, FIELD, Named, RunsWith } from './FlowSetup';
import { ACCESS_WORDS, FIELD_NAMES, TIER_WORDS } from './flow-words';
import { act, useRoom } from './flows';
import { AGENT_NAMES, useSay, usualPm } from './store';
import { Bot } from './TeamBot';
import { usePm } from './pm-room';
import { teamName, withLead, type Member } from './team-room';
import { AgentLogo, Button, cn } from './ui';
import { Views } from './Tile';

type Stand = { id: string; kind: FlowStep['kind']; steps: { flow: string; step: Placed }[] };
const LEAD = '@lead';
const NOTE = 'm-0 text-muted-foreground';
const MODES: Record<Exclude<StepAccess, 'read'>, ChatPermissionMode> = { ask: 'default', edit: 'acceptEdits', auto: 'auto', full: 'bypassPermissions' };
const accessOf = (mode: ChatPermissionMode) => (Object.keys(MODES) as (keyof typeof MODES)[]).find((one) => MODES[one] === mode) ?? 'ask';
const isOf = ({ id, kind }: Pick<Stand, 'id' | 'kind'>) => (step: FlowStep) => step.kind === kind && (kind === 'in' || step.id === id);

// The bots of all flows, those of the usual flow first. VI: Các bot của mọi quy trình, quy trình mặc định đứng trước.
function standsOf(flows: Setup['flows']) {
   const all: Stand[] = [];
   for (const flow of flows.toSorted((one, other) => Number(!!other.main) - Number(!!one.main))) {
      for (const step of flow.steps) {
         if (step.kind === 'gate') continue;
         const known = all.find((one) => isOf(one)(step));
         if (known) known.steps.push({ flow: flow.name, step });
         else all.push({ id: step.id, kind: step.kind, steps: [{ flow: flow.name, step }] });
      }
   }
   return all;
}

export function TeamSetup({ project, desk, setup, onAdd }: { project: string; desk: string; setup: Setup; onAdd: () => void }) {
   const say = useSay();
   const { most, rooms } = useRoom(desk);
   const own = usePm((state) => state.rooms?.find((room) => room.desk.split('::')[0] === project)?.pm);
   const stands = standsOf(setup.flows);
   const pm = setup.pm ?? usualPm();
   // A name given in one flow is the bot's. VI: Tên đặt ở một quy trình là tên của bot.
   const members: Member[] = withLead(stands.map(({ id, kind, steps }) => ({ id, kind, name: nameOf((steps.find(({ step }) => step.name) ?? steps[0]!).step), agent: steps[0]!.step.agent })), pm.agent)
      .toSorted((one, other) => Number(other.kind === 'in') - Number(one.kind === 'in'));
   const [pick, setPick] = useState('');
   const at = members.find(({ id }) => id === pick) ?? members[0]!;
   const stand = stands.find(({ id, kind }) => id === at.id && kind === at.kind);
   return (
      <div data-team-setup className="flex min-h-0 flex-1 flex-col">
         <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-border px-4 py-2.5">
            <span className="font-medium">{say({ vi: 'Số task chạy cùng lúc', en: 'Tasks at the same time' })}</span>
            <span role="group" aria-label={say({ vi: 'Số task chạy cùng lúc', en: 'Tasks at the same time' })} className="flex">
               <Views value={String(most)} options={[['1', '1'], ['2', '2'], ['3', '3']]} onChange={(count) => void act(Promise.all([...new Set([desk, ...rooms])].map((at) => api.flows.most(at, Number(count)))))} />
            </span>
            <p data-most={most} className={cn(NOTE, 'min-w-0 flex-1 basis-64')}>
               {most > 1
                  ? say({ vi: `Mỗi task có bộ bot và worktree riêng, nên tốn hạn mức và bộ nhớ khoảng gấp ${most}. Deploy vẫn lần lượt từng task.`, en: `Each task has its own bots and worktree, so usage and memory grow about ${most} times. Deploys still go one by one.` })
                  : say({ vi: 'Giao thêm thì vào hàng chờ.', en: 'More tasks wait in a queue.' })}{' '}
               {say({ vi: 'Áp dụng ngay cho bàn này.', en: 'Applies at once, to this desk.' })}
            </p>
         </div>
         <div className="flex min-h-0 flex-1 @max-[620px]/tile:flex-col">
            <div className="flex w-[210px] shrink-0 flex-col gap-1.5 overflow-y-auto border-r border-border p-2 @max-[620px]/tile:max-h-[40%] @max-[620px]/tile:w-full @max-[620px]/tile:border-r-0 @max-[620px]/tile:border-b [scrollbar-width:thin]">
               <div role="group" aria-label={say({ vi: 'Các bot', en: 'Bots' })} className="flex flex-col">
                  {members.map((one) => (
                     <button key={`${one.kind} ${one.id}`} type="button" data-team-bot={one.kind === 'in' ? LEAD : one.id} aria-pressed={one === at} onClick={() => setPick(one.id)} className={cn('flex h-11 items-center gap-2.5 rounded-lg px-2.5 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring', one === at ? 'bg-foreground/10' : 'hover:bg-foreground/6')}>
                        <Bot steps={members} id={one.id} className="size-[30px]" />
                        <span className="min-w-0 flex-1 truncate">{say(teamName(one))}</span>
                        {one.agent && <AgentLogo agent={one.agent} className="size-4 shrink-0" />}
                     </button>
                  ))}
               </div>
               <Button onClick={onAdd}><Plus className="size-4" />{say({ vi: 'Thêm bot', en: 'Add a bot' })}</Button>
            </div>
            <Form key={`${at.kind} ${at.id}`} project={project} setup={setup} members={members} at={at} stand={stand} pm={pm} running={own?.agent === pm.agent ? own.runs : undefined} />
         </div>
      </div>
   );
}

function Form({ project, setup, members, at, stand, pm, running }: { project: string; setup: Setup; members: Member[]; at: Member; stand?: Stand; pm: Pm; running?: string }) {
   const say = useSay();
   const [leaving, setLeaving] = useState(false);
   const lead = at.kind === 'in';
   const live = !setup.offer && !setup.trial;
   const steps = stand?.steps ?? [];
   const first = steps[0]?.step;
   const names = [...new Set(steps.map(({ flow }) => flow))].join(', ');
   const count = steps.length;
   const set = (more: Partial<FlowStep>, same = '') => edit(project, (_, flows) => {
      for (const flow of flows) for (const step of flow.steps) {
         if (!stand || !isOf(stand)(step)) continue;
         // Each step keeps to what its own agent can do: the flows may give one bot different agents, and only Claude has "auto".
         // VI: Mỗi bước theo đúng khả năng của agent của nó: các quy trình có thể cho một bot agent khác nhau, và chỉ Claude có mức "auto".
         const { access = step.access, ...rest } = more;
         Object.assign(step, rest);
         step.access = access === 'auto' && step.agent !== 'claude' ? 'edit' : access;
         for (const key of Object.keys(more) as (keyof FlowStep)[]) if (step[key] === undefined) delete step[key];
      }
   }, same);
   const setPm = (more: Partial<FlowStep>) => edit(project, () => {
      const { agent = pm.agent, access } = more;
      const kept = access ? MODES[access as keyof typeof MODES] : pm.permission;
      const model = 'model' in more ? more.model : pm.model;
      return { pm: { agent, permission: kept === 'auto' && agent !== 'claude' ? 'acceptEdits' : kept, ...(model && { model }) } };
   });
   // Where flows differ, the person says which one holds for all; until then nothing is written over. An empty name is the usual one, no other name.
   // VI: Chỗ các quy trình khác nhau thì người dùng chọn bản dùng chung; trước đó không gì bị ghi đè. Tên rỗng là tên mặc định, không phải tên khác.
   const either = (label: string, valueOf: (step: FlowStep) => string, more: (step: FlowStep) => Partial<FlowStep>, control: ReactNode) => {
      const values = new Map<string, { flows: string[]; step: FlowStep }>();
      for (const { flow, step } of steps) {
         const value = valueOf(step);
         if (value) values.set(value, { step, flows: [...(values.get(value)?.flows ?? []), flow] });
      }
      if (values.size < 2) return control;
      return (
         <div data-differs className="grid min-w-0 content-start gap-1.5 @min-[621px]/tile:col-span-2">
            <span className="flex items-center gap-1.5 text-xs text-agent-question"><TriangleAlert className="size-3.5 shrink-0" />{say({ vi: `${label} khác nhau giữa các quy trình. Chọn một để dùng cho cả ${count}.`, en: `${label}: not the same in every flow. Choose one for all ${count}.` })}</span>
            <span className="flex flex-wrap gap-1.5">
               {[...values].map(([value, { flows, step }]) => <Button key={value} className="h-auto max-w-full py-1.5" onClick={() => set(more(step))}><span className="min-w-0 text-left"><b className="font-medium">{flows.join(', ')}:</b> <span className="[overflow-wrap:anywhere]">{value.length > 160 ? `${value.slice(0, 160)}…` : value}</span></span></Button>)}
            </span>
         </div>
      );
   };
   const runs = (step: FlowStep) => [step.agent && AGENT_NAMES[step.agent], step.model ?? (step.tier && say(TIER_WORDS[step.tier]))].filter(Boolean).join(' · ');
   // What is being typed is shown as it is: the team's word for a usual name would change it under the hand. VI: Chữ đang gõ hiện nguyên như vậy: cách đội gọi một tên mặc định sẽ đổi chữ ngay dưới tay.
   const [typed, setTyped] = useState<string>();
   const shown = say(teamName(at));
   const label = { name: say(FIELD_NAMES.name), what: say(FIELD_NAMES.what), access: say(FIELD_NAMES.access) };
   return (
      <div data-bot-form={lead ? LEAD : at.id} className="min-h-0 min-w-0 flex-1 overflow-y-auto px-5 py-4 [scrollbar-width:thin]">
         <fieldset disabled={!live} className="m-0 flex min-w-0 flex-col gap-3.5 border-0 p-0">
            <div className="flex items-center gap-4">
               <Bot steps={members} id={at.id} pose="talk" whole className="size-[72px]" />
               <div className="min-w-0">
                  <h2 className="m-0 truncate text-base font-semibold">{shown}</h2>
                  {!!count && <p data-stands={count} className={NOTE}>{say({ vi: `Đứng trong: ${names}. ${count > 1 ? `Đổi ở đây là đổi cả ${count} quy trình.` : 'Đổi ở đây là đổi 1 quy trình này.'}`, en: `Stands in: ${names}. ${count > 1 ? `A change here changes ${count} flows.` : 'A change here changes this 1 flow.'}` })}</p>}
                  {lead && !count && <p className={NOTE}>{say({ vi: 'Dẫn mọi quy trình.', en: 'Leads every flow.' })}</p>}
               </div>
            </div>
            <div className="grid grid-cols-2 gap-x-2.5 gap-y-3.5 @max-[620px]/tile:grid-cols-1">
               {first && either(label.name, ({ name }) => name, ({ name }) => ({ name }), <Named label={label.name}><input aria-label={label.name} maxLength={60} value={typed ?? shown} onChange={({ target }) => (setTyped(target.value), set({ name: target.value }, `team name ${at.id}`))} onBlur={() => setTyped(undefined)} className={cn(FIELD, 'h-[34px]')} /></Named>)}
               {lead ? <RunsWith short lead runs={running} step={{ kind: 'in', agent: pm.agent, model: pm.model, access: accessOf(pm.permission) }} set={setPm} /> : first && either('Agent', runs, ({ agent, model, tier, effort }) => ({ agent, model, tier, effort }), <RunsWith short step={first} set={set} />)}
               {lead ? <AccessOf lead step={{ kind: 'in', agent: pm.agent, access: accessOf(pm.permission) }} set={setPm} /> : first && either(label.access, ({ access }) => say(ACCESS_WORDS[access][0]), ({ access }) => ({ access }), <AccessOf step={first} set={set} />)}
            </div>
            <p className={NOTE}>{lead ? say({ vi: 'Agent, model và quyền này được điền sẵn trong hộp Giao task. Ở đó bạn vẫn thấy và đổi được cho từng task.', en: 'This agent, model and access are filled in where you give a task. You see them there and can change them for one task.' }) : say({ vi: 'Không bot nào có nhiều quyền hơn PM.', en: 'No bot has more access than the PM.' })}</p>
            {first && either(label.what, ({ what }) => what || say({ vi: '(trống)', en: '(empty)' }), ({ what }) => ({ what }), <Named label={label.what}><textarea aria-label={label.what} maxLength={4000} value={first.what} placeholder={say(KINDS[at.kind].what)} onChange={({ target }) => set({ what: target.value }, `team what ${at.id}`)} className={cn(FIELD, 'min-h-[88px] resize-y py-2 leading-normal')} /></Named>)}
            <p className={NOTE}>{say({ vi: 'Bấm Lưu thì áp dụng từ task sau. Việc đang chạy giữ cấu hình cũ.', en: 'Once saved, used from the next task on. Running work keeps the old settings.' })}</p>
            {lead ? <p className={NOTE}>{say({ vi: 'Đội luôn có một PM nên không bỏ được bot này.', en: 'A team always has a PM, so this bot stays.' })}</p> : leaving ? (
               <div role="alert" className="grid gap-3 rounded-xl border border-agent-question/45 bg-agent-question/8 p-3.5">
                  <div><b className="font-semibold">{say({ vi: `Bỏ ${shown}?`, en: `Remove ${shown}?` })}</b><p className={NOTE}>{say({ vi: `Bước của bot này bị bỏ khỏi ${names}. Các việc đã làm vẫn còn, và bạn hoàn tác được.`, en: `Its step is taken out of ${names}. Its past work stays, and you can undo this.` })}</p></div>
                  <div className="flex gap-2">
                     <Button autoFocus onClick={() => setLeaving(false)}>{say({ vi: 'Giữ lại', en: 'Keep' })}</Button>
                     <Button primary onClick={() => edit(project, (_, flows) => { for (const flow of flows) for (const { id } of flow.steps.filter(isOf(stand!))) drop(flow, id); })}>{say({ vi: 'Bỏ bot', en: 'Remove' })}</Button>
                  </div>
               </div>
            ) : <div><Button onClick={() => setLeaving(true)}><Trash2 className="size-4" />{say({ vi: 'Bỏ bot này…', en: 'Remove this bot…' })}</Button></div>}
         </fieldset>
      </div>
   );
}
