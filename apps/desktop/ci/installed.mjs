// Installs the built installer on this computer, uses it, and removes it again. It is meant for a
// clean CI machine: it replaces an installed Flowie and, on Windows, deletes its data.
// VI: Cài bộ cài vừa build lên máy này, dùng thử, rồi gỡ ra. Dành cho máy CI sạch: nó thay bản Flowie
// VI: đang cài và, trên Windows, xoá dữ liệu của app.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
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
const run = (command, ...args) => execFileSync(command, args, { encoding: 'utf8' });
const powershell = (script) => run('powershell', '-NoProfile', '-Command', script).trim();
const installer = (extension) => {
   const file = readdirSync(RELEASE).find((name) => name.endsWith(extension));
   assert.ok(file, `no ${extension} in ${RELEASE}`);
   return join(RELEASE, file);
};

async function until(what, check, seconds = 60) {
   for (let second = 0; second < seconds; second += 1) {
      const value = await Promise.resolve()
         .then(check)
         .catch(() => undefined);
      if (value) return console.log(`ok: ${what}`);
      await new Promise((resolve) => setTimeout(resolve, 1000));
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
   async remove() {
      const folder = dirname(this.app);
      const data = join(process.env.APPDATA, 'Flowie');
      const startup = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
      powershell(`Set-ItemProperty '${startup}' 'io.flowie.desktop' '${this.app}'`);
      assert.ok(existsSync(data));
      run(join(folder, 'Uninstall Flowie.exe'), '/S');
      await until('program removed', () => !existsSync(this.app));
      await until('data removed', () => !existsSync(data));
      await until('menu entry removed', () => !existsSync(MENU));
      assert.equal(
         powershell(
            `"$(Test-Path HKCU:\\Software\\Classes\\flowie) $((Get-Item '${startup}').GetValue('io.flowie.desktop'))"`
         ),
         'False'
      );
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
await new Promise((resolve) => setTimeout(resolve, 5000));
assert.ok(system.running(), 'Flowie stopped by itself');
system.stop();
await until(
   'Flowie stopped',
   async () =>
      !(await Promise.resolve()
         .then(system.running)
         .catch(() => false))
);

// Neither switch may work on an installed copy: both would run code from outside the package.
// VI: Hai cách này không được có tác dụng trên bản đã cài: cả hai đều chạy mã từ ngoài gói.
const app = spawn(
   system.app,
   [`--remote-debugging-port=${PORT}`, '--inspect=9334', '--', 'flowie://check/issue/CHECK-2'],
   {
      env: {
         ...process.env,
         ELECTRON_RUN_AS_NODE: '1',
         FLOWIE_DESKTOP_URL: 'http://127.0.0.1:1/flowie',
      },
      stdio: 'ignore',
      detached: true,
   }
);
app.unref();
await until('the page of a link that starts Flowie', shows('/issue/CHECK-2'));
await until('the real server', shows('poc-dtd.bsr.com.vn/flowie'));
await assert.rejects(fetch('http://127.0.0.1:9334/json'), 'the Node debugger is open');
system.open('flowie://check/issue/CHECK-3');
await until('the page of a link to a running Flowie', shows('/issue/CHECK-3'));

system.stop();
await system.remove();
console.log('ok: removed');
