// Lines added and removed in a unified diff. VI: Số dòng thêm và bớt trong một unified diff.
export function diffCounts(diff: string) {
   let added = 0;
   let removed = 0;
   for (const line of diff.split('\n')) {
      if (line.startsWith('+') && !line.startsWith('+++')) added += 1;
      else if (line.startsWith('-') && !line.startsWith('---')) removed += 1;
   }
   return { added, removed };
}
