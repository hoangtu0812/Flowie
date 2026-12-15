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
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const RELEASE = join(import.meta.dirname, '../release');
const PORT = 9333;
const MENU = join(
   process.env.APPDATA ?? '',
   'Microsoft',
   'Windows',
   'Start Menu',
   'Programs',
   'Flowie.lnk'
);
const DATA = join(process.env.APPDATA ?? '', 'Flowie');
const DOWNLOADS = join(process.env.LOCALAPPDATA ?? '', '@flowiedesktop-updater');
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

// Closes Flowie the way its own Quit does; stopping the process would skip the update.
// VI: Đóng Flowie như chính lệnh Thoát của nó; tắt ngang tiến trình sẽ bỏ qua bước cập nhật.
async function quit() {
   const version = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json();
   const socket = new WebSocket(version.webSocketDebuggerUrl);
   socket.onopen = () => socket.send(JSON.stringify({ id: 1, method: 'Browser.close' }));
   await stopped();
}

const stopped = () =>
   until(
      'Flowie stopped',
      async () =>
         !(await Promise.resolve()
            .then(system.running)
            .catch(() => false))
   );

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
   install() {
      run(installer('.exe'), '/S');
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

   // An older build is installed and told to look for updates on this computer, where the real
   // release is waiting, first with one byte changed and then as it was built.
   // VI: Cài một bản cũ hơn và cho nó tìm bản cập nhật ngay trên máy này, nơi bản phát hành thật đang
   // VI: chờ: lần đầu bị sửa một byte, lần sau nguyên vẹn.
   async update() {
      const released = this.version();
      run(installer('.exe', join(RELEASE, 'old')), '/S');
      const old = this.version();
      assert.notEqual(old, released);
      writeFileSync(join(DATA, 'kept.txt'), '');
      powershell(`Set-ItemProperty '${STARTUP}' 'io.flowie.desktop' '${this.app}'`);

      let damaged = true;
      let sent = 0;
      const server = createServer((request, response) => {
         const name = decodeURIComponent(
            new URL(request.url, 'http://localhost').pathname.slice(1)
         );
         if (!existsSync(join(RELEASE, name))) return response.writeHead(404).end();
         const file = readFileSync(join(RELEASE, name));
         if (name.endsWith('.exe')) {
            if (damaged) file[file.length >> 1] ^= 1;
            response.on('finish', () => (sent += 1));
         }
         response.end(file);
      });
      await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
      const settings = join(dirname(this.app), 'resources', 'app-update.yml');
      const yaml = readFileSync(settings, 'utf8');
      assert.match(yaml, /url: https:\/\/poc-dtd\.bsr\.com\.vn\/flowie\/api\/v1\/desktop\s/);
      writeFileSync(
         settings,
         yaml.replace(/url: .*/, `url: http://127.0.0.1:${server.address().port}`)
      );

      start();
      await until('the damaged update was downloaded', () => sent === 1);
      await pause(10);
      await quit();
      await pause(20);
      assert.equal(this.version(), old);
      console.log('ok: the damaged update was refused');

      damaged = false;
      start();
      await until('the update is ready', () =>
         existsSync(join(DOWNLOADS, 'pending', 'update-info.json'))
      );
      await pause(5);
      await quit();
      await until('quitting installed the update', () => this.version() === released);
      await until('the installer finished', () => existsSync(MENU));
      server.close();
      assert.ok(existsSync(join(DATA, 'kept.txt')), 'the update deleted the data');
      assert.equal(leftovers(), `True ${this.app}`);
      start();
      await until('the updated Flowie opens', shows('poc-dtd.bsr.com.vn/flowie'));
      await quit();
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
   install() {
      // macOS may open a link in any copy of the app it has seen, such as the unpacked build.
      // VI: macOS có thể mở link bằng bất kỳ bản sao nào của app mà nó từng thấy, như bản build chưa
      // VI: đóng gói.
      rmSync(join(RELEASE, 'mac-arm64'), { recursive: true, force: true });
      const disk = mkdtempSync(join(tmpdir(), 'flowie-dmg-'));
      run('hdiutil', 'attach', installer('.dmg'), '-nobrowse', '-readonly', '-mountpoint', disk);
      try {
         rmSync('/Applications/Flowie.app', { recursive: true, force: true });
         cpSync(join(disk, 'Flowie.app'), '/Applications/Flowie.app', {
            recursive: true,
            verbatimSymlinks: true,
         });
      } finally {
         run('hdiutil', 'detach', disk);
      }
      run('codesign', '--verify', '--deep', '--strict', '/Applications/Flowie.app');
   },
   open: (link) => run('open', link),
   running: () => run('pgrep', '-f', `^${mac.app}$|^${mac.app} `).trim() !== '',
   stop: () => run('pkill', '-f', `^${mac.app}`),
   async remove() {
      rmSync('/Applications/Flowie.app', { recursive: true });
   },
};

const system = process.platform === 'win32' ? windows : mac;
system.install();
console.log('ok: installed');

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
system.open('flowie://check/issue/CHECK-3');
await until('the page of a link to a running Flowie', shows('/issue/CHECK-3'));

system.stop();
await stopped();
await system.update?.();
await system.remove();
console.log('ok: removed');
