// The Flowie mobile protocol, shared word for word by the desktop and the phone app (a test keeps
// apps/mobile/src/protocol.ts identical). A phone is paired by a QR code
// and every frame after the handshake is end-to-end encrypted:
//
// - The pairing code `flowie://pair?code=<base64url JSON>` carries the desktop's addresses, its static
//   X25519 public key (which the phone pins) and a one-time ticket that ends after ten minutes.
// - Each connection: the phone sends `hello` with its static and an ephemeral public key and a nonce;
//   the desktop answers `challenge` with its ephemeral key and nonce. Both derive two keys with
//   HKDF-SHA256 from the static–static and ephemeral–ephemeral X25519 secrets, salted by both nonces:
//   one per direction. Only the holders of both static private keys can derive them, and each
//   connection's keys are new.
// - Frames are AES-256-GCM with the frame number as the nonce, which must go up by one each time: a
//   replayed, reordered or altered frame ends the connection.
// - The phone's first sealed frame is `auth`, with the ticket when it is being paired. The desktop's first is `welcome`, with
//   the addresses it has now in `endpoints`, or `refused` when it does not know this phone and the ticket is no good. Being sealed, only
//   the paired desktop can say that, and only for this connection; a bare close may come from anyone. A desktop up to 0.49.1 sends
//   neither, only the close.
//
// VI: Giao thức mobile của Flowie, desktop và app điện thoại dùng y hệt nhau (một test giữ cho
// VI: apps/mobile/src/protocol.ts giống hệt). Điện thoại được ghép đôi bằng mã
// VI: QR và mọi khung tin sau bước bắt tay đều được mã hoá đầu cuối:
// VI: - Mã ghép đôi `flowie://pair?code=<base64url JSON>` chứa địa chỉ desktop, khoá công khai X25519 tĩnh của
// VI:   desktop (điện thoại ghim lại) và một vé dùng một lần, hết hạn sau mười phút.
// VI: - Mỗi kết nối: điện thoại gửi `hello` với khoá công khai tĩnh, khoá tạm thời và một nonce; desktop đáp
// VI:   `challenge` với khoá tạm thời và nonce của nó. Hai bên dẫn xuất hai khoá bằng HKDF-SHA256 từ bí mật X25519
// VI:   tĩnh–tĩnh và tạm thời–tạm thời, muối là hai nonce: mỗi chiều một khoá. Chỉ ai giữ cả hai khoá riêng tĩnh
// VI:   mới dẫn xuất được, và mỗi kết nối có khoá mới.
// VI: - Khung tin dùng AES-256-GCM với số thứ tự làm nonce, phải tăng đúng một mỗi lần: khung bị phát lại, đảo
// VI:   thứ tự hay sửa đổi sẽ cắt kết nối.
// VI: - Khung mã hoá đầu tiên của điện thoại là `auth`, kèm vé khi đang ghép đôi. Khung đầu tiên của desktop là `welcome`, kèm
// VI:   các địa chỉ nó đang có trong `endpoints`, hoặc `refused` khi nó không biết điện thoại này và vé không dùng được. Vì đã niêm nên chỉ
// VI:   desktop đã ghép mới nói được câu đó, và chỉ cho đúng kết nối này; còn đóng kết nối trần thì ai cũng làm được. Desktop tới 0.49.1 không
// VI:   gửi cả hai, chỉ đóng kết nối.
import { gcm } from '@noble/ciphers/aes';
import { x25519 } from '@noble/curves/ed25519';
import { hkdf } from '@noble/hashes/hkdf';
import { sha256 } from '@noble/hashes/sha2';

export const PROTOCOL_VERSION = 1;
export const PAIRING_LIFETIME = 10 * 60_000;
// The most one frame may carry, so a peer cannot fill the memory. VI: Tối đa một khung được mang.
export const MOST_FRAME = 8 * 1024 * 1024;

export type PairingOffer = {
   v: number;
   name: string;
   endpoints: string[];
   key: string;
   ticket: string;
   expires: number;
};

// The most addresses a code or a greeting names: more would make the QR code too fine to scan. VI: Số địa chỉ tối đa trong mã ghép hay lời chào: nhiều hơn thì mã QR quá dày, khó quét.
export const MOST_ADDRESSES = 8;

// Tailscale's own range, 100.64.0.0/10, as a bare address or as an endpoint. VI: Dải riêng của Tailscale, 100.64.0.0/10, dạng địa chỉ trần hoặc endpoint.
export const isTailscale = (address: string) => /^(ws:\/\/)?100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(address);

export type KeyPair = { secret: Uint8Array; public: Uint8Array };

// What `mobile.overview` returns: worktrees with their open chats and terminals.
// VI: Kết quả của `mobile.overview`: các worktree cùng chat và terminal đang mở.
// A phone that asks for `desks` (below) also gets the tabs of the other kinds, with the file or the address they show in `path`, and what
// a chat said last. VI: Điện thoại hỏi `desks` (bên dưới) còn nhận các tab loại khác, kèm file hoặc địa chỉ đang hiện trong `path`, và câu cuối của chat.
// `ended`: when the last turn of the chat ended, which the results sent lose as the computer starts again. VI: `ended`: lượt cuối của chat kết thúc lúc nào, điều
// VI: mà các kết quả gửi kèm bị mất khi máy tính khởi động lại.
export type OverviewTab = {
   id: string;
   kind: 'chat' | 'terminal' | 'git' | 'diff' | 'file' | 'browser' | 'checks' | 'processes' | 'board';
   path?: string;
   staged?: boolean;
   commit?: string;
   last?: string;
   ended?: number;
   label: string;
   agent?: string;
   chatId?: string;
   ptyId?: string;
   status: string;
   // A terminal agent's state, worked out in the daemon. VI: Trạng thái agent trong terminal, tính ở daemon.
   agentState?: string;
};
// `branch`, `pr` and `at` (last activity) are what the phone shows beside a worktree; an older desktop sends
// none, and `pr` comes only once the desktop has asked the worktree's hosting in the background.
// VI: `branch`, `pr` và `at` (lần hoạt động cuối) là những gì điện thoại hiện cạnh worktree; desktop cũ không
// VI: gửi, và `pr` chỉ có sau khi desktop đã hỏi dịch vụ hosting của worktree ở nền.
export type OverviewWorktree = {
   id: string;
   name: string;
   repo: string;
   tabs: OverviewTab[];
   branch?: string;
   pr?: { number: number; state: 'open' | 'draft' | 'merged' | 'closed' };
   at?: number;
   // The tabs its desk shows as tiles, in order, and the one in front; an older window has not said. VI: Các tab mà bàn của nó hiện thành ô,
   // VI: theo thứ tự, và ô ở trước; cửa sổ cũ hơn thì chưa cho biết.
   tiles?: string[];
   front?: string;
   // Its folder is no longer there: what was said can be read, and nothing new opens in it. VI: Thư mục của nó không còn: nội dung đã nói vẫn đọc được, và không mở được gì mới trong đó.
   gone?: true;
};

// A desk of the computer (`HomeView.projects`), one for each project and the shared one, whose `id` is 'desk' and which has no `repos`. `main`
// is the worktree of the repository's own folder, where new work goes by default; `id` is the `main` of the first. `tabs` are all it shows, in
// order, also those that work in another project; which worktree each works in is told by `worktrees`.
// VI: Một bàn của máy tính (`HomeView.projects`), mỗi dự án một bàn, cộng Bàn chung có `id` là 'desk' và không có `repos`. `main` là worktree ở
// VI: chính thư mục của repository, nơi việc mới mặc định làm; `id` là `main` của repository đầu tiên. `tabs` là mọi tab bàn đó hiện, theo thứ tự, kể
// VI: cả tab làm việc ở dự án khác; tab nào làm ở worktree nào thì `worktrees` cho biết.
export type PhoneProject = {
   id: string;
   name: string;
   repos: { id: string; name: string; main: string }[];
   tabs: string[];
   tiles: string[];
   front?: string;
};

// An agent session this computer keeps (`mobile.sessions(query)`), in Flowie or outside it; `how` it goes on is explained in desk.ts. `open`
// is where it is open in Flowie now. `mobile.session(key)` returns what was said, and `mobile.continue(key, how)` opens it as a chat on the
// computer and returns that chat; it is refused when `how` is no longer what the phone was told.
// VI: Một phiên agent mà máy này giữ (`mobile.sessions(query)`), trong Flowie hoặc bên ngoài; `how` là cách làm tiếp, giải thích trong
// VI: desk.ts. `open` là nơi nó đang mở trong Flowie. `mobile.session(key)` trả về những gì đã nói, còn `mobile.continue(key, how)` mở nó
// VI: thành chat trên máy tính và trả về chat đó; lệnh bị từ chối khi `how` không còn đúng như điện thoại đã được báo.
export type PhoneSession = {
   key: string;
   agent: string;
   title: string;
   place: string;
   from: 'flowie' | 'outside';
   known: boolean;
   how: 'same' | 'copy' | 'new';
   live: boolean;
   last: string;
   at: number;
   open?: { worktreeId: string; chatId?: string; ptyId?: string };
};
export type PhoneSaid = { me: boolean; text: string };

// What `mobile.openOptions` returns: the agents a new chat opened from the phone can run.
// VI: Kết quả của `mobile.openOptions`: các agent mà chat mới mở từ điện thoại chạy được.
export type PhoneOpenOptions = { agents: { id: string; name: string }[] };

// What needs the person: a permission request in an open chat or a terminal. VI: Những gì cần người dùng: yêu cầu cấp quyền trong chat đang mở hoặc terminal.
export type NeedItem =
   | {
        kind: 'approval';
        chatId: string;
        worktreeId: string;
        worktree: string;
        agent: string;
        approvalId: string;
        tool: string;
        detail: string;
        // Why the agent wants to run this command, in its own words, in Flowie Desktop after 0.66.0. VI: Vì sao agent muốn chạy lệnh này, theo lời của chính nó, từ Flowie Desktop sau 0.66.0.
        why?: string;
        // Its answer is a choice made on the card in the chat (`FLOW_TOOL` with `projects`), so a plain yes is not offered.
        // VI: Câu trả lời là một lựa chọn trên thẻ trong chat (`FLOW_TOOL` kèm `projects`), nên không mời đồng ý suông.
        choose?: true;
        at: number;
     }
   // An agent in a terminal that waits for approval; it is answered in the terminal.
   // VI: Agent trong terminal đang chờ duyệt; trả lời ngay trong terminal.
   | {
        kind: 'terminal';
        ptyId: string;
        tabId: string;
        worktreeId: string;
        worktree: string;
        agent: string;
        detail: string;
        at: number;
     }
   // A flow that waits for a decision. A phone makes these itself out of `HomeView.flows`; no computer sends them.
   // VI: Một quy trình đang chờ quyết định. Điện thoại tự dựng chúng từ `HomeView.flows`; không máy tính nào gửi.
   | { kind: 'flow'; runId: string; askId: string; worktreeId: string; worktree: string; task: string; detail: Both; at: number };
// A turn that ended, for Activity's Earlier. VI: Lượt đã kết thúc, cho mục Earlier của Activity.
export type ResultItem = {
   chatId: string;
   // In Flowie Desktop 0.64.0 and newer: the desk of the PM whose turn it was, and `told`: a card of that turn says it, which is among the needs. A phone from before tells the result as ever.
   // VI: Từ Flowie Desktop 0.64.0: bàn của PM vừa xong lượt, và `told`: một thẻ của lượt đó đã nói điều này, thẻ nằm trong những gì cần người dùng. Điện thoại bản trước vẫn báo kết quả như cũ.
   room?: string;
   told?: true;
   worktreeId: string;
   worktree: string;
   agent: string;
   failed: boolean;
   text: string;
   at: number;
};
// A scheduled prompt; `describe` is its schedule in words ("Every day at 08:00"), `place` the project or folder it runs
// in, by name, and '' for the home folder. `lastRun` is how its newest run stands, `started` one from before that was kept. An
// older desktop leaves out `describeVi`, `agent`, `place` and `lastRun`.
// VI: Prompt chạy theo lịch; `describe` là lịch viết bằng lời ("Every day at 08:00"), `place` là tên dự án hay thư mục nó
// VI: chạy, '' là thư mục nhà. `lastRun` là tình trạng lần chạy mới nhất, `started` là lần từ trước khi điều đó được giữ. Desktop
// VI: cũ hơn không gửi `describeVi`, `agent`, `place` và `lastRun`.
export type AutomationSummary = {
   id: string;
   name: string;
   describe: string;
   describeVi?: string;
   enabled: boolean;
   nextRunAt?: number;
   lastRunAt?: number;
   agent?: string;
   place?: string;
   lastRun?: { at: number; status: 'started' | 'working' | 'waiting' | 'finished' | 'stopped' | 'failed' | 'missed' };
};
// What `mobile.automation(id)` returns, for its sheet: `every` and `time` only for a schedule the phone's form has, `run` the
// newest run, `error` why it failed. `mobile.changeAutomation(id, { name?, prompt?, every?, time?, project?, agent? })` changes
// what is given, `mobile.runAutomation(id)` starts it and answers like `run`, `mobile.removeAutomation(id)` deletes it. A
// desktop without them answers "Not allowed.".
// VI: Kết quả của `mobile.automation(id)`, cho bảng của nó: `every` và `time` chỉ có với lịch mà form của điện thoại có, `run`
// VI: là lần chạy mới nhất, `error` là vì sao nó lỗi. `mobile.changeAutomation(id, { name?, prompt?, every?, time?, project?,
// VI: agent? })` đổi những gì được gửi, `mobile.runAutomation(id)` chạy nó và trả lời như `run`, `mobile.removeAutomation(id)`
// VI: xoá nó. Desktop chưa có các method này trả lời "Not allowed.".
export type PhoneAutomation = {
   prompt: string;
   every?: 'daily' | 'weekdays' | 'hourly';
   time?: string;
   problem?: { vi: string; en: string };
   run?: { at: number; status: NonNullable<AutomationSummary['lastRun']>['status']; error?: string; errorVi?: string; chatId?: string; worktreeId?: string };
};
// What `mobile.usage(asked)` returns: each enabled agent's plan usage as Desktop's Usage pane reads it;
// `asked` reads again sooner, as the pane's refresh does. `checkedAt` 0 means never read; `problem` says why the
// last read failed. A desktop without the method answers "Not allowed.".
// VI: Kết quả của `mobile.usage(asked)`: usage gói của từng agent đang bật, như pane Usage của Desktop đọc; `asked`
// VI: đọc lại sớm hơn, như nút làm mới của pane. `checkedAt` 0 là chưa đọc; `problem` cho biết vì sao lần đọc gần
// VI: nhất lỗi. Desktop chưa có method này trả lời "Not allowed.".
export type PhoneUsage = {
   agent: string;
   windows: { key: string; label: string; usedPercent: number; resetsAt?: number }[];
   plan?: string;
   problem?: string;
   checkedAt: number;
};
// A file of a chat message as the phone sees it: `ref` names it in calls about that chat. A desktop that
// cannot take images sends none. `chat.attach(chatId, name, upload, part, last)` keeps an image: its base64
// comes in parts under one `upload` id, so no frame holds up the phone, and the last part returns this;
// `chat.attachment(chatId, ref)` returns a thumbnail as a data URL ('' when there is none), and
// `chat.message(chatId, text, refs)` sends at most five.
// VI: File của một tin nhắn chat theo cách điện thoại thấy: `ref` là tên gọi của nó trong các lời gọi về chat đó.
// VI: Desktop không nhận ảnh thì không gửi trường này. `chat.attach(chatId, name, upload, part, last)` giữ một ảnh:
// VI: base64 của nó đến theo từng phần dưới cùng một mã `upload`, để không khung nào làm điện thoại đứng, và phần cuối
// VI: trả về kiểu này; `chat.attachment(chatId, ref)` trả về ảnh thu nhỏ dạng data URL ('' khi không có), và
// VI: `chat.message(chatId, text, refs)` gửi tối đa năm ảnh.
export type PhoneAttachment = { name: string; mime: string; size: number; ref?: string };
// A worktree's changes as the phone shows them (phone.ts). VI: Thay đổi của một worktree như điện thoại hiện (phone.ts).
export type PhoneChange = { path: string; status: string; added: number; removed: number };
// `head` is the commit the branch stands on; `ahead` counts the commits not pushed and `behind` those not pulled, as of the last fetch.
// `upstream` says the branch has one to pull from. An older desktop leaves these out.
// VI: `head` là commit mà nhánh đang đứng; `ahead` đếm commit chưa push và `behind` đếm commit chưa pull, tính theo lần fetch gần nhất.
// VI: `upstream` cho biết nhánh có nơi để pull. Desktop cũ không gửi các trường này.
// `hosted`: its remote is on GitHub or Azure DevOps, so `mobile.pr` can answer. VI: `hosted`: remote nằm trên GitHub hoặc Azure DevOps, nên `mobile.pr` trả lời được.
// `writer`: the agent `mobile.writeCommit` asks, only in the answer to `mobile.changes`. VI: `writer`: agent mà `mobile.writeCommit` hỏi, chỉ có trong câu trả lời của `mobile.changes`.
export type PhoneChanges = { branch: string; staged: PhoneChange[]; unstaged: PhoneChange[]; hidden: number; more?: boolean; tree?: string; head?: string; ahead?: number; behind?: number; upstream?: boolean; hosted?: boolean; writer?: string };
// The branch's newest pull request (`mobile.pr`); `again` on a check says it can run again. `problem` is why the service could not be asked.
// `mobile.prLog(worktreeId, name)` reads why a check failed, `mobile.prNotes` the comments nobody dealt with, `mobile.rerunChecks` runs the
// failed ones again, and `mobile.mergePr(worktreeId, branch, head, way)` merges what the person was shown, one of `mobile.mergeWays`.
// VI: Pull request mới nhất của nhánh (`mobile.pr`); `again` ở một check nghĩa là chạy lại được. `problem` là lý do không hỏi được dịch vụ.
// VI: `mobile.prLog(worktreeId, name)` đọc vì sao một check lỗi, `mobile.prNotes` đọc các nhận xét chưa ai xử lý, `mobile.rerunChecks` chạy lại
// VI: các check lỗi, và `mobile.mergePr(worktreeId, branch, head, way)` merge đúng những gì người dùng đã thấy, theo một cách trong `mobile.mergeWays`.
export type PhoneCheck = { name: string; state: 'success' | 'failure' | 'pending' | 'skipped'; url?: string; again?: boolean; tookMs?: number };
export type PhonePull = {
   branch: string;
   problem?: string;
   pr?: {
      number: number;
      url: string;
      title: string;
      state: 'open' | 'draft' | 'merged' | 'closed';
      base?: string;
      head?: string;
      conflict?: boolean;
      checks: PhoneCheck[];
      reviews: { who: string; state: 'approved' | 'changes' | 'waiting' }[];
   };
};
export type PhoneCheckLog = { places: { path: string; line?: number; text: string }[]; log: string };
export type PhoneNote = { id: string; who: string; text: string; path?: string; line?: number };
export type PhoneMergeWay = 'merge' | 'squash' | 'rebase';
// The branches a new worktree may start from, the usual one first. VI: Các nhánh mà worktree mới có thể tách ra, nhánh thường dùng đứng đầu.
export type PhoneBranches = { names: string[] };
// `mobile.newWorktree(worktreeId, asked)` takes one of four: `{ branch, base, kind }`; and, from a computer that answers `projects`,
// `{ name, kind, message? }`, where the computer names the branch after `name` and starts it at the newest of the usual branch, and
// `{ branch, here: true }`, a branch from where that worktree is now with nothing opened in it, and `{ branch, again: true }`, the folder of a branch
// there is, for a chat whose folder is gone. The last three answer once the folder is ready to work in, which may take minutes; `message` is sent by then, or `unsent` says why not. `behind` names the usual branch when its newest
// could not be fetched, so the new one starts at what the computer has.
// VI: `mobile.newWorktree(worktreeId, asked)` nhận một trong bốn dạng: `{ branch, base, kind }`; và, với máy tính có trả lời `projects`,
// VI: `{ name, kind, message? }`, khi đó máy tính đặt tên nhánh theo `name` và tách từ bản mới nhất của nhánh thường dùng, và
// VI: `{ branch, here: true }`, một nhánh tách từ chỗ worktree đó đang đứng mà không mở gì trong đó, và
// VI: `{ branch, again: true }`, thư mục cho một nhánh đang có, dành cho chat bị mất thư mục. Ba dạng sau trả lời khi thư mục đã sẵn sàng để làm việc, có thể mất vài phút; lúc đó `message` đã được gửi, hoặc `unsent` cho biết vì sao chưa. `behind` là tên nhánh thường dùng khi không lấy
// VI: được bản mới nhất của nó, nên nhánh mới bắt đầu từ bản máy tính đang có.
export type PhoneNewWorktree = { worktreeId: string; branch: string; chatId?: string; ptyId?: string; behind?: string; unsent?: { vi: string; en: string }; made?: PhoneMadeBranch };
// A branch made for a chat that is to move there, given back with `here` and sent along with the move: `at` is the commit it starts at and `from` the
// branch it was made from, empty without one. Commits made while the move waits are then brought to it.
// VI: Nhánh được tạo cho chat sắp chuyển sang, trả về cùng `here` và được gửi kèm lần chuyển: `at` là commit nó bắt đầu, `from` là nhánh nó tách ra, để
// VI: trống nếu không có. Nhờ đó commit có thêm trong lúc chờ chuyển được mang sang nhánh này.
export type PhoneMadeBranch = { branch: string; at: string; from: string };

// A chat goes on in another worktree (DTD-2403), on a computer that answers `projects`. `mobile.moveLook(chatId)` says what is not committed
// where it works and which worktrees it may go to; `chat.move(chatId, PhoneChatMove, now?)` takes it there, `chat.moveCancel` drops a move that
// waits for the turn to end, `chat.moveRetry` tries again to put back one that failed halfway, and `chat.moveUndo` takes the last one back. These
// are the computer's own calls, and what they mean is said in ai/types.ts: `seen` are all the files the person was shown, `mine` those this chat
// wrote, `others` the chats that wrote it too, and with `misfits` nothing was changed. `behind`: the turn is over and only work it left running in the
// background keeps the chat busy. `hidden` counts the files that may hold secrets: a phone is not told their names, and a move it asks for leaves them where they are.
// VI: Chat làm tiếp ở worktree khác (DTD-2403), trên máy tính có trả lời `projects`. `mobile.moveLook(chatId)` cho biết những gì chưa commit ở nơi
// VI: chat đang làm và các worktree chat có thể sang; `chat.move(chatId, PhoneChatMove, now?)` đưa chat sang, `chat.moveCancel` bỏ lần chuyển đang
// VI: chờ hết lượt, `chat.moveRetry` thử lại việc trả về của lần hỏng giữa chừng, còn `chat.moveUndo` hoàn tác lần vừa rồi. Đây là lệnh của chính
// VI: máy tính, ý nghĩa ghi ở ai/types.ts: `seen` là mọi file người dùng đã được xem, `mine` là file chat này đã ghi, `others` là các chat khác cũng
// VI: ghi nó, và có `misfits` thì chưa có gì thay đổi. `behind`: lượt đã xong, chat chỉ còn bận vì việc nó để chạy nền. `hidden` đếm các file có thể chứa bí mật: điện thoại không được biết tên, và lần chuyển do
// VI: điện thoại yêu cầu để chúng ở nguyên chỗ cũ.
export type PhoneChatMove = { to: string; keep: 'take' | 'commit' | 'leave'; files: string[]; seen?: string[]; message?: string; made?: PhoneMadeBranch };
export type PhoneMisfit = { path: string; why: 'conflict' | 'dirty' | 'taken' | 'kind' | 'big' };
export type PhoneMoveFile = { path: string; status: string; was?: string; mine: boolean; others: string[] };
export type PhoneMovePlace = { id: string; repo: string; branch: string; main?: true };
export type PhoneMoveLook = { files: PhoneMoveFile[]; hidden: number; busy: boolean; behind?: true; no?: { vi: string; en: string }; places: PhoneMovePlace[] };
export type PhoneMoveDone = { waits?: true; misfits?: PhoneMisfit[] };

// The runs of GitHub Actions or Azure Pipelines (DTD-2306), what waits or runs first. `mobile.runs(worktreeId, repo, most)` reads those of one of
// `repos`: the worktree's own, first in the list, and the others linked to the same Flowie project; without `repo` its own. `branch` is the one
// checked out there. `problem` is why the service could not be asked, and `none` says there is nothing to ask. `mobile.runSteps(worktreeId, repo,
// project, run)` reads the stages, jobs and steps of a run in order, and `mobile.runLog(worktreeId, repo, project, run, log, step)` the end of a
// step's log, where a line may start with `##[error]`, `##[warning]` and the like.
// VI: Các lượt chạy của GitHub Actions hoặc Azure Pipelines (DTD-2306), lượt đang chờ hay đang chạy đứng đầu. `mobile.runs(worktreeId, repo, most)`
// VI: đọc các lượt của một repo trong `repos`: repo của chính worktree đứng đầu, rồi các repo khác liên kết với cùng dự án Flowie; không có `repo` là
// VI: repo của chính nó. `branch` là nhánh đang mở ở đó. `problem` là lý do không hỏi được dịch vụ, còn `none` nghĩa là không có gì để hỏi.
// VI: `mobile.runSteps(worktreeId, repo, project, run)` đọc các stage, job và bước của một lượt theo thứ tự, và `mobile.runLog(worktreeId, repo,
// VI: project, run, log, step)` đọc phần cuối log của một bước, trong đó một dòng có thể bắt đầu bằng `##[error]`, `##[warning]` và tương tự.
export type PhoneRun = { id: number; project: string; name: string; number: string; branch: string; pr?: string; state: PhoneCheck['state']; at: number; tookMs?: number; url: string };
export type PhoneRuns = { hosting: 'github' | 'azure' | 'none'; repos: { id: string; name: string }[]; branch: string; runs: PhoneRun[]; more: boolean; problem?: { vi: string; en: string } };
export type PhoneRunStep = { id: string; name: string; kind: 'stage' | 'job' | 'step'; depth: number; state: PhoneCheck['state']; tookMs?: number; since?: number; log?: number };
export type PhoneRunLog = { lines: string[]; cut: boolean };

// What the chats and terminals of the computer are running (`mobile.processes()`, DTD-2306), with Flowie itself. The command line stays on the
// computer, as it may hold a key: `file` is only the name of the script a program such as Node.js runs. `in` is the program that started it,
// `what` says it is the agent of its chat or the shell of its terminal, `cpu` is a share of the whole computer in percent, `forMs` how long it
// has run. `mobile.stopProcess(pid, startedAt, force)` asks one to end, or with `force` ends it and all it started; it is refused unless `mayStop`,
// for a part of Flowie, and when that number no longer belongs to the program started then.
// VI: Những gì chat và terminal trên máy tính đang chạy (`mobile.processes()`, DTD-2306), kèm chính Flowie. Dòng lệnh ở lại máy tính vì có thể chứa
// VI: khoá: `file` chỉ là tên file mà một chương trình như Node.js đang chạy. `in` là chương trình đã mở nó, `what` cho biết nó là agent của chat hay
// VI: shell của terminal, `cpu` là phần trăm của cả máy, `forMs` là đã chạy bao lâu. `mobile.stopProcess(pid, startedAt, force)` yêu cầu một chương
// VI: trình kết thúc, hoặc với `force` thì dừng nó cùng mọi thứ nó đã mở; bị từ chối khi không `mayStop`, khi là một phần của Flowie, và khi số đó
// VI: không còn thuộc chương trình đã mở vào lúc ấy.
export type PhoneProcess = { pid: number; startedAt: string; name: string; file?: string; in?: number; what?: 'agent' | 'shell'; own?: boolean; cpu: number; memory: number; forMs: number; worktreeId?: string; chatId?: string; ptyId?: string; agent?: string };
export type PhoneProcesses = { rows: PhoneProcess[]; totalMemory: number; mayStop: boolean };

// The commits of the branch a worktree is on, and one of them with its files (phone.ts); `refs` are the branches and tags on it.
// `hidden` counts the files left out because they may hold secrets.
// VI: Các commit của nhánh mà worktree đang mở, và một commit kèm các file (phone.ts); `refs` là nhánh và tag nằm trên commit.
// VI: `hidden` đếm các file bị bỏ ra vì có thể chứa bí mật.
// `row` is what the graph draws beside it: the commit's lane, and the lines of the upper and lower half as [lane it starts in, lane it
// ends in]. VI: `row` là những gì đồ thị vẽ cạnh nó: làn của commit, và các đường ở nửa trên, nửa dưới dạng [làn bắt đầu, làn kết thúc].
export type PhoneCommit = { hash: string; author: string; at: number; subject: string; refs: string[]; row?: { lane: number; up: [number, number][]; down: [number, number][]; width: number } };
export type PhoneCommits = { commits: PhoneCommit[]; more: boolean };
export type PhoneCommitDetails = { hash: string; author: string; at: number; message: string; files: PhoneChange[]; hidden: number; more?: boolean };

// One folder of a worktree (`mobile.folder`): folders first; `more` when it holds more than is sent.
// VI: Một thư mục của worktree (`mobile.folder`): thư mục đứng trước; `more` khi còn nhiều hơn phần được gửi.
export type PhoneFolder = { entries: { name: string; folder?: boolean }[]; more?: boolean };

// The lines `mobile.search` finds in the files of a worktree; `more` when there are others.
// VI: Các dòng `mobile.search` tìm thấy trong file của một worktree; `more` khi còn dòng khác.
export type PhoneFoundLines = { lines: { path: string; line: number; text: string }[]; more?: boolean };

// What `mobile.readFile`, `mobile.diff` and `mobile.commitDiff` return when asked with a last `true`; an older desktop returns the text alone.
// `colours` has a row for each line of the file, or of the diff as the phone reads it (diff.ts): [length, colour, length, colour, …], where
// the colour is 0 plain, 1 keyword, 2 string, 3 value, 4 name, 5 type or 6 comment. It is left out for an unknown language or a long file.
// VI: Kết quả của `mobile.readFile`, `mobile.diff` và `mobile.commitDiff` khi được hỏi kèm `true` ở cuối; desktop cũ hơn chỉ trả về chữ.
// VI: `colours` có một hàng cho mỗi dòng của file, hoặc của diff như điện thoại đọc (diff.ts): [độ dài, màu, độ dài, màu, …], với màu là 0 thường,
// VI: 1 từ khoá, 2 chuỗi, 3 giá trị, 4 tên, 5 kiểu, 6 ghi chú. Không có với ngôn ngữ lạ hoặc file dài.
export type PhoneCode = { text: string; colours?: number[][] };

// What `mobile.home` returns. `images` says the desktop takes images from a phone; `machine` is the computer's
// model and system ("HP ZBook … · Windows"); `doing` is the step running now in each chat at work, by chat id. An
// older desktop leaves them out.
// VI: Kết quả của `mobile.home`. `images` cho biết desktop nhận ảnh từ điện thoại; `machine` là model và hệ điều
// VI: hành của máy ("HP ZBook … · Windows"); `doing` là bước đang chạy trong từng chat đang làm việc, theo id chat.
// VI: Desktop cũ hơn không có các trường này.
// The tasks of the Flowie project a repository is linked to (`mobile.tasks(worktreeId, done)`), in the team's own order and each status as
// the Tasks tile colours it; a status without `color` takes a grey of the phone's theme. `done` also brings those finished in the last 30
// days. `mine` is left out when nobody is known to be signed in. One task in full comes from `mobile.task(worktreeId, id)`. The computer's
// app asks Flowie: its token never leaves the computer.
// VI: Các task của dự án Flowie mà một repository được liên kết (`mobile.tasks(worktreeId, done)`), đúng thứ tự của team và mỗi trạng thái mang màu
// VI: như ô Tasks; trạng thái không có `color` thì dùng màu xám theo theme của điện thoại. `done` kèm cả task xong trong 30 ngày qua. `mine` bị bỏ khi
// VI: không biết ai đang đăng nhập. Một task đầy đủ thì lấy từ `mobile.task(worktreeId, id)`. App trên máy tính hỏi Flowie: token không rời máy tính.
export type PhoneTasks = { project: string; person: boolean; columns: PhoneTaskColumn[] };
export type PhoneTaskColumn = { name: string; category: 'TRIAGE' | 'BACKLOG' | 'UNSTARTED' | 'STARTED' | 'COMPLETED' | 'CANCELED'; color?: string; tasks: PhoneTask[] };
export type PhoneTask = { id: string; title: string; priority: 'NONE' | 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT'; mine?: boolean; who?: string; due?: string; tags?: string[]; session?: PhoneTaskSession };
// The open session that has the task, by its chat or its terminal. VI: Phiên đang mở đang giữ task, theo chat hoặc terminal của nó.
export type PhoneTaskSession = { chatId?: string; ptyId?: string; state: 'queued' | 'working' | 'asks' | 'done' | 'failed' | 'stopped' };
export type PhoneTaskPage = { id: string; title: string; status?: string; parent?: string; text?: string; comments: { author: string; at: string; text: string }[]; documents: string[]; link: string; session?: PhoneTaskSession };

// A run of a flow (DTD-2281) as the computer shows it, with the questions only the person answers. `mobile.answerFlow(run, ask, option, commit)`
// answers one, for the commit it was asked about; `deploy` on a question says that a yes lets a deploy go. `mobile.flows(worktreeId, language)`
// returns the flows saved for a project, `mobile.startFlow(worktreeId, { flow, rev, task, fresh })` gives a task to one of them by its place in
// that list. When the desk has its number of tasks at work, the task waits: the answer says `waiting`, and it is among the runs as one with
// `waiting`, no lead yet, and a step whose note says which it is in the queue and why. A phone cannot change the queue.
// VI: Một lần chạy của quy trình (DTD-2281) như máy tính hiện nó, kèm những câu hỏi chỉ người dùng trả lời. `mobile.answerFlow(run, ask, option,
// VI: commit)` trả lời một câu, cho đúng commit mà nó hỏi; `deploy` trên câu hỏi cho biết đồng ý là cho deploy đi. `mobile.flows(worktreeId,
// VI: language)` trả các quy trình đã lưu của một dự án, `mobile.startFlow(worktreeId, { flow, rev, task, fresh })` giao một task cho một quy trình
// VI: theo vị trí của nó trong danh sách đó. Khi bàn đã đủ số task đang làm thì task phải chờ: câu trả lời có `waiting`, và nó nằm trong các lần chạy
// VI: dưới dạng một lần có `waiting`, chưa có trưởng nhóm, và một bước mà ghi chú nói nó đứng thứ mấy và vì sao. Điện thoại không đổi được hàng chờ.
export type Both = { vi: string; en: string };
export type PhoneFlowState = 'idle' | 'run' | 'ask' | 'done' | 'fail' | 'skip' | 'limit';
export type PhoneFlowStep = { id: string; kind: string; name: Both; icon: string; agent?: string; model?: string; access: string; what: string; state: PhoneFlowState; note?: Both; startedAt?: number; endedAt?: number; chatId?: string; worktreeId?: string; optional?: boolean };
export type PhoneFlowLink = { id: string; a: string; b: string; kind: 'ok' | 'fail' | 'if'; rounds?: number; round?: number; text?: string; active?: boolean; to?: string };
// `until`, in Flowie Desktop after 0.68.0: nobody has to answer, as the step goes on by itself then. Its words name that time.
// VI: `until`, từ Flowie Desktop sau 0.68.0: không ai phải trả lời, vì tới lúc đó bước tự đi tiếp. Lời của nó có ghi giờ.
export type PhoneFlowAsk = { id: string; at: number; step: string; why: string; commit?: string; deploy?: boolean; until?: number; title: Both; text: Both; facts: { ok: boolean; words: Both }[]; said?: string; options: { id: string; label: Both; main?: boolean }[] };
export type PhoneFlowRun = {
   id: string;
   flow: { name: string };
   task: { identifier?: string; title: string };
   worktreeId: string;
   branch?: string;
   // The chat that leads it. VI: Chat dẫn dắt nó.
   lead: string;
   state: 'run' | 'ask' | 'done' | 'stopped';
   waiting?: true;
   round: number;
   commit?: string;
   startedAt: number;
   endedAt?: number;
   note?: Both;
   steps: PhoneFlowStep[];
   links: PhoneFlowLink[];
   asks: PhoneFlowAsk[];
};

// The room of a project's PM (DTD-2431), for a phone that asked for home with `{ rooms: true }`. A computer from before the PM sends no
// `rooms`, and the phone keeps the screen of runs. `mobile.room(desk, after)` returns the lines of its journal after that number, the newest 200
// for 0. `mobile.tellPm(desk, text, shown)` writes to the PM: "go ahead" counts only with `shown`, the one plan on the screen. The buttons are
// `mobile.agreePlan(desk, shown)`, `mobile.dropPlan(desk, plan)`, `mobile.pauseJob(desk, job)` and `mobile.resumeJob(desk, job)`; a job's questions
// are answered with `mobile.answerFlow`. Merging (`merge` on a question), how commands run (`choose` on a plan), and the agent and access of a
// bot are for the computer only.
// VI: Phòng của PM dự án (DTD-2431), cho điện thoại hỏi màn đầu kèm `{ rooms: true }`. Máy tính bản trước khi có PM không gửi `rooms`, và điện thoại
// VI: giữ màn các lần chạy. `mobile.room(desk, after)` trả các dòng nhật ký sau số đó, với 0 là 200 dòng mới nhất. `mobile.tellPm(desk, text,
// VI: shown)` nhắn cho PM: "làm đi" chỉ được tính khi kèm `shown`, kế hoạch duy nhất đang hiện. Các nút là `mobile.agreePlan(desk, shown)`,
// VI: `mobile.dropPlan(desk, plan)`, `mobile.pauseJob(desk, job)` và `mobile.resumeJob(desk, job)`; câu hỏi của một việc trả lời bằng
// VI: `mobile.answerFlow`. Gộp (`merge` trên câu hỏi), cách chạy lệnh (`choose` trên kế hoạch), agent và quyền của bot chỉ làm được trên máy tính.
// `taskShown`: the card on this phone showed that the yes makes a task in Flowie, and in which project (`newTask`). Without it the yes counts for the
// work only: the job runs, no task is made, and the room says that it can be made from the computer.
// VI: `taskShown`: thẻ trên điện thoại này đã hiện rằng lời đồng ý sẽ tạo một task trong Flowie, và ở dự án nào (`newTask`). Thiếu nó thì lời đồng ý chỉ tính
// VI: cho phần việc: việc vẫn chạy, không tạo task nào, và phòng ghi rằng có thể tạo từ máy tính.
export type PhonePlanShown = { id: string; rev: number; hash: string; taskShown?: true };
export type PhonePlan = Omit<PhonePlanShown, 'taskShown'> & {
   at: number;
   task: PhoneFlowRun['task'];
   goal: string;
   // What will be done and what to weigh, and the project of Flowie in which a yes makes a task (DTD-2444). The card shows all three: they are part of what is agreed to.
   // VI: Những gì sẽ làm và điều cần cân nhắc, và dự án Flowie mà lời đồng ý sẽ tạo task trong đó (DTD-2444). Thẻ hiện cả ba: chúng là một phần của điều được đồng ý.
   todo?: string[];
   mind?: string[];
   newTask?: string;
   flow: string;
   steps: { id: string; kind: string; name: Both; agent?: string; access: string; brief: string; skip?: boolean; why?: string | Both }[];
   after?: string;
   choose?: true;
   // In Flowie Desktop after 0.66.0, as `why` of a step that is left out: the files the PM expects to change, and what the version before said.
   // VI: Từ Flowie Desktop sau 0.66.0, cũng như `why` của bước bị bỏ: các file PM dự kiến sửa, và bản trước đã ghi gì.
   files?: string[];
   before?: { goal: string; todo?: string[]; mind?: string[] };
};
// `brief`, in Flowie Desktop after 0.68.0: what the bots that a yes lets deploy were told to do. VI: `brief`, từ Flowie Desktop sau 0.68.0: lời đã giao cho các bot sẽ deploy khi được đồng ý.
export type PhoneRoomAsk = PhoneFlowAsk & { merge?: { into: string }; brief?: string };
export type PhoneJob = {
   id: string;
   task: PhoneFlowRun['task'];
   state: 'queue' | 'run' | 'ask' | 'paused' | 'broken' | 'done' | 'stopped';
   paused?: 'person' | 'room';
   place?: number;
   after?: string;
   problem?: Both;
   starting?: true;
   // `card`: the open card of `choices` with the question of its bot; `question`: what it asks the person, with a card or without, in Flowie Desktop 0.64.0 and newer.
   // VI: `card`: thẻ `choices` đang mở, mang câu hỏi của bot ở bước đó; `question`: điều nó hỏi người dùng, có thẻ hay không, từ Flowie Desktop 0.64.0.
   steps: { id: string; role: string; kind: string; name: Both; state: PhoneFlowState; card?: string; question?: string }[];
   // `quiet`: when its bot last showed a sign of work, only once that is some minutes ago. VI: `quiet`: lần cuối bot của nó có dấu hiệu đang làm, chỉ có khi đã qua vài phút.
   now?: { step: string; role: string; words: Both; since: number; quiet?: number };
   goal?: string;
   mind?: string[];
   round?: number;
   rounds?: number;
   asks: PhoneRoomAsk[];
   overlaps?: { job: string; task: PhoneFlowRun['task']; files: string[] }[];
   branch?: string;
   pull?: { number: number; url: string; state: 'open' | 'merged' };
   // In Flowie Desktop 0.67.0 and newer, of a job that is over in a project on no service; `done`: the person merged it on the computer, into which branch.
   // VI: Từ Flowie Desktop 0.67.0, của việc đã xong ở dự án không nằm trên dịch vụ nào; `done`: người dùng đã gộp nó trên máy tính, vào nhánh nào.
   here?: { commit: string; done?: { into: string; at: number } };
   worktreeId?: string;
   // Led by a chat of its own: a phone does not pause it. VI: Do một chat riêng dẫn: điện thoại không tạm dừng nó.
   lead?: string;
   startedAt?: number;
   endedAt?: number;
};
export type PhoneRoom = {
   desk: string;
   // From 0.61.0 on, `name`: what the person calls the PM; `runs`: the model its chat said it runs, with none chosen.
   // VI: Từ bản 0.61.0, `name`: tên người dùng đặt cho PM; `runs`: model mà chat của nó báo đang chạy, khi không chọn model nào.
   pm: { agent: string; model?: string; name?: Both; runs?: string; state: 'new' | 'rest' | 'work' | 'limit' | 'failed'; resetsAt?: number };
   most: number;
   team: { id: string; kind: string; name: Both; icon: string; what: string; agent?: string; model?: string; access: string; asks?: true; jobs: string[] }[];
   plans: PhonePlan[];
   jobs: PhoneJob[];
   // In Flowie Desktop after 0.66.0, only when the PM reads the person's own folder, which may be older than `branch`: by how many commits, as far as is known.
   // VI: Từ Flowie Desktop sau 0.66.0, chỉ có khi PM đọc chính thư mục của người dùng, vốn có thể cũ hơn `branch`: thiếu bao nhiêu commit, theo những gì đã biết.
   folder?: { branch: string; behind?: number };
   // The computer answers `mobile.jobChanges` and `mobile.jobDiff`. VI: Máy tính trả lời `mobile.jobChanges` và `mobile.jobDiff`.
   changes?: true;
};
// What a job changed up to `commit`: `mobile.jobChanges(desk, job)`. One file of it comes from `mobile.jobDiff(desk, job, commit, path)` as `PhoneCode`. Both only
// read. `hidden` counts the files that may hold secrets, which are not sent; `more`, those beyond the list.
// VI: Một việc đã đổi gì tới `commit`: `mobile.jobChanges(desk, job)`. Một file trong đó lấy bằng `mobile.jobDiff(desk, job, commit, path)`, trả về `PhoneCode`. Cả hai
// VI: chỉ đọc. `hidden` đếm các file có thể chứa bí mật nên không gửi; `more` đếm các file ngoài danh sách.
export type PhoneJobChanges = { commit: string; files: PhoneChange[]; hidden: number; more: number };
export type PhoneRoomLine = { n: number; at: number } & (
   // `card`: pressed on that card of `choices`. VI: `card`: được bấm trên thẻ `choices` đó.
   | { kind: 'say'; text: string; files?: number; by?: string; card?: string }
   | { kind: 'said'; text: string }
   | { kind: 'plan'; plan: PhonePlan }
   | { kind: 'plan-end'; plan: string; how: 'agreed' | 'dropped' | 'changed'; consent?: { how: 'words' | 'button'; words?: string; by: string } }
   | { kind: 'job'; job: string; task: PhoneFlowRun['task']; what: 'began' | 'waits' | 'paused' | 'on' | 'done' | 'stopped' | 'merged' }
   | { kind: 'ask'; job: string; ask: PhoneRoomAsk }
   | { kind: 'answer'; job: string; ask: string; label?: Both; by: string }
   // `choices`, in Flowie Desktop 0.63.0 and newer: a bot's question with the answers the PM suggests, which `words` say too. The card is open while a step of
   // its job names `card`; the `say` line with that `card` is the answer that was pressed. Only the computer has the buttons, so a phone answers in words.
   // VI: `choices`, có từ Flowie Desktop 0.63.0: câu hỏi của một bot kèm các câu trả lời PM gợi ý, `words` cũng đã nói đủ. Thẻ còn mở khi một bước của việc còn
   // VI: nêu `card`; dòng `say` mang `card` đó là câu trả lời đã bấm. Chỉ máy tính có nút, nên điện thoại trả lời bằng chữ.
   | { kind: 'note'; words: Both; job?: string; choices?: { card: string; by: Both; text: string; options: string[] } }
);

// One line of what was said in a job: `mobile.job(desk, job, after)`, in Flowie Desktop 0.60.2 and newer, returns those after that number, the newest 200
// for 0, always with the first one, which names the bots. It only reads; what looks like a key stands there as "[hidden]".
// VI: Một dòng trong phần trao đổi của một việc: `mobile.job(desk, job, after)`, có ở Flowie Desktop từ 0.60.2, trả các dòng sau số đó, với 0 là 200 dòng mới
// VI: nhất, luôn kèm dòng đầu là dòng nêu tên các bot. Lệnh này chỉ đọc; chỗ giống khoá được thay bằng "[hidden]".
export type PhoneJobLine = { n: number; at: number } & (
   | { kind: 'start'; flow: string; task: PhoneFlowRun['task']; steps: { id: string; kind: string; name: Both; icon: string; agent?: string }[]; agent?: string }
   | { kind: 'brief'; step: string; text: string; round: number; agent?: string }
   | { kind: 'report'; step: string; text?: string; verdict?: 'pass' | 'fail'; commit?: string; changed?: { files: { path: string; plus: number; minus: number }[]; more?: number } }
   | { kind: 'broke' | 'limit' | 'skip' | 'redo' | 'again'; step: string; note?: Both }
   | { kind: 'back'; from: string[]; to: string[]; round: number }
   | { kind: 'ask'; ask: PhoneRoomAsk }
   | { kind: 'answer'; ask: string; step: string; option: string; label?: Both; commit?: string; by: string }
   | { kind: 'gone'; ask: string }
   // `by` and `to` are there in Flowie Desktop after 0.60.2: words of the PM to a bot, and a bot's question to the PM.
   // VI: `by` và `to` có ở Flowie Desktop sau 0.60.2: lời của PM gửi một bot, và câu hỏi của một bot gửi PM.
   | { kind: 'say' | 'said'; step?: string; text: string; by?: 'pm'; to?: 'pm' }
   | { kind: 'unsent'; step: string; text: string; by?: 'pm' }
   | { kind: 'end'; how: 'done' | 'stopped' }
);

export type HomeView = {
   // For a phone that asked with `{ flows: true }`: the runs that go on and the newest of those that ended. A computer without flows sends none.
   // VI: Dành cho điện thoại đã hỏi kèm `{ flows: true }`: các lần chạy còn đang đi và những lần kết thúc gần nhất. Máy tính chưa có quy trình thì không gửi.
   // `deploy` is false while the person at the computer lets no phone approve a deploy. VI: `deploy` là false khi người ở máy tính không cho điện thoại duyệt deploy.
   flows?: { runs: PhoneFlowRun[]; deploy?: boolean };
   rooms?: PhoneRoom[];
   // For a phone that asked with `{ desks: true }`: the desk on the computer's screen, while its window is open; the computer also answers
   // the calls about sessions, `mobile.front` and `mobile.watch({ tails })`.
   // VI: Cho điện thoại đã hỏi kèm `{ desks: true }`: bàn đang hiện trên màn hình máy tính, khi cửa sổ của nó đang mở; máy tính cũng trả lời
   // VI: các lời gọi về phiên, `mobile.front` và `mobile.watch({ tails })`.
   desks?: { shown?: string };
   // For a phone that asked with `{ desks: true, projects: true }`. With `fresh: true` the computer also reads every branch again, and says so
   // when one differs. VI: Cho điện thoại đã hỏi kèm `{ desks: true, projects: true }`. Kèm `fresh: true` thì máy tính đọc lại mọi nhánh, và
   // VI: báo khi có nhánh khác đi.
   projects?: PhoneProject[];
   // Beside `desks`: the chats at work or waiting for the person that no tab shows. VI: Đi cùng `desks`: các chat đang làm việc hoặc đang chờ người dùng mà không tab nào hiện.
   running?: { chatId: string; worktreeId: string; place: string; title: string; agent: string; status: string; last?: string }[];
   // The computer answers `mobile.changes` and the calls beside it. VI: Máy tính trả lời `mobile.changes` và các lời gọi cùng nhóm.
   changes?: boolean;
   // The computer answers `mobile.push`, `mobile.pull`, `mobile.writeCommit`, `mobile.branches` and `mobile.newWorktree`; `push` is false
   // while the person at the computer does not let phones push. VI: Máy tính trả lời `mobile.push`, `mobile.pull`, `mobile.writeCommit`,
   // VI: `mobile.branches` và `mobile.newWorktree`; `push` là false khi người ở máy tính không cho điện thoại push.
   git?: { push: boolean };
   // The computer answers `mobile.tasks` and `mobile.task`, and takes the task a message gives as the last value of `chat.message`.
   // VI: Máy tính trả lời `mobile.tasks` và `mobile.task`, và nhận task mà một tin nhắn giao ở giá trị cuối của `chat.message`.
   tasks?: boolean;
   // The computer answers `mobile.folder`. VI: Máy tính trả lời `mobile.folder`.
   folders?: boolean;
   // Someone used this computer in the last two minutes, so a phone may stay quiet. VI: Có người dùng máy này trong hai phút qua, nên điện thoại có thể im.
   inUse?: boolean;
   images?: boolean;
   // The computer takes images for a terminal: `pty.attach(terminal, upload, part, last)` puts the path where the person types.
   // VI: Máy tính nhận ảnh cho terminal: `pty.attach(terminal, lượt tải, phần, phần cuối)` đặt đường dẫn vào chỗ người dùng đang gõ.
   terminalImages?: boolean;
   machine?: string;
   doing?: { [chatId: string]: { tool: string; target: string } };
   // Who gave each worker's chat its work, by the worker's chat: the ids only while that chat is open, and the workers
   // it still waits for before it starts. An older desktop sends none.
   // VI: Ai giao việc cho chat của từng worker, theo chat của worker: chỉ có id khi chat đó còn mở, và các worker nó
   // VI: còn chờ trước khi bắt đầu. Desktop cũ không gửi.
   // `running` until it ended or said it is done, which is `done`; `startedAt` and `doneAt` say how long it ran.
   // VI: `running` tới khi nó kết thúc hoặc báo đã xong, tức `done`; `startedAt` và `doneAt` cho biết nó chạy bao lâu.
   workers?: Record<string, { coordinator: string; chatId?: string; worktreeId?: string; waitsFor?: string[]; startedAt?: number; doneAt?: number; running?: boolean; done?: boolean }>;
   // The computer answers `mobile.tellWorker(chat, worker's chat, words)`, `mobile.stopWorker(chat, worker's chat, with those under it)`
   // and `mobile.startWorker(chat, task, project's worktree?)`. VI: Máy tính trả lời `mobile.tellWorker(chat, chat của worker, lời)`,
   // VI: `mobile.stopWorker(chat, chat của worker, cả các worker bên dưới)` và `mobile.startWorker(chat, việc, worktree của dự án?)`.
   crew?: boolean;
   // The computer answers `mobile.renameTab(worktree, tab, name)` for a chat or a terminal; an empty name gives the automatic one back.
   // VI: Máy tính trả lời `mobile.renameTab(worktree, tab, tên)` cho chat hoặc terminal; tên trống thì trả lại tên tự động.
   renames?: boolean;
   host: string;
   worktrees: OverviewWorktree[];
   needs: NeedItem[];
   // Every automation (DTD-2122). Flowie Desktop before 0.42.0 sends none, by which a phone knows it is too old (DTD-2163).
   // `mobile.createAutomation('', { name, prompt, every, time, project?, agent? })` makes one: `project` is a worktree's repo by
   // name or path, or 'home'. VI: Mọi automation (DTD-2122). Flowie Desktop trước 0.42.0 không gửi, nhờ đó điện thoại biết nó quá
   // VI: cũ (DTD-2163). `mobile.createAutomation('', { name, prompt, every, time, project?, agent? })` tạo một automation: `project`
   // VI: là tên hay đường dẫn dự án, hoặc 'home'.
   automations: AutomationSummary[];
   sessions: number;
};

// One key per request, so a request is told only once; a terminal agent that asks again is a new one.
// VI: Mỗi yêu cầu một khoá, để mỗi yêu cầu chỉ báo một lần; agent trong terminal hỏi lại là yêu cầu mới.
export const needKey = (need: NeedItem) => (need.kind === 'approval' ? need.approvalId : need.kind === 'flow' ? need.askId : `${need.ptyId}@${need.at}`);

// The computer's answer to `chat.answer` for a request already answered elsewhere or ended (apps/desktop/src/ai/chat*.ts).
// VI: Câu trả lời của máy tính cho `chat.answer` khi yêu cầu đã được trả lời nơi khác hoặc đã kết thúc (apps/desktop/src/ai/chat*.ts).
export const CLOSED = 'This request is no longer open.';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

// Base64 without Buffer, which React Native lacks. The bytes go through tables and the text coders, because
// building a string a letter at a time holds the phone's screen for an image. An unknown letter is 64.
// VI: Base64 không dùng Buffer, thứ React Native không có. Byte đi qua bảng tra và bộ mã hoá chữ, vì ghép chuỗi từng
// VI: ký tự làm màn hình điện thoại đứng khi gặp ảnh. Ký tự lạ có giá trị 64.
const LETTERS = encoder.encode('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/');
const VALUES = new Uint8Array(256).fill(64);
LETTERS.forEach((letter, value) => (VALUES[letter] = value));
VALUES[45] = 62; // -
VALUES[95] = 63; // _
export function toBase64(bytes: Uint8Array) {
   const text = new Uint8Array(Math.ceil(bytes.length / 3) * 4).fill(61); // =
   let to = 0;
   for (let at = 0; at < bytes.length; at += 3, to += 4) {
      const word = (bytes[at] << 16) | (bytes[at + 1] << 8) | bytes[at + 2];
      text[to] = LETTERS[word >> 18];
      text[to + 1] = LETTERS[(word >> 12) & 63];
      if (at + 1 < bytes.length) text[to + 2] = LETTERS[(word >> 6) & 63];
      if (at + 2 < bytes.length) text[to + 3] = LETTERS[word & 63];
   }
   return decoder.decode(text);
}

export function fromBase64(text: string) {
   const letters = encoder.encode(text.replace(/=+$/, ''));
   const bytes = new Uint8Array(Math.floor((letters.length * 3) / 4));
   let seen = 0;
   let to = 0;
   for (let at = 0; at < letters.length; at += 4) {
      const a = VALUES[letters[at]];
      const b = VALUES[letters[at + 1]];
      const c = VALUES[letters[at + 2]];
      const d = VALUES[letters[at + 3]];
      seen |= a | b | c | d;
      const word = (a << 18) | (b << 12) | (c << 6) | d;
      bytes[to++] = word >> 16;
      bytes[to++] = word >> 8;
      bytes[to++] = word;
   }
   if (seen & 64 || letters.length % 4 === 1) throw new Error('Not base64.');
   return bytes;
}

const toBase64Url = (bytes: Uint8Array) =>
   toBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export function newKeyPair(): KeyPair {
   const secret = x25519.utils.randomSecretKey();
   return { secret, public: x25519.getPublicKey(secret) };
}

export function encodeOffer(offer: PairingOffer) {
   return `flowie://pair?code=${toBase64Url(encoder.encode(JSON.stringify(offer)))}`;
}

// Reads a pairing code, refusing anything but this exact shape. VI: Đọc mã ghép đôi, từ chối mọi dạng khác.
export function decodeOffer(text: string): PairingOffer {
   const code = /^flowie:\/\/pair\?code=([A-Za-z0-9_-]{20,4000})$/.exec(text.trim())?.[1];
   if (!code) throw new Error('This is not a Flowie pairing code.');
   const offer = JSON.parse(decoder.decode(fromBase64(code))) as PairingOffer;
   if (
      offer.v !== PROTOCOL_VERSION ||
      typeof offer.key !== 'string' ||
      typeof offer.ticket !== 'string' ||
      !Array.isArray(offer.endpoints) ||
      !offer.endpoints.every((one) => typeof one === 'string' && /^wss?:\/\//.test(one)) ||
      typeof offer.expires !== 'number'
   ) {
      throw new Error('This pairing code is not one this app understands.');
   }
   if (offer.expires < Date.now()) throw new Error('This pairing code has expired.');
   return offer;
}

export type Keys = { send: Uint8Array; receive: Uint8Array };

// The two directional keys of one connection. VI: Hai khoá theo chiều của một kết nối.
export function deriveKeys(args: {
   side: 'phone' | 'desktop';
   ourStatic: Uint8Array;
   theirStatic: Uint8Array;
   ourEphemeral: Uint8Array;
   theirEphemeral: Uint8Array;
   phoneNonce: Uint8Array;
   desktopNonce: Uint8Array;
}): Keys {
   const statics = x25519.getSharedSecret(args.ourStatic, args.theirStatic);
   const ephemerals = x25519.getSharedSecret(args.ourEphemeral, args.theirEphemeral);
   const material = new Uint8Array([...statics, ...ephemerals]);
   const salt = new Uint8Array([...args.phoneNonce, ...args.desktopNonce]);
   const out = hkdf(sha256, material, salt, encoder.encode('flowie-mobile-v1'), 64);
   const phoneToDesktop = out.slice(0, 32);
   const desktopToPhone = out.slice(32, 64);
   return args.side === 'phone'
      ? { send: phoneToDesktop, receive: desktopToPhone }
      : { send: desktopToPhone, receive: phoneToDesktop };
}

const nonceOf = (count: number) => {
   const nonce = new Uint8Array(12);
   new DataView(nonce.buffer).setUint32(8, count >>> 0);
   new DataView(nonce.buffer).setUint32(4, Math.floor(count / 2 ** 32));
   return nonce;
};

// One direction of a connection: seals or opens frames in order. VI: Một chiều của kết nối: niêm hoặc mở khung theo thứ tự.
export class Channel {
   private sent = 0;
   private received = 0;

   constructor(private readonly keys: Keys) {}

   seal(message: unknown) {
      const count = this.sent++;
      const sealed = gcm(this.keys.send, nonceOf(count)).encrypt(
         encoder.encode(JSON.stringify(message))
      );
      return JSON.stringify({ t: 'x', n: count, c: toBase64(sealed) });
   }

   // Throws on a frame out of order or altered; the caller ends the connection.
   // VI: Ném lỗi khi khung sai thứ tự hay bị sửa; nơi gọi sẽ cắt kết nối.
   open(frame: string): unknown {
      if (frame.length > MOST_FRAME) throw new Error('Frame too large.');
      const parsed = JSON.parse(frame) as { t?: string; n?: number; c?: string };
      if (parsed.t !== 'x' || parsed.n !== this.received || typeof parsed.c !== 'string') {
         throw new Error('Frame out of order.');
      }
      const plain = gcm(this.keys.receive, nonceOf(this.received)).decrypt(fromBase64(parsed.c));
      this.received += 1;
      return JSON.parse(decoder.decode(plain));
   }
}

export const randomBytes = (length: number) => {
   const bytes = new Uint8Array(length);
   globalThis.crypto.getRandomValues(bytes);
   return bytes;
};
