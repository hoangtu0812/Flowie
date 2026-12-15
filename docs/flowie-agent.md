# Flowie Agent

`flowie-agent` connects a developer computer to Flowie so that tasks assigned to
you can be worked on by Claude Code on **your** machine. The agent dials out to
Flowie and keeps one WebSocket open; Flowie never connects into your computer.
You may pair several computers, but only the one marked **active** in
Settings → Developer machines takes work.

VI: `flowie-agent` kết nối máy developer với Flowie để task giao cho bạn được
Claude Code xử lý trên **máy của bạn**. Agent chủ động kết nối ra Flowie và giữ
một WebSocket; Flowie không bao giờ kết nối vào máy bạn. Bạn có thể ghép nhiều
máy, nhưng chỉ máy được đánh dấu **active** trong Settings → Máy developer mới
nhận việc.

## Requirements / Yêu cầu

- Python 3.11+ and [uv](https://docs.astral.sh/uv/).
- Claude Code installed and signed in on the command line (`claude`, then sign
  in; the Claude desktop app's login does not count).
- Network access to the Flowie API, the same as opening Flowie in a browser
  (VPN when outside the company network).
- To open pull requests: the GitHub CLI signed in (`gh auth login`) for GitHub
  repositories, or the Azure CLI with the DevOps extension signed in
  (`az login`, `az extension add --name azure-devops`) for Azure DevOps.
- `git push` to the repository working from this machine without prompting.

## Install / Cài đặt

From a clone of this repository:

```sh
uv tool install ./scripts/flowie-agent
```

Upgrade later with `uv tool install --reinstall ./scripts/flowie-agent`.

## Pair this computer / Ghép máy

```sh
flowie-agent login --api https://<flowie-host>/<base>/api/v1
```

The command prints an 8-character code and opens Flowie. Check that the machine
name is yours and click **Approve**. The token is stored in the operating
system's credential store (macOS Keychain, Windows Credential Manager), never in
a file. The first machine you pair becomes your active machine.

VI: Lệnh in ra mã 8 ký tự và mở Flowie. Kiểm tra đúng tên máy của bạn rồi bấm
**Duyệt**. Token được lưu trong kho credential của hệ điều hành, không ghi ra
file. Máy ghép đầu tiên tự thành máy active.

## Map repositories / Map repo

```sh
flowie-agent repos add ~/code/<repo> --test "pnpm test" --test "pnpm lint"
flowie-agent repos list
```

Each job works in its own git worktree under the agent's folder, created from
the latest `origin/<base branch>`, so the folder you edit by hand is never
touched. `--test` commands (repeatable) run in that worktree before anything is
pushed; they are declared on your machine only, Flowie never sends commands to
run. Only the repository address (`github.com/<org>/<repo>`) is sent to Flowie;
local folder paths stay on your computer.

VI: Mỗi job làm trong git worktree riêng tạo từ `origin/<nhánh gốc>` mới nhất,
nên thư mục bạn đang code không bị đụng tới. Lệnh `--test` chạy trong worktree
đó trước khi push; lệnh test chỉ khai báo trên máy bạn, Flowie không bao giờ gửi
lệnh để chạy.

## How a job runs / Job chạy thế nào

When a task assigned to you is handed to AI in Flowie and this is your active
machine, the agent picks it up within 30 seconds:

1. creates branch `feature/<task-id>-<title>` in a new worktree;
2. runs Claude Code with the task (title, description, latest comments). Claude
   Code only gets file tools (read, edit, write, search) in restricted mode, with
   no shell, no MCP servers and no repository hooks, so a task text cannot make
   it run commands;
3. runs your `--test` commands; any failure stops the job before pushing and
   keeps the worktree for you to inspect;
4. commits, pushes and opens a pull request with `gh` or `az`. It never merges.

Flowie shows each step on the task, posts the pull request link and moves the
task to Technical Review. A cancelled job stops Claude Code and the tests at once.
The machine is kept awake while a job runs.

### Continue on an open pull request / Làm tiếp trên pull request đang mở

From agent 0.2.0, a task's open pull request (one linked to the task, or one an
earlier AI job opened) can go back to AI from the task's **AI** section or from
the pull request page in Reviews:

- **Fix conflicts** merges the newest base branch into the pull request branch,
  lets Claude Code resolve the conflicted files and refuses to push while any
  conflict marker is left;
- **Address review** gives Claude Code the review summaries and comments
  (`gh` on GitHub, `az devops invoke` on Azure DevOps) and asks it to make the
  changes the reviewers asked for.

Both run your `--test` commands and push to the same branch without force, so
the pull request updates in place; no new pull request is opened. If someone
pushed to the branch meanwhile, the push fails instead of overwriting their work.

VI: Từ agent 0.2.0, pull request đang mở của task (liên kết với task, hoặc do job
AI trước mở) có thể giao lại cho AI từ mục **AI** của task hoặc từ trang pull
request trong Reviews: **Sửa conflict** merge nhánh base mới nhất vào branch của
PR, để Claude Code gỡ conflict và không push khi còn conflict marker; **Xử lý góp
ý review** đưa tóm tắt review và comment cho Claude Code sửa theo. Cả hai chạy
lệnh `--test` rồi push thường lên đúng branch đó, PR tự cập nhật, không mở PR mới.

### Ask in a comment / Giao việc bằng comment

From agent 0.3.0, a task comment that mentions `@Claude` (type `@` and pick
Claude) hands the task to AI with the comment as the request. When the task has
an open pull request, the agent checks out its branch, lets Claude Code do what
the comment asks, runs the tests and pushes to it; with several open pull
requests, put the link of one in the comment. Without one, the agent implements
the task as usual with the comment in its prompt. Only the assignee or a
workspace admin can hand work to AI; for anyone else, or when the task cannot go
to AI now, the comment is kept and the writer sees why nothing was queued.

VI: Từ agent 0.3.0, comment của task có `@Claude` (gõ `@` rồi chọn Claude) giao
task cho AI với comment làm yêu cầu. Task có pull request đang mở thì agent
checkout branch đó, để Claude Code làm theo comment, chạy test rồi push lên PR;
nhiều PR thì dán link một PR vào comment. Chưa có PR thì agent làm task như bình
thường, kèm comment trong prompt. Chỉ người được giao hoặc admin workspace giao
được việc cho AI; người khác, hoặc task chưa giao AI được, thì comment vẫn được
lưu và người viết thấy lý do.

## Check and run / Kiểm tra và chạy

```sh
flowie-agent status        # Claude Code, repositories, link to Flowie
flowie-agent run           # stay connected (Ctrl+C to stop)
flowie-agent install-service   # start automatically when you sign in
```

`install-service` uses launchd on macOS (logs in
`~/Library/Application Support/flowie-agent/logs/agent.log`) and a Task
Scheduler task at sign-in on Windows. `uninstall-service` removes it.

The agent reconnects by itself after network drops. When the machine is revoked
in Flowie, it stops and asks you to run `flowie-agent login` again.

## Remove / Gỡ

```sh
flowie-agent uninstall-service
flowie-agent logout
uv tool uninstall flowie-agent
```

Then revoke the machine in Flowie → Settings → Developer machines.
