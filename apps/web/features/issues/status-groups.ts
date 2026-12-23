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

/** Matching issues of each status that are not loaded yet; statuses fully loaded are left out. */
export function unloadedByStatus(
   totals: Record<string, number> = {},
   issues: { status: { id: string } }[]
): Record<string, number> {
   const left = { ...totals };
   for (const { status } of issues) if (status.id in left) left[status.id] -= 1;
   return Object.fromEntries(Object.entries(left).filter(([, count]) => count > 0));
}
