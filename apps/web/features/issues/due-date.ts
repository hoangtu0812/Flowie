/** Calendar day (`YYYY-MM-DD`) it is now in a time zone. VI: Ngày hiện tại (`YYYY-MM-DD`) ở một múi giờ. */
export const dayIn = (timezone: string, now = new Date()) =>
   new Intl.DateTimeFormat('en-CA', { timeZone: timezone }).format(now);

/**
 * An unfinished issue is overdue from the day after its due date, as in the "Overdue" filter.
 * VI: Issue chưa xong tính là quá hạn từ ngày sau hạn xử lý, giống bộ lọc "Overdue".
 */
export const isOverdue = (
   issue: { dueDate?: string; status: { category: string } },
   today: string
) =>
   !!issue.dueDate &&
   issue.dueDate.slice(0, 10) < today &&
   !['completed', 'canceled'].includes(issue.status.category);
