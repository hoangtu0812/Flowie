// Automations, after Orca's automations page: every bot's scheduled work in one list with its schedule,
// next run and last runs, turned on or off, run now, edited or removed, and a dialog to make one.
// VI: Automations, theo trang automation của Orca: việc theo lịch của mọi bot trong một danh sách kèm lịch,
// VI: lần chạy tới và các lần chạy gần đây, bật hay tắt, chạy ngay, sửa hay xoá, và hộp thoại để tạo mới.
import { CalendarClock, Play, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { AutomationView } from '../ai/bot-types';
import type { PullEventKind, Schedule } from '../ai/schedule';
import { api } from './api';
import { BotTile } from './BotTile';
import { refreshBots, showBot, useBots } from './bot-store';
import { showProblem, useApp, useSay } from './store';
import { Button, cn, Dialog, IconButton, shortTimeAgo } from './ui';

const field = 'h-8 rounded-md border border-border bg-transparent px-2 text-[13px]';

export function AutomationsPage() {
   const say = useSay();
   const lang = useApp((state) => state.lang);
   const automations = useBots((state) => state.automations);
   const bots = useBots((state) => state.bots);
   const [editing, setEditing] = useState<AutomationView | 'new' | undefined>();
   const when = (at?: number) =>
      at ? new Date(at).toLocaleString(lang === 'vi' ? 'vi-VN' : 'en-GB', { dateStyle: 'short', timeStyle: 'short' }) : '—';
   return (
      <div className="flex min-w-0 flex-1 flex-col overflow-y-auto px-8 py-6" data-automations>
         <div className="flex items-center gap-2">
            <CalendarClock className="size-5" />
            <h1 className="m-0 flex-1 text-xl font-semibold">Automations</h1>
            <Button primary disabled={!bots.length} onClick={() => setEditing('new')}>
               <Plus className="size-4" />
               {say({ vi: 'Automation mới', en: 'New automation' })}
            </Button>
         </div>
         <p className="mt-1 text-[13px] text-muted-foreground">
            {bots.length
               ? say({
                    vi: 'Bot chạy việc theo lịch hoặc khi pull request có gì mới, kể cả khi app đóng, miễn máy đang bật. Look around và Tidy memory của từng bot nằm trong Settings của bot.',
                    en: 'Bots run work on a schedule or when something happens on a pull request, even with the app closed, while the computer is on. Each bot’s Look around and Tidy memory are in the bot’s Settings.',
                 })
               : say({ vi: 'Hãy tạo một bot trước (Bots › +).', en: 'Create a bot first (Bots › +).' })}
         </p>
         <div className="mt-4 flex flex-col divide-y divide-border rounded-lg border border-border">
            {!automations.length && (
               <div className="p-4 text-[13px] text-muted-foreground">
                  {say({ vi: 'Chưa có automation nào.', en: 'No automations yet.' })}
               </div>
            )}
            {automations.map((automation) => (
               <div key={automation.id} className="flex items-center gap-3 px-3 py-2.5 text-[13px]" data-automation-row={automation.name}>
                  <input
                     type="checkbox"
                     aria-label={say({ vi: 'Bật', en: 'On' })}
                     checked={automation.enabled}
                     onChange={(event) =>
                        void api.automations.update(automation.id, { enabled: event.target.checked }).then(refreshBots, showProblem)
                     }
                  />
                  <button type="button" className="flex min-w-0 flex-1 flex-col text-left" onClick={() => setEditing(automation)}>
                     <span className="truncate font-medium">{automation.name}</span>
                     <span className="truncate text-xs text-muted-foreground">
                        {say(automation.describe)}
                        {automation.schedule.kind !== 'event' && ` · ${say({ vi: 'lần tới', en: 'next' })} ${automation.enabled ? when(automation.nextRunAt) : '—'}`}
                        {automation.runs[0] && ` · ${say({ vi: 'lần trước', en: 'last' })} ${shortTimeAgo(automation.runs[0].at)} (${automation.runs[0].status})`}
                     </span>
                     {automation.problem && <span className="truncate text-xs text-destructive" title={say(automation.problem)}>{say(automation.problem)}</span>}
                  </button>
                  <button
                     type="button"
                     className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
                     onClick={() => showBot(automation.botId, automation.runs[0]?.chatId)}
                  >
                     <BotTile
                        name={automation.botName || '?'}
                        picture={bots.find(({ id }) => id === automation.botId)?.picture}
                        url={bots.find(({ id }) => id === automation.botId)?.pictureUrl}
                        size="size-4"
                     />
                     {automation.botName}
                  </button>
                  <IconButton
                     label={say({ vi: 'Chạy ngay', en: 'Run now' })}
                     onClick={() =>
                        void api.automations.run(automation.id).then((run) => {
                           refreshBots();
                           if (run.chatId) setTimeout(() => showBot(automation.botId, run.chatId), 350);
                        }, showProblem)
                     }
                  >
                     <Play />
                  </IconButton>
                  <IconButton
                     label={say({ vi: 'Xoá', en: 'Delete' })}
                     onClick={() => {
                        if (confirm(say({ vi: `Xoá automation "${automation.name}"?`, en: `Delete automation "${automation.name}"?` }))) {
                           void api.automations.remove(automation.id).then(refreshBots, showProblem);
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
// What a bot is asked to do on each event, until the person writes something else. VI: Việc giao cho bot ở mỗi sự kiện, tới khi người dùng viết khác.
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

function AutomationDialog({ editing, onClose }: { editing: AutomationView | 'new'; onClose: () => void }) {
   const say = useSay();
   const lang = useApp((state) => state.lang);
   const bots = useBots((state) => state.bots);
   const old = editing === 'new' ? undefined : editing;
   const [botId, setBotId] = useState(old?.botId ?? bots[0]?.id ?? '');
   const [name, setName] = useState(old?.name ?? '');
   const [prompt, setPrompt] = useState(old?.prompt ?? '');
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
   const [kind, setKind] = useState<Kind>(old && old.schedule.kind !== 'event' ? old.schedule.kind : 'daily');
   const [time, setTime] = useState(old && 'time' in old.schedule ? old.schedule.time : '09:00');
   const [day, setDay] = useState(old?.schedule.kind === 'weekly' ? old.schedule.day : 1);
   const [minute, setMinute] = useState(old?.schedule.kind === 'hourly' ? (old.schedule.minute ?? 0) : 0);
   const [cron, setCron] = useState(old?.schedule.kind === 'cron' ? old.schedule.cron : '0 9 * * 1-5');
   const [at, setAt] = useState(localInput(old?.schedule.kind === 'once' ? old.schedule.at : Date.now() + 3_600_000));
   const [runsIn, setRunsIn] = useState<'new' | 'home'>(old?.runsIn ?? 'new');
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
      const options = { name, prompt, schedule: schedule(), runsIn };
      const done = () => {
         refreshBots();
         onClose();
      };
      if (old) void api.automations.update(old.id, options).then(done, showProblem);
      else void api.automations.create(botId, options).then(done, showProblem);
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
            <span className="w-24">Bot</span>
            <select className={cn(field, 'flex-1')} value={botId} disabled={!!old} onChange={(event) => setBotId(event.target.value)}>
               {bots.map((bot) => (
                  <option key={bot.id} value={bot.id}>
                     {bot.name}
                  </option>
               ))}
            </select>
         </label>
         <label className="flex items-center gap-3 text-[13px]">
            <span className="w-24">{say({ vi: 'Tên', en: 'Name' })}</span>
            <input className={cn(field, 'flex-1')} value={name} onChange={(event) => setName(event.target.value)} placeholder={say({ vi: 'Ví dụ: Báo cáo sáng', en: 'e.g. Morning report' })} />
         </label>
         <textarea
            className="min-h-24 rounded-md border border-border bg-transparent p-2 text-[13px]"
            value={prompt}
            onChange={(event) => setPrompt(event.target.value)}
            placeholder={say({ vi: 'Bot cần làm gì mỗi lần chạy', en: 'What the bot does on each run' })}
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
                  <select aria-label={say({ vi: 'Dự án', en: 'Project' })} className={cn(field, 'flex-1')} value={project} onChange={({ target }) => setProject(target.value)}>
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
                     vi: 'Flowie hỏi GitHub hoặc Azure DevOps mỗi 5 phút. Mỗi sự kiện chạy một lần, tối đa 10 lần mỗi giờ. Nội dung PR là dữ liệu từ bên ngoài: bot vẫn phải xin phép như thường.',
                     en: 'Flowie asks GitHub or Azure DevOps every 5 minutes. Each event runs once, at most 10 an hour. What a PR says is data from outside: the bot still asks for approval as usual.',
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
            <select className={cn(field, 'flex-1')} value={runsIn} onChange={(event) => setRunsIn(event.target.value as 'new' | 'home')}>
               <option value="new">{say({ vi: 'Một chat mới mỗi lần', en: 'A new chat each time' })}</option>
               <option value="home">Home Chat</option>
            </select>
         </label>
         {old && !!old.runs.length && (
            <div className="flex max-h-32 flex-col gap-0.5 overflow-y-auto text-xs text-muted-foreground">
               {old.runs.map((run) => (
                  <div key={run.id}>
                     {new Date(run.at).toLocaleString(lang === 'vi' ? 'vi-VN' : 'en-GB')} · {run.trigger} · {run.status}
                     {run.error && ` · ${run.error}`}
                  </div>
               ))}
            </div>
         )}
         <div className="flex justify-end gap-2">
            <Button onClick={onClose}>{say({ vi: 'Huỷ', en: 'Cancel' })}</Button>
            <Button primary disabled={!name.trim() || !prompt.trim() || !botId || (byEvent && !project)} onClick={save}>
               {say({ vi: 'Lưu', en: 'Save' })}
            </Button>
         </div>
      </Dialog>
   );
}
