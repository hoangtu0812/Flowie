// What Chat between people of Desktop needs of its window, for a phone (DTD-2336): people.generated.ts is Desktop's own file, and gets the calls to
// the server, the language and the messages on the screen from here. A phone has no tiles and no second window, so those parts do nothing.
// VI: Những gì Chat giữa người với người của Desktop cần ở cửa sổ của nó, dành cho điện thoại (DTD-2336): people.generated.ts chính là file của Desktop, và
// VI: lấy lệnh gọi máy chủ, ngôn ngữ và dòng thông báo trên màn hình từ đây. Điện thoại không có ô và không có cửa sổ thứ hai, nên các phần đó không làm gì.
import { AppState } from 'react-native';
import { say } from './flows';
import { server } from './people-server';
import { newOnce, toast } from './store';

export { create } from './flow-calls';
export { say };
// As in Desktop's ai/types.ts and ai/given.ts. VI: Như trong ai/types.ts và ai/given.ts của Desktop.
export type PeopleState = { stage: 'off' | 'signing' | 'opening' | 'open' | 'failed' | 'stopped' | 'empty'; address: string; online: boolean; ended?: boolean; wrong?: { vi: string; en: string }; me?: { id: string; name: string; email?: string } };
export type Given = { who: string; at: string; content: string; brief: string };
// A file the person chose, and where its picture is drawn from. VI: Tệp người dùng đã chọn, và nơi lấy hình của nó để vẽ.
export type File = { name: string; type: string; size: number; uri?: string; arrayBuffer: () => Promise<ArrayBuffer> };

export const api = { people: server };
// With letters an address takes, as people-does.generated.ts refuses any other key. VI: Dùng ký tự mà địa chỉ nhận được, vì people-does.generated.ts từ chối khoá khác.
export const crypto = { randomUUID: () => newOnce().replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') };
export const showFailure = (words: { vi: string; en: string }) => toast(say(words).trim());
export const showProblem = (cause: unknown) => toast(cause instanceof Error ? cause.message : String(cause));

// The app stands for the window: in front it has the keys. VI: App đóng vai cửa sổ: ở phía trước nghĩa là đang nhận bàn phím.
const inFront = () => AppState.currentState === 'active';
export const addEventListener = (name: 'focus' | 'blur', heard: () => void) => void AppState.addEventListener('change', (now) => (now === 'active') === (name === 'focus') && heard());
export const document = {
   hasFocus: inFront,
   get visibilityState() {
      return inFront() ? 'visible' : 'hidden';
   },
   addEventListener: (_name: 'visibilitychange', _heard: () => void) => {},
};
export const matchMedia = (_query: string) => ({ matches: false, addEventListener: (_name: 'change', _heard: (event: { matches: boolean }) => void) => {} });
export const localStorage = { getItem: (_key: string): string | null => null, setItem: (_key: string, _value: string) => {}, removeItem: (_key: string) => {} };
export const { Blob, TextEncoder } = globalThis;

type Tab = { id: string; worktreeId: string; contentType: string; path?: string };
type Desk = { tabsByWorktree: Record<string, Tab[]>; closedTabs: Tab[] };
const desk: Desk = { tabsByWorktree: {}, closedTabs: [] };
export const useApp = { getState: () => desk, setState: (_change: object | ((now: Desk) => object)) => {} };
export const closeTab = (_tab: Tab, _keep: boolean) => {};
export const patchTab = (_worktreeId: string, _id: string, _change: object) => {};
export const openContentTab = (_place: string, _tab: object) => {};
export const placeOf = (_now: Desk) => '';
