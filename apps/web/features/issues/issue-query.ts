import type { ColumnSort } from './column-sorting';
import type { GroupKey, GroupTotal } from './status-groups';
export type IssueQuery = {
   sort?: ColumnSort[];
   ordering?: 'manual';
   /** Completed and canceled issues: after every open one, or left out. VI: Issue đã xong/huỷ: xếp sau mọi issue chưa xong, hoặc bỏ ra. */
   finished?: 'last' | 'hide';
   /** How the list is split, so the server counts each group. VI: Cách chia nhóm của danh sách, để server đếm từng nhóm. */
   group?: GroupKey;
   subGroup?: GroupKey;
   noTeam?: boolean;
   noProject?: boolean;
   issueType?: 'TASK' | 'BUG' | 'EPIC';
   scope?: 'assigned' | 'created' | 'subscribed' | 'activity';
   categories?: string[];
   projectId?: string;
   assigneeId?: string;
   creatorId?: string;
   cycleId?: string;
   query?: string;
   filters?: unknown[];
   includeSubIssues?: boolean;
};
export type PageMetadata = {
   total: number;
   limit: number;
   nextCursor: string | null;
   /** Every matching issue by group, and by sub-group inside it; sent when the query has `group`. VI: Mọi issue khớp theo nhóm, và theo sub-group trong nhóm; có khi truy vấn gửi `group`. */
   groupTotals?: GroupTotal[];
};
export function issueQueryParams(input: IssueQuery): URLSearchParams {
   const params = new URLSearchParams();
   for (const [key, value] of Object.entries(input)) {
      if (value === undefined || value === '' || (Array.isArray(value) && value.length === 0))
         continue;
      params.set(
         key,
         key === 'filters' || key === 'sort'
            ? JSON.stringify(value)
            : Array.isArray(value)
              ? value.join(',')
              : String(value)
      );
   }
   params.set('limit', '100');
   return params;
}
