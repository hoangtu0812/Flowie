// The browser tabs' pages as the pane knows them, and what agents do on them (DTD-2016).
// VI: Trang của các tab trình duyệt như pane biết, và việc agent làm trên đó (DTD-2016).
import { create } from 'zustand';
import type { BrowserAccess, BrowserPage, BrowserStep } from '../ai/local-page';
import { MOST_NOTES, type PageNote, type PickedPage } from '../ai/page-notes';
import type { Tab } from '../ai/types';
import { api } from './api';
import { focusTile, tilesFull } from './developer';
import { activateTab, chatFor, newChatTab, openContentTab, patchTab, preferredAgent, showFailure, showProblem, useApp } from './store';

// `picking`: the person points at elements; `picked`: the one they are writing a note on (DTD-2044).
// VI: `picking`: người dùng đang chỉ chọn phần tử; `picked`: phần tử họ đang viết ghi chú (DTD-2044).
export type Page = Omit<BrowserPage, 'title'> & { phone?: boolean; picking?: boolean; picked?: PickedPage };
export const NO_PAGE: Page = { url: '', loading: false, canGoBack: false };

type State = {
   pages: Record<string, Page>;
   // Tabs whose page exists: opened once by the person or an agent. VI: Các tab đã có trang: người dùng hay agent đã mở một lần.
   live: string[];
   access: BrowserAccess[];
   // The last step an agent took in each worktree. VI: Bước gần nhất của agent ở mỗi worktree.
   steps: Record<string, BrowserStep & { at: number }>;
   // Notes on elements waiting in the box of each chat. VI: Ghi chú trên phần tử đang chờ trong ô nhập của mỗi chat.
   notes: Record<string, PageNote[]>;
};
export const useBrowser = create<State>(() => ({ pages: {}, live: [], access: [], steps: {}, notes: {} }));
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

const NO_NOTES: PageNote[] = [];
export const useNotes = (chatId?: string) => useBrowser((state) => (chatId && state.notes[chatId]) || NO_NOTES);
// The elements noted in this tab's page, with the numbers their chat gives them. VI: Các phần tử đã ghi chú ở trang của tab này, với số mà chat của chúng đặt.
const marksOf = (tab: Tab) => {
   const { notes, pages } = useBrowser.getState();
   const marks = Object.values(notes).flatMap((all) => all.flatMap(({ id, tabId }, index) => (tabId === tab.id ? [{ id, n: index + 1 }] : [])));
   const { picked } = pages[tab.id] ?? NO_PAGE;
   return picked ? [...marks, { id: picked.id, n: (notes[chatFor(tab.worktreeId)?.chatId ?? '']?.length ?? 0) + 1 }] : marks;
};
export function setNotes(chatId: string, notes: PageNote[]) {
   const before = useBrowser.getState().notes[chatId] ?? NO_NOTES;
   useBrowser.setState((state) => ({ notes: { ...state.notes, [chatId]: notes } }));
   const tabs = new Set([...before, ...notes].map(({ tabId }) => tabId));
   for (const tab of Object.values(useApp.getState().tabsByWorktree).flat()) if (tabs.has(tab.id) && held.has(tab.id)) void api.browser.marks(tab.worktreeId, marksOf(tab)).catch(showProblem);
}
let turn = 0;
export async function pickOn(tab: Tab) {
   const mine = ++turn;
   setPage(tab.id, { picking: true, picked: undefined });
   const picked = await api.browser.pick(tab.worktreeId, marksOf(tab)).catch((cause) => void showProblem(cause));
   if (mine !== turn) return;
   setPage(tab.id, { picking: false, picked });
   if (picked) await api.browser.marks(tab.worktreeId, marksOf(tab)).catch(showProblem);
}
export function stopPicking(tab: Tab) {
   turn += 1;
   setPage(tab.id, { picking: false, picked: undefined });
   void api.browser.marks(tab.worktreeId, marksOf(tab), true).catch(showProblem);
}
// The note waits in the worktree's chat, a new one behind the page when there is none. VI: Ghi chú chờ trong chat của worktree, chưa có thì mở chat mới ở sau trang.
export async function addNote(tab: Tab, { id, what, html, css, url, picture }: PickedPage, note: string) {
   let chat = chatFor(tab.worktreeId);
   if (!chat) {
      chat = newChatTab(tab.worktreeId, { agent: preferredAgent() });
      if (useApp.getState().developer) focusTile(tab.worktreeId, tab.id);
      else activateTab(tab.worktreeId, tab.groupId, tab.id);
   }
   const chatId = chat.chatId!;
   const before = useBrowser.getState().notes[chatId] ?? NO_NOTES;
   if (before.length >= MOST_NOTES) return showFailure({ vi: `Tối đa ${MOST_NOTES} ghi chú mỗi tin nhắn. Hãy gửi trước.`, en: `At most ${MOST_NOTES} notes a message. Send these first.` });
   const file = picture ? await api.chat.attach(chatId, `element-${before.length + 1}.png`, 'image/png', picture).catch((cause) => void showProblem(cause)) : undefined;
   setPage(tab.id, { picked: undefined });
   setNotes(chatId, [...(useBrowser.getState().notes[chatId] ?? NO_NOTES), { id, what, html, css, url, tabId: tab.id, note, ...(file && { file }) }]);
   void pickOn(tab);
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
      setPage(tab.id, { ...page, ...(page.loading && { picked: undefined }) });
      patchTab(worktreeId, tab.id, { path: page.url, ...(title ? { label: title.slice(0, 80) } : {}) });
   });
   api.browser.onStep((step) => useBrowser.setState(({ steps }) => ({ steps: { ...steps, [step.worktreeId]: { ...step, at: Date.now() } } })));
   api.browser.onNoDownload(() =>
      showFailure({ vi: 'Tab này không tải file về. Hãy mở trang ở trình duyệt ngoài để tải.', en: 'This tab downloads no files. Open the page in your browser to download.' })
   );
}
