export type CloseReason = 'invalid' | 'already_done' | 'out_of_scope' | 'declined' | 'no_response';
export type PublicText = { title: string; body: string; attachmentIds: string[] };
export type PartDecision = {
   position?: number;
   part: string;
   action: 'create' | 'duplicate' | 'close';
   projectId?: string;
   issue?: { issueType: 'TASK' | 'BUG'; title: string; description: string; priority: string };
   issueId?: string;
   note?: string;
   public?: PublicText;
   outcome?: CloseReason;
   explanation?: string;
};

export const MAX_DESCRIPTION = 9_500;

export type PartDraft = {
   key: string;
   position?: number;
   part: string;
   outcome: 'create' | 'duplicate' | CloseReason;
   projectId: string;
   issueType: 'TASK' | 'BUG';
   priority: string;
   /** Follows the part's name until it is typed in. VI: Theo tên của phần cho tới khi được nhập riêng. */
   title?: string;
   description: string;
   issue?: { id: string; identifier: string; title: string };
   note: string;
   explanation: string;
   /** Follows the issue title until it is typed in. VI: Theo tiêu đề issue cho tới khi được nhập riêng. */
   publicTitle?: string;
   body: string;
   attachmentIds: string[];
};

const issueTitle = (draft: PartDraft) => (draft.title ?? draft.part).trim();
export const publicTitle = (draft: PartDraft) =>
   (draft.publicTitle ?? (draft.outcome === 'create' ? issueTitle(draft) : draft.part))
      .trim()
      .slice(0, 200);

/** What stops this part from being saved, if anything. VI: Điều khiến phần này chưa lưu được, nếu có. */
export function decisionProblem(draft: PartDraft) {
   if (!draft.part.trim()) return 'write what this part asks for.';
   if (draft.outcome === 'create') {
      if (issueTitle(draft).length < 2) return 'write a title of at least 2 characters.';
      if (draft.description.trim().length > MAX_DESCRIPTION)
         return 'shorten the issue description to 9,500 characters.';
   } else if (draft.outcome === 'duplicate') {
      if (!draft.issue) return 'choose the issue it repeats.';
   } else if (!draft.explanation.trim()) return 'write an explanation for the sender.';
   if (
      (draft.outcome === 'create' || draft.outcome === 'duplicate') &&
      publicTitle(draft).length < 2
   )
      return 'write a title of at least 2 characters.';
}

export function toDecision(draft: PartDraft): PartDecision {
   const base = { position: draft.position, part: draft.part.trim() };
   const explanation = draft.explanation.trim();
   if (draft.outcome !== 'create' && draft.outcome !== 'duplicate')
      return { ...base, action: 'close', outcome: draft.outcome, explanation };
   const text = {
      title: publicTitle(draft),
      body: draft.body.trim(),
      attachmentIds: draft.attachmentIds,
   };
   if (draft.outcome === 'duplicate')
      return {
         ...base,
         action: 'duplicate',
         issueId: draft.issue!.id,
         note: draft.note.trim() || undefined,
         explanation: explanation || undefined,
         public: text,
      };
   return {
      ...base,
      action: 'create',
      projectId: draft.projectId,
      issue: {
         issueType: draft.issueType,
         title: issueTitle(draft),
         description: draft.description.trim(),
         priority: draft.priority,
      },
      public: text,
   };
}
