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

The agent works in a **separate clone** reserved for it, not in the folder you
edit by hand:

```sh
git clone https://github.com/<org>/<repo>.git ~/flowie-agent/<repo>
flowie-agent repos add ~/flowie-agent/<repo>
flowie-agent repos list
```

Only the repository address (`github.com/<org>/<repo>`) is sent to Flowie; local
folder paths stay on your computer.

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
