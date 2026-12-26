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

// Windows must never look for a program in the folder a command runs in, which may be a repository other people write
// to. The mark says Flowie set this, so the person's own terminals start without it (pty.ts).
// VI: Windows không bao giờ được tìm chương trình trong thư mục đang chạy lệnh, vì đó có thể là repository có người khác ghi vào.
// VI: Dấu đi kèm cho biết Flowie đặt điều này, để terminal của người dùng mở ra không mang theo nó (pty.ts).
if (!process.env.NoDefaultCurrentDirectoryInExePath) {
   process.env.NoDefaultCurrentDirectoryInExePath = '1';
   process.env.FLOWIE_NO_CWD_PROGRAMS = '1';
}

if (CLI >= 0) {
   const words = process.argv.slice(CLI + 1);
   require('electron').app.dock?.hide();
   void require('./cli').run(words[0] === '--' ? words.slice(1) : words);
} else {
   const { app } = require('electron') as typeof import('electron');
   // Before anything else runs, so an error at the start is recorded too. VI: Trước mọi thứ khác, để lỗi lúc khởi động cũng được ghi.
   require('./crash-log').watchErrors(home ?? app.getPath('userData'), home ? 'sessions' : 'app', app.getVersion());
   if (home) require('./daemon').runDaemon(home);
   else require('./main');
}
