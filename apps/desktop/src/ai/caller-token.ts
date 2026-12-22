// What proves to the daemon which chat or terminal a `flowie` command comes from (FLOWIE_CALLER_TOKEN). Each one
// lives from the moment its chat or terminal opens until it closes, so a command an old agent left running proves
// nothing once the same chat is open again. The fixed prefix lets `masked` find one in anything kept on disk.
// VI: Thứ chứng minh với daemon rằng lệnh `flowie` đến từ chat hay terminal nào (FLOWIE_CALLER_TOKEN). Mỗi token sống từ
// VI: lúc chat hay terminal của nó mở tới lúc đóng, nên lệnh mà agent cũ để chạy không chứng minh được gì khi chính chat
// VI: đó mở lại. Tiền tố cố định giúp `masked` tìm ra token trong mọi thứ ghi xuống đĩa.
import { randomBytes, timingSafeEqual } from 'node:crypto';

const PREFIX = 'flowie-caller-';

export class CallerTokens {
   private readonly live = new Map<string, string>();

   // The token of `chat:<id>` or `pty:<id>`, made the first time it is asked for in this opening.
   // VI: Token của `chat:<id>` hay `pty:<id>`, tạo ở lần đầu được hỏi trong lần mở này.
   of(key: string) {
      const token = this.live.get(key) ?? PREFIX + randomBytes(32).toString('hex');
      this.live.set(key, token);
      return token;
   }

   proves(given: unknown, key: string) {
      const expected = Buffer.from(this.live.get(key) ?? '');
      const offered = Buffer.from(typeof given === 'string' ? given : '');
      return expected.length > 0 && offered.length === expected.length && timingSafeEqual(offered, expected);
   }

   revoke(key: string) {
      this.live.delete(key);
   }
}

// An agent that prints its environment puts its token in the chat or the terminal; what is written to disk has none.
// VI: Agent in biến môi trường sẽ đưa token vào chat hay terminal; bản ghi xuống đĩa thì không có token nào.
export const masked = (text: string) => text.replace(/flowie-caller-[0-9a-f]{64}/g, `${PREFIX}***`);
