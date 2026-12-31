// The branch a tab works on, as every place names it (DTD-2401): the branch alone in a project with one repository, "repository · branch"
// in one with several, where two of them may both be on `main`.
// VI: Nhánh mà một tab làm việc, như mọi nơi đều gọi (DTD-2401): chỉ tên nhánh khi dự án có một repository, "repository · nhánh" khi có
// VI: nhiều, vì hai repository có thể cùng ở `main`.
import type { RepoListing, Worktree } from '../ai/types';
import { projectsOf } from './project-desks';

export type Label = {
   text: string;
   // The branch alone, or the commit of a worktree on none; a plain folder has neither. VI: Chỉ tên nhánh, hoặc commit khi worktree không ở nhánh nào; thư mục thường thì không có gì.
   branch: string;
   repo?: string;
   main: boolean;
   // The worktree was removed: its chats can be read, and nothing runs there. VI: Worktree đã bị xoá: chat của nó còn đọc được, và không gì chạy ở đó.
   gone: boolean;
   // Every name it can be looked for by: the name its desk had when each worktree was one. VI: Mọi tên dùng để tìm nó, gồm tên của bàn khi mỗi worktree còn là một bàn.
   names: string[];
};

const branchOf = ({ branch, head }: Worktree) => branch || head?.slice(0, 8) || '';
// Kept with the listings it is read from, so whoever selects it is not drawn again without a change.
// VI: Giữ cùng danh sách mà nó được đọc ra, để nơi chọn nó không phải vẽ lại khi không có gì đổi.
const made = new WeakMap<RepoListing[], Map<string, Label | undefined>>();
export function labelOf(listings: RepoListing[], worktreeId: string): Label | undefined {
   let labels = made.get(listings);
   if (!labels) made.set(listings, (labels = new Map()));
   if (!labels.has(worktreeId)) labels.set(worktreeId, read(listings, worktreeId));
   return labels.get(worktreeId);
}

function read(listings: RepoListing[], worktreeId: string): Label | undefined {
   const repoId = worktreeId.split('::')[0]!;
   const listing = listings.find(({ repo }) => repo.id === repoId);
   if (!listing) return undefined;
   const many = projectsOf(listings).some(({ repos }) => repos.length > 1 && repos.includes(listing));
   const repo = many ? listing.repo.displayName : undefined;
   const one = listing.worktrees.find(({ id }) => id === worktreeId);
   // A repository that could not be read says nothing about its worktrees. VI: Repository không đọc được thì không nói được gì về các worktree của nó.
   if (!one && listing.error) return undefined;
   const branch = one ? branchOf(one) : worktreeId.split(/[\\/]/).pop()!;
   if (!branch && !repo) return undefined;
   return { text: [repo, branch].filter(Boolean).join(' · '), branch, repo, main: !!one?.isMainWorktree, gone: !one, names: one ? [one.name, one.displayName ?? ''].filter(Boolean) : [branch] };
}
