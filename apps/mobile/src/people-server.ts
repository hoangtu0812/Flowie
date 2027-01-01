// shortcut: no way to sign in yet, so nobody is signed in and the way to Chat stays hidden (home.tsx); the phone's own session with the Flowie server
// takes this place once the owner has chosen how a phone signs in (DTD-2336, section 2.1 of the Chat TDS).
// VI: shortcut: chưa có cách đăng nhập, nên chưa ai đăng nhập và lối vào Chat còn ẩn (home.tsx); phiên riêng của điện thoại với máy chủ Flowie sẽ thay chỗ
// VI: này khi chủ dự án đã chọn cách đăng nhập trên điện thoại (DTD-2336, mục 2.1 của TDS Chat).
import type { PeopleState } from './people-calls';
import type { PeopleAnswer, PeopleEvent } from './people-text.generated';

export const server = {
   do: async <T>(_name: string, ..._given: unknown[]): Promise<PeopleAnswer<T>> => ({ status: 0 }),
   state: async (): Promise<PeopleState> => ({ stage: 'off', address: '', online: false }),
   watch: async (_ids: string[]) => {},
   onState: (_heard: (state: PeopleState) => void) => {},
   onEvent: (_heard: (event: PeopleEvent) => void) => {},
   onShow: (_heard: (where: { conversationId: string; messageId?: string }) => void) => {},
};
