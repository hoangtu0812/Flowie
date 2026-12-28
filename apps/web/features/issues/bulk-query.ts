export function bulkQuery(encoded: string): Record<string, unknown> {
   const result: Record<string, unknown> = {};
   const allowed = new Set([
      'teamId',
      'issueType',
      'projectId',
      'assigneeId',
      'creatorId',
      'cycleId',
      'scope',
      'query',
   ]);
   for (const [key, value] of new URLSearchParams(encoded)) {
      // Sort, ordering and grouping change only how rows are laid out, never which issues match,
      // so such a list can still be exported or bulk-changed.
      // VI: Sort, ordering và cách chia nhóm chỉ đổi cách bày các dòng, không đổi công việc nào
      // VI: khớp, nên danh sách đó vẫn xuất hoặc sửa hàng loạt được.
      if (
         [
            'workspaceId',
            'limit',
            'cursor',
            'sort',
            'ordering',
            'finished',
            'group',
            'subGroup',
         ].includes(key)
      )
         continue;
      if (allowed.has(key)) result[key] = value;
      else if (key === 'categories') result[key] = value.split(',');
      else if (key === 'filters') result[key] = JSON.parse(value);
      else if (['includeSubIssues', 'noTeam', 'noProject'].includes(key))
         result[key] = value === 'true';
      else throw new Error(`This list filter cannot be used for bulk changes: ${key}`);
   }
   // A list that hides finished issues must not export or change them either.
   // VI: Danh sách đang ẩn công việc đã xong thì cũng không được xuất hoặc sửa chúng.
   if (new URLSearchParams(encoded).get('finished') === 'hide') {
      const open = ['triage', 'backlog', 'unstarted', 'started'];
      const shown = (result.categories as string[] | undefined) ?? open;
      result.categories = shown.filter((category) => open.includes(category));
      if (!(result.categories as string[]).length) throw new Error('No issues to show.');
   }
   return result;
}
