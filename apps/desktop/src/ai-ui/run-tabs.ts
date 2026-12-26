// The tabs of an automation's runs: which may go, and how many the bell counts. Each tab names its automation (`Tab.automation`).
// VI: Các tab của những lần chạy của automation: tab nào được đóng, và chuông đếm bao nhiêu. Mỗi tab nêu automation của nó (`Tab.automation`).
import type { Tab } from '../ai/types';
import type { InboxResult } from './inbox';

// Of each automation, the finished runs before its newest finished one. `finished` leaves out what still works or waits, `keep` what the
// person has not read or is using.
// VI: Của mỗi automation, các lần chạy đã xong đứng trước lần xong mới nhất. `finished` loại lần còn làm hay đang chờ, `keep` loại lần
// VI: người dùng chưa đọc hoặc đang dùng.
export function olderRuns(tabs: Tab[], finished: (tab: Tab) => boolean, keep: (tab: Tab) => boolean): Tab[] {
   const done = tabs.filter((tab) => tab.automation && finished(tab));
   const newest = new Map<string, Tab>();
   for (const tab of done) if (tab.createdAt >= (newest.get(tab.automation!)?.createdAt ?? 0)) newest.set(tab.automation!, tab);
   return done.filter((tab) => newest.get(tab.automation!) !== tab && !keep(tab));
}

// Unread results, those of one automation counted once. VI: Số kết quả chưa đọc, các kết quả của cùng một automation tính một lần.
export function countUnread(results: Pick<InboxResult, 'id' | 'tabId' | 'read'>[], tabs: Tab[]) {
   const automationOf = new Map(tabs.map(({ id, automation }) => [id, automation]));
   return new Set(results.filter(({ read }) => !read).map(({ id, tabId }) => automationOf.get(tabId) ?? id)).size;
}
