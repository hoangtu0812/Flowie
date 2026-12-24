import { responseData, responseEnvelope } from '@/lib/http';
import { authenticatedFetch } from '@/lib/workspaces';

const root = `${process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1'}/intake`;

export type RequestStatus = 'pending' | 'reviewing' | 'needs_info' | 'withdrawn' | 'closed';
export type IntakeFile = { id: string; filename: string; mimeType: string; size: number };
export type IntakeMessage = {
   id: string;
   kind: 'reply' | 'question' | 'explanation' | 'event';
   content: string;
   event: string | null;
   files: IntakeFile[];
   author: string | null;
   mine: boolean;
   createdAt: string;
};
export type PortalSummary = { id: string; name: string; accepting: boolean };
export type Portal = PortalSummary & {
   intro: string | null;
   sharePath: string;
   department: string | null;
};
export type PendingRow = {
   number: number;
   department: string;
   status: RequestStatus;
   createdAt: string;
   mine: boolean;
};
export type MineRow = {
   number: number;
   excerpt: string;
   status: RequestStatus;
   createdAt: string;
   updatedAt: string;
};
export type MineDetail = {
   number: number;
   department: string;
   content: string;
   status: RequestStatus;
   createdAt: string;
   canWithdraw: boolean;
   files: IntakeFile[];
   messages: IntakeMessage[];
};

const send = <T>(path: string, method: string, body?: unknown) =>
   authenticatedFetch(`${root}${path}`, {
      method,
      ...(body === undefined
         ? {}
         : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
   }).then((response) => responseData<T>(response));
const read = <T>(path: string) => send<T>(path, 'GET');
const post = async <T>(path: string, form: FormData) =>
   responseData<T>(await authenticatedFetch(`${root}${path}`, { method: 'POST', body: form }));

export const joinPortal = (token: string) => send<{ portalId: string }>('/join', 'POST', { token });
export const listMyPortals = () => read<PortalSummary[]>('/portals');
export const loadPortal = (id: string) => read<Portal>(`/portals/${id}`);
export const listPending = (id: string, before?: number) =>
   read<{ pending: PendingRow[]; before: number | null }>(
      `/portals/${id}/items${before ? `?before=${before}` : ''}`
   );
export const sendRequest = (id: string, form: FormData) =>
   post<{ number: number }>(`/portals/${id}/submissions`, form);
export const listMine = (id: string) => read<MineRow[]>(`/portals/${id}/mine`);
export const loadMine = (id: string, number: string) =>
   read<MineDetail>(`/portals/${id}/mine/${number}`);
export const replyMine = (id: string, number: string, form: FormData) =>
   post<MineDetail>(`/portals/${id}/mine/${number}/messages`, form);
export const withdrawMine = (id: string, number: string) =>
   send<MineDetail>(`/portals/${id}/mine/${number}/withdraw`, 'POST');

type Named = { id: string; name: string };
export type PortalState = 'open' | 'paused' | 'closed';
export type ManagedPortal = Named & {
   intro: string | null;
   status: PortalState;
   sharePath: string;
   team: Named;
   projects: Named[];
   submissions: number;
   waiting: number;
   participants: number;
   canManage: boolean;
   createdAt: string;
};
export type PortalTeam = Named & { projects: Named[] };
export type Participant = Named & {
   email: string;
   joinedAt: string;
   removed: boolean;
   submissions: number;
};
export type SubmissionRow = {
   id: string;
   number: number;
   portal: Named;
   department: string;
   status: RequestStatus;
   submitter: Named & { email: string };
   createdAt: string;
   updatedAt: string;
   excerpt: string;
};
export type Submission = Omit<SubmissionRow, 'excerpt'> & {
   content: string;
   files: IntakeFile[];
   messages: IntakeMessage[];
};
export type PortalFields = {
   name: string;
   intro: string | null;
   projectIds: string[];
   status?: PortalState;
};

/** Calls of the receiving team, all tied to one workspace. VI: Các lời gọi của team tiếp nhận, đều gắn với một workspace. */
export const manageApi = (workspaceId: string) => {
   const at = (path: string, more: Record<string, string> = {}) =>
      `/manage${path}?${new URLSearchParams({ workspaceId, ...more })}`;
   return {
      portals: async () =>
         responseEnvelope<ManagedPortal[], { teams: PortalTeam[]; microsoft: boolean }>(
            await authenticatedFetch(`${root}${at('/portals')}`)
         ),
      create: (teamId: string, fields: PortalFields) =>
         send<ManagedPortal>(at('/portals'), 'POST', { teamId, ...fields }),
      update: (id: string, fields: Partial<PortalFields> & { archived?: true }) =>
         send<unknown>(at(`/portals/${id}`), 'PATCH', fields),
      rotate: (id: string) => send<ManagedPortal>(at(`/portals/${id}/rotate-link`), 'POST'),
      participants: (id: string) => read<Participant[]>(at(`/portals/${id}/participants`)),
      setRemoved: (id: string, userId: string, removed: boolean) =>
         send<unknown>(at(`/portals/${id}/participants/${userId}`), 'PATCH', { removed }),
      submissions: async (filter: Record<string, string>) =>
         responseEnvelope<SubmissionRow[], { total: number }>(
            await authenticatedFetch(`${root}${at('/submissions', filter)}`)
         ),
      submission: (id: string) => read<Submission>(at(`/submissions/${id}`)),
   };
};
