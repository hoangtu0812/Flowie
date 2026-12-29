import { responseData, responseEnvelope } from '@/lib/http';
import { authenticatedFetch } from '@/lib/workspaces';
import type { IntakeFile } from './draft-files';
import type { CloseReason, PartDecision, PublicText } from './triage-draft';

const root = `${process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1'}/intake`;

export type RequestStatus =
   | 'pending'
   | 'reviewing'
   | 'needs_info'
   | 'withdrawn'
   | 'accepted'
   | 'in_progress'
   | 'done'
   | 'duplicate'
   | CloseReason
   | 'closed';
export type { IntakeFile };
export type IntakeMessage = {
   id: string;
   kind: 'reply' | 'question' | 'explanation' | 'event';
   content: string;
   event: string | null;
   /** What an explanation is about; `item` is the number of the repeated item. VI: Lời giải thích nói về phần nào; `item` là số của việc bị trùng. */
   part: string | null;
   outcome: 'duplicate' | CloseReason | null;
   item: number | null;
   files: IntakeFile[];
   author: string | null;
   /** Written by an AI agent for the author; only the team is told. VI: Do agent AI viết thay tác giả; chỉ team được biết. */
   viaMcp: boolean;
   mine: boolean;
   createdAt: string;
};
export type PortalSummary = { id: string; name: string; accepting: boolean };
export type Portal = PortalSummary & {
   hasIntro: boolean;
   sharePath: string;
   department: string | null;
   /** Null when this person gets no email from the portal. VI: Null khi cổng không gửi email cho người này. */
   emailEnabled: boolean | null;
};
/** Description of a portal; `text` was typed before the editor existed. VI: Mô tả của cổng; `text` là bản gõ từ trước khi có trình soạn. */
export type Intro = { content: string; format: 'text' | 'markdown'; files: IntakeFile[] };
export type PendingRow = {
   number: number;
   department: string | null;
   status: RequestStatus;
   createdAt: string;
   mine: boolean;
};
export type PublicItem = {
   number: number;
   title: string;
   kind: 'bug' | 'request';
   status: RequestStatus;
   requests: number;
   duplicateOf: number | null;
   updatedAt: string;
};
export type PublicItemRow = PublicItem & { excerpt: string; mine: boolean };
export type PublicItemDetail = PublicItem & {
   body: string;
   closeNote: string | null;
   files: IntakeFile[];
   mine: number[];
};
export type OwnPart = {
   part: string;
   status: RequestStatus;
   duplicate: boolean;
   explanation: string | null;
   item: { number: number; title: string | null; published: boolean } | null;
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
   department: string | null;
   content: string;
   status: RequestStatus;
   createdAt: string;
   /** Latest version of the text; 1 until somebody edits it. VI: Bản mới nhất của bài; là 1 khi chưa ai sửa. */
   revision: number;
   canEdit: boolean;
   canWithdraw: boolean;
   /** Both names when one person sent it for another. VI: Tên cả hai khi người này gửi hộ người kia. */
   people: { sender: string; onBehalfOf: string } | null;
   parts: OwnPart[];
   files: IntakeFile[];
   messages: IntakeMessage[];
};

/** One version of a request; `author` is null for a sender when it names somebody of the team. VI: Một bản của yêu cầu; `author` là null với người gửi khi đó là người của team. */
export type Revision = {
   number: number;
   author: string | null;
   byTeam: boolean;
   mine: boolean;
   createdAt: string;
   department: string | null;
   content: string;
   files: IntakeFile[];
};

const send = <T>(path: string, method: string, body?: unknown) =>
   authenticatedFetch(`${root}${path}`, {
      method,
      ...(body === undefined
         ? {}
         : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
   }).then((response) => responseData<T>(response));
const read = <T>(path: string) => send<T>(path, 'GET');
/** Where the team opens the issue of a public item; null for everyone else. VI: Nơi team mở issue của một việc công khai; người khác nhận null. */
export const issueOfItem = (portalId: string, number: string) =>
   read<{ identifier: string; path: string } | null>(
      `/manage/portals/${portalId}/items/${number}/issue`
   );
export const setPortalEmail = (portalId: string, emailEnabled: boolean) =>
   send<unknown>(`/portals/${portalId}/me`, 'PATCH', { emailEnabled });
const post = async <T>(path: string, form: FormData, method = 'POST') =>
   responseData<T>(await authenticatedFetch(`${root}${path}`, { method, body: form }));

export const joinPortal = (token: string) =>
   send<{ portalId: string; showIntro: boolean }>('/join', 'POST', { token });
export const listMyPortals = () => read<PortalSummary[]>('/portals');
export const loadPortal = (id: string) => read<Portal>(`/portals/${id}`);
export const loadIntro = (id: string) => read<Intro>(`/portals/${id}/intro`);
export const listItems = (id: string, before?: number) =>
   read<{ items: PublicItemRow[]; pending: PendingRow[]; before: number | null }>(
      `/portals/${id}/items${before ? `?before=${before}` : ''}`
   );
export const loadItem = (id: string, number: string) =>
   read<PublicItemDetail>(`/portals/${id}/items/${number}`);
export const itemFileUrl = (id: string, number: number, fileId: string) =>
   `${root}/portals/${id}/items/${number}/files/${fileId}`;
export const sendRequest = (id: string, form: FormData) =>
   post<{ number: number }>(`/portals/${id}/submissions`, form);
/** `id` is the person's id in the company directory. VI: `id` là mã của người đó trong danh bạ công ty. */
export type Colleague = { id: string; name: string; email: string };
export const findPeople = (id: string, words: string, signal: AbortSignal) =>
   authenticatedFetch(`${root}/portals/${id}/people?${new URLSearchParams({ q: words })}`, {
      signal,
   }).then((response) => responseData<Colleague[]>(response));
export const listMine = (id: string) => read<MineRow[]>(`/portals/${id}/mine`);
export const loadMine = (id: string, number: string) =>
   read<MineDetail>(`/portals/${id}/mine/${number}`);
export const editMine = (id: string, number: string, form: FormData) =>
   post<MineDetail>(`/portals/${id}/mine/${number}`, form, 'PUT');
export const listMyRevisions = (id: string, number: string) =>
   read<Revision[]>(`/portals/${id}/mine/${number}/revisions`);
export const replyMine = (id: string, number: string, form: FormData) =>
   post<MineDetail>(`/portals/${id}/mine/${number}/messages`, form);
export const withdrawMine = (id: string, number: string) =>
   send<MineDetail>(`/portals/${id}/mine/${number}/withdraw`, 'POST');

type Named = { id: string; name: string };
export type PortalState = 'open' | 'paused' | 'closed';
export type ManagedPortal = Named & {
   defaultDepartment: string | null;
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
   department: string | null;
   status: RequestStatus;
   waitingSince: string | null;
   submitter: Named & { email: string };
   /** Who a colleague sent it for. VI: Người được đồng nghiệp gửi hộ. */
   onBehalfOf: (Named & { email: string }) | null;
   createdAt: string;
   updatedAt: string;
   revision: number;
   editedAfterTriage: boolean;
   excerpt: string;
};
export type Submission = Omit<SubmissionRow, 'excerpt'> & {
   content: string;
   state: 'new' | 'reviewing' | 'waiting' | 'resolved' | 'withdrawn';
   version: number;
   teamId: string;
   canTriage: boolean;
   canEdit: boolean;
   canPublish: boolean;
   projects: Named[];
   parts: TeamPart[];
   files: IntakeFile[];
   messages: IntakeMessage[];
};
export type Visibility = 'draft' | 'published' | 'hidden';
type IssueRef = { id: string; identifier: string; title: string };
export type TeamPart = {
   position: number;
   part: string;
   outcome: 'created' | 'duplicate' | CloseReason;
   proposed: boolean;
   status: RequestStatus;
   explanation: string | null;
   item: {
      id: string;
      number: number;
      title: string;
      visibility: Visibility;
      closeNote: string | null;
      needsNote: boolean;
   } | null;
   issue: IssueRef | null;
};
export type TeamItem = PublicItem & {
   id: string;
   body: string;
   visibility: Visibility;
   closeNote: string | null;
   needsNote: boolean;
   version: number;
   files: IntakeFile[];
   portal: Named;
   issue: IssueRef;
   archived: boolean;
   canEdit: boolean;
   canPublish: boolean;
};
export type TeamItemDetail = TeamItem & {
   pictures: IntakeFile[];
   /** The requests behind it. VI: Các yêu cầu đứng sau việc này. */
   submissions: { id: string; number: number }[];
};
export type PortalFields = {
   name: string;
   defaultDepartment: string;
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
      intro: (id: string) => read<Intro>(at(`/portals/${id}/intro`)),
      saveIntro: (id: string, form: FormData) =>
         post<Intro>(at(`/portals/${id}/intro`), form, 'PUT'),
      rotate: (id: string) => send<ManagedPortal>(at(`/portals/${id}/rotate-link`), 'POST'),
      participants: (id: string) => read<Participant[]>(at(`/portals/${id}/participants`)),
      setRemoved: (id: string, userId: string, removed: boolean) =>
         send<unknown>(at(`/portals/${id}/participants/${userId}`), 'PATCH', { removed }),
      submissions: async (filter: Record<string, string>) =>
         responseEnvelope<SubmissionRow[], { total: number }>(
            await authenticatedFetch(`${root}${at('/submissions', filter)}`)
         ),
      editSubmission: (id: string, form: FormData) =>
         post<Submission>(at(`/submissions/${id}`), form, 'PUT'),
      revisions: (id: string) => read<Revision[]>(at(`/submissions/${id}/revisions`)),
      submission: (id: string) => read<Submission>(at(`/submissions/${id}`)),
      take: (id: string) => send<Submission>(at(`/submissions/${id}/take`), 'POST'),
      reopen: (id: string) => send<Submission>(at(`/submissions/${id}/reopen`), 'POST'),
      write: (id: string, form: FormData) =>
         post<Submission>(at(`/submissions/${id}/messages`), form),
      triage: (id: string, expectedVersion: number, results: PartDecision[]) =>
         send<Submission>(at(`/submissions/${id}/triage`), 'POST', { expectedVersion, results }),
      items: async (filter: Record<string, string>) =>
         responseEnvelope<TeamItem[], { total: number }>(
            await authenticatedFetch(`${root}${at('/items', filter)}`)
         ),
      item: (id: string) => read<TeamItemDetail>(at(`/items/${id}`)),
      itemOfIssue: (issueId: string) => read<TeamItemDetail | null>(at(`/issues/${issueId}/item`)),
      updateItem: (
         id: string,
         fields: PublicText & { closeNote: string | null; expectedVersion: number }
      ) => send<TeamItemDetail>(at(`/items/${id}`), 'PATCH', fields),
      setVisibility: (itemIds: string[], visibility: 'published' | 'hidden') =>
         send<unknown>(at('/items/visibility'), 'POST', { itemIds, visibility }),
   };
};
export type ManageApi = ReturnType<typeof manageApi>;
