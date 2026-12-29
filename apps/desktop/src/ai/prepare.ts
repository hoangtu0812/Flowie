// Gets a new worktree ready to work in (DTD-2275): copies the files the person named for the project from its main worktree,
// then runs the one command they gave. Both are typed in Flowie's window and kept on this computer; nothing here is read from
// the repository, which may come from someone else, and no `flowie` command reaches them.
// VI: Chuẩn bị worktree mới để làm việc được ngay (DTD-2275): chép các file người dùng đã nêu cho dự án từ worktree chính, rồi chạy
// VI: đúng một lệnh họ đã nhập. Cả hai được gõ trong cửa sổ Flowie và lưu trên máy này; không có gì ở đây được đọc từ kho mã, thứ có
// VI: thể đến từ người khác, và không lệnh `flowie` nào chạm tới chúng.
import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { copyFile, lstat, mkdir, readFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { pathOfPerson } from './agents';
import { copyInLinux, endMarked } from './disk';
import { Problem } from './git';
import { ownEnv } from './node-path';
import { stopTree } from './process-tree';
import type { Store } from './store';
import type { Prepared, Repo } from './types';
import { linuxOf, linuxPath } from './wsl';
import { inLinux, linuxEnv } from './wsl-program';

const WINDOWS = process.platform === 'win32';
const LIMIT_MS = Number(process.env.FLOWIE_PREPARE_MS) || 30 * 60_000;
// How much of what the command printed is kept, in memory only. VI: Giữ bao nhiêu phần lệnh đã in, chỉ trong bộ nhớ.
const KEPT = 64 * 1024;

type Words = { vi: string; en: string };
const OUTSIDE: Words = { vi: 'nằm ngoài dự án', en: 'is outside the project' };
const LINK: Words = { vi: 'đi qua một liên kết', en: 'goes through a link' };
const MISSING: Words = { vi: 'không có trong worktree chính', en: 'is not in the main worktree' };
const NO_FILE: Words = { vi: 'không phải một file', en: 'is not a file' };
const NO_FOLDER: Words = { vi: 'chỗ chép tới không phải thư mục', en: 'has no folder to go to' };

// The folders and the name of a path inside the project; undefined for one that could leave it. A part of only dots and spaces is
// refused too, as Windows may read it as "..".
// VI: Các thư mục và tên của một đường dẫn trong dự án; undefined khi nó có thể đi ra ngoài. Phần chỉ gồm dấu chấm và dấu cách cũng bị
// VI: từ chối, vì Windows có thể đọc nó thành "..".
export function stepsOf(file: string) {
   const path = WINDOWS ? file.replaceAll('\\', '/') : file;
   if (isAbsolute(path) || (WINDOWS && path.includes(':'))) return undefined;
   const steps = path.split('/').filter((step) => step && step !== '.');
   return steps.length && !steps.some((step) => /^[. ]+$/.test(step)) ? steps : undefined;
}

// What the person typed, as it is kept; a path that could leave the project is refused by name.
// VI: Những gì người dùng gõ, theo dạng được lưu; đường dẫn có thể đi ra ngoài dự án bị từ chối kèm tên.
export function checkedPrepare(files: string[], command: string): Repo['prepare'] {
   const named = [...new Set(files.map((file) => file.trim()).filter(Boolean))];
   const wrong = named.find((file) => !stepsOf(file));
   if (wrong) throw new Problem(`${wrong} ${OUTSIDE.vi}.`, `${wrong} ${OUTSIDE.en}.`);
   const line = command.trim();
   if (/[\r\n]/.test(line)) throw new Problem('Chỉ nhập một dòng lệnh.', 'Enter a single command line.');
   return named.length || line ? { files: named.map((file) => stepsOf(file)!.join('/')), command: line } : undefined;
}

const look = (path: string) =>
   lstat(path).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return undefined;
      throw error;
   });

// The file at the end of these steps, with no link on the way (a junction counts as one). VI: File ở cuối các bước này, không có liên kết nào trên đường (junction cũng tính).
async function fileAt(root: string, steps: string[]): Promise<{ path: string } | Words> {
   let path = root;
   let found: Awaited<ReturnType<typeof look>>;
   for (const step of steps) {
      path = join(path, step);
      found = await look(path);
      if (!found) return MISSING;
      if (found.isSymbolicLink()) return LINK;
   }
   return found?.isFile() ? { path } : NO_FILE;
}

// Copies each file to the same place in the new worktree and says which could not be, never what is in them. A file already there
// stays as it is. The branch may hold a link where a folder is expected, so the way there is checked as well.
// VI: Chép từng file tới đúng chỗ đó trong worktree mới và nói file nào không chép được, không bao giờ nói nội dung. File đã có thì để
// VI: nguyên. Nhánh có thể chứa liên kết ở chỗ đáng lẽ là thư mục, nên đường tới đó cũng được kiểm tra.
export async function copyFiles(from: string, to: string, files: string[]): Promise<Prepared['skipped']> {
   const skipped: Prepared['skipped'] = [];
   const copy = async (file: string): Promise<Words | undefined> => {
      const steps = stepsOf(file);
      if (!steps) return OUTSIDE;
      const source = await fileAt(from, steps);
      if (!('path' in source)) return source;
      let folder = to;
      for (const step of steps.slice(0, -1)) {
         folder = join(folder, step);
         const there = await look(folder);
         if (there?.isSymbolicLink()) return LINK;
         if (there && !there.isDirectory()) return NO_FOLDER;
         if (!there) await mkdir(folder);
      }
      const target = join(folder, steps.at(-1)!);
      if (linuxOf(to)) return void ((await look(target)) || (await copyInLinux(source.path, target)));
      await copyFile(source.path, target, constants.COPYFILE_EXCL).catch((error: NodeJS.ErrnoException) => {
         if (error.code !== 'EEXIST') throw error;
      });
   };
   for (const file of files) {
      const why = await copy(file).catch((error: NodeJS.ErrnoException) => ({ vi: `không chép được (${error.code})`, en: `could not be copied (${error.code})` }));
      if (why) skipped.push({ file, ...why });
   }
   return skipped;
}

// Of these files, the ones in the worktree that are still the same as in the main one: nothing is lost with them.
// VI: Trong các file này, những file trong worktree còn y hệt bản ở worktree chính: mất chúng thì không mất gì.
export async function unchangedCopies(main: string, worktree: string, files: string[] = []) {
   const same = await Promise.all(
      files.map(async (file) => {
         const steps = stepsOf(file) ?? [];
         const [one, other] = await Promise.all([fileAt(main, steps), fileAt(worktree, steps)]);
         return 'path' in one && 'path' in other && (await readFile(one.path)).equals(await readFile(other.path));
      })
   );
   return new Set(files.filter((_, at) => same[at]));
}

type Run = { child?: ChildProcess; end?: 'stopped' | 'late'; over: Promise<void> };
// What an agent is told of it: `why` in English, with the last of what the command printed. VI: Điều agent được biết: `why` bằng tiếng Anh, kèm phần cuối lệnh đã in.
export type Setup = { state: 'running' | 'done' | 'failed'; why?: string };
export const setupState = (prepared?: Prepared): Setup['state'] | undefined =>
   prepared && (prepared.state === 'running' || prepared.state === 'done' ? prepared.state : 'failed');

export class Preparations {
   private readonly runs = new Map<string, Run>();
   private readonly printed = new Map<string, string>();
   // Told after each change. VI: Được báo sau mỗi thay đổi.
   changed: (id: string, setup: Setup) => void = () => {};

   constructor(private readonly store: Store) {}

   private of = (id: string) => this.store.get().worktreeMeta[id]?.prepared;

   private set(id: string, prepared: Prepared) {
      this.store.update((state) => {
         state.worktreeMeta[id] = { ...state.worktreeMeta[id], prepared };
      });
      this.changed(id, { state: setupState(prepared)!, why: this.why(id, prepared) });
   }

   private why(id: string, { state, code }: Prepared) {
      if (state === 'running' || state === 'done') return undefined;
      const how = state === 'stopped' ? 'was stopped' : state === 'late' ? `was stopped after ${Math.round(LIMIT_MS / 60_000)} minutes` : code === undefined ? 'could not be started' : `failed (exit code ${code})`;
      const last = this.output(id).trimEnd().split('\n').slice(-15).join('\n').slice(-1500);
      return `The project's setup command for new worktrees ${how}.${last ? ` The last it printed:\n\n${last}` : ''}`;
   }

   // Copies the files, then starts the command and does not wait for it: the worktree is there either way.
   // VI: Chép file, rồi bắt đầu lệnh mà không chờ nó: đằng nào worktree cũng đã có.
   async start(id: string, repo: Repo, path: string, then?: Prepared['then']) {
      const { files, command } = repo.prepare!;
      const run: Run = { over: Promise.resolve() };
      this.runs.set(id, run);
      this.printed.set(id, '');
      const skipped = await copyFiles(repo.path, path, files);
      const startedAt = Date.now();
      if (!command) {
         this.runs.delete(id);
         return this.set(id, { state: 'done', command, skipped, startedAt, endedAt: startedAt, then });
      }
      this.set(id, { state: 'running', command, skipped, startedAt, then });
      run.over = this.exitOf(id, run, command, path).catch(() => undefined).then((code) => {
         this.runs.delete(id);
         const now = this.of(id);
         if (now) this.set(id, { ...now, state: run.end ?? (code === 0 ? 'done' : 'failed'), ...(typeof code === 'number' ? { code } : {}), endedAt: Date.now() });
      });
   }

   // Undefined when it could not be started, or was ended by a signal. VI: Undefined khi không khởi động được, hoặc bị tín hiệu kết thúc.
   private async exitOf(id: string, run: Run, command: string, cwd: string) {
      const PATH = await pathOfPerson();
      if (run.end) return undefined;
      const distro = linuxOf(cwd);
      // cmd.exe cannot start in a folder of WSL and would run the command in the folder of Windows itself. The shell there reads what
      // a terminal of the person reads, or tools such as nvm would be missing.
      // VI: cmd.exe không bắt đầu được ở thư mục trong WSL và sẽ chạy lệnh ngay trong thư mục của Windows. Shell ở đó đọc những gì
      // VI: terminal của người dùng đọc, nếu không sẽ thiếu các công cụ như nvm.
      const [program, args] = distro ? inLinux(distro, 'bash', ['-lc', 'exec bash -ic "$1"', 'bash', command], linuxPath(cwd)) : [command, []];
      const mark = randomUUID();
      const child = spawn(program, args, { cwd: distro ? undefined : cwd, shell: !distro, windowsHide: true, detached: !WINDOWS, env: distro ? linuxEnv(ownEnv(), { FLOWIE_SETUP: mark }) : { ...ownEnv(), PATH }, stdio: ['ignore', 'pipe', 'pipe'] });
      run.child = child;
      const add = (text: string) => this.printed.set(id, `${this.printed.get(id) ?? ''}${text}`.slice(-KEPT));
      for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', add);
      const timer = setTimeout(() => this.finish(run, 'late'), LIMIT_MS);
      const closed = new Promise((resolve) => child.once('close', resolve));
      const code = await new Promise<number | undefined>((resolve) => {
         child.once('exit', (code) => resolve(code ?? undefined));
         child.once('error', (error) => (add(error.message), resolve(undefined)));
      });
      clearTimeout(timer);
      if (distro && run.end) await endMarked(cwd, `FLOWIE_SETUP=${mark}`).catch((error) => console.error('[prepare]', error));
      // Its last words may still be on the way; a program it left running would hold the pipe for ever. VI: Những chữ cuối có thể còn đang tới; chương trình nó để chạy lại thì giữ pipe mãi.
      await Promise.race([closed, new Promise((resolve) => setTimeout(resolve, 500))]);
      return code;
   }

   private finish(run: Run, end: 'stopped' | 'late') {
      run.end ??= end;
      if (run.child) stopTree(run.child);
   }

   // Resolves once the command is over and that is written down. VI: Xong khi lệnh đã kết thúc và điều đó đã được ghi.
   async stop(id: string) {
      const run = this.runs.get(id);
      if (!run) return;
      this.finish(run, 'stopped');
      await run.over;
   }

   stopAll = () => Promise.all([...this.runs.keys()].map((id) => this.stop(id)));

   async again(id: string, repo: Repo, path: string) {
      const prepared = this.of(id);
      if (!prepared || !repo.prepare) throw new Problem('Dự án này không còn khai báo việc chuẩn bị.', 'This project no longer has anything set up for new worktrees.');
      if (!this.runs.has(id)) await this.start(id, repo, path, prepared.then);
   }

   output = (id: string) => stripVTControlCharacters(this.printed.get(id) ?? '').replace(/\r+\n/g, '\n').replace(/[^\n]*\r(?!$)/g, '');

   // The agent that waits, given out once. VI: Agent đang chờ, chỉ đưa ra một lần.
   takeAgent(id: string) {
      const then = this.of(id)?.then;
      if (then) this.store.update(({ worktreeMeta }) => void delete worktreeMeta[id]!.prepared!.then);
      return then;
   }

   // The person has read how it ended. VI: Người dùng đã đọc kết quả.
   close(id: string) {
      if (this.runs.has(id)) return;
      this.printed.delete(id);
      this.store.update(({ worktreeMeta }) => void delete worktreeMeta[id]?.prepared);
   }

   // As Flowie opens. A command that ran when it ended without stopping it, as in a crash, is over for Flowie; the others are said
   // again, for a daemon that was gone when they ended.
   // VI: Khi Flowie mở. Lệnh còn chạy lúc nó kết thúc mà chưa kịp dừng, như khi sập, thì với Flowie là đã xong; các lệnh khác được báo
   // VI: lại, cho daemon đã vắng mặt lúc chúng kết thúc.
   recover() {
      for (const [id, { prepared }] of Object.entries(this.store.get().worktreeMeta)) {
         if (prepared) this.set(id, prepared.state === 'running' ? { ...prepared, state: 'stopped', endedAt: Date.now() } : prepared);
      }
   }
}
