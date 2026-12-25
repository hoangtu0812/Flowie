// `flowie browser …` in the daemon (DTD-2016): an agent's chat uses the browser tab of its worktree, on pages of this computer
// only, after the person allowed that address in that chat. The answer lasts until the chat closes; a refusal, or Stop on the
// page, holds until the person's next message. The main process looks at the page's address again before every step.
// VI: `flowie browser …` ở daemon (DTD-2016): chat của agent dùng tab trình duyệt trong worktree của nó, chỉ với trang của máy này,
// VI: sau khi người dùng cho phép địa chỉ đó trong chat đó. Câu trả lời có hiệu lực tới khi chat đóng; từ chối, hay bấm Dừng trên
// VI: trang, có hiệu lực tới tin nhắn kế tiếp của người dùng. Tiến trình chính xem lại địa chỉ của trang trước mỗi bước.
import { Problem } from './git';
import { hostOf, localOrigin, webAddress, type BrowserAccess } from './local-page';
import { inWorktree, type ChatAnswer } from './types';

type Host = {
   placeOf: (chatId: string) => { worktreeId: string; agent: string } | undefined;
   // The person's answer, or undefined when the request ended without one. VI: Câu trả lời của người dùng, hoặc undefined khi yêu cầu kết thúc mà không có.
   ask: (chatId: string, origin: string) => Promise<ChatAnswer | undefined>;
   // The app, which holds the page. VI: App, nơi giữ trang.
   app: (method: string, args: unknown[]) => Promise<unknown>;
   // Keeps a screenshot with the chat's files and says where. VI: Giữ ảnh chụp cùng file của chat và cho biết ở đâu.
   keep: (chatId: string, base64: string) => string;
   changed: (all: BrowserAccess[]) => void;
};
type Entry = BrowserAccess & { answered?: Promise<void>; why?: string };

const STEPS = new Set(['open', 'read', 'click', 'type', 'shot']);
// Shorter than the time agents give a command, so the agent hears that nobody has answered yet instead of losing the command.
// VI: Ngắn hơn thời gian agent dành cho một lệnh, để agent biết là chưa ai trả lời thay vì mất lệnh.
const PATIENCE = 100_000;

export class BrowserGate {
   private entries: Entry[] = [];

   constructor(
      private readonly host: Host,
      private readonly patience = PATIENCE
   ) {}

   list(): BrowserAccess[] {
      return this.entries.map(({ chatId, worktreeId, origin, state }) => ({ chatId, worktreeId, origin, state }));
   }

   async run(command: string, options: Record<string, unknown>, chatId?: string) {
      const kind = command.replace(/^browser\./, '');
      if (!STEPS.has(kind)) throw new Problem('Lệnh không hợp lệ.', `Unknown command: ${command}`);
      const place = chatId ? this.host.placeOf(chatId) : undefined;
      if (!chatId || !place || !inWorktree(place.worktreeId)) {
         throw new Problem(
            'Tab trình duyệt chỉ dùng được từ chat của một worktree trong Flowie.',
            "The browser tab works only from a worktree's chat in Flowie."
         );
      }
      const { worktreeId, agent } = place;
      const url = kind === 'open' ? webAddress(String(options.id ?? '')) : ((await this.host.app('browser.page', [worktreeId])) as string | null);
      if (!url) {
         throw kind === 'open'
            ? new Problem('Cần một địa chỉ, ví dụ http://localhost:5173.', 'Give an address, such as http://localhost:5173.')
            : new Problem('Tab trình duyệt chưa mở trang nào.', 'No page is open in the browser tab. Open one: flowie browser open <http://localhost:port/path>');
      }
      const origin = localOrigin(url);
      if (!origin) {
         throw new Problem(
            `${hostOf(url)} không nằm trên máy này.`,
            `${hostOf(url)} is not on this computer. You can only use pages on localhost; the user can select what you need on the page and press "Put in chat".`
         );
      }
      const entry = await this.allowed(chatId, worktreeId, origin);
      const done = (await this.host.app(`browser.${kind}`, [{ worktreeId, chatId, agent, origin, url, n: Number(options.id), text: String(options.text ?? '') }])) as { text: string; picture?: string };
      // Stopped while it ran: the agent gets nothing of the page. VI: Bị dừng khi đang chạy: agent không nhận gì của trang.
      if (entry.state !== 'allowed' || !this.entries.includes(entry)) throw this.refused(entry);
      if (!done.picture) return { text: done.text };
      const path = this.host.keep(chatId, done.picture);
      return { text: `${done.text}\n${path}`, path };
   }

   // The person stops the agent on the page. VI: Người dùng dừng agent trên trang.
   stop(chatId: string) {
      for (const entry of this.entries) if (entry.chatId === chatId && entry.state === 'allowed') entry.state = 'denied';
      this.tell();
   }

   // The person wrote to the chat again, so what was refused may be asked again. VI: Người dùng lại nhắn cho chat, nên điều đã bị từ chối được hỏi lại.
   messaged(chatId: string) {
      this.drop((entry) => entry.chatId === chatId && entry.state === 'denied');
   }

   closed(chatId: string) {
      this.drop((entry) => entry.chatId === chatId);
   }

   private drop(which: (entry: Entry) => boolean) {
      const left = this.entries.filter((entry) => !which(entry));
      if (left.length === this.entries.length) return;
      this.entries = left;
      this.tell();
   }

   private tell() {
      this.host.changed(this.list());
   }

   private refused({ why, origin }: Entry) {
      return new Problem(
         'Người dùng không cho dùng trang này.',
         `The user does not let you use ${hostOf(origin)}${why ? `: ${why}` : '.'} Do not try again until they write to you; go on without the page and say what you could not check.`
      );
   }

   private async allowed(chatId: string, worktreeId: string, origin: string) {
      let entry = this.entries.find((one) => one.chatId === chatId && one.origin === origin);
      if (!entry) {
         const added: Entry = (entry = { chatId, worktreeId, origin, state: 'asking' });
         this.entries.push(added);
         added.answered = this.host.ask(chatId, origin).then((answer) => {
            if (!answer) return this.drop((one) => one === added);
            added.state = answer.decision === 'deny' ? 'denied' : 'allowed';
            added.why = answer.message?.trim() || undefined;
            this.tell();
         });
         this.tell();
      }
      if (entry.state === 'asking') {
         let timer: NodeJS.Timeout | undefined;
         await Promise.race([entry.answered, new Promise((resolve) => (timer = setTimeout(resolve, this.patience)))]);
         clearTimeout(timer);
      }
      const { state } = entry;
      if (state === 'allowed') return entry;
      if (state === 'denied') throw this.refused(entry);
      throw this.entries.includes(entry)
         ? new Problem('Người dùng chưa trả lời.', 'The user has not answered yet; the request is still open in the chat. Run the same command again to keep waiting.')
         : new Problem('Yêu cầu này đã kết thúc mà không có câu trả lời.', 'The request ended without an answer.');
   }
}
