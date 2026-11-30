# Personal coding sandboxes

Each Flowie user listed in `SANDBOX_USERS` gets one container on the Flowie
server in which they sign in to their own Claude Code or Codex account and work
on a project's repository, through a browser terminal: ttyd attached to tmux
sessions that Flowie manages itself. Phase 1 (DTD-1056) added the image, the
manager and the host firewall; phase 2 (DTD-1057) proxies the terminal through
the API; phase 3 adds the Sandbox page (`/<workspace>/sandbox`, in the sidebar
only for people in `SANDBOX_USERS`), which starts and stops the sandbox and
shows its terminal sessions; phase 4 adds "Open with…" on an issue (below);
DTD-1062 stops sandboxes left idle; DTD-1063 replaced the termi UI the first
phases used with plain ttyd and tmux, so nothing outside this repository is
needed; DTD-1066 adds Flowie's own sandbox agent and termi-like sessions
(agent state, new session with a folder and a past conversation, rename);
DTD-1079 lets the agents use Flowie's MCP server as the person (below).

## Pieces

| Piece | Where | Role |
| --- | --- | --- |
| `flowie-sandbox` image | `infrastructure/sandbox/Dockerfile`, `sandbox-start.sh`, `sandbox-session.sh`, `sandbox_agent.py` | Debian, Node 24, git, `gh`, tmux, ttyd, Claude Code, Codex. Runs as `node` (uid 1000); ttyd listens on port 7680 of the sandbox network under the user's secret base path, and each connection attaches to the tmux session named by `?arg=<name>` (created in `/home/node` if new). The sandbox agent (Python standard library) listens on port 7681 under the same base path and manages the tmux sessions. |
| `sandbox-manager` | `apps/api-python/app/sandbox_manager.py`, Compose profile `sandbox` | The only service with the Docker socket. Internal HTTP API behind a bearer token; only creates, starts, stops and removes containers. |
| API module | `apps/api-python/app/modules/sandbox/api.py` | `/api/v1/sandbox` (state, start, stop) and `/api/v1/sandbox/sessions`, and `/api/v1/sandbox/ui/...`, the reverse proxy to the caller's ttyd (HTTP and the terminal WebSocket). |
| Sandbox network | `flowie-sandbox`, bridge `flowie-sbx0`, `172.31.250.0/24` | Created by Compose with the `api` service. The API has the fixed address `172.31.250.2`; sandboxes get addresses from `172.31.250.128/25`. |
| Firewall | `infrastructure/sandbox/sandbox-firewall.sh`, `flowie-sandbox-firewall.service` | Sandboxes reach the internet and the API's port 4000 only. |

Per user `<id>` (a Flowie user id):

- container `flowie-sandbox-<id>`, labelled `vn.bsr.flowie.sandbox.user=<id>`;
- volume `flowie-sandbox-home-<id>` at `/home/node`, holding the user's Claude,
  Codex, GitHub and git credentials and their clones. Removing the container
  keeps the volume;
- terminal token `HMAC-SHA256(SANDBOX_MANAGER_TOKEN, "terminal:<id>")`, set as
  `TERMINAL_TOKEN` in the container. ttyd answers only under `/<token>/`; the
  API proxy adds that prefix, so the token never reaches a browser. Changing `SANDBOX_MANAGER_TOKEN` changes every token: remove the
  containers (`DELETE /sandboxes/<id>`) so they are recreated with the new one.

Every container gets the same configuration: unprivileged user, all
capabilities dropped, `no-new-privileges`, `SANDBOX_CPUS` CPUs (default 1),
`SANDBOX_MEMORY_MB` memory with no extra swap (default 2048), `SANDBOX_PIDS`
processes (default 512), no published ports, no bind mounts, no restart
policy. No caller can change any of it.

## API

For a signed-in user whose email is in `SANDBOX_USERS` (everyone else gets 403):

| Request | Result |
| --- | --- |
| `GET /api/v1/sandbox` | `{data: {state}}`: `none`, `created`, `running`, `exited`… |
| `PUT /api/v1/sandbox` | Create if missing, start if stopped |
| `POST /api/v1/sandbox/stop` | Stop it |
| `GET /api/v1/sandbox/repositories?issueId=` | `{data: [{id, name}]}`: repositories of the issue's project the caller can read |
| `POST /api/v1/sandbox/ui-map` | `{workspaceId, repositoryId, agent}`: open the session `uimap-<repository name>` where the agent refreshes the repository's UI Map from its code; `{data: {session}}` |
| `POST /api/v1/sandbox/open` | `{issueId, repositoryId, agent}` with `agent` `claude` or `codex`: start the sandbox and open the issue's session; `{data: {session}}` |
| `GET /api/v1/sandbox/sessions` | `{data: [{name, dir, agent, state, preview, branch, changes}]}`: tmux sessions, most recently used first; `agent` is `claude`, `codex` or null, `state` is `working`, `waiting`, `idle` or `shell`; `branch` and `changes` (uncommitted files) of the folder, null outside a repository, cached 15 s; empty while stopped |
| `POST /api/v1/sandbox/sessions` | `{name, dir?, agent?, resume?}`: a session in a folder of the home running Claude Code or Codex (optionally `--resume <conversation id>`) or a shell; `201`, `409` if the name exists |
| `POST /api/v1/sandbox/sessions/<name>/rename` | `{to}` |
| `DELETE /api/v1/sandbox/sessions/<name>` | Close that session (`204`) |
| `POST /api/v1/sandbox/sessions/<name>/send` | `{text?, key?, enter?}`: a key (Escape, C-c, C-d, Tab, BTab, arrows, Enter, PageUp/Down, 1–9), then text as one bracketed paste (≤ 20 000 characters), then Enter |
| `GET /api/v1/sandbox/sessions/<name>/text` | `{data: {text}}`: the screen and the last 2 000 lines of history |
| `POST /api/v1/sandbox/uploads` | Raw body (≤ 25 MB), name in `X-Filename` (URL-encoded): stored in `~/.flowie/uploads/<time>-<safe name>`; `{data: {path}}` |
| `GET /api/v1/sandbox/files?dir=` | `{data: {dir, parent, entries: [{name, path, dir, size, mtime, git?}]}}`: a folder of the home, folders first, `git` = M/A/D/U/R or `•` for changes below |
| `GET /api/v1/sandbox/file?path=` | `{data: {path, text? \| image? \| binary?}}`; text cut at 200 000 characters |
| `GET /api/v1/sandbox/file/raw?path=` | An image (≤ 10 MB) with `nosniff` and `Content-Security-Policy: sandbox` |
| `GET /api/v1/sandbox/git?dir=` | `{data: {dir, head, files, commits, graph, branches}}`: status, the last 200 commits of all branches with termi's graph lanes |
| `GET /api/v1/sandbox/git/diff?dir=&rev=&file=&staged=` | A file's diff (staged or not), a commit's, or all uncommitted changes, with numstat |
| `POST /api/v1/sandbox/git` | `{dir, op, paths?, message?, branch?}`: `stage`, `unstage`, `commit`, `fetch`, `pull` (fast-forward only), `push` (sets the upstream the first time), `switch` |
| `GET /api/v1/sandbox/usage` | `{data: {cpu, memory: {used, limit}, disk: {free, total}, claude, codex}}`, null while stopped |
| `GET /api/v1/sandbox/sessions/<name>/chat?limit=` | `{data: {agent, state, dir, items}}`: the session's conversation as termi's chat; `items` are messages `{kind: msg, who, text}` and tool groups `{kind: tools, steps: [{verb, detail, file?, change?, files?}]}` |
| `GET /api/v1/sandbox/conversations/<agent>/<id>` | A past conversation in the same form, read without reopening it |
| `GET /api/v1/sandbox/ci?dir=&fresh=` | `{data: {provider, repo, page, branch, pipelines, runs}}` for the folder's repository on GitHub Actions or Azure Pipelines; `{provider: null}` elsewhere; cached 15 s unless `fresh` |
| `GET /api/v1/sandbox/ci/log?dir=&id=` | `{data: {text}}`: the last 400 lines of the run's failed steps |
| `POST /api/v1/sandbox/ci` | `{dir, id, action}` with `rerun` (only failed jobs on GitHub; a new run of the pipeline on the same ref on Azure) or `cancel` |
| `GET /api/v1/sandbox/quick?dir=` | `{data: {shared, project, projectDir}}`: the saved quick actions `[{label, text, ask}]`; `shared` null means the built-in ones, `project` belongs to the folder's repository (`projectDir`, its git top level) |
| `PUT /api/v1/sandbox/quick` | `{scope, dir?, actions}` with `scope` `shared` or `project`; ≤ 30 actions, label ≤ 40 and text ≤ 2 000 characters; `actions: null` restores the built-in list (shared) or removes the project's |
| `GET /api/v1/sandbox/dirs` | `{data: {home, recent}}`: open sessions' folders, `~/work/*`, `~/repos/*`, folders of past conversations |
| `GET /api/v1/sandbox/conversations?dir=` | `{data: [{agent, id, cwd, title, mtime}]}`: past Claude Code and Codex conversations, newest first |
| `/api/v1/sandbox/ui/?arg=<name>` | ttyd attached to that session (created if new), for the caller's own container only |

## Open with Claude/Codex

On an issue whose project has a repository (Settings → Code & reviews),
people with a sandbox see "Open with…" in the issue header. Choosing an agent
calls `POST /api/v1/sandbox/open`, which:

1. checks that the caller can read the issue and that the repository belongs
   to its project;
2. starts the sandbox;
3. asks the sandbox agent for the tmux session `<issue identifier>-<repository
   name>` in `/home/node` with one shell line typed into it: clone the repository into
   `~/repos/<name>` if it is not there, fetch, add the worktree
   `~/work/<session>` on branch `flowie/<session>` from `origin/<base branch>`
   (or reuse it), then run `claude` or `codex` there with the issue's title,
   description (first 4000 characters), branch and the repository's
   instructions as the first prompt.

The browser then opens the Sandbox page on that session. When the session
already exists, nothing is typed: opening the issue again goes back to it.
git asks for credentials in the terminal the first time a private repository
is cloned (`gh auth login` for GitHub, a personal access token for Azure
DevOps).

### Update the UI Map from code

The UI Map tab of a project (one canvas per repository) shows "Update from
code" to people with a sandbox. Choosing Claude Code or Codex calls
`POST /api/v1/sandbox/ui-map`, which checks that the caller may write that
repository's UI Map (the agent writes as them), gives the sandbox its MCP token,
and opens the session `uimap-<repository name>`: the same clone in `~/repos`, a
detached worktree `~/work/<session>` moved to the latest `origin/<base branch>`
on every run (a worktree with local changes stops the line instead of losing
them), then the agent with a prompt to call `get_ui_map_guide` and follow its
job A: write the design kit (`set_ui_kit`) and the screens
(`upsert_ui_screens`) from the code, without changing the repository.

### Flowie MCP in the sandbox

When `MCP_ENABLED` is on, "Open with…" also gives the sandbox a Flowie MCP
token, so the agent can read the task and post its plan, comments and result
(`get_issue_context`, `start_issue`, `add_comment`, `finish_issue`) as the
person who opened it. Before the session is created, the API asks the sandbox
agent for the SHA-256 of the token it holds. When that is an active connection
of the same person in the issue's workspace with more than 7 days left, nothing
changes. Otherwise the API revokes that person's earlier `Flowie sandbox`
connection in the workspace, creates a new one (90 days; read scopes plus
`issues:write`, `issues:transition`, `comments:write`, `documents:write`) and
hands its token to the agent, which:

- stores it in `~/.flowie/mcp-token`, readable by the sandbox user only;
  Flowie keeps only its hash, and neither side logs it;
- registers the server `flowie` for the user in Claude Code (`claude mcp
  add-json -s user`, header `Authorization: Bearer ${FLOWIE_MCP_TOKEN}`) and
  Codex (`codex mcp add --bearer-token-env-var FLOWIE_MCP_TOKEN`). Neither
  configuration contains the token: the image's `/etc/bash.bashrc` exports
  `FLOWIE_MCP_TOKEN` from the file in every new shell, and every tmux session
  starts one.

The connection shows in Settings → MCP like any other and is revoked there;
the next "Open with…" creates a new one. One sandbox holds one token at a
time, the workspace of the last issue opened; a session keeps the token it
started with. The agent asks before each MCP tool call unless the person allows
it. The sandbox reaches the API at `SANDBOX_MCP_URL` (default
`http://circle-api:4000/mcp/`, the API's name on the sandbox network), plain
HTTP on the internal bridge; the MCP transport accepts that host whenever
`SANDBOX_USERS` is set. A sandbox created from an older image (no `mcp`
route) opens issues as before, without a token.

The proxy picks the container from the authenticated user id, never from the
request, serves only GET and HEAD, refuses `.` and `..` path segments, and
forwards only `accept`, `range`, `if-none-match` and `if-modified-since`; the
Flowie cookie and `Authorization` stay in the API. The terminal WebSocket
(`ui/ws`) is accepted only from
Flowie's own origin (`API_CORS_ORIGIN` or the origin of `APP_URL`), and an
open terminal is re-checked every minute against the session behind its
handshake cookie (not that cookie's 15-minute expiry), so signing out or
disabling the account closes it.

The Flowie access cookie lasts 15 minutes and is renewed by the Flowie web
app. The Sandbox page asks for the sandbox state every minute, which renews
it. A terminal opened in a tab of its own needs a Flowie page (the Sandbox
page or any other) open alongside it.

The page is laid out like termi's desktop since v1.10 (DTD-1074): an activity
bar on the left (Sessions, Files, Git; Alt+1/2/3), where clicking the active view
collapses the side panel; the side panel, resizable from 240 to 720 px (double
click resets) and collapsed with Ctrl/Cmd+B, both remembered in the browser;
the main area with the open session's terminal, where files also open; and a
status bar with the session's folder, branch and uncommitted files (both open
Git) and the usage chip. With no session open, the main area shows termi's
start page: continue a session (waiting ones first) and up to five recent
projects, each with a Claude Code and a Codex button and one that resumes the
project's latest conversation. On phones the activity bar is a row on top with
Terminal as one more view, and the key row shows only there.

Sessions running Claude Code or Codex have a Chat | Terminal switch in the main
area (DTD-1075), remembered per session. Chat reads the last 4 MB of the
agent's conversation file (Claude: the newest file in
`~/.claude/projects/<folder with every non-alphanumeric character as ->`;
Codex: the newest rollout whose `cwd` is the folder), shows your messages and
the agent's answers (Markdown), and folds the tool calls between them into one
"N steps" row; files the agent edited open their diff, files it created open
the file (Codex's `apply_patch` counts too). It refreshes every 3 seconds. The
start page can also read a project's latest conversation without reopening it
and resume it from there.

Pipelines (DTD-1076) is the fourth view of the activity bar (Alt+4). It reads
`origin` of the session's repository: GitHub through the sandbox's own `gh`
login (`gh auth login` once), Azure DevOps (dev.azure.com and
*.visualstudio.com) through its REST API 7.1 with the personal access token git
stored when the repository was first cloned or pushed (asked from git's
credential helper, never prompting); the image has no Azure CLI. The panel
filters by pipeline (the row wraps so every pipeline shows) and by the current
branch or all; each run opens on the web, reruns, cancels and shows its failed
steps' log. Every minute the page checks the branch's latest run: a red dot on
the Pipelines icon and "Pipeline failed" in the status bar when it failed, blue
while it runs.

The Sandbox page lists the sessions beside the terminal, as termi does: the
ones waiting for the person first, then working, idle and plain shells, each
with its agent, folder and the last lines of its screen, refreshed every 5
seconds. "New session" picks an agent (Claude Code, Codex or a shell), a
folder and, if any, one of that agent's past conversations in the folder; a
session's menu renames or closes it (closing ends everything running in it).

Below the terminal, as in termi (DTD-1067): a key row (Esc, ⇧Tab, ^C, arrows,
Tab, Enter, PgUp/PgDn, ^D) for keyboards that lack them, A−/A+ (ttyd takes
`fontSize` from the page's query; the size is kept in the browser), a button
showing the session as plain text to copy, and a message box. The message box
uses the device's own keyboard, so Vietnamese input methods work; Enter sends
(not while an input method is composing), Shift+Enter starts a new line, and the
whole text reaches the session as one bracketed paste followed by Enter.
Attached files are uploaded into the sandbox first and their paths are added to
the message. Quick actions send termi's prepared requests (status, commit,
push, create PR, merge PR, review, run tests, `/compact`); push and both PR
actions ask first. "Edit quick actions…" (DTD-1077, termi v1.12) edits either
the shared list, which replaces the built-in one, or the list of the session's
repository, which is shown first; each action has a name, the message and
whether to ask before sending. Both live in the sandbox in
`~/.flowie/quick-actions.json`, keyed by the repository's top folder. Large uploads also need the reverse proxy in front of Flowie
to accept 25 MB bodies.

Beside the terminal, Files and Git tabs work on the current session's folder
(DTD-1068). Files browses the home with git change letters, shows text,
Markdown (Flowie's own renderer) and images, and "Add to message" puts a file's
path into the message box. Git shows the branch (switchable), Fetch, Pull and
Push, staged and unstaged changes with Stage/Unstage and their diffs, a commit
box, and the commit graph; a commit opens its diff. git runs with
`GIT_TERMINAL_PROMPT=0`, so a push without stored credentials fails with git's
message instead of waiting: sign in once in the terminal (`gh auth login`, or a
first `git push` there for Azure DevOps).

The agent's state comes from its screen, with the rules termi uses: "Do you
want to", "Allow command", a `❯ 1.` menu and similar in the last lines mean
waiting, "esc to interrupt" means working, anything else idle. The agent of a
session is found by walking the process tree from the pane's shell.

## Notifications and usage

Every 15 seconds the API reads the sessions of each running sandbox (job
`sandbox-notify`, on whenever `SANDBOX_USERS` and `SANDBOX_MANAGER_TOKEN` are
set). When an agent session goes from working to idle, or to waiting (a
command to approve, a menu to answer), its owner gets a Flowie notification
whose Open link goes to `/sandbox?session=<name>`. It lands in the workspace of
the issue the session is named after (`DTD-7-flowie` → DTD-7) when the person
is a member there, otherwise in the first workspace they joined. A session's
first appearance is only recorded, so restarting the API sends nothing.

The usage chip in the Sandbox header shows the container's CPU (cgroup
`cpu.stat` against `cpu.max`) and memory (`memory.current` against
`memory.max`), free disk, and the plan windows of both agents: Codex's from
its newest session log (`token_count.rate_limits`), Claude Code's from
`~/.flowie/claude-usage.json`, which Flowie's status line script writes after
each reply. The image sets that status line for every Claude Code session in
`/etc/claude-code/managed-settings.json` (as termi installs its own), so a
person cannot replace it inside the sandbox.

## Stopping idle sandboxes

Every 5 minutes the API lists the running sandboxes (`GET /sandboxes` on the
manager) and asks each one's sandbox agent for its tmux sessions. A sandbox is idle since
the latest of its start and the last input or output in any of its tmux
sessions; past `SANDBOX_IDLE_MINUTES` (default 60) the API stops it. An agent
that is still working prints to its screen, so it keeps the sandbox running;
an open tab with nothing happening does not. When the sessions cannot be
read, only the start time counts. The home volume stays, so Start or "Open with…" brings
everything back. `SANDBOX_IDLE_MINUTES=0` turns this off. The check runs only
when `SANDBOX_USERS` and `SANDBOX_MANAGER_TOKEN` are set; it shows as
`sandbox-idle` among the background jobs.

## Manager API

All requests need `Authorization: Bearer $SANDBOX_MANAGER_TOKEN`. The manager
listens on port 4100 of the default Compose network.

| Request | Result |
| --- | --- |
| `GET /sandboxes` | `200 [{userId, state, address, startedAt}]` for every running sandbox |
| `GET /sandboxes/<id>` | `200 {userId, state, address, startedAt}` or `404` |
| `PUT /sandboxes/<id>` | Create if missing, start if stopped; `200 {userId, state, address}` |
| `POST /sandboxes/<id>/stop` | `200` with the new state, `404` if none |
| `DELETE /sandboxes/<id>` | Remove the container, keep the volume; `204` |

A container with a sandbox's name but without the manager's label is never
touched (`409`).

## What the firewall enforces

From interface `flowie-sbx0`:

- from the API (`SANDBOX_API_IP`, default `172.31.250.2`): untouched;
- to the API on `SANDBOX_API_PORT` (default `4000`), for Flowie's MCP server:
  allowed. Every other port of the API is dropped; an empty
  `SANDBOX_API_PORT=` closes this one too. The whole API answers on that port,
  and every request needs a Flowie session or token, as from the LAN;
- to the host itself (SSH, the deploy console, anything outside Docker): dropped;
- to another sandbox: dropped;
- to `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `100.64.0.0/10`,
  `169.254.0.0/16`: dropped. This covers Postgres, MinIO, every other
  container (published ports are rewritten to container addresses before the
  check) and the LAN;
- to anything else (the internet): allowed;
- replies to allowed connections: allowed.

Optional settings in `/etc/flowie-sandbox/firewall.env`:

- `SANDBOX_ALLOW="10.1.2.3:443 10.1.2.4"`: internal hosts sandboxes may reach,
  for example an internal git server;
- `SANDBOX_API_IP`: only if `SANDBOX_API_IP` in the Compose `.env` differs from
  the default;
- `SANDBOX_API_PORT`: the API port sandboxes may reach (default `4000`; empty
  closes it).

After changing the script or this file, apply it again:
`systemctl restart flowie-sandbox-firewall`.

## Setup on the server

Run these as root (sudo) in `/opt/flowie`. Apply the firewall before the
first sandbox starts: a sandbox started without it can reach the whole LAN.

1. Firewall:

   ```bash
   install -m 0644 infrastructure/sandbox/flowie-sandbox-firewall.service /etc/systemd/system/
   systemctl daemon-reload
   systemctl enable --now flowie-sandbox-firewall
   infrastructure/sandbox/sandbox-firewall.sh status
   ```

2. Image (rebuild with new `CLAUDE_CODE_VERSION`, `CODEX_VERSION` or
   `TTYD_VERSION` and its checksums to upgrade; running containers keep the old
   image until they are removed and created again):

   ```bash
   docker build -t flowie-sandbox:latest infrastructure/sandbox
   ```

3. Settings in the Compose `.env`:

   ```bash
   SANDBOX_MANAGER_TOKEN=$(openssl rand -hex 32)
   SANDBOX_DOCKER_GID=$(stat -c %g /var/run/docker.sock)
   SANDBOX_USERS=first@bsr.com.vn,second@bsr.com.vn
   SANDBOX_IDLE_MINUTES=60   # optional; 0 never stops an idle sandbox
   ```

4. API (it joins the sandbox network and reads the settings) and manager:

   ```bash
   docker compose --env-file .env -f docker-compose.yml -f docker-compose.server.yml --profile app --profile sandbox up -d --build api sandbox-manager
   ```

## Checking it

1. Signed in to Flowie as a user listed in `SANDBOX_USERS`, open Sandbox in
   the sidebar and start the sandbox.

2. In its terminal, sign in once: `claude` then `/login`,
   `codex login --device-auth`, `gh auth login`. For Azure DevOps,
   `git clone https://dev.azure.com/...` asks for a user name and a personal
   access token; git keeps it in `~/.git-credentials`.

3. Isolation, from that terminal: `curl -m 5 https://api.anthropic.com`
   answers, while `curl -m 5 http://192.168.90.53:8094` (deploy console),
   `curl -m 5 telnet://192.168.90.53:<POSTGRES_PORT>` (Postgres) and the
   address of another sandbox time out.

4. MCP: `curl -m 5 -s -o /dev/null -w '%{http_code}\n' http://circle-api:4000/mcp/`
   prints `401` (reached, no token), while `curl -m 5 telnet://circle-api:5432`
   times out. Then open an issue with "Open with Claude Code" and ask the agent
   to read the issue with the `flowie` MCP server and add a comment; the
   comment shows on the issue under your name.

## Security notes

- The manager holds the Docker socket, which is root on the host. It is on the
  default network only, publishes nothing, and requires the token.
- ttyd and the sandbox agent inside a sandbox listen on the sandbox network,
  which only the API can reach, and answer only under the user's secret base
  path, which only the API knows. The agent runs as the sandbox user, refuses
  folders outside the home (symlinks included) and runs tmux with argument
  lists, never a shell.
- Credentials in the home volumes are readable by anyone with root on the
  server. Tell users before they sign in.
- Using a personal Claude or Codex subscription on a shared server may be
  limited by the provider's terms; check them before rolling out.
- There is no per-user disk quota yet; watch `docker system df -v`.
