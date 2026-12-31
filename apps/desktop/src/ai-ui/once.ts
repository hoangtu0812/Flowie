// Reads that repeat, one at a time for each key: on a slow disk a read can take longer than the wait between two, and then
// each new one makes the others slower still. A call shares the read already running. `fresh`, after something changed, waits
// for it and reads once more, and everyone who waits shares that one.
// VI: Các lần đọc lặp lại, mỗi khoá chỉ một lần cùng lúc: trên ổ đĩa chậm, một lần đọc có thể lâu hơn quãng nghỉ giữa hai lần, và mỗi lần
// VI: mới lại làm các lần kia chậm thêm. Lời gọi dùng chung lần đang chạy. `fresh`, sau khi có gì vừa đổi, thì chờ lần đó xong rồi đọc thêm
// VI: một lần, và mọi nơi đang chờ dùng chung lần đó.
const running = new Map<string, Promise<unknown>>();
const next = new Map<string, Promise<unknown>>();

export const isReading = (key: string) => running.has(key);

export function once<T>(key: string, fresh: boolean, read: () => Promise<T>): Promise<T> {
   const now = running.get(key);
   if (!now) {
      const started = read().finally(() => running.delete(key));
      running.set(key, started);
      return started;
   }
   if (!fresh) return now as Promise<T>;
   let after = next.get(key);
   if (!after) {
      const go = () => (next.delete(key), once(key, false, read));
      after = now.then(go, go);
      next.set(key, after);
   }
   return after as Promise<T>;
}
