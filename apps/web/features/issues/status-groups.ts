import { NO_MILESTONE } from './milestone-groups';
import { NO_SUB_PROJECT } from './sub-project-groups';

type StatusLike = { name: string; category: string };
type FilterLike = { columnId: string; operator: string };

const OPEN_CATEGORIES = ['unstarted', 'started', 'backlog'];
// Default statuses in those categories that are not work to pick up now.
// VI: Status mặc định thuộc các category trên nhưng chưa phải việc cần làm ngay.
const FOLDED_NAMES = ['paused', 'product feedback', 'idea'];

/**
 * Whether a List group starts open. Status groups open only for work to be done, so a renamed or
 * custom status follows its category; asking for statuses in the filter bar opens what it returns.
 * VI: Nhóm ở List có mở sẵn không. Nhóm status chỉ mở sẵn cho việc cần làm; status đổi tên hoặc tự
 * VI: tạo thì theo category. Khi bộ lọc đã chọn status thì mở sẵn các nhóm trả về.
 */
export function startsOpen(status: StatusLike | undefined, filters: FilterLike[]): boolean {
   if (!status) return true;
   const asked = filters.some(
      (filter) =>
         ['status', 'statusType'].includes(filter.columnId) &&
         ['is', 'is any of'].includes(filter.operator)
   );
   return (
      asked ||
      (OPEN_CATEGORIES.includes(status.category) &&
         !FOLDED_NAMES.includes(status.name.trim().toLowerCase()))
   );
}

export type GroupKey =
   'status' | 'assignee' | 'priority' | 'project' | 'subProject' | 'milestone' | 'none';
/** One count of the server; `subId` is null for the whole group. VI: Một số đếm của server; `subId` là null cho cả nhóm. */
export type GroupTotal = { id: string; subId: string | null; count: number };

type GroupedIssue = {
   status: { id: string };
   assignee?: { id: string } | null;
   priority: { id: string };
   project?: { id: string } | null;
   milestone?: { id: string } | null;
   subProjectLabels?: { id: string }[];
};

/**
 * Ids of the groups an issue is in, the same ones the server counts by (`GROUPS` in issue_search.py).
 * VI: Id các nhóm chứa issue, trùng với id server dùng để đếm (`GROUPS` trong issue_search.py).
 */
export function groupIds(issue: GroupedIssue, key: GroupKey): string[] {
   switch (key) {
      case 'status':
         return [issue.status.id];
      case 'assignee':
         return [issue.assignee?.id ?? 'unassigned'];
      case 'priority':
         return [issue.priority.id];
      case 'project':
         return [issue.project?.id ?? ''];
      case 'milestone':
         return [issue.milestone?.id ?? NO_MILESTONE];
      case 'subProject':
         return issue.subProjectLabels?.length
            ? issue.subProjectLabels.map(({ id }) => id)
            : [NO_SUB_PROJECT];
      default:
         return ['all'];
   }
}

/** Where a sub-group's count is kept, beside those of whole groups. VI: Khoá giữ số đếm của sub-group, cạnh khoá của cả nhóm. */
export const subGroupKey = (group: string, sub: string) => `${group}/${sub}`;

/**
 * Matching issues of each group and sub-group that are not loaded yet; complete ones are left out.
 * Kept instead of the totals, so moving a loaded issue to another group keeps both counts right.
 * VI: Số issue khớp chưa tải của từng nhóm và sub-group; nhóm đã đủ thì bỏ ra. Giữ số này thay cho
 * VI: tổng, để khi một issue đã tải chuyển nhóm thì số đếm của cả hai nhóm vẫn đúng.
 */
export function unloadedByGroup(
   totals: GroupTotal[] = [],
   issues: GroupedIssue[],
   group: GroupKey,
   subGroup?: GroupKey
): Record<string, number> {
   const left = Object.fromEntries(
      totals.map(({ id, subId, count }) => [subId === null ? id : subGroupKey(id, subId), count])
   );
   for (const issue of issues)
      for (const id of groupIds(issue, group)) {
         left[id] -= 1;
         if (subGroup)
            for (const subId of groupIds(issue, subGroup)) left[subGroupKey(id, subId)] -= 1;
      }
   return Object.fromEntries(Object.entries(left).filter(([, count]) => count > 0));
}
