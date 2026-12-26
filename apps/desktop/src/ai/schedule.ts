// When an automation runs next, after Orca's automation schedules (shared/automations/*): the presets
// hourly, daily, weekdays and weekly at a local time, a five-field cron line, or one time only. Times are
// the computer's local time, as the person reads them.
// VI: Khi nào automation chạy lần tới, theo lịch automation của Orca: các mẫu hằng giờ, hằng ngày, ngày thường
// VI: và hằng tuần vào một giờ địa phương, một dòng cron năm trường, hoặc chỉ một lần. Giờ là giờ địa phương của
// VI: máy, đúng như người dùng đọc.

import type { AgentId, ChatPermissionMode } from './types';

export type Schedule =
   | { kind: 'hourly'; minute?: number }
   | { kind: 'daily' | 'weekdays'; time: string }
   | { kind: 'weekly'; time: string; day: number }
   | { kind: 'cron'; cron: string }
   | { kind: 'once'; at: number }
   // Not a time: something that happened on a project's pull requests; `project` is its folder (automations.ts, `watch`).
   // VI: Không phải giờ: điều xảy ra trên pull request của một dự án; `project` là thư mục của nó (automations.ts, `watch`).
   | { kind: 'event'; event: PullEventKind; project: string };
export type PullEventKind = 'pr' | 'check' | 'comment';
const EVENTS: Record<PullEventKind, { vi: string; en: string }> = {
   pr: { vi: 'Khi có PR mới', en: 'On a new PR' },
   check: { vi: 'Khi check của PR bị lỗi', en: 'When a PR check fails' },
   comment: { vi: 'Khi có nhận xét mới trên PR của tôi', en: 'On a new comment on my PR' },
};

// An automation as automations.ts keeps it, and one of its runs. VI: Automation như automations.ts giữ, và một lần chạy của nó.
export type AutomationRun = {
   id: string;
   at: number;
   trigger: 'scheduled' | 'manual' | 'event';
   // Its chat, the desk that stands on, and the agent; a run from when automations belonged to bots has only the chat.
   // VI: Chat của nó, bàn chứa chat đó, và agent; lượt chạy từ hồi automation còn thuộc về bot chỉ có chat.
   chatId?: string;
   worktreeId?: string;
   agent?: AgentId;
   // `started` is one still going, which its chat then says more of: working or waiting (automations.ts, `view`).
   // VI: `started` là lần chạy chưa xong, khi đó chat của nó cho biết rõ hơn: đang làm hay đang chờ (`view` trong automations.ts).
   status: 'started' | 'working' | 'waiting' | 'finished' | 'stopped' | 'failed' | 'missed';
   // It ended with nothing to tell (turn.ts `QUIET`). VI: Nó kết thúc mà không có gì để báo (`QUIET` trong turn.ts).
   quiet?: true;
   // Stopped by the end of the daemon it ran in, not by the person. VI: Bị dừng vì daemon chạy nó đã kết thúc, không phải do người dùng.
   cut?: true;
   // Workers it gave work to still run, or a report for it is not read (only in `view`). VI: Worker nó giao việc còn chạy, hoặc có báo cáo cho nó chưa được đọc (chỉ có trong `view`).
   workers?: true;
   error?: string;
   errorVi?: string;
};
export type Automation = {
   id: string;
   name: string;
   prompt: string;
   schedule: Schedule;
   enabled: boolean;
   // Where it runs: the project's folder, or the home folder with none. `folder` is the home of the bot it belonged to,
   // where it goes on running; the project is then the one that bot worked on.
   // VI: Nơi nó chạy: thư mục của dự án, không có thì là thư mục nhà. `folder` là thư mục nhà của bot từng có nó, nơi nó
   // VI: tiếp tục chạy; khi đó dự án là dự án mà bot ấy làm.
   project?: string;
   folder?: string;
   agent: AgentId;
   // Without them, those of Settings › Agents. VI: Không có thì theo Settings › Agents.
   model?: string;
   effort?: string;
   permissionMode: ChatPermissionMode;
   // The bot it belonged to, for phones that still list automations by bot. VI: Bot từng có nó, cho điện thoại còn liệt kê automation theo bot.
   botId?: string;
   botName?: string;
   nextRunAt?: number;
   lastRunAt?: number;
   createdAt: number;
   runs: AutomationRun[];
   // For one that waits for an event: what it already ran for or found when it began, and why the last look failed.
   // VI: Cho automation chờ sự kiện: những gì nó đã chạy hoặc đã có lúc bắt đầu, và vì sao lần xem gần nhất lỗi.
   seen?: string[];
   problem?: { vi: string; en: string };
};
export type AutomationView = Omit<Automation, 'seen'> & { describe: { vi: string; en: string } };

// The project or folder an automation runs in, by its last part; '' is the home folder.
// VI: Dự án hay thư mục automation chạy, theo phần cuối của đường dẫn; '' là thư mục nhà.
export const placeName = ({ folder, project }: Pick<Automation, 'folder' | 'project'>) => (folder ?? project ?? '').split(/[\\/]/).filter(Boolean).at(-1) ?? '';

const TIME = /^([01]?\d|2[0-3]):([0-5]\d)$/;
const MINUTE = 60_000;

export class ScheduleProblem extends Error {}

// Minutes and hours of "HH:MM". VI: Giờ và phút của "HH:MM".
function timeOf(text: string) {
   const match = TIME.exec(text.trim());
   if (!match) throw new ScheduleProblem(`"${text}" is not a time like 09:00.`);
   return { hour: Number(match[1]), minute: Number(match[2]) };
}

// One cron field as the set of values it allows: "*", "5", "1-5", "*/15", "1,15,30", "0-30/10".
// VI: Một trường cron thành tập giá trị nó cho phép.
function field(text: string, low: number, high: number) {
   const allowed = new Set<number>();
   for (const part of text.split(',')) {
      const [range, stepText] = part.split('/');
      const step = stepText === undefined ? 1 : Number(stepText);
      let from = low;
      let to = high;
      if (range !== '*') {
         const [a, b] = range.split('-');
         from = Number(a);
         to = b === undefined ? (stepText === undefined ? from : high) : Number(b);
      }
      if (![from, to, step].every(Number.isInteger) || step < 1 || from < low || to > high || from > to) {
         throw new ScheduleProblem(`"${text}" is not a valid cron field.`);
      }
      for (let value = from; value <= to; value += step) allowed.add(value);
   }
   return allowed;
}

// Minute, hour, day of month, month, day of week (0 or 7 is Sunday). VI: Phút, giờ, ngày, tháng, thứ (0 hay 7 là Chủ nhật).
export function parseCron(line: string) {
   const parts = line.trim().split(/\s+/);
   if (parts.length !== 5) throw new ScheduleProblem('A cron line has five fields: minute hour day month weekday.');
   const weekdays = field(parts[4], 0, 7);
   if (weekdays.has(7)) weekdays.add(0);
   return {
      minutes: field(parts[0], 0, 59),
      hours: field(parts[1], 0, 23),
      days: field(parts[2], 1, 31),
      months: field(parts[3], 1, 12),
      weekdays,
      // Cron's rule: when both day fields are limited, either may match. VI: Luật cron: khi cả hai trường ngày bị giới hạn, khớp một là đủ.
      eitherDay: parts[2] !== '*' && parts[4] !== '*',
   };
}

// Checks a schedule and gives it back in its stored form. VI: Kiểm tra lịch và trả về dạng lưu.
export function checkSchedule(schedule: Schedule): Schedule {
   switch (schedule.kind) {
      case 'hourly': {
         const minute = schedule.minute ?? 0;
         if (!Number.isInteger(minute) || minute < 0 || minute > 59) throw new ScheduleProblem('The minute is 0-59.');
         return { kind: 'hourly', minute };
      }
      case 'daily':
      case 'weekdays':
         timeOf(schedule.time);
         return { kind: schedule.kind, time: schedule.time.trim() };
      case 'weekly':
         timeOf(schedule.time);
         if (!Number.isInteger(schedule.day) || schedule.day < 0 || schedule.day > 6) {
            throw new ScheduleProblem('The day is 0 (Sunday) to 6 (Saturday).');
         }
         return { kind: 'weekly', time: schedule.time.trim(), day: schedule.day };
      case 'cron':
         parseCron(schedule.cron);
         return { kind: 'cron', cron: schedule.cron.trim().replace(/\s+/g, ' ') };
      case 'once':
         if (!Number.isFinite(schedule.at)) throw new ScheduleProblem('A one-time run needs a time.');
         return { kind: 'once', at: schedule.at };
      case 'event':
         if (!Object.hasOwn(EVENTS, schedule.event)) throw new ScheduleProblem('The event is pr, check or comment.');
         if (typeof schedule.project !== 'string' || !schedule.project.trim()) throw new ScheduleProblem('An event needs a project.');
         return { kind: 'event', event: schedule.event, project: schedule.project };
      default:
         throw new ScheduleProblem('Unknown schedule.');
   }
}

// The first run strictly after `after`, or undefined when there is none (a one-time run that passed).
// VI: Lần chạy đầu tiên sau hẳn `after`, hoặc undefined khi không còn (lần chạy một lần đã qua).
export function nextRun(schedule: Schedule, after: number): number | undefined {
   if (schedule.kind === 'event') return undefined;
   if (schedule.kind === 'once') return schedule.at > after ? schedule.at : undefined;
   const start = new Date(Math.floor(after / MINUTE) * MINUTE + MINUTE);
   start.setSeconds(0, 0);
   const cron =
      schedule.kind === 'cron'
         ? parseCron(schedule.cron)
         : schedule.kind === 'hourly'
           ? parseCron(`${schedule.minute ?? 0} * * * *`)
           : (() => {
                const { hour, minute } = timeOf(schedule.time);
                const days = schedule.kind === 'weekdays' ? '1-5' : schedule.kind === 'weekly' ? String(schedule.day) : '*';
                return parseCron(`${minute} ${hour} * * ${days}`);
             })();
   // Day by day, then minute by minute inside a matching day; a cron line can wait at most about four
   // years (29 February), so the search stops after five.
   // VI: Duyệt từng ngày, rồi từng phút trong ngày khớp; dòng cron chờ lâu nhất khoảng bốn năm (29/2), nên dừng sau năm năm.
   const at = new Date(start);
   for (let day = 0; day < 366 * 5; day += 1) {
      const dayOk = cron.eitherDay
         ? cron.days.has(at.getDate()) || cron.weekdays.has(at.getDay())
         : cron.days.has(at.getDate()) && cron.weekdays.has(at.getDay());
      if (cron.months.has(at.getMonth() + 1) && dayOk) {
         for (const hour of [...cron.hours].sort((a, b) => a - b)) {
            if (day === 0 && hour < at.getHours()) continue;
            for (const minute of [...cron.minutes].sort((a, b) => a - b)) {
               const candidate = new Date(at);
               candidate.setHours(hour, minute, 0, 0);
               if (candidate.getTime() >= start.getTime()) return candidate.getTime();
            }
         }
      }
      at.setDate(at.getDate() + 1);
      at.setHours(0, 0, 0, 0);
   }
   return undefined;
}

// A short description for the list, as Orca shows it. VI: Mô tả ngắn cho danh sách, như Orca hiện.
export function describeSchedule(schedule: Schedule, language: 'vi' | 'en') {
   const vi = language === 'vi';
   const DAYS = vi ? ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'] : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
   switch (schedule.kind) {
      case 'hourly':
         return vi ? `Hằng giờ, phút ${schedule.minute ?? 0}` : `Hourly at :${String(schedule.minute ?? 0).padStart(2, '0')}`;
      case 'daily':
         return vi ? `Hằng ngày ${schedule.time}` : `Daily at ${schedule.time}`;
      case 'weekdays':
         return vi ? `Ngày thường ${schedule.time}` : `Weekdays at ${schedule.time}`;
      case 'weekly':
         return vi ? `${DAYS[schedule.day]} hằng tuần ${schedule.time}` : `${DAYS[schedule.day]} weekly at ${schedule.time}`;
      case 'cron':
         return `cron ${schedule.cron}`;
      case 'once':
         return (vi ? 'Một lần ' : 'Once ') + new Date(schedule.at).toLocaleString(vi ? 'vi-VN' : 'en-GB');
      case 'event':
         return `${EVENTS[schedule.event][language]} · ${schedule.project.split(/[\\/]/).filter(Boolean).at(-1)}`;
   }
}
