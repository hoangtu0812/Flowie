import { addDays } from '../../../components/common/timeline/timeline-scale';
import { issueSpan, type ScheduledIssue } from '../../../lib/issue-span';

/** Finish-to-start: `to` can start once `from` is finished. VI: `to` bắt đầu được khi `from` đã xong. */
export type Link = { from: string; to: string };

/** An issue with neither a start nor an end of its own. VI: Issue chưa có ngày bắt đầu lẫn kết thúc. */
export const isUndated = (issue: ScheduledIssue) =>
   !issue.startDate && !issue.targetDate && !issue.dueDate;

/**
 * The day work on a blocked issue is planned to begin: its start date, else its end (an issue with a
 * deadline only is work that happens by that day). Its creation day, which the bar falls back to,
 * is not a plan.
 * VI: Ngày dự kiến bắt đầu issue bị chặn: ngày bắt đầu, không có thì ngày kết thúc (issue chỉ có
 * VI: hạn là việc diễn ra trước hạn đó). Ngày tạo, thứ thanh dùng tạm, không phải kế hoạch.
 */
const plannedStart = (issue: ScheduledIssue) =>
   issue.startDate?.slice(0, 10) ?? issueSpan(issue).end;

/** Whether `blocked` is planned to begin before `blocker` has finished. VI: `blocked` có bắt đầu trước khi `blocker` xong không. */
export function overlaps(blocker: ScheduledIssue, blocked: ScheduledIssue): boolean {
   const end = issueSpan(blocker).end;
   const start = plannedStart(blocked);
   return Boolean(end && start && start <= end);
}

/** New dates of one issue; a side it did not have stays absent. VI: Ngày mới của một issue; phía chưa có thì để trống. */
export type Shift<T> = { issue: T; startDate?: string; targetDate?: string };

/**
 * The later dates that stop blocked issues from overlapping their blockers, along whole chains. Each
 * issue keeps its length, counted in calendar days (weekends included), and only ever moves later.
 * Frozen (finished or canceled) and undated issues stay where they are.
 * VI: Các ngày lùi để issue bị chặn không chồng lên issue chặn nó, theo cả chuỗi. Mỗi issue giữ độ
 * VI: dài, tính theo ngày lịch (gồm cuối tuần), và chỉ dời về sau. Issue đóng băng (đã xong hoặc đã
 * VI: huỷ) và issue chưa có ngày giữ nguyên.
 */
export function shiftsFor<T extends ScheduledIssue & { id: string }>(
   issues: T[],
   links: Link[],
   frozen: (issue: T) => boolean
): Shift<T>[] {
   const current = new Map(issues.map((issue) => [issue.id, issue]));
   const moved = new Map<string, Shift<T>>();
   // A chain is at most as long as the list, so this also ends on a loop saved before loops were
   // refused.
   // VI: Chuỗi dài nhất bằng số issue, nên vẫn dừng khi có vòng được lưu từ trước khi bị chặn.
   for (let pass = 0; pass < issues.length; pass++) {
      let changed = false;
      for (const { from, to } of links) {
         const blocker = current.get(from);
         const blocked = current.get(to);
         if (!blocker || !blocked || frozen(blocked) || isUndated(blocked)) continue;
         if (!overlaps(blocker, blocked)) continue;
         const finish = issueSpan(blocker).end!;
         let days = 0;
         while (addDays(plannedStart(blocked)!, days) <= finish) days++;
         const later = (day?: string | null) => (day ? addDays(day.slice(0, 10), days) : undefined);
         const startDate = later(blocked.startDate);
         const targetDate = later(issueSpan(blocked).end);
         current.set(to, {
            ...blocked,
            startDate: startDate ?? blocked.startDate,
            targetDate: targetDate ?? blocked.targetDate,
         });
         moved.set(to, {
            issue: issues.find((issue) => issue.id === to)!,
            startDate,
            targetDate,
         });
         changed = true;
      }
      if (!changed) break;
   }
   return [...moved.values()];
}
