// The browser tabs' pages as the pane knows them, and what agents do on them (DTD-2016).
// VI: Trang của các tab trình duyệt như pane biết, và việc agent làm trên đó (DTD-2016).
import { create } from 'zustand';
import type { BrowserAccess, BrowserPage, BrowserStep } from '../ai/local-page';
import type { Tab } from '../ai/types';
import { api } from './api';
import { focusTile, tilesFull } from './developer';
import { openContentTab, patchTab, showFailure, showProblem, useApp } from './store';

export type Page = Omit<BrowserPage, 'title'> & { phone?: boolean };
export const NO_PAGE: Page = { url: '', loading: false, canGoBack: false };

type State = {
   pages: Record<string, Page>;
   // Tabs whose page exists: opened once by the person or an agent. VI: Các tab đã có trang: người dùng hay agent đã mở một lần.
   live: string[];
   access: BrowserAccess[];
   // The last step an agent took in each worktree. VI: Bước gần nhất của agent ở mỗi worktree.
   steps: Record<string, BrowserStep & { at: number }>;
};
export const useBrowser = create<State>(() => ({ pages: {}, live: [], access: [], steps: {} }));
// Tabs whose page the main process holds. VI: Các tab có trang do tiến trình chính giữ.
export const held = new Set<string>();
// Where each tab's page goes. VI: Chỗ đặt trang của mỗi tab.
export const slots = new Map<string, HTMLElement>();

export const setPage = (tabId: string, change: Partial<Page>) =>
   useBrowser.setState(({ pages }) => ({ pages: { ...pages, [tabId]: { ...(pages[tabId] ?? NO_PAGE), ...change } } }));
export const goLive = (tabId: string) => useBrowser.setState(({ live }) => (live.includes(tabId) ? {} : { live: [...live, tabId] }));
export function forgetPage(tabId: string) {
   useBrowser.setState(({ live, pages }) => {
      const { [tabId]: _gone, ...rest } = pages;
      return { live: live.filter((id) => id !== tabId), pages: rest };
   });
}

export function goTo(tab: Tab, url: string) {
   goLive(tab.id);
   setPage(tab.id, { url, failed: undefined });
   patchTab(tab.worktreeId, tab.id, { path: url });
   if (held.has(tab.id)) void api.browser.bar(tab.worktreeId, 'go', url).catch(showProblem);
}

export const browserTab = (worktreeId: string) => useApp.getState().tabsByWorktree[worktreeId]?.find(({ contentType }) => contentType === 'browser');

// An agent opened a page: its tab comes without covering the chat it works in. VI: Agent mở một trang: tab của nó tới mà không che chat nó đang làm.
function showFor(worktreeId: string) {
   if (!browserTab(worktreeId)) {
      const { developer, tiles } = useApp.getState();
      const front = developer && !tilesFull(worktreeId) ? tiles[worktreeId]?.active : undefined;
      openContentTab(worktreeId, { contentType: 'browser', behind: !front });
      if (front) focusTile(worktreeId, front);
   }
   const tab = browserTab(worktreeId);
   if (tab) goLive(tab.id);
}

const setAccess = (access: BrowserAccess[]) => useBrowser.setState({ access });
// Also after the daemon restarts, which forgets what was allowed. VI: Cả sau khi daemon khởi động lại, vì nó quên những gì đã được phép.
export const readAccess = () => void api.browser.access().then(setAccess, showProblem);

export function listenToBrowser() {
   api.browser.onAccess(setAccess);
   readAccess();
   api.browser.onShow(showFor);
   api.browser.onPage((worktreeId, { title, ...page }) => {
      const tab = browserTab(worktreeId);
      if (!tab) return;
      setPage(tab.id, page);
      patchTab(worktreeId, tab.id, { path: page.url, ...(title ? { label: title.slice(0, 80) } : {}) });
   });
   api.browser.onStep((step) => useBrowser.setState(({ steps }) => ({ steps: { ...steps, [step.worktreeId]: { ...step, at: Date.now() } } })));
   api.browser.onNoDownload(() =>
      showFailure({ vi: 'Tab này không tải file về. Hãy mở trang ở trình duyệt ngoài để tải.', en: 'This tab downloads no files. Open the page in your browser to download.' })
   );
}
