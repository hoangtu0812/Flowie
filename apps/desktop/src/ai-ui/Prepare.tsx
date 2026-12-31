// Getting new worktrees ready (../ai/prepare.ts): what a project's worktrees get, given in a dialog, and the bar over a desk's shelf
// that says how it went in that worktree.
// VI: Chuẩn bị worktree mới (../ai/prepare.ts): worktree của dự án được chuẩn bị gì, khai trong một hộp thoại, và thanh nằm trên khay của
// VI: bàn cho biết việc đó tới đâu ở worktree ấy.
import { useEffect, useRef, useState } from 'react';
import type { Prepared, Repo } from '../ai/types';
import { api } from './api';
import { labelOf } from './branch-label';
import { reasonOf } from './CodeView';
import { projectsOf } from './project-desks';
import { agentWord, allWorktrees, openAgent, refresh, showProblem, useApp, useSay } from './store';
import { took } from './chat/activity';
import { Button, Dialog, StatusGlyph, useSteady, useTicking } from './ui';

export function PrepareProject() {
   const id = useApp((state) => state.preparing);
   const repo = useApp((state) => state.listings.find((one) => one.repo.id === id)?.repo);
   return repo ? <Setup key={repo.id} repo={repo} /> : null;
}

function Setup({ repo }: { repo: Repo }) {
   const say = useSay();
   const [files, setFiles] = useState(repo.prepare?.files.join('\n') ?? '');
   const [command, setCommand] = useState(repo.prepare?.command ?? '');
   const [busy, setBusy] = useState(false);
   const [problem, setProblem] = useState('');
   const close = () => useApp.setState({ preparing: undefined });
   const save = async () => {
      if (busy) return;
      setBusy(true);
      try {
         await api.repos.prepare(repo.id, files.split('\n'), command);
         await refresh();
         close();
      } catch (cause) {
         setProblem(reasonOf(cause));
         setBusy(false);
      }
   };
   const field = 'rounded-md border border-border bg-transparent px-3 font-mono text-[13px] outline-none focus:border-ring';
   return (
      <Dialog open onClose={close} width="w-[480px]">
         <form
            className="contents"
            onSubmit={(event) => {
               event.preventDefault();
               void save();
            }}
         >
            <h2 className="m-0 text-lg font-semibold">{say({ vi: 'Chuẩn bị worktree mới', en: 'Set up new worktrees' })}</h2>
            <p className="m-0 text-muted-foreground">
               {say({
                  vi: `Áp dụng cho mọi worktree tạo sau này của ${repo.displayName}, kể cả cho worker và từ điện thoại. Để trống cả hai là tắt.`,
                  en: `Applies to every worktree made from now on in ${repo.displayName}, for workers and from the phone too. Leave both empty to turn it off.`,
               })}
            </p>
            <label className="flex flex-col gap-1.5 text-[13px]">
               {say({ vi: 'File chép từ worktree chính, mỗi dòng một file', en: 'Files to copy from the main worktree, one per line' })}
               <textarea autoFocus rows={4} spellCheck={false} value={files} onChange={(event) => setFiles(event.target.value)} placeholder=".env" className={`resize-none py-2 ${field}`} />
            </label>
            <label className="flex flex-col gap-1.5 text-[13px]">
               {say({ vi: 'Lệnh chạy sau khi chép xong', en: 'Command to run after that' })}
               <input spellCheck={false} value={command} onChange={(event) => setCommand(event.target.value)} placeholder="pnpm install" className={`h-9 ${field}`} />
            </label>
            <p className="m-0 text-xs text-muted-foreground">
               {say({
                  vi: 'File đã có thì được giữ nguyên. Lệnh chạy bằng quyền của bạn trong worktree mới. Cài đặt này chỉ lưu trên máy này.',
                  en: 'A file already there is left as it is. The command runs as you, in the new worktree. This is kept on this computer only.',
               })}
            </p>
            {problem && <p role="alert" className="m-0 text-[13px] text-destructive">{problem}</p>}
            <div className="flex justify-end gap-2">
               <Button onClick={close}>{say({ vi: 'Huỷ', en: 'Cancel' })}</Button>
               <Button primary type="submit" disabled={busy}>{say({ vi: 'Lưu', en: 'Save' })}</Button>
            </div>
         </form>
      </Dialog>
   );
}

const openHeld = async (id: string) => {
   const then = await api.worktrees.prepareAgent(id);
   if (then) await openAgent(id, then);
};

// Opens the agents whose worktree is ready; each is handed out once, however often this runs. VI: Mở các agent mà worktree đã sẵn sàng; mỗi agent chỉ được đưa ra một lần, dù việc này chạy bao nhiêu lần.
export function startPrepared() {
   for (const { id, prepared } of allWorktrees()) if (prepared?.state === 'done' && prepared.then) void openHeld(id).then(refresh, showProblem);
}

// Every worktree of the project the desk belongs to that has something to say. VI: Mọi worktree của dự án có bàn này mà đang có điều cần nói.
export function PrepareBar({ worktreeId }: { worktreeId: string }) {
   const listings = useApp((state) => state.listings);
   const said = (projectsOf(listings).find(({ id }) => id === worktreeId)?.repos ?? []).flatMap(({ worktrees }) => worktrees).filter(({ prepared }) => prepared && (prepared.state !== 'done' || prepared.skipped.length));
   return said.map(({ id, prepared }) => <Bar key={id} worktreeId={id} prepared={prepared!} />);
}

function Bar({ worktreeId, prepared }: { worktreeId: string; prepared: Prepared }) {
   const say = useSay();
   const [open, setOpen] = useState(false);
   const { state, code, command, skipped, startedAt, then } = prepared;
   const running = state === 'running';
   const label = useApp((state) => labelOf(state.listings, worktreeId));
   useTicking(running);
   const act = (what: Promise<unknown>) => void what.then(refresh, showProblem);
   const agent = then && agentWord(then.agent);
   const words = {
      running: { vi: 'Đang chuẩn bị worktree', en: 'Setting up the worktree' },
      done: { vi: 'Đã chuẩn bị xong worktree', en: 'The worktree is set up' },
      failed: code === undefined ? { vi: 'Không chạy được lệnh chuẩn bị', en: 'The setup command could not run' } : { vi: `Lệnh chuẩn bị lỗi (mã ${code})`, en: `The setup command failed (code ${code})` },
      stopped: { vi: 'Lệnh chuẩn bị đã bị dừng', en: 'The setup command was stopped' },
      late: { vi: 'Lệnh chuẩn bị chạy quá lâu nên đã bị dừng', en: 'The setup command took too long and was stopped' },
   }[state];
   return (
      <section data-prepare={state} aria-label={say({ vi: 'Chuẩn bị worktree', en: 'Worktree setup' })} className="mt-2 flex shrink-0 flex-col gap-1.5 rounded-[9px] border border-border bg-background px-2.5 py-1.5 text-[13px]">
         <div className="flex flex-wrap items-center gap-2">
            <StatusGlyph state={running ? 'working' : state === 'done' ? 'done' : 'failed'} />
            <span role="status" className="shrink-0">{say(words)}</span>
            {label && <span className="min-w-0 shrink truncate text-xs text-muted-foreground">{label.text}</span>}
            {command && <code className="min-w-0 truncate text-xs text-muted-foreground" title={command}>{command}</code>}
            {running && <span className="shrink-0 text-2xs text-muted-foreground tabular-nums">{took(Date.now() - startedAt)}</span>}
            <span className="flex-1" />
            {then && <Button className="h-7!" onClick={() => act(openHeld(worktreeId))}>{say({ vi: `Mở ${agent} luôn`, en: `Open ${agent} now` })}</Button>}
            {command && state !== 'done' && <Button className="h-7!" onClick={() => setOpen(!open)}>{open ? say({ vi: 'Ẩn kết quả', en: 'Hide output' }) : say({ vi: 'Xem kết quả', en: 'Show output' })}</Button>}
            {running && <Button className="h-7!" onClick={() => act(api.worktrees.prepareStop(worktreeId))}>{say({ vi: 'Dừng', en: 'Stop' })}</Button>}
            {!running && state !== 'done' && <Button primary className="h-7!" onClick={() => act(api.worktrees.prepareAgain(worktreeId))}>{say({ vi: 'Chạy lại', en: 'Run again' })}</Button>}
            {/* Closing would lose what the waiting agent was asked. VI: Đóng lại sẽ làm mất yêu cầu của agent đang chờ. */}
            {!running && !then && <Button className="h-7!" onClick={() => act(api.worktrees.prepareClose(worktreeId))}>{say({ vi: 'Đóng', en: 'Close' })}</Button>}
         </div>
         {!!skipped.length && (
            <ul className="m-0 flex max-h-24 list-none flex-col gap-0.5 overflow-auto p-0 text-xs text-muted-foreground">
               {skipped.map((one) => <li key={one.file}>{say({ vi: `Chưa chép ${one.file}: ${one.vi}`, en: `Not copied, ${one.file}: ${one.en}` })}</li>)}
            </ul>
         )}
         {open && <Output worktreeId={worktreeId} running={running} />}
      </section>
   );
}

// What the command printed last; read again every second while it runs, and kept at its end unless the person scrolled up.
// VI: Những gì lệnh in gần nhất; đọc lại mỗi giây khi nó đang chạy, và giữ ở cuối trừ khi người dùng đã cuộn lên.
function Output({ worktreeId, running }: { worktreeId: string; running: boolean }) {
   const say = useSay();
   const [text, setText] = useSteady<string | undefined>(undefined);
   const box = useRef<HTMLPreElement>(null);
   const atEnd = useRef(true);
   useEffect(() => {
      const read = () => void api.worktrees.prepareOutput(worktreeId).then(setText, () => {});
      read();
      if (!running) return;
      const timer = setInterval(read, 1000);
      return () => clearInterval(timer);
   }, [worktreeId, running]);
   useEffect(() => {
      if (atEnd.current) box.current?.scrollTo({ top: box.current.scrollHeight });
   }, [text]);
   return (
      <pre
         ref={box}
         tabIndex={0}
         aria-label={say({ vi: 'Kết quả lệnh chuẩn bị', en: 'Setup output' })}
         onScroll={({ currentTarget: { scrollTop, clientHeight, scrollHeight } }) => (atEnd.current = scrollHeight - scrollTop - clientHeight < 8)}
         className="m-0 max-h-48 overflow-auto rounded-md bg-foreground/4 p-2 font-mono text-xs whitespace-pre-wrap"
      >
         {text || (text === undefined ? '' : say({ vi: 'Chưa có gì được in ra.', en: 'Nothing printed yet.' }))}
      </pre>
   );
}
