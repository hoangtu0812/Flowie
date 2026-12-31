// A chat goes on in another worktree (DTD-2402). The daemon moves the chat and its files (chat-move.ts) and is the one that knows where a
// chat works; the tab here only follows, whoever moved it and whether or not a window was open.
// VI: Chat làm tiếp ở worktree khác (DTD-2402). Daemon chuyển chat và file của nó (chat-move.ts) và là nơi biết chat đang làm ở đâu; tab ở
// VI: đây chỉ đi theo, dù ai đã chuyển và lúc đó có cửa sổ nào mở hay không.
import { create } from 'zustand';
import type { ChatMove, MadeBranch, MoveDone, MoveLook, MoveMisfit, Tab } from '../ai/types';
import { api } from './api';
import { labelOf } from './branch-label';
import { prepared } from './chat/Start';
import { openChat, openContentTab, refresh, selectWorktree, showColumn, showFailure, showProblem, useApp, workIn, worktreeById } from './store';
import { focusTile } from './tile-actions';
import { deskOf, landing } from './desk-of';
import { tabTitle } from './Tile';

// A worktree there is, or a branch to make first from where the chat is now. VI: Một worktree đang có, hoặc một nhánh sẽ tạo trước từ chỗ chat đang làm.
export type Target = string | { branch: string };
// `made`: `to` was made for this move before, and the first try did not get there. VI: `made`: `to` đã được tạo cho chính lần chuyển này, và lần thử đầu chưa sang được.
export type Asking = { tab: Tab; to: Target; look: MoveLook; misfits: MoveMisfit[]; made?: MadeBranch };
type Moves = {
   asking?: Asking;
   // The move just made, while it can be taken back (App.tsx). VI: Lần chuyển vừa xong, khi còn hoàn tác được (App.tsx).
   done?: { chatId: string; name: string; to: string };
   // Chats the person lets work beside another agent, with the worktree that was about. VI: Các chat người dùng cho làm chung với agent khác, kèm worktree lúc đó.
   beside: Record<string, string | undefined>;
};
export const useMoves = create<Moves>(() => ({ beside: {} }));

// No chat moves to the shared desk: one that says it works there is of a version before 0.42.0 (old-bots.ts), and its tab stays where it was put.
// VI: Không chat nào chuyển tới Bàn chung: chat báo làm việc ở đó là của bản trước 0.42.0 (old-bots.ts), và tab của nó ở yên chỗ đã đặt.
const known = (worktreeId: string) => useApp.getState().listings.some(({ repo }) => worktreeId.startsWith(`${repo.id}::`));
// The tab works where its chat does; it stays in its tile. VI: Tab làm việc ở nơi chat của nó làm; ô của nó giữ nguyên.
export function followChat(tab: Tab, worktreeId: string) {
   if (tab.worktreeId === worktreeId || !known(worktreeId)) return false;
   workIn(tab.id, worktreeId);
   return true;
}

// Once the saved tabs are read: chats that moved while no window was open. VI: Khi đã đọc xong các tab đã lưu: những chat chuyển chỗ lúc không cửa sổ nào mở.
export function followPlaces() {
   const look = () => {
      const chats = () => Object.values(useApp.getState().tabsByWorktree).flat().filter(({ chatId }) => chatId);
      void api.chat.places(chats().map(({ chatId }) => chatId!)).then((places) => {
         for (const tab of chats()) if (places[tab.chatId!]) followChat(tab, places[tab.chatId!]!);
      }, showProblem);
   };
   if (useApp.getState().loaded) return look();
   const stop = useApp.subscribe(({ loaded }) => loaded && (stop(), look()));
}

const undone = new Set<string>();
// Said when a chat moves before the person's eyes, also at the end of a turn. VI: Báo khi chat chuyển chỗ trước mắt người dùng, kể cả lúc hết lượt.
export function tellMoved(tab: Tab, to: string) {
   if (undone.delete(tab.chatId!)) return;
   useMoves.setState({ done: { chatId: tab.chatId!, name: tabTitle(tab), to } });
}
export function undoMove(chatId: string) {
   undone.add(chatId);
   useMoves.setState({ done: undefined });
   api.chat.moveUndo(chatId).catch((cause) => {
      undone.delete(chatId);
      showProblem(cause);
   });
}

export const branchOfTarget = (to: Target) => (typeof to === 'string' ? (labelOf(useApp.getState().listings, to)?.branch ?? to) : to.branch);
export const otherRepo = (tab: Tab, to: Target) => typeof to === 'string' && to.split('::')[0] !== tab.worktreeId.split('::')[0];

// Asks what to do with the files that are not committed, or how to deal with a turn that runs; with neither, the chat goes at once.
// VI: Hỏi cách xử lý các file chưa commit, hoặc lượt đang chạy; không có cả hai thì chat sang luôn.
export async function askMove(tab: Tab, to: Target, misfits: MoveMisfit[] = [], made?: MadeBranch): Promise<void> {
   const chatId = tab.chatId!;
   try {
      // The daemon closed it with its worktree. VI: Daemon đã đóng nó cùng worktree của nó.
      if (!worktreeById(tab.worktreeId)) await openChat(chatId, tab.worktreeId, tab.launchAgent);
      const look = await api.chat.moveLook(chatId);
      if (look.no) return showFailure(look.no);
      if (look.busy || look.files.length) return useMoves.setState({ asking: { tab, to, look, misfits, made } });
      const done = await moveTo(tab, to, { keep: 'leave', files: [], seen: [], made });
      if (done.cause) throw done.cause;
      // A file the chat wrote just now does not fit there. VI: File chat vừa ghi không khớp ở đó.
      if (done.misfits) await askMove(tab, done.place, done.misfits, done.made);
   } catch (cause) {
      showProblem(cause);
   }
}

// The branch is made before anything of the chat changes, and is `place` from then on, so asking again makes no second one.
// VI: Nhánh được tạo trước khi chat có gì thay đổi, và từ đó chính là `place`, nên hỏi lại không tạo thêm nhánh nữa.
export async function moveTo(tab: Tab, to: Target, move: Omit<ChatMove, 'to'>, now = false): Promise<{ place: Target; made?: MadeBranch; cause?: unknown } & MoveDone> {
   let place = to;
   let { made } = move;
   try {
      if (typeof place !== 'string') {
         const from = worktreeById(tab.worktreeId);
         const created = await api.worktrees.create({ repoId: tab.worktreeId.split('::')[0]!, name: place.branch, branch: place.branch, start: from?.branch || from?.head });
         place = created.id;
         // What the chat commits before it goes is brought there too (chat-move.ts `bring`). VI: Những gì chat commit trước khi đi cũng được mang sang (chat-move.ts `bring`).
         made = { branch: created.branch, at: created.head, from: from?.branch ?? '' };
         await refresh();
         await prepared(created.id);
      }
      return { place, made, ...(await api.chat.move(tab.chatId!, { to: place, ...move, made }, now)) };
   } catch (cause) {
      return { place, made, cause };
   }
}

export const isBranchName = (name: string) => !!name && !/[\s~^:?*\\[]|\.\.|^[-/.]|[/.]$|\.lock$|@\{/.test(name);

// The changes of a tab's worktree in the right column, which follows this tab from here on. VI: Thay đổi ở worktree của một tab, trong cột phải; từ đây cột đi theo tab này.
// A terminal that went elsewhere with `cd` has the Git tab of that place. VI: Terminal đã `cd` sang nơi khác thì mở tab Git của nơi đó.
export function showChanges(tab: Tab, worktreeId = tab.worktreeId) {
   if (worktreeId !== tab.worktreeId) {
      selectWorktree(landing(useApp.getState(), worktreeId));
      return openContentTab(worktreeId, { contentType: 'git' });
   }
   const desk = deskOf(useApp.getState(), tab);
   focusTile(desk, tab.id);
   useApp.setState((state) => ({ rightPanel: 'scm', held: { ...state.held, [desk]: undefined } }));
   showColumn('right', true);
}
