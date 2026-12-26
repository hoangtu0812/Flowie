// The app, or, when started with --flowie-daemon=<userData>, the session daemon (daemon.ts). The
// installed app cannot be run as plain Node (the runAsNode fuse is off), so the daemon is the same
// program with another entry.
// VI: App, hoặc, khi mở với --flowie-daemon=<userData>, daemon phiên (daemon.ts). Bản cài không chạy được
// VI: như Node thuần (fuse runAsNode đã tắt), nên daemon là chính chương trình này với lối vào khác.
// With --flowie-cli it is the `flowie` command for a computer without Node (the shims choose it). The
// words after `--` are the command's, so Chromium never reads one of them as a switch of its own.
// VI: Với --flowie-cli, nó là lệnh `flowie` cho máy không có Node (shim chọn cách này). Các từ sau `--` là của lệnh,
// VI: nên Chromium không bao giờ đọc nhầm từ nào thành cờ của nó.
const DAEMON = '--flowie-daemon=';
const CLI = process.argv.indexOf('--flowie-cli');
const home = process.argv.find((value) => value.startsWith(DAEMON))?.slice(DAEMON.length);

if (CLI >= 0) {
   const words = process.argv.slice(CLI + 1);
   require('electron').app.dock?.hide();
   void require('./cli').run(words[0] === '--' ? words.slice(1) : words);
} else {
   const { app } = require('electron') as typeof import('electron');
   // Flowie may be started from a command line inside a repository, and Windows looks for `powershell.exe` or `taskkill.exe` in
   // the current folder first: it works from its own folder. The `flowie` command above keeps the caller's.
   // VI: Flowie có thể được mở từ dòng lệnh đang ở trong một repository, mà Windows tìm `powershell.exe` hay `taskkill.exe` ở thư mục
   // VI: hiện tại trước: nó làm việc từ thư mục của chính mình. Lệnh `flowie` ở trên giữ thư mục của người gọi.
   process.chdir(require('node:path').dirname(process.execPath));
   // Before anything else runs, so an error at the start is recorded too. VI: Trước mọi thứ khác, để lỗi lúc khởi động cũng được ghi.
   require('./crash-log').watchErrors(home ?? app.getPath('userData'), home ? 'sessions' : 'app', app.getVersion());
   if (home) require('./daemon').runDaemon(home);
   else require('./main');
}
