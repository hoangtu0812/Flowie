'use client';

import {
   DISPLAY_DEFAULTS,
   useDisplaySettingsStore,
   type GroupingKey,
   type OrderingKey,
} from '@/store/display-settings-store';
import { useViewStore } from '@/store/view-store';
import {
   parseAsArrayOf,
   parseAsBoolean,
   parseAsString,
   parseAsStringLiteral,
   useQueryStates,
} from 'nuqs';
import { useEffect, useRef } from 'react';
import {
   currentIssueColumns,
   decodeIssueColumns,
   encodeIssueColumns,
   resolveIssueColumns,
   useIssueColumns,
   useIssueColumnsOverride,
} from './issue-columns';

const GROUPINGS = [
   'status',
   'assignee',
   'priority',
   'project',
   'subProject',
   'milestone',
   'none',
] as const satisfies readonly GroupingKey[];
const ORDERINGS = [
   'priority',
   'created',
   'title',
   'manual',
] as const satisfies readonly OrderingKey[];

const parsers = {
   layout: parseAsStringLiteral(['list', 'board'] as const),
   group: parseAsStringLiteral(GROUPINGS),
   subgroup: parseAsStringLiteral(GROUPINGS),
   order: parseAsStringLiteral(ORDERINGS),
   recency: parseAsBoolean,
   completed: parseAsStringLiteral(['all', 'none'] as const),
   subissues: parseAsBoolean,
   empty: parseAsBoolean,
   cols: parseAsArrayOf(parseAsString),
};

const DEFAULT_COLUMNS = encodeIssueColumns(resolveIssueColumns(null)).join(',');

/** A value for the URL, or null when it is the default so the URL stays short. */
const unlessDefault = <T>(value: T, fallback: T) => (value === fallback ? null : value);

/**
 * Keeps the issue list's Display options and columns in the URL so a copied link opens the same
 * view (filters already live in `?filters=`). On open, parameters in the URL win over the saved
 * settings; invalid ones are ignored. Afterwards every change is written back with `replace`,
 * leaving out values that equal the defaults.
 * VI: Giữ Display options và cột của danh sách issue trên URL để link copy mở ra đúng chế độ xem
 * (filter đã nằm trong `?filters=`). Khi mở, tham số trên URL thắng cấu hình đã lưu; tham số sai
 * bị bỏ qua. Sau đó mọi thay đổi được ghi lại bằng `replace`, bỏ các giá trị bằng mặc định.
 */
export function useDisplayUrl() {
   const [query, setQuery] = useQueryStates(parsers, { history: 'replace' });
   const applied = useRef(false);
   const settings = useDisplaySettingsStore();
   const viewType = useViewStore((state) => state.viewType);
   const columns = useIssueColumns();

   useEffect(() => {
      if (applied.current) return;
      applied.current = true;
      const patch = {
         ...(query.group && { grouping: query.group }),
         ...(query.subgroup && { subGrouping: query.subgroup }),
         ...(query.order && { ordering: query.order }),
         ...(query.recency !== null && { orderCompletedByRecency: query.recency }),
         ...(query.completed && { completedIssues: query.completed }),
         ...(query.subissues !== null && { showSubIssues: query.subissues }),
         ...(query.empty !== null && { showEmptyGroups: query.empty }),
      };
      if (Object.keys(patch).length) useDisplaySettingsStore.setState(patch);
      if (query.layout)
         useViewStore.getState().setViewType(query.layout === 'board' ? 'grid' : 'list');
      const override = query.cols && decodeIssueColumns(query.cols);
      if (override) useIssueColumnsOverride.setState({ value: override });
      // Runs once on open: later URL writes come from the stores, not the other way round.
      // VI: Chỉ chạy một lần khi mở: các lần ghi URL sau đến từ store, không ngược lại.
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, []);

   useEffect(() => {
      // Read the stores directly: on the first run the values above may predate the URL patch.
      // VI: Đọc thẳng từ store: ở lần chạy đầu, giá trị phía trên có thể có trước khi áp URL.
      const state = useDisplaySettingsStore.getState();
      const cols = encodeIssueColumns(currentIssueColumns());
      void setQuery({
         layout: useViewStore.getState().viewType === 'grid' ? 'board' : null,
         group: unlessDefault(state.grouping, DISPLAY_DEFAULTS.grouping),
         subgroup: unlessDefault(state.subGrouping, DISPLAY_DEFAULTS.subGrouping),
         order: unlessDefault(state.ordering, DISPLAY_DEFAULTS.ordering),
         recency: unlessDefault(
            state.orderCompletedByRecency,
            DISPLAY_DEFAULTS.orderCompletedByRecency
         ),
         completed: unlessDefault(state.completedIssues, DISPLAY_DEFAULTS.completedIssues),
         subissues: unlessDefault(state.showSubIssues, DISPLAY_DEFAULTS.showSubIssues),
         empty: unlessDefault(state.showEmptyGroups, DISPLAY_DEFAULTS.showEmptyGroups),
         cols: cols.join(',') === DEFAULT_COLUMNS ? null : cols,
      });
   }, [
      setQuery,
      viewType,
      columns,
      settings.grouping,
      settings.subGrouping,
      settings.ordering,
      settings.orderCompletedByRecency,
      settings.completedIssues,
      settings.showSubIssues,
      settings.showEmptyGroups,
   ]);
}
