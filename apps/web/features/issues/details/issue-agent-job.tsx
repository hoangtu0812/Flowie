'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Bot, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@astryxdesign/core/Button';
import { SubmissionGate } from '@/features/shared/submission-gate';
import { useMessages } from '@/features/shared/use-messages';
import {
   cancelAgentJob,
   createAgentJob,
   loadAgentReadiness,
   type AgentJob,
   type AgentReadiness,
} from '@/lib/agent-jobs';
import { useIssuesStore } from '@/store/issues-store';
import { messages } from './agent-job-messages.vi';

type Tx = ReturnType<typeof useMessages<typeof messages>>;

/** Why the task can or cannot go to AI, worded for the person looking at the task. */
/** VI: Vì sao task giao được hay chưa giao được cho AI, viết cho người đang xem task. */
function readinessText(tx: Tx, readiness: AgentReadiness): string {
   const name = readiness.assignee?.name ?? '';
   const machine = readiness.machine?.name ?? '';
   switch (readiness.state) {
      case 'no_assignee':
         return tx('Assign the task before handing it to AI.');
      case 'no_repository':
         return tx("The task's project has no repository yet.");
      case 'no_machine':
         return tx('{name} has not paired a developer machine. Install flowie-agent first.', {
            name,
         });
      case 'no_active_machine':
         return tx('{name} has not chosen an active machine in Settings → Developer machines.', {
            name,
         });
      case 'never_connected':
         return tx('{machine} has never connected. Run `flowie-agent run` on it.', { machine });
      case 'claude_missing':
         return tx('Claude Code is not installed on {machine}.', { machine });
      case 'claude_signed_out':
         return tx('Claude Code is not signed in on {machine}. Run `claude` and sign in.', {
            machine,
         });
      case 'repository_unmapped':
         return tx(
            "{machine} has not mapped this project's repository. Run `flowie-agent repos add <folder>`.",
            { machine }
         );
      case 'offline':
         return tx('{machine} is offline. The job will wait until it reconnects.', { machine });
      default:
         return tx('{machine} is online and ready.', { machine });
   }
}

function jobText(tx: Tx, job: AgentJob): string {
   const machine = job.machineName ?? '';
   if (job.status === 'QUEUED') return tx('Waiting for the machine');
   if (job.status === 'LEASED') return tx('Picked up by {machine}', { machine });
   if (job.status === 'RUNNING') return tx('Running on {machine}', { machine });
   if (job.status === 'SUCCEEDED') return tx('Done');
   if (job.status === 'FAILED') return tx('Failed');
   return tx('Canceled');
}

/**
 * Sidebar block that hands a task to Claude Code on its assignee's active developer machine. The
 * server decides readiness; this only shows the first blocker, the hand-off button (one per mapped
 * repository when the project has several) and the open job with a cancel action. It refreshes
 * every 15 s while a job is open, since the machine picks work up on its next heartbeat.
 * VI: Khối sidebar giao task cho Claude Code trên máy developer active của assignee. Server quyết
 * VI: định sẵn sàng hay chưa; khối này chỉ hiện điều đang chặn đầu tiên, nút giao (mỗi repo đã map
 * VI: một nút khi dự án có nhiều repo) và job đang mở kèm nút huỷ. Tự làm mới mỗi 15 giây khi có job
 * VI: đang mở, vì máy nhận việc ở heartbeat kế tiếp.
 */
export function IssueAgentJob({ issueId, assigneeId }: { issueId: string; assigneeId?: string }) {
   const tx = useMessages(messages);
   const workspaceId = useIssuesStore((state) => state.workspaceId);
   const gate = useRef(new SubmissionGate());
   const [readiness, setReadiness] = useState<AgentReadiness>();
   const [busy, setBusy] = useState(false);

   const refresh = useCallback(async () => {
      if (!workspaceId) return;
      setReadiness(await loadAgentReadiness(workspaceId, issueId));
   }, [workspaceId, issueId]);

   useEffect(() => {
      void refresh().catch(() => setReadiness(undefined));
   }, [refresh, assigneeId]);

   const open = readiness?.openJob;
   useEffect(() => {
      if (!open) return;
      const timer = window.setInterval(() => void refresh().catch(() => undefined), 15_000);
      return () => window.clearInterval(timer);
   }, [open, refresh]);

   async function perform(operation: (workspace: string) => Promise<unknown>, success: string) {
      if (!workspaceId) return;
      await gate.current.run(async () => {
         setBusy(true);
         try {
            await operation(workspaceId);
            await refresh();
            toast.success(success);
         } catch (cause) {
            toast.error(cause instanceof Error ? cause.message : tx('The operation failed.'));
         } finally {
            setBusy(false);
         }
      });
   }

   if (!readiness) return null;
   const mapped = readiness.repositories.filter((repository) => repository.mapped);
   return (
      <div className="flex flex-col gap-2 text-sm">
         {open ? (
            <div className="flex items-center gap-2">
               <Bot className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
               <span className="min-w-0 flex-1 truncate" title={open.repositoryName ?? undefined}>
                  {jobText(tx, open)}
                  {open.attempt > 1 && (
                     <span className="text-muted-foreground">
                        {' · '}
                        {tx('Attempt {attempt}', { attempt: String(open.attempt) })}
                     </span>
                  )}
               </span>
               <Button
                  label={tx('Cancel AI job')}
                  tooltip={tx('Cancel AI job')}
                  icon={<X className="size-4" />}
                  isIconOnly
                  size="sm"
                  variant="ghost"
                  isDisabled={busy}
                  onClick={() =>
                     void perform(
                        (workspace) => cancelAgentJob(workspace, open.id),
                        tx('AI job canceled.')
                     )
                  }
               />
            </div>
         ) : (
            <>
               <p className="text-xs text-muted-foreground">{readinessText(tx, readiness)}</p>
               {readiness.canQueue &&
                  mapped.map((repository) => (
                     <Button
                        key={repository.id}
                        label={
                           mapped.length > 1
                              ? tx('Hand to AI · {repository}', { repository: repository.name })
                              : tx('Hand to AI')
                        }
                        icon={<Bot className="size-4" />}
                        size="sm"
                        variant="secondary"
                        isLoading={busy}
                        onClick={() =>
                           void perform(
                              (workspace) => createAgentJob(workspace, issueId, repository.id),
                              tx('Task handed to AI.')
                           )
                        }
                     />
                  ))}
            </>
         )}
      </div>
   );
}
