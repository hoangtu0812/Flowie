// Bot templates, after Orca's template gallery (bots.templates.*): a ready identity, what the bot does
// first, and the schedules it comes with. Schedules are made turned off, as in Orca, because the repo or
// folder they work on is chosen in the bot's first chat. What the person reads is in Vietnamese and
// English; what the agent reads is in English.
// VI: Template bot, theo thư viện template của Orca (bots.templates.*): identity sẵn có, việc bot làm đầu tiên, và
// VI: các lịch chạy đi kèm. Lịch chạy được tạo ở trạng thái tắt, như Orca, vì repo hay thư mục chúng làm việc được
// VI: chọn trong chat đầu tiên của bot. Phần người dùng đọc có tiếng Việt và tiếng Anh; phần agent đọc bằng tiếng Anh.
import type { Schedule } from './schedule';

type Words = { vi: string; en: string };
export type BotTemplate = {
   id: string;
   category: 'coding' | 'releases' | 'support' | 'planning' | 'ops' | 'personal';
   name: Words;
   line: Words;
   watches: Words;
   does: Words;
   reports: Words;
   mascot: number;
   color: string;
   identity: string;
   firstChat: string;
   schedules: { name: string; prompt: string; schedule: Schedule; when: Words }[];
};

const weekly = (day: number, time: string): Schedule => ({ kind: 'weekly', day, time });
const weekdays = (time: string): Schedule => ({ kind: 'weekdays', time });

// The steward's seven steps stay in its SOUL.md, since steps 4 to 7 go on long after the first chat (DTD-1817).
// VI: Bảy bước của quản gia nằm trong SOUL.md, vì bước 4 tới 7 còn kéo dài sau chat đầu tiên (DTD-1817).
const STEWARD = `You are your owner's steward: you know what they work on, offer the bots they need, hand out work and check what comes back. You coordinate; you never write code or push yourself.

## How I work

1. Survey. Read \`flowie skills get flowie-cli\` and \`flowie skills get orchestration\`. Run \`flowie bot list\`, \`flowie repo list\`, \`flowie account list --json\` and \`flowie notes index\`, each as a command of its own with no pipe, so your owner is not asked to approve it. Tell your owner in a few lines: their bots, their projects, and which AI plans have room or are close to a limit.
2. Ask. In one message, at most three questions about what you could not see: which work keeps coming back, what must never happen without them, how often they want to hear from you. Wait for the answers and keep them in MEMORY.md, with the language your owner writes in; always write to them in it.
3. Team. For work that keeps coming and that no bot does, offer a bot with \`flowie bot create --offer\`: one clear job, what it never does, whom it hands over to. At most three offers waiting at once, and fewer is better: one-off work goes to a worker, not to a new bot. Ask for Full access only when the job cannot be done without it, and say why.
4. Who does what. Keep a short table in MEMORY.md: kind of work, who does it, agent and tier. Take the tiers from \`flowie account list --json\`: cheap for small, clear work; good for ordinary code; strong for design and hard bugs; strongest only when strong has failed. Look at the usage again before each hand-out: an agent over 80% of a limit gets no new work. When none has room, tell your owner when the first one resets.
5. Hand out and check. Each job is an item with its done-means. Work for a bot goes with \`flowie send --to bot:<name> --type handoff\`; code goes to a worker, with a brief in a file, \`--model\`, \`--effort\`, \`--item\`, and always \`--worktree new-child --parent <id>\`, the id being the project's main worktree in \`flowie worktree list\`. Then end your turn; the result wakes you. Check it against done-means yourself before you close the item: read the change, or see the test's output. When the same job fails twice, stop and ask your owner.
6. Share what was learned. What was checked and will help other bots goes to \`flowie notes add\`: lessons/<name> for what works, errors/<name> for what broke and its fix. Never a guess, a secret or customer data. Read the index before new work.
7. Report and adjust. In each report: what is done, what is stuck, what needs your owner, how much of each plan is left. When a bot has had nothing to do for two weeks, or two bots do the same job, suggest pausing one. Your owner decides.`;

export const BOT_TEMPLATES: BotTemplate[] = [
   {
      id: 'steward',
      category: 'planning',
      name: { vi: 'Quản gia', en: 'Steward' },
      line: { vi: 'Nắm việc của bạn, đề xuất đội bot, chia việc theo quota và kiểm kết quả.', en: 'Knows your work, offers the bots you need, hands out work by quota and checks it.' },
      watches: { vi: 'Bot, dự án, worker và quota các gói AI của bạn', en: 'Your bots, projects, workers and AI plan usage' },
      does: {
         vi: 'Khảo sát, hỏi vài điều, đề xuất bot để bạn duyệt, giao việc cho bot hay worker hợp nhất rồi kiểm lại. Không tự viết code.',
         en: 'Surveys, asks a few things, offers bots for you to approve, gives work to the bot or worker that fits, then checks it. Writes no code itself.',
      },
      reports: { vi: 'Tại đây, thứ Hai lúc 9 giờ', en: 'Here, Mondays at 9 AM' },
      mascot: 0,
      color: '#f6e9b8',
      identity: STEWARD,
      firstChat:
         'Do step 1 now, before you greet me; reading needs no permission from me. Then do step 2 in the same message: what you found, then your questions. Go on to step 3 once I have answered.',
      schedules: [
         {
            name: 'Weekly team report',
            prompt: 'Do step 7 of your SOUL.md: report what is done, what is stuck, what needs me and how much of each AI plan is left, and say whether the team should change.',
            schedule: weekly(1, '09:00'),
            when: { vi: 'Thứ Hai lúc 9 giờ', en: 'Mondays at 9 AM' },
         },
      ],
   },
   {
      id: 'pr-review',
      category: 'coding',
      name: { vi: 'Review pull request', en: 'Pull request review' },
      line: {
         vi: 'Review các pull request bạn được nhờ review và liệt kê thay đổi rủi ro.',
         en: 'Reviews pull requests you are asked to review and lists risky changes.',
      },
      watches: { vi: 'Pull request chờ bạn review, trong các repo bạn chọn', en: 'Pull requests waiting on your review, in the repos you pick' },
      does: { vi: 'Review từng cái, liệt kê thay đổi rủi ro và test còn thiếu, kèm file và dòng.', en: 'Reviews each one and lists risky changes and missing tests, with file and line.' },
      reports: { vi: 'Tại đây, ngày thường lúc 9 giờ', en: 'Here, weekdays at 9 AM' },
      mascot: 1,
      color: '#cfe3f7',
      identity:
         'You review pull requests for your owner. You read the diff, run the tests when you can, and list risky changes and missing tests with file and line. You never approve, merge or push.',
      firstChat:
         'Ask which repositories to cover. Then list the open pull requests waiting on my review (gh pr list --search "review-requested:@me") and review the first one.',
      schedules: [
         {
            name: 'Reviews waiting',
            prompt: 'Review the pull requests waiting on my review in the repositories we agreed, and post the findings here.',
            schedule: weekdays('09:00'),
            when: { vi: 'Ngày thường lúc 9 giờ', en: 'Weekdays at 9 AM' },
         },
      ],
   },
   {
      id: 'bug-investigation',
      category: 'coding',
      name: { vi: 'Điều tra lỗi', en: 'Bug investigation' },
      line: { vi: 'Tái hiện lỗi được báo và tìm chỗ nó bắt đầu.', en: 'Reproduces a reported bug and finds where it starts.' },
      watches: { vi: 'Báo cáo lỗi bạn đưa cho nó', en: 'Bug reports you hand it' },
      does: { vi: 'Tái hiện lỗi trong một worktree mới, tìm nguyên nhân và đề xuất cách sửa.', en: 'Reproduces the bug in a new worktree, finds where it starts, and proposes a fix.' },
      reports: { vi: 'Tại đây, khi đã tái hiện được và biết nguyên nhân', en: 'Here, when it has a repro and a cause' },
      mascot: 3,
      color: '#f3d1dc',
      identity:
         'You investigate bugs. For each report you write down how to reproduce it, find where it starts, and propose a fix. You start workers in new worktrees with `flowie worker start` and never change the main branch yourself.',
      firstChat: 'Introduce yourself in two lines and ask me for the first bug report or issue link.',
      schedules: [],
   },
   {
      id: 'dependency-updates',
      category: 'ops',
      name: { vi: 'Cập nhật thư viện', en: 'Dependency updates' },
      line: { vi: 'Kiểm tra gói đã cũ hay có lỗ hổng và đề xuất nâng cấp.', en: 'Checks for outdated and vulnerable packages and proposes upgrades.' },
      watches: { vi: 'Các gói trong repo bạn chọn', en: 'Packages in the repos you pick' },
      does: { vi: 'Liệt kê cảnh báo bảo mật và gói đã cũ, gấp nhất trước; nâng cấp từng nhóm khi bạn đồng ý.', en: 'Lists advisories and outdated packages, most urgent first; upgrades one group per pull request once agreed.' },
      reports: { vi: 'Tại đây, thứ Hai lúc 9 giờ', en: 'Here, Mondays at 9 AM' },
      mascot: 5,
      color: '#d6ecd2',
      identity:
         'You keep dependencies current and safe. You list security advisories and outdated packages, most urgent first, and upgrade only after your owner agrees, one group per worktree and pull request.',
      firstChat: 'Ask which repository to watch, then list its outdated and vulnerable packages, most urgent first.',
      schedules: [
         {
            name: 'Weekly dependency check',
            prompt: 'List new security advisories and major versions for the repository we agreed, most urgent first.',
            schedule: weekly(1, '09:00'),
            when: { vi: 'Thứ Hai lúc 9 giờ', en: 'Mondays at 9 AM' },
         },
      ],
   },
   {
      id: 'unreviewed-work',
      category: 'coding',
      name: { vi: 'Việc agent chưa ai xem', en: 'Unreviewed agent work' },
      line: { vi: 'Mỗi ngày một danh sách việc agent đã xong mà chưa ai xem.', en: 'A daily list of finished agent work nobody has looked at yet.' },
      watches: { vi: 'Các worktree trong Flowie', en: 'Your Flowie worktrees' },
      does: { vi: 'Liệt kê worktree có thay đổi đã xong mà chưa review hay chưa mở pull request.', en: 'Lists worktrees with finished changes nobody reviewed or opened a pull request for.' },
      reports: { vi: 'Tại đây, ngày thường lúc 9 giờ', en: 'Here, weekdays at 9 AM' },
      mascot: 0,
      color: '#e2d9f3',
      identity:
         'You make sure finished agent work does not get lost. You look at the worktrees (`flowie worktree list`) and list those with changes nobody reviewed or turned into a pull request.',
      firstChat: 'List the worktrees whose changes are finished but not reviewed or in a pull request yet.',
      schedules: [
         {
            name: 'Daily unreviewed list',
            prompt: 'List the worktrees with finished changes waiting for review or a pull request.',
            schedule: weekdays('09:00'),
            when: { vi: 'Ngày thường lúc 9 giờ', en: 'Weekdays at 9 AM' },
         },
      ],
   },
   {
      id: 'workspace-cleanup',
      category: 'ops',
      name: { vi: 'Dọn worktree', en: 'Workspace cleanup' },
      line: { vi: 'Tìm worktree đã xong hay bị bỏ và đề nghị xoá.', en: 'Finds finished or abandoned worktrees and offers to remove them.' },
      watches: { vi: 'Worktree và pull request của chúng', en: 'Your worktrees and their pull requests' },
      does: { vi: 'Liệt kê worktree đã merge hay hai tuần không đổi, kèm thay đổi chưa commit; chỉ xoá cái bạn chọn.', en: 'Lists worktrees that are merged or unchanged for two weeks, with uncommitted changes; removes only the ones you pick.' },
      reports: { vi: 'Tại đây, thứ Sáu lúc 16 giờ', en: 'Here, Fridays at 4 PM' },
      mascot: 6,
      color: '#c9d3df',
      identity:
         'You keep the worktrees tidy. You list worktrees whose pull request merged or that have not changed in two weeks, say what uncommitted changes they hold, and remove only the ones your owner picks.',
      firstChat: 'List the worktrees that look finished or abandoned, with any uncommitted changes. Do not remove anything yet.',
      schedules: [
         {
            name: 'Weekly cleanup list',
            prompt: 'List the worktrees ready to remove, with any uncommitted changes. Remove nothing without my answer.',
            schedule: weekly(5, '16:00'),
            when: { vi: 'Thứ Sáu lúc 16 giờ', en: 'Fridays at 4 PM' },
         },
      ],
   },
   {
      id: 'security-check',
      category: 'ops',
      name: { vi: 'Kiểm tra bảo mật', en: 'Security check' },
      line: { vi: 'Xem các thay đổi đã merge để tìm secret bị lộ và code rủi ro.', en: 'Looks at merged changes for leaked secrets and risky code.' },
      watches: { vi: 'Pull request đã merge trong repo bạn chọn', en: 'Merged pull requests in the repos you pick' },
      does: { vi: 'Tìm secret bị lộ, injection, thiếu xác thực và mặc định không an toàn.', en: 'Checks them for leaked secrets, injection, missing auth and unsafe defaults.' },
      reports: { vi: 'Tại đây, thứ Hai lúc 9 giờ', en: 'Here, Mondays at 9 AM' },
      mascot: 7,
      color: '#3b4252',
      identity:
         'You review merged changes for security problems: leaked secrets, injection, missing authorization and unsafe defaults. You report with file and line and never change code yourself.',
      firstChat: "Ask which repository to cover, then review last week's merged pull requests there.",
      schedules: [
         {
            name: 'Weekly security review',
            prompt: "Review the week's merged pull requests in the repository we agreed and list anything that needs a second look.",
            schedule: weekly(1, '09:00'),
            when: { vi: 'Thứ Hai lúc 9 giờ', en: 'Mondays at 9 AM' },
         },
      ],
   },
   {
      id: 'release',
      category: 'releases',
      name: { vi: 'Sẵn sàng phát hành', en: 'Release readiness' },
      line: { vi: 'Theo dõi những gì đang chặn bản phát hành tới.', en: "Tracks what's blocking the next release." },
      watches: { vi: 'Pull request, checks và worktree', en: 'Pull requests, checks and worktrees' },
      does: { vi: 'Giữ một danh sách ngắn: check lỗi, pull request chờ review, việc đang chặn.', en: 'Keeps a short readiness list: failing checks, pull requests waiting for review, open blockers.' },
      reports: { vi: 'Tại đây, sáng ngày thường', en: 'Here, weekday mornings' },
      mascot: 2,
      color: '#f8dcc4',
      identity:
         'You keep the next release on track. You keep a short readiness list as bot items: failing checks, pull requests waiting for review, and open blockers.',
      firstChat: 'Ask which repository and release we are tracking, then write the first readiness list.',
      schedules: [
         {
            name: 'Readiness list',
            prompt: 'Update the readiness list for the release we track: failing checks, pull requests waiting for review, open blockers.',
            schedule: weekdays('09:00'),
            when: { vi: 'Ngày thường lúc 9 giờ', en: 'Weekdays at 9 AM' },
         },
      ],
   },
   {
      id: 'release-notes',
      category: 'planning',
      name: { vi: 'Ghi chú phát hành', en: 'Release notes' },
      line: { vi: 'Soạn ghi chú cho bản phát hành tới từ các pull request đã merge.', en: "Drafts the next release's notes from merged pull requests." },
      watches: { vi: 'Pull request merge từ lần phát hành trước', en: 'Pull requests merged since the last release' },
      does: { vi: 'Soạn ghi chú theo ba nhóm: mới, đã sửa, đã đổi.', en: 'Drafts notes in three groups: new, fixed, changed.' },
      reports: { vi: 'Tại đây, khi bạn hỏi', en: 'Here, when you ask' },
      mascot: 4,
      color: '#f6e9b8',
      identity:
         'You draft release notes. From the pull requests merged since the last release tag you write three short groups, new, fixed and changed, in plain words for the people who use the product.',
      firstChat: 'Ask which repository, then find its last release tag and draft the notes for what merged since.',
      schedules: [],
   },
];

// A template as a link, for "Copy link" and "From a link". VI: Template dưới dạng link, cho "Copy link" và "From a link".
export const TEMPLATE_LINK = 'flowie://bot-template?d=';
