'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { LayoutTemplate } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { previewUrl } from '@/features/projects/details/project-ui-map';
import { messages } from '@/features/issues/messages.vi';
import { useMessages } from '@/features/shared/use-messages';
import { responseData } from '@/lib/http';
import { authenticatedFetch } from '@/lib/workspaces';

const api = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1';

type Finding = { screen: string; severity: 'error' | 'warning'; code: string; message: string };

type Proposal = {
   revisionId: string;
   screenId: string;
   key: string;
   name: string;
   version: number;
   changeSummary: string;
   repositoryId: string;
   repositoryName: string;
   conflict: boolean;
};

/**
 * The task's UI Map proposals (DTD-1108): each screen before (current version) and after (this
 * task's proposal) side by side, with Apply and Discard. Completing the task applies them; a
 * proposal made against an older version is marked as a conflict and must be proposed again.
 * Hidden while the task proposes nothing.
 * VI: Các đề xuất UI Map của task (DTD-1108): mỗi màn hình hiện trước (version hiện tại) và sau
 * VI: (đề xuất của task) cạnh nhau, kèm Áp dụng và Bỏ. Hoàn thành task thì các đề xuất được áp dụng;
 * VI: đề xuất dựa trên version cũ bị đánh dấu xung đột và cần đề xuất lại. Ẩn khi task không đề
 * VI: xuất gì.
 */
export function IssuePrototype({
   workspaceId,
   issueId,
   projectId,
   orgId,
   statusKey,
}: {
   workspaceId?: string;
   issueId: string;
   projectId?: string;
   orgId: string;
   statusKey?: string;
}) {
   const tx = useMessages(messages);
   const [proposals, setProposals] = useState<Proposal[]>([]);
   const [findings, setFindings] = useState<Finding[]>([]);

   const load = useCallback(async () => {
      if (!workspaceId) return;
      try {
         const list = await responseData<Proposal[]>(
            await authenticatedFetch(
               `${api}/ui-map/issues/${issueId}/proposals?workspaceId=${workspaceId}`
            )
         );
         setProposals(list);
         // The same check agents run before proposing, so the reviewer sees what is still open.
         // VI: Cùng bước kiểm tra agent chạy trước khi đề xuất, để người duyệt thấy còn gì chưa xong.
         const reports = await Promise.all(
            [...new Set(list.map((p) => p.repositoryId))].map(async (repositoryId) =>
               responseData<{ findings: Finding[] }>(
                  await authenticatedFetch(
                     `${api}/ui-map/repositories/${repositoryId}/check?workspaceId=${workspaceId}&issueId=${issueId}`
                  )
               )
            )
         );
         setFindings(reports.flatMap((report) => report.findings));
      } catch {
         setProposals([]);
         setFindings([]);
      }
   }, [issueId, workspaceId]);

   // Reloaded when the status changes, since completing the task applies the proposals.
   // VI: Tải lại khi đổi trạng thái, vì hoàn thành task sẽ áp dụng các đề xuất.
   useEffect(() => {
      void load();
   }, [load, statusKey]);

   if (!proposals.length || !workspaceId) return null;

   const act = async (path: string, method: string, done: string) => {
      try {
         await responseData(
            await authenticatedFetch(`${api}${path}?workspaceId=${workspaceId}`, { method })
         );
         toast.success(done);
         await load();
      } catch (error) {
         toast.error((error as Error).message);
      }
   };

   return (
      <section className="flex flex-col gap-2" aria-label={tx('Prototype')}>
         <h3 className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <LayoutTemplate className="size-3.5" aria-hidden="true" />
            {tx('Prototype')}
            <span className="tabular-nums">{proposals.length}</span>
            {projectId && (
               <Link
                  href={`/${orgId}/project/${projectId}/ui-map`}
                  className="ml-auto font-normal hover:underline"
               >
                  {tx('Open UI Map')}
               </Link>
            )}
         </h3>
         <p className="text-xs text-muted-foreground">
            {tx('These screens become the new versions when the task is done.')}
         </p>
         {findings.length > 0 && (
            <ul
               aria-label={tx('Prototype check')}
               className="flex flex-col gap-1 rounded-md border border-dashed p-2 text-xs"
            >
               {findings.map((finding, index) => (
                  <li
                     key={index}
                     className={
                        finding.severity === 'error' ? 'text-destructive' : 'text-muted-foreground'
                     }
                  >
                     {finding.screen && <span className="font-medium">{finding.screen}: </span>}
                     {finding.message}
                  </li>
               ))}
            </ul>
         )}
         {proposals.map((proposal) => (
            <div key={proposal.revisionId} className="flex flex-col gap-2 rounded-md border p-3">
               <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="font-medium">{proposal.name}</span>
                  <span className="text-xs text-muted-foreground">
                     {proposal.repositoryName} · {proposal.key}
                  </span>
                  {proposal.version === 0 ? (
                     <Badge variant="outline">{tx('New screen')}</Badge>
                  ) : (
                     <Badge variant="outline">v{proposal.version}</Badge>
                  )}
                  {proposal.conflict && (
                     <Badge variant="destructive">
                        {tx('Changed since proposed (v{version})', { version: proposal.version })}
                     </Badge>
                  )}
                  <span className="ml-auto flex gap-1">
                     <Button
                        size="sm"
                        disabled={proposal.conflict}
                        onClick={() =>
                           void act(
                              `/ui-map/revisions/${proposal.revisionId}/apply`,
                              'POST',
                              tx('Proposal applied.')
                           )
                        }
                     >
                        {tx('Apply')}
                     </Button>
                     <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                           if (!window.confirm(tx('Discard this proposal?'))) return;
                           void act(
                              `/ui-map/revisions/${proposal.revisionId}`,
                              'DELETE',
                              tx('Proposal discarded.')
                           );
                        }}
                     >
                        {tx('Discard')}
                     </Button>
                  </span>
               </div>
               {proposal.changeSummary && <p className="text-xs">{proposal.changeSummary}</p>}
               <div className="grid grid-cols-2 gap-2">
                  {[
                     { label: tx('Before'), version: proposal.version },
                     { label: tx('After'), revisionId: proposal.revisionId },
                  ].map((side) => (
                     <figure key={side.label} className="flex flex-col gap-1">
                        <figcaption className="text-xs text-muted-foreground">
                           {side.label}
                        </figcaption>
                        {side.revisionId || side.version ? (
                           <iframe
                              sandbox="allow-scripts allow-modals"
                              src={previewUrl(workspaceId, {
                                 screenId: proposal.screenId,
                                 version: side.version || undefined,
                                 revisionId: side.revisionId,
                              })}
                              title={`${proposal.name} · ${side.label}`}
                              loading="lazy"
                              className="h-64 w-full rounded border bg-white"
                           />
                        ) : (
                           <div className="grid h-64 place-items-center rounded border text-xs text-muted-foreground">
                              {tx('New screen')}
                           </div>
                        )}
                     </figure>
                  ))}
               </div>
            </div>
         ))}
      </section>
   );
}
