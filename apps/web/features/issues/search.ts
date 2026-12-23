type SearchableIssue = { identifier: string; title: string; description?: string };
const normalize = (value: string) =>
   value.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLocaleLowerCase();

/** Searches identifiers and titles within the authorized, filtered view collection.
 * VI: Tìm mã và tiêu đề trong tập dữ liệu được cấp quyền và lọc của view. */
export function searchIssueCollection<T extends SearchableIssue>(
   issues: readonly T[],
   query: string
): T[] {
   const needle = normalize(query.trim());
   return needle
      ? issues.filter((issue) => normalize(`${issue.identifier} ${issue.title}`).includes(needle))
      : [];
}

type IssueHit = { id: string; identifier: string; title: string };

/** Issues of several lists without repeats, the one whose identifier was typed first.
 * VI: Issue từ nhiều danh sách, không trùng, issue đúng mã vừa gõ đứng đầu. */
export function mergeHits(query: string, ...lists: IssueHit[][]): IssueHit[] {
   const unique = [...new Map(lists.flat().map((hit) => [hit.id, hit])).values()];
   const exact = (hit: IssueHit) => hit.identifier.toLowerCase() === query.toLowerCase();
   return [...unique.filter(exact), ...unique.filter((hit) => !exact(hit))];
}
