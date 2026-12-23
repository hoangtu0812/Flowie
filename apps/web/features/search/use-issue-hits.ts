import { useEffect, useState } from 'react';
import { authenticatedFetch, loadCurrentWorkspace } from '@/lib/workspaces';

const api = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1';

type IssueHit = { id: string; identifier: string; title: string };
type Result = { query: string; hits: IssueHit[]; failed?: boolean };

/**
 * Issues of the whole workspace the account may see, by identifier or title, shortly after typing
 * stops. Search returns the newest matches, so a complete identifier is also looked up directly.
 * VI: Issue trong cả workspace mà tài khoản được xem, theo mã hoặc tiêu đề, ngay khi ngừng gõ. Tìm
 * VI: kiếm trả các kết quả mới nhất, nên mã đầy đủ còn được tra trực tiếp.
 */
export function useIssueHits(typed: string, limit: number) {
   const query = typed.trim().slice(0, 200);
   const [result, setResult] = useState<Result>({ query: '', hits: [] });
   useEffect(() => {
      if (!query) return;
      const controller = new AbortController();
      const get = async (path: string, params: Record<string, string>) => {
         const { id } = await loadCurrentWorkspace();
         return authenticatedFetch(
            `${api}${path}?${new URLSearchParams({ workspaceId: id, ...params })}`,
            { signal: controller.signal }
         );
      };
      const search = async (): Promise<IssueHit[]> => {
         const response = await get('/search', { query, kind: 'issue', limit: String(limit) });
         if (!response.ok) throw new Error('Search failed');
         const { data } = (await response.json()) as {
            data: { id: string; title: string; subtitle: string }[];
         };
         return data.map(({ id, title, subtitle }) => ({ id, title, identifier: subtitle }));
      };
      const lookup = async (): Promise<IssueHit[]> => {
         if (!/^[a-z0-9][a-z0-9_-]*-\d+$/i.test(query) || query.length > 100) return [];
         const response = await get(
            `/issues/lookup/${encodeURIComponent(query.toUpperCase())}`,
            {}
         );
         return response.ok ? [((await response.json()) as { data: IssueHit }).data] : [];
      };
      const timer = setTimeout(() => {
         void Promise.all([lookup(), search()]).then(
            (lists) => setResult({ query, hits: lists.flat() }),
            () => {
               if (!controller.signal.aborted) setResult({ query, hits: [], failed: true });
            }
         );
      }, 200);
      return () => {
         clearTimeout(timer);
         controller.abort();
      };
   }, [query, limit]);
   const current = result.query === query ? result : undefined;
   return {
      hits: current?.hits ?? [],
      searching: !!query && !current,
      failed: !!current?.failed,
   };
}
