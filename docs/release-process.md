# Release process

Nothing in this repository deploys anything. `main` is the trunk every release
is cut from, and each server that runs Flowie — including the one people use —
is deployed by hand from its own checkout. A merge, a tag and a published
release all leave every running system exactly as it was.

That makes each mainline change production-bound in the only sense that
matters: the next person to pull will get it, with no staging environment in
between to catch what the pull request missed.

## Required change record

Every commit changes `CHANGELOG.md` in the same commit. Add concise entries
under `Unreleased` using the category that describes the outcome: `Added`,
`Changed`, `Fixed`, `Removed`, or `Security`. Record user-visible behavior,
operational impact, migration requirements, and configuration requirements;
avoid a chronological account of implementation steps.

Write each entry in English, followed by an indented `VI:` line with the
Vietnamese translation. Once the pull request exists, end the English text with
its number, for example `(#19)`.

## What the checks cover

`.github/workflows/verify-mcp.yml` is the only gate, and for now it runs only
when dispatched by hand.

Nothing runs on a push to `main`. A commit pushed straight to the trunk has
therefore passed nothing, and a release commit is exactly that: it is also the
one commit that changes the version and the release notes baked into the web
image, so it cannot be waved through on the strength of the pull requests
behind it. Run `verify-mcp.yml` on it with `workflow_dispatch` and require a
green result.

When judging any run, check that it exists for the exact head commit rather
than that the branch has a green run somewhere. GitHub does occasionally fail
to create a run for a push.

## Deployment contract

Deployment is manual, with Compose, on each server:

```sh
git pull
docker compose --profile app up -d --build --force-recreate migrate api web
```

The one-shot `migrate` service runs committed Prisma migrations once PostgreSQL
is healthy, and `api` and `worker` depend on its successful completion, so a
failed migration leaves the existing containers in place and blocks the new
deployment.

Rebuild every service a release actually touched, which the changelog entries
state. Rebuilding `web` alone is the common mistake: a change under
`apps/api-python` leaves the new bundle talking to an old API. A release that
adds a migration must rebuild `migrate` as well and run it before `api`, then
compare the migration count in the `migrate` logs with
`ls packages/database/prisma/migrations/*/migration.sql | wc -l`.

## Versioned release

1. Select the next semantic version: increment patch for compatible fixes,
   minor for backward-compatible features, and major for incompatible changes.
2. In the release commit, promote all `Unreleased` entries to
   `## [x.y.z] — YYYY-MM-DD HH:MM +07`, append each entry's merge commit short
   hash next to its pull request number, for example `(#19, 431edd6)`, then
   recreate an empty `Unreleased` heading. Resolve each hash with
   `gh pr view <n> --json mergeCommit`: a squash-merged pull request leaves no
   `Merge pull request #n` subject in the history, so scanning `git log`
   silently misses it.
3. Push the release commit to `main`, run `verify-mcp.yml` on that exact
   commit, and wait for it to pass.
4. Tag the checked commit as `vX.Y.Z` and publish a GitHub release using the
   matching changelog section as its release notes. GitHub caps a release body
   at 125,000 characters; a section longer than that goes out as English only
   with a pointer to `CHANGELOG.md`.
5. Ask the maintainer to pull and rebuild on each server, naming the services.

Do not tag or announce a release before its checks have passed, and do not
describe it as live before a maintainer confirms they have deployed it.

## Flowie Desktop release

The interface comes from the server, so most releases need no new desktop build. Build one when
`apps/desktop` changes, and when Electron publishes a security release: each major version is
supported for about six months, so someone must own a monthly check of
<https://releases.electronjs.org>.

The desktop app has its own version, in `apps/desktop/package.json`. It does not follow the version of
the web app.

VI: Giao diện lấy từ server nên phần lớn lần ra bản web không cần build lại app desktop. Chỉ build khi
`apps/desktop` thay đổi hoặc khi Electron ra bản vá bảo mật: mỗi bản chính được hỗ trợ khoảng sáu tháng,
nên cần một người phụ trách, mỗi tháng kiểm tra <https://releases.electronjs.org>. App desktop có số
phiên bản riêng trong `apps/desktop/package.json`, không đi theo phiên bản web.

### Publish a version / Ra một bản

1. Raise `version` in `apps/desktop/package.json` and merge it. Installed copies only move to a higher
   version.
   VI: Tăng `version` trong `apps/desktop/package.json` rồi merge. Bản đã cài chỉ chuyển lên số cao hơn.
2. Run the `desktop-installers` workflow on `main` and wait for it to pass. On Windows it also checks
   that an older copy refuses a damaged update and installs the real one.
   VI: Chạy workflow `desktop-installers` trên `main` và chờ đạt. Trên Windows, workflow còn kiểm tra bản
   cũ từ chối file cập nhật bị hỏng và cài được file thật.

   ```bash
   gh workflow run desktop-installers.yml --ref main
   ```

3. Download both artifacts from that run and unpack them.
   VI: Tải hai artifact của lượt chạy đó về và giải nén.
4. On the server, copy the files into `desktop-releases/` in the Flowie checkout: first the `.exe` and
   `.dmg`, **last** `latest.yml` and `latest-mac.yml`. Those two announce the version, so they must not
   arrive before the files they name. No container needs restarting.
   VI: Trên server, chép file vào `desktop-releases/` trong thư mục Flowie: `.exe` và `.dmg` trước,
   `latest.yml` và `latest-mac.yml` **sau cùng**. Hai file này báo có bản mới, nên không được đến trước
   các file mà chúng nhắc tới. Không cần khởi động lại container nào.
5. Check the address people get the update from:
   VI: Kiểm tra địa chỉ mà máy người dùng lấy bản cập nhật:

   ```bash
   curl -s https://poc-dtd.bsr.com.vn/flowie/api/v1/desktop/latest.yml
   ```

   New people install from the same folder, for example
   `https://poc-dtd.bsr.com.vn/flowie/api/v1/desktop/Flowie-0.2.0-win-x64.exe`.
   VI: Người mới cũng tải bộ cài từ thư mục này, theo ví dụ trên.

Running copies look for a new version when they start and every four hours. Keep the previous version's
files on the server for a rollback.

VI: App đang chạy kiểm tra bản mới khi mở và bốn giờ một lần. Giữ lại file của bản trước trên server để
quay lại khi cần.

### Roll back / Quay lại bản cũ

1. Put the previous `latest.yml` and `latest-mac.yml` back. Copies that have not updated yet stay where
   they are.
   VI: Đặt lại `latest.yml` và `latest-mac.yml` của bản trước. Máy chưa cập nhật sẽ giữ nguyên bản cũ.
2. Copies that already updated do not go back by themselves. Revert the change, raise the version again
   and publish it, so they move forward to the old behaviour.
   VI: Máy đã cập nhật không tự lùi lại. Hoàn tác thay đổi, tăng số phiên bản lần nữa rồi ra bản, để các
   máy này tiến lên bản có hành vi cũ.

### Without signing certificates / Khi chưa có chứng chỉ ký

- Windows updates are checked against the SHA-512 in `latest.yml` and travel over HTTPS. Someone who can
  write to `desktop-releases/` could replace both files, so treat write access to the server as the
  right to run programs on every computer with Flowie Desktop. Once the installer is signed, the app
  also refuses an update from another publisher.
- macOS cannot install an update by itself without a Developer ID. The app announces it and opens the
  download instead.

VI:

- Trên Windows, bản cập nhật được đối chiếu với mã SHA-512 trong `latest.yml` và tải qua HTTPS. Người ghi
  được vào `desktop-releases/` có thể thay cả hai file, nên hãy coi quyền ghi trên server như quyền chạy
  chương trình trên mọi máy có Flowie Desktop. Khi bộ cài được ký, app còn từ chối bản cập nhật của nhà
  phát hành khác.
- macOS không tự cài được bản cập nhật nếu thiếu Developer ID. App chỉ báo có bản mới và mở link tải.
