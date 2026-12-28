import { authenticatedFetch, loadCurrentWorkspace } from '@/lib/workspaces';
import { toast } from 'sonner';
import type { Link, Shift } from './timeline-schedule';

const api = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1';

/** Sends one write and shows the API's reason when it is refused. VI: Gửi một lần ghi và hiện lý do khi API từ chối. */
async function write(path: string, init: RequestInit, fallback: string): Promise<boolean> {
   try {
      const response = await authenticatedFetch(`${api}${path}`, {
         headers: { 'content-type': 'application/json' },
         ...init,
      });
      if (response.ok) return true;
      const payload = (await response.json().catch(() => null)) as { message?: string } | null;
      toast.error(payload?.message ?? fallback);
   } catch (error) {
      toast.error(error instanceof Error ? error.message : fallback);
   }
   return false;
}

/** `to` waits for `from`: stored as "from blocks to". VI: `to` chờ `from`: lưu là "from chặn to". */
export async function linkIssues({ from, to }: Link): Promise<boolean> {
   const workspaceId = (await loadCurrentWorkspace()).id;
   return write(
      `/issues/${to}/relations`,
      {
         method: 'POST',
         body: JSON.stringify({ workspaceId, relatedIssueId: from, type: 'BLOCKS' }),
      },
      'Could not link the issues.'
   );
}

export async function unlinkIssues({ from, to }: Link): Promise<boolean> {
   const workspaceId = (await loadCurrentWorkspace()).id;
   return write(
      `/issues/${to}/relations/${from}?${new URLSearchParams({ workspaceId })}`,
      { method: 'DELETE' },
      'Could not remove the link.'
   );
}

/** All dates in one transaction: if one issue changed meanwhile, none moves. VI: Mọi ngày trong một transaction: một issue đã đổi thì không issue nào dời. */
export async function rescheduleIssues(
   shifts: Shift<{ id: string; version?: number }>[]
): Promise<boolean> {
   const workspaceId = (await loadCurrentWorkspace()).id;
   return write(
      '/issues/reschedule',
      {
         method: 'POST',
         body: JSON.stringify({
            workspaceId,
            items: shifts.map(({ issue, startDate, targetDate }) => ({
               id: issue.id,
               startDate,
               targetDate,
               expectedVersion: issue.version,
            })),
         }),
      },
      'Could not move the dependent issues.'
   );
}
