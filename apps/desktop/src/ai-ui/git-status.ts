// The branch of each worktree and its counts, one read for the bars of all its terminals. What the Git tab, the Git column and the file
// tree read in full counts as one too.
// VI: Nhánh của mỗi worktree và các con số của nó, một lần đọc cho thanh của mọi terminal ở đó. Lần đọc đầy đủ của tab Git, cột Git và cây
// VI: file cũng được tính là một lần.
import { useEffect, useRef } from 'react';
import { create } from 'zustand';
import type { GitHead, SourceStatus } from '../ai/types';
import { api } from './api';
import { isGit, refresh, useApp, worktreeById } from './store';

const plain = (path: string) => `${path.replaceAll('\\', '/').replace(/\/+$/, '').toLowerCase()}/`;
// The worktree a folder is in: the deepest one that holds it. VI: Worktree chứa một thư mục: cái nằm sâu nhất chứa nó.
export const worktreeOf = (folder: string, listings = useApp.getState().listings) =>
   listings
      .flatMap(({ worktrees }) => worktrees)
      .filter(({ path }) => plain(folder).startsWith(plain(path)))
      .sort((a, b) => b.path.length - a.path.length)[0];

// Longer than the five seconds between the reads of the Git tab, which this then leaves the work to. VI: Dài hơn năm giây giữa hai lần đọc của tab Git, để phần này nhường việc cho tab đó.
export const STALE = 5500;
const useHeads = create<Record<string, GitHead | undefined>>(() => ({}));
const asked = new Map<string, number>();
const shown = new Map<string, number>();
let reads = 0;

export const changesOf = ({ staged, unstaged }: SourceStatus) => new Set([...staged, ...unstaged].map(({ path }) => path));

async function follow<T>(worktreeId: string, reading: Promise<T>, headOf: (read: T) => GitHead) {
   const turn = ++reads;
   asked.set(worktreeId, Date.now());
   const read = await reading;
   // A read that began before the one shown says what was true earlier. VI: Lần đọc bắt đầu trước lần đang hiện thì nói về lúc trước đó.
   if (turn < (shown.get(worktreeId) ?? 0)) return read;
   shown.set(worktreeId, turn);
   const head = headOf(read);
   if (JSON.stringify(useHeads.getState()[worktreeId]) !== JSON.stringify(head)) useHeads.setState({ [worktreeId]: head });
   // Switched in a terminal or by an agent: the list on the left follows. VI: Vừa được chuyển trong terminal hoặc bởi agent: danh sách bên trái đổi theo.
   if (head.branch !== worktreeById(worktreeId)?.branch) void refresh();
   return read;
}
export const readGit = (worktreeId: string) =>
   follow(worktreeId, api.git.status(worktreeId), (read) => ({ branch: read.branch, ahead: read.ahead, behind: read.behind, changed: changesOf(read).size }));
const readHead = (worktreeId: string) => follow(worktreeId, api.git.head(worktreeId), (read) => read);

// Kept up to date while `on`: at once when `news` changes, as when a command ended, else when nobody has read it for some five seconds. So
// four terminals of one worktree beside its Git tab ask no more often than one of them alone.
// VI: Luôn mới khi `on`: đọc ngay khi `news` đổi, như khi một lệnh vừa xong, còn lại thì khi khoảng năm giây chưa ai đọc. Nhờ vậy bốn terminal
// VI: của một worktree nằm cạnh tab Git của nó cũng không hỏi nhiều hơn một terminal.
// `every` is how old a read may get before it is asked again. VI: `every` là một lần đọc được cũ tới mức nào trước khi phải hỏi lại.
export function useHead(worktreeId: string | undefined, on: boolean, news: unknown, every = STALE) {
   const told = useRef(news);
   const git = !!worktreeId && isGit(worktreeId);
   useEffect(() => {
      if (!git || !on) return;
      const read = () => void (document.hidden || readHead(worktreeId).catch(() => {}));
      const stale = () => Date.now() - (asked.get(worktreeId) ?? 0) >= every && read();
      if (news && news !== told.current) read();
      else stale();
      told.current = news;
      const timer = setInterval(stale, 1000);
      return () => clearInterval(timer);
   }, [worktreeId, git, on, news, every]);
   return useHeads((all) => (git ? all[worktreeId] : undefined));
}
// What was read last about the folder a command starts in. VI: Lần đọc gần nhất về thư mục mà một lệnh bắt đầu chạy.
export function headAt(folder: string) {
   const worktree = worktreeOf(folder);
   const head = worktree && useHeads.getState()[worktree.id];
   return worktree && { branch: head?.branch ?? worktree.branch, changed: head?.changed ?? 0 };
}
