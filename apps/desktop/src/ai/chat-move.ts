// Moving a chat's work to another worktree (DTD-2402): the chat, what was said and the agent's session stay; the folder changes, and the
// files that are not committed go along when asked (carry.ts). One move at a time, each written down on disk until it is over, so one
// that the app did not finish is put back when it opens again.
// VI: Chuyển nơi làm việc của chat sang worktree khác (DTD-2402): chat, nội dung đã nói và phiên của agent giữ nguyên; thư mục thay đổi, và
// VI: file chưa commit đi theo khi được yêu cầu (carry.ts). Mỗi lúc một lần chuyển, mỗi lần được ghi trên đĩa cho tới khi xong, nên lần
// VI: chuyển app chưa làm xong sẽ được trả lại khi mở app lần sau.
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { type Carry, carryOut, commitOnly, plan, putBack, Stuck, takeBack, uncommitted, Unfinished } from './carry';
import type { Chats } from './chat';
import { git, Problem } from './git';
import type { ChatMove, ChatRecord, MoveDone, MoveLook, Undoable } from './types';
import { undoLast } from './undo';
import { setAside, writeWhole } from './whole-file';
import { linuxOf, linuxPath, windowsPath } from './wsl';

type Journal = { step: 'moving' | 'done' | 'undoing'; chatId: string; from: string; to: string; carry?: Carry; commit?: Undoable; root?: string };
type Host = {
   chats: Chats;
   // The folder of a worktree by its id; none for a chat that stands on no worktree. VI: Thư mục của worktree theo id; không có với chat không ở worktree nào.
   folderOf: (worktreeId: string) => string | undefined;
   // The same for a place to go to, which git must know as a worktree of that repository. VI: Cũng vậy cho nơi sắp tới, và git phải biết đó là worktree của repository ấy.
   placeFor: (worktreeId: string) => Promise<string>;
   // Why this chat cannot leave now, as while its workers run. VI: Vì sao lúc này chat chưa đi được, như khi worker của nó còn chạy.
   holds: (chatId: string) => Problem | undefined;
   moved: (worktreeIds: string[]) => void;
};

const branchOf = (root: string) => git(root, 'branch', '--show-current').catch(() => '');
const nameOf = (branch: string, root: string) => branch || root.split(/[\\/]/).pop() || root;
const str = (value: unknown) => (typeof value === 'string' ? value : '');

// The files the tools of a chat wrote in `root`, in git's words. What a shell command wrote is not known. A file that went along with
// the chat counts as its own where it arrived.
// VI: Các file mà công cụ của chat đã ghi trong `root`, theo cách git viết. Không biết được lệnh shell đã ghi gì. File đi theo chat thì
// VI: vẫn là của chat ở nơi đến.
export function writtenBy(records: ChatRecord[], root: string, worktreeId: string) {
   const files = new Set<string>();
   for (const record of records) {
      if (record.kind === 'note' && record.moved?.to === worktreeId) for (const file of record.moved.files ?? []) files.add(file);
      if (record.kind !== 'tool' || record.isError) continue;
      const input = record.input as Record<string, unknown>;
      const changes = record.name === 'Patch' && Array.isArray(input.changes) ? (input.changes as { path?: unknown }[]).map(({ path }) => path) : [];
      const one = ['Edit', 'MultiEdit', 'Write', 'NotebookEdit'].includes(record.name) ? [input.file_path ?? input.notebook_path ?? input.path] : [];
      for (const path of [...changes, ...one].map(str).filter(Boolean)) {
         const file = relative(root, resolve(root, windowsPath(root, path)));
         if (file && !file.startsWith('..') && !isAbsolute(file)) files.add(file.replaceAll(sep, '/'));
      }
   }
   return files;
}

// Tried with Claude Code, Codex and Antigravity: with these words before the first message none wrote in the old folder again.
// VI: Đã thử với Claude Code, Codex và Antigravity: có câu này trước tin đầu tiên thì không agent nào ghi vào thư mục cũ nữa.
const shown = (folder: string) => (linuxOf(folder) ? linuxPath(folder) : folder);
export const newPlace = (root: string, branch: string, left: string[], same: boolean) => {
   const old = left.map(shown).join(', ');
   return `[Flowie: this chat now works in ${same ? 'another worktree of the same repository' : 'another folder'}. Working folder: ${shown(root)}${branch && ` (branch ${branch})`}.${
      old && ` The earlier folder${left.length > 1 ? 's' : ''} ${old} belong${left.length > 1 ? '' : 's'} to other work: do not read or change files there.${same ? ' File paths from before now mean the same path under the new folder, and the files may differ, so read them again.' : ''}`
   }]`;
};

export class ChatMoves {
   private line: Promise<unknown> = Promise.resolve();
   private readonly busy = new Map<string, number>();

   constructor(
      private readonly folder: string,
      private readonly host: Host
   ) {
      mkdirSync(folder, { recursive: true });
      host.chats.atRest = (chatId, on) => void this.settle(chatId, on);
   }

   // Whether files are on their way in or out of a worktree, which then must not be deleted. VI: Có file đang vào hay ra khỏi worktree này không; nếu có thì không được xoá nó.
   movingIn = (worktreeId: string) => this.busy.has(worktreeId);

   private file = (chatId: string) => join(this.folder, `${chatId}.json`);
   private note = (journal: Journal) => writeWhole(this.file(journal.chatId), JSON.stringify(journal), { flush: true });
   private read(chatId: string): Journal | undefined {
      try {
         return JSON.parse(readFileSync(this.file(chatId), 'utf8')) as Journal;
      } catch (cause) {
         if (cause instanceof SyntaxError) setAside(this.file(chatId));
         else if ((cause as NodeJS.ErrnoException).code !== 'ENOENT') throw cause;
         return undefined;
      }
   }
   private drop = (chatId: string) => rmSync(this.file(chatId), { force: true });

   // One at a time: two moves could want the same file. VI: Mỗi lúc một lần: hai lần chuyển có thể cùng cần một file.
   private inLine<Result>(places: string[], work: () => Promise<Result>) {
      for (const place of places) this.busy.set(place, (this.busy.get(place) ?? 0) + 1);
      const done = this.line.then(work).finally(() => {
         for (const place of places) {
            const left = this.busy.get(place)! - 1;
            if (left) this.busy.set(place, left);
            else this.busy.delete(place);
         }
      });
      this.line = done.catch(() => {});
      return done;
   }

   // The folder a chat's files are in; none for a chat of no worktree, or when the folder is gone.
   // VI: Thư mục chứa file của chat; không có khi chat không ở worktree nào, hoặc thư mục đã mất.
   private home(chatId: string) {
      const state = this.stateOf(chatId);
      const root = state.folder ? undefined : this.host.folderOf(state.worktreeId);
      return root && existsSync(root) ? root : undefined;
   }

   private stateOf(chatId: string) {
      const state = this.host.chats.stateOf(chatId);
      if (!state) throw new Problem('Cuộc chat này chưa mở.', 'This chat is not open.');
      return state;
   }

   async look(chatId: string): Promise<MoveLook> {
      const { chats, holds } = this.host;
      const { worktreeId } = this.stateOf(chatId);
      const root = this.home(chatId);
      const no = holds(chatId);
      const written = (id: string) => (root ? writtenBy(chats.recordsOf(id), root, worktreeId) : new Set<string>());
      const mine = written(chatId);
      const others = chats.openIds().filter((id) => id !== chatId && chats.stateOf(id)?.worktreeId === worktreeId).map((id) => ({ id, files: written(id) }));
      const files = root ? await uncommitted(root) : [];
      return {
         files: files.map((file) => ({ ...file, mine: mine.has(file.path), others: others.filter((one) => one.files.has(file.path)).map(({ id }) => id) })),
         busy: !chats.free(chatId),
         ...(no && { no: { vi: no.vi, en: no.en } }),
      };
   }

   // Goes now, or when the turn ends; `now` stops the turn that runs. VI: Chuyển ngay, hoặc khi hết lượt; `now` thì dừng lượt đang chạy.
   async move(chatId: string, next: ChatMove, now = false): Promise<MoveDone> {
      const { chats, holds } = this.host;
      const no = holds(chatId);
      if (no) throw no;
      if (this.stateOf(chatId).worktreeId === next.to) {
         chats.planMove(chatId);
         return {};
      }
      await this.host.placeFor(next.to);
      if (!chats.free(chatId)) {
         if (this.stateOf(chatId).moving) throw new Problem('Chat này đang chuyển rồi.', 'This chat is already on its way.');
         chats.planMove(chatId, next);
         if (now) await chats.stop(chatId);
         return { waits: true };
      }
      return this.go(chatId, next, false);
   }

   cancel = (chatId: string) => this.host.chats.planMove(chatId);

   // The turn a move waited for is over. What stops the move is shown in the chat, and its queue waits.
   // VI: Lượt mà lần chuyển đang chờ đã xong. Điều cản việc chuyển được hiện trong chat, và hàng chờ của nó tiếp tục chờ.
   private async settle(chatId: string, on: boolean) {
      const { chats, holds } = this.host;
      const next = chats.stateOf(chatId)?.next;
      if (!next) return;
      try {
         const no = holds(chatId);
         if (no) throw no;
         const { misfits } = await this.go(chatId, next, on);
         if (misfits) chats.planMove(chatId, undefined, { to: next.to, files: misfits });
      } catch (cause) {
         const said = cause instanceof Problem ? `${cause.vi}\n${cause.en}` : String((cause as Error)?.message ?? cause);
         if (chats.stateOf(chatId)) chats.planMove(chatId, undefined, { to: next.to, said });
      }
   }

   private async go(chatId: string, next: ChatMove, on: boolean) {
      const from = this.stateOf(chatId).worktreeId;
      let result: MoveDone = {};
      await this.host.chats.whileMoving(
         chatId,
         () => this.inLine([from, next.to], async () => {
            result = await this.through(chatId, next);
            return !result.misfits;
         }),
         on
      );
      this.host.moved([from, next.to]);
      return result;
   }

   private async through(chatId: string, { to, keep, files, message }: ChatMove): Promise<MoveDone> {
      await this.finish(this.read(chatId));
      const { worktreeId: from } = this.stateOf(chatId);
      const [here, there] = [this.home(chatId), await this.host.placeFor(to)];
      const journal: Journal = { step: 'moving', chatId, from, to };
      if (files.length && keep !== 'leave') {
         if (!here) throw new Problem('Thư mục cũ không còn, nên không mang file nào theo được.', 'The old folder is gone, so no file can be taken along.');
         if (keep === 'commit') Object.assign(journal, { commit: await commitOnly(here, files, message?.trim() || 'Flowie chat'), root: here });
         else {
            if (from.split('::')[0] !== to.split('::')[0]) throw new Problem('Repo khác nên file không mang theo được.', 'This is another repository, so files cannot go along.');
            const { carry, misfits } = await plan(here, there, files);
            if (misfits.length) return { misfits };
            journal.carry = carry;
            this.note(journal);
            await carryOut(carry).catch((cause) => {
               if (!(cause instanceof Unfinished)) this.drop(chatId);
               throw cause;
            });
         }
      }
      try {
         await this.place(chatId, to, here, there, { keep, count: journal.carry?.files.length ?? (keep === 'commit' ? files.length : 0), files: journal.carry?.files.map(({ path }) => path) });
      } catch (cause) {
         await this.finish(journal);
         throw cause;
      }
      // The chat's own file already says where it is; this only serves undo. VI: File của chat đã cho biết nó ở đâu; dòng này chỉ phục vụ hoàn tác.
      this.note({ ...journal, step: 'done' });
      return {};
   }

   private async place(chatId: string, to: string, here: string | undefined, there: string, about: { keep: ChatMove['keep']; count: number; files?: string[]; back?: true }) {
      const { chats } = this.host;
      const { worktreeId: from, folder } = this.stateOf(chatId);
      const told = chats.toldOf(chatId);
      const old = here ?? folder ?? this.host.folderOf(from);
      // The agent worked here unless it is still to be told that it is here. VI: Agent đã làm ở đây, trừ khi nó còn chưa được báo là đang ở đây.
      const left = told.spoke && !told.owes && old ? [...told.left.filter((one) => one !== old), old] : told.left;
      const [one, other] = await Promise.all([here ? branchOf(here) : '', branchOf(there)]);
      const same = from.split('::')[0] === to.split('::')[0];
      chats.place(chatId, to, {
         left,
         owes: !left.length || left.at(-1) === there ? undefined : newPlace(there, other, left.filter((folder) => folder !== there), same),
         note: {
            kind: 'note',
            id: randomUUID(),
            event: 'moved',
            text: `${nameOf(one, old ?? from)} → ${nameOf(other, there)}`,
            at: Date.now(),
            moved: { from, to, ...about, ...(about.files && { files: about.files.slice(0, 200) }) },
         },
      });
   }

   // Ends a move that was left halfway: over once the chat is there, else put back. Says in the chat which files it left alone.
   // VI: Kết thúc một lần chuyển còn dở: coi là xong khi chat đã ở nơi mới, không thì trả lại. Nêu trong chat các file được giữ nguyên.
   private async finish(journal: Journal | undefined) {
      if (!journal || journal.step === 'done' || !journal.carry) return;
      const { chatId, from, to, step, carry } = journal;
      const { chats } = this.host;
      const at = chats.stateOf(chatId) ?? chats.keptAt(chatId);
      if (step === 'moving' && at?.worktreeId === to) return this.drop(chatId);
      const stuck = await putBack(carry);
      const closed = !chats.stateOf(chatId);
      if (closed && !at) return this.drop(chatId);
      if (closed) chats.open(chatId, from, at!.agent!);
      if (step === 'undoing' && at?.worktreeId === to) await this.place(chatId, from, carry.to, carry.from, { keep: 'take', count: carry.files.length, back: true });
      const names = stuck.join(', ');
      if (step === 'moving') {
         chats.tell(
            chatId,
            stuck.length
               ? `Lần chuyển chat này chưa xong nên đã được trả lại. Các file sau đã bị sửa tiếp nên được giữ nguyên ở cả hai worktree: ${names}\nThis chat's move did not finish, so it was put back. These files were changed since, so they were left as they are in both worktrees: ${names}`
               : 'Lần chuyển chat này chưa xong, nên chat và mọi file đã về chỗ cũ.\nThis chat’s move did not finish, so the chat and every file are back where they were.'
         );
      }
      if (closed) chats.close(chatId);
      this.drop(chatId);
   }

   // Takes the last move back, chat and files; only while nothing of it changed since. VI: Hoàn tác lần chuyển vừa xong, cả chat và file; chỉ khi chưa có gì của nó thay đổi.
   async undo(chatId: string) {
      const { chats, holds } = this.host;
      const no = holds(chatId);
      if (no) throw no;
      if (!chats.free(chatId)) throw new Problem('Agent đang làm dở. Hãy chờ hết lượt rồi hoàn tác.', 'The agent is working. Wait for the turn to end, then undo.');
      const journal = this.read(chatId);
      if (journal?.step !== 'done' || this.stateOf(chatId).worktreeId !== journal.to) throw new Problem('Không có gì để hoàn tác.', 'There is nothing to undo.');
      const { from, to, carry, commit, root } = journal;
      await chats.whileMoving(
         chatId,
         () => this.inLine([from, to], async () => {
            const [here, there] = [this.home(chatId), await this.host.placeFor(from)];
            if (commit && root) await undoLast(root, commit);
            const stuck = carry ? await takeBack(carry, () => this.note({ ...journal, step: 'undoing' })) : [];
            await this.place(chatId, from, here, there, { keep: 'leave', count: carry?.files.length ?? 0, files: carry?.files.map(({ path }) => path), back: true });
            this.drop(chatId);
            if (stuck.length) throw new Stuck(stuck, new Problem('Đã đưa chat về chỗ cũ.', 'The chat is back where it was.'));
            return true;
         }),
         false
      );
      this.host.moved([from, to]);
   }

   // Before any agent starts: what the app left halfway is put back. A move that is over can no longer be undone after a restart.
   // VI: Trước khi agent nào chạy: việc app bỏ dở được trả lại. Lần chuyển đã xong thì không hoàn tác được nữa sau khi mở lại app.
   recover() {
      for (const name of readdirSync(this.folder).filter((one) => one.endsWith('.json'))) {
         try {
            const one = this.read(name.slice(0, -5));
            if (one?.step === 'done') this.drop(one.chatId);
            else if (one) void this.inLine([one.from, one.to], () => this.finish(one)).catch((cause) => console.error('[chat-move]', cause));
         } catch (cause) {
            console.error('[chat-move]', cause);
         }
      }
      return this.line.then(() => {});
   }
}
