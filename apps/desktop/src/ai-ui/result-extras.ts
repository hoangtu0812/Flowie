// What a table shows besides the words that the command printed (DTD-2153): the lines added and removed in each file of git status, and who made
// each commit of a short git log. Asked once, as the command ends, and kept with it: later the answer would be about another moment.
// VI: Những gì bảng hiện thêm ngoài chữ mà lệnh in ra (DTD-2153): số dòng thêm, bớt của từng file trong git status, và ai làm từng commit của
// VI: git log rút gọn. Chỉ hỏi một lần, lúc lệnh vừa xong, và giữ cùng lệnh: hỏi muộn hơn thì câu trả lời nói về lúc khác.
import type { Readable, Row } from '../ai/readable';
import type { Change } from '../ai/types';
import { moreExtrasOf } from './more-extras';
import { api } from './api';
import { worktreeOf } from './git-status';

export type Extras = Record<string, Partial<Row>>;
const slashed = (path: string) => path.replaceAll('\\', '/').replace(/\/+$/, '');
// A path said in a folder, as its worktree names it; nothing when it is outside. VI: Đường dẫn nói trong một thư mục, theo cách worktree gọi nó; nằm ngoài thì không có.
export function inWorktree(folder: string, path: string) {
   const worktree = worktreeOf(folder);
   if (!worktree) return undefined;
   const root = slashed(worktree.path);
   const whole = /^([A-Za-z]:)?[\\/]/.test(path) ? slashed(path) : `${slashed(folder)}/${slashed(path)}`;
   const parts: string[] = [];
   for (const part of whole.split('/')) if (part === '..') parts.pop();
   else if (part !== '.') parts.push(part);
   const plain = parts.join('/');
   return plain.toLowerCase().startsWith(`${root.toLowerCase()}/`) ? { worktree, path: plain.slice(root.length + 1) } : undefined;
}

export async function extrasOf(read: Readable, folder: string): Promise<Extras | undefined> {
   const { kind, rows } = read;
   const worktree = worktreeOf(folder);
   if (!worktree) return moreExtrasOf(read, folder);
   if (kind === 'status' && rows.length) {
      const { staged, unstaged } = await api.git.status(worktree.id, true);
      const lines = new Map<string, Change>([...staged.map((one) => [`staged ${one.path}`, one] as const), ...unstaged.map((one) => [`work ${one.path}`, one] as const)]);
      return Object.fromEntries(rows.flatMap(({ key = '' }) => {
         const [, where, name = ''] = /^(staged|work) (?:.* -> )?(.+)$/.exec(key) ?? [];
         const found = lines.get(`${where} ${inWorktree(folder, name)?.path}`);
         return found && (found.lines || found.added + found.removed) ? [[key, { plus: found.lines ?? found.added, minus: found.removed }]] : [];
      }));
   }
   if (kind === 'log' && rows.some(({ who }) => !who)) {
      const { commits = [] } = await api.git.history(worktree.id, 2000);
      return Object.fromEntries(rows.flatMap(({ key = '' }) => {
         const found = commits.find(({ hash }) => hash.startsWith(key));
         return found ? [[key, { who: found.author, at: found.at }]] : [];
      }));
   }
   return moreExtrasOf(read, folder);
}
