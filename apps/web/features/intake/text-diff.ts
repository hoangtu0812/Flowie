export type Change = { kind: 'same' | 'added' | 'removed'; text: string };

// Past this many comparisons the changed middle is shown as one removal and one addition.
// VI: Quá số phép so này thì phần giữa bị đổi hiện thành một lần bỏ và một lần thêm.
const MAX_CELLS = 4_000_000;
// A picture, a word and the space between words are one piece each. VI: Mỗi ảnh, mỗi từ và khoảng trắng giữa các từ là một mảnh.
const PIECE = /!\[[^\]]*\]\([^)\s]*\)|\S+|\s+/g;

/** What a person added and removed between two texts, word by word. VI: Phần được thêm và bỏ giữa hai bài, theo từng từ. */
export function textDiff(before: string, after: string): Change[] {
   const a: string[] = before.match(PIECE) ?? [];
   const b: string[] = after.match(PIECE) ?? [];
   const changes: Change[] = [];
   const add = (kind: Change['kind'], text: string) => {
      const last = changes.at(-1);
      if (last?.kind === kind) last.text += text;
      else if (text) changes.push({ kind, text });
   };
   let start = 0;
   while (start < a.length && start < b.length && a[start] === b[start]) start++;
   let endA = a.length;
   let endB = b.length;
   while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
      endA--;
      endB--;
   }
   add('same', a.slice(0, start).join(''));
   const rows = endA - start;
   const width = endB - start + 1;
   if (rows * width > MAX_CELLS) {
      add('removed', a.slice(start, endA).join(''));
      add('added', b.slice(start, endB).join(''));
   } else {
      // common[i][j]: most pieces a from i and b from j still share. VI: common[i][j]: số mảnh nhiều nhất mà a từ i và b từ j còn chung.
      const common = new Uint32Array((rows + 1) * width);
      for (let i = rows - 1; i >= 0; i--)
         for (let j = width - 2; j >= 0; j--)
            common[i * width + j] =
               a[start + i] === b[start + j]
                  ? common[(i + 1) * width + j + 1] + 1
                  : Math.max(common[(i + 1) * width + j], common[i * width + j + 1]);
      let i = 0;
      let j = 0;
      while (i < rows || j < width - 1) {
         if (i < rows && j < width - 1 && a[start + i] === b[start + j]) {
            add('same', a[start + i++]);
            j++;
         } else if (
            i < rows &&
            (j === width - 1 || common[(i + 1) * width + j] >= common[i * width + j + 1])
         )
            add('removed', a[start + i++]);
         else add('added', b[start + j++]);
      }
   }
   add('same', a.slice(endA).join(''));
   return changes;
}
