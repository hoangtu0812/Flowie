# Flowie Desktop

Flowie Desktop opens AI Workspace, with no sign-in and no connection to the Flowie server: agents use
Flowie through its MCP server. Project management opens in your system browser.

VI: Flowie Desktop mở AI Workspace, không đăng nhập và không kết nối server Flowie: agent dùng Flowie
qua MCP server của nó. Phần quản trị dự án mở bằng trình duyệt hệ thống.

## Run / Chạy

Needs Node 22.12 or newer. The first run downloads the Electron binary (about 120 MB).

VI: Cần Node 22.12 trở lên. Lần chạy đầu tải file chạy của Electron (khoảng 120 MB).

```bash
pnpm --filter @flowie/desktop dev
```

Development runs can point the links the app opens in the browser at another Flowie server. Installed copies use the configured production address.

VI: Bản phát triển có thể trỏ các link app mở trong trình duyệt sang máy chủ Flowie khác. Bản đã cài dùng địa chỉ production đã cấu hình.

```bash
FLOWIE_DESKTOP_URL=https://flowie.example/flowie pnpm --filter @flowie/desktop dev
```

## Test / Kiểm thử

In a new worktree, install only what this app needs, then build. The three dots bring in the shared packages; without
them the build fails with "Cannot find module 'react'". Run a single test file from `apps/desktop`.

VI: Trong worktree mới, chỉ cài những gì app này cần rồi build. Ba dấu chấm kéo theo các gói dùng chung; thiếu chúng thì
build lỗi "Cannot find module 'react'". Chạy riêng một file test từ thư mục `apps/desktop`.

```bash
pnpm install --frozen-lockfile --filter "@flowie/desktop..."
cd apps/desktop
pnpm build
node --test test/orchestration-unit.test.mjs
```

The whole suite: / Toàn bộ test:

```bash
pnpm --filter @flowie/desktop test
```

`scripts/run-tests.mjs` runs the files in `test/` a few at a time (`FLOWIE_TEST_CONCURRENCY`); CI splits them over
several machines per system (`FLOWIE_TEST_PART`). A file with a
failing test runs once more, alone: if it then passes, the run is green and the test is named as flaky in the
run summary; if it fails again, the run fails. A failed test leaves a screenshot and the logs of its windows,
main process and daemon in `test-evidence/`, which CI uploads as the `desktop-test-evidence-*` artifact. Tests
wait with `until` and `callDaemon` from `test/wait.mjs`, never by reading state at once or sleeping a fixed time.

VI: `scripts/run-tests.mjs` chạy các file trong `test/` vài file một lúc (`FLOWIE_TEST_CONCURRENCY`); CI chia chúng cho
vài máy ở mỗi hệ điều hành (`FLOWIE_TEST_PART`). File có
test hỏng được chạy lại một lần, riêng một mình: đạt thì lượt chạy vẫn đạt và test được nêu là chập chờn trong
phần tóm tắt của run; hỏng lần nữa thì lượt chạy hỏng. Test hỏng để lại ảnh màn hình và log của cửa sổ, main
process và daemon trong `test-evidence/`, CI đưa lên artifact `desktop-test-evidence-*`. Test chờ bằng `until`
và `callDaemon` trong `test/wait.mjs`, không đọc trạng thái ngay hay ngủ một khoảng cố định.

To try a fix on Windows and macOS in minutes, run only its test files there, several times. Every failure counts, and no
installer is built: / Muốn thử một bản sửa trên cả Windows và macOS trong vài phút thì chỉ chạy các file test của nó ở đó,
nhiều lần. Mọi lỗi đều tính, và không build bộ cài:

```bash
gh workflow run desktop-installers.yml --ref <branch> -f files="test/automations.test.mjs test/desk-list.test.mjs" -f repeat=5
```

## Installers / Bộ cài

Run the `desktop-installers` workflow by hand. It builds the Windows and macOS installers on clean
machines, then installs, uses and removes each one. Download them from the finished run.

VI: Chạy tay workflow `desktop-installers`. Workflow build bộ cài Windows và macOS trên máy sạch, rồi
cài, dùng thử và gỡ từng bản. Tải bộ cài ở trang của lượt chạy đã xong.

```bash
gh workflow run desktop-installers.yml --ref main
```

They are not signed yet, for internal trials only. On Windows choose _More info → Run anyway_. On macOS
open Flowie once, then allow it in _System Settings → Privacy & Security_.

VI: Bộ cài chưa được ký, chỉ để thử nội bộ. Trên Windows chọn _More info → Run anyway_. Trên macOS mở
Flowie một lần, rồi cho phép trong _System Settings → Privacy & Security_.

To build for the computer you are on, into `apps/desktop/release`:

VI: Build cho chính máy đang dùng, kết quả ở `apps/desktop/release`:

```bash
pnpm --filter @flowie/desktop run dist
```
