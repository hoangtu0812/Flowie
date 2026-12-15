// What a program in a terminal says about itself, with OSC 7501: Claude Code and Codex both send it.
// The format: https://www.superlogical.com/rex/docs/build/program-status
// VI: Điều một chương trình trong terminal tự báo về mình, bằng OSC 7501: Claude Code và Codex đều gửi.
const ID = /^[\w.+-]{1,32}(\/[\w.+-]{1,32}){0,7}$/;
const STATES = ['blocked', 'working', 'error', 'done', 'idle'] as const;
const MAX_RECORDS = 256;

export type Status = (typeof STATES)[number];
export const SUPPORTED = `?:states=${STATES.join()}:kinds=permission,question,auth`;

// A program may report several jobs; each has its own record.
// VI: Một chương trình có thể báo nhiều việc; mỗi việc có một bản ghi riêng.
export function report(records: Map<string, Status>, text: string) {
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
export function prompt(records: Map<string, Status>) {
   for (const [id, state] of records) {
      if (state === 'working' || state === 'blocked') records.delete(id);
   }
}

// The one that needs the person most.
// VI: Trạng thái cần người dùng nhất.
export function overall(records: Map<string, Status>) {
   const states = [...records.values()];
   return STATES.find((state) => states.includes(state));
}
