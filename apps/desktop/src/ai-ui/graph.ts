// The lines of the commit graph (DTD-2012): for commits in `git log --graph` order, the lane of each and what its row draws.
// VI: Các đường của sơ đồ commit (DTD-2012): với các commit theo thứ tự `git log --graph`, làn của từng commit và những gì
// VI: hàng của nó vẽ.
export type GraphRow = {
   lane: number;
   // Lines of the row's upper and lower half, as [lane it starts in, lane it ends in]. VI: Các đường ở nửa trên và nửa dưới của hàng, dạng [làn bắt đầu, làn kết thúc].
   up: [number, number][];
   down: [number, number][];
   width: number;
};

export function graphOf(commits: { hash: string; parents: string[] }[]): GraphRow[] {
   // What each lane waits for: the next commit on it. VI: Mỗi làn đang chờ gì: commit kế tiếp trên làn đó.
   let lanes: (string | undefined)[] = [];
   const free = () => {
      const at = lanes.indexOf(undefined);
      return at < 0 ? lanes.length : at;
   };
   return commits.map(({ hash, parents }) => {
      const waiting = lanes.indexOf(hash);
      const lane = waiting < 0 ? free() : waiting;
      const up = lanes.flatMap((want, at): [number, number][] => (want === undefined ? [] : [[at, want === hash ? lane : at]]));
      const before = lanes.length;
      lanes = lanes.map((want) => (want === hash ? undefined : want));
      const down = lanes.flatMap((want, at): [number, number][] => (want === undefined ? [] : [[at, at]]));
      parents.forEach((parent, index) => {
         // The first parent goes on in the same lane, even when another lane waits for it too; they join at that commit.
         // VI: Cha đầu tiên đi tiếp trong cùng làn, kể cả khi làn khác cũng đang chờ nó; các làn nhập lại ở commit đó.
         let to = index === 0 ? lane : lanes.indexOf(parent);
         if (to < 0) to = free();
         lanes[to] = parent;
         down.push([lane, to]);
      });
      // A sparse array would skip its holes. VI: Mảng thưa sẽ bỏ qua các lỗ của nó.
      lanes = Array.from(lanes);
      while (lanes.length && lanes.at(-1) === undefined) lanes.pop();
      return { lane, up, down, width: Math.max(before, lanes.length, lane + 1) };
   });
}
