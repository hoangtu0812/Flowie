// The tabs of an automation's runs: what the bell counts and Activity lists. Each tab names its automation (`Tab.automation`).
// VI: Các tab của những lần chạy của automation: chuông đếm và Activity liệt kê những gì. Mỗi tab nêu automation của nó (`Tab.automation`).
import type { AgentStatus, Tab } from '../ai/types';
import type { InboxResult } from './inbox';

// Whether this window tells how a run ended, or told it already: its chat still shows it at work, or left a result. A chat that was
// read first and then shows "failed" with no result has told nobody. VI: Cửa sổ này sẽ báo, hoặc đã báo, lần chạy kết thúc ra sao hay
// VI: chưa: chat của nó còn hiện đang làm, hoặc đã để lại kết quả. Chat được đọc trước rồi hiện "failed" mà không có kết quả thì chưa báo ai.
export const told = (status: Pick<AgentStatus, 'state'> | undefined, results: Pick<InboxResult, 'tabId' | 'at'>[], tabId: string, at: number) =>
   (!!status && status.state !== 'done' && status.state !== 'failed') || results.some((one) => one.tabId === tabId && one.at >= at);

// Unread results, those of one automation counted once. VI: Số kết quả chưa đọc, các kết quả của cùng một automation tính một lần.
export function countUnread(results: Pick<InboxResult, 'id' | 'tabId' | 'read' | 'run'>[], tabs: Tab[]) {
   const automationOf = new Map(tabs.map(({ id, automation }) => [id, automation]));
   return new Set(results.filter(({ read }) => !read).map(({ id, tabId, run }) => run?.automation ?? automationOf.get(tabId) ?? id)).size;
}

// Of the runs without a tab only the newest unread one of each automation is listed; the next follows once it is read. Newest first.
// VI: Trong các lần chạy không còn tab, mỗi automation chỉ hiện lần chưa đọc mới nhất; đọc xong thì tới lần kế. Mới nhất trước.
export function listed<One extends Pick<InboxResult, 'read' | 'run' | 'at'>>(results: One[]): One[] {
   const newest = new Map<string, One>();
   for (const one of results) if (one.run && !one.read && one.at > (newest.get(one.run.automation)?.at ?? 0)) newest.set(one.run.automation, one);
   return results.filter((one) => !one.run || newest.get(one.run.automation) === one);
}
