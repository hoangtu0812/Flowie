import type { UsageWindow } from './types';

// When a window will be used up if use goes on as it has since the window began, or undefined when it lasts until it resets or
// that cannot be told: no reset time or length, used up already, or under a tenth of the window gone, too little to judge by.
// It is an estimate: use is taken as even. `readAt` is when the percentage was read.
// VI: Khi nào một cửa sổ sẽ hết nếu cứ dùng như từ đầu cửa sổ tới nay, hoặc undefined khi nó đủ tới lúc làm mới hay khi không biết
// VI: được: thiếu giờ làm mới hoặc độ dài, đã hết, hoặc mới qua chưa tới một phần mười cửa sổ, quá ít để đánh giá. Đây là ước tính: coi
// VI: như dùng đều. `readAt` là lúc đọc phần trăm.
export function runsOutAt({ usedPercent, resetsAt, minutes }: UsageWindow, readAt: number) {
   if (!resetsAt || !minutes || usedPercent <= 0 || usedPercent >= 100 || readAt >= resetsAt) return undefined;
   const length = minutes * 60_000;
   const start = resetsAt - length;
   const gone = readAt - start;
   const out = start + (gone * 100) / usedPercent;
   return gone >= length / 10 && out < resetsAt ? out : undefined;
}
