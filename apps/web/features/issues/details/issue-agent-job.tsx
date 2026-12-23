'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Bot, Check, Circle, LoaderCircle, X } from 'lucide-react';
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

/** The steps an agent reports, in order, then the review that follows a pull request. */
/** VI: Các bước agent báo, theo thứ tự, rồi bước review sau khi có pull request. */
const STEPS = [
   ['received', 'Received'],
   ['branch', 'Create branch'],
   ['implementing', 'Implement'],
   ['testing', 'Test'],
   ['pull_request', 'Open pull request'],
] as const;

const pullRequestLabel = (url: string) => url.match(/\/(\d+)\/?$/)?.[1];

function JobSteps({ job, tx }: { job: AgentJob; tx: Tx }) {
   const current = STEPS.findIndex(([key]) => key === job.step);
   return (
      <ol className="flex flex-col gap-1 pl-6 text-xs" aria-label={tx('Progress')}>
         {STEPS.map(([key, label], index) => {
            const state = index < current ? 'done' : index === current ? 'current' : 'pending';
            return (
               <li
                  key={key}
                  className={
                     state === 'pending'
                        ? 'flex items-center gap-1.5 text-muted-foreground'
                        : 'flex items-center gap-1.5'
                  }
                  aria-current={state === 'current' ? 'step' : undefined}
               >
                  {state === 'done' && (
                     <Check className="size-3.5 text-emerald-600" aria-hidden="true" />
                  )}
                  {state === 'current' && (
                     <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" />
                  )}
                  {state === 'pending' && <Circle className="size-3.5" aria-hidden="true" />}
                  {tx(
                     key === 'pull_request' && job.kind !== 'IMPLEMENT'
                        ? 'Update pull request'
                        : label
                  )}
               </li>
            );
         })}
         <li className="flex items-center gap-1.5 text-muted-foreground">
            <Circle className="size-3.5" aria-hidden="true" />
            {tx('Waiting for review')}
         </li>
      </ol>
   );
}

/** Outcome of the latest finished job: its pull request, or why it failed with the log tail. */
/** VI: Kết quả của job đã kết thúc gần nhất: pull request, hoặc lý do lỗi kèm phần cuối log. */
function LastJob({ job, tx }: { job: AgentJob; tx: Tx }) {
   if (job.status === 'SUCCEEDED' && job.prUrl)
      return (
         <a
            href={job.prUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1 text-xs text-primary hover:underline"
         >
            {tx(
               job.kind === 'IMPLEMENT'
                  ? 'Pull request opened, waiting for review'
                  : 'Pull request updated, waiting for review'
            )}
            <ArrowUpRight className="size-3.5" aria-hidden="true" />
         </a>
      );
   if (job.status !== 'FAILED') return null;
   return (
      <div className="flex flex-col gap-1 text-xs">
         <p className="text-destructive">
            {tx('Last AI job failed: {error}', { error: job.error ?? '' })}
         </p>
         {job.log && (
            <details>
               <summary className="cursor-pointer text-muted-foreground">{tx('Show log')}</summary>
               <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap rounded border bg-container p-2">
                  {job.log}
               </pre>
            </details>
         )}
      </div>
   );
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
export function IssueAgentJob({
   issueId,
   assigneeId,
   workspaceId: workspaceOverride,
   pullRequestUrl,
   onActive,
}: {
   issueId: string;
   assigneeId?: string;
   /** Outside the issue page (a pull request page) the workspace comes from the caller. */
   /** VI: Ngoài trang issue (trang pull request) workspace do nơi gọi truyền vào. */
   workspaceId?: string;
   /** Only follow-ups on this pull request, without the hand-off button. */
   /** VI: Chỉ các việc tiếp tục trên pull request này, không có nút giao task. */
   pullRequestUrl?: string;
   /** Tells the caller whether there is a job to follow, a result to read or a task to hand over. */
   /** VI: Báo cho nơi gọi biết có job đang chạy, kết quả cần đọc hoặc task giao được hay không. */
   onActive?: (active: boolean) => void;
}) {
   const tx = useMessages(messages);
   const storeWorkspaceId = useIssuesStore((state) => state.workspaceId);
   const workspaceId = workspaceOverride ?? storeWorkspaceId;
   const loadIssue = useIssuesStore((state) => state.loadIssue);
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
   // A `@Claude` comment queues a job from the comment box. VI: Comment `@Claude` xếp job từ ô comment.
   useEffect(() => {
      const changed = (event: Event) => {
         const detail = (
            event as CustomEvent<{
               issueId?: string;
               agentJobQueued?: boolean;
               agentJobError?: string;
            }>
         ).detail;
         if (detail?.issueId !== issueId) return;
         if (detail.agentJobQueued) toast.success(tx('Handed to AI.'));
         if (detail.agentJobError)
            toast.error(
               tx('AI did not take the comment: {error}', { error: detail.agentJobError })
            );
         void refresh().catch(() => undefined);
      };
      window.addEventListener('flowie:issue-activity-changed', changed);
      return () => window.removeEventListener('flowie:issue-activity-changed', changed);
   }, [issueId, refresh, tx]);

   const open = readiness?.openJob;
   const active = Boolean(
      open ||
      readiness?.canQueue ||
      readiness?.lastJob?.status === 'FAILED' ||
      (readiness?.lastJob?.status === 'SUCCEEDED' && readiness.lastJob.prUrl)
   );
   useEffect(() => onActive?.(active), [active, onActive]);
   // When a job ends the server has commented and moved the task: reload both.
   // VI: Khi job kết thúc server đã comment và chuyển trạng thái task: tải lại cả hai.
   const openId = open?.id;
   const previous = useRef(openId);
   useEffect(() => {
      if (previous.current && !openId) {
         void loadIssue(issueId).catch(() => undefined);
         window.dispatchEvent(
            new CustomEvent('flowie:issue-activity-changed', { detail: { issueId } })
         );
      }
      previous.current = openId;
   }, [openId, issueId, loadIssue]);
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
   const mappedIds = new Set(mapped.map((repository) => repository.id));
   const pullRequests = readiness.pullRequests.filter(
      (pull) => mappedIds.has(pull.repositoryId) && (!pullRequestUrl || pull.url === pullRequestUrl)
   );
   const followUp = (
      pull: { url: string; repositoryId: string },
      kind: 'FIX_CONFLICTS' | 'ADDRESS_REVIEW'
   ) =>
      void perform(
         (workspace) =>
            createAgentJob(workspace, issueId, pull.repositoryId, { kind, prUrl: pull.url }),
         tx('Handed to AI.')
      );
   return (
      <div className="flex flex-col gap-2 text-sm">
         {open ? (
            <>
               <div className="flex items-center gap-2">
                  <Bot className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <span
                     className="min-w-0 flex-1 truncate"
                     title={open.repositoryName ?? undefined}
                  >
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
               {open.status === 'RUNNING' && <JobSteps job={open} tx={tx} />}
            </>
         ) : (
            <>
               {readiness.lastJob && !pullRequestUrl && <LastJob job={readiness.lastJob} tx={tx} />}
               <p className="text-xs text-muted-foreground">{readinessText(tx, readiness)}</p>
               {readiness.canQueue &&
                  pullRequests.map((pull) => (
                     <div key={pull.url} className="flex flex-col gap-1">
                        {!pullRequestUrl && (
                           <a
                              href={pull.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="truncate text-xs text-muted-foreground hover:underline"
                              title={pull.title ?? pull.url}
                           >
                              {tx('Pull request')} #{pullRequestLabel(pull.url)}
                              {pull.title ? ` · ${pull.title}` : ''}
                           </a>
                        )}
                        <div className="flex flex-wrap gap-1.5">
                           <Button
                              label={tx('Fix conflicts')}
                              tooltip={tx(
                                 'Merge the base branch into this pull request and let AI resolve the conflicts'
                              )}
                              size="sm"
                              variant="secondary"
                              isLoading={busy}
                              onClick={() => followUp(pull, 'FIX_CONFLICTS')}
                           />
                           <Button
                              label={tx('Address review')}
                              tooltip={tx(
                                 'Let AI make the changes the reviewers asked for on this pull request'
                              )}
                              size="sm"
                              variant="secondary"
                              isLoading={busy}
                              onClick={() => followUp(pull, 'ADDRESS_REVIEW')}
                           />
                        </div>
                     </div>
                  ))}
               {readiness.canQueue &&
                  !pullRequestUrl &&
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
