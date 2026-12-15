import { session } from 'electron';
import { Problem } from './git';

export type Task = {
   code: string;
   title: string;
   status: string;
   color: string;
   project?: { id: string; name: string };
   url: string;
};
export type Wanted = { project?: string; query?: string };

const OPEN = 'TRIAGE,BACKLOG,UNSTARTED,STARTED';
const SECONDS = 1000;

/**
 * Reads tasks from Flowie with the sign-in the app already has, and never writes. The workspace page
 * gets only what is listed here: no cookie, and no way to ask for another address.
 * VI: Đọc task từ Flowie bằng phiên đăng nhập app đang có, không bao giờ ghi. Trang workspace chỉ nhận
 * VI: được những gì có ở đây: không có cookie, và không có cách hỏi địa chỉ khác.
 */
export function readTasks(flowie: URL, pageAddress: () => string) {
   const root = flowie.href.replace(/\/$/, '');
   let renewing: Promise<unknown> | undefined;
   let renewed = 0;

   async function ask(way: string, values: Record<string, string> = {}) {
      const url = `${root}/api/v1/${way}?${new URLSearchParams(values)}`;
      const send = (address: string, method = 'GET') =>
         session.defaultSession.fetch(address, {
            method,
            credentials: 'include',
            redirect: 'error',
            signal: AbortSignal.timeout(20 * SECONDS),
         });
      try {
         const before = renewed;
         let answer = await send(url);
         // The page may have renewed the sign-in at this same moment, so ask again either way.
         // VI: Trang web có thể vừa gia hạn phiên đúng lúc này, nên dù thế nào cũng hỏi lại.
         // An answer that comes late, after a renewal, needs no second one.
         // VI: Câu trả lời tới muộn, sau khi đã gia hạn, thì không cần gia hạn lần nữa.
         if (answer.status === 401) {
            if (before === renewed) {
               renewing ??= send(`${root}/api/v1/auth/refresh`, 'POST').finally(() => {
                  renewing = undefined;
                  renewed++;
               });
               await renewing;
            }
            answer = await send(url);
         }
         if (answer.status === 404) return;
         if (answer.ok) return await answer.json();
         throw new Error(`HTTP ${answer.status}`);
      } catch (cause) {
         const { message } = cause as Error;
         throw new Problem(
            `Không lấy được task từ Flowie (${message}).`,
            `Could not read tasks from Flowie (${message}).`
         );
      }
   }

   // The Flowie workspace the person has open, or their first.
   // VI: Workspace Flowie người dùng đang mở, hoặc workspace đầu tiên của họ.
   async function place() {
      const memberships: { workspace: { id: string; slug: string } }[] =
         (await ask('workspaces/me'))?.data ?? [];
      const key = pageAddress()
         .slice(root.length + 1)
         .split(/[/?#]/)[0];
      const all = memberships.map(({ workspace }) => workspace);
      const found = all.find(({ id, slug }) => id === key || slug === key) ?? all[0];
      if (found) return found;
      throw new Problem('Bạn chưa ở workspace Flowie nào.', 'You are in no Flowie workspace yet.');
   }

   const read = (issue: any, slug: string): Task => ({
      code: String(issue.identifier),
      title: String(issue.title),
      status: String(issue.status?.name ?? ''),
      color: String(issue.status?.color ?? ''),
      project: issue.project && {
         id: String(issue.project.id),
         name: String(issue.project.name),
      },
      url: `${root}/${encodeURIComponent(slug)}/issue/${encodeURIComponent(issue.identifier)}`,
   });

   return {
      // Those of the person, unless they chose a project or search for something.
      // VI: Task của người dùng, trừ khi họ chọn một dự án hoặc tìm kiếm.
      async list({ project, query }: Wanted = {}) {
         const { id, slug } = await place();
         const { data = [], meta } =
            (await ask('issues', {
               workspaceId: id,
               categories: OPEN,
               limit: '100',
               ...(project && { projectId: String(project) }),
               ...(query && { query: String(query).slice(0, 200) }),
               ...(!project && !query && { scope: 'assigned' }),
            })) ?? {};
         return { tasks: (data as any[]).map((issue) => read(issue, slug)), total: meta?.total };
      },
      async projects() {
         const { id } = await place();
         const answer = await ask('projects', { workspaceId: id, limit: '100' });
         return ((answer?.data ?? []) as any[]).map((project) => ({
            id: String(project.id),
            name: String(project.name),
         }));
      },
      async find(codes: string[]) {
         const { id, slug } = await place();
         const found = await Promise.all(
            codes.map(async (code) => {
               const answer = await ask(`issues/lookup/${encodeURIComponent(code)}`, {
                  workspaceId: id,
               });
               return answer?.data && read(answer.data, slug);
            })
         );
         return found.filter(Boolean) as Task[];
      },
   };
}
