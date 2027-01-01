// The very first start on a Mac, when the Keychain has no item of Flowie yet (DTD-2448): the real app and its real daemon, and several copies of the app
// at once, must all be able to use it. Each process that failed says so for as long as it lives, so one look at each is enough.
// It deletes that item, which the sealed data of everything else here depends on. So it runs only on a macOS machine of GitHub, never beside another test
// file, and not with `pnpm test`: desktop-installers.yml takes it by name (`files`).
// VI: Lần mở đầu tiên trên máy Mac, khi Keychain chưa có mục nào của Flowie (DTD-2448): app thật và daemon thật của nó, và vài bản app cùng lúc, đều phải
// VI: dùng được mục đó. Tiến trình nào hỏng thì báo lỗi suốt đời nó, nên chỉ cần xem mỗi bên một lần.
// VI: Bài này xoá mục đó, thứ mà dữ liệu đã niêm của mọi thứ khác ở đây cần tới. Vì vậy nó chỉ chạy trên máy macOS của GitHub, không bao giờ chạy cạnh file
// VI: test khác, và không nằm trong `pnpm test`: desktop-installers.yml nhận nó theo tên (`files`).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { callDaemon, until } from '../test/wait.mjs';
import { openWorkspaceApp } from '../test/workspace-app.mjs';

const skip = !(process.platform === 'darwin' && process.env.GITHUB_ACTIONS === 'true') && 'only on a macOS machine of GitHub';
const open = () => openWorkspaceApp({ make: async (_repository, git) => git('commit', '-q', '--allow-empty', '-m', 'first') });
const sealed = ({ profile }, name) => until(`${name} is sealed`, () => existsSync(join(profile, name)));

for (const copies of [1, 1, 3, 3, 3])
   test(`${copies} at once, with no item in the Keychain`, { skip }, async () => {
      const { status } = spawnSync('/usr/bin/security', ['delete-generic-password', '-s', 'Flowie Safe Storage'], { stdio: 'ignore' });
      // 44: there is no such item. VI: 44: không có mục này.
      assert.ok(status === 0 || status === 44, `security answered ${status}`);
      const opened = await Promise.allSettled(Array.from({ length: copies }, open));
      const apps = opened.flatMap(({ value }) => value ?? []);
      try {
         assert.deepEqual(opened.flatMap(({ reason }) => reason ?? []), []);
         await Promise.all(apps.map(async (work) => {
            await sealed(work, 'daemon-key');
            await sealed(work, 'flow-key');
            assert.equal((await callDaemon(work.profile, work.app, 'mobile.enable', true)).paused, undefined);
         }));
         // Opened again, the app reads the key it sealed and its phone connection is still on. VI: Mở lại thì app đọc được khoá nó đã niêm và kết nối điện thoại vẫn bật.
         const [one] = apps;
         await one.reopen();
         await until('the phone connection is on again', async () => {
            const { enabled, paused } = await callDaemon(one.profile, one.app, 'mobile.status');
            return enabled && !paused;
         });
      } finally {
         for (const work of apps) await work.end();
      }
   });
