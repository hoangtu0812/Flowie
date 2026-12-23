import type { ColumnSort } from './column-sorting';
export type IssueQuery = {
   sort?: ColumnSort[];
   ordering?: 'manual';
   /** Completed and canceled issues: after every open one, or left out. VI: Issue đã xong/huỷ: xếp sau mọi issue chưa xong, hoặc bỏ ra. */
   finished?: 'last' | 'hide';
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
   /** Every matching issue by status id; sent when the query has `finished`. */
   statusTotals?: Record<string, number>;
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
