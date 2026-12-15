// What a program in a terminal says about itself, with OSC 7501: Claude Code and Codex both send it.
// The format: https://www.superlogical.com/rex/docs/build/program-status
// VI: Điều một chương trình trong terminal tự báo về mình, bằng OSC 7501: Claude Code và Codex đều gửi.
const ID = /^[\w.+-]{1,32}(\/[\w.+-]{1,32}){0,7}$/;
const STATES = ['blocked', 'working', 'error', 'done', 'idle'] as const;
const MAX_RECORDS = 256;

type State = (typeof STATES)[number];
export type Status = State | 'turn';
export const SUPPORTED = `?:states=${STATES.join()}:kinds=permission,question,auth`;

// A program may report several jobs; each has its own record.
// VI: Một chương trình có thể báo nhiều việc; mỗi việc có một bản ghi riêng.
export function report(records: Map<string, State>, text: string) {
   const { state, id = '' } = Object.fromEntries(
      text.split(':').map((pair) => pair.split(/=(.*)/s).map((part) => part.trim()))
   );
   if (id && !ID.test(id)) return;
   if (state === 'clear') {
      for (const key of records.keys()) {
         if (!id || key === id || key.startsWith(`${id}/`)) records.delete(key);
      }
   } else if (STATES.includes(state)) {
      records.delete(id);
      if (records.size === MAX_RECORDS) records.delete(records.keys().next().value!);
      records.set(id, state);
   }
}

// A new shell prompt means the program has ended, so it is neither working nor waiting.
// VI: Shell hiện dấu nhắc mới nghĩa là chương trình đã kết thúc, nên không còn làm hay chờ.
export function prompt(records: Map<string, State>) {
   for (const [id, state] of records) {
      if (state === 'working' || state === 'blocked') records.delete(id);
   }
}

// On Windows, Claude Code never learns that this is supported, because the system answers part of its
// question before the app can. It then marks its title instead: turning while it works, still when it is
// the person's turn, either to answer or to ask for more.
// VI: Trên Windows, Claude Code không biết là có hỗ trợ, vì hệ điều hành trả lời một phần câu hỏi trước
// VI: app. Khi đó nó đánh dấu ở tiêu đề: xoay khi đang làm, đứng yên khi đến lượt người dùng, để trả lời
// VI: hoặc để yêu cầu tiếp.
export function fromTitle(title: string, before?: Status): Status | undefined {
   if (/^[◐◑◒◓]/.test(title)) return 'working';
   return title.startsWith('✳') && before ? 'turn' : undefined;
}

// The one that needs the person most.
// VI: Trạng thái cần người dùng nhất.
export function overall(records: Map<string, State>) {
   const states = [...records.values()];
   return STATES.find((state) => states.includes(state));
}
