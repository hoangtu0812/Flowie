# Flowie Desktop

An Electron window around the live Flowie website. The interface comes from the server, so it always
matches the web and a web deploy needs no new desktop build.

VI: Một cửa sổ Electron bọc trang Flowie đang chạy. Giao diện lấy từ server nên luôn giống web, và
deploy web không cần build lại bản desktop.

## Run / Chạy

Needs Node 22.12 or newer. The first run downloads the Electron binary (about 120 MB).

VI: Cần Node 22.12 trở lên. Lần chạy đầu tải file chạy của Electron (khoảng 120 MB).

```bash
pnpm --filter @flowie/desktop dev
```

Development runs can open another server; installed copies ignore this variable.

VI: Khi phát triển có thể mở server khác; bản đã cài bỏ qua biến này.

```bash
FLOWIE_DESKTOP_URL=http://localhost:3000 pnpm --filter @flowie/desktop dev
```

## Test / Kiểm thử

```bash
pnpm --filter @flowie/desktop test
```

`scripts/run-tests.mjs` runs the files in `test/` a few at a time (`FLOWIE_TEST_CONCURRENCY`). A file with a
failing test runs once more, alone: if it then passes, the run is green and the test is named as flaky in the
run summary; if it fails again, the run fails. A failed test leaves a screenshot and the logs of its windows,
main process and daemon in `test-evidence/`, which CI uploads as the `desktop-test-evidence-*` artifact. Tests
wait with `until` and `callDaemon` from `test/wait.mjs`, never by reading state at once or sleeping a fixed time.

VI: `scripts/run-tests.mjs` chạy các file trong `test/` vài file một lúc (`FLOWIE_TEST_CONCURRENCY`). File có
test hỏng được chạy lại một lần, riêng một mình: đạt thì lượt chạy vẫn đạt và test được nêu là chập chờn trong
phần tóm tắt của run; hỏng lần nữa thì lượt chạy hỏng. Test hỏng để lại ảnh màn hình và log của cửa sổ, main
process và daemon trong `test-evidence/`, CI đưa lên artifact `desktop-test-evidence-*`. Test chờ bằng `until`
và `callDaemon` trong `test/wait.mjs`, không đọc trạng thái ngay hay ngủ một khoảng cố định.

The web app's own browser tests can also run inside the desktop app, to find anything that works only in
a browser. Set up the database, the fixture and the web build as the `web-tests` job of
`desktop-installers.yml` does, then:

VI: Bộ test trình duyệt của web cũng chạy được bên trong app desktop, để tìm chỗ nào chỉ chạy đúng trong
trình duyệt. Chuẩn bị database, dữ liệu mẫu và bản build web như job `web-tests` trong
`desktop-installers.yml`, rồi:

```bash
pnpm --filter @flowie/web exec playwright test --config ../desktop/e2e/playwright.config.ts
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
