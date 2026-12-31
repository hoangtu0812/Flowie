// Moving a chat's work to another worktree (DTD-2402): the chat, what was said and the agent's session stay; the folder changes, and the
// files that are not committed go along when asked (carry.ts). One move at a time, each written down on disk until it is over, so one
// that the app did not finish is put back when it opens again.
// VI: Chuyển nơi làm việc của chat sang worktree khác (DTD-2402): chat, nội dung đã nói và phiên của agent giữ nguyên; thư mục thay đổi, và
// VI: file chưa commit đi theo khi được yêu cầu (carry.ts). Mỗi lúc một lần chuyển, mỗi lần được ghi trên đĩa cho tới khi xong, nên lần
// VI: chuyển app chưa làm xong sẽ được trả lại khi mở app lần sau.
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { type Carry, carryOut, commitOnly, headOf, plan, putBack, Stuck, takeBack, uncommitted, Unfinished, wordsOf } from './carry';
import type { Chats } from './chat';
import { git, Problem } from './git';
import { inside } from './source';
import { runsBehind } from './turn';
import type { ChatMove, ChatRecord, MadeBranch, MoveDone, MoveLook, Undoable } from './types';
import { undoLast } from './undo';
import { dropTemporaries, setAside, writeWhole } from './whole-file';
import { windowsPath } from './wsl';

type Journal = { step: 'moving' | 'done' | 'undoing'; chatId: string; from: string; to: string; carry?: Carry; commit?: Undoable; root?: string };
// How long until a move that could not be put back is tried again by itself. VI: Bao lâu thì tự thử lại một lần chuyển chưa trả lại được.
const AGAIN = Number(process.env.FLOWIE_MOVE_AGAIN_MS) || 30_000;
type Host = {
   chats: Chats;
   // The folder of a worktree by its id; none for a chat that stands on no worktree. VI: Thư mục của worktree theo id; không có với chat không ở worktree nào.
   folderOf: (worktreeId: string) => string | undefined;
   // The same for a place to go to, which git must know as a worktree of that repository. VI: Cũng vậy cho nơi sắp tới, và git phải biết đó là worktree của repository ấy.
   placeFor: (worktreeId: string) => Promise<string>;
   // Why this chat cannot leave now, as while its workers run. VI: Vì sao lúc này chat chưa đi được, như khi worker của nó còn chạy.
   holds: (chatId: string) => Problem | undefined;
   moved: (worktreeIds: string[]) => void;
   // The chat works there from now on, by a move or by one taken back. VI: Từ giờ chat làm ở đó, do chuyển hoặc do hoàn tác.
   placed: (chatId: string, worktreeId: string) => void;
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
// Folders are named as the agent was given them: one of a project inside WSL runs on Windows too, in `//wsl.localhost/…`, and would not know
// `/home/…` for the folder it worked in.
// VI: Thư mục được gọi đúng như lúc đưa cho agent: agent của dự án trong WSL cũng chạy trên Windows, ở `//wsl.localhost/…`, và sẽ không nhận ra
// VI: `/home/…` là thư mục nó từng làm.
export const newPlace = (root: string, branch: string, left: string[], same: boolean) => {
   const old = left.join(', ');
   return `[Flowie: this chat now works in ${same ? 'another worktree of the same repository' : 'another folder'}. Working folder: ${root}${branch && ` (branch ${branch})`}.${
      old && ` The earlier folder${left.length > 1 ? 's' : ''} ${old} belong${left.length > 1 ? '' : 's'} to other work: do not read or change files there.${same ? ' File paths from before now mean the same path under the new folder, and the files may differ, so read them again.' : ''}`
   }]`;
};

export class ChatMoves {
   private line: Promise<unknown> = Promise.resolve();
   private readonly busy = new Map<string, number>();
   // Moves that are still to be put back, by chat, and why that failed. Their chats take no message.
   // VI: Các lần chuyển còn phải trả lại, theo chat, và vì sao chưa được. Các chat đó chưa nhận tin.
   private readonly unfinished = new Map<string, { journal: Journal; said?: string; timer?: NodeJS.Timeout }>();
   // Where a branch made for a move was last brought to, so a second try knows that nobody else moved it.
   // VI: Nhánh tạo cho một lần chuyển được đưa tới commit nào gần nhất, để lần thử sau biết không ai khác đã đổi nó.
   private readonly brought = new Map<string, string>();

   constructor(
      private readonly folder: string,
      private readonly host: Host
   ) {
      mkdirSync(folder, { recursive: true });
      host.chats.atRest = (chatId, on) => void this.settle(chatId, on);
      host.chats.heldBy = (chatId) => this.heldBy(chatId);
   }

   // Whether files are on their way in or out of a worktree, which then must not be deleted. VI: Có file đang vào hay ra khỏi worktree này không; nếu có thì không được xoá nó.
   movingIn = (worktreeId: string) => this.busy.has(worktreeId) || [...this.unfinished.values()].some(({ journal: { from, to } }) => from === worktreeId || to === worktreeId);

   private heldBy(chatId: string) {
      const one = this.unfinished.get(chatId);
      return one && { to: one.journal.to, said: one.said, held: true as const };
   }

   // The chat waits until its files are together again; that is tried again by itself, and at once when asked (`retry`).
   // VI: Chat chờ tới khi các file của nó đã về lại đủ; việc đó tự được thử lại, và thử ngay khi được yêu cầu (`retry`).
   private wait(journal: Journal, cause: unknown) {
      const { chatId } = journal;
      console.error('[chat-move]', cause);
      const [vi, en] = (cause instanceof Unfinished ? [cause.vi, cause.en] : [`Lần chuyển chat này chưa xong và chưa trả lại hết file được (${wordsOf(cause)[0]}).`, `This chat's move did not finish, and not every file is back yet (${wordsOf(cause)[1]}).`]).map((words) => words.replaceAll('\n', ' '));
      clearTimeout(this.unfinished.get(chatId)?.timer);
      const timer = setTimeout(() => void this.retry(chatId).catch(() => {}), AGAIN);
      timer.unref();
      this.unfinished.set(chatId, { journal, timer, said: `${vi} Chưa mất gì. Flowie đang thử lại; tới khi xong chat chưa gửi tin nào, và tin đang chờ sẽ không tự gửi.\n${en} Nothing is lost. Flowie keeps trying; the chat sends nothing until it is done, and messages that wait are not sent by themselves.` });
      if (this.host.chats.stateOf(chatId)) this.host.chats.hold(chatId, this.heldBy(chatId)!);
   }

   async retry(chatId: string) {
      const one = this.unfinished.get(chatId);
      if (one) await this.inLine([one.journal.from, one.journal.to], () => this.tidy(this.read(chatId)));
   }

   // Puts a move that was left halfway in order, or has its chat wait. VI: Dọn một lần chuyển còn dở, không được thì cho chat của nó chờ.
   private async tidy(journal: Journal | undefined) {
      try {
         await this.finish(journal);
      } catch (cause) {
         this.wait(journal!, cause);
         throw cause;
      }
      if (!journal) return;
      clearTimeout(this.unfinished.get(journal.chatId)?.timer);
      this.unfinished.delete(journal.chatId);
      const state = this.host.chats.stateOf(journal.chatId);
      if (!state?.stuck?.held) return;
      this.host.chats.planMove(journal.chatId, state.next);
      if (state.next) void this.settle(journal.chatId, false);
   }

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

   // Work the agent left running in the background ends with its process, so a chat with such work is not at rest.
   // VI: Việc agent để chạy nền kết thúc cùng tiến trình của nó, nên chat còn việc như vậy thì chưa nghỉ.
   private atWork = (chatId: string) => !this.host.chats.free(chatId) || runsBehind(this.stateOf(chatId));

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
         busy: this.atWork(chatId),
         ...(runsBehind(this.stateOf(chatId)) && { behind: true as const }),
         ...(no && { no: { vi: no.vi, en: no.en } }),
      };
   }

   // Goes now, or when the turn ends; `now` stops the turn that runs. VI: Chuyển ngay, hoặc khi hết lượt; `now` thì dừng lượt đang chạy.
   async move(chatId: string, next: ChatMove, now = false): Promise<MoveDone> {
      const { chats, holds } = this.host;
      const no = holds(chatId);
      if (no) throw no;
      const { stuck } = this.stateOf(chatId);
      if (stuck?.held) throw new Problem(...(stuck.said?.split('\n') ?? ['Lần chuyển trước còn đang được trả lại.', 'The last move is still being put back.']) as [string, string]);
      if (this.stateOf(chatId).worktreeId === next.to) {
         this.cancel(chatId);
         return {};
      }
      await this.host.placeFor(next.to);
      const root = this.home(chatId);
      next = { ...next, seen: next.seen ?? (root ? (await uncommitted(root)).map(({ path }) => path) : []) };
      const state = this.stateOf(chatId);
      if (state.moving) throw new Problem('Chat này đang chuyển rồi.', 'This chat is already on its way.');
      if (now && runsBehind(state)) await chats.stop(chatId);
      if (['idle', 'failed'].includes(state.status) && (now || !runsBehind(state))) return this.go(chatId, next, false);
      chats.planMove(chatId, { ...next, ...(now && { now: true as const }) });
      if (now) await chats.stop(chatId);
      return { waits: true };
   }

   cancel = (chatId: string) => {
      const { chats } = this.host;
      const { next } = this.stateOf(chatId);
      chats.planMove(chatId);
      if (next) chats.goAhead(chatId);
   };

   // The turn a move waited for is over. What stops the move is shown in the chat, and its queue waits.
   // VI: Lượt mà lần chuyển đang chờ đã xong. Điều cản việc chuyển được hiện trong chat, và hàng chờ của nó tiếp tục chờ.
   private async settle(chatId: string, on: boolean) {
      const { chats, holds } = this.host;
      const state = chats.stateOf(chatId);
      const next = state?.next;
      if (!next || state.moving || state.stuck?.held) return;
      // `Chats` asks again once that work has ended. VI: `Chats` sẽ hỏi lại khi việc đó đã xong.
      if (runsBehind(state) && !next.now) return;
      const { to } = next;
      // As it is now, for the next try, which may come after a restart. VI: Theo tình trạng lúc này, cho lần thử sau, có thể là sau khi khởi động lại.
      const made = () => next.made && { made: { ...next.made, at: this.brought.get(to) ?? next.made.at } };
      try {
         const no = holds(chatId);
         if (no) throw no;
         const { misfits } = await this.go(chatId, next, on);
         if (misfits) chats.planMove(chatId, undefined, { to, ...made(), files: misfits });
      } catch (cause) {
         if (chats.stateOf(chatId)) chats.planMove(chatId, undefined, this.heldBy(chatId) ?? { to, ...made(), said: wordsOf(cause).join('\n') });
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

   // Commits made since the branch was made for this move are brought to it: it goes to the commit the chat's folder is at, also when the
   // turn amended one. The branch the chat leaves keeps them too. Not when that folder went to another branch, whose commits are other
   // work, nor when anyone uses the new branch: then it stays as it is, and the answer says why.
   // VI: Các commit có thêm từ lúc tạo nhánh cho lần chuyển này được mang sang nhánh đó: nó tới đúng commit mà thư mục của chat đang ở, kể cả
   // VI: khi lượt đã amend. Nhánh chat rời đi vẫn giữ các commit ấy. Không làm vậy khi thư mục đó đã sang nhánh khác, vì commit ở đó là việc
   // VI: khác, và khi đã có ai dùng nhánh mới: lúc đó nhánh mới ở nguyên, và câu trả lời nói vì sao.
   private async bring(chatId: string, to: string, here: string, there: string, { branch, at, from }: MadeBranch): Promise<[string, string] | undefined> {
      const { chats } = this.host;
      const [now, head, newest] = await Promise.all([branchOf(here), headOf(here), headOf(there)]);
      if (now !== from) return [`thư mục cũ đã chuyển từ ${from || 'HEAD rời'} sang ${now || 'HEAD rời'} trong lúc chờ`, `the old folder went from ${from || 'a detached HEAD'} to ${now || 'a detached HEAD'} meanwhile`];
      if (!head || (await git(there, 'merge-base', '--is-ancestor', head, newest).then(() => true, () => false))) return undefined;
      if (chats.openIds().some((id) => id !== chatId && chats.stateOf(id)?.worktreeId === to)) return ['đã có chat khác mở ở đó', 'another chat is open there'];
      // `reset` would unstage it. VI: `reset` sẽ bỏ stage phần đó.
      const staged = await git(there, 'diff', '--cached', '--quiet').then(() => false, () => true);
      if (staged || (await branchOf(there)) !== branch || ![at, this.brought.get(to)].includes(newest)) return ['ở đó đã có việc khác', 'there is other work on it'];
      try {
         await git(there, 'reset', '-q', '--keep', head);
         this.brought.set(to, head);
         return undefined;
      } catch (cause) {
         const [vi, en] = wordsOf(cause).map((words) => words.trim().split('\n')[0]!);
         return [`git không đưa nó tới được (${vi})`, `git could not bring it there (${en})`];
      }
   }

   private async through(chatId: string, { to, keep, files: chosen, seen, message, made }: ChatMove): Promise<MoveDone> {
      const { chats } = this.host;
      await this.tidy(this.read(chatId));
      const { worktreeId: from } = this.stateOf(chatId);
      const [here, there] = [this.home(chatId), await this.host.placeFor(to)];
      const same = from.split('::')[0] === to.split('::')[0];
      const left = made && here && same ? await this.bring(chatId, to, here, there, made) : undefined;
      // Written since the person chose: the chat's own go the way of those chosen; the rest stay and are named. Where there was nothing to
      // choose from, nobody said to leave them, so the chat's own go along.
      // VI: Được ghi sau lúc người dùng chọn: file của chính chat đi theo cách đã chọn; phần còn lại ở nguyên và được nêu tên. Khi lúc đó chưa có
      // VI: file nào để chọn thì không ai bảo để lại, nên file của chính chat được mang theo.
      if (keep === 'leave' && same && seen && !seen.length) keep = 'take';
      const known = new Set(seen);
      const fresh = here && seen ? (await uncommitted(here)).map(({ path }) => path).filter((path) => !known.has(path)) : [];
      const own = here && keep !== 'leave' ? writtenBy(chats.recordsOf(chatId), here, from) : new Set<string>();
      const files = [...new Set([...chosen, ...fresh.filter((path) => own.has(path))])];
      const stayed = fresh.filter((path) => !own.has(path));
      const journal: Journal = { step: 'moving', chatId, from, to };
      if (files.length && keep !== 'leave') {
         if (!here) throw new Problem('Thư mục cũ không còn, nên không mang file nào theo được.', 'The old folder is gone, so no file can be taken along.');
         if (keep === 'commit') Object.assign(journal, { commit: await commitOnly(here, files, message?.trim() || 'Flowie chat'), root: here });
         else {
            if (!same) throw new Problem('Repo khác nên file không mang theo được.', 'This is another repository, so files cannot go along.');
            const { carry, misfits } = await plan(here, there, files);
            if (misfits.length) return { misfits };
            journal.carry = carry;
            this.note(journal);
            await carryOut(carry).catch((cause) => {
               if (cause instanceof Unfinished) this.wait(journal, cause);
               else this.drop(chatId);
               throw cause;
            });
         }
      }
      try {
         await this.place(chatId, to, here, there, { keep: files.length ? keep : 'leave', count: journal.carry?.files.length ?? (keep === 'commit' ? files.length : 0), files: journal.carry?.files.map(({ path }) => path) });
      } catch (cause) {
         await this.tidy(journal);
         throw cause;
      }
      if (left) chats.tell(chatId, `Nhánh mới ${made!.branch} được để nguyên, vì ${left[0]}. Commit có thêm trong lúc chờ, nếu có, không nằm trên nhánh đó.\nThe new branch ${made!.branch} was left as it is, because ${left[1]}. Commits made while the move waited, if any, are not on it.`);
      if (stayed.length) {
         const names = stayed.slice(0, 20).join(', ') + (stayed.length > 20 ? ` (+${stayed.length - 20})` : '');
         chats.tell(chatId, `Các file này có thêm sau lúc bấm chuyển và vẫn ở worktree cũ: ${names}\nThese files came after the move was asked for and stay in the old worktree: ${names}`);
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
      this.host.placed(chatId, to);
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
      // An app that was killed while it wrote one of these left its temporary file beside it. VI: App bị tắt giữa lúc ghi một file này thì để lại file tạm bên cạnh.
      for (const root of [carry.from, carry.to]) for (const { path } of carry.files) dropTemporaries(inside(root, path));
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
               : 'Lần chuyển chat này chưa xong, nên chat và mọi file đã về chỗ cũ. Tin đang chờ sẽ không tự gửi.\nThis chat’s move did not finish, so the chat and every file are back where they were. Messages that wait are not sent by themselves.'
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
      if (this.atWork(chatId)) throw new Problem('Agent đang làm dở. Hãy chờ hết lượt rồi hoàn tác.', 'The agent is working. Wait for the turn to end, then undo.');
      const journal = this.read(chatId);
      if (journal?.step !== 'done' || this.stateOf(chatId).worktreeId !== journal.to) throw new Problem('Không có gì để hoàn tác.', 'There is nothing to undo.');
      const { from, to, carry, commit, root } = journal;
      await chats.whileMoving(
         chatId,
         () => this.inLine([from, to], async () => {
            const [here, there] = [this.home(chatId), await this.host.placeFor(from)];
            if (commit && root) await undoLast(root, commit);
            const back: Journal = { ...journal, step: 'undoing' };
            let begun = false;
            let stuck: string[] = [];
            try {
               if (carry) stuck = await takeBack(carry, () => (this.note(back), (begun = true)));
               await this.place(chatId, from, here, there, { keep: 'leave', count: carry?.files.length ?? 0, files: carry?.files.map(({ path }) => path), back: true });
            } catch (cause) {
               // The files are back, or partly: the chat follows them before it goes on. VI: File đã về, hoặc về một phần: chat phải theo về rồi mới làm tiếp.
               if (begun) this.wait(back, cause);
               throw cause;
            }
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
            else if (one) {
               // Its chat waits from now on, also when it opens before this is done. VI: Từ giờ chat của nó chờ, kể cả khi được mở trước lúc xong.
               this.unfinished.set(one.chatId, { journal: one });
               void this.inLine([one.from, one.to], () => this.tidy(one)).catch(() => {});
            }
         } catch (cause) {
            console.error('[chat-move]', cause);
         }
      }
      return this.line.then(() => {});
   }
}
