// Automations, after Orca's automations page: all scheduled work in one list with its schedule, next run
// and last runs, turned on or off, run now, edited or removed, and a dialog to make one.
// VI: Automations, theo trang automation của Orca: mọi việc theo lịch trong một danh sách kèm lịch, lần chạy
// VI: tới và các lần chạy gần đây, bật hay tắt, chạy ngay, sửa hay xoá, và hộp thoại để tạo mới.
import { CalendarClock, Play, Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { chatStart, modeFor, START_PERMISSIONS } from '../ai/agent-settings';
import { placeName, type AutomationRun, type AutomationView, type PullEventKind, type Schedule } from '../ai/schedule';
import type { AgentId, ChatModel, ChatPermissionMode } from '../ai/types';
import { api } from './api';
import { reasonOf } from './CodeView';
import { refreshAutomations, useAutomations, useUnreadRuns } from './automation-store';
import { effortLabel, modesOf } from './chat/Composer';
import { AGENT_NAMES, agentSettings, preferredAgent, runName, showProblem, showWorkerChat, usableAgents, useApp, useSay } from './store';
import { AgentLogo, Button, cn, Dialog, IconButton, shortTimeAgo } from './ui';

const HOME = { vi: 'Thư mục nhà', en: 'Home folder' };
const field = 'h-8 rounded-md border border-border bg-transparent px-2 text-[13px]';

// How a run stands and what began it. `started` is one from before that was kept. VI: Lần chạy đang ra sao và vì sao nó chạy. `started` là lần từ trước khi điều đó được giữ.
const STATUS: Record<AutomationRun['status'], { vi: string; en: string }> = {
   started: { vi: 'đã chạy', en: 'ran' },
   working: { vi: 'đang làm', en: 'working' },
   waiting: { vi: 'đang chờ bạn', en: 'waiting for you' },
   finished: { vi: 'đã xong', en: 'finished' },
   stopped: { vi: 'đã dừng', en: 'stopped' },
   failed: { vi: 'bị lỗi', en: 'failed' },
   missed: { vi: 'bị lỡ', en: 'missed' },
};
const TRIGGER: Record<AutomationRun['trigger'], { vi: string; en: string }> = {
   scheduled: { vi: 'theo lịch', en: 'on schedule' },
   manual: { vi: 'chạy tay', en: 'by hand' },
   event: { vi: 'theo sự kiện', en: 'on an event' },
};

// Opens a run's chat, also one from while the window was closed. A run from when automations belonged to bots names no desk.
// VI: Mở chat của một lần chạy, kể cả lần chạy lúc cửa sổ đóng. Lần chạy từ hồi automation còn thuộc về bot không nêu bàn nào.
const opens = (run?: AutomationRun) => !!run?.chatId && !!run.worktreeId;
// One opened by hand names no automation, so it stays until the person closes it. VI: Lần do người dùng tự mở không nêu automation, nên ở lại tới khi họ đóng.
const openRun = ({ name }: AutomationView, { chatId, worktreeId, agent = 'claude', at }: AutomationRun) =>
   void showWorkerChat({ chatId: chatId!, worktreeId: worktreeId!, agent, name: runName(name, at) }).catch(showProblem);

export function AutomationsPage() {
   const say = useSay();
   const lang = useApp((state) => state.lang);
   const automations = useAutomations((state) => state.automations);
   const damaged = useAutomations((state) => state.damaged);
   const [editing, setEditing] = useState<AutomationView | Example | 'new' | undefined>();
   // A daemon of the version before may still be at work: it reads automations another way, and its own name no agent.
   // VI: Daemon của bản trước có thể còn chạy: nó đọc automation theo cách khác, và automation của nó không nêu agent.
   const edit = (one: AutomationView | Example | 'new') => void api.automations.editable().then(() => setEditing(one), showProblem);
   const when = (at?: number) =>
      at ? new Date(at).toLocaleString(lang === 'vi' ? 'vi-VN' : 'en-GB', { dateStyle: 'short', timeStyle: 'short' }) : '—';
   return (
      <div className="flex min-w-0 flex-1 flex-col overflow-y-auto px-8 py-6" data-automations>
         <div className="flex items-center gap-2">
            <CalendarClock className="size-5" />
            <h1 className="m-0 flex-1 text-xl font-semibold">Automations</h1>
            <Button primary onClick={() => edit('new')}>
               <Plus className="size-4" />
               {say({ vi: 'Automation mới', en: 'New automation' })}
            </Button>
         </div>
         <p className="mt-1 text-[13px] text-muted-foreground">
            {say({
               vi: 'Agent làm việc theo lịch hoặc khi pull request có gì mới, kể cả khi app đóng, miễn máy đang bật. Mỗi lần chạy là một chat mới.',
               en: 'An agent works on a schedule or when something happens on a pull request, even with the app closed, while the computer is on. Each run is a new chat.',
            })}
         </p>
         {damaged.map((file) => (
            <p key={file} role="alert" className="mt-3 mb-0 rounded-lg border border-destructive/40 bg-destructive/6 px-3 py-2 text-[13px] break-words text-destructive select-text" data-damaged>
               {say({
                  vi: `Flowie không đọc được một file automation, nên các automation trong đó không chạy. File còn nguyên ở ${file}. Hãy sửa hoặc dời file này để ẩn thông báo.`,
                  en: `Flowie could not read a file of automations, so those in it do not run. The file is kept at ${file}. Repair it or move it away to hide this message.`,
               })}
            </p>
         ))}
         <div className="mt-4 flex flex-col divide-y divide-border rounded-lg border border-border">
            {!automations.length && (
               <div className="p-4 text-[13px] text-muted-foreground">
                  {say({ vi: 'Chưa có automation nào. Bắt đầu từ một ví dụ, rồi sửa trước khi lưu:', en: 'No automations yet. Start from an example, and change it before you save:' })}
                  <div className="mt-2.5 flex flex-wrap gap-2">
                     {EXAMPLES.map((one) => (
                        <Button key={one.name.en} onClick={() => edit(one)}>{say(one.name)}</Button>
                     ))}
                  </div>
               </div>
            )}
            {automations.map((automation) => (
               <div key={automation.id} className="flex items-center gap-3 px-3 py-2.5 text-[13px]" data-automation-row={automation.name}>
                  <input
                     type="checkbox"
                     aria-label={say({ vi: 'Bật', en: 'On' })}
                     checked={automation.enabled}
                     onChange={(event) =>
                        void api.automations.update(automation.id, { enabled: event.target.checked }).then(refreshAutomations, showProblem)
                     }
                  />
                  <button type="button" className="flex min-w-0 flex-1 flex-col text-left" onClick={() => edit(automation)}>
                     <span className="truncate font-medium">{automation.name}</span>
                     <span className="truncate text-xs text-muted-foreground">
                        {say(automation.describe)}
                        {automation.schedule.kind !== 'event' && ` · ${say({ vi: 'lần tới', en: 'next' })} ${automation.enabled ? when(automation.nextRunAt) : '—'}`}
                        {automation.runs[0] && ` · ${say({ vi: 'lần trước', en: 'last' })} ${shortTimeAgo(automation.runs[0].at)} (${say(STATUS[automation.runs[0].status])})`}
                     </span>
                     {automation.problem && <span className="truncate text-xs text-destructive" title={say(automation.problem)}>{say(automation.problem)}</span>}
                  </button>
                  <button
                     type="button"
                     className="flex max-w-40 shrink-0 items-center gap-1.5 text-xs text-muted-foreground enabled:hover:text-foreground"
                     disabled={!opens(automation.runs[0])}
                     title={say({ vi: 'Mở lần chạy gần nhất', en: 'Open the last run' })}
                     onClick={() => openRun(automation, automation.runs[0])}
                  >
                     <AgentLogo agent={automation.agent} />
                     <span className="truncate">{placeName(automation) || say(HOME)}</span>
                  </button>
                  <IconButton
                     label={say({ vi: 'Chạy ngay', en: 'Run now' })}
                     onClick={() =>
                        void api.automations.run(automation.id).then((run) => {
                           refreshAutomations();
                           if (run.error) showProblem(new Error(lang === 'vi' ? (run.errorVi ?? run.error) : run.error));
                           else if (opens(run)) openRun(automation, run);
                        }, showProblem)
                     }
                  >
                     <Play />
                  </IconButton>
                  <IconButton
                     label={say({ vi: 'Xoá', en: 'Delete' })}
                     onClick={() => {
                        if (confirm(say({ vi: `Xoá automation "${automation.name}"?`, en: `Delete automation "${automation.name}"?` }))) {
                           void api.automations.remove(automation.id).then(refreshAutomations, showProblem);
                        }
                     }}
                  >
                     <Trash2 />
                  </IconButton>
               </div>
            ))}
         </div>
         {editing && <AutomationDialog editing={editing} onClose={() => setEditing(undefined)} />}
      </div>
   );
}

type Kind = Exclude<Schedule['kind'], 'event'>;
type Example = { name: { vi: string; en: string }; prompt: { vi: string; en: string }; kind: Kind; time?: string };
const EXAMPLES: Example[] = [
   { name: { vi: 'Tóm tắt buổi sáng', en: 'Morning summary' }, prompt: { vi: 'Tóm tắt các commit từ hôm qua và những việc còn dở.', en: 'Sum up the commits since yesterday and what is still open.' }, kind: 'weekdays' },
   { name: { vi: 'Kiểm tra thư viện hằng tuần', en: 'Weekly dependency check' }, prompt: { vi: 'Tìm thư viện đã cũ hoặc có lỗ hổng bảo mật và đề xuất nên cập nhật gì trước. Không sửa gì.', en: 'Find dependencies that are out of date or have known security problems, and say which to update first. Change nothing.' }, kind: 'weekly' },
   { name: { vi: 'Chạy test mỗi tối', en: 'Nightly tests' }, prompt: { vi: 'Chạy bộ test. Nếu có test hỏng, tìm nguyên nhân và báo lại, không sửa.', en: 'Run the tests. If any fail, find out why and report it, without fixing it.' }, kind: 'daily', time: '21:00' },
];
// What the agent is asked to do on each event, until the person writes something else. VI: Việc giao cho agent ở mỗi sự kiện, tới khi người dùng viết khác.
const EVENTS: { value: PullEventKind; vi: string; en: string; ask: { vi: string; en: string } }[] = [
   { value: 'pr', vi: 'Có PR mới', en: 'A new PR', ask: { vi: 'Đọc PR, chạy thử và viết nhận xét', en: 'Read the PR, try it and write a review' } },
   { value: 'check', vi: 'Check của PR bị lỗi', en: 'A PR check fails', ask: { vi: 'Tìm nguyên nhân, sửa trên nhánh của PR và báo lại', en: 'Find the cause, fix it on the PR’s branch and report back' } },
   { value: 'comment', vi: 'Có nhận xét mới trên PR của tôi', en: 'A new comment on my PR', ask: { vi: 'Tóm tắt nhận xét và đề xuất cách sửa', en: 'Sum up the comments and propose the changes' } },
];
const DAYS = { vi: ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'], en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] };

// The local "YYYY-MM-DDTHH:MM" a datetime field takes. VI: Chuỗi giờ địa phương mà ô datetime nhận.
const localInput = (at: number) => {
   const date = new Date(at - new Date(at).getTimezoneOffset() * 60_000);
   return date.toISOString().slice(0, 16);
};

function AutomationDialog({ editing, onClose }: { editing: AutomationView | Example | 'new'; onClose: () => void }) {
   const say = useSay();
   const unread = useUnreadRuns();
   const lang = useApp((state) => state.lang);
   const example = editing !== 'new' && 'kind' in editing ? editing : undefined;
   const old = editing === 'new' || 'kind' in editing ? undefined : editing;
   const agents = usableAgents({ agents: useApp((state) => state.agents), settings: useApp((state) => state.settings) }).filter(({ installed }) => installed);
   const start = (agent: AgentId) => {
      const { model = 'default', effort, permissionMode } = chatStart(agentSettings(), agent);
      return { agent, model, effort, permission: permissionMode };
   };
   const [runs, setRuns] = useState<{ agent: AgentId; model?: string; effort?: string; permission: ChatPermissionMode }>(() =>
      old ? { agent: old.agent, model: old.model, effort: old.effort, permission: old.permissionMode } : start(preferredAgent() ?? 'claude')
   );
   const [problem, setProblem] = useState('');
   const [list, setList] = useState<{ agent: AgentId; models: ChatModel[]; effort: string }>();
   useEffect(() => {
      let open = true;
      void api.bots.models(runs.agent).then(([one]) => open && setList(one), () => {});
      return () => void (open = false);
   }, [runs.agent]);
   const models = list?.agent === runs.agent ? list.models : [];
   const efforts = (models.find(({ value }) => value === runs.model) ?? models[0])?.efforts ?? [];
   // `kept`: the folder of the bot it came from, until another place is chosen. VI: `kept`: thư mục của bot mà nó đến từ đó, tới khi chọn nơi khác.
   // An example is work on a project, so it asks for one: nothing is chosen yet. VI: Ví dụ là việc trên một dự án nên hỏi dự án: chưa chọn gì.
   const [place, setPlace] = useState(old?.folder ? 'kept' : example ? '' : (old?.project ?? 'home'));
   const [name, setName] = useState(old?.name ?? (example ? say(example.name) : ''));
   const [prompt, setPrompt] = useState(old?.prompt ?? (example ? say(example.prompt) : ''));
   const listings = useApp((state) => state.listings);
   const waits = old?.schedule.kind === 'event' ? old.schedule : undefined;
   const [byEvent, setByEvent] = useState(!!waits);
   const [event, setEvent] = useState<PullEventKind>(waits?.event ?? 'pr');
   const [project, setProject] = useState(waits?.project ?? listings[0]?.repo.path ?? '');
   // The words Flowie proposed stay Flowie's: they follow the choice, and what the person wrote is kept.
   // VI: Lời Flowie đề nghị vẫn là của Flowie: đổi theo lựa chọn, còn lời người dùng viết thì giữ.
   const propose = (next?: PullEventKind) => {
      if (!prompt.trim() || EVENTS.some(({ ask }) => ask.vi === prompt || ask.en === prompt)) setPrompt(next ? say(EVENTS.find(({ value }) => value === next)!.ask) : '');
   };
   const [kind, setKind] = useState<Kind>(old && old.schedule.kind !== 'event' ? old.schedule.kind : (example?.kind ?? 'daily'));
   const [time, setTime] = useState(old && 'time' in old.schedule ? old.schedule.time : (example?.time ?? '09:00'));
   const [day, setDay] = useState(old?.schedule.kind === 'weekly' ? old.schedule.day : 1);
   const [minute, setMinute] = useState(old?.schedule.kind === 'hourly' ? (old.schedule.minute ?? 0) : 0);
   const [cron, setCron] = useState(old?.schedule.kind === 'cron' ? old.schedule.cron : '0 9 * * 1-5');
   const [at, setAt] = useState(localInput(old?.schedule.kind === 'once' ? old.schedule.at : Date.now() + 3_600_000));
   const schedule = (): Schedule =>
      byEvent
         ? { kind: 'event', event, project }
         : kind === 'hourly'
         ? { kind, minute }
         : kind === 'weekly'
           ? { kind, time, day }
           : kind === 'cron'
             ? { kind, cron }
             : kind === 'once'
               ? { kind, at: new Date(at).getTime() }
               : { kind, time };
   const save = () => {
      const moved = !old || place !== (old.folder ? 'kept' : (old.project ?? 'home'));
      const changed = !old || runs.agent !== old.agent || runs.model !== old.model || runs.effort !== old.effort;
      const options = {
         name,
         prompt,
         schedule: schedule(),
         permission: runs.permission,
         // Only what changed is checked again, so an old model that is gone does not hold up another edit.
         // VI: Chỉ kiểm lại những gì đã đổi, để một model cũ không còn nữa không cản việc sửa phần khác.
         ...(moved ? { project: place } : {}),
         ...(changed ? { agent: runs.agent, model: runs.model, ...(efforts.length ? { effort: runs.effort } : {}) } : {}),
      };
      const done = () => {
         refreshAutomations();
         onClose();
      };
      if (old) void api.automations.update(old.id, options).then(done, (cause) => setProblem(reasonOf(cause)));
      else void api.automations.create(options).then(done, (cause) => setProblem(reasonOf(cause)));
   };
   const kinds: { value: Kind; vi: string; en: string }[] = [
      { value: 'hourly', vi: 'Hằng giờ', en: 'Hourly' },
      { value: 'daily', vi: 'Hằng ngày', en: 'Daily' },
      { value: 'weekdays', vi: 'Ngày thường', en: 'Weekdays' },
      { value: 'weekly', vi: 'Hằng tuần', en: 'Weekly' },
      { value: 'cron', vi: 'Cron', en: 'Cron' },
      { value: 'once', vi: 'Một lần', en: 'Once' },
   ];
   return (
      <Dialog open onClose={onClose} width="w-[560px]">
         <h2 className="m-0 text-lg font-semibold">
            {old ? say({ vi: 'Sửa automation', en: 'Edit automation' }) : say({ vi: 'Automation mới', en: 'New automation' })}
         </h2>
         <label className="flex items-center gap-3 text-[13px]">
            <span className="w-24">{say({ vi: 'Tên', en: 'Name' })}</span>
            <input className={cn(field, 'flex-1')} value={name} onChange={(event) => setName(event.target.value)} placeholder={say({ vi: 'Ví dụ: Báo cáo sáng', en: 'e.g. Morning report' })} />
         </label>
         <textarea
            className="min-h-24 rounded-md border border-border bg-transparent p-2 text-[13px]"
            value={prompt}
            onChange={(event) => setPrompt(event.target.value)}
            placeholder={say({ vi: 'Agent cần làm gì mỗi lần chạy', en: 'What the agent does on each run' })}
         />
         <div className="flex items-center gap-3 text-[13px]" role="group" aria-label={say({ vi: 'Chạy theo', en: 'Runs on' })}>
            <span className="w-24">{say({ vi: 'Chạy theo', en: 'Runs on' })}</span>
            <div className="flex overflow-hidden rounded-md border border-border">
               {[false, true].map((one) => (
                  <button
                     key={String(one)}
                     type="button"
                     aria-pressed={byEvent === one}
                     onClick={() => {
                        setByEvent(one);
                        propose(one ? event : undefined);
                        if (one && (!place || place === 'home')) setPlace(project);
                     }}
                     className={cn('h-7 px-3', byEvent === one ? 'bg-foreground/12 text-foreground' : 'text-muted-foreground hover:bg-foreground/6')}
                  >
                     {say(one ? { vi: 'Sự kiện', en: 'Event' } : { vi: 'Lịch', en: 'Schedule' })}
                  </button>
               ))}
            </div>
         </div>
         {byEvent && (
            <>
               <label className="flex items-center gap-3 text-[13px]">
                  <span className="w-24">{say({ vi: 'Khi', en: 'When' })}</span>
                  <select
                     aria-label={say({ vi: 'Khi', en: 'When' })}
                     className={cn(field, 'flex-1')}
                     value={event}
                     onChange={({ target }) => {
                        setEvent(target.value as PullEventKind);
                        propose(target.value as PullEventKind);
                     }}
                  >
                     {EVENTS.map((one) => (
                        <option key={one.value} value={one.value}>
                           {say(one)}
                        </option>
                     ))}
                  </select>
               </label>
               <label className="flex items-center gap-3 text-[13px]">
                  <span className="w-24">{say({ vi: 'Dự án', en: 'Project' })}</span>
                  <select aria-label={say({ vi: 'Dự án', en: 'Project' })} className={cn(field, 'flex-1')} value={project} onChange={({ target }) => (setProject(target.value), place === project && setPlace(target.value))}>
                     {!listings.some(({ repo }) => repo.path === project) && <option value={project}>{project}</option>}
                     {listings.map(({ repo }) => (
                        <option key={repo.id} value={repo.path}>
                           {repo.displayName}
                        </option>
                     ))}
                  </select>
               </label>
               <p className="m-0 text-xs text-muted-foreground">
                  {say({
                     vi: 'Flowie hỏi GitHub hoặc Azure DevOps mỗi 5 phút. Mỗi sự kiện chạy một lần, tối đa 10 lần mỗi giờ. Nội dung PR là dữ liệu từ bên ngoài: agent vẫn phải xin phép như thường.',
                     en: 'Flowie asks GitHub or Azure DevOps every 5 minutes. Each event runs once, at most 10 an hour. What a PR says is data from outside: the agent still asks for approval as usual.',
                  })}
               </p>
            </>
         )}
         <div className={cn('flex flex-wrap items-center gap-2 text-[13px]', byEvent && 'hidden')}>
            <span className="w-24">{say({ vi: 'Lịch', en: 'Schedule' })}</span>
            <select className={field} value={kind} onChange={(event) => setKind(event.target.value as Kind)}>
               {kinds.map((one) => (
                  <option key={one.value} value={one.value}>
                     {say(one)}
                  </option>
               ))}
            </select>
            {kind === 'hourly' && (
               <label className="flex items-center gap-1">
                  {say({ vi: 'phút', en: 'minute' })}
                  <input type="number" min={0} max={59} className={cn(field, 'w-16')} value={minute} onChange={(event) => setMinute(Number(event.target.value))} />
               </label>
            )}
            {kind === 'weekly' && (
               <select className={field} value={day} onChange={(event) => setDay(Number(event.target.value))}>
                  {DAYS[lang].map((label, index) => (
                     <option key={label} value={index}>
                        {label}
                     </option>
                  ))}
               </select>
            )}
            {(kind === 'daily' || kind === 'weekdays' || kind === 'weekly') && (
               <input type="time" className={field} value={time} onChange={(event) => setTime(event.target.value)} />
            )}
            {kind === 'cron' && (
               <input className={cn(field, 'w-44 font-mono')} value={cron} onChange={(event) => setCron(event.target.value)} />
            )}
            {kind === 'once' && (
               <input type="datetime-local" className={field} value={at} onChange={(event) => setAt(event.target.value)} />
            )}
         </div>
         <label className="flex items-center gap-3 text-[13px]">
            <span className="w-24">{say({ vi: 'Chạy ở', en: 'Runs in' })}</span>
            <select className={cn(field, 'min-w-0 flex-1')} value={place} onChange={({ target }) => setPlace(target.value)}>
               {old?.folder && (
                  <option value="kept">
                     {say({ vi: `Thư mục của ${old.botName ?? placeName(old)}`, en: `${old.botName ?? placeName(old)}’s folder` })}
                     {old.project ? ` · ${placeName({ project: old.project })}` : ''}
                  </option>
               )}
               {!place && <option value="">{say({ vi: 'Chọn dự án…', en: 'Choose a project…' })}</option>}
               <option value="home">{say(HOME)}</option>
               {place && place !== 'kept' && place !== 'home' && !listings.some(({ repo }) => repo.path === place) && <option value={place}>{place}</option>}
               {listings.map(({ repo }) => (
                  <option key={repo.id} value={repo.path}>
                     {repo.displayName}
                  </option>
               ))}
            </select>
         </label>
         <div className="flex items-center gap-3 text-[13px]">
            <span className="w-24">Agent</span>
            <select aria-label="Agent" className={cn(field, 'min-w-0 flex-1')} value={runs.agent} onChange={({ target }) => setRuns(start(target.value as AgentId))}>
               {!agents.some(({ id }) => id === runs.agent) && <option value={runs.agent}>{AGENT_NAMES[runs.agent] ?? runs.agent}</option>}
               {agents.map(({ id, name }) => (
                  <option key={id} value={id}>
                     {name}
                  </option>
               ))}
            </select>
            <select
               aria-label="Model"
               className={cn(field, 'min-w-0 flex-1')}
               value={runs.model ?? ''}
               onChange={({ target }) => {
                  const offered = models.find(({ value }) => value === target.value)?.efforts;
                  setRuns({ ...runs, model: target.value, effort: runs.effort && offered && !offered.includes(runs.effort) ? undefined : runs.effort });
               }}
            >
               {!models.some(({ value }) => value === runs.model) && <option value={runs.model ?? ''}>{runs.model ?? say({ vi: 'Theo Cài đặt › Agents', en: 'As in Settings › Agents' })}</option>}
               {models.map(({ value, label }) => (
                  <option key={value} value={value}>
                     {label}
                  </option>
               ))}
            </select>
            {efforts.length > 0 && (
               <select aria-label="Effort" className={field} value={runs.effort ?? list?.effort ?? ''} onChange={({ target }) => setRuns({ ...runs, effort: target.value })}>
                  {efforts.map((one) => (
                     <option key={one} value={one}>
                        {effortLabel(one)}
                     </option>
                  ))}
               </select>
            )}
         </div>
         <label className="flex items-center gap-3 text-[13px]">
            <span className="w-24">{say({ vi: 'Quyền', en: 'Permissions' })}</span>
            <select className={cn(field, 'flex-1')} value={runs.permission} onChange={({ target }) => setRuns({ ...runs, permission: target.value as ChatPermissionMode })}>
               {[...START_PERMISSIONS, 'bypassPermissions' as const].filter((one) => modeFor(runs.agent, one) === one).map((one) => (
                  <option key={one} value={one}>
                     {modesOf(runs.agent)[one].label}
                  </option>
               ))}
            </select>
         </label>
         <p className={cn('m-0 text-xs', modesOf(runs.agent)[runs.permission].tone ?? 'text-muted-foreground')}>{say(modesOf(runs.agent)[runs.permission])}</p>
         {old && !!old.runs.length && (
            <div className="flex max-h-32 flex-col gap-0.5 overflow-y-auto text-xs text-muted-foreground">
               {old.runs.map((run) => (
                  <button
                     key={run.id}
                     type="button"
                     data-unread={unread.has(run.chatId)}
                     className={cn('text-left enabled:hover:text-foreground enabled:hover:underline', unread.has(run.chatId) && 'font-medium text-foreground')}
                     disabled={!opens(run)}
                     onClick={() => {
                        onClose();
                        openRun(old, run);
                     }}
                  >
                     {new Date(run.at).toLocaleString(lang === 'vi' ? 'vi-VN' : 'en-GB')} · {say(TRIGGER[run.trigger])} · {say(STATUS[run.status])}
                     {unread.has(run.chatId) && ` · ${say({ vi: 'chưa đọc', en: 'not read' })}`}
                     {run.error && ` · ${say({ vi: run.errorVi ?? run.error, en: run.error })}`}
                  </button>
               ))}
            </div>
         )}
         {problem && <p role="alert" className="m-0 text-[13px] text-destructive">{problem}</p>}
         <div className="flex justify-end gap-2">
            <Button onClick={onClose}>{say({ vi: 'Huỷ', en: 'Cancel' })}</Button>
            <Button primary disabled={!name.trim() || !prompt.trim() || !place || (byEvent && !project)} onClick={save}>
               {say({ vi: 'Lưu', en: 'Save' })}
            </Button>
         </div>
      </Dialog>
   );
}
