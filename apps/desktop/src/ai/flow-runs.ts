// The runs of a flow (DTD-2281), kept in the session daemon: which step may start, how often work goes back, and where the person
// must say yes. The lead (a chat) writes the briefs and starts the workers with the `flowie` command; every rule is held here, not in
// what the lead is told. An approval comes only through `answer`, which the daemon gives to the app and to paired phones and never
// to the `flowie` command (daemon.ts).
// VI: Các lần chạy của một quy trình (DTD-2281), giữ trong daemon phiên: bước nào được bắt đầu, việc quay lại bao nhiêu lần, và chỗ nào
// VI: người dùng phải đồng ý. Trưởng nhóm (một chat) viết đề bài và mở worker bằng lệnh `flowie`; mọi quy tắc giữ ở đây, không nằm
// VI: trong lời dặn trưởng nhóm. Lần duyệt chỉ đi qua `answer`, thứ daemon đưa cho app và điện thoại đã ghép, không bao giờ cho lệnh
// VI: `flowie` (daemon.ts).
import { randomUUID } from 'node:crypto';
import { copyFileSync, existsSync, readFileSync } from 'node:fs';
import { ACCESS, after, before, changes, checkFlow, checks, deploying, find, from, gatesFor, into, KINDS, MERGE, nameOf, onCommit, withMerge, type Flow, type FlowStep, type StepAccess, type StepKind, type Words } from './flow';
import { plain } from './flow-ask';
import { hashOf } from './flow-hash';
import type { Changed, NewEntry } from './flow-log';
import { accessFor, needsChoice, roleOf, type Agreed, type Commands, type Consent, type NewLine, oneLine, type PmSide, type Here, type Pull, type Team, UNHOSTED } from './flow-plan';
import { Problem, type GitWork } from './git';
import { changedFiles } from './history';
import type { Hosting, Landed, Landing } from './hosting';
import { sealHolds, sealOf } from './sealed';
import type { AgentId, ChatPermissionMode } from './types';
import { writeWhole } from './whole-file';

export type StepState = 'idle' | 'run' | 'ask' | 'done' | 'fail' | 'skip' | 'limit';
export type Ask = {
   id: string;
   at: number;
   step: string;
   // A gate of the flow; a step that needs a yes of its own; out of rounds; an agent out of its usage; a step the app that leads cannot get on with.
   // VI: Chốt của quy trình; bước cần được đồng ý riêng; hết số vòng; agent hết hạn mức; bước mà app đang dẫn không đi tiếp được.
   why: 'gate' | 'start' | 'rounds' | 'limit' | 'stuck';
   commit?: string;
   // A yes lets a deploy go. VI: Đồng ý là cho deploy đi.
   deploy?: boolean;
   // What the bots of that deploy were told; only in a view, so a card asked by an older version has it too. VI: Những gì đã giao cho bot deploy; chỉ có trong view, nên thẻ do bản cũ hỏi cũng có.
   brief?: string;
   title: Words;
   text: Words;
   // The branch it goes into. Only the window merges, with `pm.merge`; `options` has no such answer. VI: Nhánh sẽ nhận nó. Chỉ cửa sổ gộp được, bằng `pm.merge`; `options` không có câu trả lời đó.
   // `plus` and `minus`: lines. VI: `plus` và `minus`: số dòng.
   merge?: { into: string; plus?: number; minus?: number };
   // What Flowie checked itself, apart from `said`, the words of agents. VI: Điều Flowie tự kiểm, tách khỏi `said` là lời của agent.
   // `tech`: of use to someone who reads code, so the card keeps it folded. VI: `tech`: hữu ích cho người đọc được code, nên thẻ gấp nó lại.
   facts: { ok: boolean; words: Words; tech?: true }[];
   said?: string;
   // Nobody has to answer: the step goes on by itself then, and an answer only changes that. VI: Không ai phải trả lời: tới lúc đó bước tự đi tiếp, và câu trả lời chỉ để đổi điều đó.
   until?: number;
   options: { id: string; label: Words; main?: boolean }[];
};
type StepRun = {
   state: StepState;
   workerId?: string;
   // The commit of the run when the step began and when it ended, and the last one of its own worktree.
   // VI: Commit của lần chạy khi bước bắt đầu và khi kết thúc, và commit cuối trong worktree riêng của nó.
   from?: string;
   commit?: string;
   tip?: string;
   mark?: string;
   verdict?: 'pass' | 'fail';
   summary?: string;
   // What the lead asked of it this time, and the files it changed. VI: Trưởng nhóm đã giao gì cho nó lần này, và các file nó đã đổi.
   brief?: string;
   changed?: Changed;
   // Since when it waits for the deploy of another run. VI: Nó chờ lần deploy của lần chạy khác từ lúc nào.
   held?: number;
   note?: Words;
   startedAt?: number;
   endedAt?: number;
   resetsAt?: number;
   resumeAt?: number;
   // How often it was called since its usage is back. VI: Số lần đã gọi nó từ khi có lại hạn mức.
   calls?: number;
   // Another agent took over after a usage limit. VI: Agent khác làm thay sau khi hết hạn mức.
   agent?: AgentId;
   // The lead judged the condition of its line met. VI: Trưởng nhóm xét điều kiện của dây tới nó là đúng.
   open?: boolean;
   // The branch its worker works on, for a step that Flowie commits. VI: Nhánh mà worker của nó làm việc, cho bước do Flowie commit.
   branch?: string;
   // It said it was done, but its work is not committed until the person has seen to something. VI: Nó đã báo xong, nhưng phần việc chưa commit được cho tới khi người dùng xử lý một điều.
   report?: { summary: string; verdict?: 'pass' | 'fail' };
   // Told once that its turn ended without a report. VI: Đã được nhắc một lần rằng lượt của nó kết thúc mà chưa báo gì.
   reminded?: boolean;
   // What its bot asked the PM and nobody answered yet. `called`: the PM was called once more about it; `passed`: it went to the person. Both are on disk before
   // anything is said, so a restart of Flowie in between repeats neither. VI: Điều bot của nó đã hỏi PM mà chưa ai trả lời. `called`: đã gọi PM thêm một lần; `passed`:
   // VI: đã chuyển cho người dùng. Cả hai được ghi xuống đĩa trước khi nói gì, nên Flowie khởi động lại giữa chừng cũng không lặp lại.
   // `card`: the answers the PM gave the person to press; it goes with the question. One without answers is the bot's own question, as the PM cannot run.
   // `said`: what the person pressed, until the PM has passed it on. VI: `card`: các câu trả lời PM đưa cho người dùng bấm; câu hỏi hết thì nó hết. Thẻ không có câu
   // VI: trả lời nào là câu hỏi của chính bot, vì PM không chạy được. `said`: câu người dùng đã bấm, giữ tới khi PM chuyển đi.
   question?: { id: string; text: string; at?: number; called?: true; passed?: true; card?: { id: string; options: string[] }; said?: string };
};
// `by` is for a person to read; two phones may have the same name, so `device` says which one. VI: `by` để người đọc; hai điện thoại có thể trùng tên, nên `device` cho biết đúng máy nào.
// `deploy`: it let a deploy go that has not begun yet. VI: `deploy`: nó đã cho một lần deploy đi mà lần đó chưa bắt đầu.
type Grant = { step: string; ask: string; commit?: string; option: string; label?: Words; words?: string; deploy?: boolean; by: string; device?: string; at: number };
// A phone that answers, and whether it is still one the person has paired. VI: Điện thoại đang trả lời, và nó còn nằm trong số máy người dùng đã ghép không.
export type Answering = { id: string; name: string; paired(): boolean; mayDeploy(): boolean };
type Run = {
   id: string;
   rev: number;
   flow: Flow;
   task: { identifier?: string; title: string };
   lead: string;
   // The agent of the lead's chat. VI: Agent của chat trưởng nhóm.
   agent?: AgentId;
   worktreeId: string;
   // The desk whose room shows it, when that is not its own worktree, and the entry of that room's queue it came from (flow-rooms.ts).
   // VI: Bàn có phòng hiện nó, khi đó không phải worktree của chính nó, và mục trong hàng chờ của phòng mà nó được mở từ đó (flow-rooms.ts).
   desk?: string;
   queued?: string;
   base: string;
   branch?: string;
   steps: Record<string, StepRun>;
   // How often each "not good enough" line sent work back, and the rounds the person added. VI: Mỗi dây “chưa đạt” đã trả việc bao nhiêu lần, và số vòng người dùng cho thêm.
   returns: Record<string, number>;
   extra: Record<string, number>;
   back?: { links: string[]; to: string[]; others: string[] };
   asks: Ask[];
   grants: Grant[];
   // Words of the person for bots that have not begun, till the brief takes them along. VI: Lời người dùng gửi các bot chưa bắt đầu, giữ tới khi đề bài mang theo.
   told?: Told[];
   led?: Led;
   startedAt: number;
   endedAt?: number;
   stopped?: Words;
};
// `by`: the PM passed the words on; without it the person wrote them. VI: `by`: PM chuyển lời này; không có thì chính người dùng viết.
export type Told = { id: string; step: string; text: string; by?: 'pm' };
// A run that Flowie itself leads (DTD-2427), as the person agreed to a plan of the PM. A run without it has a chat for its lead, as before.
// VI: Lần chạy do chính Flowie dẫn (DTD-2427), vì người dùng đã đồng ý một kế hoạch của PM. Không có phần này thì lần chạy có một chat làm trưởng nhóm, như trước.
type Led = {
   consent: Consent;
   goal: string;
   mind?: string[];
   // By step: what the PM asks of it, and the access the person agreed to. VI: Theo từng bước: PM giao gì cho nó, và mức quyền người dùng đã đồng ý.
   briefs: Record<string, string>;
   access: Record<string, StepAccess>;
   // What a step has to know beside its brief until it is done, and how often it stopped without a result since its last round.
   // VI: Những gì một bước phải biết ngoài đề bài cho tới khi xong, và số lần nó dừng mà không có kết quả kể từ vòng gần nhất.
   notes: Record<string, string>;
   tries: Record<string, number>;
   // By step: how often it waited for the network, and until when the last time. VI: Theo từng bước: đã chờ mạng bao nhiêu lần, và lần cuối chờ tới lúc nào.
   waits?: Record<string, { n: number; at: number }>;
   // Steps whose result the others are not to follow, and the one that waits for the person to say what must change.
   // VI: Các bước mà bước khác không làm theo kết quả, và bước đang đợi người dùng nói cần sửa gì.
   left?: string[];
   words?: string;
   // Stopped for a while by the person, or to make room for another job. VI: Tạm dừng bởi người dùng, hoặc để nhường chỗ cho việc khác.
   paused?: 'person' | 'room';
   merge?: Merge;
   // The project is on neither GitHub nor Azure DevOps, so the job ends with its branch. VI: Dự án không nằm trên GitHub hay Azure DevOps, nên việc dừng ở nhánh của nó.
   unhosted?: true;
   // Where the person merged it on this computer, afterwards. VI: Người dùng đã gộp nó vào đâu trên máy này, sau khi việc xong.
   here?: Here['done'];
   // The commit whose merge here met a conflict, and in which files. VI: Commit mà lần gộp tại đây gặp xung đột, và ở những file nào.
   clash?: { commit: string; files: string[] };
   // The jobs the PM was told it would conflict with. VI: Các việc mà PM đã được báo là sẽ xung đột với nó.
   met?: string[];
};
// How the change of a job gets into the main branch (DTD-2430). VI: Thay đổi của một việc vào nhánh chính thế nào (DTD-2430).
type Merge = {
   into: string;
   // The main branch when it was last looked at. VI: Nhánh chính ở lần xem gần nhất.
   tip?: string;
   // The commit that was looked at and may be asked about. VI: Commit đã được xem và có thể đem ra hỏi.
   ready?: string;
   // Whether git could say if it conflicts. VI: Git có trả lời được là có xung đột không.
   known?: boolean;
   // Another job was merged since, so the main branch is brought in and everything is checked again. VI: Từ đó đã có việc khác được gộp, nên nhánh chính được đưa vào và mọi thứ được kiểm lại.
   behind?: true;
   // The commit the person pressed Merge for, until it is in. VI: Commit mà người dùng đã bấm Gộp, cho tới khi vào xong.
   commit?: string;
   since?: number;
   // When the service was seen to have the order and still keep it open. VI: Lúc thấy dịch vụ đã nhận lệnh mà vẫn để mở.
   asked?: number;
   failed?: Words;
   pull?: Pull;
};
// What the window and the phone show of a run. VI: Những gì cửa sổ và điện thoại hiện về một lần chạy.
export type RunView = {
   id: string;
   rev: number;
   flow: { name: string };
   task: Run['task'];
   worktreeId: string;
   desk: string;
   // A step failed and nothing goes on until the lead or the person does something. VI: Một bước bị lỗi và không gì đi tiếp cho tới khi trưởng nhóm hoặc người dùng làm gì đó.
   broken?: true;
   branch?: string;
   lead: string;
   agent?: AgentId;
   state: 'run' | 'ask' | 'done' | 'stopped';
   round: number;
   commit?: string;
   startedAt: number;
   endedAt?: number;
   note?: Words;
   steps: { id: string; kind: StepKind; name: Words; icon: string; agent?: AgentId; model?: string; access: StepAccess; what: string; state: StepState; note?: Words; startedAt?: number; endedAt?: number; workerId?: string; chatId?: string; worktreeId?: string; optional?: boolean; quiet?: number; question?: { id: string; text: string; card?: string } }[];
   // `active`: work it sent back is being put right, by `to` when that is not the step it leads to. VI: `active`: phần việc nó trả lại đang được sửa, bởi `to` khi đó không phải bước nó chỉ tới.
   links: { id: string; a: string; b: string; kind: 'ok' | 'fail' | 'if'; rounds?: number; round?: number; text?: string; active?: boolean; to?: string }[];
   asks: Ask[];
   told?: Told[];
   // Flowie leads it; `rests`: nothing works, and it waits for the person or for the deploy of another job, so it takes no place; `broken` is not used then, its question says it.
   // VI: Flowie dẫn nó; `rests`: không gì đang chạy, và nó chờ người dùng hoặc chờ việc khác deploy xong, nên không chiếm chỗ; khi đó không dùng `broken`, câu hỏi của nó đã nói.
   led?: true;
   paused?: 'person' | 'room';
   rests?: true;
   pull?: Pull;
   here?: Here;
   overlaps?: { job: string; task: Run['task']; files: string[] }[];
   // The last round before the person is asked; what they agreed to. VI: Vòng cuối trước khi hỏi người dùng; điều họ đã đồng ý.
   rounds: number;
   goal?: string;
   mind?: string[];
};
type FlowWorker = { id: string; chatId: string; worktreeId: string; agent: AgentId; model?: string; status: string; active?: number };
export interface FlowHost {
   git(folder: string, ...args: string[]): Promise<string>;
   folderOf(worktreeId: string): string;
   worker(id: string): FlowWorker | undefined;
   stop(workerId: string): void;
   // Ends only its turn, as Stop in its chat does; the chat stays open. VI: Chỉ kết thúc lượt của nó, như nút Dừng trong chat; chat vẫn mở.
   interrupt(workerId: string): void;
   // The command a worker runs at this moment, when the app knows of one. VI: Lệnh mà worker đang chạy ngay lúc này, khi app biết có.
   running?(workerId: string): Running | undefined;
   // Words from Flowie to the lead, or to a step's worker, as its next turn. VI: Lời của Flowie tới trưởng nhóm, hoặc tới worker của một bước, thành lượt kế tiếp của nó.
   tellLead(chatId: string, text: string, more?: string): void;
   tellWorker(workerId: string, text: string): void;
   // When the agent's usage starts afresh, if known. VI: Khi nào hạn mức của agent làm mới, nếu biết.
   resets?(agent: AgentId): Promise<number | undefined> | number | undefined;
   changed(): void;
   // What just happened in a run, for its log. VI: Điều vừa xảy ra trong một lần chạy, cho nhật ký của nó.
   log?(runId: string, entries: NewEntry[]): void;
   /* For runs that Flowie leads. VI: Cho các lần chạy do Flowie dẫn. */
   // Whether the app is there, which makes the worktrees and opens the sessions. VI: App có đang mở không, nơi tạo worktree và mở phiên.
   window?(): boolean;
   // Starts the worker of a step, with its brief. VI: Mở worker của một bước, kèm đề bài.
   open?(prepared: Prepared, brief: string, lead: string): Promise<void>;
   // Words to a worker that was cut off, with its task once more. VI: Lời tới một worker vừa bị cắt ngang, kèm lại việc của nó.
   goOn?(workerId: string, text: string, restarted?: boolean): void;
   // Takes back the messages this worker has not read yet, or only those whose text is in `only`, so they start no turn later. Gives back those Flowie wrote.
   // VI: Rút lại các tin mà worker này chưa đọc, hoặc chỉ những tin có chữ nằm trong `only`, để chúng không mở lượt nào về sau. Trả về những tin do Flowie viết.
   withdraw?(workerId: string, only?: readonly string[]): string[];
   // A commit or a merge with the hooks of the project, for a limited time (`gitWork`). VI: Một commit hoặc merge kèm hook của dự án, trong thời gian có hạn (`gitWork`).
   work?(folder: string, ...args: string[]): Promise<GitWork>;
   // Whether a file's name says it may hold secrets. VI: Tên file có cho thấy nó chứa bí mật không.
   secret?(path: string): boolean;
   // True when its turn at work goes on with what it had, as the agent takes its access only with a turn. VI: True khi lượt đang chạy vẫn giữ quyền cũ, vì agent chỉ nhận quyền lúc mở lượt.
   lower?(workerId: string, mode: ChatPermissionMode): Promise<boolean> | void;
   // What the person set for a bot in the Team panel, and how they let commands run in this project. VI: Những gì người dùng đặt cho một bot ở bảng Đội, và cách họ cho chạy lệnh trong dự án này.
   team?(desk: string): { team: Team; commands?: Commands };
   note?(desk: string, line: NewLine): void;
   wake?: PmSide['wake'];
   // Whether the PM of this desk has nothing left to do. VI: PM của bàn này có hết việc chưa.
   resting?(desk: string): boolean;
   // When that PM last wrote to the person. VI: Lần gần nhất PM đó viết cho người dùng.
   spoke?(desk: string): number | undefined;
   // Whether that PM cannot run: its last turn failed, or it is out of usage. VI: PM đó có đang không chạy được không: lượt vừa rồi lỗi, hoặc hết hạn mức.
   down?(desk: string): boolean;
   // The person answered this step, so the PM has nothing to pass on. VI: Người dùng đã trả lời bước này, nên PM không còn gì để chuyển.
   told?(desk: string, job: string, step: string): void;
   /* For the merge of such a run (hosting.ts, git.ts). VI: Cho việc gộp một lần chạy như vậy (hosting.ts, git.ts). */
   hosting?(folder: string): Promise<Hosting>;
   // The main branch as origin has it now. VI: Nhánh chính đúng như origin đang có.
   main?(folder: string): Promise<{ name: string; commit: string } | undefined>;
   clash?(folder: string, one: string, other: string): Promise<string[] | undefined>;
   land?(folder: string, given: Landing): Promise<Landed>;
   // Merges a commit into the main branch in the project's own folder, and says which branch that is (merge-here.ts). VI: Gộp một commit vào nhánh chính ngay trong thư mục của dự án, và trả về tên nhánh đó (merge-here.ts).
   join?(desk: string, commit: string, message: string): Promise<string>;
   // The main branch of that folder as it is now. VI: Nhánh chính của thư mục đó, như hiện giờ.
   base?(desk: string): Promise<{ name: string; commit: string }>;
}
export type Prepared = { runId: string; step: FlowStep; options: Record<string, unknown>; words: string; place: string; again?: string; commit: string; told: string[] };

const MOST_ENDED = 30;
const MODE: Record<StepAccess, ChatPermissionMode> = { read: 'default', ask: 'default', edit: 'acceptEdits', auto: 'auto', full: 'bypassPermissions' };
export const modeOfStep = ({ access }: FlowStep) => MODE[access];
// How each agent says its plan's usage is used up. shortcut: read from its words, as none reports it apart; use a code of its own once one does.
// VI: Cách mỗi agent báo đã hết hạn mức của gói. shortcut: đọc từ câu chữ vì chưa agent nào báo riêng; có mã riêng thì dùng mã đó.
export const LIMIT = /usage limit|hit your .{0,20}limit|limit reached|out of .{0,20}usage|quota|resource[_ ]exhausted/i;
const DOCUMENT = /\.(mdx?|txt|rst|adoc)$/i;
const DATABASE = /(^|\/)migrations?\/|\.sql$|schema\.prisma$/i;
const AGENT: Record<string, string> = { claude: 'Claude Code', codex: 'Codex', antigravity: 'Antigravity', opencode: 'OpenCode' };
const MOST_FILES = 40;
const MOST_TOLD = 20;
const MOST_CHOICES = 4;
// `id`: the call in the chat of the bot, so a press counts for that very command. `last`: the last line it printed, for agents that tell it while it runs.
// VI: `id`: lần gọi trong chat của bot, để lần bấm chỉ tính cho đúng lệnh đó. `last`: dòng cuối lệnh đã in, với agent có báo khi lệnh đang chạy.
export type Running = { id: string; command: string; since: number; last?: string };

// The agent has no account to work with. Only the person can sign in, so they are told where. VI: Agent chưa có tài khoản để làm việc. Chỉ người dùng đăng nhập được, nên nói cho họ biết làm ở đâu.
export const SIGNED_OUT = /not logged in|run \/login|invalid api key|authentication|unauthorized|token (?:has |is )?expired/i;
export const SIGN_IN: Record<string, Words> = {
   claude: { vi: 'Claude Code chưa đăng nhập. Mở một ô Terminal, chạy `claude` rồi gõ `/login`.', en: 'Claude Code is not signed in. Open a Terminal tile, run `claude` and type `/login`.' },
   codex: { vi: 'Codex chưa đăng nhập. Mở một ô Terminal rồi chạy `codex login`.', en: 'Codex is not signed in. Open a Terminal tile and run `codex login`.' },
};
// An account that may not do this: trying again changes nothing. VI: Tài khoản không được làm việc này: thử lại cũng vậy.
const DENIED = /forbidden|permission[ _]?(?:denied|error)|access denied|not allowed|credit balance|(?:error|status|code)\W{0,3}(?:401|403)\b/i;
// The network or the service of the agent, which comes back by itself. shortcut: read from its words, as with LIMIT. VI: Mạng hoặc dịch vụ của agent, vốn tự có lại. shortcut: đọc từ câu chữ, như LIMIT.
const NETWORK = /\b(?:ECONN\w+|ENOTFOUND|ENETUNREACH|ENETDOWN|EHOSTUNREACH|EAI_AGAIN|ETIMEDOUT)\b|getaddrinfo|socket hang ?up|fetch failed|network error|connection (?:error|refused|reset|closed|lost|timed out)|(?:unable|failed) to connect|could not connect|(?:request|stream|operation) timed out|stream disconnected|error sending request|overloaded|service unavailable|bad gateway|gateway time-?out|internal server error|too many requests|(?:error|status|code)\W{0,3}(?:429|5\d\d)\b/i;
// How long it is waited for each time, a quarter of an hour in all; then the person decides. VI: Mỗi lần chờ bao lâu, tất cả là mười lăm phút; sau đó người dùng quyết định.
const RETRY = [60_000, 4 * 60_000, 10 * 60_000];
// Trouble so long after the last wait is a new one. VI: Trục trặc xảy ra lâu chừng này sau lần chờ cuối thì tính là lần mới.
const CALM = 30 * 60_000;
// A time to go on is never nearer than this, as a limit may be told a little wrong. VI: Giờ chạy tiếp không bao giờ gần hơn mức này, vì giờ có lại hạn mức có thể lệch một chút.
const SOONEST = 60_000;
// Words to go on that began no turn are said again after this. VI: Lời bảo đi tiếp mà không mở được lượt nào thì được nhắn lại sau chừng này.
const UNHEARD = 5 * 60_000;
// The time on a card, with its day when that is not today. VI: Giờ trên thẻ, kèm ngày khi không phải hôm nay.
function clock(at: number): Words {
   const [day, time] = [new Date(at), new Date(at).toTimeString().slice(0, 5)];
   if (day.toDateString() === new Date().toDateString()) return same(time);
   return { vi: `${time} ngày ${day.getDate()}/${day.getMonth() + 1}`, en: `${time} on ${day.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}` };
}

// How long the person has to answer the PM before Flowie brings out the question of a bot itself. VI: Người dùng có bao lâu để trả lời PM trước khi Flowie tự đưa câu hỏi của bot ra.
const TO_ANSWER = 15 * 60_000;
// A bot with nothing new for so long is said to be quiet. VI: Bot không có gì mới lâu chừng này thì được báo là im lặng.
const QUIET = Number(process.env.FLOWIE_QUIET_MS) || 5 * 60_000;
// A pull request still open so long after the order to merge it waits for the person. VI: Pull request vẫn mở lâu chừng này sau lệnh gộp thì chờ người dùng.
const HELD_OPEN = 10 * 60_000;
// What an agent's program says of its own end: a number that tells the person nothing. VI: Điều chương trình của agent báo khi nó tắt: một con số không nói gì với người dùng.
export const GONE = /\bexited with code|\bexit code -?\d|terminated by signal/i;
export const WENT: Words = { vi: 'Chương trình của agent bị tắt giữa chừng', en: 'The program of the agent was shut down in the middle' };
// How much of a job's changes the window is given, in letters. VI: Cửa sổ nhận tối đa bao nhiêu chữ trong phần thay đổi của một việc.
const MOST_DIFF = 400_000;
// The first sentence of a report that says something, without its marks. VI: Câu đầu tiên có nội dung của một báo cáo, bỏ các dấu định dạng.
export function firstWords(report: string) {
   const lines = report.split('\n');
   // A heading only when there is nothing else. VI: Chỉ lấy tiêu đề khi không còn gì khác.
   const line = [...lines.filter((one) => !/^\s*#/.test(one)), ...lines].map((one) => one.replace(/^[\s#>*\-\d.)]+/, '').replace(/[*`_]{1,3}/g, '').trim()).find((one) => /\p{L}/u.test(one)) ?? '';
   const said = /^.{20,}?[.!?](?=\s|$)/u.exec(line)?.[0] ?? line;
   return said.length > 280 ? `${said.slice(0, 280)}…` : said && !/[.!?…]$/.test(said) ? `${said}.` : said;
}
const same = (text: string): Words => ({ vi: text, en: text });
const text = (value: unknown, most = 8000) => (typeof value === 'string' ? value.trim().slice(0, most) : '');
const short = (commit?: string) => (commit ?? '').slice(0, 7);
const OPEN_MERGE = { vi: 'Một lần gộp nhánh còn dở trong worktree của việc này và Flowie chưa huỷ được. Hãy kết thúc hoặc huỷ nó (git merge --abort)', en: 'A merge is still open in the worktree of this job and Flowie could not undo it. Finish it or undo it (git merge --abort)' };
const saidBy = ({ by }: Pick<Told, 'by'>) => (by ? 'The PM passes this on from the person. Take it into account; it approves nothing:' : 'The person wrote this to you before you began. Take it into account; it approves nothing:');
const settled = ({ state }: StepRun) => state === 'done' || state === 'skip';
// Runs of one project deploy to the same places. VI: Các lần chạy của một dự án deploy vào cùng những nơi.
const projectOf = ({ worktreeId }: Run) => worktreeId.split('::')[0]!;
// A step that stopped is taken up again by itself once, then the person is asked. VI: Bước đã dừng thì tự làm tiếp một lần, sau đó hỏi người dùng.
const MOST_TRIES = 1;
// What is left of a job that the person ended after its merge. VI: Phần còn lại của một việc mà người dùng kết thúc sau khi gộp.
const ENDED: Words = { vi: 'Bạn đã dừng sau khi gộp', en: 'You stopped it after the merge' };
const STOP = { id: 'stop', label: { vi: 'Dừng quy trình', en: 'Stop the flow' } };

// `git diff --numstat -z`; a binary file has no line numbers. VI: `git diff --numstat -z`; file nhị phân không có số dòng.
function changedIn(told: string): Changed | undefined {
   const files = told.split('\0').flatMap((line) => {
      const [, plus, minus, path] = /^\s*(\d+|-)\t(\d+|-)\t(.+)$/s.exec(line) ?? [];
      return path ? [{ path, plus: Number(plus) || 0, minus: Number(minus) || 0 }] : [];
   });
   return files.length ? { files: files.slice(0, MOST_FILES), ...(files.length > MOST_FILES && { more: files.length - MOST_FILES }) } : undefined;
}

// How long a bot may stay still after Flowie was opened again: two askings of the app, which may each take a minute (ASK_MS). VI: Bot được đứng yên bao lâu sau khi Flowie mở lại: hai lần hỏi app, mỗi lần có thể mất một phút (ASK_MS).
const STILL = 150_000;
// How often a bot whose usage is back is called, `UNHEARD` apart, before the person is asked. VI: Bot đã có lại hạn mức được gọi bao nhiêu lần, cách nhau `UNHEARD`, trước khi hỏi người dùng.
const CALLS = 3;
// The words that only set a bot to work again. They hold for the moment they were sent in, so they are taken back when the step is paused, given up or done anew.
// VI: Những lời chỉ để bot làm tiếp. Chúng chỉ đúng vào lúc được gửi, nên bị rút lại khi bước đó tạm dừng, bị bỏ hoặc làm lại.
const BACK = 'Your usage is available again. Carry on with your task from where you stopped.';
const UNPAUSED = 'This job was paused and goes on now. See what is done already, then carry on from there.';
const REOPENED = 'Flowie was closed while you worked on this. See what is done already, then carry on from there.';
const REOPENED_ASKING = 'Flowie was closed while you waited for the answer to your question. The question is kept and the answer comes as a message: end your turn and wait for it, unless it came already.';
const ONWARD = [BACK, UNPAUSED, REOPENED, REOPENED_ASKING];

export class FlowRuns {
   private runs: Run[] = [];
   private readonly busy = new Map<string, Promise<unknown>>();
   private key = '';
   private proven = false;
   // Settled once the runs in the file are known to be Flowie's own. It is refused while the system does not hand out the key: then
   // nothing is approved, started or written. What an agent may not do in a run holds from the first moment.
   // VI: Xong khi đã biết các lần chạy trong file đúng là của Flowie. Bị từ chối khi hệ thống không đưa khoá: lúc đó không duyệt, không
   // VI: mở và không ghi gì. Những gì agent không được làm trong một lần chạy thì có hiệu lực ngay từ đầu.
   readonly ready: Promise<void>;

   constructor(
      private readonly file: string,
      // A key no agent is given, the same at every start: it seals the file, so runs an agent wrote there itself are not believed.
      // VI: Khoá không giao cho agent nào, giống nhau ở mọi lần mở: nó niêm file, nên lần chạy do agent tự ghi vào đó không được tin.
      key: Promise<string>,
      private readonly host: FlowHost
   ) {
      let saved: { runs?: unknown; seal?: unknown; v?: unknown } = {};
      try {
         saved = JSON.parse(readFileSync(file, 'utf8')) as typeof saved;
         const runs = JSON.parse(String(saved.runs)) as Run[];
         this.runs = runs.filter(({ id, asks, flow, steps }) => id && Array.isArray(asks) && Array.isArray(flow.links) && flow.steps.every((step) => steps[step.id]));
         for (const run of this.runs) this.noted.set(run.id, this.markOf(run));
         // As the version before this one left it, kept once: that one cannot lead what is begun from here on. VI: Đúng như bản trước để lại, giữ một lần: bản đó không dẫn được những gì bắt đầu từ đây.
         if (!saved.v && !existsSync(`${file}.before-pm`)) copyFileSync(file, `${file}.before-pm`);
         // Their agents went with the daemon that ran them (`takeUp`). VI: Agent của chúng đã mất theo daemon chạy chúng (`takeUp`).
         for (const { led, endedAt, steps } of this.runs) if (led && !endedAt) for (const { state, workerId } of Object.values(steps)) if (state === 'run' && workerId) this.cut.set(workerId, undefined);
      } catch {
         // No run yet, or a damaged file. VI: Chưa có lần chạy nào, hoặc file hỏng.
      }
      this.ready = key.then(
         (known) => {
            this.key = known;
            this.proven = true;
            if (saved.runs === undefined) return;
            if (sealHolds(saved.seal, known, 'flow-runs', String(saved.runs))) return;
            this.runs = [];
            console.error('[daemon] flow runs: the file was changed outside Flowie, so its runs are left out.');
         },
         (cause: unknown) => {
            console.error('[daemon] flow runs: no key:', cause);
            throw new Problem('Hệ thống chưa cho Flowie đọc khoá của nó (Flowie Safe Storage), nên quy trình tạm dừng. Hãy thoát rồi mở lại Flowie và cho phép.', 'The system did not let Flowie read its key (Flowie Safe Storage), so flows are on hold. Quit Flowie, open it again and allow it.');
         }
      );
      this.ready.catch(() => {});
   }

   private save(run?: Run) {
      if (!this.proven) return void this.ready.then(() => this.save(run), () => {});
      if (run) run.rev += 1;
      const ended = this.runs.filter(({ endedAt }) => endedAt).toSorted((one, other) => one.endedAt! - other.endedAt!);
      const old = new Set(ended.slice(0, Math.max(0, ended.length - MOST_ENDED)));
      this.runs = this.runs.filter((one) => !old.has(one));
      const runs = JSON.stringify(this.runs);
      writeWhole(this.file, JSON.stringify({ runs, seal: sealOf(this.key, 'flow-runs', runs), v: 2 }));
      if (run) this.record(run);
      this.host.changed();
      this.letGo();
      if (run) this.drive(run);
   }

   /* ---- the log ---- */
   // Every change of a run is saved, so its log is made there, from what is not as it was at the last save: no rule has to remember to
   // write, and none can leave something out. VI: Mọi thay đổi của lần chạy đều được lưu, nên nhật ký được ghi ở đó, từ những gì khác với lần lưu
   // VI: trước: không luật nào phải nhớ ghi, và cũng không luật nào bỏ sót được.
   private readonly noted = new Map<string, ReturnType<FlowRuns['markOf']>>();
   private markOf = ({ steps, asks, grants, returns, endedAt }: Run) => ({ steps: Object.fromEntries(Object.entries(steps).map(([id, at]) => [id, { ...at }])), asks: asks.map(({ id }) => id), grants: grants.length, returns: { ...returns }, endedAt });
   private record(run: Run) {
      const was = this.noted.get(run.id);
      this.noted.set(run.id, this.markOf(run));
      const entries: NewEntry[] = was ? [] : [{ kind: 'start', flow: run.flow.name, task: run.task, steps: run.flow.steps.map((step) => ({ id: step.id, kind: step.kind, name: nameOf(step), icon: step.icon ?? KINDS[step.kind].icon, agent: step.agent })), agent: run.agent }];
      for (const { ask, step, option, label, words, commit, by } of run.grants.slice(was?.grants ?? 0)) entries.push({ kind: 'answer', ask, step, option, label, ...(words && { words }), commit, by });
      for (const { id: step, kind } of run.flow.steps) {
         const [at, old] = [run.steps[step]!, was?.steps[step] ?? { state: 'idle' as const, startedAt: undefined, verdict: undefined }];
         const { state, note } = at;
         if (state === 'run' && at.workerId && (old.state !== 'run' || old.startedAt !== at.startedAt)) entries.push(old.startedAt === at.startedAt ? { kind: 'again', step } : { kind: 'brief', step, text: at.brief ?? '', round: this.round(run), agent: at.agent ?? find(run.flow, step)!.agent });
         else if ((at.verdict && !old.verdict) || (kind === 'in' && state === 'done' && old.state !== 'done' && at.summary)) entries.push({ kind: 'report', step, text: at.summary, ...(checks(run.flow, find(run.flow, step)!) && { verdict: at.verdict }), commit: at.tip ?? at.commit, changed: at.changed });
         else if (state !== old.state && !run.stopped) {
            if (state === 'fail') entries.push({ kind: 'broke', step, note });
            else if (state === 'limit' || state === 'skip') entries.push({ kind: state, step, note });
            else if (state === 'idle' && note && ['done', 'run', 'limit'].includes(old.state)) entries.push({ kind: 'redo', step, note });
         }
      }
      const back = run.back?.links.filter((id) => (run.returns[id] ?? 0) > (was?.returns[id] ?? 0)) ?? [];
      if (back.length) entries.push({ kind: 'back', from: back.map((id) => run.flow.links.find((link) => link.id === id)?.a ?? id.replace(/^back-/, '')), to: run.back!.to, round: this.round(run) });
      for (const ask of run.asks) if (!was?.asks.includes(ask.id)) entries.push({ kind: 'ask', ask });
      if (!run.endedAt) for (const ask of was?.asks ?? []) if (!run.asks.some(({ id }) => id === ask) && !run.grants.some((one) => one.ask === ask)) entries.push({ kind: 'gone', ask });
      if (run.endedAt && !was?.endedAt) for (const { step, text, by } of run.told ?? []) entries.push({ kind: 'unsent', step, text, ...(by && { by }) });
      if (run.endedAt && !was?.endedAt) entries.push({ kind: 'end', how: run.stopped ? 'stopped' : 'done' });
      this.host.log?.(run.id, entries);
      if (run.led) this.tellRoom(run, entries);
   }
   // The same for the room, where only what concerns the person is said, and the PM hears that a job is over.
   // VI: Cũng những điều đó cho phòng, nơi chỉ nói phần liên quan tới người dùng, và PM được báo khi một việc kết thúc.
   private tellRoom(run: Run, entries: NewEntry[]) {
      const [desk, job] = [run.desk ?? run.worktreeId, run.id];
      const said = (line: NewLine) => this.host.note?.(desk, line);
      const left = run.flow.steps.filter(({ id }) => run.steps[id]!.note?.en === ENDED.en);
      for (const one of entries) {
         if (one.kind === 'start') said({ kind: 'job', job, task: run.task, what: 'began' });
         else if (one.kind === 'ask') said({ kind: 'ask', job, ask: one.ask });
         else if (one.kind === 'answer') said({ kind: 'answer', job, ask: one.ask, label: one.label, ...(one.words && { words: one.words }), by: one.by });
         else if (one.kind === 'end') {
            said({ kind: 'job', job, task: run.task, what: one.how });
            if (one.how === 'done') this.host.wake?.(desk, 'ended', `${this.nameOfTask(run)} is done${run.led!.merge?.pull ? ` and merged into ${run.led!.merge.into} by pull request #${run.led!.merge.pull.number}` : ` on the branch ${run.branch}`}.${run.led!.unhosted ? ' Nothing was merged or deployed: the project is on neither GitHub nor Azure DevOps, so the person merges it into the main branch on this computer with the button on its card, or by hand. Say so.' : ''}${left.length ? ` The person ended it after the merge, so this was not done: ${left.map((step) => nameOf(step).en).join(', ')}. Say so, and do not call it a failure.` : ''} Tell the person briefly what was done.`, job);
         }
      }
   }
   private nameOfTask = ({ task }: Run) => [task.identifier, task.title].filter(Boolean).join(': ');

   // Words the person wrote in a chat of a run, and what its agent said at the end of a turn: all of the lead's, and a step's only as an
   // answer to the person, as its report is there already. VI: Lời người dùng viết trong một chat của lần chạy, và lời agent nói cuối lượt:
   // VI: của trưởng nhóm thì tất cả, của một bước thì chỉ khi trả lời người dùng, vì báo cáo của nó đã có sẵn.
   private readonly spoken = new Set<string>();
   // Chats where the person has just written themselves, so the turn that begins now is theirs (`resumed`). Known by where the message came from, never by its words.
   // VI: Các chat mà chính người dùng vừa viết vào, nên lượt bắt đầu lúc này là của họ (`resumed`). Biết được nhờ nơi gửi tin, không bao giờ nhờ chữ trong tin.
   private readonly typed = new Set<string>();
   heard(chatId: string, kind: 'say' | 'said', words: string) {
      const step = (run: Run) => run.flow.steps.find(({ id }) => run.steps[id]!.workerId && this.host.worker(run.steps[id]!.workerId!)?.chatId === chatId)?.id;
      const run = this.runs.findLast((one) => (one.lead === chatId && !one.led) || step(one));
      if (kind === 'say' && run) this.typed.add(chatId);
      const said = text(words);
      // The task itself, which opened the chat, is in the log already. VI: Chính task, thứ mở đầu chat, đã có trong nhật ký.
      if (!run || !said || !this.proven || said === [run.task.identifier, run.task.title].filter(Boolean).join(': ')) return;
      const by = step(run);
      if (kind === 'say') {
         this.spoken.add(chatId);
         // The person wrote to the bot itself, which is its answer. VI: Người dùng viết thẳng cho bot, và đó là câu trả lời của nó.
         if (by && run.steps[by]!.question) {
            this.answered(run, by, said);
            this.save(run);
         }
      }
      else if (!this.spoken.delete(chatId) && by) return;
      this.host.log?.(run.id, [{ kind, ...(by && { step: by }), text: said }]);
      this.host.changed();
   }

   /* ---- one deploy at a time ---- */
   // Whether a run has the turn to deploy: the person is asked about one, has allowed one that did not begin yet, or it goes on.
   // VI: Lần chạy có đang giữ lượt deploy không: người dùng đang được hỏi về một lần, đã cho một lần chưa bắt đầu, hoặc nó đang chạy.
   private deploys = (run: Run) => run.asks.some(({ deploy }) => deploy) || run.grants.some(({ deploy }) => deploy) || run.flow.steps.some(({ id, kind }) => kind === 'dep' && ['run', 'limit'].includes(run.steps[id]!.state));
   private deployer = (run: Run) => this.runs.find((one) => one !== run && !one.endedAt && projectOf(one) === projectOf(run) && this.deploys(one));
   private hold(run: Run, id: string, { task }: Run) {
      const what = task.identifier ?? task.title;
      run.asks = run.asks.filter(({ step }) => step !== id);
      run.steps[id] = { ...run.steps[id]!, state: 'idle', held: run.steps[id]!.held ?? Date.now(), note: { vi: `Chờ ${what} deploy xong`, en: `Waits until ${what} is deployed` } };
   }

   // The run that waited longest is asked about its deploy once no other of its project has the turn. VI: Lần chạy chờ lâu nhất được hỏi về lần
   // VI: deploy của nó khi không lần chạy nào khác của dự án còn giữ lượt.
   private readonly letting = new Set<string>();
   private letGo() {
      const since = (run: Run) => Math.min(...Object.values(run.steps).map(({ held }) => held ?? Infinity));
      const seen = new Set(this.letting);
      for (const run of this.runs.filter((one) => !one.endedAt && since(one) < Infinity).toSorted((one, other) => since(one) - since(other))) {
         const project = projectOf(run);
         if (seen.has(project) || this.deployer(run)) continue;
         seen.add(project);
         this.letting.add(project);
         void this.alone(run, async () => {
            if (run.endedAt || this.deployer(run)) return;
            const held = run.flow.steps.filter(({ id }) => run.steps[id]!.held);
            for (const { id } of held) Object.assign(run.steps[id]!, { held: undefined, note: undefined });
            await this.advance(run);
            for (const step of held.filter(({ id, kind }) => kind !== 'gate' && run.steps[id]!.state === 'idle')) {
               const head = await this.head(run);
               if (!this.waitsFor(run, step).length && !this.granted(run, step, head) && !(await this.unready(run, step))) await this.askFor(run, step, 'start', head);
               else this.tellLead(run, `The other deploy is over, so ${nameOf(step).en} (${step.id}) may go on.`, this.told(run));
            }
            this.save(run);
         }).then(
            () => (this.letting.delete(project), this.letGo()),
            // Tried again with the next tick. VI: Thử lại ở nhịp kế tiếp.
            (cause: unknown) => (this.letting.delete(project), console.error('[daemon] flow run:', cause))
         );
      }
   }

   // One thing at a time for each run: git answers later, and what it said must still hold when it is used.
   // VI: Mỗi lần chạy chỉ làm một việc một lúc: git trả lời sau, và điều nó nói phải còn đúng khi dùng tới.
   private alone<T>(run: Run, work: () => Promise<T>): Promise<T> {
      const next = (this.busy.get(run.id) ?? Promise.resolve()).then(() => this.ready).then(() => {
         // Found before the file was known to be Flowie's own, and it was not. VI: Tìm thấy trước khi biết file có đúng của Flowie không, và nó không phải.
         this.runOf(run.id);
         return work();
      });
      this.busy.set(run.id, next.catch(() => {}));
      return next;
   }

   private runOf(id: string) {
      const run = this.runs.find((one) => one.id === id);
      if (!run) throw new Problem('Không có lần chạy này.', 'There is no such run.');
      return run;
   }
   // The run a chat leads by commands. The PM of a room leads none of its jobs: Flowie does. VI: Lần chạy mà một chat dẫn bằng lệnh. PM của phòng không dẫn việc nào: Flowie dẫn.
   leadBy = (chatId?: string) => this.runs.find(({ lead, endedAt, led }) => lead === chatId && !endedAt && !led);
   private tellLead(run: Run, text: string, more?: string) {
      if (!run.led) this.host.tellLead(run.lead, text, more);
   }
   // Whether this chat is that of a bot in a job the PM leads. VI: Chat này có phải của một bot trong việc do PM dẫn không.
   worksFor = (chatId: string) => this.runs.some(({ led, steps }) => led && Object.values(steps).some(({ workerId }) => workerId && this.host.worker(workerId)?.chatId === chatId));
   private byWorker(workerId: string) {
      for (const run of this.runs) {
         const step = run.endedAt ? undefined : run.flow.steps.find(({ id }) => run.steps[id]!.workerId === workerId);
         if (step) return { run, step, at: run.steps[step.id]! };
      }
      return undefined;
   }
   // Whether this chat waits for the person now or no longer does, which shows on its step. VI: Chat này bắt đầu hay thôi chờ người dùng, điều hiện trên bước của nó.
   private readonly waits = new Set<string>();
   chatChanged(chatId: string, waiting: boolean) {
      if (waiting === this.waits.has(chatId)) return;
      if (waiting) this.waits.add(chatId);
      else this.waits.delete(chatId);
      if (this.runs.some((run) => !run.endedAt && (run.lead === chatId || Object.values(run.steps).some(({ workerId }) => workerId && this.host.worker(workerId)?.chatId === chatId)))) this.host.changed();
   }
   has = (workerId: string) => !!this.byWorker(workerId);
   // The main branch a step of a job must not write to itself; a deploy, which the person approved by itself, may.
   // VI: Nhánh chính mà một bước của việc không được tự ghi vào; bước deploy thì được, vì người dùng đã duyệt riêng.
   keptFrom = (workerId: string) => {
      const { run, step } = this.byWorker(workerId) ?? {};
      return run?.led && step!.kind !== 'dep' ? { main: run.led.merge?.into } : undefined;
   };
   // Whether this worker does a step that may only read. VI: Worker này có đang làm bước chỉ được đọc không.
   readsOnly = (workerId: string) => this.byWorker(workerId)?.step.access === 'read';

   /* ---- git ---- */
   private git = (run: Run, ...args: string[]) => this.host.git(this.host.folderOf(run.worktreeId), ...args);
   private head = async (run: Run) => (await this.git(run, 'rev-parse', 'HEAD')).trim();
   private dirty = async (folder: string) => (await this.host.git(folder, 'status', '--porcelain')).trim();
   private files = async (run: Run) => (await this.git(run, 'diff', '--name-only', run.base, 'HEAD')).split('\n').map((one) => one.trim()).filter(Boolean);

   // What still stands between the work and a step that reads it at one commit; nothing when it can begin.
   // VI: Điều còn vướng giữa phần đã làm và một bước đọc nó ở đúng một commit; không có gì thì bước bắt đầu được.
   private async unready(run: Run, step: FlowStep): Promise<Words | undefined> {
      for (const other of run.flow.steps) {
         if (other.id === step.id || !changes(other) || other.kind === 'in' || run.steps[other.id]!.state !== 'run') continue;
         const name = nameOf(other);
         return { vi: `${name.vi} còn đang sửa file.`, en: `${name.en} is still changing files.` };
      }
      if (await this.dirty(this.host.folderOf(run.worktreeId))) return { vi: 'Còn thay đổi chưa commit trong worktree của lần chạy.', en: 'The worktree of the run has changes that are not committed.' };
      for (const id of before(run.flow, step.id)) {
         const at = run.steps[id]!;
         const worker = at.workerId && at.state === 'done' ? this.host.worker(at.workerId) : undefined;
         if (!worker || !at.tip || worker.worktreeId === run.worktreeId) continue;
         const name = nameOf(find(run.flow, id)!);
         // Its worktree may be gone once its branch was joined. VI: Worktree của nó có thể đã bị xoá sau khi nhánh được gộp.
         const [left, tip] = await Promise.all([this.dirty(this.host.folderOf(worker.worktreeId)).catch(() => ''), this.host.git(this.host.folderOf(worker.worktreeId), 'rev-parse', 'HEAD').then((one) => one.trim(), () => at.tip!)]);
         if (left) return { vi: `${name.vi} còn thay đổi chưa commit trong worktree riêng.`, en: `${name.en} has changes in its own worktree that are not committed.` };
         if (!(await this.git(run, 'merge-base', '--is-ancestor', tip, 'HEAD').then(() => true, () => false))) return { vi: `Nhánh của ${name.vi} chưa được gộp vào nhánh của lần chạy.`, en: `The branch of ${name.en} is not merged into the branch of the run.` };
      }
      return undefined;
   }

   // Whether what a check said still holds at `head`: it read that commit, or everything since was made by the steps the flow puts
   // after it, one from where the other ended. VI: Điều một bước kiểm đã nói có còn đúng ở `head` không: nó đọc đúng commit đó, hoặc
   // VI: mọi thứ từ đó do các bước mà quy trình đặt sau nó làm ra, bước này nối tiếp từ chỗ bước kia kết thúc.
   private holds(run: Run, id: string, head: string) {
      let at = run.steps[id]!.commit;
      const later = [...after(run.flow, id)].filter((one) => changes(find(run.flow, one)!)).map((one) => run.steps[one]!);
      for (let most = later.length; at !== head; most -= 1) {
         const next = most > 0 ? later.find((one) => one.state === 'done' && one.from === at && (one.tip ?? one.commit) !== at) : undefined;
         if (!next) return false;
         at = next.tip ?? next.commit;
      }
      return true;
   }

   // A deploy or a merge that has begun or is over: nothing before it is done again. VI: Lần deploy hay lần gộp đã bắt đầu hoặc đã xong: không gì đứng trước nó được làm lại.
   private past = (run: Run, id: string) => ((find(run.flow, id)!.kind === 'dep' || id === MERGE) && ['run', 'done'].includes(run.steps[id]!.state)) || (id === MERGE && !!run.led?.merge?.commit);

   // Takes back every check the code has moved away from, with what came after it. A deploy that has begun ends this.
   // VI: Rút lại mọi lần kiểm mà code đã đi xa khỏi nó, cùng những gì đến sau. Deploy đã bắt đầu thì thôi.
   private refresh(run: Run, head: string) {
      let moved = false;
      for (const step of run.flow.steps) {
         const at = run.steps[step.id]!;
         const later = [...after(run.flow, step.id)];
         if (!checks(run.flow, step) || at.state !== 'done' || this.holds(run, step.id, head)) continue;
         if (later.some((id) => this.past(run, id))) continue;
         this.clear(run, step.id, { vi: 'Code đã đổi, cần làm lại', en: 'The code changed, needs doing again' });
         for (const id of later) if (run.steps[id]!.state !== 'skip') this.clear(run, id);
         moved = true;
      }
      return moved;
   }

   private clear(run: Run, id: string, note?: Words) {
      const { workerId, agent, startedAt, endedAt } = run.steps[id]!;
      if (workerId) this.host.withdraw?.(workerId, ONWARD);
      // The time it worked goes on counting where it stopped. VI: Thời gian đã làm được đếm tiếp từ chỗ dừng.
      run.steps[id] = { state: 'idle', workerId, agent, note, ...(startedAt && endedAt && { startedAt, endedAt }) };
      run.asks = run.asks.filter(({ step }) => step !== id);
      for (const one of run.grants) if (one.step === id) one.deploy = undefined;
   }

   /* ---- what may start ---- */
   // The steps before this one that hold it up. VI: Các bước nằm trước đang giữ bước này lại.
   private waitsFor(run: Run, step: FlowStep) {
      const early = into(run.flow, step.id).map(({ a }) => a);
      const open = early.filter((id) => !settled(run.steps[id]!));
      return step.join === 'any' && early.some((id) => run.steps[id]!.state === 'done') ? [] : open;
   }
   private asked = (run: Run, id: string) => run.asks.find(({ step }) => step === id);

   // Whether the person said yes to this step at this commit: to the step itself, or at every gate it rests on.
   // VI: Người dùng đã đồng ý cho bước này ở đúng commit này chưa: cho chính bước đó, hoặc ở mọi chốt mà nó dựa vào.
   private granted(run: Run, step: FlowStep, head: string) {
      const at = (id: string) => run.grants.findLast((one) => one.step === id && one.commit === head && ['yes', 'pr'].includes(one.option));
      const own = at(step.id);
      if (own || step.hold) return own;
      const gates = gatesFor(run.flow, step.id);
      const given = gates?.map((id) => (run.steps[id]!.state === 'done' ? at(id) : undefined));
      if (!given?.length || given.some((one) => !one)) return undefined;
      return given.find((one) => one!.option === 'pr') ?? given[0];
   }

   // `opened` are the deploys a yes lets go: a check that comes only after this question, on the way to them, is said to be still open, and a security review always.
   // VI: `opened` là các bước deploy mà lời đồng ý cho đi: bước kiểm nằm sau câu hỏi này, trên đường tới chúng, được nói là chưa chạy; review bảo mật thì luôn được nói.
   // A job of the PM said on its plan that nobody looks at security (pm-items.ts). VI: Việc do PM dẫn đã nói ở kế hoạch là không ai xem bảo mật (pm-items.ts).
   private async factsFor(run: Run, step: FlowStep, commit: string, opened: FlowStep[]) {
      const facts: Ask['facts'] = [];
      const add = (ok: boolean, vi: string, en: string, tech?: true) => facts.push({ ok, words: { vi, en }, ...(tech && { tech }) });
      if (!onCommit(run.flow, step)) return facts;
      const early = [...before(run.flow, step.id)].map((id) => find(run.flow, id)!);
      for (const one of early.filter((other) => checks(run.flow, other))) {
         const { state, commit: read, note } = run.steps[one.id]!;
         const name = nameOf(one);
         if (state === 'skip') add(false, `${name.vi}: bỏ qua${note ? `, ${note.vi}` : ''}`, `${name.en}: passed over${note ? `, ${note.en}` : ''}`);
         else if (read === commit) add(true, `${name.vi}: đạt ở ${short(read)}`, `${name.en}: passed at ${short(read)}`);
         else add(false, `${name.vi}: đạt ở ${short(read)}, sau đó file còn được sửa thêm`, `${name.en}: passed at ${short(read)}, and files were changed after it`);
      }
      const [later, way] = [after(run.flow, step.id), opened.flatMap(({ id }) => [...before(run.flow, id)])];
      const still = run.flow.steps.filter((one) => later.has(one.id) && checks(run.flow, one) && (one.kind === 'rs' || way.includes(one.id)));
      for (const name of still.map(nameOf)) add(false, `${name.vi}: chưa chạy, chỉ chạy sau khi bạn duyệt`, `${name.en}: not done yet, it runs only after you approve`);
      if (!run.led && ![...early, ...still].some(({ kind }) => kind === 'rs')) add(false, 'Quy trình này không có review bảo mật', 'This flow has no security review');
      const files = await this.files(run);
      add(true, `${files.length} file đổi từ lúc bắt đầu`, `${files.length} ${files.length === 1 ? 'file' : 'files'} changed since the start`, true);
      const data = files.filter((file) => DATABASE.test(file));
      if (data.length) add(false, `Có đổi cơ sở dữ liệu: ${data.slice(0, 3).join(', ')}`, `The database changes: ${data.slice(0, 3).join(', ')}`);
      else add(true, 'Không đổi cơ sở dữ liệu', 'The database does not change', true);
      return facts;
   }

   // Asks the person before a step, or at a gate. It is tied to the commit it was asked for: any other needs a new answer.
   // VI: Hỏi người dùng trước một bước, hoặc ở một chốt. Nó gắn với commit lúc hỏi: commit khác thì cần câu trả lời mới.
   private async askFor(run: Run, step: FlowStep, why: 'gate' | 'start', commit: string) {
      // The deploys a yes at this gate opens, also those with other steps in between: `granted` asks nothing more for them.
      // VI: Các bước deploy mà lời đồng ý ở chốt này mở ra, kể cả khi còn bước khác ở giữa: `granted` không hỏi gì thêm cho chúng.
      const opened = why === 'gate' ? run.flow.steps.filter((one) => one.kind === 'dep' && !one.hold && gatesFor(run.flow, one.id)?.includes(step.id)) : [];
      const deploys = step.kind === 'dep' || !!opened.length;
      if (deploys && (await this.strayed(run, step))) return;
      const first = deploys && this.deployer(run);
      if (first) return this.hold(run, step.id, first);
      const early = into(run.flow, step.id).map(({ a }) => find(run.flow, a)!);
      const name = nameOf(step);
      const what = run.task.identifier ?? run.task.title;
      const facts = await this.factsFor(run, step, commit, opened);
      const merge = step.id === MERGE ? run.led!.merge! : undefined;
      const merges = merge && (await this.mergeFacts(run, merge, commit));
      if (merges) facts.push(...merges.facts);
      const target = this.returnTo(run, step.id);
      const analyst = why === 'gate' && early.length === 1 && early[0]!.when === 'lead' && !changes(early[0]!) && !checks(run.flow, early[0]!) ? early[0] : undefined;
      const said = early.map((one) => ({ name: nameOf(one).vi, summary: run.steps[one.id]!.summary })).filter(({ summary }) => summary);
      const only = { vi: 'Chỉ bạn bấm được nút này; agent không tự duyệt được.', en: 'Only you can press this; no agent can approve it.' };
      const named = (lang: 'vi' | 'en') => opened.map((one) => `“${nameOf(one)[lang]}”`).join(', ');
      const then = opened.length ? { vi: `Bạn đồng ý thì sau đó ${named('vi')} được chạy ở commit này mà không hỏi lại. `, en: `If you agree, ${named('en')} may then run at this commit without asking again. ` } : { vi: '', en: '' };
      const fits = deploys || onCommit(run.flow, step);
      // Looked at again: another run may have been asked while git answered. VI: Xem lại: lần chạy khác có thể vừa được hỏi trong lúc chờ git trả lời.
      const other = deploys && this.deployer(run);
      if (other) return this.hold(run, step.id, other);
      run.asks = [
         ...run.asks.filter((one) => one.step !== step.id),
         {
            id: randomUUID(),
            at: Date.now(),
            step: step.id,
            why,
            commit,
            ...(deploys && { deploy: true }),
            ...(merges && { merge: { into: merge.into, plus: merges.plus, minus: merges.minus } }),
            title: merge ? { vi: `Gộp ${what} vào ${merge.into}?`, en: `Merge ${what} into ${merge.into}?` }
               : deploys ? { vi: `Cho deploy ${what}?`, en: `Deploy ${what}?` }
               : analyst ? { vi: 'Yêu cầu này đúng ý bạn chưa?', en: 'Is this request what you mean?' }
               : why === 'start' ? { vi: `Cho chạy ${name.vi}?`, en: `Start ${name.en}?` } : { vi: `${name.vi}: bạn đồng ý không?`, en: `${name.en}: do you agree?` },
            text: merge ? { vi: `Commit ${short(commit)}. Chỉ nút Gộp trong Flowie trên máy tính này gộp được.`, en: `Commit ${short(commit)}. Only the Merge button in Flowie on this computer merges it.` }
               : fits ? { vi: `Commit ${short(commit)}. ${then.vi}${only.vi}`, en: `Commit ${short(commit)}. ${then.en}${only.en}` } : only,
            facts,
            ...(said.length && { said: (said.length === 1 ? said[0]!.summary! : said.map((one) => `${one.name}\n${one.summary}`).join('\n\n')).slice(0, 6000) }),
            options: [
               ...(merge ? [] : [{ id: 'yes', main: true, label: deploys ? { vi: 'Cho deploy', en: 'Deploy' } : why === 'start' ? { vi: 'Cho chạy', en: 'Start it' } : { vi: 'Duyệt, làm tiếp', en: 'Approve and go on' } }]),
               ...(deploys && !run.led?.merge?.pull ? [{ id: 'pr', label: { vi: 'Chỉ mở pull request', en: 'Only open the pull request' } }] : []),
               ...(analyst ? [{ id: 'original', label: { vi: `Bỏ qua ${nameOf(analyst).vi}, làm theo task gốc`, en: `Leave ${nameOf(analyst).en} out, follow the task as written` } }] : []),
               ...(target ? [{ id: 'back', label: { vi: `Trả lại ${nameOf(target).vi}`, en: `Back to ${nameOf(target).en}` } }] : []),
               STOP,
            ],
         },
      ];
      run.steps[step.id] = { ...run.steps[step.id]!, state: 'ask', held: undefined, note: undefined };
   }

   // Goes on by itself as far as no agent and no person is needed: opens the gates whose turn it is, and ends the run.
   // VI: Tự đi tiếp tới chỗ cần agent hoặc người dùng: mở các chốt đã tới lượt, và kết thúc lần chạy.
   private async advance(run: Run) {
      if (run.endedAt) return;
      const head = await this.head(run);
      this.refresh(run, head);
      for (let moved = true; moved; ) {
         moved = false;
         for (const step of run.flow.steps) {
            const at = run.steps[step.id]!;
            const early = into(run.flow, step.id);
            if (step.kind === 'in' && at.state === 'idle' && !this.waitsFor(run, step).length) {
               run.steps[step.id] = { state: 'run', startedAt: Date.now() };
               continue;
            }
            const open = this.asked(run, step.id);
            // Asked about only once `mergeable` has looked at this commit. VI: Chỉ được hỏi khi `mergeable` đã xem commit này.
            if (step.id === MERGE && (run.led?.merge?.ready !== head || this.stuckAt(run, MERGE)) && ['idle', 'ask'].includes(at.state)) {
               if (at.state === 'ask' && !this.stuckAt(run, step.id)) this.clear(run, step.id);
               continue;
            }
            if (step.kind === 'gate' && this.stuckAt(run, step.id)) continue;
            // A card of a deploy goes as soon as the worktree is not what was merged. VI: Thẻ deploy được rút ngay khi worktree không còn là thứ đã gộp.
            if (open?.deploy && (await this.strayed(run, step))) continue;
            if (step.kind !== 'gate' || (at.state !== 'idle' && open?.commit === head) || !['idle', 'ask'].includes(at.state) || this.waitsFor(run, step).length) continue;
            // With everything before it passed over, there is nothing to approve. VI: Mọi thứ trước nó đều bị bỏ qua thì không có gì để duyệt.
            if (early.length && early.every(({ a }) => run.steps[a]!.state === 'skip')) {
               run.steps[step.id] = { state: 'skip', note: { vi: 'Không có gì để duyệt', en: 'Nothing to approve' } };
               moved = true;
               continue;
            }
            if (!at.open && early.some(({ kind }) => kind === 'if') && !open) continue;
            const problem = onCommit(run.flow, step) ? await this.unready(run, step) : undefined;
            if (problem) {
               run.asks = run.asks.filter((one) => one !== open);
               run.steps[step.id] = { ...at, state: 'idle', note: problem };
            } else await this.askFor(run, step, 'gate', head);
         }
      }
      // Deploys passed over from the start end nothing: the job ends with the steps before them.
      // VI: Các bước deploy bị bỏ qua từ đầu không kết thúc việc: việc kết thúc ở những bước trước chúng.
      const gone = run.led ? deploying(run.flow).filter((id) => run.steps[id]!.state === 'skip') : [];
      const last = run.flow.steps.filter(({ id }) => gone.includes(id) || from(run.flow, id).every(({ b }) => gone.includes(b)));
      if (last.every(({ id }) => settled(run.steps[id]!)) && !run.asks.length && run.flow.steps.every(({ id, kind }) => kind === 'in' || run.steps[id]!.state !== 'run')) {
         for (const { id, kind } of run.flow.steps) if (kind === 'in' && run.steps[id]!.state === 'run') Object.assign(run.steps[id]!, { state: 'done', endedAt: Date.now() });
         run.endedAt = Date.now();
      }
   }

   /* ---- going back ---- */
   // The step whose work a later one judged: the one its line names, or else the nearest one before it that changed files.
   // VI: Bước có phần việc bị bước sau đánh giá: bước mà dây của nó chỉ tới, không thì bước gần nhất phía trước đã sửa file.
   private returnTo(run: Run, id: string, named?: string): FlowStep | undefined {
      const worked = (one: string) => !!run.steps[one]!.workerId && run.steps[one]!.state !== 'skip' && changes(find(run.flow, one)!);
      if (named && worked(named)) return find(run.flow, named);
      const seen = new Set<string>();
      for (let near = into(run.flow, id).map(({ a }) => a); near.length; near = [...new Set(near.flatMap((one) => into(run.flow, one).map(({ a }) => a)))].filter((one) => !seen.has(one))) {
         const found = near.find(worked);
         if (found) return find(run.flow, found);
         for (const one of near) seen.add(one);
      }
      return undefined;
   }
   private lineOf = (run: Run, id: string) => run.flow.links.find(({ kind, a }) => kind === 'fail' && a === id) ?? { id: `back-${id}`, a: id, b: '', rounds: 3 };
   private limitOf = (run: Run, link: { id: string; rounds?: number }) => (link.rounds ?? 3) + (run.extra[link.id] ?? 0);

   private sendBack(run: Run, targets: FlowStep[], links: string[]) {
      if (run.led) {
         const found = run.flow.steps.filter(({ id }) => run.steps[id]!.verdict === 'fail');
         if (found.length) for (const { id } of targets) this.noteTo(run, id, `This was not good enough. Put it right:\n\n${found.map((one) => `### ${nameOf(one).en}\n${run.steps[one.id]!.summary ?? ''}`).join('\n\n')}`);
         run.led.tries = {};
         // For the room, before the results are taken off their steps. Only a check that sent it back, not the person. VI: Cho phòng, trước khi kết quả bị gỡ khỏi bước. Chỉ khi bước kiểm trả lại, không phải người dùng.
         for (const link of links.length ? found : []) this.host.note?.(run.desk ?? run.worktreeId, { kind: 'back', job: run.id, task: run.task, by: nameOf(link), why: firstWords(run.steps[link.id]!.summary ?? ''), round: this.round(run), of: this.mostRounds(run), step: targets[0]!.id, to: nameOf(targets[0]!) });
      }
      for (const { id } of targets) {
         for (const later of after(run.flow, id)) if (run.steps[later]!.state !== 'skip') this.clear(run, later);
      }
      for (const { id } of targets) this.clear(run, id);
      const to = targets.map(({ id }) => id);
      const others = run.flow.steps.filter(({ id, kind }) => !to.includes(id) && targets.some((one) => one.kind === kind) && run.steps[id]!.state === 'done').map(({ id }) => id);
      run.back = { links, to, others };
   }

   // Once no check is still reading, those that were not satisfied send the work back together, or stop at the last round.
   // VI: Khi không còn bước kiểm nào đang đọc, các bước chưa đạt cùng trả việc lại, hoặc dừng ở vòng cuối.
   private judge(run: Run) {
      const failing = run.flow.steps.filter(({ id }) => run.steps[id]!.state === 'fail' && run.steps[id]!.verdict === 'fail');
      if (!failing.length || run.flow.steps.some((one) => checks(run.flow, one) && run.steps[one.id]!.state === 'run')) return;
      const lines = failing.map(({ id }) => {
         const link = this.lineOf(run, id);
         return { id, link, target: this.returnTo(run, id, link.b) };
      });
      const spent = lines.find(({ link, target }) => !target || 1 + (run.returns[link.id] ?? 0) >= this.limitOf(run, link));
      if (spent) return this.askRounds(run, spent.id, spent.link, spent.target);
      for (const { link } of lines) run.returns[link.id] = (run.returns[link.id] ?? 0) + 1;
      this.sendBack(run, [...new Set(lines.map(({ target }) => target!))], lines.map(({ link }) => link.id));
   }

   private askRounds(run: Run, failed: string, link: { id: string }, target?: FlowStep) {
      const rounds = 1 + (run.returns[link.id] ?? 0);
      const by = nameOf(find(run.flow, failed)!);
      const asked = target?.id ?? failed;
      const other = target && this.standIn(run, target);
      run.asks = [
         ...run.asks.filter(({ step }) => step !== asked),
         {
            id: randomUUID(),
            at: Date.now(),
            step: asked,
            why: 'rounds',
            title: { vi: `Đã ${rounds} vòng mà chưa đạt. Làm gì tiếp?`, en: `${rounds} ${rounds === 1 ? 'round' : 'rounds'} and still not good enough. What next?` },
            text: { vi: `${by.vi} vẫn chưa đạt. Chạy thêm sẽ tốn hạn mức mà chưa chắc xong.`, en: `${by.en} is still not satisfied. More rounds use up your plan and may not settle it.` },
            facts: [],
            said: run.steps[failed]!.summary,
            options: [
               ...(other ? [{ id: `step:${other.id}`, main: true, label: { vi: `Giao cho ${nameOf(other).vi}, đọc lại từ đầu`, en: `Give it to ${nameOf(other).en}, reading from the start` } }] : []),
               ...(target ? [{ id: 'more', ...(!other && { main: true }), label: { vi: `Cho ${nameOf(target).vi} thêm một vòng`, en: `One more round for ${nameOf(target).en}` } }] : []),
               { id: 'me', label: { vi: 'Tôi tự xử lý', en: 'I will deal with it' } },
               STOP,
            ],
         },
      ];
      run.steps[asked] = { ...run.steps[asked]!, state: 'ask', note: { vi: 'Chờ bạn quyết định', en: 'Waits for your decision' } };
   }

   // Another step of the same kind that is free to take work over. VI: Một bước cùng loại đang rảnh để nhận thay.
   private standIn = (run: Run, step: FlowStep) =>
      run.flow.steps.find(({ id, kind }) => kind === step.kind && id !== step.id && changes(step) && ['idle', 'skip', 'done'].includes(run.steps[id]!.state) && !before(run.flow, step.id).has(id) && !after(run.flow, step.id).has(id));

   /* ---- the lead's commands ---- */
   private stepFor(run: Run, given: string) {
      const name = given.toLowerCase();
      const step = find(run.flow, given) ?? run.flow.steps.find((one) => Object.values(nameOf(one)).some((word) => word.toLowerCase() === name));
      if (!step) throw new Problem(`Quy trình không có bước ${given}.`, `The flow has no step ${given || '(name one)'}. Steps: ${run.flow.steps.map(({ id }) => id).join(', ')}.`);
      return step;
   }

   async command(command: string, options: Record<string, unknown>, chatId?: string) {
      const run = this.leadBy(chatId);
      if (!run) throw new Problem('Chat này không dẫn lần chạy quy trình nào.', 'This chat leads no flow run.');
      return this.alone(run, async () => {
         if (run.endedAt) return this.told(run);
         if (command !== 'run.show') {
            const step = this.stepFor(run, text(options.id, 60));
            const at = run.steps[step.id]!;
            if (command === 'run.skip') await this.skip(run, step, text(options.why, 300));
            else if (command === 'run.done') {
               if (step.kind !== 'in' || at.state !== 'run') throw new Problem('Chỉ báo xong được bước của chính trưởng nhóm, khi nó đang làm.', 'Only a step of the lead itself can be ended this way, while it runs. Workers end theirs with `flowie worker done`.');
               run.steps[step.id] = { ...at, state: 'done', endedAt: Date.now(), summary: text(options.summary) || undefined };
            } else if (command === 'run.open') {
               if (step.kind !== 'gate' || this.waitsFor(run, step).length) throw new Problem('Chỉ mở được một chốt đã tới lượt.', 'Only a gate whose turn has come can be opened. This asks the person; it approves nothing.');
               at.open = true;
            } else throw new Problem('Lệnh không hợp lệ.', `Unknown command: ${command}`);
         }
         await this.advance(run);
         this.save(run);
         return this.told(run);
      });
   }

   private async skip(run: Run, step: FlowStep, why: string) {
      const at = run.steps[step.id]!;
      const name = nameOf(step);
      if (at.state === 'ask') throw new Problem(`${name.vi} đang chờ người dùng; chỉ họ trả lời được.`, `${name.en} waits for the person: only they can answer it, in Flowie.`);
      if (at.state !== 'idle') throw new Problem(`${name.vi} không còn ở trạng thái chờ.`, `${name.en} is not waiting any more, so it cannot be passed over.`);
      if (!why) throw new Problem('Thiếu --why.', 'Say why with --why "<reason>"; the person reads it.');
      if (step.when !== 'lead' && !into(run.flow, step.id).some(({ kind }) => kind === 'if')) {
         // The one check that may be left out: security, when nothing but documents changed, which Flowie looks up itself.
         // VI: Bước kiểm duy nhất được bỏ: bảo mật, khi chỉ có tài liệu đổi, điều Flowie tự xem.
         const files = step.kind === 'rs' && !(await this.unready(run, step)) ? await this.files(run) : [];
         if (!files.length || !files.every((file) => DOCUMENT.test(file))) throw new Problem(`Không được bỏ qua ${name.vi}.`, `${name.en} cannot be passed over: the flow always takes it.${step.kind === 'rs' ? ' Only a change of documents alone may leave the security review out.' : ''}`);
      }
      run.steps[step.id] = { state: 'skip', note: same(why), commit: await this.head(run) };
      if (step.kind === 'dep') for (const one of run.grants) one.deploy = undefined;
   }

   // `worker start --step`: whether this step may start now, and how. Undefined when the caller leads no run.
   // VI: `worker start --step`: bước này có được bắt đầu lúc này không, và chạy thế nào. Không có gì khi người gọi không dẫn lần chạy nào.
   async prepare(options: Record<string, unknown>, chatId?: string): Promise<Prepared | undefined> {
      const run = this.leadBy(chatId);
      const given = text(options.step, 60);
      if (!run) {
         if (given) throw new Problem('Chat này không dẫn lần chạy quy trình nào.', 'This chat leads no flow run, so --step means nothing here.');
         return undefined;
      }
      if (!given) throw new Problem('Chat này đang dẫn một quy trình: dùng --step <bước>.', 'This chat leads a flow run: start its steps with --step <step> (`flowie run show` lists them).');
      return this.alone(run, () => this.startable(run, this.stepFor(run, given), options));
   }

   // Whether this step may start now, whoever leads the run. VI: Bước này có được bắt đầu lúc này không, dù ai dẫn lần chạy.
   private async startable(run: Run, step: FlowStep, options: Record<string, unknown>): Promise<Prepared> {
      const name = nameOf(step);
      const refuse = (vi: string, en: string): never => {
         throw new Problem(`${name.vi}: ${vi}`, `${name.en} was not started: ${en}`);
      };
      if (run.endedAt) refuse('lần chạy đã kết thúc.', 'the run has ended.');
      if (step.kind === 'gate') refuse('chốt này chỉ người dùng trả lời được.', 'only the person answers a gate, in Flowie.');
      if (step.kind === 'in') refuse('đây là bước của chính trưởng nhóm.', `this is your own step. End it with \`flowie run done ${step.id}\`.`);
      const head = await this.head(run);
      if (this.refresh(run, head)) this.save(run);
      if (run.back?.others.includes(step.id)) {
         // The lead sends the work to the other one who did a part of it. VI: Trưởng nhóm trả việc cho người kia, người cũng làm một phần.
         for (const id of run.back.to) if (run.steps[id]!.state === 'idle') run.steps[id] = { ...run.steps[id]!, state: 'done', commit: run.steps[id]!.commit ?? head };
         this.clear(run, step.id);
         run.back = { ...run.back, to: [step.id], others: [] };
      }
      const at = run.steps[step.id]!;
      if (at.state === 'run') refuse('bước này đang chạy.', 'it is already running.');
      if (at.state === 'done') refuse('bước này đã xong.', 'it is already done.');
      if (at.state === 'ask' || at.state === 'limit') refuse('đang chờ người dùng trả lời.', 'it waits for the person, who was asked in Flowie. End your turn; you get a message with the answer.');
      const waits = this.waitsFor(run, step).filter((id) => find(run.flow, id)!.kind !== 'in' || run.steps[id]!.state !== 'run');
      if (waits.length) {
         const names = waits.map((id) => nameOf(find(run.flow, id)!));
         refuse(`còn chờ ${names.map(({ vi }) => vi).join(', ')}.`, `it waits for ${names.map(({ en }, index) => `${en} (${waits[index]})`).join(', ')}.`);
      }
      if (onCommit(run.flow, step)) {
         const problem = await this.unready(run, step);
         if (problem) refuse(problem.vi, problem.en);
      }
      let option = '';
      if (step.hold || step.kind === 'dep') {
         const grant = this.granted(run, step, head);
         const other = step.kind === 'dep' && grant && this.deployer(run);
         if (other) this.hold(run, step.id, other);
         else if (!grant) await this.askFor(run, step, 'start', head);
         if (other || !grant) {
            this.save(run);
            if (run.steps[step.id]!.held) refuse(`${run.steps[step.id]!.note!.vi.toLowerCase()}.`, 'another task of this project is being deployed. End your turn; Flowie goes on when that is over.');
            refuse('đã hỏi người dùng.', 'it needs the person, who was just asked in Flowie. End your turn; you get a message with the answer.');
         }
         option = grant!.option;
      }
      const known = at.workerId ? this.host.worker(at.workerId) : undefined;
      // Another agent goes on in the worktree the one before it left. VI: Agent khác làm tiếp trong đúng worktree mà agent trước để lại.
      const left = known && known.status !== 'destroyed' ? known.worktreeId : undefined;
      const alongside = run.flow.steps.some((other) => other.id !== step.id && changes(other) && other.kind !== 'in' && run.steps[other.id]!.state === 'run');
      const agent = at.agent ?? step.agent!;
      // The run keeps its flow for itself, so this changes no other. VI: Lần chạy giữ quy trình riêng của nó, nên điều này không đổi quy trình nào khác.
      if (run.led) step.access = this.accessOf(run, step, agent);
      return {
         runId: run.id,
         step,
         commit: head,
         told: (run.told ?? []).filter((one) => one.step === step.id).map(({ id }) => id),
         words: this.briefOf(run, step, head, option),
         place: run.task.identifier ?? run.task.title.slice(0, 40),
         ...(known && known.status !== 'destroyed' && known.agent === agent && { again: known.id }),
         options: {
            agent,
            name: options.name ?? name.en,
            ...(agent === step.agent ? { model: step.model, tier: step.tier, effort: step.effort } : {}),
            permission: modeOfStep(step),
            // Two that write at once each get a worktree. VI: Hai bước cùng viết một lúc thì mỗi bước một worktree.
            worktree: left ?? (changes(step) && step.kind === 'code' && (alongside || options.worktree === 'new-child') ? 'new-child' : run.worktreeId),
         },
      };
   }

   // Said right before the worker gets its task: the commit must still be the one looked at. VI: Gọi ngay trước khi worker nhận việc: commit vẫn phải là commit đã xem.
   async began({ runId, step, commit, told }: Prepared, workerId: string, brief?: unknown) {
      const run = this.runOf(runId);
      return this.alone(run, async () => {
         const head = await this.head(run);
         if (run.endedAt || run.steps[step.id]!.state === 'run' || head !== commit || (step.kind === 'dep' && (await this.astray(run)))) throw new Problem('Lần chạy vừa đổi; hãy thử lại.', 'The run changed meanwhile, so the step was not started. Look at `flowie run show` and try again.');
         for (const early of before(run.flow, step.id)) {
            // The lead's own step ends as it hands work on. VI: Bước của chính trưởng nhóm kết thúc khi nó giao việc đi.
            if (find(run.flow, early)!.kind === 'in' && run.steps[early]!.state === 'run') Object.assign(run.steps[early]!, { state: 'done', endedAt: Date.now() });
         }
         const { startedAt, endedAt, agent } = run.steps[step.id]!;
         run.steps[step.id] = {
            state: 'run',
            workerId,
            agent,
            from: head,
            brief: text(brief) || undefined,
            ...(run.led && changes(step) && { branch: await this.branchOf(this.placeOf(run, workerId)) }),
            ...(step.access === 'read' && { mark: await this.dirty(this.host.folderOf(run.worktreeId)) }),
            startedAt: Date.now() - (startedAt && endedAt ? endedAt - startedAt : 0),
         };
         // One yes is for one deploy, and one given for an earlier commit lets nothing go any more. VI: Một lần đồng ý chỉ cho một lần deploy, và lần đồng ý cho commit cũ không còn cho gì đi nữa.
         if (step.kind === 'dep') run.grants = run.grants.map((one) => ({ ...one, deploy: undefined, ...(one.commit === head && { option: `${one.option}, used` }) }));
         run.back = undefined;
         // Another agent that takes it over has to know them too. VI: Agent khác làm thay cũng phải biết các lời này.
         if (run.led) for (const one of run.told ?? []) if (told.includes(one.id)) this.noteTo(run, step.id, `${saidBy(one)}\n${one.text}`);
         // Only what the brief has: words written since then wait for the next one. VI: Chỉ phần đề bài đã có: lời viết sau đó thì chờ lần giao kế.
         this.host.log?.(run.id, (run.told ?? []).filter(({ id }) => told.includes(id)).map((one) => ({ kind: 'say' as const, step: step.id, text: one.text, ...(one.by && { by: one.by }) })));
         run.told = run.told?.filter(({ id }) => !told.includes(id));
         this.save(run);
      });
   }

   // The person writes to a bot that has no chat yet: kept, and put in its brief when the lead gives it work. It answers no question of a gate.
   // VI: Người dùng nhắn bot chưa có chat: tin được giữ, rồi ghép vào đề bài khi trưởng nhóm giao việc. Nó không trả lời câu hỏi nào của chốt.
   async tell(runId: string, stepId: string, given: unknown, by?: 'pm') {
      await this.ready;
      const run = this.runOf(runId);
      return this.alone(run, async () => {
         const step = find(run.flow, stepId);
         const words = typeof given === 'string' ? given.trim() : '';
         if (!step || step.kind === 'gate' || step.kind === 'in' || !words) throw new Problem('Không gửi được tin này.', 'This message cannot be sent.');
         if (run.endedAt) throw new Problem('Task đã kết thúc nên bot không nhận thêm tin.', 'The task has ended, so its bots take no more messages.');
         if (words.length <= 8000 && run.led && (await this.tellBot(run, step, words, by))) return this.save(run);
         const { workerId } = run.steps[stepId]!;
         if (!run.led && workerId && this.host.worker(workerId)?.chatId) throw new Problem('Bot vừa bắt đầu. Hãy gửi lại để tin tới thẳng nó.', 'The bot has just begun. Send it again and it goes straight there.');
         if (words.length > 8000) throw new Problem('Tin dài quá 8.000 ký tự.', 'The message is longer than 8,000 characters.');
         if ((run.told ?? []).length >= MOST_TOLD) throw new Problem(`Đã có ${MOST_TOLD} tin đang chờ.`, `${MOST_TOLD} messages wait already.`);
         run.told = [...(run.told ?? []), { id: randomUUID(), step: stepId, text: words, ...(by && { by }) }];
         if (run.led?.words === stepId) run.led.words = undefined;
         this.save(run);
      });
   }
   async untell(runId: string, id: string) {
      await this.ready;
      const run = this.runOf(runId);
      return this.alone(run, async () => {
         if (run.endedAt || !run.told?.some((one) => one.id === id)) throw new Problem('Tin này vừa được gửi đi.', 'This message was just sent.');
         run.told = run.told.filter((one) => one.id !== id);
         this.save(run);
      });
   }

   private briefOf(run: Run, step: FlowStep, head: string, option: string) {
      const judged = checks(run.flow, step);
      const what = `${run.task.identifier ? `${run.task.identifier}: ` : ''}${run.task.title}`;
      const told = (run.told ?? []).filter((one) => one.step === step.id);
      return [
         `You do the step "${nameOf(step).en}" of the flow "${run.flow.name}" for the task ${what}.`,
         ...(step.what ? [`Your role: ${step.what}`] : []),
         ...(step.access === 'read' ? ['You may only read here: change no file and commit nothing. Flowie checks this, and a change makes your result void.'] : []),
         ...(onCommit(run.flow, step) ? [`The change is commit ${head} (\`git diff ${short(run.base)} ${short(head)}\`). Work on exactly that commit.`] : []),
         ...(run.led && changes(step) && step.kind !== 'dep' ? ['You need not commit: when you say you are done, Flowie commits everything that is changed in this worktree. So leave nothing there that is not part of the work. Commit yourself only where the project has rules of its own for commits.'] : []),
         ...((step.kind === 'code' || step.kind === 'doc') && !run.led ? ['Commit your work on this branch before you say you are done: what is not committed is not reviewed.'] : []),
         ...(step.kind === 'dep' ? [option === 'pr' ? `The person allowed only a pull request for commit ${head}: open it and stop there. Do not deploy or merge.` : `The person approved the deploy of commit ${head} and of nothing else. Stop and ask if the commit is another one.`] : []),
         ...(told.length ? [`${saidBy(told[0]!)}\n${told.map(({ text }) => text).join('\n\n')}`] : []),
         ...(judged ? ['Say whether it is good enough: `flowie worker done --verdict pass|fail --summary "<findings, each with its file and line>"`. A wrong, risky or untested change is `fail`.'] : []),
         // The room shows that sentence when the work goes back. VI: Phòng hiện câu đó khi việc bị trả lại.
         ...(judged && run.led ? [`When it is not, begin the summary with one short sentence for a person who reads no code, in the language of this goal: what is wrong. The goal: ${run.led.goal}`] : []),
      ].join('\n');
   }

   /* ---- what workers do ---- */
   // Refuses a report without its verdict before anything is written down. VI: Từ chối báo cáo thiếu kết luận trước khi ghi lại gì.
   private verdictOf(run: Run, step: FlowStep, given: unknown) {
      if (!checks(run.flow, step)) return 'pass' as const;
      if (given === 'pass' || given === 'fail') return given;
      throw new Problem('Bước này cần --verdict pass hoặc fail.', 'This step judges the change: add --verdict pass or --verdict fail.');
   }

   // A step's worker says it is done. The answer is what the lead reads after the report. VI: Worker của một bước báo xong. Trả về điều trưởng nhóm đọc sau báo cáo.
   async finished(workerId: string, { verdict: given, summary }: { verdict?: unknown; summary: string }) {
      const found = this.byWorker(workerId);
      if (!found || !(['run', 'fail', 'limit'].includes(found.at.state) || this.stuckAt(found.run, found.step.id)) || found.at.verdict) return '';
      const { run, step } = found;
      const verdict = this.verdictOf(run, step, given);
      return this.alone(run, async () => {
         // Said twice, or the run went on meanwhile. VI: Báo hai lần, hoặc lần chạy đã đi tiếp trong lúc đó.
         if (run.steps[step.id] !== found.at) return this.told(run);
         return this.complete(run, step, workerId, verdict, summary);
      });
   }

   // What a step did is kept and its result counts. VI: Phần việc của một bước được giữ lại và kết quả của nó được tính.
   private async complete(run: Run, step: FlowStep, workerId: string, verdict: 'pass' | 'fail' | undefined, summary: string): Promise<string> {
      const at = run.steps[step.id]!;
      const worker = this.host.worker(workerId);
      run.asks = run.asks.filter((one) => one.step !== step.id);
      if (run.led && changes(step) && step.kind !== 'dep') {
         const failed = await this.commit(run, this.placeOf(run, workerId), at.branch, summary);
         if (failed) {
            const why = failed.why ?? { vi: 'Chưa commit được phần đã làm', en: 'Its work could not be committed' };
            if (failed.ask) {
               this.stuck(run, step, why, failed.said, { vi: 'Commit lại', en: 'Commit again' });
               run.steps[step.id]!.report = { summary, verdict };
            } else this.again(run, step, why, `Flowie could not commit your work. Put this right, then say again that you are done:\n\n${failed.said}`, failed.said);
            this.save(run);
            return failed.ask ? 'Flowie has to ask the person before your work can be committed. There is nothing more for you to do: end your turn.' : `Flowie could not commit your work, so this step is not done:\n\n${failed.said}`;
         }
      }
      const head = await this.head(run);
      const read = onCommit(run.flow, step) && !changes(step);
      const writing = run.flow.steps.some((one) => one.kind !== 'in' && changes(one) && run.steps[one.id]!.state === 'run');
      const touched = at.mark !== undefined && at.mark !== (await this.dirty(this.host.folderOf(run.worktreeId)));
      // What was judged is not what is there now, or a reader wrote: the result says nothing about this commit.
      // VI: Thứ đã đánh giá không phải thứ đang có, hoặc bước chỉ đọc đã ghi file: kết quả không nói gì về commit này.
      if ((head !== at.from && (read || checks(run.flow, step))) || (step.access === 'read' && !writing && (touched || head !== at.from))) {
         const why = { vi: 'File đổi trong lúc chạy nên kết quả không được tính', en: 'Files changed while it ran, so its result does not count' };
         if (run.led) this.again(run, step, why, 'Files changed while you worked on this, so your result did not count. Change nothing yourself, and look at the commit named here.');
         else this.clear(run, step.id, why);
         this.save(run);
         return `Flowie does not count this result: files changed while the step ran (it began at ${short(at.from)}, the branch is at ${short(head)}). Put the worktree in order, then start the step again.\n\n${this.told(run)}`;
      }
      const apart = worker && worker.worktreeId !== run.worktreeId;
      const place = this.host.folderOf(apart ? worker.worktreeId : run.worktreeId);
      run.steps[step.id] = {
         ...at,
         state: verdict === 'fail' ? 'fail' : 'done',
         verdict,
         summary,
         note: undefined,
         report: undefined,
         endedAt: Date.now(),
         commit: head,
         ...(changes(step) && at.from && { changed: await this.host.git(place, 'diff', '--numstat', '--no-renames', '-z', at.from, 'HEAD').then(changedIn, () => undefined) }),
         ...(apart && { tip: await this.host.git(place, 'rev-parse', 'HEAD').then((one) => one.trim(), () => undefined) }),
      };
      if (run.led) delete run.led.notes[step.id];
      // Written down now: work that goes back takes this result off its step. VI: Ghi lại ngay: khi việc bị trả lại thì kết quả này được gỡ khỏi bước.
      this.record(run);
      this.judge(run);
      await this.advance(run);
      this.save(run);
      return this.told(run);
   }

   // A step's worker stopped without a result: its agent failed or its chat was closed. VI: Worker của một bước dừng mà không có kết quả: agent lỗi hoặc chat của nó bị đóng.
   broke(workerId: string, error = '') {
      if (this.turned(workerId)) return;
      const found = this.byWorker(workerId);
      if (found?.at.state !== 'run') return;
      const { run, step } = found;
      void this.alone(run, async () => {
         const at = run.steps[step.id]!;
         // A turn cut short because the job was paused is no failure. VI: Lượt bị cắt vì việc được tạm dừng thì không phải lỗi.
         if (at.state !== 'run' || at.workerId !== workerId || run.led?.paused) return;
         if (LIMIT.test(error)) await this.askLimit(run, step);
         else if (run.led) this.stopped(run, step, error);
         else run.steps[step.id] = { ...at, state: 'fail', endedAt: Date.now(), note: same((error || 'Phiên đã dừng').split('\n')[0]!.slice(0, 120)) };
         this.save(run);
      });
   }

   private async askLimit(run: Run, step: FlowStep) {
      // Written down first, so a turn that begins during the wait below is seen (`resumed`) and not written over. VI: Ghi xuống trước, để lượt nào bắt đầu trong lúc chờ bên dưới được thấy (`resumed`) và không bị ghi đè.
      const at: StepRun = (run.steps[step.id] = { ...run.steps[step.id]!, state: 'limit', endedAt: Date.now(), calls: undefined });
      const agent = at.agent ?? step.agent!;
      const name = nameOf(step);
      const other = this.standIn(run, step);
      const spare = other ? undefined : run.flow.steps.map((one) => one.agent).find((one) => one && one !== agent);
      // Only a time still to come can be waited for. VI: Chỉ chờ được một giờ còn ở phía trước.
      const known = await this.host.resets?.(agent);
      if (run.steps[step.id] !== at) return;
      const resets = known && known > Date.now() ? known : undefined;
      const time = resets && clock(resets);
      // The person agreed to the plan, so it goes on by itself: the same bot with the same access. A deploy that stopped waits for their word.
      // VI: Người dùng đã đồng ý kế hoạch, nên nó tự đi tiếp: vẫn bot đó, vẫn mức quyền đó. Deploy bị dừng thì chờ lời của họ.
      const until = run.led && step.kind !== 'dep' && resets ? Math.max(resets, Date.now() + SOONEST) : undefined;
      run.steps[step.id] = { ...at, resetsAt: resets, resumeAt: until, note: time ? { vi: `Hết lượt dùng tới ${time.vi}`, en: `Out of usage until ${time.en}` } : { vi: 'Hết lượt dùng', en: 'Out of usage' } };
      run.asks = [
         ...run.asks.filter((one) => one.step !== step.id),
         {
            id: randomUUID(),
            at: Date.now(),
            step: step.id,
            why: 'limit',
            title: until ? { vi: `${name.vi} hết lượt dùng, tự làm tiếp lúc ${clock(until).vi}`, en: `${name.en} is out of usage and goes on by itself at ${clock(until).en}` } : { vi: `${name.vi} hết lượt dùng. Ai làm tiếp?`, en: `${name.en} is out of usage. Who goes on?` },
            text: until ? { vi: 'Bạn không cần làm gì. Phần đã làm còn nguyên trong worktree. Muốn nhanh hơn thì chọn một cách dưới đây.', en: 'You need not do anything. What was done is still in the worktree. To go on sooner, choose below.' } : { vi: 'Phần đã làm còn nguyên trong worktree.', en: 'What was done is still in the worktree.' },
            facts: [],
            ...(until && { until }),
            options: [
               ...(other ? [{ id: `step:${other.id}`, main: true, label: { vi: `${nameOf(other).vi} làm tiếp`, en: `${nameOf(other).en} goes on` } }] : []),
               ...(spare ? [{ id: `agent:${spare}`, main: true, label: { vi: `${AGENT[spare] ?? spare} làm tiếp`, en: `${AGENT[spare] ?? spare} goes on` } }] : []),
               ...(time && !until ? [{ id: 'wait', label: { vi: `Chờ tới ${time.vi}`, en: `Wait until ${time.en}` } }] : []),
               { id: 'again', label: { vi: 'Thử lại ngay', en: 'Try again now' } },
               ...(run.led ? [STOP] : []),
            ],
         },
      ];
   }

   // A step's agent is at work again, as after a message to it. VI: Agent của một bước làm việc trở lại, như sau khi được nhắn.
   resumed(workerId: string) {
      this.cut.delete(workerId);
      const typed = this.typed.delete(this.host.worker(workerId)?.chatId ?? '');
      const found = this.byWorker(workerId);
      if (!found || found.at.verdict || !(['fail', 'limit'].includes(found.at.state) || this.stuckAt(found.run, found.step.id))) return;
      const { run, step, at } = found;
      run.steps[step.id] = { ...at, state: 'run', note: undefined, endedAt: undefined, resumeAt: undefined, calls: undefined };
      run.asks = run.asks.filter((one) => one.step !== step.id);
      this.save(run);
      // Called before the pause and only awake now: it goes on with the others (`resume`). Not when the person wrote to it: a message they typed is not given again, so
      // stopping that turn could lose it. VI: Được gọi trước lúc tạm dừng và giờ mới dậy: nó đi tiếp cùng các bot khác (`resume`). Trừ khi người dùng viết cho nó: tin họ
      // VI: gõ không được giao lại, nên ngắt lượt đó có thể làm mất tin.
      if (run.led?.paused && !typed) return this.host.interrupt(workerId);
      if (step.kind !== 'dep') return;
      void this.alone(run, async () => {
         const now = run.steps[step.id]!;
         if (now.state !== 'run' || now.workerId !== workerId || !(await this.outdated(run, step))) return;
         this.host.interrupt(workerId);
         await this.approveAnew(run, step);
      }).catch((cause: unknown) => console.error('[daemon] flow run:', cause));
   }

   // Whether a deploy that stopped half way would go on with other code than the person approved: it began at that commit. Commits
   // of its own count too, as nobody approved them. VI: Deploy dừng giữa chừng mà làm tiếp thì có chạy với code khác code người dùng đã duyệt
   // VI: không: nó bắt đầu ở đúng commit đó. Commit do chính nó tạo cũng tính, vì chưa ai duyệt.
   private outdated = async (run: Run, step: FlowStep) => step.kind === 'dep' && run.steps[step.id]!.from !== (await this.head(run));

   // The deploy waits for a new yes: asked now when its turn has come, else after the checks the lead does again.
   // VI: Deploy chờ lần đồng ý mới: hỏi ngay khi đã tới lượt nó, không thì hỏi sau các bước kiểm mà trưởng nhóm làm lại.
   private async approveAnew(run: Run, step: FlowStep) {
      this.clear(run, step.id, { vi: 'Code đã đổi sau khi duyệt', en: 'The code changed after it was approved' });
      await this.advance(run);
      if (!this.waitsFor(run, step).length && !(await this.unready(run, step))) await this.askFor(run, step, 'start', await this.head(run));
      this.save(run);
      this.tellLead(run, `The code changed after the person approved ${nameOf(step).en} (${step.id}), so it does not go on. It needs their approval again.`, this.told(run));
   }

   // Why an agent may not write to this worker, if so: an approval is for one deploy, so its worker takes no word from an agent once that
   // deploy stopped or is done, also when the run has ended. VI: Vì sao agent không được nhắn cho worker này, nếu có: một lần duyệt chỉ cho một lần
   // VI: deploy, nên khi lần đó đã dừng hoặc đã xong thì worker của nó không nhận lời của agent nào, kể cả khi lần chạy đã kết thúc.
   closedTo(workerId: string) {
      const { run: own, step: doing } = this.byWorker(workerId) ?? {};
      if (own?.led) return new Problem('Bot này do Flowie dẫn, nên chỉ nhận lời qua `flowie job tell`.', `Flowie leads this bot, so it takes words only with \`flowie job tell ${own.task.identifier ?? own.id} --step ${doing!.id} --text "<what the person wants>"\`.`);
      for (const run of this.runs) {
         const step = run.flow.steps.find(({ id, kind }) => kind === 'dep' && run.steps[id]!.workerId === workerId);
         if (!step || run.steps[step.id]!.state === 'run') continue;
         const again = !run.endedAt && !run.led && !settled(run.steps[step.id]!);
         const name = nameOf(step);
         return new Problem(
            `${name.vi} không đang chạy, và mỗi lần duyệt chỉ cho một lần deploy, nên agent không nhắn được cho worker của nó.`,
            `${name.en} is not running, and an approval is for one deploy, so no agent can write to its worker. ${again ? `Start the step again with \`flowie worker start --step ${step.id} --task "<brief>"\`: Flowie asks the person when they have to approve it.` : 'Tell the person what is still to be done: only they can write to it, in its session.'}`
         );
      }
      return undefined;
   }

   /* ---- the person ---- */
   // Starts a run in a worktree, led by a chat. VI: Bắt đầu một lần chạy trong một worktree, do một chat dẫn.
   async start(given: { flow?: unknown; task?: { identifier?: unknown; title?: unknown }; worktreeId: string; lead: string; agent?: AgentId; desk?: string; queued?: string; agreed?: Pick<Agreed, 'plan' | 'consent'> }) {
      await this.ready;
      const checked = checkFlow(given.flow);
      if ('problem' in checked) throw new Problem(checked.problem.vi, checked.problem.en);
      const title = text(given.task?.title, 300);
      if (!title) throw new Problem('Chưa nói task cần làm.', 'Say what is to be done.');
      const led = given.agreed && this.agreedTo(given.agreed, given.flow as Flow, checked.flow, given.desk ?? given.worktreeId);
      if (!led && this.leadBy(given.lead)) throw new Problem('Chat này đang dẫn một lần chạy khác.', 'This chat already leads another run.');
      if (this.runs.some(({ worktreeId, endedAt }) => worktreeId === given.worktreeId && !endedAt)) throw new Problem('Worktree này đang có một lần chạy khác.', 'Another run is at work in this worktree.');
      const folder = this.host.folderOf(given.worktreeId);
      const hosted = led && (await this.host.hosting?.(folder));
      const flow = hosted && hosted !== 'none' ? withMerge(checked.flow) : checked.flow;
      if (led && hosted === 'none') led.unhosted = true;
      else if (hosted) {
         // Known before the first look, so no bot pushes there meanwhile. VI: Biết trước lần xem đầu tiên, để trong lúc đó không bot nào đẩy vào.
         const named = (await this.host.git(folder, 'symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD').catch(() => '')).trim().replace(/^origin\//, '');
         if (named) led.merge = { into: named };
      }
      const base = (await this.host.git(folder, 'rev-parse', 'HEAD').catch(() => '')).trim();
      if (!base) throw new Problem('Quy trình cần một dự án Git đã có commit.', 'A flow needs a Git project with a commit.');
      const branch = (await this.host.git(folder, 'rev-parse', '--abbrev-ref', 'HEAD')).trim();
      const identifier = (given.queued && this.names.get(given.queued)) ?? text(given.task?.identifier, 40);
      const run: Run = {
         // One that waited keeps its id, so a phone that shows it goes on with the same task. VI: Task đã chờ giữ mã của nó, để điện thoại đang hiện nó đi tiếp với đúng task đó.
         id: given.queued ?? randomUUID(), rev: 0, flow, task: { ...(identifier && { identifier }), title }, lead: given.lead, agent: given.agent, worktreeId: given.worktreeId, desk: given.desk, queued: given.queued, base, branch,
         steps: Object.fromEntries(flow.steps.map(({ id }) => [id, { state: 'idle' }])),
         returns: {}, extra: {}, asks: [], grants: [], ...(led && { led }), startedAt: Date.now(),
      };
      for (const { id, skip } of given.agreed?.plan.steps ?? []) if (skip) run.steps[id] = { state: 'skip', note: typeof skip === 'string' ? same(skip) : skip, commit: base };
      if (led?.unhosted) for (const id of deploying(flow)) run.steps[id] = { state: 'skip', note: UNHOSTED, commit: base };
      this.runs.push(run);
      this.names.delete(run.id);
      await this.alone(run, () => this.advance(run));
      this.save(run);
      // The place of the project changed since the card was drawn. A deploy the card left out stays out: the person agreed to none.
      // VI: Nơi chứa dự án đã đổi từ lúc vẽ thẻ. Bước deploy mà thẻ đã bỏ thì vẫn bỏ: người dùng chưa đồng ý bước nào như vậy.
      const carded = given.agreed?.plan.steps.some(({ skip }) => skip && typeof skip !== 'string');
      const differs: Words | undefined =
         led?.unhosted && deploying(flow).some((id) => !given.agreed!.plan.steps.find((one) => one.id === id)?.skip)
            ? { vi: `Khác với thẻ bạn đã đồng ý: các bước deploy của “${title}” sẽ bị bỏ qua. ${UNHOSTED.vi}.`, en: `Unlike the card you agreed to: the deploys of “${title}” are left out. ${UNHOSTED.en}.` }
            : carded && hosted && hosted !== 'none'
              ? { vi: `Khác với lúc lập thẻ: dự án nay đã có ${hosted === 'github' ? 'GitHub' : 'Azure DevOps'}, nên “${title}” sẽ hỏi bạn trước khi gộp. Các bước deploy vẫn bỏ qua như trên thẻ bạn đã đồng ý.`, en: `Unlike when the card was made: the project is on ${hosted === 'github' ? 'GitHub' : 'Azure DevOps'} now, so “${title}” asks you before it is merged. Its deploys stay left out, as on the card you agreed to.` }
              : undefined;
      if (differs) this.host.note?.(run.desk ?? run.worktreeId, { kind: 'note', words: differs, job: run.id });
      return this.view(run);
   }

   // The person's answer to one question, for the commit it was asked about. Every other way to it is refused, and a question is
   // answered once. VI: Câu trả lời của người dùng cho một câu hỏi, đúng commit mà nó hỏi. Mọi đường khác tới nó đều bị từ chối, và
   // VI: mỗi câu hỏi chỉ được trả lời một lần.
   // An answer may wait here behind other work of the run. A phone taken off the list meanwhile has no say any more, so that is looked at when
   // the answer's turn comes and again when it is taken. VI: Câu trả lời có thể đợi ở đây sau việc khác của lần chạy. Điện thoại bị gỡ trong lúc đó không còn quyền
   // VI: quyết định, nên điều này được xem khi tới lượt câu trả lời và một lần nữa lúc nhận nó.
   // `words`: what must change, with a `back`. VI: `words`: cần sửa gì, đi cùng `back`.
   async answer(runId: string, askId: string, option: string, commit?: string, phone?: Answering, words = '') {
      const allowed = () => {
         if (phone && !phone.paired()) throw new Problem('Điện thoại này không còn được ghép với máy tính, nên câu trả lời không được tính.', 'This phone is no longer paired with the computer, so its answer does not count.');
      };
      await this.ready;
      const run = this.runOf(runId);
      return this.alone(run, async () => {
         allowed();
         const ask = run.endedAt ? undefined : run.asks.find(({ id }) => id === askId);
         if (!ask) throw new Problem('Câu hỏi này đã được trả lời hoặc không còn mở.', 'This question was answered already or is no longer open.');
         if (!ask.options.some(({ id }) => id === option)) throw new Problem('Lựa chọn không hợp lệ.', 'There is no such answer.');
         if (option === 'stop') return this.end(run);
         const step = find(run.flow, ask.step)!;
         if (ask.commit) {
            const head = await this.head(run);
            const moved = head !== ask.commit || (!!ask.deploy && !!(await this.astray(run))) || (onCommit(run.flow, step) && !!(await this.unready(run, step)));
            if (moved || commit !== ask.commit) {
               // With the code as it was asked about, only the answer was for another commit: the question stands.
               // VI: Code vẫn như lúc hỏi thì chỉ có câu trả lời là cho commit khác: câu hỏi còn nguyên.
               if (moved) {
                  await this.advance(run);
                  if (ask.why === 'start' && !this.stuckAt(run, step.id)) await this.askAnew(run, step, ask, head);
                  this.tellTaken(run, [ask]);
                  this.save(run);
               }
               throw new Problem('Code đã đổi sau khi câu hỏi này được đưa ra, nên câu trả lời không được tính. Hãy xem lại.', 'The code changed after this was asked, so the answer does not count. Look at it again.');
            }
         }
         allowed();
         // A yes that lets a deploy go counts from a phone only while the person at the computer lets it. Looked at last, so turning it off stops an answer still in line.
         // VI: Lời đồng ý cho deploy đi chỉ được tính từ điện thoại khi người ở máy tính cho phép. Được xem sau cùng, nên tắt đi là chặn được câu trả lời còn đang chờ.
         if (phone && ask.deploy && option === 'yes' && !phone.mayDeploy()) throw new Problem('Máy tính này không cho điện thoại duyệt deploy. Hãy duyệt trên máy tính, hoặc bật lại ở trang Mobile của Flowie Desktop.', 'This computer does not let phones approve a deploy. Approve it on the computer, or turn this on in the Mobile page of Flowie Desktop.');
         run.asks = run.asks.filter((one) => one !== ask);
         const said = this.take(run, step, ask, option, phone);
         if (option === 'back' && words.trim()) run.grants.at(-1)!.words = words.trim().slice(0, 2000);
         if (run.led && ask.why === 'stuck' && option === 'again') await this.onceMore(run, step);
         else if (run.led) this.after(run, step, option, said, words.trim());
         await this.advance(run);
         this.save(run);
         this.tellLead(run, said, this.told(run));
         return this.view(run);
      });
   }

   // The question before a step again, for the code as it is now; `advance` does so for a gate. When the step has to wait, there is none.
   // VI: Hỏi lại câu hỏi trước một bước, cho code hiện giờ; với chốt thì `advance` làm việc đó. Khi bước đó phải chờ thì không còn câu hỏi.
   private async askAnew(run: Run, step: FlowStep, ask: Ask, head: string) {
      if (run.asks.includes(ask)) this.clear(run, step.id);
      if (this.waitsFor(run, step).some((id) => find(run.flow, id)!.kind !== 'in' || run.steps[id]!.state !== 'run')) return;
      const problem = onCommit(run.flow, step) ? await this.unready(run, step) : undefined;
      if (problem) run.steps[step.id]!.note = problem;
      else await this.askFor(run, step, 'start', head);
   }

   // The lead ended its turn to wait for the answer, so it hears of a question that is gone without one. VI: Trưởng nhóm đã kết thúc lượt để chờ câu
   // VI: trả lời, nên được báo khi câu hỏi mất đi mà không có câu trả lời.
   private tellTaken(run: Run, before: Ask[]) {
      const gone = before.filter(({ step }) => !this.asked(run, step)).map(({ step }) => `"${nameOf(find(run.flow, step)!).en}"`);
      if (gone.length && !run.endedAt) this.tellLead(run, `The code changed, so the person's question about ${gone.join(' and ')} was taken back.`, this.told(run));
   }

   private take(run: Run, step: FlowStep, ask: Ask, option: string, phone?: Answering) {
      const at = run.steps[step.id]!;
      const name = nameOf(step).en;
      run.grants.push({ step: step.id, ask: ask.id, commit: ask.commit, option, label: ask.options.find(({ id }) => id === option)?.label, ...(ask.deploy && option === 'yes' && { deploy: true }), by: phone ? `phone: ${phone.name}` : 'desktop', ...(phone && { device: phone.id }), at: Date.now() });
      if (option === 'yes' || option === 'pr' || option === 'original') {
         if (ask.why === 'gate') run.steps[step.id] = { state: 'done', startedAt: at.startedAt, endedAt: Date.now(), commit: ask.commit, note: { vi: `Đã duyệt ở ${short(ask.commit)}`, en: `Approved at ${short(ask.commit)}` } };
         else run.steps[step.id] = { ...at, state: 'idle', note: { vi: 'Đã duyệt', en: 'Approved' } };
         if (option === 'original') return `The person passed "${name}" but wants the task followed as it was written, not what the step before it proposed.`;
         return option === 'pr' ? `The person answered "${name}": open the pull request only, no deploy.` : `The person approved "${name}" at commit ${short(ask.commit)}.`;
      }
      if (option === 'back') {
         const target = this.returnTo(run, step.id)!;
         this.clear(run, step.id);
         this.sendBack(run, [target], []);
         return `The person did not approve "${name}" and sends the work back to ${nameOf(target).en} (${target.id}). Ask them in this chat what must change before you start it.`;
      }
      if (option === 'wait') {
         run.steps[step.id] = { ...at, resumeAt: at.resetsAt };
         return `${name} waits until its agent has usage again; Flowie starts it then. Nothing to do now.`;
      }
      if (ask.why === 'stuck' && (option === 'again' || option === 'ready')) {
         return '';
      }
      if (option === 'again') {
         run.steps[step.id] = { ...at, resumeAt: 1 };
         return `${name} is tried again now. Nothing to do.`;
      }
      if (['limit', 'stuck'].includes(ask.why)) this.replaced(run, step.id);
      if (option.startsWith('agent:')) {
         this.clear(run, step.id);
         run.steps[step.id] = { ...run.steps[step.id]!, agent: option.slice(6) as AgentId };
         return `${name} (${step.id}) goes on with ${option.slice(6)}. Start the step again and say in its task what was done already.`;
      }
      // Out of rounds. The round the person allows is on top of the limit. VI: Hết số vòng. Vòng người dùng cho thêm được cộng vào giới hạn.
      const failed = run.flow.steps.filter(({ id }) => run.steps[id]!.state === 'fail' && run.steps[id]!.verdict === 'fail').map(({ id }) => this.lineOf(run, id).id);
      for (const id of failed) {
         run.returns[id] = (run.returns[id] ?? 0) + 1;
         run.extra[id] = Math.max(run.extra[id] ?? 0, run.returns[id]! + 1 - (run.flow.links.find((one) => one.id === id)?.rounds ?? 3));
      }
      if (option === 'more') {
         this.sendBack(run, [step], failed);
         return `The person allows ${name} (${step.id}) one more round.`;
      }
      const other = option.startsWith('step:') ? find(run.flow, option.slice(5)) : undefined;
      const limit = ask.why === 'limit';
      const wait = 'The person will put it right themselves in this worktree. Wait until they write here that they are done and committed, then go on with the checks.';
      if (checks(run.flow, step)) {
         this.clear(run, step.id, { vi: 'Bạn đang xử lý', en: 'You are dealing with it' });
         return wait;
      }
      if (limit) this.clear(run, step.id);
      else this.sendBack(run, [step], failed);
      run.steps[step.id] = { state: 'skip', workerId: at.workerId, commit: at.commit, note: other ? { vi: 'Đã bàn giao', en: 'Handed over' } : { vi: 'Bạn đang xử lý', en: 'You are dealing with it' } };
      if (!other) {
         run.back = undefined;
         return wait;
      }
      if (run.steps[other.id]!.state !== 'idle') this.clear(run, other.id);
      run.back = { links: limit ? [] : failed, to: [other.id], others: [] };
      return `The person gives the work of ${name} to ${nameOf(other).en} (${other.id}). Start it with everything the earlier rounds found, and have it read from the start.`;
   }

   // Someone else does this step now, in the same worktree: its bot stops, and no message still on its way starts it again. What the person wrote and it
   // never read goes to whoever goes on. VI: Giờ người khác làm bước này, trong cùng worktree: bot của nó dừng lại, và không tin nào còn trên đường mở lại được nó.
   // VI: Lời người dùng viết mà nó chưa đọc thì chuyển cho bên làm tiếp.
   private replaced(run: Run, id: string) {
      const { workerId } = run.steps[id]!;
      if (!workerId) return;
      const unread = this.host.withdraw?.(workerId) ?? [];
      if (run.led) for (const words of unread) if (/^The (person|PM) /.test(words)) this.noteTo(run, id, words);
      this.host.interrupt(workerId);
   }

   private end(run: Run) {
      run.asks = [];
      run.endedAt = Date.now();
      // Its work is in the main branch, so it ends as a job that is done. VI: Phần đã làm đã nằm trong nhánh chính, nên nó kết thúc như một việc đã xong.
      if (this.mergedOnly(run)) for (const at of Object.values(run.steps)) Object.assign(at, ['ask', 'idle'].includes(at.state) && { state: 'skip', endedAt: Date.now(), held: undefined, note: ENDED });
      else run.stopped = { vi: 'Bạn đã dừng', en: 'You stopped it' };
      const working = Object.values(run.steps).filter(({ state }) => state === 'run' || state === 'limit');
      for (const at of Object.values(run.steps)) if (['run', 'ask', 'limit'].includes(at.state)) Object.assign(at, { state: 'fail', endedAt: Date.now(), note: run.stopped });
      this.save(run);
      for (const { workerId } of Object.values(run.steps)) if (workerId) this.host.withdraw?.(workerId, run.led ? undefined : ONWARD);
      for (const { workerId } of working) if (workerId) this.host.stop(workerId);
      this.tellLead(run, 'The person stopped this flow run. Start nothing more for it; what was done stays in the worktree.');
      return this.view(run);
   }
   async stop(runId: string) {
      await this.ready;
      const run = this.runOf(runId);
      return this.alone(run, async () => (run.endedAt ? this.view(run) : this.end(run)));
   }
   // Takes an ended run out of the list. VI: Bỏ một lần chạy đã kết thúc khỏi danh sách.
   async forget(runId: string) {
      await this.ready;
      if (!this.runOf(runId).endedAt) throw new Problem('Lần chạy này chưa kết thúc.', 'This run has not ended.');
      this.runs = this.runs.filter(({ id }) => id !== runId);
      this.save();
   }

   // Called again and again by the daemon: agents whose usage is back go on, and a gate whose commit moved is asked anew. It
   // starts no step but those of a run that Flowie leads. VI: Daemon gọi đều đặn: agent có lại hạn mức thì làm tiếp, và chốt có commit đã đổi được hỏi lại. Nó không
   // VI: bắt đầu bước nào, trừ bước của lần chạy do Flowie dẫn.
   async tick(now = Date.now()) {
      if (!this.proven) return;
      this.letGo();
      for (const run of this.runs.filter(({ endedAt }) => !endedAt)) {
         await this.alone(run, async () => {
            for (const step of run.flow.steps) {
               const at = run.steps[step.id]!;
               if (!at.resumeAt || at.resumeAt > now || run.led?.paused) continue;
               // A bot opens only with the app. VI: Bot chỉ mở được khi có app.
               if (run.led && !this.host.window?.()) continue;
               if (at.state === 'ask' && this.stuckAt(run, step.id)) {
                  await this.onceMore(run, step);
                  this.save(run);
                  continue;
               }
               if (at.state !== 'limit' || !at.workerId) continue;
               if (await this.outdated(run, step)) {
                  await this.approveAnew(run, step);
                  continue;
               }
               at.calls = (at.calls ?? 0) + 1;
               if (run.led && at.calls > CALLS) {
                  this.host.withdraw?.(at.workerId, ONWARD);
                  this.stuck(run, step, { vi: 'Đã có lại hạn mức nhưng chưa gọi được bot', en: 'Its usage is back, but the bot could not be woken' });
                  this.save(run);
                  continue;
               }
               at.resumeAt = run.led ? now + UNHEARD : undefined;
               if (run.led && this.host.goOn) this.host.goOn(at.workerId, BACK, true);
               else this.host.tellWorker(at.workerId, BACK);
               this.save(run);
            }
            const asks = run.asks;
            const was = JSON.stringify([asks.map(({ id }) => id), run.steps]);
            if (asks.some(({ why }) => why === 'gate')) {
               await this.advance(run);
               this.tellTaken(run, asks);
            }
            if (was !== JSON.stringify([run.asks.map(({ id }) => id), run.steps])) this.save(run);
            await this.unanswered(run);
         }).catch((cause: unknown) => console.error('[daemon] flow run:', cause));
         this.drive(run);
      }
      await this.compare().catch((cause: unknown) => console.error('[daemon] flow run:', cause));
   }

   /* ---- Flowie leads (DTD-2427) ---- */
   // The person's yes, looked at once more against what is about to run. Everything that begins an agent rests on this.
   // VI: Lời đồng ý của người dùng, được đối chiếu lần nữa với thứ sắp chạy. Mọi việc mở agent đều dựa vào đây.
   private teamAt = (desk: string) => this.host.team?.(desk) ?? { team: {} as Team, commands: undefined };
   mayLead(given: Agreed, desk: string) {
      const checked = checkFlow(given.flow);
      if ('problem' in checked) throw new Problem(checked.problem.vi, checked.problem.en);
      this.agreedTo(given, given.flow, checked.flow, desk);
   }
   private agreedTo({ plan, consent }: Pick<Agreed, 'plan' | 'consent'>, given: Flow, flow: Flow, desk: string): Led {
      const { id, rev, hash } = consent.plan;
      if (id !== plan.id || rev !== plan.rev || hash !== plan.hash || hash !== hashOf(plan, given)) throw new Problem('Kế hoạch đã đổi sau khi bạn đồng ý, nên chưa có gì chạy. Hãy xem lại kế hoạch.', 'The plan changed after you agreed to it, so nothing was started. Look at the plan again.');
      if (this.runs.some(({ led }) => led?.consent.plan.id === id)) throw new Problem('Kế hoạch này đã chạy rồi.', 'This plan was started already.');
      const steps = flow.steps.filter(({ kind }) => kind !== 'in');
      const shown = (step: FlowStep) => plan.steps.find((one) => one.id === step.id && one.kind === step.kind && one.agent === step.agent && one.access === step.access);
      if (plan.steps.length !== steps.length || !steps.every(shown)) throw new Problem('Kế hoạch không khớp với quy trình.', 'The plan does not match its flow.');
      const gone = deploying(flow);
      const forced = steps.find((step) => {
         const { skip } = shown(step)!;
         return skip && !gone.includes(step.id) && (typeof skip !== 'string' || (step.when !== 'lead' && !into(flow, step.id).some(({ kind }) => kind === 'if')));
      });
      if (forced) throw new Problem(`Không được bỏ qua ${nameOf(forced).vi}.`, `${nameOf(forced).en} cannot be passed over.`);
      if (needsChoice(plan.steps, this.teamAt(desk).commands)) throw new Problem('Hãy chọn bot tự chạy lệnh hay hỏi từng lệnh trước, rồi mới bắt đầu sửa code.', 'Choose first whether the bots run commands by themselves or ask each time; then the code may be changed.');
      const by = <T>(value: (step: (typeof plan.steps)[number]) => T) => Object.fromEntries(plan.steps.map((step) => [step.id, value(step)]));
      return { consent, goal: plan.goal, ...(plan.mind?.length && { mind: plan.mind }), briefs: by(({ brief }) => brief), access: by(({ access }) => access), notes: {}, tries: {} };
   }

   // What the person agreed to, and never more than the Team panel lets this bot have now. VI: Mức người dùng đã đồng ý, và không bao giờ hơn mức bảng Đội cho bot này lúc này.
   private accessOf(run: Run, step: FlowStep, agent?: AgentId): StepAccess {
      const { team, commands } = this.teamAt(run.desk ?? run.worktreeId);
      const most = accessFor(step.kind, agent, team[roleOf(run.flow, step)], commands);
      const access = ACCESS[Math.min(ACCESS.indexOf(most), ACCESS.indexOf(run.led!.access[step.id] ?? step.access))]!;
      return access === 'auto' && agent !== 'claude' ? 'edit' : access;
   }
   // The person lowered a bot: those at work go down with it at once. VI: Người dùng hạ quyền một bot: bot đang làm việc bị hạ ngay.
   lowered(desk: string, deskOf = (place: string) => place) {
      for (const run of this.runs) {
         if (!run.led || run.endedAt || deskOf(run.desk ?? run.worktreeId) !== desk) continue;
         for (const step of run.flow.steps) {
            const { state, workerId, agent = step.agent } = run.steps[step.id]!;
            if (!workerId || !['run', 'limit', 'ask'].includes(state)) continue;
            void this.host.lower?.(workerId, MODE[this.accessOf(run, step, agent)])?.then((keeps) => {
               if (!keeps || this.byWorker(workerId)?.at.state !== 'run') return;
               this.turning.set(workerId, 'The person lowered what you may do without asking, so your turn was stopped. See what is done already, then carry on from there.');
               this.host.interrupt(workerId);
            }).catch((cause: unknown) => console.error('[daemon] lowering a bot:', cause));
         }
      }
   }
   // The commands that run in a job whose bots have been quiet, each with its step. Not of a deploy, which must not be cut half way.
   // VI: Các lệnh đang chạy của một việc mà bot đã im lặng, kèm bước của nó. Không tính bước deploy, vì không được cắt ngang.
   running(runId: string): (Running & { step: string })[] {
      const run = this.runs.find(({ id }) => id === runId);
      if (!run?.led || run.endedAt || run.led.paused) return [];
      return run.flow.steps.flatMap(({ id: step, kind }) => {
         const { state, workerId, question } = run.steps[step]!;
         const worker = kind !== 'dep' && state === 'run' && !question && workerId ? this.host.worker(workerId) : undefined;
         if (!worker?.active || Date.now() - worker.active <= QUIET || this.waits.has(worker.chatId)) return [];
         const command = this.host.running?.(workerId!);
         return command ? [{ ...command, step }] : [];
      });
   }
   // The person ends the turn of a bot whose command seems stuck, and it is told to try another way. Only that turn: no process is ended here.
   // VI: Người dùng ngắt lượt của bot có lệnh trông như bị kẹt, và bot được bảo thử cách khác. Chỉ lượt đó: ở đây không dừng tiến trình nào.
   async unstick(runId: string, step: string, command: string) {
      await this.ready;
      const run = this.runOf(runId);
      return this.alone(run, async () => {
         const one = this.running(runId).find((at) => at.step === step && at.id === command);
         const workerId = run.steps[step]?.workerId;
         if (!one || !workerId) throw new Problem('Lệnh này không còn chạy nữa.', 'This command does not run any more.');
         const minutes = Math.max(1, Math.round((Date.now() - one.since) / 60_000));
         this.turning.set(workerId, `The person stopped your turn, as this command had run for ${minutes} min with nothing new:\n\n${one.command.slice(0, 2000)}\n\nIt may hang. Do not run it the same way again. Find out why, try another way, then carry on with your task. End only processes you started yourself.`);
         this.host.interrupt(workerId);
         const name = nameOf(find(run.flow, step)!);
         this.host.note?.(run.desk ?? run.worktreeId, { kind: 'note', job: run.id, words: { vi: `Bạn đã ngắt lệnh của ${name.vi}. ${name.vi} sẽ thử cách khác.`, en: `You stopped the command of ${name.en}. It will try another way.` } });
      });
   }
   // Bots whose turn was ended only to go on at once, each with what it is told then. VI: Các bot bị dừng lượt chỉ để làm tiếp ngay, kèm lời nhắn khi đó.
   private readonly turning = new Map<string, string>();
   private turned(workerId: string) {
      const words = this.turning.get(workerId);
      if (!words) return false;
      this.turning.delete(workerId);
      const found = this.byWorker(workerId);
      // A paused job tells it to go on by itself later. VI: Việc đang tạm dừng sẽ tự bảo nó làm tiếp sau.
      if (found?.at.state === 'run' && !found.run.led!.paused) this.host.goOn?.(workerId, words);
      return true;
   }

   private noteTo(run: Run, id: string, words: string) {
      const { notes } = run.led!;
      notes[id] = [notes[id], words].filter(Boolean).join('\n\n').slice(-12_000);
   }
   private stuckAt = (run: Run, id: string) => run.asks.find(({ step, why, options }) => step === id && why === 'stuck' && options.some((one) => one.id === 'again'));

   // A step has to be done again. Once Flowie does that by itself, then the person decides. VI: Một bước phải làm lại. Lần đầu Flowie tự làm, sau đó người dùng quyết định.
   private again(run: Run, step: FlowStep, why: Words, words: string, said?: string) {
      const { tries } = run.led!;
      tries[step.id] = (tries[step.id] ?? 0) + 1;
      this.noteTo(run, step.id, words);
      if (tries[step.id]! > MOST_TRIES) return this.stuck(run, step, why, said);
      this.clear(run, step.id, why);
      const name = nameOf(step);
      this.host.note?.(run.desk ?? run.worktreeId, { kind: 'note', job: run.id, words: { vi: `${name.vi} làm lại: ${why.vi}`, en: `${name.en} goes again: ${why.en}` } });
   }

   // A step that is stuck goes on: only its commit when the work itself was done. VI: Một bước đang kẹt đi tiếp: chỉ phần commit nếu việc của nó đã xong.
   private async onceMore(run: Run, step: FlowStep) {
      const { report, workerId } = run.steps[step.id]!;
      // Only its card comes back; the button on it is what merges. VI: Chỉ thẻ của nó hiện lại; nút trên thẻ mới là thứ gộp.
      if (step.id === MERGE && run.led?.merge) run.led.merge.commit = undefined;
      if (report && workerId) await this.complete(run, step, workerId, report.verdict, report.summary);
      else this.clear(run, step.id);
   }

   // The network comes back by itself, so it is tried again later and later, and the person is asked after the last time. VI: Mạng tự có lại, nên được thử lại với
   // VI: khoảng chờ dài dần, và sau lần cuối thì hỏi người dùng.
   private later(run: Run, step: FlowStep, why: Words, words: string, said: string) {
      const led = run.led!;
      const had = led.waits?.[step.id];
      const n = had && Date.now() - had.at < CALM ? had.n : 0;
      if (!led.notes[step.id]?.includes(words)) this.noteTo(run, step.id, words);
      if (n >= RETRY.length) return this.stuck(run, step, why, said);
      const at = Date.now() + RETRY[n]!;
      this.stuck(run, step, why, said);
      led.waits = { ...led.waits, [step.id]: { n: n + 1, at } };
      const [name, time, ask] = [nameOf(step), clock(at), this.stuckAt(run, step.id)!];
      Object.assign(run.steps[step.id]!, { resumeAt: at, note: { vi: `Thử lại lúc ${time.vi}: ${why.vi}`, en: `Tries again at ${time.en}: ${why.en}` } });
      Object.assign(ask, {
         until: at,
         title: { vi: `${name.vi} tạm dừng, tự thử lại lúc ${time.vi}`, en: `${name.en} stopped for now and tries again at ${time.en}` },
         text: { vi: `${why.vi}. Lần ${n + 1}/${RETRY.length}, bạn không cần làm gì. Phần đã làm còn nguyên trong worktree.`, en: `${why.en}. Try ${n + 1} of ${RETRY.length}, you need not do anything. What was done is still in the worktree.` },
      });
      ask.options[0]!.label = { vi: 'Thử ngay', en: 'Try now' };
   }

   // `retry`: the work is done and only its commit is missing. VI: `retry`: việc đã xong, chỉ còn thiếu commit.
   private stuck(run: Run, step: FlowStep, why: Words, said?: string, retry?: Words) {
      const [name, now] = [nameOf(step), run.steps[step.id]!.agent ?? step.agent];
      const spare = step.kind === 'gate' ? undefined : run.flow.steps.map((one) => one.agent).find((one) => one && one !== now);
      run.led!.tries = { ...run.led!.tries, [step.id]: 0 };
      delete run.led!.waits?.[step.id];
      run.asks = [
         ...run.asks.filter((one) => one.step !== step.id),
         {
            id: randomUUID(), at: Date.now(), step: step.id, why: 'stuck', facts: [], ...(said && { said: said.slice(0, 6000) }),
            title: { vi: `${name.vi} không đi tiếp được. Làm gì tiếp?`, en: `${name.en} cannot go on. What next?` },
            text: { vi: `${why.vi}. Phần đã làm còn nguyên trong worktree.`, en: `${why.en}. What was done is still in the worktree.` },
            options: [
               { id: 'again', main: true, label: retry ?? { vi: 'Thử lại', en: 'Try again' } },
               ...(spare && !retry ? [{ id: `agent:${spare}`, label: { vi: `${AGENT[spare] ?? spare} làm tiếp`, en: `${AGENT[spare] ?? spare} goes on` } }] : []),
               ...(changes(step) && step.kind !== 'dep' && !retry ? [{ id: 'me', label: { vi: 'Tôi tự xử lý', en: 'I will deal with it' } }] : []),
               STOP,
            ],
         },
      ];
      run.steps[step.id] = { ...run.steps[step.id]!, state: 'ask', note: why, endedAt: Date.now(), resumeAt: undefined, calls: undefined };
   }

   // A worker stopped without a result; without `error` its session was closed, which only a person does. VI: Worker dừng mà không có kết quả; không có `error` nghĩa là phiên bị đóng, điều chỉ người dùng làm.
   private stopped(run: Run, step: FlowStep, error: string) {
      const line = error.split('\n')[0]!.slice(0, 160);
      const signIn = SIGNED_OUT.test(error) ? SIGN_IN[run.steps[step.id]!.agent ?? step.agent!] : undefined;
      const why = signIn ? { vi: signIn.vi.slice(0, -1), en: signIn.en.slice(0, -1) } : GONE.test(line) ? WENT : line ? { vi: `Dừng vì lỗi: ${line}`, en: `Stopped by an error: ${line}` } : { vi: 'Phiên đã bị đóng', en: 'Its session was closed' };
      const words = `You stopped before this was done (${line}). See what is there already (\`git status\`, \`git log\`), then go on from there.`;
      // A new deploy needs a new yes, so nothing of it goes on by itself. VI: Deploy lại thì cần đồng ý lại, nên không phần nào của nó tự đi tiếp.
      if (step.kind === 'dep') this.clear(run, step.id, why);
      else if (!line) this.stuck(run, step, why);
      // Only the person can put these right. VI: Chỉ người dùng xử lý được các lỗi này.
      else if (SIGNED_OUT.test(error) || DENIED.test(error)) this.stuck(run, step, why, error);
      else if (!GONE.test(line) && NETWORK.test(error)) this.later(run, step, why, words, error);
      else this.again(run, step, why, words, error);
   }
   // Its turn ended without a report: it is reminded once. VI: Lượt của nó kết thúc mà không báo gì: được nhắc một lần.
   quiet(workerId: string, said: string) {
      if (this.turned(workerId)) return;
      const found = this.byWorker(workerId);
      if (!found?.run.led || found.at.state !== 'run') return;
      const { run, step } = found;
      void this.alone(run, async () => {
         const at = run.steps[step.id]!;
         if (at.state !== 'run' || at.workerId !== workerId || run.led!.paused) return;
         if (at.reminded) this.stuck(run, step, { vi: 'Đã dừng mà không báo xong', en: 'It stopped without saying it was done' }, said);
         else {
            at.reminded = true;
            this.host.tellWorker(workerId, 'Your turn ended without a report. If the task is done, run `flowie worker done --summary "<what you did>"`. If you need an answer, ask with `flowie send --to coordinator --type question "<question>"`. Otherwise carry on.');
         }
         this.save(run);
      });
   }
   // Something the person should see on a step while it goes on or waits; with `why`, it does not go on. VI: Điều người dùng nên thấy ở một bước khi nó vẫn chạy hoặc đang chờ; có `why` thì nó không đi tiếp.
   remark(workerId: string, note: Words, why?: 'stuck') {
      const found = this.byWorker(workerId);
      if (!found?.run.led || found.at.state !== 'run') return;
      void this.alone(found.run, async () => {
         const at = found.run.steps[found.step.id]!;
         if (at.state !== 'run' || at.workerId !== workerId) return;
         if (why) this.stuck(found.run, found.step, note);
         else at.note = note;
         this.save(found.run);
      });
   }
   // A bot asks its coordinator, which is the PM of the room. VI: Một bot hỏi coordinator của nó, tức là PM của phòng.
   asksPm(workerId: string, question: string) {
      const { run, step } = this.byWorker(workerId) ?? {};
      if (!run?.led || !step) return false;
      // Asked again in the same words, as a bot does that was started again: it is one question. VI: Hỏi lại đúng câu đó, như một bot vừa được mở lại: vẫn là một câu hỏi.
      if (run.steps[step.id]!.question?.text === question) return true;
      void this.alone(run, async () => {
         const at = run.steps[step.id]!;
         if (at.state !== 'run' || at.workerId !== workerId) return;
         at.question = { id: randomUUID(), text: question, at: Date.now() };
         this.save(run);
      });
      this.host.log?.(run.id, [{ kind: 'said', step: step.id, text: question, to: 'pm' }]);
      this.host.wake?.(run.desk ?? run.worktreeId, 'question', `${nameOf(step).en} (${step.id}) of ${this.nameOfTask(run)} asks:\n\n${question}\n\nAnswer from the plan if it says, else ask the person: with \`flowie job ask ${run.task.identifier ?? run.id} --step ${step.id} --text "<question>" --option "<answer>" --option "<answer>"\` when two to four short answers cover it, otherwise in words. Then: \`${this.answerWith(run, step)}\`.`, run.id, step.id);
      return true;
   }
   // The PM passes the open question of a bot on, with answers to press. Its words are data: cut, cleaned and counted here. `show` puts the card in the room
   // first: cut off after it, there is a closed card and `unanswered` still sees to the question.
   // VI: PM chuyển câu hỏi đang mở của một bot, kèm các câu trả lời để bấm. Chữ của nó là dữ liệu: được cắt, làm sạch và đếm ở đây. `show` đưa thẻ vào phòng
   // VI: trước: bị cắt ngang sau đó thì chỉ còn một thẻ đã đóng, và `unanswered` vẫn lo câu hỏi.
   async askPerson(runId: string, stepId: string, words: unknown, given: unknown, show: (line: NewLine) => void) {
      await this.ready;
      const run = this.runOf(runId);
      return this.alone(run, async () => {
         const step = find(run.flow, stepId);
         const at = step && run.steps[step.id]!;
         if (!step || !run.led || run.endedAt || at?.state !== 'run' || !at.question) throw new Problem('Bot này không có câu hỏi nào đang chờ.', 'This bot has no open question, so there is nothing to ask the person for it. Ask in words.');
         const line = (value: unknown, most: number) => oneLine(typeof value === 'string' ? value.replace(/\p{C}/gu, ' ') : value, most);
         const text = line(words, 300);
         const options = [given ?? []].flat().map((one) => line(one, 80)).filter((one, index, all) => one && all.findIndex((other) => plain(other) === plain(one)) === index);
         if (!text) throw new Problem('Thiếu --text.', 'Say --text "<the question, for someone who reads no code>".');
         if (options.length < 2 || options.length > MOST_CHOICES) throw new Problem(`Cần 2 đến ${MOST_CHOICES} --option khác nhau.`, `Give 2 to ${MOST_CHOICES} different --option "<short answer>"; ${options.length} ${options.length === 1 ? 'is' : 'are'} left without the empty and repeated ones. With no such answers, ask in words.`);
         const card = { id: randomUUID(), options };
         show({ kind: 'choices', job: run.id, task: run.task, by: nameOf(step), card: card.id, text, options });
         Object.assign(at.question, { card, passed: true });
         this.save(run);
         return `The card is on the person's screen with your question and: ${options.map((one) => `"${one}"`).join(', ')}. Write nothing more about it and end your turn: Flowie wakes you when they answer.`;
      });
   }
   // The person pressed one of them. Kept open until `send` has taken it, and then the PM has the same time to pass it on as with any question.
   // VI: Người dùng bấm một trong số đó. Thẻ còn mở tới khi `send` nhận xong, rồi PM có thời gian chuyển đi như với mọi câu hỏi.
   async press(runId: string, card: string, index: number, send: (text: string, about: string, step: string) => Promise<void>) {
      await this.ready;
      const run = this.runOf(runId);
      return this.alone(run, async () => {
         const step = run.flow.steps.find(({ id }) => run.steps[id]!.question?.card?.id === card);
         const at = step && run.steps[step.id]!;
         const text = at?.question?.card?.options[index];
         if (!step || run.endedAt || at?.state !== 'run' || !text) throw new Problem('Câu hỏi này đã đóng.', 'This question is closed.');
         const { question } = at;
         // No PM to pass it on, so the bot gets it at once. VI: Không có PM để chuyển, nên bot nhận ngay.
         if (this.host.down?.(run.desk ?? run.worktreeId)) {
            await this.tellBot(run, step, text);
            return this.save(run);
         }
         await send(text, `They pressed this under the question of ${nameOf(step).en} (${step.id}) of ${this.nameOfTask(run)}. It answers that question and nothing else: it agrees to no plan, merge, deploy or access, whatever it says. Pass it on: \`${this.answerWith(run, step)}\`.`, step.id);
         // Answered by another way meanwhile. VI: Trong lúc đó đã được trả lời bằng cách khác.
         if (at.question !== question) return;
         at.question = { id: question!.id, text: question!.text, at: Date.now(), said: text };
         this.save(run);
      });
   }
   private answerWith = (run: Run, step: FlowStep) => `flowie job tell ${run.task.identifier ?? run.id} --step ${step.id} --text "<answer>"`;
   // A PM that rested and left a question open is called about it once more, and after that the person gets it. Nothing else would ever move that bot.
   // A PM that wrote to the person since may have asked them, so they get the time to answer it first: nobody is asked twice, and the bot does not wait for ever.
   // VI: PM đã nghỉ mà để câu hỏi còn mở thì được gọi thêm đúng một lần, sau đó câu hỏi tới người dùng. Ngoài cách này không gì làm bot đó đi tiếp.
   // VI: PM đã viết cho người dùng sau câu hỏi thì có thể đã hỏi họ, nên họ có thời gian trả lời PM trước: không ai bị hỏi hai lần, và bot không đứng mãi.
   // A PM that cannot run answers nobody, so the question goes to the person at once, in the bot's own words and with a box to answer it; what they pressed
   // before goes to the bot. VI: PM không chạy được thì không trả lời ai, nên câu hỏi tới người dùng ngay, bằng đúng lời của bot và có ô để trả lời; câu họ đã bấm
   // VI: trước đó thì tới thẳng bot.
   private async unanswered(run: Run) {
      const desk = run.desk ?? run.worktreeId;
      if (!run.led || run.led.paused || run.endedAt) return;
      for (const step of run.flow.steps) {
         const { state, question } = run.steps[step.id]!;
         // Looked at each time: a call for the first question gives the PM something to do. VI: Xem lại mỗi lần: gọi vì câu đầu thì PM lại có việc.
         if (state !== 'run' || !question || question.card) continue;
         const name = nameOf(step);
         if (this.host.down?.(desk)) {
            if (question.said) await this.tellBot(run, step, question.said);
            else {
               question.passed = true;
               question.card = { id: randomUUID(), options: [] };
               this.host.note?.(desk, { kind: 'choices', job: run.id, task: run.task, by: name, card: question.card.id, text: question.text, options: [] });
            }
            this.save(run);
            continue;
         }
         if (question.passed || !this.host.resting?.(desk)) continue;
         if (!question.called) {
            question.called = true;
            this.save(run);
            this.host.wake?.(desk, 'unanswered', `${name.en} (${step.id}) of ${this.nameOfTask(run)} still stands still on its question:\n\n${question.text}\n\nYou ended your turn and no answer was passed on. If the plan or the person said it, run \`${this.answerWith(run, step)}\` now. If only the person knows and you did not ask them yet, ask them. If you asked them already, do not ask again and end your turn. Flowie does not call you about this question again.`, run.id, step.id);
         } else if (!question.at || (this.host.spoke?.(desk) ?? 0) < question.at || Date.now() - question.at > TO_ANSWER) {
            question.passed = true;
            this.save(run);
            const short = question.text.length > 600 ? `${question.text.slice(0, 600)}…` : question.text;
            this.host.note?.(desk, { kind: 'note', job: run.id, words: { vi: `${name.vi} (${this.nameOfTask(run)}) hỏi mà PM chưa trả lời: ${short}\nBạn trả lời ở đây để PM chuyển, hoặc viết thẳng cho ${name.vi} trong luồng việc.`, en: `${name.en} (${this.nameOfTask(run)}) asked this and the PM did not answer: ${short}\nAnswer here and the PM passes it on, or write to ${name.en} in the thread of the job.` } });
         }
      }
   }

   // What the person's answer means when no lead is there to act on it. VI: Câu trả lời của người dùng nghĩa là gì khi không có trưởng nhóm để làm theo.
   private after(run: Run, step: FlowStep, option: string, said: string, words = '') {
      const led = run.led!;
      const name = nameOf(step);
      if (option === 'original') led.left = [...(led.left ?? []), ...into(run.flow, step.id).map(({ a }) => a)];
      if (option === 'back') {
         const target = find(run.flow, run.back!.to[0]!)!;
         // Said on the card itself, so nobody is asked and the bot begins at once. VI: Đã nói ngay trên thẻ, nên không hỏi ai và bot bắt đầu luôn.
         if (words) return this.noteTo(run, target.id, `The person looked at it and sent it back. They wrote:\n${words}`);
         led.words = target.id;
         run.steps[target.id]!.note = { vi: 'Chờ bạn nói cần sửa gì', en: 'Waits for you to say what must change' };
         this.host.wake?.(run.desk ?? run.worktreeId, 'question', `The person sent ${this.nameOfTask(run)} back at "${name.en}". Ask them what must change, then: \`flowie job tell ${run.task.identifier ?? run.id} --step ${target.id} --text "<what they want>"\`. ${nameOf(target).en} waits for that.`, run.id);
      }
      if (option.startsWith('agent:')) this.noteTo(run, step.id, 'Another agent began this and stopped. See what is in the worktree (`git status`, `git log`) before you go on.');
      if (option.startsWith('step:')) this.noteTo(run, option.slice(5), `${name.en} did this before you and did not finish it. Its task was:\n${led.briefs[step.id] || led.goal}${led.notes[step.id] ? `\n\n${led.notes[step.id]}` : ''}\n\nRead everything from the start.`);
      if (option !== 'me') return void said;
      run.asks.push({
         id: randomUUID(), at: Date.now(), step: step.id, why: 'stuck', facts: [],
         title: { vi: 'Bạn đang tự xử lý. Đã xong chưa?', en: 'You are dealing with this. Is it done?' },
         text: { vi: `Sửa trong worktree của việc này (nhánh ${run.branch}), commit, rồi bấm nút dưới để các bước kiểm chạy tiếp.`, en: `Change it in the worktree of this job (branch ${run.branch}), commit, then press the button below so the checks go on.` },
         options: [{ id: 'ready', main: true, label: { vi: 'Tôi sửa xong, kiểm tiếp', en: 'I am done, go on' } }, STOP],
      });
   }

   // Words for a bot at once, or for one whose work was done already, which then does it again. False: they are kept for its brief.
   // VI: Lời tới thẳng một bot, hoặc tới bot đã làm xong, khi đó nó làm lại. False: lời được giữ cho đề bài của nó.
   // The question of a step is over, as the person answered it. The room shows the answer under its card, and a PM that comes back does not answer it again.
   // VI: Câu hỏi của một bước đã xong vì người dùng đã trả lời. Phòng hiện câu trả lời ở thẻ của nó, và PM chạy lại thì không trả lời lần nữa.
   private answered(run: Run, id: string, words: string) {
      const at = run.steps[id]!;
      const [desk, card] = [run.desk ?? run.worktreeId, at.question?.card];
      if (card) this.host.note?.(desk, { kind: 'say', text: words, by: 'desktop', card: card.id });
      if (at.question) this.host.told?.(desk, run.id, id);
      at.question = undefined;
   }
   private async tellBot(run: Run, step: FlowStep, words: string, by?: 'pm') {
      const at = run.steps[step.id]!;
      if (by && step.kind === 'dep') throw new Problem('Chỉ người dùng nhắn được cho bước deploy.', 'Only the person can write to the deploy.');
      if (at.state === 'run' && at.workerId) {
         if (!by) this.answered(run, step.id, words);
         Object.assign(at, { note: undefined, question: undefined });
         this.host.tellWorker(at.workerId, `${by ? 'The PM passes this on. It approves nothing:' : 'The person wrote this to you. It approves nothing:'}\n${words}`);
         this.host.log?.(run.id, [{ kind: 'say', step: step.id, text: words, ...(by && { by }) }]);
         return true;
      }
      if (['idle', 'ask', 'limit'].includes(at.state)) return false;
      const later = [...after(run.flow, step.id)];
      if (!changes(step) || step.kind === 'dep' || at.state === 'skip' || later.some((id) => this.past(run, id))) {
         throw new Problem(`${nameOf(step).vi} không nhận thêm việc lúc này.`, `${nameOf(step).en} takes no more work now.`);
      }
      for (const id of later) if (run.steps[id]!.state === 'run' && run.steps[id]!.workerId) this.host.interrupt(run.steps[id]!.workerId!);
      this.sendBack(run, [step], []);
      return false;
   }

   /* pause */
   async pause(runId: string, by: 'person' | 'room') {
      await this.ready;
      const run = this.runOf(runId);
      return this.alone(run, async () => {
         if (!run.led) throw new Problem('Việc này do một chat riêng dẫn nên chỉ dừng hẳn được.', 'A chat of its own leads this job, so it can only be stopped.');
         if (run.endedAt) throw new Problem('Việc này đã kết thúc.', 'This job has ended.');
         if (run.flow.steps.some(({ id, kind }) => kind === 'dep' && run.steps[id]!.state === 'run')) throw new Problem('Việc này đang deploy nên không tạm dừng được.', 'This job is being deployed, so it cannot be paused.');
         if (run.led.paused === 'person' || run.led.paused === by) return;
         // What is on its way in cannot be called back, so it is asked about again. VI: Thứ đang trên đường vào không gọi lại được, nên sẽ hỏi lại.
         if (this.landing.has(run.id)) throw new Problem('Việc này đang được gộp. Hãy thử lại sau ít giây.', 'This job is being merged. Try again in a few seconds.');
         if (run.led.merge?.commit) {
            run.led.merge.commit = undefined;
            this.clear(run, MERGE);
         }
         const already = run.led.paused;
         run.led.paused = by;
         this.save(run);
         if (already) return;
         for (const { state, workerId } of Object.values(run.steps)) {
            if (!workerId) continue;
            this.host.withdraw?.(workerId, ONWARD);
            if (state === 'run') this.host.interrupt(workerId);
         }
         this.host.note?.(run.desk ?? run.worktreeId, { kind: 'job', job: run.id, task: run.task, what: 'paused' });
      });
   }
   // Also starts a step again that is stuck: the plan is the same, so the person's yes to it still holds. VI: Cũng chạy lại bước đang kẹt: vẫn là kế hoạch đó, nên lời đồng ý của người dùng còn hiệu lực.
   // Without `now` a paused job waits for a place in its room and goes on by itself then. VI: Không có `now` thì việc đang tạm dừng chờ chỗ trong phòng, rồi tự chạy tiếp.
   async resume(runId: string, now = true) {
      await this.ready;
      const run = this.runOf(runId);
      return this.alone(run, async () => {
         if (!run.led || run.endedAt) throw new Problem('Việc này không chạy tiếp được.', 'This job cannot go on.');
         if (!now) {
            if (run.led.paused) run.led.paused = 'room';
            return this.save(run);
         }
         for (const step of run.flow.steps) if (this.stuckAt(run, step.id)) await this.onceMore(run, step);
         if (run.led.paused) {
            run.led.paused = undefined;
            for (const at of Object.values(run.steps)) {
               const { state, workerId, resumeAt, resetsAt = 0 } = at;
               // Its usage came back meanwhile: called with the next look. VI: Hạn mức đã có lại trong lúc đó: được gọi ở lần xem kế tiếp.
               if (state === 'limit' && resumeAt && resetsAt <= Date.now()) at.resumeAt = 1;
               if (state !== 'run' || !workerId) continue;
               this.host.goOn?.(workerId, UNPAUSED);
            }
            this.host.note?.(run.desk ?? run.worktreeId, { kind: 'job', job: run.id, task: run.task, what: 'on' });
         }
         await this.advance(run);
         this.save(run);
      });
   }

   // Starts every step that may start, one after the other, for as long as there is one. One such loop for each run: what changes meanwhile
   // makes it look once more. VI: Mở mọi bước được phép mở, lần lượt, chừng nào còn. Mỗi lần chạy một vòng như vậy: có gì đổi trong lúc đó thì nó xem lại lần nữa.
   private readonly driving = new Map<string, boolean>();
   // The bots at work when Flowie was closed that have begun no turn since, and when each was first told to go on. VI: Các bot đang làm lúc Flowie bị đóng mà từ đó chưa bắt đầu lượt nào, và lúc mỗi bot được nhắn làm tiếp lần đầu.
   private readonly cut = new Map<string, number | undefined>();
   private drive(run: Run) {
      if (!run.led || run.endedAt || !this.host.open) return;
      this.carry(run);
      if (this.driving.has(run.id)) return void this.driving.set(run.id, true);
      this.driving.set(run.id, true);
      void (async () => {
         while (this.driving.get(run.id)) {
            this.driving.set(run.id, false);
            for (let next; (next = await this.alone(run, () => this.pick(run))); ) {
               const { prepared, brief, at } = next;
               const { step } = prepared;
               await this.host.open!(prepared, brief, run.lead).catch((cause: unknown) =>
                  this.alone(run, async () => {
                     // Once it was written down as begun, `broke` tells of it. VI: Khi đã được ghi là đã bắt đầu thì `broke` báo về nó.
                     if (run.endedAt || run.steps[step.id] !== at) return;
                     const why = cause instanceof Problem ? { vi: cause.vi, en: cause.en } : same(cause instanceof Error ? cause.message : String(cause));
                     this.again(run, step, { vi: `Không mở được: ${why.vi}`, en: `It could not be started: ${why.en}` }, '');
                     this.save(run);
                  })
               );
            }
         }
      })().catch((cause: unknown) => console.error('[daemon] flow run:', cause)).finally(() => this.driving.delete(run.id));
   }

   private async pick(run: Run): Promise<{ prepared: Prepared; brief: string; at: StepRun } | undefined> {
      if (run.endedAt || run.led!.paused) return undefined;
      if (!this.host.window?.()) {
         // Their chats open only with the app, so its absence is not theirs. VI: Chat của chúng chỉ mở được khi có app, nên lúc app vắng không tính cho chúng.
         for (const { workerId } of Object.values(run.steps)) if (workerId && this.cut.has(workerId)) this.cut.set(workerId, undefined);
         return undefined;
      }
      const state = () => JSON.stringify([run.steps, run.asks, run.led]);
      const was = state();
      const next = await this.nextStep(run);
      if (was !== state()) this.save(run);
      return next;
   }

   private async nextStep(run: Run) {
      const led = run.led!;
      this.takeUp(run);
      for (const step of run.flow.steps) {
         const at = run.steps[step.id]!;
         // The PM did the lead's own steps with the plan, and judged there what depends on a condition. VI: PM đã làm phần của trưởng nhóm khi lập kế hoạch, và đã xét ở đó những gì phụ thuộc điều kiện.
         if (step.kind === 'in' && at.state === 'run') Object.assign(at, { state: 'done', endedAt: Date.now(), summary: led.goal });
         if (step.kind === 'gate' && into(run.flow, step.id).some(({ kind }) => kind === 'if')) at.open = true;
      }
      await this.advance(run);
      if (run.endedAt || run.asks.some(({ options }) => options.some(({ id }) => id === 'ready'))) return undefined;
      for (const step of run.flow.steps) {
         const at = run.steps[step.id]!;
         if (step.kind === 'in' || at.state !== 'idle' || at.held || led.words === step.id || this.waitsFor(run, step).length) continue;
         if (before(run.flow, step.id).has(MERGE) && (await this.strayed(run, step))) continue;
         if (!(await this.tidy(run, step))) continue;
         if (step.id === MERGE && !(await this.mergeable(run, step))) {
            await this.advance(run);
            continue;
         }
         if (step.kind === 'gate') {
            await this.advance(run);
            continue;
         }
         try {
            return { prepared: await this.startable(run, step, {}), brief: this.briefFrom(run, step), at: run.steps[step.id]! };
         } catch (cause) {
            // The person was asked, or it waits for another deploy; both are on the step already. VI: Người dùng đã được hỏi, hoặc nó đợi lần deploy khác; cả hai đã hiện ở bước.
            if (!(cause instanceof Problem)) throw cause;
            const now = run.steps[step.id]!;
            if (now.state === 'idle' && !now.held) now.note = { vi: cause.vi, en: cause.en };
         }
      }
      return undefined;
   }

   // After Flowie was closed: a bot goes on in the session it had, so no step is done twice. A deploy needs a new yes.
   // VI: Sau khi Flowie bị đóng: bot làm tiếp trong đúng phiên cũ, nên không bước nào làm hai lần. Deploy thì cần đồng ý lại.
   // The words can be lost, as when the app cannot open the chat yet: each look says them again until a turn begins (`resumed`), and one that
   // stays still for STILL becomes a question to the person. VI: Lời nhắn có thể bị mất, như khi app chưa mở được chat: mỗi lần xem lại đều nhắn lại tới khi có
   // VI: một lượt bắt đầu (`resumed`), và bot đứng yên quá STILL thì thành câu hỏi cho người dùng.
   private takeUp(run: Run) {
      for (const step of run.flow.steps) {
         const { state, workerId } = run.steps[step.id]!;
         if (!workerId || !this.cut.has(workerId)) continue;
         const since = this.cut.get(workerId) ?? Date.now();
         this.cut.delete(workerId);
         if (state !== 'run') continue;
         if (step.kind === 'dep') this.clear(run, step.id, { vi: 'Flowie đóng lúc đang deploy, cần duyệt lại', en: 'Flowie was closed during the deploy, it needs your yes again' });
         else if (this.host.worker(workerId) && Date.now() - since > STILL) this.stuck(run, step, { vi: 'Chưa chạy tiếp được sau khi Flowie mở lại', en: 'It did not go on after Flowie was opened again' });
         else if (this.host.worker(workerId)) {
            this.cut.set(workerId, since);
            this.host.goOn?.(workerId, run.steps[step.id]!.question ? REOPENED_ASKING : REOPENED, true);
         }
         else this.again(run, step, { vi: 'Phiên cũ không còn', en: 'Its session is gone' }, 'Another agent began this and stopped. See what is in the worktree (`git status`, `git log`) before you go on.');
      }
   }

   // Puts the work of the steps before this one together: what is not committed goes back to who left it, and branches of their own are
   // merged into the branch of the run. A merge that does not fit is undone and goes back too. True once the step can read it all.
   // VI: Gom phần việc của các bước trước: phần chưa commit trả về đúng nơi đã để lại, và nhánh riêng được gộp vào nhánh của lần chạy. Gộp
   // VI: không vừa thì được huỷ và cũng trả lại. True khi bước này đọc được trọn vẹn.
   private async tidy(run: Run, step: FlowStep): Promise<boolean> {
      const { flow, steps } = run;
      const early = [...before(flow, step.id)].map((id) => find(flow, id)!).filter((one) => steps[one.id]!.state === 'done' && steps[one.id]!.workerId && changes(one));
      const placeOf = ({ id }: FlowStep) => this.host.worker(steps[id]!.workerId!)?.worktreeId;
      const apart = early.filter((one) => steps[one.id]!.tip && placeOf(one) && placeOf(one) !== run.worktreeId);
      if (!apart.length && !onCommit(flow, step)) return true;
      if (flow.steps.some((one) => one.id !== step.id && one.kind !== 'in' && changes(one) && steps[one.id]!.state === 'run')) return false;
      const tips = new Map<string, string>();
      for (const one of apart) {
         const folder = this.host.folderOf(placeOf(one)!);
         const left = await this.dirty(folder).catch(() => '');
         if (left) return this.leave(run, one, left);
         tips.set(one.id, await this.host.git(folder, 'rev-parse', 'HEAD').then((head) => head.trim(), () => steps[one.id]!.tip!));
      }
      // One Flowie was closed in the middle of. VI: Lần gộp mà Flowie bị đóng giữa chừng.
      const half = apart.length ? (await this.git(run, 'rev-parse', '-q', '--verify', 'MERGE_HEAD').catch(() => '')).trim() : '';
      if (half && [...tips.values()].includes(half)) {
         const open = await this.undo(run);
         if (open) {
            this.stuck(run, step, OPEN_MERGE, open);
            return false;
         }
      }
      const left = await this.dirty(this.host.folderOf(run.worktreeId));
      if (left) {
         const by = early.filter((one) => !apart.includes(one)).toSorted((one, other) => (steps[other.id]!.endedAt ?? 0) - (steps[one.id]!.endedAt ?? 0))[0];
         if (by) return this.leave(run, by, left);
         this.stuck(run, step, { vi: 'Còn thay đổi chưa commit trong worktree của việc này', en: 'The worktree of this job has changes that are not committed' }, left);
         return false;
      }
      const waiting = [];
      for (const one of apart) if (!(await this.git(run, 'merge-base', '--is-ancestor', tips.get(one.id)!, 'HEAD').then(() => true, () => false))) waiting.push(one);
      const barred = waiting.length ? await this.barred(this.host.folderOf(run.worktreeId), run.branch) : undefined;
      if (barred) {
         this.stuck(run, step, barred.why, barred.said);
         return false;
      }
      for (const one of waiting) {
         const [name, tip] = [nameOf(one), tips.get(one.id)!];
         const failed = await this.failed(this.host.folderOf(run.worktreeId), await this.host.work!(this.host.folderOf(run.worktreeId), 'merge', '--no-ff', '-m', `Merge ${name.en}`, tip));
         if (!failed) continue;
         const clash = (await this.unmerged(this.host.folderOf(run.worktreeId))).length > 0;
         const open = await this.undo(run);
         if (open) {
            this.stuck(run, step, OPEN_MERGE, `${open}\n\n${failed.said}`);
            return false;
         }
         // The same merge the other way round, left open in the worktree of the step, which then settles it. VI: Chính lần gộp đó theo chiều ngược lại, để mở trong worktree của bước để nó giải quyết.
         const folder = this.host.folderOf(placeOf(one)!);
         if (clash) await this.host.git(folder, 'merge', '--no-ff', '--no-commit', await this.head(run)).catch(() => {});
         const files = clash ? await this.unmerged(folder) : [];
         if (!files.length) this.stuck(run, step, failed.why ?? { vi: `Chưa gộp được nhánh của ${name.vi}`, en: `The branch of ${name.en} could not be merged` }, failed.said);
         else {
            const some = files.slice(0, 3).join(', ');
            this.again(run, one, { vi: `Vướng khi gộp ${some}`, en: `Its branch does not merge: ${some}` }, `Your branch does not merge into the branch of this task. Flowie began the merge in your worktree. Settle these files so that what both sides meant is kept, take the conflict marks out, run the tests concerned, then say you are done:\n${files.join('\n')}`);
         }
         return false;
      }
      return true;
   }
   /* ---- after the merge (DTD-2453) ---- */
   // What the worktree has that was not merged. A deploy the person let go may commit, and what follows it starts from there.
   // VI: Những gì worktree đang có mà chưa được gộp. Lần deploy mà người dùng đã cho chạy có thể tự commit, và bước sau nó bắt đầu từ đó.
   private async astray(run: Run): Promise<(Words & { branch?: string }) | undefined> {
      const merge = run.steps[MERGE];
      if (merge?.state !== 'done' || !merge.commit) return undefined;
      const good = run.flow.steps.filter(({ id, kind }) => id === MERGE || (kind === 'dep' && run.steps[id]!.state === 'done')).map(({ id }) => run.steps[id]!)
         .toSorted((one, other) => (one.endedAt ?? 0) - (other.endedAt ?? 0)).at(-1)!.commit!;
      const into = run.led?.merge?.into ?? 'main';
      // Bots that wrote in worktrees of their own may leave something there too. VI: Bot viết trong worktree riêng cũng có thể để lại gì đó ở đấy.
      const apart = [...before(run.flow, MERGE)].filter((id) => changes(find(run.flow, id)!)).map((id) => run.steps[id]!).flatMap(({ tip, workerId, branch }) => {
         const place = tip && workerId ? this.host.worker(workerId)?.worktreeId : undefined;
         return place && place !== run.worktreeId ? [{ place, branch }] : [];
      });
      for (const { place, branch } of [{ place: run.worktreeId, branch: run.branch }, ...apart]) {
         const folder = this.host.folderOf(place);
         const own = place === run.worktreeId;
         // A worktree of a bot may be gone by now. VI: Worktree của một bot có thể đã không còn.
         const left = await this.host.git(folder, '-c', 'core.quotePath=false', 'status', '--porcelain').catch((cause: unknown) => { if (own) throw cause; return ''; });
         if (left.trim()) {
            const files = left.trim().split('\n').map((line) => line.trim().replace(/^\S+\s+/, '').replace(/^"|"$/g, ''));
            const more = files.length - 3;
            const names = files.slice(0, 3).join(', ');
            return { branch, vi: `Chưa commit: ${names}${more > 0 ? ` và ${more} file khác` : ''}. Phần này chưa nằm trong ${into}`, en: `Not committed: ${names}${more > 0 ? ` and ${more} more` : ''}. This is not in ${into}` };
         }
         const count = Number(await this.host.git(folder, 'rev-list', '--count', `${good}..HEAD`).catch(() => 0));
         if (count) return { branch, vi: `${count} commit chưa nằm trong ${into}`, en: count === 1 ? `1 commit is not in ${into}` : `${count} commits are not in ${into}` };
      }
      return (await this.head(run)) === good ? undefined : { branch: run.branch, vi: 'Worktree đang ở commit khác với commit đã gộp', en: 'The worktree is at another commit than the one that was merged' };
   }
   // Then no bot is sent there and no deploy is asked about: the person puts it right, and Flowie takes nothing away and commits nothing for them.
   // VI: Khi đó không gọi bot nào vào và không hỏi deploy: người dùng tự xử lý, còn Flowie không xoá cũng không commit gì thay họ.
   private async strayed(run: Run, step: FlowStep): Promise<boolean> {
      const found = await this.astray(run);
      if (!found) return false;
      const { branch, ...why } = found;
      const name = nameOf(step);
      // Deploys side by side ask once. VI: Các bước deploy cạnh nhau chỉ hỏi một lần.
      if (run.asks.some((one) => one.step !== step.id && one.why === 'stuck' && before(run.flow, one.step).has(MERGE))) return true;
      run.asks = [
         ...run.asks.filter((one) => one.step !== step.id),
         {
            id: randomUUID(), at: Date.now(), step: step.id, why: 'stuck', facts: [],
            title: { vi: 'Đã gộp, nhưng worktree có thêm thay đổi', en: 'It is merged, but the worktree has more changes' },
            text: { vi: `${why.vi}. Flowie chưa làm bước ${name.vi}, và không xoá hay commit gì thay bạn. Xử lý trong worktree của nhánh ${branch} rồi bấm Kiểm tra lại. Nếu dừng, việc vẫn được ghi là đã gộp, thay đổi trong worktree để nguyên.`, en: `${why.en}. Flowie has not gone on to ${name.en}, and takes nothing away and commits nothing for you. Put it right in the worktree of the branch ${branch}, then press Check again. If you stop, the job still counts as merged and the changes stay in the worktree.` },
            options: [{ id: 'again', label: { vi: 'Kiểm tra lại', en: 'Check again' } }, { id: 'stop', label: { vi: 'Dừng', en: 'Stop' } }],
         },
      ];
      run.steps[step.id] = { ...run.steps[step.id]!, state: 'ask', held: undefined, note: why };
      return true;
   }
   // The person ended it after the merge with no step at work: the work is in, so it did not fail. VI: Người dùng kết thúc việc sau khi gộp, lúc không bước nào đang chạy: phần việc đã vào, nên không phải là thất bại.
   private mergedOnly = (run: Run) => run.steps[MERGE]?.state === 'done' && !Object.values(run.steps).some(({ state, verdict }) => ['run', 'limit'].includes(state) || (state === 'fail' && !verdict));
   /* ---- the merge (DTD-2430) ---- */
   private readonly landing = new Set<string>();
   private readonly looked = new Map<string, number>();
   // One that was stopped counts until its last call to the service is back, as that may still merge it. VI: Việc đã dừng vẫn tính cho tới khi lần gọi dịch vụ cuối trả về, vì lần đó vẫn có thể gộp nó.
   // One that waits for the person holds nobody up. VI: Việc đang chờ người dùng thì không giữ ai lại.
   private merging = (run: Run) => this.runs.find((one) => one !== run && (this.landing.has(one.id) || (!one.endedAt && one.led?.merge?.commit)) && !this.stuckAt(one, MERGE) && projectOf(one) === projectOf(run));

   // Looks at the main branch before the person is asked. A change that conflicts with it goes back to the bot that wrote it; when another job of
   // the project was merged meanwhile, the main branch is brought in, so every check reads the commit that has both. True once it may be asked.
   // shortcut: a main branch that moved for another reason is not brought in while nothing conflicts, or a busy project would never get to the question.
   // VI: Xem nhánh chính trước khi hỏi người dùng. Thay đổi xung đột với nó thì trả về bot đã viết; khi việc khác của dự án vừa được gộp thì
   // VI: nhánh chính được đưa vào, để mọi bước kiểm đọc đúng commit có cả hai. True khi đã hỏi được.
   // VI: shortcut: nhánh chính đổi vì lý do khác thì không đưa vào khi chưa xung đột, nếu không dự án đông người sẽ không bao giờ tới được câu hỏi.
   private async mergeable(run: Run, step: FlowStep): Promise<boolean> {
      const led = run.led!;
      const head = await this.head(run);
      const done = (note: Words, state: 'skip' | 'done' = 'skip') => (Object.assign(run.steps[step.id]!, { state, note, commit: head, endedAt: Date.now() }), false);
      if (head === run.base) return done({ vi: 'Không có gì để gộp', en: 'Nothing to merge' });
      if ((this.looked.get(run.id) ?? 0) > Date.now()) return false;
      const folder = this.host.folderOf(run.worktreeId);
      const main = await this.host.main?.(folder);
      if (!main) {
         this.looked.set(run.id, Date.now() + 60_000);
         run.steps[step.id]!.note = { vi: 'Chưa đọc được nhánh chính từ origin, sẽ thử lại', en: 'The main branch could not be read from origin, it is tried again' };
         return false;
      }
      const merge = (led.merge = { ...led.merge, into: main.name, tip: main.commit });
      const within = (one: string, other: string) => this.git(run, 'merge-base', '--is-ancestor', one, other).then(() => true, () => false);
      if (await within(head, main.commit)) return done({ vi: `Đã nằm trong ${main.name}`, en: `Is in ${main.name} already` }, 'done');
      const clash = (await within(main.commit, head)) ? [] : await this.host.clash?.(folder, main.commit, head);
      if (clash?.length || (merge.behind && !(await within(main.commit, head)))) return this.bringIn(run, step, main);
      Object.assign(merge, { ready: head, known: !!clash, behind: undefined });
      return true;
   }

   // The main branch comes into the branch of the job. Where both changed the same lines, the merge is left open for the bot that works there.
   // VI: Nhánh chính vào nhánh của việc. Chỗ nào cả hai cùng sửa thì lần gộp được để mở cho bot đang làm ở đó.
   private async bringIn(run: Run, step: FlowStep, main: { name: string; commit: string }): Promise<false> {
      const no = await this.mix(run, main);
      if (no) this.stuck(run, step, no.why, no.said);
      return false;
   }
   // What kept it out, and then nothing has changed. VI: Trả về lý do không đưa vào được, và khi đó chưa có gì thay đổi.
   private async mix(run: Run, main: { name: string; commit: string }): Promise<{ why: Words; said: string } | undefined> {
      const folder = this.host.folderOf(run.worktreeId);
      const barred = await this.barred(folder, run.branch);
      if (barred) return barred;
      const failed = await this.failed(folder, await this.host.work!(folder, 'merge', '--no-ff', '-m', `Merge ${main.name}`, main.commit));
      const say = (vi: string, en: string) => this.host.note?.(run.desk ?? run.worktreeId, { kind: 'note', job: run.id, words: { vi, en } });
      if (run.led!.merge) run.led!.merge.behind = undefined;
      if (!failed) {
         say(`Đã đưa ${main.name} vào nhánh của việc này, kiểm lại từ đầu`, `${main.name} was brought into the branch of this job, which is checked again`);
         return undefined;
      }
      const files = await this.unmerged(folder);
      const by = run.flow.steps.filter((one) => changes(one) && !['in', 'dep'].includes(one.kind) && run.steps[one.id]!.state === 'done' && run.steps[one.id]!.workerId && this.placeOf(run, run.steps[one.id]!.workerId) === folder)
         .toSorted((one, other) => (run.steps[other.id]!.endedAt ?? 0) - (run.steps[one.id]!.endedAt ?? 0))[0];
      if (!files.length || !by) {
         const open = await this.undo(run);
         return { why: open ? OPEN_MERGE : failed.why ?? { vi: `Chưa đưa được ${main.name} vào nhánh của việc này`, en: `${main.name} could not be brought into the branch of this job` }, said: [open, failed.said].filter(Boolean).join('\n\n') };
      }
      const some = files.slice(0, 3).join(', ');
      this.sendBack(run, [by], []);
      this.noteTo(run, by.id, `The branch ${main.name} changed the same lines as this job. Flowie began to merge it into your worktree. Settle these files so that what both sides meant is kept, take the conflict marks out, run the tests, and say you are done; Flowie commits it:\n${files.map((file) => `- ${file}`).join('\n')}`);
      run.steps[by.id]!.note = { vi: `Xung đột với ${main.name}: ${some}`, en: `Conflicts with ${main.name}: ${some}` };
      say(`Xung đột với ${main.name} ở ${some}. ${nameOf(by).vi} giải quyết, rồi kiểm lại`, `Conflicts with ${main.name} in ${some}. ${nameOf(by).en} settles it, then it is checked again`);
      return undefined;
   }

   private async mergeFacts(run: Run, { into: main, tip, known, failed }: Merge, commit: string) {
      const facts: Ask['facts'] = [];
      const add = (ok: boolean, vi: string, en: string, tech?: true) => facts.push({ ok, words: { vi, en }, ...(tech && { tech }) });
      if (failed) add(false, `Lần gộp trước chưa được: ${failed.vi}`, `The last try did not go through: ${failed.en}`);
      const lines = (await this.git(run, 'diff', '--numstat', `${tip}...${commit}`).catch(() => '')).split('\n').map((line) => line.split('\t').slice(0, 2).map((one) => Number(one) || 0));
      const [plus, minus] = [lines.reduce((all, [more = 0]) => all + more, 0), lines.reduce((all, [, less = 0]) => all + less, 0)];
      add(true, `+${plus} −${minus} dòng`, `+${plus} −${minus} lines`, true);
      if (known) add(true, `Không xung đột với ${main}`, `No conflict with ${main}`);
      else add(false, `Chưa biết có xung đột với ${main} không (cần Git 2.38 trở lên)`, `Not known whether it conflicts with ${main} (needs Git 2.38 or later)`);
      return { facts, plus, minus };
   }

   // The person pressed Merge, for the commit on the card. Only the daemon's window calls this. VI: Người dùng bấm Gộp, cho đúng commit trên thẻ. Chỉ cửa sổ của daemon gọi hàm này.
   async merge(runId: string, askId: string, commit: string) {
      await this.ready;
      const run = this.runOf(runId);
      return this.alone(run, async () => {
         const ask = run.endedAt ? undefined : run.asks.find(({ id, merge }) => id === askId && merge);
         if (!ask) throw new Problem('Thẻ gộp này đã cũ hoặc không còn mở.', 'This merge card is old or no longer open.');
         if (run.led!.paused) throw new Problem('Việc này đang tạm dừng. Hãy cho làm tiếp trước.', 'This job is paused. Let it go on first.');
         const [step, head] = [find(run.flow, MERGE)!, await this.head(run)];
         if (commit !== ask.commit || head !== ask.commit || (await this.unready(run, step))) {
            await this.advance(run);
            this.save(run);
            throw new Problem('Code đã đổi sau khi thẻ này hiện ra, nên chưa gộp gì. Hãy xem lại.', 'The code changed after this card was shown, so nothing was merged. Look at it again.');
         }
         const other = this.merging(run);
         if (other) throw new Problem(`${this.nameOfTask(other)} đang được gộp. Mỗi dự án gộp một việc một lúc; hãy chờ việc đó xong.`, `${this.nameOfTask(other)} is being merged. A project merges one job at a time; wait until it is in.`);
         run.asks = run.asks.filter((one) => one !== ask);
         run.grants.push({ step: MERGE, ask: ask.id, commit, option: 'merge', label: { vi: 'Gộp', en: 'Merge' }, by: 'desktop', at: Date.now() });
         Object.assign(run.led!.merge!, { commit, since: Date.now(), asked: undefined, failed: undefined });
         run.steps[MERGE] = { state: 'run', startedAt: Date.now(), commit, note: { vi: 'Đang đẩy nhánh và mở pull request', en: 'Pushes the branch and opens the pull request' } };
         this.looked.delete(run.id);
         this.save(run);
         return this.view(run);
      });
   }

   // The person pressed the button on the card of a job that is over, in a project on no service (DTD-2460). Only the daemon's window calls this, and a
   // project does one at a time. VI: Người dùng bấm nút trên thẻ của một việc đã xong, ở dự án không nằm trên dịch vụ nào (DTD-2460). Chỉ cửa sổ của daemon gọi
   // VI: hàm này, và mỗi dự án một lần một lúc.
   private readonly joining = new Set<string>();
   async mergeHere(runId: string, commit: string) {
      await this.ready;
      const run = this.runOf(runId);
      return this.alone(run, async () => {
         const { here } = this.view(run);
         if (!here || here.done || !this.host.join) throw new Problem('Việc này không có gì để gộp trên máy này.', 'This job has nothing to merge on this computer.');
         if (commit !== here.commit) throw new Problem('Code đã đổi sau khi thẻ này hiện ra, nên chưa gộp gì. Hãy xem lại.', 'The code changed after this card was shown, so nothing was merged. Look at it again.');
         const project = projectOf(run);
         if (this.joining.has(project)) throw new Problem('Một việc khác của dự án đang được gộp. Hãy chờ việc đó xong rồi bấm lại.', 'Another job of the project is being merged. Wait until it is in, then press again.');
         this.joining.add(project);
         try {
            const into = await this.host.join(run.desk ?? run.worktreeId, commit, `Merge ${this.nameOfTask(run)}`);
            run.led!.here = { into, at: Date.now() };
         } catch (cause) {
            const { clash: files } = cause as { clash?: string[] };
            run.led!.clash = files && { commit, files };
            this.save(run);
            throw cause;
         } finally {
            this.joining.delete(project);
         }
         this.host.note?.(run.desk ?? run.worktreeId, { kind: 'job', job: run.id, task: run.task, what: 'merged' });
         this.save(run);
      });
   }

   // The person pressed the other button of that card, after a conflict: the newest main branch comes into the worktree of the job, and the bot that wrote there
   // settles it, as when a job of a service meets one (bringIn). The job is open again only once that has begun, set aside by the room, which lets it go on when
   // there is a place. It ends on its card as before, so merging still takes a press. Only the daemon's window calls this.
   // VI: Người dùng bấm nút còn lại của thẻ đó, sau khi gặp xung đột: nhánh chính mới nhất được đưa vào worktree của việc, và bot đã viết ở đó giải quyết, như khi
   // VI: việc ở dự án có dịch vụ gặp xung đột (bringIn). Việc chỉ mở lại khi điều đó đã bắt đầu, ở trạng thái được phòng tạm gác, rồi phòng cho chạy tiếp khi có chỗ.
   // VI: Việc lại kết thúc ở thẻ của nó như trước, nên gộp vẫn cần một lần bấm. Chỉ cửa sổ của daemon gọi hàm này.
   async redoHere(runId: string, commit: string) {
      await this.ready;
      const run = this.runOf(runId);
      return this.alone(run, async () => {
         const { here } = this.view(run);
         if (!here?.clash || here.done || !this.host.base || !this.host.clash) throw new Problem('Việc này không có xung đột nào cần làm lại.', 'This job has no conflict to settle.');
         if (commit !== here.commit || (await this.head(run)) !== commit) throw new Problem('Code đã đổi sau khi thẻ này hiện ra, nên chưa làm gì. Hãy xem lại.', 'The code changed after this card was shown, so nothing was done. Look at it again.');
         if (this.busyAt(run.worktreeId)) throw new Problem('Worktree này đang có một lần chạy khác.', 'Another run is at work in this worktree.');
         if (await this.dirty(this.host.folderOf(run.worktreeId))) throw new Problem('Worktree của việc này còn thay đổi chưa commit. Hãy commit hoặc bỏ chúng rồi bấm lại.', 'The worktree of this job has changes that are not committed. Commit or discard them, then press again.');
         const main = await this.host.base(run.desk ?? run.worktreeId);
         if ((await this.host.clash(this.host.folderOf(run.worktreeId), main.commit, commit))?.length === 0) {
            run.led!.clash = undefined;
            this.save(run);
            throw new Problem(`${main.name} không còn xung đột với việc này. Bạn gộp được ngay.`, `${main.name} no longer conflicts with this job. You can merge it now.`);
         }
         const no = await this.mix(run, main);
         if (no) throw new Problem(`Chưa giao lại được: ${no.why.vi}. Hãy nhắn PM, hoặc tự gộp nhánh.`, `It could not be given back: ${no.why.en}. Write to the PM, or merge the branch yourself.`);
         Object.assign(run.led!, { clash: undefined, paused: 'room' });
         run.endedAt = undefined;
         this.save(run);
      });
   }

   // Takes a merge the person let go one part further, outside the turn of the run as it may take minutes. VI: Đưa lần gộp mà người dùng đã cho đi thêm một đoạn, ngoài lượt của lần chạy vì có thể mất vài phút.
   private carry(run: Run) {
      const { merge, goal } = run.led!;
      if (!merge?.commit || !this.host.land || this.landing.has(run.id) || (this.looked.get(run.id) ?? 0) > Date.now()) return;
      const { commit, since = 0 } = merge;
      this.landing.add(run.id);
      void this.host.land(this.host.folderOf(run.worktreeId), { branch: run.branch!, commit, into: merge.into, since, ...(merge.asked && { asked: true }), title: this.nameOfTask(run), body: goal }).then(
         (got) => ({ got, why: undefined }),
         // What it says is on the card; the log only tells that it came back, and how far it was. VI: Nội dung lỗi nằm trên thẻ; nhật ký chỉ ghi là lần gộp bị trả về và đã tới đâu.
         (cause: unknown) => (console.error(`[daemon] flow run: a merge came back, ${merge.asked ? 'ordered' : 'not ordered'}, ${Math.round((Date.now() - since) / 1000)} s after the press`), { got: undefined, why: cause instanceof Problem ? { vi: cause.vi, en: cause.en } : same(String((cause as Error)?.message ?? cause).slice(0, 2000)) })
      ).then((end) => this.alone(run, async () => {
         this.landing.delete(run.id);
         this.looked.set(run.id, Date.now() + 15_000);
         await this.landed(run, commit, end);
      })).catch((cause: unknown) => console.error('[daemon] flow run:', cause)).finally(() => this.landing.delete(run.id));
   }
   private async landed(run: Run, commit: string, { got, why }: { got?: Landed; why?: Words }) {
      const merge = run.led!.merge!;
      const at = run.steps[MERGE]!;
      if (got?.state === 'merged') {
         Object.assign(merge, { commit: undefined, ...(got.pull && { pull: { ...got.pull, state: 'merged', into: merge.into } }) });
         run.steps[MERGE] = { state: 'done', startedAt: at.startedAt, endedAt: Date.now(), commit, note: { vi: `Đã gộp vào ${merge.into}`, en: `Merged into ${merge.into}` } };
         run.asks = run.asks.filter(({ step }) => step !== MERGE);
         this.host.note?.(run.desk ?? run.worktreeId, { kind: 'job', job: run.id, task: run.task, what: 'merged' });
         await this.advance(run);
         this.save(run);
         // Not waited for: one of them may wait for this very turn. VI: Không chờ: có việc có thể đang chờ chính lượt này.
         for (const other of this.runs) if (other !== run && !other.endedAt && other.led && other.steps[MERGE] && projectOf(other) === projectOf(run)) void this.alone(other, async () => {
            if (this.past(other, MERGE) || other.endedAt) return;
            other.led!.merge = { ...other.led!.merge, into: merge.into, behind: true, ready: undefined };
            this.looked.delete(other.id);
            await this.advance(other);
            this.save(other);
         });
         return;
      }
      // Stopped, or taken back, while it was looked at. VI: Đã bị dừng hoặc rút lại trong lúc đang xem.
      if (run.endedAt || merge.commit !== commit) return;
      const was = JSON.stringify([at, merge]);
      if (got?.pull) merge.pull = { ...got.pull, state: 'open' };
      if (got?.state === 'wait') {
         at.note = got.why ?? at.note;
         if (got.asked) merge.asked ??= Date.now();
         if (merge.asked && Date.now() - merge.asked > HELD_OPEN && !this.stuckAt(run, MERGE)) {
            at.state = 'ask';
            const number = merge.pull?.number;
            run.asks.push({
               id: randomUUID(), at: Date.now(), step: MERGE, why: 'stuck', facts: [],
               title: got.unread ? { vi: `Chưa biết pull request #${number} đã được gộp chưa. Bạn xem giúp?`, en: `It is not known whether pull request #${number} is merged. Can you look?` } : { vi: `Pull request #${number} vẫn chưa được gộp. Bạn xem giúp?`, en: `Pull request #${number} is still not merged. Can you look?` },
               text: got.unread ? { vi: 'Đã gửi lệnh gộp nhưng chưa hỏi lại được kết quả. Mở pull request để xem. Flowie vẫn hỏi lại và tự đi tiếp khi biết nó đã được gộp.', en: 'The merge was ordered, but its result could not be read yet. Open the pull request to see. Flowie keeps asking, and goes on by itself once it knows that it is merged.' } : { vi: 'Lệnh gộp đã được nhận nhưng pull request vẫn mở. Mở nó để xem còn thiếu gì. Khi nó được gộp, Flowie tự đi tiếp; trong lúc đó các việc khác vẫn gộp được.', en: 'The order to merge was taken, but the pull request is still open. Open it to see what is missing. Flowie goes on by itself once it is merged, and other jobs can be merged meanwhile.' },
               options: [{ id: 'again', label: { vi: 'Hiện lại thẻ gộp', en: 'Show the merge card again' } }, STOP],
            });
         }
      } else {
         Object.assign(merge, { commit: undefined, ...(got ? { ready: undefined, behind: true } : { failed: why }) });
         this.looked.delete(run.id);
         this.clear(run, MERGE);
         await this.advance(run);
      }
      if (was !== JSON.stringify([run.steps[MERGE], merge])) this.save(run);
   }

   /* two jobs on the same files */
   private readonly overlaps = new Map<string, NonNullable<RunView['overlaps']>>();
   private joined = new Map<string, string[]>();
   // Tries to join the branches of the jobs that go on, two by two, without touching a folder. Nobody is stopped for it; the PM hears of each pair once.
   // VI: Thử gộp nhánh của các việc đang chạy, từng đôi một, mà không đụng thư mục nào. Không ai bị dừng vì nó; PM được báo mỗi đôi một lần.
   private async compare() {
      const live = this.runs.filter((run) => run.led && !run.endedAt && run.steps[MERGE]?.state !== 'done');
      const heads = new Map<string, string>();
      if (live.length > 1) for (const run of live) {
         const head = await this.head(run).catch(() => '');
         if (head && head !== run.base) heads.set(run.id, head);
      }
      const [known, found] = [new Map<string, string[]>(), new Map<string, NonNullable<RunView['overlaps']>>()];
      for (const [at, run] of live.entries()) for (const other of live.slice(at + 1)) {
         const [one, two] = [heads.get(run.id), heads.get(other.id)];
         if (!one || !two || projectOf(run) !== projectOf(other)) continue;
         const key = `${one}:${two}`;
         const files = this.joined.get(key) ?? (await this.host.clash?.(this.host.folderOf(run.worktreeId), one, two)) ?? (await this.sameFiles(run, other));
         known.set(key, files);
         if (!files.length) continue;
         for (const [mine, its] of [[run, other], [other, run]] as const) found.set(mine.id, [...(found.get(mine.id) ?? []), { job: its.id, task: its.task, files }]);
         if (run.led!.met?.includes(other.id)) continue;
         run.led!.met = [...(run.led!.met ?? []), other.id];
         this.save(run);
         this.host.wake?.(run.desk ?? run.worktreeId, 'overlap', `${this.nameOfTask(run)} and ${this.nameOfTask(other)} change the same lines and would conflict in:\n${files.slice(0, 20).map((file) => `- ${file}`).join('\n')}\n\nNobody is stopped. Once one of them is merged, Flowie brings the main branch into the other and has it settled and checked again. Tell the person in a sentence, and offer to pause one of the two if they would rather not have that.`, run.id);
      }
      const was = JSON.stringify([...this.overlaps]);
      this.joined = known;
      this.overlaps.clear();
      for (const [id, one] of found) this.overlaps.set(id, one);
      if (was !== JSON.stringify([...this.overlaps])) this.host.changed();
   }
   // For a git that cannot try it: files both changed, but for those nearly every change touches. VI: Cho bản git không thử được: các file cả hai cùng đổi, trừ những file gần như thay đổi nào cũng đụng.
   private async sameFiles(run: Run, other: Run) {
      const [one, two] = [await this.files(run), await this.files(other)];
      return one.filter((file) => two.includes(file) && !/(^|\/)(changelog[^/]*|[^/]*lock(\.\w+)?|go\.sum)$/i.test(file));
   }

   // Takes back a merge in the worktree of the run. Why it is still open, when that did not work: nothing may be built on it then.
   // VI: Huỷ một lần gộp trong worktree của lần chạy. Trả về lý do nó còn dở khi không huỷ được: khi đó không gì được làm tiếp trên nó.
   private async undo(run: Run) {
      // What `merge --abort` does, and it also works when git was stopped in a hook, before it wrote down that it merges.
      // VI: Đúng việc của `merge --abort`, và vẫn được khi git bị dừng trong hook, lúc nó chưa ghi rằng đang gộp.
      const said = await this.git(run, 'reset', '--merge').then(() => '', (cause: unknown) => String((cause as Error)?.message ?? cause) || 'git reset --merge failed.');
      const open = await this.git(run, 'rev-parse', '-q', '--verify', 'MERGE_HEAD').then((head) => !!head.trim(), () => false);
      return said || (open ? 'The merge is still open.' : '');
   }
   private unmerged = async (folder: string) => (await this.host.git(folder, 'diff', '--name-only', '--diff-filter=U').catch(() => '')).split('\n').map((file) => file.trim()).filter(Boolean);
   // Commits what a step left, so no agent stops to ask whether it may: in a linked worktree a commit writes outside its folder. The hooks of
   // the project run as for anyone. The words of what went wrong, or nothing.
   // VI: Commit những gì một bước để lại, để không agent nào phải dừng xin phép: trong worktree liên kết, commit ghi ra ngoài thư mục của nó.
   // VI: Hook của dự án chạy như với mọi người. Trả về lời báo lỗi, hoặc không có gì.
   // `ask`: only the person can put it right, so no bot does the step again for it. VI: `ask`: chỉ người dùng xử lý được, nên không bot nào phải làm lại bước vì nó.
   private async commit(run: Run, folder: string, branch: string | undefined, summary: string): Promise<{ said: string; why?: Words; ask?: true } | undefined> {
      const git = (...args: string[]) => this.host.git(folder, ...args);
      try {
         const files = await this.unmerged(folder);
         const marked = files.length ? await git('--literal-pathspecs', 'grep', '-l', '-E', '^(<{7}|>{7}) ', '--', ...files).catch(() => '') : '';
         if (marked.trim()) return { said: `These files still have conflict marks:\n${marked.trim()}` };
         const merging = (await git('rev-parse', '-q', '--verify', 'MERGE_HEAD').catch(() => '')).trim();
         if (!merging && !(await this.dirty(folder))) return undefined;
         const listed = async (...args: string[]) => (await git(...args, '-z')).split('\0').filter((file) => file && this.host.secret?.(file));
         // New ones may stand in the index already: a commit that failed left them there, or the bot added them. What a merge brings along was
         // committed before. VI: File mới có thể đã nằm trong index: lần commit hỏng để lại, hoặc bot tự thêm. Những gì lần gộp mang tới thì đã được commit từ trước.
         const staged = ['diff', '--cached', '--name-only', '--no-renames', '--diff-filter=A'];
         const merged = merging ? await listed(...staged, 'MERGE_HEAD') : undefined;
         const added = (await listed(...staged)).filter((file) => !merged || merged.includes(file));
         const secrets = [...(await listed('ls-files', '--others', '--exclude-standard')), ...added];
         if (secrets.length) {
            // Out of the index, the files stay: so .gitignore holds for them. VI: Bỏ khỏi index, file vẫn còn: để .gitignore có tác dụng với chúng.
            if (added.length) await git('--literal-pathspecs', 'rm', '--cached', '-q', '-f', '--', ...added);
            const some = secrets.slice(0, 5).join(', ');
            return { ask: true, said: secrets.join('\n'), why: { vi: `Có file mới trông như chứa bí mật nên chưa commit: ${some}. Hãy xoá, thêm vào .gitignore, hoặc tự commit`, en: `New files look like they hold secrets, so nothing was committed: ${some}. Delete them, add them to .gitignore, or commit them yourself` } };
         }
         const barred = await this.barred(folder, branch);
         if (barred) return barred;
         await git('add', '-A');
         return this.failed(folder, await this.host.work!(folder, 'commit', '-m', this.nameOfTask(run), '-m', summary.slice(0, 4000)));
      } catch (cause) {
         return { said: (cause instanceof Problem ? cause.en : String((cause as Error)?.message ?? cause)).slice(0, 4000) || 'git commit failed.' };
      }
   }
   private branchOf = async (folder: string) => (await this.host.git(folder, 'rev-parse', '--abbrev-ref', 'HEAD')).trim();
   private placeOf = (run: Run, workerId?: string) => this.host.folderOf((workerId && this.host.worker(workerId)?.worktreeId) || run.worktreeId);
   // Why Flowie may write no commit in this folder: it is no worktree made for the job, it is on another branch by now, or this computer has
   // no name for whoever commits. VI: Vì sao Flowie không được ghi commit ở thư mục này: nó không phải worktree tạo cho việc này, nó đã sang
   // VI: nhánh khác, hoặc máy chưa có tên người commit.
   private async barred(folder: string, branch?: string): Promise<{ said: string; why: Words; ask: true } | undefined> {
      const [own, shared] = (await this.host.git(folder, 'rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir')).split('\n').map((line) => line.trim());
      const now = await this.branchOf(folder);
      if (own === shared || !branch || now !== branch) {
         return { ask: true, said: now, why: { vi: `Worktree của việc này đang ở nhánh ${now} thay vì ${branch ?? 'nhánh của việc'}, nên chưa commit`, en: `The worktree of this job is on ${now} and not on ${branch ?? 'the branch of the job'}, so nothing was committed` } };
      }
      // Git would else make a name up from the computer's. VI: Nếu không thì Git tự đặt tên theo tên máy.
      const named = await this.host.git(folder, '-c', 'user.useConfigOnly=true', 'var', 'GIT_AUTHOR_IDENT').then(() => true, () => false);
      return named ? undefined : { ask: true, said: '', why: { vi: 'Git trên máy này chưa có tên và email người commit. Hãy đặt user.name và user.email', en: 'Git on this computer has no name and email for commits. Set user.name and user.email' } };
   }
   private async failed(folder: string, { ok, said, late }: GitWork): Promise<{ said: string; why?: Words; ask?: true } | undefined> {
      if (ok) return undefined;
      const signs = (await this.host.git(folder, 'config', '--type=bool', 'commit.gpgsign').catch(() => '')).trim() === 'true';
      if (signs && (late || /gpg|sign/i.test(said))) return { ask: true, said, why: { vi: 'Commit cần chữ ký nhưng chưa ký được', en: 'The commit has to be signed, and that did not work' } };
      const words = `${late ? 'It took too long and was stopped. ' : ''}${said || 'Git gave no reason.'}`.slice(-4000);
      return { said: words, ...(late && { why: { vi: 'Hook của dự án chạy quá lâu nên đã bị dừng', en: 'A hook of the project took too long and was stopped' } }) };
   }
   private leave(run: Run, step: FlowStep, left: string): false {
      this.again(run, step, { vi: 'Còn thay đổi chưa commit', en: 'It left changes that are not committed' }, `You said this was done, but these changes are not committed. Commit what belongs to the task and take the rest away:\n${left.slice(0, 1500)}`, left);
      return false;
   }

   // The brief of a step: what the PM asks, what the steps before it brought, and what it has to know from its last time.
   // VI: Đề bài của một bước: PM giao gì, các bước trước đã ra gì, và những gì nó phải biết từ lần trước.
   private briefFrom(run: Run, step: FlowStep) {
      const { briefs, goal, left, notes } = run.led!;
      const early = before(run.flow, step.id);
      const done = run.flow.steps.filter(({ id, kind }) => early.has(id) && kind !== 'in' && run.steps[id]!.state === 'done' && run.steps[id]!.summary && !left?.includes(id));
      return [
         briefs[step.id] || goal,
         ...(left?.length ? ['The person wants the task followed as it was written.'] : []),
         ...(done.length ? [`Done before you:\n\n${done.map((one) => `### ${nameOf(one).en}\n${run.steps[one.id]!.summary!.slice(0, 3000)}`).join('\n\n')}`] : []),
         ...(notes[step.id] ? [notes[step.id]!] : []),
      ].join('\n\n');
   }

   /* ---- what is shown ---- */
   private label = (step: FlowStep) => `${nameOf(step).en} (${step.id})`;
   // Where the run stands, for the lead. VI: Lần chạy đang ở đâu, cho trưởng nhóm.
   private told(run: Run) {
      if (run.stopped) return 'The flow run was stopped by the person. Start nothing more for it.';
      if (run.endedAt) return 'The flow run is complete. Tell the person briefly what was done.';
      return [
         `Flow run "${run.flow.name}", round ${this.round(run)}:`,
         ...run.flow.steps.map((step) => {
            const { state, note, commit } = run.steps[step.id]!;
            return `- ${this.label(step)}: ${state === 'ask' ? 'waits for the person' : state}${commit && checks(run.flow, step) && state === 'done' ? ` at ${short(commit)}` : ''}${note ? `. ${note.en}` : ''}`;
         }),
         ...(run.led ? [] : this.toDo(run)),
      ].join('\n');
   }
   // What the lead of a run may do now; a run that Flowie leads has none. VI: Những gì trưởng nhóm làm được lúc này; lần chạy do Flowie dẫn thì không có.
   private toDo(run: Run) {
      const open = run.flow.steps.filter(({ id, kind }) => kind !== 'gate' && kind !== 'in' && ['idle', 'fail'].includes(run.steps[id]!.state) && !run.steps[id]!.verdict);
      const free = open.filter((step) => !run.steps[step.id]!.held && this.waitsFor(run, step).every((id) => find(run.flow, id)!.kind === 'in' && run.steps[id]!.state === 'run'));
      const conditions = (step: FlowStep) => into(run.flow, step.id).filter(({ kind }) => kind === 'if').map((link) => link.text);
      // Its own step ends as it starts the next one; before a gate, or at the end, it must say so. VI: Bước của chính nó kết thúc khi nó mở bước kế; trước một chốt, hoặc ở cuối, thì nó phải nói.
      const own = run.flow.steps.filter(({ id, kind }) => kind === 'in' && run.steps[id]!.state === 'run' && from(run.flow, id).every(({ b }) => find(run.flow, b)!.kind === 'gate'));
      const gates = run.flow.steps.filter((step) => step.kind === 'gate' && run.steps[step.id]!.state === 'idle' && !this.waitsFor(run, step).length);
      return [
         ...free.map((step) => {
            const only = conditions(step);
            return `Can start now: \`flowie worker start --step ${step.id} --task "<brief>"\`${only.length ? ` only if: ${only.join('; ')}` : ''}${step.when === 'lead' || only.length ? `, or \`flowie run skip ${step.id} --why "<reason>"\`` : ''}`;
         }),
         ...gates.map((step) => {
            const only = conditions(step);
            return run.steps[step.id]!.note ? `The gate ${this.label(step)} opens when this is settled: ${run.steps[step.id]!.note!.en} Then run \`flowie run show\`.` : `Ask the person at ${this.label(step)} with \`flowie run open ${step.id}\` only if: ${only.join('; ')}, or \`flowie run skip ${step.id} --why "<reason>"\``;
         }),
         ...(run.back?.others.length ? [`The work goes back to ${run.back.to.join(', ')}. When the fault lies in another part, start ${run.back.others.join(' or ')} instead.`] : []),
         ...own.map((step) => `End your own step with \`flowie run done ${step.id} --summary "<what you decided>"\` once it is settled, so the person can be asked.`),
         ...(free.length || gates.length || own.length ? [] : ['Nothing for you to start now: end your turn, Flowie wakes you.']),
      ];
   }

   // Where a run stands, in words for an agent. VI: Một lần chạy đang ở đâu, bằng lời cho agent.
   words = (runId: string) => this.told(this.runOf(runId));

   // What the lead is told at the start. VI: Điều trưởng nhóm được dặn lúc đầu.
   leadWords(runId: string) {
      const run = this.runOf(runId);
      return [
         `You lead the flow "${run.flow.name}" for the task above. Flowie keeps its order, its rounds and its gates; you write the briefs and start the steps.`,
         '- Do not write code yourself. Read the task and the code it touches, then start each step with a short brief: goal, files, what is known, limits, when it is done.',
         '- A step runs with the agent, model and access the flow gives it; you cannot change those. Start steps that can run side by side together, then end your turn: Flowie wakes you with every result.',
         '- Give code the lines to stay within when two write at once; each then has its own worktree and branch, which you merge into this branch once both are done.',
         '- Run each `flowie` command by itself on a plain line, with the brief in double quotes in the command: no `;`, `&&`, pipe, variable or temporary file, and no backtick, `$` or double quote inside the brief. It then runs at once; anything else stops until the person allows it.',
         '- Checks read one commit. Commit or merge everything first.',
         '- Only the person approves a gate or a deploy, in Flowie. No command does it for them; never ask a worker to go round it.',
         '- `flowie run show` tells where the run stands. `flowie run skip <step> --why "<reason>"` leaves out a step the flow marks as optional.',
         ...run.flow.steps.map((step) => `- ${step.id}: ${nameOf(step).en}${step.when === 'lead' ? ' (optional)' : ''}${step.kind === 'in' && step.what ? `. ${step.what}` : ''}`),
         '',
         this.told(run),
      ].join('\n');
   }

   private round = (run: Run) => 1 + Math.max(0, ...Object.values(run.returns));
   private mostRounds(run: Run) {
      const lines = run.flow.links.filter(({ kind }) => kind === 'fail');
      return Math.max(this.round(run), ...(lines.length ? lines : [{ id: '' }]).map((link) => this.limitOf(run, link)));
   }

   private broken = ({ steps, flow, asks, endedAt }: Run) =>
      !endedAt && !asks.length && flow.steps.some(({ id }) => steps[id]!.state === 'fail' && !steps[id]!.verdict) && !flow.steps.some(({ id, kind }) => kind !== 'in' && ['run', 'limit'].includes(steps[id]!.state));
   // Whether a place already has a run at work, and whether an entry of a queue became one. VI: Một nơi đã có lần chạy đang làm chưa, và một mục hàng chờ đã thành lần chạy chưa.
   busyAt = (worktreeId: string) => this.runs.some((run) => run.worktreeId === worktreeId && !run.endedAt);
   cameFrom = (queued: string) => this.runs.some((run) => run.queued === queued);

   // The jobs that open no further step once the window is gone (`pick`), for the quit dialog. One that waits for the person stands still anyway.
   // VI: Các việc không mở thêm bước nào khi cửa sổ đã mất (`pick`), cho hộp thoát. Việc đang chờ người dùng thì vốn đã đứng yên.
   underway = () => this.runs.filter(({ led, endedAt, asks }) => led && !led.paused && !endedAt && !asks.length).length;
   private toldOf({ flow, steps, led }: Run, ask: Ask): { brief?: string } {
      if (!ask.deploy || !led) return {};
      const opens = flow.steps.filter(({ id, kind, hold }) => kind === 'dep' && led.briefs[id]?.trim() && !['done', 'skip'].includes(steps[id]!.state) && (id === ask.step || (!hold && gatesFor(flow, id)?.includes(ask.step))));
      return opens.length ? { brief: opens.map((step) => `${opens.length > 1 ? `${nameOf(step).vi}: ` : ''}${led.briefs[step.id]!.trim()}`).join('\n\n') } : {};
   }
   private view(run: Run): RunView {
      const commit = [...run.flow.steps].map(({ id }) => run.steps[id]!).filter((at) => at.commit && at.state !== 'idle').sort((one, other) => (one.endedAt ?? 0) - (other.endedAt ?? 0)).at(-1)?.commit;
      return {
         id: run.id, rev: run.rev, flow: { name: run.flow.name }, task: run.task, worktreeId: run.worktreeId, desk: run.desk ?? run.worktreeId, ...(this.broken(run) && { broken: true }), branch: run.branch, lead: run.lead, agent: run.agent,
         state: run.stopped ? 'stopped' : run.endedAt ? 'done' : run.asks.length ? 'ask' : 'run',
         round: this.round(run),
         rounds: this.mostRounds(run),
         ...(run.led && { goal: run.led.goal, ...(run.led.mind && { mind: run.led.mind }) }),
         ...(commit !== run.base && { commit }),
         startedAt: run.startedAt, endedAt: run.endedAt, note: run.stopped,
         steps: run.flow.steps.map((step) => {
            const at = run.steps[step.id]!;
            const worker = at.workerId ? this.host.worker(at.workerId) : undefined;
            const chatId = step.kind === 'in' ? run.lead : worker?.chatId;
            const asks = at.state === 'run' && !!chatId && this.waits.has(chatId);
            const question = at.state === 'run' ? at.question : undefined;
            const line = at.summary?.split('\n').find((one) => one.trim())?.trim().slice(0, 160);
            return {
               id: step.id, kind: step.kind, name: nameOf(step), icon: step.icon ?? KINDS[step.kind].icon, agent: at.agent ?? step.agent, model: worker?.model ?? step.model, access: step.access, what: step.what,
               state: asks || question?.passed ? 'ask' : at.state,
               note: asks ? { vi: 'Chờ bạn trả lời trong phiên', en: 'Waits for you in its session' } : question?.passed ? { vi: 'Chờ bạn trả lời', en: 'Waits for your answer' } : question ? { vi: 'Đang chờ PM trả lời', en: 'Waits for the PM to answer' } : (at.note ?? (line && settled(at) ? same(line) : line && at.state === 'fail' ? same(line) : undefined)),
               startedAt: at.startedAt, endedAt: at.endedAt, workerId: at.workerId, chatId, worktreeId: step.kind === 'in' ? run.worktreeId : worker?.worktreeId,
               ...(step.when === 'lead' && { optional: true }),
               // Only at work, and not while it waits for an answer. VI: Chỉ khi đang làm, và không phải lúc chờ câu trả lời.
               ...(at.state === 'run' && !asks && !question && worker?.active && Date.now() - worker.active > QUIET && { quiet: worker.active }),
               ...(question?.passed && { question: { id: question.id, text: question.text, ...(question.card && { card: question.card.id }) } }),
            };
         }),
         links: run.flow.links.map((link) => ({
            ...link,
            ...(link.kind === 'fail' && { rounds: this.limitOf(run, link), round: 1 + (run.returns[link.id] ?? 0) }),
            ...(link.kind === 'fail' && run.steps[link.a]!.state === 'idle' && (run.returns[link.id] ?? 0) > 0 && this.returning(run, link.a) && { active: true, to: this.returnTo(run, link.a, link.b)?.id }),
         })),
         asks: run.asks.map((ask) => ({ ...ask, ...this.toldOf(run, ask) })),
         ...(!run.endedAt && run.told?.length && { told: run.told }),
         ...(run.led && { led: true, ...(!run.endedAt && run.led.paused && { paused: run.led.paused }) }),
         ...(run.led?.merge?.pull && { pull: run.led.merge.pull }),
         ...(run.led?.unhosted && run.endedAt && !run.stopped && commit && commit !== run.base && { here: { commit, ...(run.led.here && { done: run.led.here }), ...(run.led.clash?.commit === commit && { clash: run.led.clash!.files }) } }),
         ...(!run.endedAt && this.overlaps.has(run.id) && { overlaps: this.overlaps.get(run.id) }),
         ...(run.led && !run.endedAt && (run.asks.length || run.led.merge?.commit || Object.values(run.steps).some(({ held }) => held)) && run.asks.every((one) => one.deploy || one.merge || (one.why === 'stuck' && one.options.some(({ id }) => id === 'again'))) && !run.flow.steps.some(({ id }) => id !== MERGE && ['run', 'limit'].includes(run.steps[id]!.state)) && { rests: true }),
      };
   }
   // Whether the work a check sent back is still being put right. VI: Phần việc bị bước kiểm trả lại có còn đang được sửa không.
   private returning = (run: Run, id: string) => [...before(run.flow, id)].some((early) => changes(find(run.flow, early)!) && find(run.flow, early)!.kind !== 'in' && ['idle', 'run', 'limit', 'fail'].includes(run.steps[early]!.state));

   // All that a job changed, as git tells it, for the person to read before they merge and after. Against the main branch it was brought up to date
   // with, else against where it began. Cut when very long. VI: Mọi thứ một việc đã đổi, theo lời git, để người dùng đọc trước khi gộp và cả sau đó. So
   // VI: với nhánh chính mà nó đã được cập nhật theo, không có thì so với chỗ nó bắt đầu. Quá dài thì cắt bớt.
   async changes(runId: string): Promise<{ text: string; cut?: true }> {
      await this.ready;
      const text = await this.diff(this.runOf(runId));
      return text.length > MOST_DIFF ? { text: text.slice(0, text.lastIndexOf('\n', MOST_DIFF) + 1), cut: true } : { text };
   }
   // The commit that is asked about, else the newest. VI: Commit đang được hỏi, không có thì commit mới nhất.
   private upTo = (run: Run) => run.led?.merge?.commit ?? run.asks.find(({ commit }) => commit)?.commit ?? (run.branch ? `refs/heads/${run.branch}` : 'HEAD');
   // The worktree of a job that is over may be gone; the project's own folder has the same commits. VI: Worktree của việc đã xong có thể không còn; thư mục của dự án có cùng các commit đó.
   private inDesk = (run: Run, ...args: string[]) => this.host.git(this.host.folderOf(run.desk ?? run.worktreeId), ...args);
   private diff = (run: Run, to = this.upTo(run), ...more: string[]) =>
      this.inDesk(run, '--literal-pathspecs', '-c', 'core.quotePath=false', 'diff', '--no-color', '--no-ext-diff', '--no-textconv', '--no-renames', `${run.led?.merge?.tip ?? run.base}...${to}`, ...(more.length ? more : ['--']));
   // The same file by file, for a phone: which files, and then one of them at the very commit of that list. A job that moved on meanwhile says so, so
   // two commits are never read as one. VI: Cũng những thay đổi đó theo từng file, cho điện thoại: có file nào, rồi một file trong số đó ở đúng commit của danh
   // VI: sách. Việc đã đi tiếp trong lúc đó thì báo rõ, nên không bao giờ đọc hai commit như một.
   async changedFiles(runId: string) {
      await this.ready;
      const run = this.runOf(runId);
      const commit = (await this.inDesk(run, 'rev-parse', '--verify', `${this.upTo(run)}^{commit}`)).trim();
      const [names, counts] = await Promise.all([this.diff(run, commit, '--name-status', '-z', '--'), this.diff(run, commit, '--numstat', '-z', '--')]);
      return { commit, files: changedFiles(names, counts) };
   }
   async changedFile(runId: string, commit: string, path: string) {
      const now = await this.changedFiles(runId);
      if (now.commit !== commit) throw new Problem('Việc này đã có commit mới hơn. Mở lại danh sách thay đổi.', 'This job has a newer commit. Open the list of changes again.');
      if (!now.files.some((file) => file.path === path)) throw new Problem('Việc này không đổi file đó.', 'This job did not change that file.');
      return this.diff(this.runOf(runId), commit, '--', path);
   }

   // The app made the task of a job that had none; its branch keeps its name. VI: App vừa tạo task cho một việc chưa có mã; nhánh của nó giữ nguyên tên.
   // One that is just being opened takes it as it begins. VI: Việc đang được mở thì nhận mã lúc bắt đầu.
   private readonly names = new Map<string, string>();
   async named(runId: string, identifier: string) {
      await this.ready;
      const run = this.runs.find(({ id }) => id === runId);
      if (!run) return void this.names.set(runId, identifier);
      await this.alone(run, async () => {
         run.task = { identifier, title: run.task.title };
         this.save(run);
      });
   }

   views = (): RunView[] => (this.proven ? this.runs.map((run) => this.view(run)) : []);
}
