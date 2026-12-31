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
3. Run `verify-mcp.yml` on that exact commit and wait for it to pass. Either
   push it to `main` first, or check it on a branch that already holds `main`
   and then move `main` to it (see "Fewer and shorter runs").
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

1. Raise `version` in `apps/desktop/package.json` in the pull request. Installed copies only move to a higher
   version, and a published installer is never replaced.
   VI: Tăng `version` trong `apps/desktop/package.json` ngay trong pull request. Bản đã cài chỉ chuyển lên số cao
   hơn, và bộ cài đã phát hành không bao giờ bị thay.
2. Run the `desktop-installers` workflow on the last commit of the pull request's branch, and merge when it
   passed. It builds and tests the installers on clean Windows and macOS machines, and checks that an older copy
   refuses a damaged update and installs the real one.
   VI: Chạy workflow `desktop-installers` trên commit cuối của nhánh pull request, đạt thì merge. Workflow build và
   thử bộ cài trên máy Windows và macOS sạch, kiểm tra bản cũ từ chối file cập nhật bị hỏng và cài được file thật.

   ```bash
   gh workflow run desktop-installers.yml --ref <branch>
   ```

3. Run it on `main` with `publish`. When `main` now holds exactly the files of a run that passed, that run's
   installers go to the GitHub release `desktop` within minutes. When anything differs, for example because
   another pull request was merged in between, everything is built and tested again first.
   VI: Chạy workflow trên `main` với `publish`. Nếu `main` giờ có đúng các file của một lượt đã đạt thì bộ cài của lượt
   đó được đưa lên GitHub release `desktop` trong vài phút. Nếu có gì khác, ví dụ một pull request khác được merge xen
   vào, thì mọi thứ được build và test lại trước.

   ```bash
   gh workflow run desktop-installers.yml --ref main -f publish=true
   ```

   When a machine at GitHub fails, or GitHub cancels a macOS job because it has no machine for it, run only those
   jobs again: `gh run rerun <run> --failed`.
   VI: Nếu máy của GitHub gặp sự cố, hoặc GitHub huỷ job macOS vì không có máy, chỉ chạy lại phần đó bằng lệnh trên.
4. Check the release and the file installed copies read:
   VI: Kiểm tra bản phát hành và file mà các máy đã cài đọc:

   ```bash
   curl -sL https://github.com/hoangtu0812/Flowie/releases/download/desktop/latest.yml
   ```

   New people install from <https://github.com/hoangtu0812/Flowie/releases/tag/desktop>.
   VI: Người mới tải bộ cài ở trang trên.

Running copies look for a new version when they start and every four hours, and when the person chooses
*Check for updates* in the tray menu. The release must stay out of "Latest", which belongs to the web app.

VI: App đang chạy tìm bản mới khi mở, bốn giờ một lần, và khi người dùng chọn *Tìm bản mới* ở menu khay.
Release này không được mang nhãn "Latest", vì nhãn đó thuộc về bản web.

Versions up to 0.7.0 look for updates on the Flowie server (`desktop-releases/`) instead, so they need one
installation by hand.

VI: Các bản từ 0.7.0 trở về trước tìm bản mới trên server Flowie (`desktop-releases/`), nên cần cài tay một
lần.

### Fewer and shorter runs / Chạy ít lượt hơn và ngắn hơn

GitHub often has no macOS machine for five to fifteen minutes, and drops the job after that. So:

- **One full run for a release.** Make the release commit, with the new versions, on a branch that already holds `main`.
  Run `desktop-installers` and `verify-mcp.yml` on it side by side. When both passed, move `main` to that same commit
  (`git push origin <commit>:main`, never forced) and publish: the installers of that run are used. When `main` has moved
  meanwhile, bring it in and run both again.
- **A pull request merges when Windows passed**: `-f files="<tests>" -f windows_only=true`. One that touches what only macOS does,
  such as the menu bar, Keychain, signing, shells or paths, also runs on macOS. The full run before a release covers both.
- **The upgrade trial** (`-f upgrade_from=<tag>`) runs only when saved data, the daemon or its protocol changed since that tag.
- **Small fixes go out together**, except an urgent or a security fix.
- **A test that fails now and then is repaired at once**, by finding its cause; its limits are not raised to hide it.

Never left out before publishing: the full run on both systems, and installing, using and removing the installers.

VI: GitHub hay hết máy macOS trong năm tới mười lăm phút, rồi bỏ luôn job đó. Vì vậy:

- **Mỗi bản phát hành chỉ chạy đầy đủ một lượt.** Tạo commit phát hành, đã có số phiên bản mới, trên một nhánh đã chứa `main`.
  Chạy `desktop-installers` và `verify-mcp.yml` song song trên commit đó. Cả hai đạt thì đưa `main` tới đúng commit ấy
  (`git push origin <commit>:main`, không bao giờ ép) rồi phát hành: bộ cài của lượt đó được dùng luôn. Nếu trong lúc đó `main` đã
  có thêm commit thì trộn vào và chạy lại cả hai.
- **Pull request được merge khi Windows đạt**: `-f files="<các test>" -f windows_only=true`. Thay đổi đụng tới phần riêng của macOS,
  như thanh menu, Keychain, ký app, shell hay đường dẫn, thì chạy thêm macOS. Lượt đầy đủ trước khi phát hành thử cả hai hệ.
- **Thử nâng cấp** (`-f upgrade_from=<tag>`) chỉ chạy khi dữ liệu đã lưu, daemon hoặc giao thức của nó đã đổi kể từ tag đó.
- **Các sửa nhỏ được phát hành chung một bản**, trừ lỗi gấp hoặc lỗi bảo mật.
- **Test lúc đạt lúc hỏng được sửa ngay** bằng cách tìm ra nguyên nhân, không nới giới hạn để che lỗi.

Không bao giờ bỏ trước khi phát hành: lượt đầy đủ trên cả hai hệ, và bước cài, dùng thử, gỡ bộ cài.

### Roll back / Quay lại bản cũ

1. Delete `latest.yml` and `latest-mac.yml` from the release. Copies that have not updated yet stay where
   they are.
   VI: Xoá `latest.yml` và `latest-mac.yml` khỏi release. Máy chưa cập nhật sẽ giữ nguyên bản cũ.

   ```bash
   gh release delete-asset desktop latest.yml
   ```

   ```bash
   gh release delete-asset desktop latest-mac.yml
   ```

2. Copies that already updated do not go back by themselves. Revert the change, raise the version again
   and publish it, so they move forward to the old behaviour.
   VI: Máy đã cập nhật không tự lùi lại. Hoàn tác thay đổi, tăng số phiên bản lần nữa rồi ra bản, để các
   máy này tiến lên bản có hành vi cũ.

### Without signing certificates / Khi chưa có chứng chỉ ký

- Updates are checked against the SHA-512 in `latest.yml` or `latest-mac.yml` and travel over HTTPS.
  Someone who can write to this GitHub repository could replace both files, so treat write access to it as
  the right to run programs on every computer with Flowie Desktop. Once the installers are signed, the app
  also refuses an update from another publisher.
- On macOS the app is signed by name only (`sign-mac.cjs`), because without a certificate macOS would
  refuse every other build. The app must be in Applications, not opened from the disk image.

VI:

- Bản cập nhật được đối chiếu với mã SHA-512 trong `latest.yml` hoặc `latest-mac.yml` và tải qua HTTPS.
  Người ghi được vào repository GitHub này có thể thay cả hai file, nên hãy coi quyền ghi vào repository
  như quyền chạy chương trình trên mọi máy có Flowie Desktop. Khi bộ cài được ký, app còn từ chối bản cập
  nhật của nhà phát hành khác.
- Trên macOS, app chỉ được ký theo tên (`sign-mac.cjs`), vì không có chứng chỉ thì macOS sẽ từ chối mọi bản
  build khác. App phải nằm trong Applications, không mở thẳng từ file ảnh đĩa.
