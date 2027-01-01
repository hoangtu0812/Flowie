// The room of a project's PM (DTD-2423) as plain data: the plan it proposes, the person's yes to it, the bots of the team, the jobs and
// what the window shows. Shared by the window and the daemon, so it reads no file and starts nothing.
// Who keeps what: the runs and their steps are in flow-runs.ts, the queue and the team in flow-rooms.ts (both sealed), the PM's chat,
// its plans and the journal of the room in flow-pm.ts. The PM is an agent: nothing it says is a fact here or a yes of the person.
// VI: Phòng PM của một dự án (DTD-2423) dưới dạng dữ liệu thuần: kế hoạch PM đề nghị, lời đồng ý của người dùng, các bot trong đội, các
// VI: việc và những gì cửa sổ hiện. Cửa sổ và daemon dùng chung, nên ở đây không đọc file và không mở gì.
// VI: Nơi nào giữ gì: các lần chạy và các bước ở flow-runs.ts, hàng chờ và đội ở flow-rooms.ts (đều có niêm), chat của PM, các kế hoạch
// VI: của nó và nhật ký phòng ở flow-pm.ts. PM là một agent: lời nó nói không phải là sự thật ở đây, và không phải lời đồng ý của người dùng.
import { KINDS, type Flow, type FlowStep, type StepAccess, type StepKind, type Words } from './flow';
import type { Ask, StepState } from './flow-runs';
import type { AgentId } from './types';

export type RoomTask = { identifier?: string; title: string };

/* ---- the plan ---- */
export type PlanStep = {
   id: string;
   kind: StepKind;
   name: Words;
   agent?: AgentId;
   access: StepAccess;
   // The access it gets when the person lets commands run by themselves (`Commands`), for the card to show before they press. Only while the
   // project has not chosen, and only where it differs from `access`, which is then what "ask each time" gives.
   // VI: Quyền của bước nếu người dùng cho tự chạy lệnh (`Commands`), để thẻ hiện ra trước khi họ bấm. Chỉ có khi dự án chưa chọn, và chỉ khi
   // VI: khác `access`; lúc đó `access` chính là quyền khi chọn hỏi từng lệnh.
   alone?: StepAccess;
   // It would go on asking before each command even then, as `Role.asks` says of its bot. Only while the project has not chosen.
   // VI: Kể cả khi đó nó vẫn hỏi trước từng lệnh, như `Role.asks` nói về bot của nó. Chỉ có khi dự án chưa chọn.
   asks?: true;
   // What the PM asks of this bot; Flowie adds the rules of the step to it. Empty for a gate. VI: PM giao gì cho bot này; Flowie thêm các luật của bước. Chốt thì để trống.
   brief: string;
   // How many rounds of work it may send back. Plans from before 0.62.0 do not say. VI: Nó được trả việc lại tối đa mấy vòng. Kế hoạch từ trước 0.62.0 không ghi.
   rounds?: number;
   // Why this job goes without the step. The PM's own words, only for one the flow marks as optional; or Flowie's (`UNHOSTED`), for a deploy the project has no place for.
   // VI: Vì sao việc này không cần bước đó. Là lời của PM, chỉ với bước quy trình cho phép bỏ; hoặc của Flowie (`UNHOSTED`), với bước deploy mà dự án không có chỗ để làm.
   skip?: string | Words;
};
export const UNHOSTED: Words = { vi: 'Dự án không có GitHub hay Azure DevOps, nên việc dừng ở nhánh đã xong', en: 'The project is on neither GitHub nor Azure DevOps, so the job ends with its branch' };
// Kept by the app and drawn by it, so what the person agrees to is this and not how the PM tells it. Any change makes a new `rev` and a
// new `hash`, and a yes to an older one is worth nothing.
// VI: Do app giữ và app vẽ, nên người dùng đồng ý với đúng thứ này chứ không phải với lời PM kể. Đổi bất cứ gì cũng tạo `rev` và `hash` mới,
// VI: và lời đồng ý cho bản cũ không còn giá trị.
export type Plan = {
   id: string;
   rev: number;
   // Over everything the person reads and everything that will run (`hashOf`, flow-hash.ts). VI: Tính trên mọi thứ người dùng đọc và mọi thứ sẽ chạy (`hashOf`, flow-hash.ts).
   hash: string;
   at: number;
   task: RoomTask;
   goal: string;
   // What will be done, in a few lines for the person, and what they should weigh before they agree: in their language, as the PM wrote it
   // (DTD-2444). A plan from before has neither. VI: Những gì sẽ làm, trong vài dòng cho người dùng, và điều họ nên cân nhắc trước khi đồng ý: bằng
   // VI: ngôn ngữ của họ, do PM viết (DTD-2444). Kế hoạch từ trước không có cả hai.
   todo?: string[];
   mind?: string[];
   // On the yes the app makes a task in this project of Flowie, named here, and gives its id to the job (DTD-2441). The person can turn it off;
   // the PM cannot touch it. VI: Khi người dùng đồng ý, app tạo một task trong dự án Flowie có tên này, rồi gắn mã vào việc (DTD-2441). Người dùng tắt
   // VI: được; PM không đụng tới được.
   newTask?: string;
   // What the version before said, for the card to show what changed. Only shown, so it is no part of the hash. VI: Bản trước đã ghi gì, để thẻ cho thấy phần vừa đổi. Chỉ để hiện nên không nằm trong hash.
   before?: Pick<Plan, 'goal' | 'todo' | 'mind'>;
   flow: string;
   // Every step of the flow but those of the kind `in`, which the PM itself has done with this plan. VI: Mọi bước của quy trình trừ loại `in`, phần mà PM đã làm xong khi lập kế hoạch này.
   steps: PlanStep[];
   // The files the PM expects to change: a guess, for finding jobs that meet (DTD-2430). VI: Các file PM dự kiến sẽ sửa: một phỏng đoán, để tìm việc đụng nhau (DTD-2430).
   files: string[];
   // The job it begins after. VI: Việc mà nó bắt đầu sau.
   after?: string;
   state: 'open' | 'agreed' | 'dropped';
   // The id its job gets, kept before the job is begun: beginning it twice with one id makes one job. VI: Mã mà việc của nó sẽ nhận, được giữ trước khi việc bắt đầu: bắt đầu hai lần với một mã chỉ tạo một việc.
   job?: string;
};
// The card that was on the screen when the person wrote or pressed. A phone from before this sends none, so its words are no yes.
// VI: Thẻ đang hiện trên màn hình lúc người dùng gõ hoặc bấm. Điện thoại bản trước không gửi, nên lời gõ từ đó không phải lời đồng ý.
export type PlanShown = Pick<Plan, 'id' | 'rev' | 'hash'>;
// The person's yes as the app took it down: the very words or the button, never what an agent says they said. It is used once.
// VI: Lời đồng ý của người dùng do app ghi lại: đúng chữ đã gõ hoặc nút đã bấm, không bao giờ là điều agent nói họ đã nói. Chỉ dùng một lần.
export type Consent = { plan: PlanShown; how: 'words' | 'button'; words?: string; by: string; device?: string; at: number };
// What flow-pm.ts hands over once the person agreed, and the only way a job is led by the app: `FlowRuns.start` refuses one whose
// consent is not for this very plan and flow. VI: Thứ flow-pm.ts giao sang sau khi người dùng đồng ý, và là cách duy nhất để app dẫn một việc:
// VI: `FlowRuns.start` từ chối khi lời đồng ý không dành cho đúng kế hoạch này.
export type Agreed = { plan: Plan; flow: Flow; consent: Consent };

/* ---- the team ---- */
// A bot of the team: the first step of a kind is `code`, the second `code-2`, whatever a flow calls them.
// VI: Một bot trong đội: bước đầu tiên của một loại là `code`, bước thứ hai là `code-2`, dù quy trình đặt tên gì.
export type RoleId = string;
// What the person set for it. `access` is the most a step of this bot may have, whatever the flow, the plan or the PM asks for; without
// it that is the kind's own (KINDS). Only the window can write it, no phone and no `flowie` command.
// VI: Những gì người dùng đặt cho nó. `access` là mức quyền cao nhất một bước của bot này được có, dù quy trình, kế hoạch hay PM xin gì; không
// VI: đặt thì là mức của loại bước (KINDS). Chỉ cửa sổ ghi được, không phải điện thoại hay lệnh `flowie`.
export type RoleSet = { agent?: AgentId; model?: string; access?: StepAccess };
export type Team = Record<RoleId, RoleSet>;
// Whether the bots that write and test code ask before each command, or run commands by themselves in the branch of their job. The person
// chooses once for each project, in the window; until then no job that writes or tests code begins.
// VI: Các bot viết và thử code hỏi trước từng lệnh, hay tự chạy lệnh trong nhánh của việc. Người dùng chọn một lần cho mỗi dự án, trong cửa
// VI: sổ; chưa chọn thì không việc nào có viết hay thử code được bắt đầu.
export type Commands = 'ask' | 'alone';
// The narrowest access with which an agent runs a test without stopping to ask: Claude Code judges each command itself, Codex runs them
// inside its sandbox. The others have none below full access, which is never taken for the person, so they go on asking.
// VI: Mức quyền hẹp nhất mà agent chạy test không dừng lại hỏi: Claude Code tự xét từng lệnh, Codex chạy lệnh trong sandbox của nó. Các agent
// VI: khác không có mức nào dưới toàn quyền, và app không bao giờ tự lấy mức đó thay người dùng, nên chúng vẫn hỏi.
const ALONE: Partial<Record<AgentId, StepAccess>> = { claude: 'auto', codex: 'edit' };
// And the widest with which one that would not ask by itself does. Codex runs commands in its sandbox as soon as it may change files. With
// 'ask' that sandbox only reads (chat-codex.ts): it asks when it needs to write a file or reach the network, and what only reads runs by itself.
// VI: Còn đây là mức rộng nhất mà agent vốn không tự hỏi vẫn chịu hỏi. Codex chạy lệnh trong sandbox ngay khi được sửa file. Với 'ask' thì
// VI: sandbox đó chỉ đọc (chat-codex.ts): nó hỏi khi cần ghi file hoặc ra mạng, còn lệnh chỉ đọc thì tự chạy.
const ASKING: Partial<Record<AgentId, StepAccess>> = { codex: 'ask' };
const RUNS_CODE: StepKind[] = ['code', 'test'];
// Whether a plan has to wait for that choice: the card, the yes and the start all ask this, so they answer alike.
// VI: Kế hoạch có phải đợi lựa chọn đó không: thẻ, lời đồng ý và lúc bắt đầu đều hỏi ở đây, nên trả lời giống nhau.
export const needsChoice = (steps: Pick<PlanStep, 'kind' | 'skip'>[], commands?: Commands) => !commands && steps.some(({ kind, skip }) => RUNS_CODE.includes(kind) && !skip);
// The most a bot may have now. What the person set for this very bot goes before what they chose for the project. A plan is made with
// this, and each step is held to it again when it begins.
// VI: Mức quyền cao nhất một bot được có lúc này. Mức người dùng đặt cho riêng bot đó đi trước lựa chọn cho cả dự án. Kế hoạch được lập theo
// VI: mức này, và mỗi bước lại bị giữ theo nó khi bắt đầu.
export function accessFor(kind: StepKind, agent: AgentId | undefined, set?: RoleSet, commands?: Commands): StepAccess {
   const chosen = RUNS_CODE.includes(kind) && agent ? (commands === 'alone' ? ALONE : ASKING)[agent] : undefined;
   const own = set?.access ?? chosen ?? KINDS[kind].access;
   return own === 'auto' && agent !== 'claude' ? 'edit' : own;
}
// Whether it still asks before each command although the project lets it run them. VI: Nó có vẫn hỏi trước từng lệnh dù dự án đã cho tự chạy không.
export const asksStill = (kind: StepKind, agent: AgentId | undefined, set?: RoleSet, commands?: Commands) => commands === 'alone' && !set?.access && RUNS_CODE.includes(kind) && !!agent && !ALONE[agent];

// `jobs`: the ids of the jobs it works in now. `asks`: see `asksStill`. `set`: what the person set for this very bot; the rest comes from the flow and the project's choice, and follows them. VI: `jobs`: mã các việc mà nó đang làm. `asks`: xem `asksStill`. `set`: những gì người dùng đặt cho riêng bot đó; phần còn lại đến từ quy trình và lựa chọn của dự án, và đổi theo chúng.
export type Role = { id: RoleId; kind: StepKind; name: Words; icon: string; what: string; agent?: AgentId; model?: string; access: StepAccess; set?: RoleSet; asks?: true; jobs: string[] };

export function roleOf(flow: { steps: Pick<FlowStep, 'id' | 'kind'>[] }, step: Pick<FlowStep, 'id' | 'kind'>): RoleId {
   const at = flow.steps.filter(({ kind }) => kind === step.kind).findIndex(({ id }) => id === step.id);
   return at > 0 ? `${step.kind}-${at + 1}` : step.kind;
}

/* ---- the room as it is shown ---- */
// `into`: the branch it was merged into. VI: `into`: nhánh đã nhận nó.
// The work of a job that is over, in a project on no service: the commit that can go into the main branch on this computer, and where it went.
// VI: Phần việc của một việc đã xong, ở dự án không nằm trên dịch vụ nào: commit gộp được vào nhánh chính trên máy này, và nó đã vào đâu.
// `clash`: the files where the last press found a conflict, for the commit on the card. VI: `clash`: các file mà lần bấm gần nhất gặp xung đột, với đúng commit trên thẻ.
export type Here = { commit: string; done?: { into: string; at: number }; clash?: string[] };
export type Pull = { number: number; url: string; state: 'open' | 'merged'; into?: string };
// Two jobs that change the same files (DTD-2430). VI: Hai việc cùng sửa một số file (DTD-2430).
// Files that would conflict if both branches were joined now, not every file both changed. VI: Các file sẽ xung đột nếu gộp hai nhánh lúc này, không phải mọi file cả hai cùng đổi.
export type Overlap = { job: string; task: RoomTask; files: string[] };
export type Job = {
   // The id of its run; one that waits has the id its run will get. VI: Mã lần chạy của nó; việc đang chờ có sẵn mã mà lần chạy sẽ nhận.
   id: string;
   task: RoomTask;
   // `broken`: a step stopped twice, or cannot be started, and only its question of the kind `stuck` is open. VI: `broken`: một bước đã dừng hai lần, hoặc không mở được, và chỉ còn câu hỏi loại `stuck` của nó.
   state: 'queue' | 'run' | 'ask' | 'paused' | 'broken' | 'done' | 'stopped';
   // Paused by the person, or to make room for one they put first: that one goes on by itself. VI: Do người dùng tạm dừng, hay để nhường chỗ cho việc họ ưu tiên: khi đó nó tự chạy tiếp.
   paused?: 'person' | 'room';
   // Its place in the queue from 1, and why it cannot begin. VI: Thứ tự trong hàng chờ, từ 1, và vì sao chưa bắt đầu được.
   place?: number;
   after?: string;
   problem?: Words;
   // Its place was taken and its worktree is being made. VI: Nó đã có chỗ và worktree của nó đang được tạo.
   starting?: true;
   flow: string;
   // One for each step, in the order of the flow. VI: Mỗi bước một mục, theo thứ tự của quy trình.
   // `card`: the open card of `choices` with the question of its bot; `question`: what it asks the person, with a card or without.
   // VI: `card`: thẻ `choices` đang mở, mang câu hỏi của bot ở bước đó; `question`: điều nó hỏi người dùng, có thẻ hay không.
   steps: { id: string; role: RoleId; kind: StepKind; name: Words; state: StepState; card?: string; question?: string }[];
   // What goes on now, and since when. VI: Đang làm gì, từ lúc nào.
   // `quiet`: when its bot last showed a sign of work, only once that is some minutes ago. VI: `quiet`: lần cuối bot của nó có dấu hiệu đang làm, chỉ có khi đã qua vài phút.
   now?: { step: string; role: RoleId; words: Words; since: number; quiet?: number };
   // What the person was promised and told to mind, from the plan they agreed to. VI: Điều người dùng được hứa và được nhắc để ý, từ kế hoạch họ đã đồng ý.
   goal?: string;
   mind?: string[];
   // The round it is in, and the last one before the person is asked. VI: Đang ở vòng mấy, và vòng cuối trước khi hỏi người dùng.
   round?: number;
   rounds?: number;
   // What only the person answers, with `flow.answer`. VI: Điều chỉ người dùng trả lời được, bằng `flow.answer`.
   asks: Ask[];
   overlaps?: Overlap[];
   branch?: string;
   // Its pull request, once the person pressed Merge. VI: Pull request của nó, sau khi người dùng bấm Gộp.
   pull?: Pull;
   here?: Here;
   worktreeId?: string;
   // Led by a chat of its own, as before the PM: the PM can stop it and no more. VI: Do một chat riêng dẫn, như trước khi có PM: PM chỉ dừng được nó.
   lead?: string;
   startedAt?: number;
   endedAt?: number;
};
export type PmState = {
   // None while the state is `new`: the room was never opened. Reading a room makes no chat. VI: Không có khi trạng thái là `new`: phòng chưa từng được mở. Đọc một phòng thì không tạo chat.
   chatId?: string;
   agent: AgentId;
   model?: string;
   // What the person calls it; shown through `pmName` (ai-ui/pm-items.ts). VI: Tên người dùng đặt; hiện ra qua `pmName` (ai-ui/pm-items.ts).
   name?: Words;
   // With no model chosen: the one its chat said it runs, once it did. VI: Khi không chọn model: model mà chat của nó đã báo là đang chạy, nếu đã báo.
   runs?: string;
   state: 'new' | 'rest' | 'work' | 'limit' | 'failed';
   // It failed because its agent has no account to work with. VI: Lỗi vì agent của nó chưa có tài khoản để làm việc.
   signedOut?: true;
   // Out of usage: until when, and who could take over. VI: Hết hạn mức: tới khi nào, và ai thay được.
   resetsAt?: number;
   other?: AgentId;
};
// The code the PM reads (pm-source.ts): the branch, its commit, and when that was fetched. `why` is there when it is not the newest of the
// server: `local`: the project has no remote, so it is the branch of this computer; `offline`, `signin`, `denied`, `failed`: what stopped the fetch, and the
// code is that of the time before; `folder`: no copy could be made, and the PM reads the project's own folder.
// VI: Code mà PM đọc (pm-source.ts): nhánh, commit, và lấy về lúc nào. Có `why` khi đó không phải bản mới nhất trên máy chủ: `local`: dự án không có
// VI: remote, nên đó là nhánh trên máy này; `offline`, `signin`, `denied`, `failed`: điều đã chặn lần lấy, và code là của lần trước; `folder`: không tạo được
// VI: bản riêng, và PM đọc chính thư mục của dự án.
// `behind`: how many commits that folder lacks of the branch, as far as this computer knows it. VI: `behind`: thư mục đó thiếu bao nhiêu commit của nhánh, theo những gì máy này đang biết.
export type PmSource = { branch: string; commit?: string; at?: number; why?: 'local' | 'offline' | 'signin' | 'denied' | 'failed' | 'folder'; behind?: number };
// Whether the service lets anyone push to that branch directly (`protectionOf`, hosting.ts). VI: Dịch vụ có cho ai đẩy thẳng lên nhánh đó không (`protectionOf`, hosting.ts).
export type Protection = 'yes' | 'no' | 'unknown';
// The whole of a room, and the only thing the window, the phone and the block of facts for the PM (`statusOf` in flow-pm.ts) are made
// from, so all three say the same. VI: Toàn bộ một phòng, và là nguồn duy nhất cho cửa sổ, điện thoại và khối tình trạng gửi PM (`statusOf`
// VI: trong flow-pm.ts), nên cả ba nói giống nhau.
export type PmRoom = {
   desk: string;
   // The project of Flowie it is linked to, which may get the task of a plan (`Plan.newTask`). VI: Dự án Flowie mà nó liên kết, nơi có thể nhận task của một kế hoạch (`Plan.newTask`).
   flowie?: string;
   pm: PmState;
   // Not there before the room was opened in this run of the app. VI: Không có trước khi phòng được mở trong lần chạy này của app.
   // `unready`: what keeps this computer from merging there, and how to put it right (`protectionOf`). VI: `unready`: điều khiến máy này chưa gộp lên đó được, và cách xử lý (`protectionOf`).
   source?: PmSource & { locked?: Protection; unready?: Words };
   // Its code is being fetched for the first time, which its PM waits for. VI: Code của nó đang được lấy về lần đầu, và PM phải chờ.
   fetching?: true;
   most: number;
   // The service its origin is on, where the work is merged. VI: Dịch vụ giữ origin của nó, nơi phần việc được gộp.
   on?: 'github' | 'azure';
   // Not there until the person chose. VI: Không có cho tới khi người dùng chọn.
   commands?: Commands;
   team: Role[];
   // Those still open. VI: Những kế hoạch còn đang mở.
   plans: Plan[];
   // What needs the person first, then what runs, what is paused, the queue, and the newest that ended.
   // VI: Việc cần người dùng đứng đầu, rồi tới việc đang chạy, tạm dừng, hàng chờ, và những việc vừa kết thúc.
   jobs: Job[];
};

/* ---- the journal of the room ---- */
// What the window draws as one conversation, whichever chat of the PM it came from. Only ever added to; nothing is decided by it.
// VI: Những gì cửa sổ vẽ thành một cuộc trò chuyện liền mạch, dù đến từ chat nào của PM. Chỉ ghi thêm; không gì được quyết định dựa vào nó.
export type RoomLine = { n: number; at: number } & NewLine;
export type NewLine =
   // `card`: pressed on that card of `choices`, and so an answer to its question and nothing else. VI: `card`: được bấm trên thẻ `choices` đó, nên chỉ là câu trả lời cho câu hỏi của thẻ.
   | { kind: 'say'; text: string; files?: number; by?: string; card?: string }
   | { kind: 'said'; text: string }
   | { kind: 'plan'; plan: Plan }
   // How a plan ended. VI: Một kế hoạch đã kết thúc ra sao.
   | { kind: 'plan-end'; plan: string; how: 'agreed' | 'dropped' | 'changed'; consent?: Pick<Consent, 'how' | 'words' | 'by'> }
   | { kind: 'job'; job: string; task: RoomTask; what: 'began' | 'waits' | 'paused' | 'on' | 'done' | 'stopped' | 'merged' }
   | { kind: 'ask'; job: string; ask: Ask }
   // `words`: what the person wrote with it, when they sent work back. VI: `words`: điều người dùng viết kèm, khi trả việc lại.
   | { kind: 'answer'; job: string; ask: string; label?: Words; words?: string; by: string }
   // A bot's question with answers to press. It is open while a step of its job names `card`. VI: Câu hỏi của một bot kèm các câu trả lời để bấm. Thẻ còn mở khi một bước của việc còn nêu `card`.
   | { kind: 'choices'; job: string; task: RoomTask; by: Words; card: string; text: string; options: string[] }
   // A check was not satisfied: why, in the first words of its report, and the round that begins. VI: Một bước kiểm chưa đạt: vì sao, theo những chữ đầu của báo cáo, và vòng vừa bắt đầu.
   // `step`, `to`: the bot that puts it right; older lines do not say. VI: `step`, `to`: bot sửa lại; dòng cũ không ghi.
   | { kind: 'back'; job: string; task: RoomTask; by: Words; why: string; round: number; of: number; step?: string; to?: Words }
   // The task the app made for a job, or why there is none. VI: Task mà app tạo cho một việc, hoặc vì sao không có.
   | { kind: 'task'; plan: string; job: string; identifier?: string; why?: Words }
   // Something Flowie itself did, such as starting a bot again. VI: Điều chính Flowie đã làm, như cho một bot chạy lại.
   | { kind: 'note'; words: Words; job?: string };

// The lines that are words for a phone. VI: Những loại dòng mà với điện thoại là chữ.
export function asWords(line: Extract<NewLine, { kind: 'back' | 'task' | 'choices' }>): Words {
   if (line.kind === 'choices') {
      const [task, options] = [line.task.identifier ?? line.task.title, line.options.map((one) => `“${one}”`).join(', ')];
      if (!options) return { vi: `${line.by.vi} (${task}) hỏi: ${line.text}\nPM đang không chạy được, nên bạn trả lời ở phòng PM trên máy tính.`, en: `${line.by.en} (${task}) asks: ${line.text}\nThe PM cannot run now, so answer in its room on the computer.` };
      return { vi: `${line.by.vi} (${task}) hỏi: ${line.text} Gợi ý: ${options}. Bạn trả lời ở ô nhắn.`, en: `${line.by.en} (${task}) asks: ${line.text} Suggested: ${options}. Answer in the message box.` };
   }
   if (line.kind === 'back') return { vi: `${line.by.vi} chưa cho qua: ${line.why} ${line.to ? `Trả lại ${line.to.vi}` : 'Đã trả lại'}, vòng ${line.round} trên ${line.of}.`, en: `${line.by.en} sent it back: ${line.why} ${line.to ? `Back to ${line.to.en}` : 'Sent back'}, round ${line.round} of ${line.of}.` };
   if (line.identifier) return { vi: `Đã tạo task ${line.identifier} trong Flowie.`, en: `The task ${line.identifier} was made in Flowie.` };
   return { vi: `Chưa tạo được task trong Flowie: ${line.why?.vi ?? ''} Việc vẫn chạy, không cần mã.`, en: `The task was not made in Flowie: ${line.why?.en ?? ''} The job runs on without an id.` };
}

// Words an agent gives for one line of the screen. VI: Chữ do agent đưa cho một dòng trên màn hình.
export const oneLine = (value: unknown, most: number) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, most) : '');

/* ---- calls ---- */
// What the window may ask of the daemon about rooms, beside the `flow.` calls that stay as they are. The daemon tells of every change with
// `flow:changed`. No `flowie` command and no phone reaches these. The arguments are in `api.pm` (ai-ui/api.ts).
// VI: Những gì cửa sổ được hỏi daemon về phòng, bên cạnh các lệnh `flow.` vẫn giữ nguyên. Daemon báo mọi thay đổi bằng `flow:changed`. Lệnh
// VI: `flowie` và điện thoại không tới được. Tham số nằm ở `api.pm` (ai-ui/api.ts).
export const PM_CALLS = [
   // One room for every Git project, opened or not; a desk without one has none. VI: Mỗi dự án Git một phòng, đã mở hay chưa; bàn không có dự án Git thì không có phòng.
   'pm.rooms',
   'pm.log',
   // The chat of the PM: made on the first visit, written to, and given to another agent. VI: Chat của PM: tạo ở lần vào đầu tiên, nhắn, và đổi agent.
   'pm.open',
   'pm.send',
   'pm.choose',
   // The buttons on the card of a plan. A yes may bring the choice of `Commands` with it, in one press: the card is held against the plan as
   // it is, the choice is kept, the plan is made anew with it, and that one is agreed to. Only the access to run commands may differ.
   // VI: Các nút trên thẻ kế hoạch. Lời đồng ý có thể kèm lựa chọn `Commands`, trong một lần bấm: thẻ được đối chiếu với kế hoạch hiện có, lựa
   // VI: chọn được ghi, kế hoạch được tính lại theo đó, rồi bản mới được đồng ý. Chỉ quyền chạy lệnh được khác đi.
   'pm.agree',
   'pm.drop',
   // A press on a card of `choices`: the job, the card and which answer. It reaches the PM as the person's words and is never a yes to anything.
   // VI: Một lần bấm trên thẻ `choices`: việc, thẻ và câu trả lời thứ mấy. Nó tới PM như lời người dùng và không bao giờ là đồng ý điều gì.
   'pm.pick',
   // Whether the app makes a task in Flowie for an open plan, which makes the plan anew; for an agreed one whose task could not be made, tries again.
   // VI: App có tạo task trong Flowie cho một kế hoạch đang mở không, và kế hoạch được lập lại theo đó; với kế hoạch đã đồng ý mà chưa tạo được task thì thử lại.
   'pm.newTask',
   // Fetches the code the PM reads once more. VI: Lấy lại code mà PM đọc.
   'pm.source',
   // The panel of the team: the whole RoleSet of one bot, where what is left out goes back to its default. VI: Bảng Đội: cả bộ RoleSet của một bot, phần không gửi thì về mặc định.
   'pm.team',
   // The choice of `Commands` by itself, in the panel of the team. VI: Riêng lựa chọn `Commands`, ở bảng Đội.
   'pm.commands',
   // The same as the PM's words below, by a button. `pm.resume` also starts the step again of a job that is `broken`: the plan is the same,
   // so it needs no new yes. A job with a `lead` takes none of these. VI: Giống lời của PM ở dưới, bằng nút. `pm.resume` cũng chạy lại bước hỏng của một
   // VI: việc đang `broken`: vẫn là kế hoạch đó nên không cần đồng ý lại. Việc có `lead` thì không nhận lệnh nào trong số này.
   'pm.pause',
   'pm.resume',
   'pm.first',
   // The button of the merge card (`Ask.merge`): the job, its question and the commit on the card. Nothing else merges a job: `flow.answer` has no
   // such answer, so neither a phone, a bot, `flowie` nor words can. VI: Nút trên thẻ gộp (`Ask.merge`): việc, câu hỏi của nó và commit trên thẻ. Không gì khác gộp
   // VI: được một việc: `flow.answer` không có câu trả lời đó, nên điện thoại, bot, `flowie` hay lời nhắn đều không gộp được.
   'pm.merge',
   // The button on the card of a job that is over, in a project on no service: the job and the commit on the card. Nothing else does this either.
   // VI: Nút trên thẻ của một việc đã xong, ở dự án không nằm trên dịch vụ nào: việc và commit trên thẻ. Cũng không gì khác làm được điều này.
   'pm.mergeHere',
   // Beside it after a conflict: the bot settles it in the job's own worktree, and the job comes back to its card. It merges nothing into the person's folder.
   // VI: Nằm cạnh nút đó sau khi gặp xung đột: bot giải quyết trong worktree của chính việc đó, rồi việc trở lại thẻ của nó. Lệnh này không gộp gì vào thư mục của người dùng.
   'pm.redoHere',
] as const;
// What the PM's chat may run without a question, each a plain `flowie` command. None says that the person agreed, answers a question of a
// job, or sets access. `<job>` is a task's id such as KV-140, or the id of a job.
// VI: Những gì chat PM được chạy mà không phải hỏi, mỗi mục là một lệnh `flowie` thường. Không lệnh nào nói rằng người dùng đã đồng ý, trả lời
// VI: thay câu hỏi của một việc, hay đặt quyền. `<job>` là mã task như KV-140, hoặc mã của việc.
export const PM_COMMANDS = {
   'room show': 'flowie room show',
   'task list': 'flowie task list [--status "<one status>"] [--overdue]',
   'job show': 'flowie job show <job>',
   'job tell': 'flowie job tell <job> --step <step> --text "<what the person wants changed>"',
   'job ask': 'flowie job ask <job> --step <step> --text "<the question>" --option "<short answer>" --option "<another>"...',
   'job pause': 'flowie job pause <job>',
   'job resume': 'flowie job resume <job>',
   'job first': 'flowie job first <job>',
   'plan propose': 'flowie plan propose --task "<id or words>" --goal "<what the person gets>" --do "<one thing that will be done>"... [--mind "<what they should weigh>"]... [--flow "<name>"] --brief "<step>: <what it does>"... [--skip "<step>: <why>"]... [--file "<path>"]... [--after <job>]',
   'plan drop': 'flowie plan drop <plan>',
} as const;

/* ---- the two halves in the daemon ---- */
// What the runs and the queue need of the PM (flow-pm.ts), and the other way round. Both are put together in daemon.ts.
// VI: Phần các lần chạy và hàng chờ cần ở PM (flow-pm.ts), và chiều ngược lại. Cả hai được ghép trong daemon.ts.
export interface PmSide {
   part(desk: string): Pick<PmRoom, 'pm' | 'plans'>;
   // The desk whose PM this chat is. VI: Bàn mà chat này là PM.
   deskOf(chatId: string): string | undefined;
   note(desk: string, line: NewLine): void;
   // The team or the choice of `Commands` changed: plans still open get the access of now, as a new `rev`. VI: Đội hoặc lựa chọn `Commands` vừa đổi: các kế hoạch còn mở nhận mức quyền mới, thành một `rev` mới.
   refit(desk: string): void;
   // Something the PM has to see to: a bot asks or the person sends work back, its question is still open after the PM rested, two jobs meet, a job ended.
   // VI: Điều PM phải lo: một bot hỏi hoặc người dùng trả việc lại, câu hỏi đó vẫn mở khi PM đã nghỉ, hai việc đụng nhau, một việc đã kết thúc.
   // `step`: whose question it is, so it can be taken back once the person has answered (`told`). VI: `step`: câu hỏi của bước nào, để rút lại khi người dùng đã trả lời (`told`).
   wake(desk: string, why: 'question' | 'unanswered' | 'rounds' | 'overlap' | 'ended', text: string, job?: string, step?: string): void;
}
export interface JobSide {
   // Keeps the choice that came with a yes (`pm.agree`). It calls no `refit`: who asks makes the plan anew. VI: Ghi lựa chọn đi kèm lời đồng ý (`pm.agree`). Không gọi `refit`: bên gọi tự tính lại kế hoạch.
   commands(desk: string, choice: Commands): Promise<void>;
   // Thrown while the files cannot be read yet, so no block of facts is made of nothing. VI: Ném lỗi khi chưa đọc được file, để không có khối tình trạng nào dựng từ chỗ trống.
   facts(desk: string): Promise<Pick<PmRoom, 'most' | 'commands' | 'team' | 'jobs'> & Pick<PmState, 'name'>>;
   // Refused, and nothing is kept, when the yes is not for this plan or the choice of `Commands` is missing. Over once the job runs or waits in the queue. VI: Bị từ chối, và không giữ lại gì, khi lời đồng ý không dành cho kế hoạch này hoặc chưa có lựa chọn `Commands`. Xong khi việc đã chạy hoặc đã nằm trong hàng chờ.
   // `identifier`: of the task the app made on the yes; the plan itself stays as it was agreed to. VI: `identifier`: của task app vừa tạo khi người dùng đồng ý; bản thân kế hoạch giữ đúng như lúc được đồng ý.
   begin(desk: string, agreed: Agreed, identifier?: string): Promise<void>;
   // The task was made only after the job began. VI: Task chỉ được tạo sau khi việc đã bắt đầu.
   named?(desk: string, job: string, identifier: string): Promise<void>;
}
