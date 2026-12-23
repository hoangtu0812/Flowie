// Settings › Orchestration, after Orca's page (DTD-1798): whether the orchestration guide reaches the agents, which
// agents can run it, the worker settings, and five cards that open a chat with a sample request to edit and send.
// The guide ships with Flowie, so there is nothing to install: Check again runs the very command an agent runs.
// VI: Settings › Điều phối, theo trang của Orca (DTD-1798): hướng dẫn điều phối có tới được agent không, agent nào chạy
// VI: được, các cài đặt worker, và năm thẻ mở chat với yêu cầu mẫu để sửa rồi gửi. Hướng dẫn đi kèm Flowie nên không có gì
// VI: phải cài: Kiểm tra lại chạy đúng lệnh mà agent chạy.
import { ArrowLeftRight, GitBranch, GitPullRequest, ListChecks, RefreshCw, Workflow, type LucideIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from './api';
import { CARD, FIELD, Heading, Row, ROW, Switch, withCode, type Words } from './settings-ui';
import { newChatTab, preferredAgent, setOrchestrationSettings, showProblem, useApp, useSay, worktreeById } from './store';
import { AgentLogo, Button, cn } from './ui';

export const ORCHESTRATION_TEXT = {
   skill: { vi: 'Kỹ năng điều phối', en: 'Orchestration skill' },
   skillAbout: {
      vi: 'Đi kèm Flowie, không phải cài. Agent đọc bằng `flowie skills get orchestration`.',
      en: 'Comes with Flowie, nothing to install. Agents read it with `flowie skills get orchestration`.',
   },
   ready: { vi: 'Sẵn sàng', en: 'Ready' },
   broken: { vi: 'Không chạy được', en: 'Does not run' },
   checking: { vi: 'Đang kiểm tra…', en: 'Checking…' },
   checkAgain: { vi: 'Kiểm tra lại', en: 'Check again' },
   coverage: { vi: 'Agent dùng được', en: 'Agent coverage' },
   coverageAbout: {
      vi: 'Claude Code và Codex tự biết kỹ năng này. Với agent khác, hãy nhắc tới `flowie skills get orchestration` trong yêu cầu.',
      en: 'Claude Code and Codex know this skill by themselves. With another agent, name `flowie skills get orchestration` in the request.',
   },
   can: { vi: 'Được', en: 'Ready' },
   cannot: { vi: 'Không chạy được', en: 'Does not run' },
   notInstalled: { vi: 'Chưa cài', en: 'Not installed' },
   letAgentsCoordinateWorkers: { vi: 'Cho agent điều phối worker', en: 'Let agents coordinate workers' },
   agentsUseFlowieWorktree: { vi: 'Agent dùng lệnh `flowie worktree create`, `flowie worker start` để tạo worktree con và giao việc cho agent khác.', en: 'Agents use `flowie worktree create`, `flowie worker start` to make child worktrees and hand work to other agents.' },
   workerNestingDepth: { vi: 'Số tầng worker lồng nhau', en: 'Worker nesting depth' },
   whetherWorkersMayHand: { vi: 'Ở mức 1, chỉ agent điều phối mở được worker.', en: 'At 1, only the coordinator can start workers.' },
   depth: { vi: 'Số tầng', en: 'Depth' },
   closeSettledWorkers: { vi: 'Tự đóng worker đã xong', en: 'Close settled workers' },
   closesAWorkerS: { vi: 'Đóng chat của worker 2 phút sau khi xong, trừ khi chọn Keep open. Có thêm việc thì đếm lại.', en: 'Closes a worker’s chat 2 minutes after it is done, unless it was started with Keep open. More work starts the count again.' },
   letTheCoordinatorAnswer: { vi: 'Cho agent điều phối duyệt quyền của worker', en: 'Let the coordinator answer its workers’ permission requests' },
   youStillSeeAllow: { vi: 'Bạn vẫn thấy Allow/Deny; ai trả lời trước thì tính. Cho phép cả phiên và duyệt kế hoạch luôn cần bạn.', en: 'You still see Allow/Deny; the first answer counts. Allowing for the session and approving a plan always need you.' },
   howTo: { vi: 'Cách dùng', en: 'How to use it' },
   howToAbout: { vi: 'Bấm một thẻ để mở chat với yêu cầu mẫu viết sẵn. Bạn sửa rồi mới gửi.', en: 'A card opens a chat with a sample request filled in. You edit it, then send it.' },
   noWorktree: { vi: 'Mở một worktree trong sidebar trước.', en: 'Open a worktree in the sidebar first.' },
   handOff: { vi: 'Bàn giao việc đang làm', en: 'Hand off an active task' },
   handOffAbout: { vi: 'Chuyển việc cho agent khác kèm đủ ngữ cảnh.', en: 'Move ownership to another agent with enough context to continue.' },
   handOver: { vi: 'Bàn giao sang worktree khác', en: 'Hand off to another worktree' },
   handOverAbout: { vi: 'Chuyển việc cho agent ở nhánh khác.', en: 'Move work to an agent in a different branch.' },
   phased: { vi: 'Làm theo từng giai đoạn', en: 'Run a phased workflow' },
   phasedAbout: { vi: 'Giai đoạn sau chỉ chạy khi giai đoạn trước xong.', en: 'Each phase starts only when the one before it is done.' },
   parallel: { vi: 'Chạy song song việc độc lập', en: 'Run independent work in parallel' },
   parallelAbout: { vi: 'Chia các việc không đụng nhau cho nhiều agent.', en: 'Split work that does not overlap across agents.' },
   split: { vi: 'Tách thay đổi lớn thành nhiều PR nhỏ', en: 'Split a large change into smaller PRs' },
   splitAbout: { vi: 'Mỗi agent một worktree để từng PR dễ review.', en: 'Each agent gets its own worktree, so every PR stays reviewable.' },
} satisfies Record<string, Words>;
const T = ORCHESTRATION_TEXT;

// The sample requests; […] is what the person fills in. They name the skill, so an agent that was not told of it
// finds it too. VI: Các yêu cầu mẫu; […] là chỗ người dùng điền. Chúng nêu tên kỹ năng, nên agent chưa được cho biết
// VI: cũng tìm ra.
const READ = {
   vi: 'Đọc `flowie skills get orchestration` rồi làm theo.',
   en: 'Read `flowie skills get orchestration` and follow it.',
};
const CARDS: { icon: LucideIcon; title: Words; about: Words; ask: Words }[] = [
   {
      icon: ArrowLeftRight,
      title: T.handOff,
      about: T.handOffAbout,
      ask: {
         vi: 'Bàn giao việc này cho một worker [Codex] trong worktree hiện tại: [việc đang làm, đã xong gì, còn gì]. Ghi đủ ngữ cảnh để worker làm tiếp, giữ chat của worker mở.',
         en: 'Hand this work to a [Codex] worker in the current worktree: [the task, what is done, what is left]. Give it enough context to continue, and keep its chat open.',
      },
   },
   {
      icon: ArrowLeftRight,
      title: T.handOver,
      about: T.handOverAbout,
      ask: {
         vi: 'Xem `flowie worktree list`, rồi giao việc này cho một worker trong worktree [tên worktree]: [việc cần làm]. Báo lại cho tôi khi worker xong.',
         en: 'Look at `flowie worktree list`, then give this work to a worker in the worktree [name]: [the task]. Tell me when it is done.',
      },
   },
   {
      icon: ListChecks,
      title: T.phased,
      about: T.phasedAbout,
      ask: {
         vi: 'Làm [mục tiêu] theo từng giai đoạn, mỗi giai đoạn một worker, giai đoạn sau chỉ bắt đầu khi giai đoạn trước xong: 1) [tìm hiểu] 2) [thực hiện] 3) [kiểm tra].',
         en: 'Do [the goal] in phases, one worker each, and start a phase only when the one before it is done: 1) [investigate] 2) [implement] 3) [verify].',
      },
   },
   {
      icon: GitBranch,
      title: T.parallel,
      about: T.parallelAbout,
      ask: {
         vi: 'Chạy song song các việc sau, mỗi việc một worker trong worktree con riêng: [việc A]; [việc B]. Các việc này không sửa chung file. Khi tất cả xong, tóm tắt kết quả cho tôi.',
         en: 'Run these in parallel, one worker each in its own child worktree: [task A]; [task B]. They do not touch the same files. When all are done, sum up the results for me.',
      },
   },
   {
      icon: GitPullRequest,
      title: T.split,
      about: T.splitAbout,
      ask: {
         vi: 'Tách thay đổi này thành nhiều PR nhỏ: [mô tả thay đổi]. Đề xuất cách tách và chờ tôi đồng ý, rồi giao mỗi phần cho một worker trong worktree con riêng.',
         en: 'Split this change into smaller PRs: [the change]. Propose the split and wait for my yes, then give each part to a worker in its own child worktree.',
      },
   },
];

export function OrchestrationSettings() {
   const say = useSay();
   const agents = useApp((state) => state.agents);
   const place = useApp((state) => worktreeById(state.activeWorktreeId));
   const current = useApp((state) => state.settings?.orchestration) ?? { enabled: true, depth: 2, autoClose: true, coordinatorApproves: false };
   const change = (value: Parameters<typeof setOrchestrationSettings>[0]) => void setOrchestrationSettings(value).catch(showProblem);
   // Whether `flowie skills get orchestration` runs; undefined while asking.
   // VI: `flowie skills get orchestration` có chạy được không; undefined khi đang hỏi.
   const [runs, setRuns] = useState<boolean>();
   const check = () => {
      setRuns(undefined);
      void api.agents.skillRuns().then(setRuns, () => setRuns(false));
   };
   useEffect(check, []);
   const again = () => {
      check();
      void api.agents.detect().then((found) => useApp.setState({ agents: found }), showProblem);
   };
   const open = (ask: Words) => {
      if (!place) return;
      newChatTab(place.id, { agent: preferredAgent(), draft: `${say(ask)}\n\n${say(READ)}` });
      useApp.setState({ view: 'workspace' });
   };
   return (
      <>
         <div className={CARD}>
            <Row
               icon={<Workflow className="size-[18px] shrink-0 text-muted-foreground" />}
               title={
                  <>
                     {say(T.skill)}{' '}
                     <span
                        data-skill={runs === undefined ? 'checking' : runs ? 'ready' : 'broken'}
                        className={cn('ml-1 rounded-full bg-foreground/8 px-2 py-0.5 text-2xs font-medium', runs ? 'text-added' : runs === false && 'text-destructive')}
                     >
                        {say(runs === undefined ? T.checking : runs ? T.ready : T.broken)}
                     </span>
                  </>
               }
               about={withCode(say(T.skillAbout))}
            >
               <Button className="h-7" disabled={runs === undefined} onClick={again}>
                  <RefreshCw className="size-3.5" />
                  {say(T.checkAgain)}
               </Button>
            </Row>
            <div className={cn(ROW, 'flex-col !items-stretch')}>
               <div>
                  <b>{say(T.coverage)}</b>
                  <div className="text-[12.5px] text-muted-foreground">{withCode(say(T.coverageAbout))}</div>
               </div>
               <div className="flex flex-wrap gap-1.5">
                  {agents.map(({ id, name, installed }) => (
                     <span key={id} data-coverage={id} className="inline-flex items-center gap-1.5 rounded-full border border-border px-2.5 py-0.5 text-xs">
                        <AgentLogo agent={id} className="size-[13px]" />
                        {name}
                        <span className={installed && runs ? 'text-added' : 'text-muted-foreground'}>
                           {say(!installed ? T.notInstalled : runs === undefined ? T.checking : runs ? T.can : T.cannot)}
                        </span>
                     </span>
                  ))}
               </div>
            </div>
            <Row title={say(T.letAgentsCoordinateWorkers)} about={withCode(say(T.agentsUseFlowieWorktree))}>
               <Switch on={current.enabled} label={say(T.letAgentsCoordinateWorkers)} onChange={(enabled) => change({ enabled })} />
            </Row>
            <Row title={say(T.workerNestingDepth)} about={say(T.whetherWorkersMayHand)}>
               <select aria-label={say(T.depth)} value={current.depth} onChange={(event) => change({ depth: Number(event.target.value) })} className={FIELD}>
                  {[1, 2, 3].map((depth) => (
                     <option key={depth} value={depth}>
                        {depth}
                     </option>
                  ))}
               </select>
            </Row>
            <Row title={say(T.closeSettledWorkers)} about={say(T.closesAWorkerS)}>
               <Switch on={current.autoClose} label={say(T.closeSettledWorkers)} onChange={(autoClose) => change({ autoClose })} />
            </Row>
            <Row title={say(T.letTheCoordinatorAnswer)} about={say(T.youStillSeeAllow)}>
               <Switch on={current.coordinatorApproves} label={say(T.letTheCoordinatorAnswer)} onChange={(coordinatorApproves) => change({ coordinatorApproves })} />
            </Row>
         </div>
         <Heading title={say(T.howTo)} about={say(place ? T.howToAbout : T.noWorktree)} />
         <div className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-2.5">
            {CARDS.map(({ icon: Icon, title, about, ask }) => (
               <button
                  key={title.en}
                  type="button"
                  disabled={!place}
                  data-how-to
                  onClick={() => open(ask)}
                  className="flex gap-2.5 rounded-[10px] border border-border p-3 text-left hover:bg-foreground/5 disabled:opacity-50 last:odd:col-span-full"
               >
                  <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                  <span>
                     <b>{say(title)}</b>
                     <span className="block text-[12.5px] text-muted-foreground">{say(about)}</span>
                  </span>
               </button>
            ))}
         </div>
      </>
   );
}
