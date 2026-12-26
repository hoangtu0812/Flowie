// The tabs of an automation's runs: what the bell counts and Activity lists. Each tab names its automation (`Tab.automation`).
// VI: Các tab của những lần chạy của automation: chuông đếm và Activity liệt kê những gì. Mỗi tab nêu automation của nó (`Tab.automation`).
import type { Tab } from '../ai/types';
import type { InboxResult } from './inbox';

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
