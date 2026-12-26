// The Activity inbox, after Orca's (src/renderer/src/components/activity/inbox/*): what needs the
// person and what has finished. "To do" is live, taken from agents waiting for an answer or a
// permission; it stays unread until answered, whatever "Mark all read" says. Results (done, failed)
// are recorded when a working agent finishes, and stay unread until their tab is opened or they are
// cleared. Running work is not listed: the list shows it beside its tab.
// VI: Hộp Activity, theo Orca: việc cần người dùng và việc đã xong. "To do" lấy trực tiếp từ agent đang chờ
// VI: trả lời hay xin quyền; mục này luôn chưa đọc cho tới khi được trả lời, dù có bấm "Mark all read". Kết quả
// VI: (done, failed) được ghi khi agent đang làm thì xong, và chưa đọc cho tới khi mở tab đó hoặc bị xoá. Việc
// VI: đang chạy không liệt kê: danh sách hiện nó cạnh tab.
import { create } from 'zustand';
import type { AgentId, AgentState, AgentStatus } from '../ai/types';

export type InboxResult = {
   id: string;
   paneKey: string;
   tabId: string;
   worktreeId: string;
   agent?: AgentId;
   kind: 'done' | 'failed';
   title: string;
   detail?: string;
   at: number;
   read: boolean;
   // Of an automation's run whose tab was closed for it (runs.ts): not read yet, and opened from Activity or the automation's list.
   // VI: Của một lần chạy automation đã được đóng tab hộ (runs.ts): còn chưa đọc, và mở từ Activity hoặc danh sách của automation.
   run?: { automation: string; chatId: string };
};

const KEY = 'flowie.ai.inbox';
const MOST = 200;
const BUSY: AgentState[] = ['working', 'blocked', 'waiting'];
export const needsYou = (status: AgentStatus) =>
   status.state === 'blocked' || status.state === 'waiting';

// The agent waiting on the person after the one visited last, longest first and round again.
// VI: Agent đang chờ người dùng, kế sau agent vừa ghé, chờ lâu nhất trước rồi quay vòng.
export function nextWaiting<One extends AgentStatus & { stateStartedAt: number }>(statuses: One[], visited: string): One | undefined {
   const waiting = statuses.filter(needsYou).sort((a, b) => a.stateStartedAt - b.stateStartedAt);
   return waiting[(waiting.findIndex(({ paneKey }) => paneKey === visited) + 1) % waiting.length];
}

// Kept in this window's storage so a restart keeps unread results; a broken entry starts empty.
// VI: Lưu trong bộ nhớ của cửa sổ để mở lại app vẫn còn kết quả chưa đọc; dữ liệu hỏng thì bắt đầu trống.
function load(): InboxResult[] {
   try {
      const saved = JSON.parse(localStorage.getItem(KEY) ?? '[]') as InboxResult[];
      return Array.isArray(saved) ? saved.slice(0, MOST) : [];
   } catch {
      return [];
   }
}

export const useInbox = create<{ results: InboxResult[] }>(() => ({ results: load() }));

useInbox.subscribe(({ results }) => {
   try {
      localStorage.setItem(KEY, JSON.stringify(results));
   } catch {
      // Storage full or blocked: the inbox still works for this run. VI: Bộ nhớ đầy hay bị chặn: inbox vẫn chạy trong lần này.
   }
});

// A pane that was busy and is now done or failed leaves one result; its older result goes, and a
// pane that starts working again makes its result read.
// VI: Khung đang bận mà nay xong hoặc lỗi để lại một kết quả; kết quả cũ của nó bị bỏ, và khung bắt đầu làm lại
// VI: thì kết quả của nó thành đã đọc.
export function noteStatus(before: AgentStatus | undefined, after: AgentStatus) {
   if (before?.state === after.state) return;
   if (
      (after.state === 'done' || after.state === 'failed') &&
      before &&
      BUSY.includes(before.state)
   ) {
      const result: InboxResult = {
         id: `${after.paneKey}:${after.updatedAt}`,
         paneKey: after.paneKey,
         tabId: after.tabId,
         worktreeId: after.worktreeId,
         agent: after.agent,
         kind: after.state,
         title: after.title,
         detail: after.detail,
         at: after.updatedAt,
         read: false,
      };
      useInbox.setState(({ results }) => ({
         results: [result, ...results.filter(({ paneKey }) => paneKey !== after.paneKey)].slice(
            0,
            MOST
         ),
      }));
   } else if (after.state === 'working') {
      markTabRead(after.tabId);
   }
}

export function markTabRead(tabId: string) {
   const { results } = useInbox.getState();
   if (!results.some((one) => one.tabId === tabId && !one.read)) return;
   useInbox.setState({
      results: results.map((one) => (one.tabId === tabId ? { ...one, read: true } : one)),
   });
}

export function markAllRead() {
   useInbox.setState(({ results }) => ({
      results: results.map((one) => ({ ...one, read: true })),
   }));
}

export function clearResults() {
   useInbox.setState({ results: [] });
}

// The unread result of a run outlives its tab. VI: Kết quả chưa đọc của một lần chạy còn lại sau khi tab của nó đóng.
export function keepRun(tabId: string, run: NonNullable<InboxResult['run']>) {
   useInbox.setState(({ results }) => ({ results: results.map((one) => (one.tabId === tabId && !one.read ? { ...one, run } : one)) }));
}

// A run that finished with no window to see it and had another after it: unread, without a tab.
// VI: Một lần chạy đã xong khi không có cửa sổ nào thấy, và đã có lần khác theo sau: chưa đọc, không có tab.
export function noteRun(result: Pick<InboxResult, 'worktreeId' | 'agent' | 'title' | 'at'> & Required<Pick<InboxResult, 'run'>>) {
   const id = `run:${result.run.chatId}`;
   useInbox.setState(({ results }) => ({ results: [{ ...result, id, paneKey: id, tabId: id, kind: 'done' as const, read: false }, ...results].slice(0, MOST) }));
}

// A closed tab or a removed worktree takes its results along. VI: Tab đã đóng hay worktree đã xoá mang theo kết quả của nó.
export function forgetResults(match: (result: InboxResult) => boolean) {
   useInbox.setState(({ results }) => ({ results: results.filter((one) => !match(one)) }));
}
