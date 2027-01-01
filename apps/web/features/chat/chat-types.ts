export type Person = { id: string; name: string; avatarUrl?: string | null };
export type ChatMember = Person & {
   active: boolean;
   isOnline: boolean;
   lastReadSeq: number;
};
export type Conversation = {
   id: string;
   /** Set when it was asked for by the id of a chat merged into this one. VI: Có khi được hỏi bằng id của một cuộc đã nhập vào cuộc này. */
   mergedIntoId?: string | null;
   /** The workspace it belongs to, which may not be the one that is open. VI: Workspace chứa nó, có thể khác workspace đang mở. */
   workspaceId: string;
   workspaceSlug: string;
   kind: 'direct' | 'group';
   /** A direct chat whose two people are no longer together in any workspace of it. VI: Chat riêng mà hai người không còn cùng ở workspace nào của nó. */
   readOnly: boolean;
   name: string | null;
   createdBy: Person;
   ownerId: string | null;
   createdAt: string;
   lastMessageAt: string;
   lastSeq: number;
   lastReadSeq: number;
   unread: number;
   mentioned: boolean;
   muted: boolean;
   memberCount: number;
   onlineCount: number;
   /** Up to four others in the list, everyone in the detail. VI: Tối đa bốn người khác ở danh sách, đủ mọi người ở chi tiết. */
   members: ChatMember[];
   lastMessage: {
      id: string;
      authorId: string;
      authorName: string;
      excerpt: string;
      filename: string | null;
      deleted: boolean;
      createdAt: string;
   } | null;
};
export type ChatFile = { id: string; filename: string; mimeType: string; size: number };
export type SharedFile = ChatFile & {
   messageId: string;
   uploadedBy: Person;
   createdAt: string;
};
export type IssueCard =
   | { identifier: string; accessible: false }
   | {
        id: string;
        workspaceSlug: string;
        identifier: string;
        accessible: true;
        title: string;
        dueDate: string | null;
        status: { name: string; category: string; color: string };
        assignee: Person | null;
     };
export type Quote = {
   id: string;
   seq: number;
   authorId: string;
   authorName: string;
   excerpt: string;
   filename: string | null;
   deleted: boolean;
};
export type ChatMessage = {
   id: string;
   conversationId: string;
   seq: number;
   author: Person;
   content: string;
   mentionIds: string[];
   replyTo: Quote | null;
   reactions: { emoji: string; count: number; reacted: boolean; userIds: string[] }[];
   attachments: ChatFile[];
   issues: IssueCard[];
   clientKey: string | null;
   createdAt: string;
   editedAt: string | null;
   deletedAt: string | null;
};
export type MessagePage = { data: ChatMessage[]; meta: { hasOlder: boolean; hasNewer: boolean } };
