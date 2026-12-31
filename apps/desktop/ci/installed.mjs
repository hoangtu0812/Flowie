// Installs the built installer on this computer, uses it, and removes it again. It is meant for a
// clean CI machine: it replaces an installed Flowie and, on Windows, deletes its data.
// VI: Cài bộ cài vừa build lên máy này, dùng thử, rồi gỡ ra. Dành cho máy CI sạch: nó thay bản Flowie
// VI: đang cài và, trên Windows, xoá dữ liệu của app.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import {
   cpSync,
   closeSync,
   existsSync,
   openSync,
   mkdirSync,
   mkdtempSync,
   readdirSync,
   readFileSync,
   rmSync,
   statSync,
   writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const RELEASE = join(import.meta.dirname, '../release');
const PORT = 9333;
// Where the older build looks for updates; see desktop-installers.yml.
// VI: Nơi bản cũ tìm bản cập nhật; xem desktop-installers.yml.
const UPDATES = 9335;
const MENU = join(
   process.env.APPDATA ?? '',
   'Microsoft',
   'Windows',
   'Start Menu',
   'Programs',
   'Flowie.lnk'
);
const library = (...names) => join(homedir(), 'Library', ...names);
const [DATA, DOWNLOADS] =
   process.platform === 'win32'
      ? [
           join(process.env.APPDATA, 'Flowie'),
           join(process.env.LOCALAPPDATA, '@flowiedesktop-updater'),
        ]
      : [library('Application Support', 'Flowie'), library('Caches', '@flowiedesktop-updater')];
const STARTUP = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
const run = (command, ...args) => execFileSync(command, args, { encoding: 'utf8' });
const powershell = (script) => run('powershell', '-NoProfile', '-Command', script).trim();
const installer = (extension, folder = RELEASE) => {
   const file = readdirSync(folder).find((name) => name.endsWith(extension));
   assert.ok(file, `no ${extension} in ${folder}`);
   return join(folder, file);
};
const pause = (seconds) => new Promise((resolve) => setTimeout(resolve, seconds * 1000));

async function until(what, check, seconds = 60) {
   for (let second = 0; second < seconds; second += 1) {
      const value = await Promise.resolve()
         .then(check)
         .catch(() => undefined);
      if (value) return console.log(`ok: ${what}`);
      await pause(1);
   }
   assert.fail(`not reached: ${what}`);
}

// The page address is readable from outside only when the app is started with a debugging port.
// VI: Chỉ đọc được địa chỉ trang từ bên ngoài khi app mở với cổng gỡ lỗi.
const shows = (path) => async () => {
   const pages = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
   return pages.some(({ url }) => decodeURIComponent(url).includes(path));
};

let quitting = [];

// Closes Flowie the way its own Quit does; stopping the process would skip the update.
// VI: Đóng Flowie như chính lệnh Thoát của nó; tắt ngang tiến trình sẽ bỏ qua bước cập nhật.
async function quit() {
   const version = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json();
   const socket = new WebSocket(version.webSocketDebuggerUrl);
   // What the debugging port said, printed by stopped() if Flowie does not stop: a command that was
   // never sent looks the same as one that was ignored.
   // VI: Cổng gỡ lỗi đã nói gì, được stopped() in ra nếu Flowie không dừng: lệnh chưa từng được gửi
   // VI: trông giống hệt lệnh bị bỏ qua.
   let sent = false;
   quitting = ['Browser.close: opening'];
   socket.onopen = () => {
      socket.send(JSON.stringify({ id: 1, method: 'Browser.close' }));
      quitting.push('Browser.close: sent');
      sent = true;
   };
   socket.onmessage = ({ data }) => quitting.push(`Browser.close: answer ${data}`);
   socket.onerror = () => quitting.push('Browser.close: socket error');
   socket.onclose = () => quitting.push('Browser.close: socket closed');
   // Without this, a command that never left would show up as Flowie ignoring it.
   // VI: Thiếu bước này, lệnh chưa từng được gửi sẽ hiện ra như Flowie phớt lờ nó.
   await until('Browser.close reached the debugging port', () => sent, 10).catch((error) => {
      console.log(quitting.join('\n'));
      throw error;
   });
   await stopped();
}

// Names what the uninstaller left behind, whether it can be deleted now, and the programs still running from or for it.
// VI: Nêu những gì bộ gỡ để lại, giờ có xoá được không, và các chương trình còn chạy từ đó hoặc cho nó.
function kept() {
   for (const folder of [DATA, DOWNLOADS].filter(existsSync)) {
      const names = readdirSync(folder, { recursive: true });
      console.log(`${folder}: ${names.length} left\n${names.slice(0, 60).join('\n')}`);
      try {
         rmSync(folder, { recursive: true });
         console.log('It can be deleted now.');
      } catch (error) {
         console.log(`It cannot be deleted: ${error.message}`);
      }
   }
   console.log(powershell('Get-CimInstance Win32_Process | Where-Object CommandLine -Match "flowie" | Format-Table ProcessId,ParentProcessId,CreationDate,CommandLine -Wrap -AutoSize | Out-String -Width 300'));
}

// Prints what is left of Flowie when it does not stop, so the next failure names the process: the
// state, the parent, how long it has lived and what it is doing.
// VI: In ra những gì còn lại của Flowie khi nó không dừng, để lần hỏng sau gọi tên được tiến trình:
// VI: trạng thái, cha, đã sống bao lâu và đang làm gì.
function survivors() {
   console.log(quitting.join('\n') || 'No quit was asked through the debugging port.');
   if (process.platform === 'win32') {
      return console.log(
         powershell(
            'Get-CimInstance Win32_Process -Filter "Name=\'Flowie.exe\'" | Format-Table ProcessId,ParentProcessId,CreationDate,CommandLine -Wrap -AutoSize | Out-String -Width 400'
         )
      );
   }
   // What is on the screen: a dialog that waits for a click stops the app and nobody here clicks.
   // VI: Trên màn hình có gì: hộp thoại chờ bấm sẽ chặn app, mà ở đây không ai bấm.
   try {
      run('screencapture', '-x', join(OUT, 'failure.png'));
   } catch (error) {
      console.log(`screencapture: ${error.message.split('\n')[0]}`);
   }
   const output = existsSync(LOG) ? readFileSync(LOG, 'utf8') : '';
   console.log(`The app's output, last lines:\n${output.split('\n').slice(-60).join('\n')}`);
   const lines = run('ps', '-axo', 'pid=,ppid=,stat=,etime=,command=')
      .split('\n')
      .filter((line) => /Flowie|ShipIt|Squirrel/.test(line));
   console.log(`pid ppid stat elapsed command\n${lines.join('\n')}`);
   // Only the main program and the daemon: the helpers are Chromium's.
   // VI: Chỉ chương trình chính và daemon: các helper là của Chromium.
   for (const line of lines.filter((text) => text.includes(`${mac.app}`) && !/ Z/.test(text))) {
      const pid = line.trim().split(/\s+/)[0];
      try {
         const ask = `tell application "System Events" to tell (first process whose unix id is ${pid}) to return {name of every window, value of every static text of every window, name of every button of every window}`;
         // Asking the system for the dialog must not hang the check if it is not allowed to.
         // VI: Hỏi hệ thống về hộp thoại không được làm treo bước kiểm tra nếu nó không được phép.
         console.log(execFileSync('osascript', ['-e', ask], { encoding: 'utf8', timeout: 20000 }));
      } catch (error) {
         console.log(`dialog text of ${pid}: ${error.message.split('\n')[0]}`);
      }
      try {
         console.log(run('sample', pid, '2').split('\n').slice(0, 150).join('\n'));
      } catch (error) {
         console.log(`sample ${pid}: ${error.message}`);
      }
   }
}

const stopped = () =>
   until(
      'Flowie stopped',
      async () =>
         !(await Promise.resolve()
            .then(system.running)
            .catch(() => false))
   ).catch((error) => {
      survivors();
      throw error;
   });

// What the app writes to its output, kept for the report of a failure: an error that the app shows in a
// dialog is also written here. The folder is the one the workflow uploads.
// VI: Những gì app ghi ra đầu ra, giữ lại cho báo cáo khi hỏng: lỗi mà app hiện trong hộp thoại cũng được ghi
// VI: vào đây. Thư mục này là thư mục workflow tải lên.
const OUT = join(process.env.RUNNER_TEMP ?? tmpdir(), 'flowie-ci');
mkdirSync(OUT, { recursive: true });
const LOG = join(OUT, 'app.log');

const start = (...args) => {
   const log = openSync(LOG, 'a');
   spawn(system.app, [`--remote-debugging-port=${PORT}`, ...args], {
      env: {
         ...process.env,
         ELECTRON_RUN_AS_NODE: '1',
         ELECTRON_ENABLE_LOGGING: '1',
         FLOWIE_DESKTOP_URL: 'http://127.0.0.1:1/flowie',
      },
      stdio: ['ignore', log, log],
      detached: true,
   }).unref();
   closeSync(log);
};

// What an uninstall must remove from the registry: the link, and start at login.
// VI: Những gì gỡ cài đặt phải xoá khỏi registry: link và mục tự khởi động.
const leftovers = () =>
   powershell(
      `"$(Test-Path HKCU:\\Software\\Classes\\flowie) $((Get-Item '${STARTUP}').GetValue('io.flowie.desktop'))"`
   );

const windows = {
   resources: () => join(dirname(windows.app), 'resources'),
   install(folder) {
      run(installer('.exe', folder), '/S');
      const command = powershell(
         "(Get-Item 'HKCU:\\Software\\Classes\\flowie\\shell\\open\\command').GetValue('')"
      );
      this.app = /^"(.+\.exe)" -- "%1"$/.exec(command)?.[1];
      assert.ok(this.app && existsSync(this.app), command);
      assert.equal(
         powershell(
            `(New-Object -ComObject Shell.Application).Namespace('${dirname(MENU)}').ParseName('Flowie.lnk').ExtendedProperty('System.AppUserModel.ID')`
         ),
         'io.flowie.desktop'
      );
   },
   open: (link) => powershell(`Start-Process '${link}'`),
   running: () => powershell('(Get-Process Flowie -ErrorAction SilentlyContinue).Count') > 0,
   stop: () => powershell('Stop-Process -Name Flowie -Force'),
   version: () => powershell(`(Get-Item '${windows.app}').VersionInfo.ProductVersion`),
   startAtLogin: () =>
      powershell(`Set-ItemProperty '${STARTUP}' 'io.flowie.desktop' '${windows.app}'`),
   async check() {
      await until('the installer finished', () => existsSync(MENU));
      assert.equal(leftovers(), `True ${windows.app}`);
   },

   async remove() {
      const folder = dirname(this.app);
      assert.ok(existsSync(DATA) && existsSync(DOWNLOADS));
      run(join(folder, 'Uninstall Flowie.exe'), '/S');
      await until('program removed', () => !existsSync(this.app));
      await until('data removed', () => !existsSync(DATA) && !existsSync(DOWNLOADS)).catch((error) => {
         kept();
         throw error;
      });
      await until('menu entry removed', () => !existsSync(MENU));
      assert.equal(leftovers(), 'False');
   },
};

const mac = {
   app: '/Applications/Flowie.app/Contents/MacOS/Flowie',
   // AI Workspace seals its key with the Keychain item "Flowie Safe Storage". Without a signing certificate macOS takes
   // every build for another app and asks the person before it may read an item an earlier build made (here also the
   // tests run from source), and nobody clicks on this computer. So a freshly installed build starts with no item and
   // makes its own; only the build it updates to meets the question.
   // VI: AI Workspace niêm khoá của nó bằng mục Keychain "Flowie Safe Storage". Không có chứng chỉ ký, macOS coi mỗi bản
   // VI: build là một app khác và hỏi người dùng trước khi cho đọc mục do bản trước tạo (ở đây gồm cả test chạy từ mã
   // VI: nguồn), mà máy này không ai bấm. Nên bản vừa cài mới bắt đầu khi chưa có mục nào và tự tạo; chỉ bản được cập nhật
   // VI: lên mới gặp câu hỏi.
   forgetKey() {
      try {
         run('security', 'delete-generic-password', '-s', 'Flowie Safe Storage');
      } catch (error) {
         // 44: there is no such item. VI: 44: không có mục này.
         if (error.status !== 44) throw error;
      }
   },
   resources: () => '/Applications/Flowie.app/Contents/Resources',
   install(folder = RELEASE) {
      // macOS may open a link in any copy of the app it has seen, such as the unpacked build.
      // VI: macOS có thể mở link bằng bất kỳ bản sao nào của app mà nó từng thấy, như bản build chưa
      // VI: đóng gói.
      rmSync(join(folder, 'mac-arm64'), { recursive: true, force: true });
      const disk = mkdtempSync(join(tmpdir(), 'flowie-dmg-'));
      run(
         'hdiutil',
         'attach',
         installer('.dmg', folder),
         '-nobrowse',
         '-readonly',
         '-mountpoint',
         disk
      );
      try {
         rmSync('/Applications/Flowie.app', { recursive: true, force: true });
         cpSync(join(disk, 'Flowie.app'), '/Applications/Flowie.app', {
            recursive: true,
            verbatimSymlinks: true,
         });
      } finally {
         run('hdiutil', 'detach', disk);
      }
      mac.forgetKey();
      mac.check();
   },
   check: () => run('codesign', '--verify', '--deep', '--strict', '/Applications/Flowie.app'),
   version: () =>
      run(
         'defaults',
         'read',
         '/Applications/Flowie.app/Contents/Info.plist',
         'CFBundleShortVersionString'
      ).trim(),
   open: (link) => run('open', link),
   running: () => run('pgrep', '-f', `^${mac.app}$|^${mac.app} `).trim() !== '',
   stop: () => run('pkill', '-f', `^${mac.app}`),
   async remove() {
      rmSync('/Applications/Flowie.app', { recursive: true });
   },
};

const system = process.platform === 'win32' ? windows : mac;

// An older build is installed, which looks for updates on this computer. The real release is waiting
// there, first with one byte changed and then as it was built.
// VI: Cài một bản cũ hơn, bản này tìm bản cập nhật ngay trên máy này. Bản phát hành thật đang chờ ở đó:
// VI: lần đầu bị sửa một byte, lần sau nguyên vẹn.
async function update() {
   assert.match(
      readFileSync(join(system.resources(), 'app-update.yml'), 'utf8'),
      /url: https:\/\/github\.com\/hoangtu0812\/Flowie\/releases\/download\/desktop\s/
   );
   const released = system.version();
   system.install(join(RELEASE, 'old'));
   const old = system.version();
   assert.notEqual(old, released);
   writeFileSync(join(DATA, 'kept.txt'), '');
   system.startAtLogin?.();

   let damaged = true;
   let sent = 0;
   const server = createServer((request, response) => {
      const name = decodeURIComponent(new URL(request.url, 'http://localhost').pathname.slice(1));
      if (!existsSync(join(RELEASE, name))) return response.writeHead(404).end();
      const file = readFileSync(join(RELEASE, name));
      if (/\.(exe|zip)$/.test(name)) {
         if (damaged) file[file.length >> 1] ^= 1;
         response.on('finish', () => (sent += 1));
      }
      response.end(file);
   });
   await new Promise((resolve) => server.listen(UPDATES, '127.0.0.1', resolve));
   // The server is closed on a failure too, so a later attempt in the same run can listen again.
   // VI: Server cũng được đóng khi hỏng, để lần thử sau trong cùng run lắng nghe lại được.
   try {
      start();
      await until('the damaged update was downloaded', () => sent === 1);
      await pause(10);
      await quit();
      await pause(20);
      assert.equal(system.version(), old);
      console.log('ok: the damaged update was refused');

      damaged = false;
      start();
      await until('the update is ready', () =>
         existsSync(join(DOWNLOADS, 'pending', 'update-info.json'))
      );
      await pause(15);
      await quit();
      await until('quitting installed the update', () => system.version() === released);
      await pause(5);
      await system.check();
      server.close();
      assert.ok(existsSync(join(DATA, 'kept.txt')), 'the update deleted the data');
      // On macOS the Keychain now asks about the new build and nobody answers: Flowie opens, and quits, all the same (DTD-1881).
      // VI: Trên macOS lúc này Keychain hỏi về bản mới mà không ai trả lời: Flowie vẫn mở, và vẫn thoát được (DTD-1881).
      start();
      await until('the updated Flowie opens', shows('ai.html'));
      await pause(3);
      await quit();
   } finally {
      server.close();
   }
}

system.install();
console.log('ok: installed');
// Flowie's own code is about 20 MB. More means that files outside the list in electron-builder.yml came along, such as
// the Agent SDK's copy of Claude Code (300 MB).
// VI: Mã của Flowie khoảng 20 MB. Lớn hơn nghĩa là có file ngoài danh sách trong electron-builder.yml đi kèm, như bản
// VI: Claude Code của Agent SDK (300 MB).
const code = Math.round(statSync(join(system.resources(), 'app.asar')).size / 1e6);
assert.ok(code < 60, `app.asar is ${code} MB`);
console.log(`ok: the package holds ${code} MB of code`);

await until('a link starts Flowie before it was ever opened', () => {
   if (!system.asked) system.open('flowie://check/issue/CHECK-1');
   system.asked = true;
   return system.running();
});
await pause(5);
assert.ok(system.running(), 'Flowie stopped by itself');
system.stop();
await stopped();

// Neither switch may work on an installed copy: both would run code from outside the package.
// VI: Hai cách này không được có tác dụng trên bản đã cài: cả hai đều chạy mã từ ngoài gói.
start('--inspect=9334', '--', 'flowie://check/issue/CHECK-2');
await until('AI Workspace opens without a server', shows('ai.html'));
await assert.rejects(fetch('http://127.0.0.1:9334/json'), 'the Node debugger is open');
// Web links open outside Electron. The desktop stays on AI Workspace.
// VI: Link web mở ngoài Electron. Desktop ở lại AI Workspace.
system.open('flowie://check/issue/CHECK-3');
await pause(3);
assert.equal(await shows('/issue/CHECK-2')(), false);
assert.equal(await shows('/issue/CHECK-3')(), false);
assert.ok(system.running());

system.stop();
await stopped();
await update();
await system.remove();
console.log('ok: removed');
