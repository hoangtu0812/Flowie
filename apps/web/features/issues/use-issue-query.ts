'use client';
import { useEffect, useRef, useState } from 'react';
import { useIssuesStore } from '@/store/issues-store';
import { useFilterStore } from '@/store/filter-store';
import { useSearchStore } from '@/store/search-store';
import { useDisplaySettingsStore } from '@/store/display-settings-store';
import { useViewStore } from '@/store/view-store';
import { useParams } from 'next/navigation';
import type { IssueQuery } from './issue-query';

export function useIssueQuery(teamReference?: string, input: IssueQuery = {}, enabled = true) {
   const { orgId } = useParams<{ orgId: string }>();
   const { filters } = useFilterStore();
   const { isSearchOpen, searchQuery } = useSearchStore();
   const columnSorts = useDisplaySettingsStore((state) => state.columnSorts);
   const ordering = useDisplaySettingsStore((state) => state.ordering);
   const grouping = useDisplaySettingsStore((state) => state.grouping);
   const subGrouping = useDisplaySettingsStore((state) => state.subGrouping);
   const isList = useViewStore((state) => state.viewType) === 'list';
   const completedIssues = useDisplaySettingsStore((state) => state.completedIssues);
   const includeSubIssues = useDisplaySettingsStore((state) => state.showSubIssues);
   const loadIssues = useIssuesStore((state) => state.loadIssues);
   const loading = useIssuesStore((state) => state.loading);
   const [completed, setCompleted] = useState('');
   const options = {
      includeSubIssues,
      ...(columnSorts?.length
         ? { sort: columnSorts }
         : ordering === 'manual'
           ? { ordering: 'manual' as const }
           : {}),
      // Open issues come first so finished ones never fill the first page. A column sort keeps its
      // own order across statuses, unless the list is split by status anyway.
      // VI: Issue chưa xong đi trước để issue đã xong không chiếm trang đầu. Sort theo cột giữ
      // VI: nguyên thứ tự giữa các status, trừ khi danh sách vốn đã chia theo status.
      ...(completedIssues === 'none'
         ? { finished: 'hide' as const }
         : !columnSorts?.length || grouping === 'status'
           ? { finished: 'last' as const }
           : {}),
      group: grouping,
      ...(isList && subGrouping !== 'none' && subGrouping !== grouping
         ? { subGroup: subGrouping }
         : {}),
      ...input,
      filters: [...(input.filters ?? []), ...filters],
      query: isSearchOpen ? searchQuery.trim() : input.query,
   };
   const signature = JSON.stringify(options);
   const key = `${orgId}/${teamReference ?? '*'}/${signature}`;
   const optionsRef = useRef(options);
   optionsRef.current = options;
   useEffect(() => {
      if (!enabled) return;
      useIssuesStore.setState({ loading: true, error: undefined });
      let active = true;
      const timer = setTimeout(
         () => {
            void loadIssues(teamReference, optionsRef.current).finally(() => {
               if (active) setCompleted(key);
            });
         },
         optionsRef.current.query ? 200 : 0
      );
      return () => {
         active = false;
         clearTimeout(timer);
      };
   }, [loadIssues, teamReference, key, enabled]);
   return {
      loading: loading || completed !== key,
      retry: () => loadIssues(teamReference, optionsRef.current),
   };
}
