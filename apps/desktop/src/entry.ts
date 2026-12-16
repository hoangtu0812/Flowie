// The app, or, when started with --flowie-daemon=<userData>, the session daemon (daemon.ts). The
// installed app cannot be run as plain Node (the runAsNode fuse is off), so the daemon is the same
// program with another entry.
// VI: App, hoặc, khi mở với --flowie-daemon=<userData>, daemon phiên (daemon.ts). Bản cài không chạy được
// VI: như Node thuần (fuse runAsNode đã tắt), nên daemon là chính chương trình này với lối vào khác.
const DAEMON = '--flowie-daemon=';
const home = process.argv.find((value) => value.startsWith(DAEMON))?.slice(DAEMON.length);

if (home) require('./daemon').runDaemon(home);
else require('./main');
