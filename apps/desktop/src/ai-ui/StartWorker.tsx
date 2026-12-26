// "Give work to a worker" (DTD-2123): what to do, with which agent, model and effort, and where. It runs the same `worker.start` as
// the `flowie` command, as the chat or terminal it was asked from, so the worker reports there and the limits on depth and
// access are the same.
// VI: "Giao việc cho worker" (DTD-2123): việc cần làm, agent, model, effort nào, và làm ở đâu. Nó chạy đúng `worker.start` của lệnh
// VI: `flowie`, với tư cách chat hay terminal đã mở hộp thoại, nên worker báo về đó và giới hạn độ sâu cùng quyền vẫn như vậy.
import { X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { isCustom } from '../ai/custom-agent';
import { DESK, type AgentId, type ChatModel, type Tab } from '../ai/types';
import { api, RequestFailed } from './api';
import { effortLabel } from './chat/Composer';
import { MAC } from './keys';
import { AGENT_NAMES, allWorktrees, isGit, preferredAgent, useApp, useChats, useSay, useUsableAgents, worktreeById } from './store';
import { useTabTitle } from './Tile';
import { AgentLogo, Button, Dialog, IconButton } from './ui';
import { coordinatorOf } from './worker-tree';
import { refreshWorkers, useWorkers } from './workers';

const FIELD = 'h-9 w-full min-w-0 rounded-[9px] border border-border bg-background px-2.5 outline-none focus-visible:border-ring disabled:opacity-50';
// What was filled in and not started, by the tab it was for: Escape and a press outside keep it, Cancel does not.
// VI: Phần đã điền mà chưa giao, theo tab đã mở hộp thoại: Escape và bấm ra ngoài thì giữ, Huỷ thì bỏ.
const unsent = new Map<string, { task: string; agent: AgentId; model: string; effort: string; where: string }>();
const close = () => useWorkers.setState({ from: undefined });

export function StartWorker() {
   const from = useWorkers((state) => state.from);
   return (
      <Dialog open={!!from} onClose={close} width="w-[520px]">
         {from && <Form key={from.id} from={from} />}
      </Dialog>
   );
}

function Form({ from }: { from: Tab }) {
   const say = useSay();
   const title = useTabTitle(from);
   const own = useChats((chats) => (from.chatId ? chats[from.chatId]?.state.agent : undefined)) ?? from.launchAgent;
   const agents = useUsableAgents().filter(({ id, installed }) => installed && !isCustom(id));
   const [before] = useState(unsent.get(from.id));
   const [agent, setAgent] = useState<AgentId>(before?.agent ?? (own && !isCustom(own) ? own : preferredAgent()) ?? 'claude');
   const [models, setModels] = useState<ChatModel[]>([]);
   const [model, setModel] = useState(before?.model ?? '');
   const [effort, setEffort] = useState(before?.effort ?? '');
   // From the shared desk any project can be chosen; elsewhere it is the one this chat works in.
   // VI: Từ Bàn chung thì chọn được mọi dự án; ở nơi khác là dự án mà chat này đang làm.
   const here = worktreeById(from.worktreeId);
   const places = (here && from.worktreeId !== DESK ? [here] : allWorktrees().filter(({ isMainWorktree }) => isMainWorktree)).flatMap(({ id, displayName, name }) => {
      const called = displayName || name;
      return [
         ...(isGit(id) ? [{ value: `new:${id}`, label: say({ vi: `Worktree mới, tách từ ${called}`, en: `A new worktree of ${called}` }) }] : []),
         { value: `in:${id}`, label: here ? say({ vi: `Ngay trong ${called}`, en: `Here in ${called}` }) : say({ vi: `Trong ${called}`, en: `In ${called}` }) },
      ];
   });
   const [where, setWhere] = useState((places.some(({ value }) => value === before?.where) ? before?.where : places[0]?.value) ?? '');
   const [busy, setBusy] = useState(false);
   const [problem, setProblem] = useState('');
   const task = useRef<HTMLTextAreaElement>(null);
   useEffect(() => {
      let over = false;
      setModels([]);
      void api.bots.models(agent).then((all) => over || setModels(all.find((one) => one.agent === agent)?.models ?? []), () => {});
      return () => void (over = true);
   }, [agent]);
   const text = useRef(before?.task ?? '');
   const keep = () => void unsent.set(from.id, { task: text.current, agent, model, effort, where });
   useEffect(keep, [agent, model, effort, where]);
   const drop = () => {
      close();
      unsent.delete(from.id);
   };
   const listed = models.filter(({ value }) => value !== 'default');
   const efforts = models.find(({ value }) => value === (model || 'default'))?.efforts ?? models[0]?.efforts ?? [];
   const submit = async () => {
      const words = task.current!.value.trim();
      const coordinator = coordinatorOf(from, useApp.getState().ptyIdByTabId);
      if (busy) return;
      if (!words) return task.current!.focus();
      if (!coordinator) return setProblem(say({ vi: 'Terminal này chưa chạy.', en: 'This terminal is not running.' }));
      setBusy(true);
      setProblem('');
      const [, kind, place] = /^(new|in):(.+)$/.exec(where) ?? [];
      try {
         await api.asCoordinator('worker.start', { task: words, agent, ...(model && { model }), ...(effort && { effort }), ...(kind === 'new' ? { worktree: 'new-child', parent: place } : { worktree: place }) }, coordinator);
         refreshWorkers();
         drop();
      } catch (cause) {
         const { vi, en, detail } = cause instanceof RequestFailed ? cause.failure : { detail: String(cause) } as RequestFailed['failure'];
         setProblem((vi && say({ vi, en: en ?? vi })) || detail || '');
         setBusy(false);
      }
   };
   const field = (label: string, child: ReactNode) => (
      <label className="flex min-w-0 flex-col gap-1.5">
         {label}
         {child}
      </label>
   );
   return (
      <form
         data-start-worker
         className="flex flex-col gap-3.5"
         onSubmit={(event) => {
            event.preventDefault();
            void submit();
         }}
         onKeyDown={(event) => {
            if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey)) return;
            event.preventDefault();
            void submit();
         }}
      >
         <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
               <h2 className="m-0 text-lg font-semibold">{say({ vi: 'Giao việc cho worker', en: 'Give work to a worker' })}</h2>
               <p className="m-0 truncate text-[13px] text-muted-foreground">{from.contentType === 'terminal' && !from.launchAgent ? say({ vi: 'Kết quả hiện trong ô Workers của terminal này', en: 'The result shows in this terminal’s Workers tile' }) : say({ vi: `Báo lại cho ${title}`, en: `It reports to ${title}` })}</p>
            </div>
            <IconButton label={say({ vi: 'Đóng', en: 'Close' })} onClick={close}><X /></IconButton>
         </div>
         {field(
            say({ vi: 'Việc cần làm', en: 'What to do' }),
            <textarea ref={task} defaultValue={before?.task} onInput={(event) => ((text.current = event.currentTarget.value), keep())} autoFocus rows={5} placeholder={say({ vi: 'Kết quả cần có, file liên quan, cách kiểm tra. Worker chỉ biết những gì viết ở đây.', en: 'The result you want, the files, how to check it. The worker knows only what is written here.' })} className="min-h-28 w-full resize-y rounded-[9px] border border-border bg-background px-3 py-2 leading-[1.5] outline-none placeholder:text-muted-foreground focus-visible:border-ring" />
         )}
         <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {field(
               'Agent',
               <span className="relative">
                  <AgentLogo agent={agent} className="pointer-events-none absolute top-[11px] left-2.5 size-3.5" />
                  <select value={agent} onChange={(event) => (setAgent(event.target.value as AgentId), setModel(''), setEffort(''))} className={`${FIELD} pl-8`}>
                     {agents.map(({ id }) => <option key={id} value={id}>{AGENT_NAMES[id]}</option>)}
                  </select>
               </span>
            )}
            {field(
               'Model',
               <select value={model} disabled={!listed.length} onChange={(event) => (setModel(event.target.value), setEffort(''))} className={FIELD}>
                  <option value="">{say({ vi: 'Mặc định', en: 'Default' })}</option>
                  {listed.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
               </select>
            )}
            {field(
               'Effort',
               <select value={effort} disabled={!efforts.length} onChange={(event) => setEffort(event.target.value)} className={FIELD}>
                  <option value="">{say({ vi: 'Mặc định', en: 'Default' })}</option>
                  {efforts.map((one) => <option key={one} value={one}>{effortLabel(one)}</option>)}
               </select>
            )}
         </div>
         {field(
            say({ vi: 'Làm ở đâu', en: 'Where' }),
            <select value={where} disabled={!places.length} onChange={(event) => setWhere(event.target.value)} className={FIELD}>
               {places.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
            </select>
         )}
         {!places.length && <p className="m-0 text-[13px] text-muted-foreground">{say({ vi: 'Worker làm trong một dự án. Thêm dự án ở danh sách bên trái trước.', en: 'A worker works in a project. Add one in the list on the left first.' })}</p>}
         {problem && <p role="alert" className="m-0 text-[13px] text-destructive">{problem}</p>}
         <div className="flex items-center justify-end gap-2">
            <Button onClick={drop}>{say({ vi: 'Huỷ', en: 'Cancel' })}</Button>
            <Button primary type="submit" disabled={busy || !places.length}>
               {busy ? say({ vi: 'Đang mở worker…', en: 'Starting…' }) : say({ vi: 'Giao việc', en: 'Start worker' })}
               <span className="font-mono text-2xs opacity-60">{MAC ? '⌘↵' : 'Ctrl ↵'}</span>
            </Button>
         </div>
      </form>
   );
}
