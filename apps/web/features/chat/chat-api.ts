import { ApiRequestError, responseData, responseEnvelope } from '@/lib/http';
import { authenticatedFetch } from '@/lib/workspaces';
import type {
   ChatFile,
   ChatMessage,
   Conversation,
   IssueCard,
   MessagePage,
   SharedFile,
} from './chat-types';

const api = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1';

const request = (path: string, method = 'GET', body?: unknown, signal?: AbortSignal) =>
   authenticatedFetch(`${api}/chat${path}`, {
      method,
      signal,
      ...(body === undefined
         ? {}
         : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
   });
const call = async <T>(...parts: Parameters<typeof request>) =>
   responseData<T>(await request(...parts));
const query = (values: Record<string, string | number>) =>
   `?${new URLSearchParams(Object.entries(values).map(([key, value]) => [key, String(value)]))}`;

export const listConversations = (workspaceId: string) =>
   call<Conversation[]>(`/conversations${query({ workspaceId })}`);
export const groupsWith = (workspaceId: string, withUserId: string) =>
   call<Conversation[]>(`/conversations${query({ workspaceId, withUserId })}`);
export const createConversation = (workspaceId: string, userIds: string[], name?: string) =>
   call<Conversation>('/conversations', 'POST', { workspaceId, userIds, name: name || null });
export const getConversation = (id: string) => call<Conversation>(`/conversations/${id}`);
export const renameConversation = (id: string, name: string) =>
   call<Conversation>(`/conversations/${id}`, 'PATCH', { name: name.trim() || null });
export const muteConversation = (id: string, muted: boolean) =>
   call<Conversation>(`/conversations/${id}/mute`, 'PUT', { muted });
export const addMembers = (id: string, userIds: string[]) =>
   call<Conversation>(`/conversations/${id}/members`, 'POST', { userIds });
export const removeMember = (id: string, userId: string) =>
   call(`/conversations/${id}/members/${userId}`, 'DELETE');
export const loadUnread = (workspaceId: string) =>
   call<{ messages: number }>(`/unread${query({ workspaceId })}`);

export const loadMessages = async (
   id: string,
   at: { before?: number; after?: number; around?: number; limit?: number } = {}
): Promise<MessagePage> => {
   const { data, meta } = await responseEnvelope<ChatMessage[], MessagePage['meta']>(
      await request(`/conversations/${id}/messages${query(at)}`)
   );
   return { data, meta: meta! };
};
export const getMessage = (id: string) => call<ChatMessage>(`/messages/${id}`);
export const postMessage = (
   id: string,
   message: {
      content: string;
      mentionIds: string[];
      replyToId?: string;
      attachmentIds: string[];
      clientKey: string;
   }
) =>
   // The timeout lets the queue try again; the client key keeps a repeat from sending twice.
   // VI: Hết giờ để hàng đợi thử lại; client key giữ cho lần gửi lại không thành hai tin.
   call<ChatMessage>(`/conversations/${id}/messages`, 'POST', message, AbortSignal.timeout(30_000));
export const editMessage = (id: string, content: string, mentionIds: string[]) =>
   call<ChatMessage>(`/messages/${id}`, 'PATCH', { content, mentionIds });
export const deleteMessage = (id: string) => call<ChatMessage>(`/messages/${id}`, 'DELETE');
export const toggleReaction = (id: string, emoji: string) =>
   call<ChatMessage>(`/messages/${id}/reactions/toggle`, 'POST', { emoji });
export const linkIssue = (id: string, issueId: string) =>
   call<ChatMessage>(`/messages/${id}/issues`, 'POST', { issueId });
export const markRead = (id: string, seq: number) =>
   call(`/conversations/${id}/read`, 'POST', { seq });
export const sendTyping = (id: string) => call(`/conversations/${id}/typing`, 'POST');

export const listFiles = async (id: string, limit: number, before?: string) => {
   const { data, meta } = await responseEnvelope<SharedFile[], { hasMore: boolean }>(
      await request(`/conversations/${id}/files${query({ limit, ...(before && { before }) })}`)
   );
   return { files: data, hasMore: Boolean(meta?.hasMore) };
};
export const listIssues = (id: string) =>
   call<(IssueCard & { messageId: string })[]>(`/conversations/${id}/issues`);
export const searchChat = (workspaceId: string, q: string, conversationId?: string) =>
   call<{ conversations: Conversation[]; messages: ChatMessage[] }>(
      `/search${query({ workspaceId, q, ...(conversationId && { conversationId }) })}`
   );
export const uploadFile = async (id: string, file: File): Promise<ChatFile> => {
   const form = new FormData();
   form.append('file', file);
   return responseData<ChatFile>(
      await authenticatedFetch(`${api}/chat/conversations/${id}/files`, {
         method: 'POST',
         body: form,
      })
   );
};
export const downloadChatFile = async (file: ChatFile): Promise<Blob> => {
   const response = await authenticatedFetch(`${api}/attachments/${file.id}/download`);
   if (!response.ok) throw new ApiRequestError('Could not download the file.', response.status);
   return response.blob();
};
