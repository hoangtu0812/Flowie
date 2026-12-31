// `flowie run start` (DTD-2326): the person writes "run the flow for DTD-123" in a chat, and its agent begins the run. What an agent
// says proves nothing, since a task or a web page it read may have told it to, so Flowie looks at the words the person sent themselves,
// for as long as the turn they opened goes on. When those do not plainly ask for this very task, a card in the chat asks, which only
// the person can answer. In a chat outside any Git project the card always asks, and for the project too (DTD-2357). The
// run then goes through the room of the desk as any other (flow-rooms.ts), with the access of the chat.
// VI: `flowie run start` (DTD-2326): người dùng viết "chạy quy trình cho DTD-123" trong chat, và agent của chat bắt đầu lần chạy. Lời của agent
// VI: không chứng minh được gì, vì một task hay trang web nó đọc có thể đã xúi nó, nên Flowie xem chính những chữ người dùng đã gửi, trong lúc
// VI: lượt mà chúng mở ra còn chạy. Khi chúng không yêu cầu rõ đúng task này thì một thẻ trong chat hỏi, chỉ người dùng trả lời được. Ở chat
// VI: ngoài mọi dự án Git thì thẻ luôn hỏi, và hỏi cả dự án (DTD-2357). Sau đó lần chạy đi qua phòng của bàn như mọi lần khác (flow-rooms.ts), với quyền của chat.
import type { Flow } from './flow';
import type { RoomView } from './flow-rooms';
import { Problem } from './git';
import type { ChatAnswer } from './types';

// Shorter than the time agents give a command, as in browser-access.ts. VI: Ngắn hơn thời gian agent dành cho một lệnh, như ở browser-access.ts.
const PATIENCE = 100_000;
const LONGEST = 400;
export const ID = /^[a-z][a-z0-9]{1,9}-\d{1,6}$/i;
export const IDS = /(?<![\p{L}\p{N}-])[a-z][a-z0-9]{1,9}-\d{1,6}(?![\p{L}\p{N}-])/giu;

export const plain = (text: string) => text.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();
// Many write Vietnamese without its marks. VI: Nhiều người gõ tiếng Việt không dấu.
export const bare = (text: string) => plain(text).normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd');
const word = (words: string) => new RegExp(`(?<![\\p{L}\\p{N}-])(?:${words})(?![\\p{L}\\p{N}-])`, 'u');
const FLOW = word('quy trinh|flows?|workflows?');
// The request comes first, after a polite opening at most: later in a sentence the same words may tell, explain or plan it.
// VI: Lời yêu cầu đứng đầu, cùng lắm sau vài chữ mở lời: đứng sau trong câu thì chính những chữ đó có thể là kể lại, giải thích hay dự định.
const RUN = /^(?:(?:ok|oke|okay|hay|ban|nho ban|nho|giup toi|giup minh|giup|please|pls)[ ,]+)*(?:khoi chay|chay|bat dau|giao|run|start|launch) /;
// Every other word must be one of these, so nothing it says besides goes unseen. VI: Mọi chữ còn lại phải nằm trong số này, để không điều gì câu đó nói thêm bị bỏ qua.
const SMALL = new Set('quy trinh flow flows workflow workflows chay cho voi theo viec task nay cua du an mac dinh giup toi minh gium ho nhe nha di ngay luon the for with to this my project default please pls now'.split(' '));
// A task in the person's own words may hold anything, so these stop there too. The last row is the first without its marks.
// VI: Task viết bằng lời của người dùng có thể chứa bất cứ gì, nên các từ này cũng chặn ở đó. Hàng cuối là hàng đầu viết không dấu.
const HOLD = word(
   'đừng|không|chưa|khoan|thôi|hủy|huỷ|dừng|ngừng|nếu|khi|sau|mai|đợi|chờ|lát|tí|tối|trước|xong|rồi|đã|gì|sao|nào|' +
      'not|never|no|stop|cancel|if|when|after|later|wait|before|until|till|tonight|tomorrow|once|don[\'’]?t|doesn[\'’]?t|how|what|why|which|should|can|could|' +
      'dung|khong|chua|thoi|huy|ngung|neu|doi|cho toi khi|lat|toi nay|truoc|roi'
);
// What is pasted or quoted may be the words of somebody else. VI: Phần dán vào hoặc trích dẫn có thể là lời của người khác.
export const QUOTED = /[\r\n`"“”„‘«»>?]|:\/\/|'[^']+'/;

const exactly = (part: string) => word(part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
export const speaksOfFlow = (words: string) => FLOW.test(bare(words));

// Whether these words of the person ask, beyond doubt, to run a flow for `task`; `flow` is the name of one that is not the project's
// main one. Any doubt means the card, so a rule here may be too strict but not too loose.
// VI: Những chữ này của người dùng có yêu cầu, không còn nghi ngờ, chạy quy trình cho `task` không; `flow` là tên quy trình không phải mặc
// VI: định của dự án. Còn nghi ngờ thì hiện thẻ, nên luật ở đây thà chặt quá chứ không được lỏng quá.
export function asksFor(words: string, task: string, flow?: string) {
   const said = words.trim();
   if (said.length > LONGEST || QUOTED.test(said) || HOLD.test(plain(said)) || !RUN.test(bare(said))) return false;
   const named = new Set(said.toLowerCase().match(IDS));
   if (named.size > 1 || (named.size && !ID.test(task.trim()))) return false;
   const parts = [task, ...(flow ? [flow] : [])].map(bare);
   const small = (text: string) => text.split(/[\s,.!]+/).every((one) => !one || SMALL.has(one));
   let rest = bare(said).replace(RUN, '');
   for (const part of parts) {
      // "This task" names none. VI: "Task này" thì không nêu tên task nào.
      if (part.length < 3 || small(part) || !exactly(part).test(rest)) return false;
      rest = rest.replace(exactly(part), ' ');
   }
   return FLOW.test(rest) && small(rest);
}

export type AskHost = {
   chat(chatId: string): { worktreeId: string; worker: boolean } | undefined;
   leads(chatId: string): boolean;
   // Whether this is a place in a Git project of the app, where a flow can run. VI: Đây có phải một nơi trong dự án Git của app, chỗ quy trình chạy được, không.
   hasGit(place: string): boolean;
   flows(desk: string, lang: 'vi' | 'en'): Promise<Flow[]>;
   // The task's title in Flowie, or undefined when it cannot be read. VI: Tên task trong Flowie, hoặc undefined khi không đọc được.
   title(desk: string, identifier: string): Promise<string | undefined>;
   // The person's answer to the card, or undefined when it ended without one. VI: Câu trả lời của người dùng cho thẻ, hoặc undefined khi thẻ kết thúc mà không có.
   // Without `desk` it asks for the project too, and `flow` is then the one they named, if any. VI: Không có `desk` thì thẻ hỏi cả dự án, và `flow` khi đó là quy trình họ nêu tên, nếu có.
   ask(chatId: string, card: { task: string; title?: string; flow?: string; desk?: string }): Promise<ChatAnswer | undefined>;
   // With `place` a new chat like this one leads it, in a new worktree there. VI: Có `place` thì một chat mới giống chat này dẫn, trong worktree mới ở đó.
   give(desk: string, given: { chatId: string; place?: string; flow: Flow; task: { identifier?: string; title: string } }): Promise<{ run?: { id: string }; waiting?: string }>;
   room(desk: string): RoomView | undefined;
};
type Turn = { id: string; words: string; tasks: Map<string, Promise<string>> };

export class FlowAsk {
   // Sent by the person and not yet shown in the chat, as one that waits in its queue. VI: Người dùng đã gửi mà chưa hiện trong chat, như tin còn trong hàng đợi.
   private readonly waiting = new Map<string, { text: string; words: string }[]>();
   private readonly turns = new Map<string, Turn>();

   constructor(
      private readonly host: AskHost,
      private readonly patience = PATIENCE
   ) {}

   // The person sent this, in the app or from a paired phone; with files the words alone may not be all they said.
   // VI: Người dùng gửi tin này, trong app hoặc từ điện thoại đã ghép; có file kèm thì riêng chữ có thể chưa phải tất cả điều họ nói.
   sent(chatId: string, text: string, files: boolean, task = '') {
      this.waiting.set(chatId, [...(this.waiting.get(chatId) ?? []), { text, words: files ? '' : `${text.trim()} ${task}`.trim() }].slice(-50));
   }
   // A message stands in the chat now, whoever wrote it: only one the person sent has words that count. VI: Một tin vừa hiện trong chat, dù ai viết: chỉ tin người dùng gửi mới có chữ được tính.
   shown(chatId: string, { id, text }: { id: string; text: string }) {
      if (this.turns.get(chatId)?.id === id) return;
      const list = this.waiting.get(chatId) ?? [];
      const at = list.findIndex((one) => one.text === text);
      this.turns.set(chatId, { id, words: at < 0 ? '' : list.splice(at, 1)[0]!.words, tasks: new Map() });
   }
   ended(chatId: string) {
      this.turns.delete(chatId);
   }
   closed(chatId: string) {
      this.turns.delete(chatId);
      this.waiting.delete(chatId);
   }

   async start(options: Record<string, unknown>, chatId?: string) {
      const chat = chatId ? this.host.chat(chatId) : undefined;
      if (!chatId || !chat) throw new Problem('Chỉ chat của Flowie mới dẫn được một quy trình.', 'Only a Flowie chat can lead a flow, not a terminal. Tell the user to press "Give a task" in the Flow tile.');
      const task = String(options.task ?? options.id ?? '').replace(/\s+/g, ' ').trim().slice(0, 300);
      if (!task) throw new Problem('Chưa nói task cần làm.', 'Say which task: flowie run start --task <DTD-123 or what is to be done>.');
      const turn = this.turns.get(chatId) ?? { id: '', words: '', tasks: new Map<string, Promise<string>>() };
      this.turns.set(chatId, turn);
      // The same task once more in this turn is a retry: it gets what the first one got. VI: Gọi lại cùng task trong lượt này là thử lại: nhận đúng kết quả của lần đầu.
      let going = turn.tasks.get(bare(task));
      if (!going) {
         if (chat.worker) throw new Problem('Worker không bắt đầu được quy trình.', 'A worker cannot start a flow. Report this to your coordinator if the work needs one.');
         if (this.host.leads(chatId)) throw new Problem('Chat này đang dẫn một lần chạy khác.', 'This chat already leads a run, and a chat leads one at a time. Tell the user to press "Give a task" in the Flow tile for the next one.');
         going = this.begin(chatId, chat.worktreeId, turn.words, task, String(options.flow ?? '').trim());
         turn.tasks.set(bare(task), going);
         // A refusal of the person holds for the turn; anything else may be tried again. VI: Lời từ chối của người dùng có hiệu lực hết lượt; lỗi khác thì được thử lại.
         going.catch((cause: unknown) => !(cause instanceof Refused) && turn.tasks.delete(bare(task)));
      }
      let timer: NodeJS.Timeout | undefined;
      const late = new Promise<never>((_, reject) => {
         timer = setTimeout(() => reject(new Problem('Người dùng chưa trả lời.', 'The user has not answered yet; the card is still open in the chat, and the run begins by itself once they say yes. End your turn.')), this.patience);
      });
      return Promise.race([going, late]).finally(() => clearTimeout(timer));
   }

   private async begin(chatId: string, desk: string, words: string, task: string, wanted: string) {
      const lang = /quy trinh/.test(bare(words)) ? 'vi' : 'en';
      const flowIn = async (project: string) => {
         const flows = await this.host.flows(project, lang);
         const main = flows.find((one) => one.main) ?? flows[0]!;
         const flow = wanted ? flows.find(({ name }) => bare(name) === bare(wanted)) : main;
         if (!flow) throw new Problem(`Dự án không có quy trình “${wanted}”.`, `This project has no flow "${wanted}". It has: ${flows.map(({ name }) => name).join(', ')}.`);
         return { flow, named: flow === main ? undefined : flow.name };
      };
      let found = this.host.hasGit(desk) ? await flowIn(desk) : undefined;
      let place: string | undefined;
      const identifier = ID.test(task) ? task.toUpperCase() : undefined;
      const title = identifier && (await this.host.title(desk, identifier).catch(() => undefined));
      if (!found || (identifier && !title) || !asksFor(words, task, found.named)) {
         const answer = await this.host.ask(chatId, { task: identifier ?? task, title, ...(found ? { flow: found.flow.name, desk } : { flow: wanted || undefined }) });
         if (!answer) throw new Problem('Yêu cầu này đã kết thúc mà không có câu trả lời.', 'The card ended without an answer, so no run was started.');
         if (answer.decision === 'deny') throw new Refused(answer.message?.trim());
         if (!found) {
            // A phone may say yes without one, and sends what it likes. VI: Điện thoại có thể đồng ý mà không kèm dự án, và gửi gì cũng được.
            if (typeof answer.place !== 'string' || !this.host.hasGit(answer.place)) throw new Problem('Chưa chọn dự án, nên chưa chạy gì. Hãy chọn dự án trên máy tính.', 'The user said yes but no project was chosen, so no run was started. It is chosen in Flowie on the computer: tell the user, and end your turn.');
            place = answer.place;
            found = await flowIn(place);
         }
         // It may have become one while the card was open. VI: Có thể nó đã thành trưởng nhóm trong lúc thẻ còn mở.
         else if (this.host.leads(chatId)) throw new Problem('Chat này đang dẫn một lần chạy khác.', 'This chat already leads a run, and a chat leads one at a time.');
      }
      const name = identifier ?? task;
      const { flow } = found;
      const { run } = await this.host.give(desk, { chatId, ...(place && { place }), flow, task: { ...(identifier && { identifier }), title: title || task } });
      if (run && place) return `The flow "${flow.name}" runs for ${name} in the project the user chose. A new chat there leads it, not this one. Tell the user, end your turn, and do not do the task yourself.`;
      if (run) return `The flow "${flow.name}" runs for ${name}, and this chat leads it. End your turn now: Flowie's next message tells you how to lead. The user can stop it in Flowie.`;
      const { queue = [], most = 2, held } = this.host.room(desk) ?? {};
      return [
         `${name} waits in the queue of this desk, with ${Math.max(0, queue.length - 1)} before it: ${held ? 'an earlier task stopped or failed, so the queue goes on once the user presses "Run the next one" in Flowie' : `this desk works on ${most} at a time, and it begins by itself when its turn comes`}.`,
         `${place ? 'A new chat in the project the user chose will lead it, not this one.' : 'You do not lead it yet.'} Tell the user this and end your turn; do not start it again and do not do the task yourself.`,
      ].join(' ');
   }
}

class Refused extends Problem {
   constructor(why?: string) {
      super('Người dùng không cho chạy quy trình này.', `The user does not want this run${why ? `: ${why}` : '.'} Do not ask again until they write to you.`);
   }
}
