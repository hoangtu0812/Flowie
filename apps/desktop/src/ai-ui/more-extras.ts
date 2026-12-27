// What `gh pr list` and `ls` leave out of their words (DTD-2153): the author and the checks of each pull request, and which names are folders.
// VI: Những gì `gh pr list` và `ls` không in ra (DTD-2153): tác giả và check của từng pull request, và tên nào là thư mục.
import type { Readable } from '../ai/readable';
import { entryOf, pullOf } from '../ai/readable-more';
import { api } from './api';
import { worktreeOf } from './git-status';
import { inWorktree, type Extras } from './result-extras';

export async function moreExtrasOf({ kind, rows }: Readable, folder: string): Promise<Extras | undefined> {
   const [, project = '', first] = /^(.+)#(\d+)$/.exec(rows[0]?.key ?? '') ?? [];
   const worktree = worktreeOf(folder);
   if (kind === 'pulls' && worktree && first) {
      const found = await api.git.pullRows(worktree.id, project, rows.map(({ key = '' }) => Number(key.split('#')[1])));
      return Object.fromEntries(found.map((one) => [`${project}#${one.number}`, pullOf(one)]));
   }
   if (kind === 'files' && rows.length && !rows.every(({ icon }) => icon)) {
      const { key = '', text } = rows[0]!;
      const place = inWorktree(folder, key);
      if (!place) return undefined;
      const within = key.slice(0, key.length - text.length);
      const found = await api.files.folder(place.worktree.id, place.path.slice(0, place.path.length - text.length).replace(/\/$/, ''));
      return Object.fromEntries(found.map(([name, isFolder]) => [within + name, entryOf(isFolder)]));
   }
   return undefined;
}
