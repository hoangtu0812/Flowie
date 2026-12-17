// Installs the built installer on this computer, uses it, and removes it again. It is meant for a
// clean CI machine: it replaces an installed Flowie and, on Windows, deletes its data.
// VI: Cài bộ cài vừa build lên máy này, dùng thử, rồi gỡ ra. Dành cho máy CI sạch: nó thay bản Flowie
// VI: đang cài và, trên Windows, xoá dữ liệu của app.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import {
   cpSync,
   existsSync,
   mkdtempSync,
   readdirSync,
   readFileSync,
   rmSync,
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

// The page address is readable from outside only when the app is started with a debugging port. The
// server may be unreachable from CI; then the error page carries the address instead.
// VI: Chỉ đọc được địa chỉ trang từ bên ngoài khi app mở với cổng gỡ lỗi. CI có thể không tới được
// VI: server; khi đó trang báo lỗi mang địa chỉ này.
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
   const lines = run('ps', '-axo', 'pid=,ppid=,stat=,etime=,command=')
      .split('\n')
      .filter((line) => /Flowie|ShipIt|Squirrel/.test(line));
   console.log(`pid ppid stat elapsed command\n${lines.join('\n')}`);
   // Only the main program and the daemon: the helpers are Chromium's.
   // VI: Chỉ chương trình chính và daemon: các helper là của Chromium.
   for (const line of lines.filter((text) => text.includes(`${mac.app}`) && !/ Z/.test(text))) {
      const pid = line.trim().split(/\s+/)[0];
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

const start = (...args) =>
   spawn(system.app, [`--remote-debugging-port=${PORT}`, ...args], {
      env: {
         ...process.env,
         ELECTRON_RUN_AS_NODE: '1',
         FLOWIE_DESKTOP_URL: 'http://127.0.0.1:1/flowie',
      },
      stdio: 'ignore',
      detached: true,
   }).unref();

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
      await until('data removed', () => !existsSync(DATA) && !existsSync(DOWNLOADS));
      await until('menu entry removed', () => !existsSync(MENU));
      assert.equal(leftovers(), 'False');
   },
};

const mac = {
   app: '/Applications/Flowie.app/Contents/MacOS/Flowie',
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
      start();
      await until('the updated Flowie opens', shows('poc-dtd.bsr.com.vn/flowie'));
      await quit();
   } finally {
      server.close();
   }
}


// TEMPORARY, diagnosis of DTD-1747 only: repeats the two exits that failed, in one job.
async function repeat() {
   const failed = [];
   const attempt = async (name, work) => {
      const began = Date.now();
      try {
         await work();
         console.log(`ok: ${name} (${Math.round((Date.now() - began) / 1000)}s)`);
      } catch (error) {
         failed.push(name);
         console.log(`FAILED: ${name}: ${error.message}`);
         try {
            run('pkill', '-9', '-f', `^${mac.app}`);
         } catch {}
         await pause(3);
      }
   };
   const loading = (how) => async () => {
      start('--', 'flowie://check/issue/CHECK-2');
      await until('the real server', shows('poc-dtd.bsr.com.vn/flowie'), 30);
      system.open('flowie://check/issue/CHECK-3');
      await pause(Math.random() * 0.3);
      if (how === 'close') await quit();
      else {
         system.stop();
         await stopped();
      }
   };
   for (let turn = 1; turn <= Number(process.env.QUIT_LOOPS); turn += 1) {
      await attempt(`loading, SIGTERM ${turn}`, loading('term'));
      await attempt(`loading, Browser.close ${turn}`, loading('close'));
   }
   for (let turn = 1; turn <= Number(process.env.QUIT_UPDATES); turn += 1) {
      await attempt(`update ${turn}`, update);
   }
   console.log(`${failed.length} failed: ${failed.join(', ')}`);
   process.exit(failed.length ? 1 : 0);
}

system.install();
console.log('ok: installed');
if (process.env.QUIT_LOOPS) await repeat();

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
await until('the page of a link that starts Flowie', shows('/issue/CHECK-2'));
await until('the real server', shows('poc-dtd.bsr.com.vn/flowie'));
await assert.rejects(fetch('http://127.0.0.1:9334/json'), 'the Node debugger is open');
// A link that arrives while the page is still loading can be lost, so it is sent again every 15 seconds.
// VI: Link tới lúc trang còn đang tải có thể bị mất, nên được gửi lại mỗi 15 giây.
let linkAge = 0;
await until('the page of a link to a running Flowie', () => {
   if (linkAge++ % 15 === 0) system.open('flowie://check/issue/CHECK-3');
   return shows('/issue/CHECK-3')();
});

system.stop();
await stopped();
await update();
await system.remove();
console.log('ok: removed');
