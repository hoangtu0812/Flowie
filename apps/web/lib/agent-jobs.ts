import { responseData } from '@/lib/http';
import { authenticatedFetch } from '@/lib/workspaces';

const api = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1';

export type AgentJobStatus = 'QUEUED' | 'LEASED' | 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'CANCELED';
/** Implement the task, or continue on an open pull request. VI: Implement task, hoặc làm tiếp trên PR đang mở. */
export type AgentJobKind = 'IMPLEMENT' | 'FIX_CONFLICTS' | 'ADDRESS_REVIEW' | 'REQUEST';

/** AI coding work for a task, run by Claude Code on the assignee's active developer machine. */
/** VI: Việc code bằng AI cho một task, do Claude Code chạy trên máy developer active của assignee. */
export type AgentJob = {
   id: string;
   issueId: string;
   status: AgentJobStatus;
   kind: AgentJobKind;
   attempt: number;
   step: string | null;
   prUrl: string | null;
   error: string | null;
   log: string | null;
   repositoryId: string;
   repositoryName: string | null;
   machineName: string | null;
   createdAt: string;
   updatedAt: string;
   finishedAt: string | null;
};

export type AgentReadiness = {
   state:
      | 'no_assignee'
      | 'no_repository'
      | 'no_machine'
      | 'no_active_machine'
      | 'never_connected'
      | 'claude_missing'
      | 'claude_signed_out'
      | 'repository_unmapped'
      | 'offline'
      | 'ready';
   canQueue: boolean;
   assignee: { id: string; name: string } | null;
   machine: { name: string; online: boolean } | null;
   repositories: { id: string; name: string; url: string; mapped: boolean }[];
   /** Open pull requests of the task that AI can continue on. VI: PR đang mở của task mà AI làm tiếp được. */
   pullRequests: { url: string; title: string | null; repositoryId: string }[];
   openJob: AgentJob | null;
   lastJob: AgentJob | null;
};

const query = (workspaceId: string, extra: Record<string, string> = {}) =>
   new URLSearchParams({ workspaceId, ...extra }).toString();

export async function loadAgentReadiness(
   workspaceId: string,
   issueId: string
): Promise<AgentReadiness> {
   return responseData(
      await authenticatedFetch(`${api}/agent-jobs/readiness?${query(workspaceId, { issueId })}`),
      'Could not check the AI machine.'
   );
}

export async function createAgentJob(
   workspaceId: string,
   issueId: string,
   repositoryId?: string,
   followUp?: { kind: 'FIX_CONFLICTS' | 'ADDRESS_REVIEW'; prUrl: string }
): Promise<AgentJob> {
   return responseData(
      await authenticatedFetch(`${api}/agent-jobs?${query(workspaceId)}`, {
         method: 'POST',
         headers: { 'Content-Type': 'application/json' },
         body: JSON.stringify({ issueId, ...(repositoryId ? { repositoryId } : {}), ...followUp }),
      }),
      'Could not hand the task to AI.'
   );
}

export async function cancelAgentJob(workspaceId: string, jobId: string): Promise<AgentJob> {
   return responseData(
      await authenticatedFetch(
         `${api}/agent-jobs/${encodeURIComponent(jobId)}/cancel?${query(workspaceId)}`,
         { method: 'POST' }
      ),
      'Could not cancel the AI job.'
   );
}
